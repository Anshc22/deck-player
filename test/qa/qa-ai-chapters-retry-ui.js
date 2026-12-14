'use strict';
// AI chapters survive a bad window: a transient provider error is retried in
// place, a window that still fails keeps the topics the earlier windows
// produced (partial set, shown and saved), and the next run resumes at the
// failed window instead of re-reading the whole transcript. Covers the
// generator core, the YouTube entry point and the local-file UI path (strip +
// partial note). Mocked chat only: no network, silent by default.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checks: assertLog } = require('./lib/assert-checks');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-chapters-retry');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA_DIR = path.join(OUT, 'media');
const MEDIA = path.join(MEDIA_DIR, 'Retry Episode.wav');
const SRT = path.join(MEDIA_DIR, 'Retry Episode.en.srt');

// A 300 s silent WAV (8 kHz mono, 16-bit) — playback is irrelevant, the AI
// reads the sidecar; the length is what makes a second transcript window.
function writeWav(file, seconds) {
  const rate = 8000, frames = rate * seconds;
  const buf = Buffer.alloc(44 + frames * 2, 0);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + frames * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(frames * 2, 40);
  fs.writeFileSync(file, buf);
}
// 60 cues × 300 characters (the parser's per-cue cap): past the 14k-char
// window budget, so this file is split into two AI windows like a long episode.
function writeSrt(file) {
  const stamp = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':') + ',000';
  const text = 'This line exists so the chapter model has enough transcript to fill more than one window of text.';
  const rows = [];
  for (let i = 0; i < 60; i++) {
    const at = i * 5;
    rows.push(String(i + 1), stamp(at) + ' --> ' + stamp(at + 5), (text + ' ').repeat(4).slice(0, 300), '');
  }
  fs.writeFileSync(file, rows.join('\n'));
}

