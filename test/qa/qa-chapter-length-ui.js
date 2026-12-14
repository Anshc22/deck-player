'use strict';
// Settings ▸ AI ▸ Preferred AI chapter length must change the chapter set:
// topics-only keeps every topic shift, percent/minutes fold nearby topics into
// chapters of about that length (closing topic retained), the prompt carries the
// same target, and the choice reaches the YouTube generator and the local-file
// generator — including the cache key, so switching the setting is not answered
// from the previous run. Silent QA: no audio reaches the speakers.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checks: assertLog } = require('./lib/assert-checks');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/chapter-length');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA_DIR = path.join(OUT, 'media');
const SRC = path.resolve('test/fixtures/selected-extensions/delayed-speech.wav');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const MEDIA = path.join(MEDIA_DIR, 'Chapter Length.wav');
fs.copyFileSync(SRC, MEDIA);
fs.writeFileSync(path.join(MEDIA_DIR, 'Chapter Length.en.srt'), [
  '1', '00:00:00,000 --> 00:00:03,000', 'Opening section about the recording.', '',
  '2', '00:00:03,000 --> 00:00:06,000', 'Middle section with a second point.', '',
  '3', '00:00:06,000 --> 00:00:09,500', 'Closing section and sign off.', ''
].join('\n'));

