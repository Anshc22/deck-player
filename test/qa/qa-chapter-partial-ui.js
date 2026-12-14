'use strict';
// Regression for long videos whose YouTube caption track ends before the
// video does (q-AcG9LEd1k: captions stop at 1:16:36 of 1:36:52). Chapter
// generation must use the covered span and label the gap, never refuse the
// whole video. Uses a mocked chat call so no AI key/credit is consumed.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const VIDEO = process.env.DECK_CHAPTER_VIDEO || 'q-AcG9LEd1k';
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/chapter-partial');
const PROFILE = path.join(OUT, 'profile');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const { app, page, errors } = await launch({ profile: PROFILE });
  let done = false;
  try {
    const transcript = await page.evaluate(async id => {
      const r = await window.deck.ytTranscript({ videoId: id, lang: 'en' });
      if (!r?.ok) return r || { ok: false, error: 'unavailable' };
      const end = (r.segments || []).reduce((m, s) => Math.max(m, (Number(s.t) || 0) + (Number(s.d) || 0)), 0);
      return { ok: true, duration: r.duration, count: r.segments.length, covered: end, via: r.via, auto: r.auto };
    }, VIDEO);
    if (!transcript.ok) {
      fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ skipped: true, transcript, errors }, null, 2));
      console.log('SKIP transcript unavailable: ' + (transcript.error || 'unknown'));
      return;
    }
    assert.ok(transcript.duration > 0 && transcript.covered > 0);
    const result = await page.evaluate(async ({ id, covered }) => {
      window.DeckStartup.all();
      localStorage.setItem('deck_ai_key', 'test-key');
      localStorage.setItem('deck_ai_model', 'test-model');
      localStorage.setItem('deck_ai_base', 'https://api.openai.com/v1');
      const hhmmss = s => { s = Math.max(0, Math.floor(s)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':'); };
      const chat = async messages => {
        const user = JSON.parse(messages.find(m => m.role === 'user').content);
        return hhmmss(user.window.from) + ' Topic at ' + user.window.from;
      };
      const list = await window.__deck25.aiChaptersGen(id, { force: true, chat });
      const viaGen = { count: list.length, coverageEnd: list.coverageEnd, duration: list.duration };
      await window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + id, 0);
      for (let n = 0; n < 120 && window.__deck25.slotInfo(0)?.url?.indexOf(id) < 0; n++) await new Promise(r => setTimeout(r, 100));
      const ok = await window.__deck25.aiChapters(0, { chat });
      await new Promise(r => setTimeout(r, 250));
      const saved = JSON.parse(localStorage.getItem('deck_ai_chapters_v1') || '{}')[id] || null;
      return { ok, viaGen, covered, strip: window.__deck25.aiStripState(0), status: document.getElementById('errorLine')?.textContent || '', saved };
    }, { id: VIDEO, covered: transcript.covered });
    await page.screenshot({ path: path.join(OUT, 'ai-chapters.png'), animations: 'disabled' });
    assert.equal(errors.length, 0);
    assert.equal(result.viaGen.count >= 2, true);
    assert.equal(result.viaGen.duration, transcript.duration);
    assert.ok(Math.abs(result.viaGen.coverageEnd - Math.min(transcript.duration, transcript.covered)) <= 3, 'coverage end should match the fetched transcript');
    const partial = transcript.covered < transcript.duration - 1;
    assert.equal(result.ok, true);
    if (result.strip.ai > 0) {
      assert.equal(result.strip.ai >= 2, true);
      assert.match(result.status, partial ? /captions end there/ : /AI chapters on the video/);
    }
    assert.ok(result.saved);
    assert.ok(Math.abs(result.saved.coverageEnd - result.viaGen.coverageEnd) <= 3, 'saved coverage should match the generated span');
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: 4, video: VIDEO, transcript, result, partial, errors }, null, 2));
    done = true;
    console.log('PASS partial-chapter checks (' + (partial ? 'covers ' + result.viaGen.coverageEnd + ' of ' + transcript.duration : 'full transcript') + ')');
  } finally {
    await app.close();
    if (done) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