(async () => {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  writeWav(MEDIA, 300);
  writeSrt(SRT);
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    await page.setViewportSize({ width: 1280, height: 800 });

    // ——— A. Generator core: retry, partial, resume, cancellation ———
    const core = await page.evaluate(async () => {
      const fmt = s => [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
      const segments = [];
      for (let t = 0; t < 3600; t += 30) segments.push({ t, d: 20, text: 'Spoken line at ' + fmt(t) });
      const lines = [0, 400, 900, 1200, 2000, 2400, 3000, 3500].map((t, i) => fmt(t) + ' - Topic ' + (i + 1)).join('\n');
      const win = messages => JSON.parse(messages.find(m => m.role === 'user').content).window;

      let attempts = 0;
      const flaky = async () => {
        attempts++;
        if (attempts === 1) throw new Error('429 rate limit exceeded');
        return lines;
      };
      const retried = await window.__deck25.aiTopicChapters(segments, 3600, { chat: flaky, askRetries: 1 });

      let failCalls = 0;
      const failSecond = async messages => {
        failCalls++;
        if (win(messages).from >= 1800) throw new Error('503 upstream unavailable');
        return lines;
      };
      const partial = await window.__deck25.aiTopicChapters(segments, 3600, { chat: failSecond, partial: true, askRetries: 0 });
      const partialCalls = failCalls;
      failCalls = 0;
      let threw = '';
      try { await window.__deck25.aiTopicChapters(segments, 3600, { chat: failSecond, askRetries: 0 }); } catch (e) { threw = String(e && e.message); }
      const threwCalls = failCalls;

      const resumeAsk = [];
      const resumed = await window.__deck25.aiTopicChapters(segments, 3600, {
        chat: async messages => { resumeAsk.push(win(messages)); return lines; },
        resume: { list: partial.rawList, next: partial.partial.window }
      });

      let cancelCalls = 0;
      const cancelled = async () => { cancelCalls++; const e = new Error('Chapter request replaced.'); e.code = 'ai-chapters-cancelled'; throw e; };
      let cancelCode = '';
      try { await window.__deck25.aiTopicChapters(segments, 3600, { chat: cancelled, askRetries: 3 }); } catch (e) { cancelCode = String(e && e.code); }

      return {
        retried: { list: retried.list.map(c => c.t), attempts, partial: !!retried.partial },
        partial: {
          coverageEnd: partial.coverageEnd, partial: partial.partial,
          list: partial.list.map(c => c.t), raw: partial.rawList.map(c => c.t), failCalls: partialCalls, threwCalls
        },
        threw,
        resumed: { list: resumed.list.map(c => c.t), coverageEnd: resumed.coverageEnd, asked: resumeAsk.map(w => w.from), partial: !!resumed.partial },
        cancellation: { cancelCalls, cancelCode }
      };
    });

    // ——— B. YouTube entry point: partial saved, resumed, then cached whole ———
    const youTube = await page.evaluate(async () => {
      const fmt = s => [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
      const vid = 'retry000001';
      const segments = [];
      for (let t = 0; t < 3600; t += 30) segments.push({ t, d: 20, text: 'Caption at ' + fmt(t) });
      const lines = [0, 400, 900, 1200, 2000, 2400, 3000, 3500].map((t, i) => fmt(t) + ' - Topic ' + (i + 1)).join('\n');
      const win = messages => JSON.parse(messages.find(m => m.role === 'user').content).window;
      localStorage.setItem('deck_ai_key', 'local');
      localStorage.setItem('deck_ai_model', 'test-chapter-retry');
      localStorage.setItem('deck_ai_base', 'http://127.0.0.1:1/v1');
      localStorage.removeItem('deck_ai_chap_min_mode');
      localStorage.removeItem('deck_ai_chap_min_pct');
      localStorage.removeItem('deck_ai_chap_min_mins');
      localStorage.setItem('deck_transcripts_custom_v1', JSON.stringify({ [vid]: { segments, ts: Date.now(), lang: '' } }));
      ['deck_ai_cache_v1', 'deck_ai_chapters_v1', 'deck_ai_chapters_pending_v1'].forEach(k => localStorage.removeItem(k));

      const failChat = async messages => { if (win(messages).from >= 1800) throw new Error('502 bad gateway'); return lines; };
      const partial = await window.__deck25.aiChaptersGen(vid, { chat: failChat, force: true, askRetries: 0 });
      const pendingAfter = window.__deck25.aiChapterPending();
      const savedAfter = JSON.parse(localStorage.getItem('deck_ai_chapters_v1') || '{}')[vid] || null;

      const asked = [];
      const okChat = async messages => { asked.push(win(messages)); return lines; };
      const complete = await window.__deck25.aiChaptersGen(vid, { chat: okChat, force: true });
      const pendingAfterOk = window.__deck25.aiChapterPending();
      const cached = await window.__deck25.aiChaptersGen(vid, { chat: async () => { throw new Error('cached run must not call the model'); } });

      const keys = (m) => Object.keys(m || {});
      return {
        partial: {
          list: partial.map(c => c.t), coverageEnd: partial.coverageEnd, partial: partial.aiPartial,
          pendingNext: (pendingAfter[keys(pendingAfter)[0]] || {}).next,
          pendingKeys: keys(pendingAfter),
          savedPartial: !!(savedAfter && savedAfter.partial),
          savedCount: savedAfter ? savedAfter.list.length : 0
        },
        complete: {
          list: complete.map(c => c.t), coverageEnd: complete.coverageEnd, partial: complete.aiPartial,
          asked: asked.map(w => w.from), pendingKeys: keys(pendingAfterOk)
        },
        cached: { list: cached.map(c => c.t), coverageEnd: cached.coverageEnd }
      };
    });

    // ——— C. Local file: the strip shows the partial set, then the finished one ———
    const localPartial = await page.evaluate(async ({ media }) => {
      window.DeckStartup.all();
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const fileUrl = 'file:///' + media.replace(/\\/g, '/');
      localStorage.setItem('deck_ai_key', 'local');
      localStorage.setItem('deck_ai_model', 'test-chapter-retry');
      localStorage.setItem('deck_ai_base', 'http://127.0.0.1:1/v1');
      localStorage.removeItem('deck_ai_chapters_local_v1');
      localStorage.removeItem('deck_ai_chapters_pending_v1');
      localStorage.removeItem('deck_localplayer_v1');
      await window.__deck25.loadUrlSlot(fileUrl, 0);
      for (let n = 0; n < 120 && !(window.__deck25.slotInfo(0) || {}).file; n++) await sleep(100);
      await sleep(900);
      const fmt = s => [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
      const lines = user => {
        const part = user.from > 0 ? 2 : 1;
        return fmt(user.from) + ' - Part ' + part + ' opening\n' + fmt(Math.min(user.to - 5, user.from + 20)) + ' - Part ' + part + ' close';
      };
      window.__qaChapCalls = [];
      const chat = async messages => {
        const user = JSON.parse(messages.find(m => m.role === 'user').content).window;
        window.__qaChapCalls.push(user);
        if (user.from > 0) throw new Error('429 too many requests');
        return lines(user);
      };
      const ok = await window.__deck25.aiChapters(0, { chat, askRetries: 0 });
      await sleep(450);
      return {
        ok,
        note: document.getElementById('errorLine').textContent,
        strip: window.__deck25.aiStripState(0),
        saved: window.__deck25.aiLocalSavedChapters(0),
        pending: window.__deck25.aiChapterPending(),
        calls: window.__qaChapCalls.map(w => w.from)
      };
    }, { media: MEDIA });

    await page.screenshot({ path: path.join(OUT, 'ai-chapters-partial.png'), animations: 'disabled' });

    const localComplete = await page.evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const fmt = s => [Math.floor(s / 60), Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
      const lines = user => {
        const part = user.from > 0 ? 2 : 1;
        return fmt(user.from) + ' - Part ' + part + ' opening\n' + fmt(Math.min(user.to - 5, user.from + 20)) + ' - Part ' + part + ' close';
      };
      window.__qaChapCalls = [];
      const chat = async messages => {
        const user = JSON.parse(messages.find(m => m.role === 'user').content).window;
        window.__qaChapCalls.push(user);
        return lines(user);
      };
      const ok = await window.__deck25.aiChapters(0, { chat });
      await sleep(450);
      return {
        ok,
        note: document.getElementById('errorLine').textContent,
        strip: window.__deck25.aiStripState(0),
        saved: window.__deck25.aiLocalSavedChapters(0),
        pending: window.__deck25.aiChapterPending(),
        calls: window.__qaChapCalls.map(w => w.from)
      };
    });

    await page.screenshot({ path: path.join(OUT, 'ai-chapters-complete.png'), animations: 'disabled' });

    assert.equal(errors.length, 0, errors.join('\n'));

    // Retry: one transient provider failure, then the same window succeeds.
    assert.equal(core.retried.attempts, 3, 'the failed window is asked again, then window 2 is read once');
    assert.equal(core.retried.partial, false);
    assert.deepEqual(core.retried.list, [0, 400, 900, 1200, 2000, 2400, 3000, 3500]);
    // Persistent failure: earlier topics are kept instead of thrown away.
    assert.equal(core.partial.partial.window, 1);
    assert.equal(core.partial.partial.of, 2);
    assert.match(core.partial.partial.error, /503/);
    assert.equal(core.partial.coverageEnd, 1800);
    assert.deepEqual(core.partial.list, [0, 400, 900, 1200]);
    assert.deepEqual(core.partial.raw, [0, 400, 900, 1200]);
    assert.equal(core.partial.failCalls, 2, 'one call for the good window, one for the failing window with askRetries=0');
    assert.equal(core.partial.threwCalls, 2);
    assert.match(core.threw, /503/, 'nothing produced yet still reports the failure');
    // Resume: only the failed window is asked again.
    assert.deepEqual(core.resumed.asked, [1800], 'resume starts at the failed window');
    assert.equal(core.resumed.partial, false);
    assert.deepEqual(core.resumed.list, [0, 400, 900, 1200, 2000, 2400, 3000, 3500]);
    // Cancellation is never retried.
    assert.equal(core.cancellation.cancelCalls, 1);
    assert.equal(core.cancellation.cancelCode, 'ai-chapters-cancelled');

    // YouTube entry point persists the partial set and resumes it.
    assert.equal(youTube.partial.partial.window, 1);
    assert.equal(youTube.partial.coverageEnd, 1800);
    assert.equal(youTube.partial.pendingNext, 1);
    assert.equal(youTube.partial.pendingKeys.length, 1);
    assert.equal(youTube.partial.savedPartial, true, 'the partial list survives a reload');
    assert.equal(youTube.partial.savedCount, 4);
    assert.deepEqual(youTube.complete.asked, [1800], 'the second run re-reads only the failed window');
    assert.equal(youTube.complete.partial, null);
    assert.equal(youTube.complete.coverageEnd, 3590);
    assert.deepEqual(youTube.complete.list, [0, 400, 900, 1200, 2000, 2400, 3000, 3500]);
    assert.equal(youTube.complete.pendingKeys.length, 0, 'finishing clears the pending record');
    assert.deepEqual(youTube.cached.list, youTube.complete.list, 'a complete set is cached and reused');

    // Local UI: the strip appears with the partial set and says retry.
    assert.equal(localPartial.ok, true);
    assert.match(localPartial.note, /partial/i, 'the note names the partial result');
    assert.match(localPartial.note, /retry/i);
    assert.ok(localPartial.strip && localPartial.strip.ai >= 2, 'the partial chapters are on the strip');
    assert.equal(localPartial.calls.length >= 2, true);
    assert.equal(localPartial.calls[0], 0);
    assert.equal(Object.keys(localPartial.pending).length, 1, 'the failed local window is remembered');
    // Local resume: finishing asks only the remaining window and repaints.
    assert.equal(localComplete.ok, true);
    assert.equal(localComplete.calls.length, 1, 'the resumed run asks one window only');
    assert.ok(localComplete.calls[0] > 0, 'the resumed run starts after the first window');
    assert.ok(localComplete.strip && localComplete.strip.ai >= 4, 'the completed set is on the strip');
    assert.equal(Object.keys(localComplete.pending).length, 0);
    assert.doesNotMatch(localComplete.note, /partial/i);
    assert.equal((localComplete.saved || []).length >= 4, true);

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: assertLog.length, assertLog, core, youTube, localPartial, localComplete, errors }, null, 2));
    passed = true;
    console.log('PASS ' + assertLog.length + ' AI chapter retry/resume checks');
  } finally {
    await app.close();
    if (passed) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