(async () => {
  const { app, page, errors } = await launch({ profile: PROFILE });
  let checks = 0;
  const ok = (value, message) => { assert.ok(value, message); checks++; };
  const eq = (actual, expected, message) => { assert.equal(actual, expected, message); checks++; };
  const deq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
  let passed = false;
  try {
    const result = await page.evaluate(async ({ media }) => {
      window.DeckStartup.all();
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const fmt = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
      localStorage.setItem('deck_ai_key', 'local');
      localStorage.setItem('deck_ai_model', 'test-chapter-length');
      localStorage.setItem('deck_ai_base', 'http://127.0.0.1:1/v1');
      localStorage.removeItem('deck_ai_autochap');
      // Reruns must not inherit a cached chapter set from a previous attempt.
      localStorage.removeItem('deck_ai_cache_v1');
      localStorage.removeItem('deck_ai_chapters_v1');
      localStorage.removeItem('deck_ai_chapters_local_v1');

      // ——— A. Generator core: same transcript, three length modes ———
      const planA = [[0, 'Opening'], [60, 'Warm up'], [120, 'Setup'], [300, 'Main topic'], [600, 'Detour'], [900, 'Second main'], [1800, 'Interview'], [3540, 'Closing']];
      const linesA = planA.map(([t, title]) => fmt(t) + ' - ' + title).join('\n');
      const segmentsA = [];
      for (let t = 0; t < 3600; t += 30) segmentsA.push({ t, d: 20, text: 'Spoken line at ' + fmt(t) });
      const runA = async (mode, patch) => {
        localStorage.removeItem('deck_ai_chap_min_mode');
        localStorage.removeItem('deck_ai_chap_min_pct');
        localStorage.removeItem('deck_ai_chap_min_mins');
        if (mode) localStorage.setItem('deck_ai_chap_min_mode', mode);
        for (const [k, v] of Object.entries(patch || {})) localStorage.setItem(k, String(v));
        const systems = [];
        const out = await window.__deck25.aiTopicChapters(segmentsA, 3600, {
          chat: async (messages) => { systems.push(messages[0].content); return linesA; }
        });
        return {
          times: out.list.map(c => c.t), titles: out.list.map(c => c.title), coverageEnd: out.coverageEnd,
          cfg: window.__deck25.chapterMinCfg(), system: systems[0] || '', calls: systems.length
        };
      };
      const topics = await runA(null);
      const percent = await runA('percent', { deck_ai_chap_min_pct: 10 });
      const hintPercent = window.__deck25.chapterMinHint(3600);
      const mergeA = window.__deck25.chapterMergeToTarget(planA.map(([t, title]) => ({ t, title })), 3600).map(c => c.t);
      const minutes = await runA('minutes', { deck_ai_chap_min_mins: 5 });
      const back = await runA(null);

      // Out-of-range stored values are clamped, unknown modes fall back.
      localStorage.setItem('deck_ai_chap_min_mode', 'bogus');
      localStorage.setItem('deck_ai_chap_min_pct', '99');
      localStorage.setItem('deck_ai_chap_min_mins', '0.1');
      const clamp = window.__deck25.chapterMinCfg();
      localStorage.removeItem('deck_ai_chap_min_mode');

      // ——— B. YouTube generator: the setting reaches the real entry point ———
      const vid = 'dQw4w9WgXcQ';
      const planB = [0, 60, 120, 300, 480, 600, 870];
      const linesB = planB.map((t, k) => fmt(t) + ' - Topic ' + (k + 1)).join('\n');
      const segmentsB = [];
      for (let t = 0; t < 890; t += 5) segmentsB.push({ t, d: 5, text: 'Caption line at ' + fmt(t) });
      localStorage.setItem('deck_transcripts_custom_v1', JSON.stringify({ [vid]: { segments: segmentsB, ts: Date.now(), lang: '' } }));
      localStorage.removeItem('deck_ai_chap_min_mode');
      const callsB = [];
      const chatB = async (messages) => {
        const user = JSON.parse(messages.find(m => m.role === 'user').content);
        callsB.push(user.window);
        return linesB;
      };
      const topicsB = await window.__deck25.aiChaptersGen(vid, { chat: chatB });
      const callsBefore = callsB.length;
      localStorage.setItem('deck_ai_chap_min_mode', 'percent');
      localStorage.setItem('deck_ai_chap_min_pct', '20');
      const percentB = await window.__deck25.aiChaptersGen(vid, { chat: chatB });
      const callsAfter = callsB.length;
      const mergeB = percentB.duration
        ? window.__deck25.chapterMergeToTarget(topicsB.map(c => ({ t: c.t, title: c.title })), percentB.duration).map(c => c.t)
        : [];

      // ——— C. Local-file generator: strip and saved set follow the setting ———
      localStorage.removeItem('deck_localplayer_v1');
      await window.__deck25.loadUrlSlot('file:///' + media.replace(/\\/g, '/'), 0);
      for (let n = 0; n < 100 && !window.__deck25.slotInfo(0)?.file; n++) await sleep(100);
      await sleep(900);
      const target = window.__deck25.aiChapterTarget(0);
      const chatLocalPlan = [];
      const chatLocal = async (messages) => {
        const user = JSON.parse(messages.find(m => m.role === 'user').content);
        const to = user.window.to, from = user.window.from;
        const rows = [{ t: from, title: 'Opening topic' }, { t: from + 3, title: 'Middle topic A' }, { t: from + 4, title: 'Middle topic B' }, { t: Math.max(from + 6, Math.floor(to - 1)), title: 'Closing topic' }];
        chatLocalPlan.splice(0, chatLocalPlan.length, ...rows);
        return rows.map(c => fmt(c.t) + ' - ' + c.title).join('\n');
      };
      window.__qaChatLocal = chatLocal;
      localStorage.removeItem('deck_ai_chap_min_mode');
      const topicsLocalOk = await window.__deck25.aiChapters(0, { chat: chatLocal });
      await sleep(350);
      const topicsLocal = { ok: topicsLocalOk, strip: window.__deck25.aiStripState(0), saved: window.__deck25.aiLocalSavedChapters(0) };
      const localPlan = chatLocalPlan.map(c => ({ t: c.t, title: c.title }));

      localStorage.setItem('deck_ai_chap_min_mode', 'percent');
      localStorage.setItem('deck_ai_chap_min_pct', '50');
      const percentLocalOk = await window.__deck25.aiChapters(0, { chat: chatLocal });
      await sleep(350);
      const percentLocal = { ok: percentLocalOk, strip: window.__deck25.aiStripState(0), saved: window.__deck25.aiLocalSavedChapters(0) };
      const mergeLocal = target && target.duration
        ? window.__deck25.chapterMergeToTarget(localPlan, target.duration).map(c => c.t)
        : [];

      return {
        topics, percent, minutes, back, mergeA, clamp, hintPercent,
        topicsB: { times: topicsB.map(c => c.t), titles: topicsB.map(c => c.title), duration: topicsB.duration, coverageEnd: topicsB.coverageEnd },
        percentB: { times: percentB.map(c => c.t), titles: percentB.map(c => c.title), duration: percentB.duration, callsBefore, callsAfter },
        mergeB, target, localPlan, topicsLocal, percentLocal, mergeLocal
      };
    }, { media: MEDIA });

    await page.screenshot({ path: path.join(OUT, 'chapter-length-topics.png'), animations: 'disabled' });
    await page.evaluate(() => {
      localStorage.removeItem('deck_ai_chap_min_mode');
      localStorage.removeItem('deck_ai_chap_min_pct');
    });
    // Re-run the local topics path from the UI state captured above, then the
    // percent path, so each screenshot shows its own chapter strip.
    await page.evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      await window.__deck25.aiChapters(0, { chat: window.__qaChatLocal });
      await sleep(350);
    });
    await page.screenshot({ path: path.join(OUT, 'chapter-length-picked-topics.png'), animations: 'disabled' });
    await page.evaluate(() => {
      localStorage.setItem('deck_ai_chap_min_mode', 'percent');
      localStorage.setItem('deck_ai_chap_min_pct', '50');
    });
    await page.evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      await window.__deck25.aiChapters(0, { chat: window.__qaChatLocal });
      await sleep(350);
    });
    await page.screenshot({ path: path.join(OUT, 'chapter-length-picked-percent.png'), animations: 'disabled' });
    const uiStrip = await page.evaluate(() => window.__deck25.aiStripState(0));

    eq(errors.length, 0, errors.join('\n'));
    // Topics-only (the default) keeps every topic shift and asks for no target.
    eq(result.topics.times.length, 8, 'topics mode keeps all eight topics');
    deq(result.topics.times, [0, 60, 120, 300, 600, 900, 1800, 3540]);
    eq(result.topics.coverageEnd, 3600);
    ok(!/Aim for chapters/.test(result.topics.system), 'topics mode must not ask for a target length');
    eq(result.topics.cfg.mode, 'topics');
    eq(result.topics.calls, 2, 'an hour of transcript is read in two windows');
    // Percent: 10% of an hour = 6 minutes; nearby topics fold, closing stays.
    deq(result.percent.times, [0, 600, 1800, 3540]);
    eq(result.percent.titles[result.percent.titles.length - 1], 'Closing');
    ok(result.percent.system.includes('Aim for chapters about 6 minutes long'), 'percent prompt must state the 6 minute target');
    ok(result.percent.system.includes(result.hintPercent), 'generator prompt must carry the shared length hint');
    eq(result.percent.cfg.mode, 'percent');
    eq(result.percent.cfg.pct, 10);
    deq(result.percent.times, result.mergeA, 'generator result must equal the shared merge pass');
    // Minutes: 5 minutes = 300 s.
    deq(result.minutes.times, [0, 300, 600, 900, 1800, 3540]);
    ok(result.minutes.system.includes('Aim for chapters about 5 minutes long'), 'minutes prompt must state the 5 minute target');
    eq(result.minutes.titles[result.minutes.titles.length - 1], 'Closing');
    // Per-file sets stay stable: switching back to topics restores every topic.
    eq(result.back.times.length, 8, 'switching back to topics must not keep a merged set');
    // Stored values are clamped and unknown modes ignored.
    eq(result.clamp.mode, 'topics');
    eq(result.clamp.pct, 50);
    eq(result.clamp.mins, 0.5);
    // YouTube generator: the same setting reaches the real entry point.
    deq(result.topicsB.times, [0, 60, 120, 300, 480, 600, 870]);
    ok(result.topicsB.duration > 0, 'the seeded transcript must report a duration');
    eq(result.topicsB.titles.length, 7);
    eq(result.percentB.times.length, 4, 'percent mode must fold the YouTube chapter set');
    deq(result.percentB.times, result.mergeB, 'YouTube chapters must equal the shared merge pass for its duration');
    ok(result.percentB.callsAfter > result.percentB.callsBefore, 'changing the setting must regenerate, not reuse the previous cache entry');
    eq(result.percentB.titles[result.percentB.titles.length - 1], 'Topic 7');
    // Local file: strip and saved set follow the setting too.
    eq(result.target.local, true);
    ok(result.target.duration > 0, 'the local fixture must report a duration');
    eq(result.topicsLocal.ok, true);
    eq(result.topicsLocal.strip.ai, 4, 'topics mode keeps four local chapters');
    eq(result.topicsLocal.saved.length, 4);
    eq(result.percentLocal.ok, true);
    eq(result.percentLocal.strip.ai, 2, 'percent mode folds the local set to two chapters');
    eq(result.percentLocal.saved.length, 2);
    deq(result.percentLocal.saved.map(c => c.t), result.mergeLocal, 'local saved chapters must equal the shared merge pass');
    eq(result.percentLocal.saved[0].title, 'Opening topic');
    eq(result.percentLocal.saved[1].title, 'Closing topic');
    eq(uiStrip.ai, 2, 'the strip on screen shows the merged set');
    eq(uiStrip.n, 2);

    // A long chapter name uses the chip's whole width; only CSS ellipsis cuts
    // it (the old label builder sliced the string at 40 characters).
    const stripFit = await page.evaluate(() => {
      const long = 'Cast talk: BLG vs T1 commentary and Fake news round-up with extra words '
        .repeat(3).trim();
      window.__deck25.chapterStripPaint(0, [{ t: 0, title: long }, { t: 60, title: 'Short topic' }], false, null);
      const strip = document.querySelector('.screen-frame[data-slot="0"] .deck-chapters');
      const chip = strip && strip.querySelector('button[data-t]');
      const name = chip && chip.querySelector('.chap-name');
      if (!chip || !name) return null;
      const c = chip.getBoundingClientRect(), n = name.getBoundingClientRect();
      return {
        text: name.textContent, full: name.textContent === long,
        gap: Math.round(c.right - n.right), width: Math.round(n.width), chipWidth: Math.round(c.width),
        clipped: name.scrollWidth > name.clientWidth + 1,
        overflow: getComputedStyle(name).textOverflow
      };
    });
    ok(stripFit, 'the chapter strip must render the long title');
    eq(stripFit.full, true, 'the label keeps every character of the title');
    ok(stripFit.gap >= 0 && stripFit.gap <= 12, 'the label reaches the chip edge, gap ' + stripFit.gap + 'px');
    eq(stripFit.overflow, 'ellipsis');
    ok(stripFit.clipped, 'a title wider than the chip is clipped by CSS, not by a character cap (' + stripFit.width + '/' + stripFit.chipWidth + 'px)');
    await page.locator('.screen-frame[data-slot="0"] .deck-chapters').screenshot({ path: path.join(OUT, 'chapter-length-strip-fit.png'), animations: 'disabled' });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks, assertLog, uiStrip, stripFit, ...result }, null, 2));
    passed = true;
    console.log('PASS ' + checks + ' preferred-chapter-length checks');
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
