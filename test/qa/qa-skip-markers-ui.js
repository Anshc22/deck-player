'use strict';
// Skip Intro / Skip Credits for local files, end to end on a real episode:
// the AI reads the file's subtitles once, the ranges are remembered per show,
// the button seeks when clicked, auto-skip follows the setting, and the second
// episode of the show reuses the remembered ranges without another AI call.
// Local auto chapters (Settings ▸ AI ▸ Auto-create chapters) are checked on
// the same fixture. Silent QA: no audio reaches the speakers.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checks: assertLog } = require('./lib/assert-checks');
const { launch } = require('./lib/audit-app');
const { resolveTvFixture } = require('./lib/tv-fixture');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/skip-markers');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA_DIR = path.join(OUT, 'media');
const SOURCE = resolveTvFixture();
const EP1 = path.join(MEDIA_DIR, 'SampleShow.2026.S01E04.720p.WEBRip.mkv');
const EP2 = path.join(MEDIA_DIR, 'SampleShow.2026.S01E05.720p.WEBRip.mkv');
const FFMPEG = process.env.FFMPEG || (() => {
  try { return require('node:child_process').execFileSync('where', ['ffmpeg'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim(); } catch (e) { return ''; }
})();

function link(source, target) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  try { fs.rmSync(target, { force: true }); } catch (e) { /* a stale link is fine */ }
  fs.linkSync(source, target); // never a 400 MB copy, never a changed original
}
// English subtitle sidecar taken from the episode itself: the feature reads
// the same SRT a user would place beside the file.
function sidecar(source, target) {
  if (!FFMPEG) throw new Error('ffmpeg is required to read the fixture subtitles');
  require('node:child_process').execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', source, '-map', '0:s:1', '-c:s', 'srt', target], { stdio: 'pipe' });
  if (!fs.existsSync(target) || fs.statSync(target).size < 1000) throw new Error('fixture has no usable English subtitle track');
}

(async () => {
  if (!fs.existsSync(SOURCE)) throw new Error('Missing TV fixture: ' + SOURCE);
  fs.mkdirSync(OUT, { recursive: true });
  link(SOURCE, EP1);
  link(SOURCE, EP2);
  sidecar(SOURCE, path.join(MEDIA_DIR, 'SampleShow.2026.S01E04.720p.WEBRip.en.srt'));
  sidecar(SOURCE, path.join(MEDIA_DIR, 'SampleShow.2026.S01E05.720p.WEBRip.en.srt'));
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    const result = await page.evaluate(async ({ ep1, ep2 }) => {
      window.DeckStartup.all();
      localStorage.removeItem('deck_localplayer_v1');
      localStorage.removeItem('deck_skip_markers_v1');
      localStorage.removeItem('deck_ai_chapters_local_v1');
      localStorage.setItem('deck_ai_key', 'test-key');
      localStorage.setItem('deck_ai_model', 'test-skip-model');
      localStorage.setItem('deck_ai_base', 'http://127.0.0.1:1/v1');
      localStorage.setItem('deck_skip_markers', '0');       // no background analysis during load
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const video = () => document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      const load = async (file) => {
        await window.__deck25.loadUrlSlot('file:///' + file.replace(/\\/g, '/'), 0);
        for (let n = 0; n < 200; n++) {
          const v = video();
          if (v && v.readyState >= 1 && v._deckInfo && v._deckInfo.duration > 0) return v;
          await sleep(100);
        }
        throw new Error('fixture did not load: ' + file);
      };
      const seek = async (sec) => {
        const v = video();
        v.currentTime = sec;
        for (let n = 0; n < 60; n++) {
          if (!v.seeking && Math.abs(v.currentTime - sec) < 1.5) break;
          await sleep(100);
        }
        await sleep(450); // let timeupdate paint the skip button
      };

      // ── episode 1: analyze the real subtitles once ──
      const ep1Video = await load(ep1);
      const duration = ep1Video.duration;
      const track = Array.from(ep1Video.querySelectorAll('track')).find(t => t._deckSub);
      const sub = await window.__deck25.subAITranscript(0);
      const requests = [];
      const chat = async messages => {
        requests.push(messages);
        // A "previously on" montage sits between the titles and the episode.
        return JSON.stringify({ intro: { start: 0, end: 72 }, recap: { start: 80, end: 150 }, credits: { start: Math.round(duration - 90), end: Math.round(duration) } });
      };
      localStorage.setItem('deck_skip_markers', '1');
      const markers = await window.__deck25.skipMarkersDetect(0, { chat, force: true });
      await sleep(400);
      const stored = JSON.parse(localStorage.getItem('deck_skip_markers_v1') || '{}');
      const showKey = window.__deck25.skipShowKey(ep1), showKey2 = window.__deck25.skipShowKey(ep2);
      const ask = requests[0] || [];
      const askUser = ask.find(m => m.role === 'user') ? JSON.parse(ask.find(m => m.role === 'user').content) : null;
      const askSystem = ask.find(m => m.role === 'system') ? ask.find(m => m.role === 'system').content : '';

      // ── the button while the intro plays ──
      await seek(10);
      const atIntro = window.__deck25.skipMarkersState(0);
      const btn = document.querySelector('.screen-frame[data-slot="0"] .nv-skipmark');
      const style = btn ? getComputedStyle(btn) : null;
      const shotIntro = { hidden: btn ? btn.hidden : null, text: btn ? btn.textContent : '', display: style ? style.display : '', bottom: style ? style.bottom : '' };
      const clicked = window.__deck25.skipMarkersClick(0);
      await sleep(500);
      const afterIntro = { t: video().currentTime, state: window.__deck25.skipMarkersState(0) };

      // ── recap: the "previously on" montage after the titles ──
      await seek(100);
      const atRecap = window.__deck25.skipMarkersState(0);
      const btnRecap = document.querySelector('.screen-frame[data-slot="0"] .nv-skipmark');
      const shotRecap = { hidden: btnRecap ? btnRecap.hidden : null, text: btnRecap ? btnRecap.textContent : '' };
      const clickedRecap = window.__deck25.skipMarkersClick(0);
      const recapSeekAt = video().currentTime;
      await sleep(500);
      const afterRecap = { t: video().currentTime, state: window.__deck25.skipMarkersState(0) };

      // ── credits ──
      // Isolate the skip from end-of-file navigation: both episodes live in
      // this folder, so the credits seek (the very end) otherwise auto-advances
      // to the preloaded next file before the time is read.
      localStorage.setItem('deck_localplayer_v1', JSON.stringify({ autoNext: false }));
      await seek(Math.max(0, duration - 60));
      const atCredits = window.__deck25.skipMarkersState(0);
      const clickedCredits = window.__deck25.skipMarkersClick(0);
      const creditsSeekAt = video().currentTime;
      await sleep(500);
      const afterCredits = { t: video().currentTime, state: window.__deck25.skipMarkersState(0) };

      // ── auto-skip follows its own setting (default off) ──
      localStorage.setItem('deck_skip_markers_auto', '1');
      await seek(5);
      const auto = { t: video().currentTime, state: window.__deck25.skipMarkersState(0) };
      localStorage.setItem('deck_skip_markers_auto', '0');
      await seek(5);
      const manual = { t: video().currentTime, state: window.__deck25.skipMarkersState(0) };

      // ── episode 2 of the show: remembered, no new AI call ──
      const callsBefore = requests.length;
      const ep2Video = await load(ep2);
      await sleep(1800);
      const inherited = window.__deck25.skipMarkersFor(0);
      await seek(10);
      const ep2State = window.__deck25.skipMarkersState(0);
      const ep2Calls = requests.length - callsBefore;

      // ── local auto chapters from the same subtitle track ──
      const autoCalls = [];
      const chapterChat = async messages => {
        const user = JSON.parse(messages.find(m => m.role === 'user').content);
        autoCalls.push(user);
        const at = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
        return at(user.window.from) + ' Opening scene\n' + at(Math.max(user.window.from, user.window.to - 120)) + ' Later scene';
      };
      localStorage.setItem('deck_ai_autochap', '0');
      const autoOff = await window.__deck25.localAutoChapters(0, { chat: chapterChat });
      localStorage.setItem('deck_ai_autochap', '1');
      const autoOn = await window.__deck25.localAutoChapters(0, { chat: chapterChat });
      await sleep(600);
      const strip = window.__deck25.aiStripState(0);
      const native = window.__deck25.chapters ? window.__deck25.chapters(0) : null;
      localStorage.setItem('deck_ai_autochap', '0');

      // ── the settings pane owns both switches ──
      window.__deck25.setxOpenAt('setSkipMarkers');
      await sleep(400);
      const row = document.getElementById('setSkipMarkers');
      const rowAuto = document.getElementById('setSkipMarkersAuto');
      const rowLabel = row ? (document.querySelector('label[for="setSkipMarkers"]') || {}).textContent || '' : '';
      const rowAutoLabel = rowAuto ? (document.querySelector('label[for="setSkipMarkersAuto"]') || {}).textContent || '' : '';
      const settings = {
        row: !!row, on: row ? row.checked : null,
        autoRow: !!rowAuto, autoOff: rowAuto ? rowAuto.checked === false : null,
        label: rowLabel, autoLabel: rowAutoLabel
      };

      return {
        duration, subSource: sub && sub.source, subLines: sub ? sub.segments.length : 0,
        subTail: sub ? sub.segments[sub.segments.length - 1].t : 0,
        trackCount: Array.from(ep1Video.querySelectorAll('track')).filter(t => t._deckSub).length,
        trackLabel: track ? track.label : '',
        markers, stored, showKey, showKey2, askSystem, askUser,
        atIntro, shotIntro, clicked, afterIntro,
        atRecap, shotRecap, clickedRecap, recapSeekAt, afterRecap,
        atCredits, clickedCredits, creditsSeekAt, afterCredits,
        auto, manual,
        inherited, ep2Calls, ep2State, ep2Duration: ep2Video.duration,
        autoOff, autoOn, autoCallCount: autoCalls.length, strip, native,
        settings
      };
    }, { ep1: EP1, ep2: EP2 });

    await page.screenshot({ path: path.join(OUT, 'skip-markers-player.png'), animations: 'disabled' });

    // A dedicated look at the recap button on the player, after the settings
    // pane is closed again.
    const recapShot = await page.evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const cancel = document.getElementById('settingsCancel');
      if (document.getElementById('settingsModal')?.classList.contains('open') && cancel) cancel.click();
      await sleep(350);
      const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      v.currentTime = 100;
      for (let n = 0; n < 40 && v.seeking; n++) await sleep(100);
      await sleep(500);
      return window.__deck25.skipMarkersState(0);
    });
    await page.screenshot({ path: path.join(OUT, 'skip-markers-recap.png'), animations: 'disabled' });

    assert.equal(errors.length, 0, errors.join('\n'));
    // Real episode, real subtitles.
    assert.ok(result.duration > 2000, 'fixture must be a full episode, got ' + result.duration);
    assert.ok(result.subLines > 200, 'subtitle track must carry a full episode, got ' + result.subLines);
    assert.match(result.subSource, /SRT(\/VTT)? sidecar/i);
    // The AI saw this episode's real cues, never the whole transcript.
    assert.match(result.askSystem, /intro/i);
    assert.match(result.askSystem, /recap/i);
    assert.match(result.askSystem, /credits/i);
    assert.ok(result.askUser && result.askUser.fileName, 'the model must receive the file identity');
    assert.ok(result.askUser.openingCues.split('\n').length >= 5);
    assert.ok(result.askUser.closingCues.split('\n').length >= 5);
    // Ranges are validated against the real duration and remembered per show.
    assert.deepEqual(result.markers.intro, { a: 0, b: 72 });
    assert.deepEqual(result.markers.recap, { a: 80, b: 150 });
    assert.equal(result.markers.credits.b, Math.round(result.duration));
    assert.equal(result.showKey, result.showKey2, 'both episodes of the show share one memory key');
    assert.match(result.showKey, /^show:sampleshow 2026/);
    assert.ok(result.stored[result.showKey], 'per-show markers must be stored');
    assert.ok(result.stored[result.showKey].intro && result.stored[result.showKey].credits);
    assert.deepEqual(result.stored[result.showKey].recap, { a: 80, b: 150 }, 'the recap is remembered with the show');
    assert.ok(result.stored['file:' + ('file:///' + EP1.replace(/\\/g, '/'))], 'per-file markers must be stored');
    // The button is the Netflix-style one: visible while the range plays.
    assert.equal(result.shotIntro.hidden, false);
    assert.equal(result.shotIntro.text, 'Skip Intro');
    assert.notEqual(result.shotIntro.display, 'none');
    assert.equal(result.atIntro.visible, true);
    assert.equal(result.atIntro.kind, 'intro');
    assert.equal(result.clicked, true);
    assert.ok(Math.abs(result.afterIntro.t - 72) < 2.5, 'Skip Intro seeks to the end of the intro, got ' + result.afterIntro.t);
    assert.equal(result.afterIntro.state.visible, false, 'the button hides after the jump');
    // The recap owns its own button between the titles and the episode.
    assert.equal(result.atRecap.visible, true);
    assert.equal(result.atRecap.kind, 'recap');
    assert.equal(result.atRecap.label, 'Skip Recap');
    assert.equal(result.shotRecap.hidden, false);
    assert.equal(result.shotRecap.text, 'Skip Recap');
    assert.equal(result.clickedRecap, true);
    assert.ok(Math.abs(result.recapSeekAt - 150) < 2.5, 'Skip Recap seeks to the end of the recap, got ' + result.recapSeekAt);
    assert.equal(result.afterRecap.state.visible, false, 'the recap button hides after the jump');
    assert.ok(result.afterRecap.t >= 148);
    assert.equal(result.atCredits.visible, true);
    assert.equal(result.atCredits.kind, 'credits');
    assert.equal(result.atCredits.label, 'Skip Credits');
    assert.equal(result.clickedCredits, true);
    assert.ok(result.creditsSeekAt > result.duration - 6, 'Skip Credits seeks to the end of the file, got ' + result.creditsSeekAt);
    assert.ok(result.afterCredits.t > result.duration - 6, 'Skip Credits stays at the end, got ' + result.afterCredits.t);
    // Auto-skip: off by default, jumps when switched on.
    assert.ok(result.manual.t < 10, 'default keeps the button instead of jumping, got ' + result.manual.t);
    assert.ok(result.auto.t > 60, 'auto-skip jumps past the intro, got ' + result.auto.t);
    assert.equal(result.auto.state.visible, false);
    // Second episode reuses the show's ranges with no further AI request.
    assert.equal(result.ep2Calls, 0, 'a remembered show must not call the model again');
    assert.ok(result.inherited && result.inherited.inherited, 'episode 2 inherits the show ranges');
    assert.deepEqual(result.inherited.intro, { a: 0, b: 72 });
    assert.deepEqual(result.inherited.recap, { a: 80, b: 150 });
    assert.equal(result.ep2State.visible, true);
    assert.equal(result.ep2State.label, 'Skip Intro');
    assert.ok(Math.abs(result.ep2Duration - result.duration) < 1, 'the two episodes are the same fixture length');
    // Local auto chapters follow Settings ▸ AI ▸ Auto-create chapters.
    assert.equal(result.autoOff, false);
    assert.equal(result.autoOn, true, 'auto chapters must generate for a local file when the setting is on');
    assert.ok(result.autoCallCount >= 1);
    assert.ok(result.strip && result.strip.ai >= 2, 'the local chapter strip must show the AI set');
    assert.ok(result.native && result.native.length >= 2);
    assert.equal(/^Chapter \d+$/.test(result.native[0].title), false);
    // Settings ▸ Playback.
    assert.equal(result.settings.row, true);
    assert.equal(result.settings.on, true);
    assert.equal(result.settings.autoRow, true);
    assert.equal(result.settings.autoOff, true);
    assert.match(result.settings.label, /Skip intro, recap and credits on local files/);
    assert.match(result.settings.autoLabel, /Skip those ranges automatically/);
    // The button is on the player while the recap plays.
    assert.equal(recapShot.kind, 'recap');
    assert.equal(recapShot.label, 'Skip Recap');
    assert.equal(recapShot.visible, true);

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: 66, assertLog, recapShot, ...result }, null, 2));
    passed = true;
    console.log('PASS 66 skip-intro/recap/credits + local auto chapters checks');
  } finally {
    await app.close();
    if (passed) {
      fs.rmSync(PROFILE, { recursive: true, force: true });
      fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
    }
  }
})().catch(error => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
