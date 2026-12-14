'use strict';
// Local-file subtitles in fullscreen: the track must survive a fullscreen
// transition (and a media reload) instead of silently going off, and an
// explicit Off must never be overridden. Also checks that the chapter strip
// no longer bleeds over the picture in slot fullscreen.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/sub-fullscreen-guard');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA = path.join(OUT, 'Subs Guard.mp4');
const SRT = path.join(OUT, 'Subs Guard.en.srt');

function fixture() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(MEDIA)) {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', MEDIA], { stdio: 'pipe' });
  }
  fs.writeFileSync(SRT, [
    '1', '00:00:00,000 --> 00:00:04,000', 'First subtitle line in fullscreen.', '',
    '2', '00:00:04,000 --> 00:00:08,000', 'Second subtitle line in fullscreen.', ''
  ].join('\n'));
}

const STATE = `(() => {
  const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main');
  const strip = document.querySelector('.screen-frame[data-slot="0"] .deck-chapters');
  return {
    fs: document.fullscreenElement ? document.fullscreenElement.className : null,
    modes: v ? Array.from(v.textTracks).map(t => ({ label: t.label, mode: t.mode, cues: t.cues ? t.cues.length : 0 })) : null,
    active: v ? Array.from(v.textTracks).flatMap(t => Array.from(t.activeCues || []).map(c => c.text)) : null,
    want: window.__deck25.subWant(0),
    els: v ? Array.from(v.querySelectorAll('track')).filter(t => t._deckSub).map(t => ({ key: t._deckKey, rebuilt: t._deckSubRebuilt || null })) : null,
    strip: strip ? getComputedStyle(strip).display : 'absent',
    status: (document.getElementById('errorLine') || {}).textContent || ''
  };
})()`;

(async () => {
  fixture();
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  const state = () => page.evaluate(STATE);
  const allow = async () => { await page.keyboard.press('Shift'); };
  const enterWrap = async () => {
    await allow();
    await page.evaluate(async () => { await document.querySelector('.screen-frame[data-slot="0"] .nv-wrap').requestFullscreen(); });
    await page.waitForTimeout(500);
  };
  const exitAll = async () => {
    await page.evaluate(async () => {
      for (let n = 0; n < 4 && document.fullscreenElement; n++) {
        try { await document.exitFullscreen(); } catch (e) {}
        await new Promise((r) => setTimeout(r, 250));
      }
    });
    await page.waitForTimeout(500);
  };
  try {
    await page.evaluate(async (m) => {
      window.DeckStartup.all();
      localStorage.removeItem('deck_localplayer_v1');
      await window.__deck25.loadUrlSlot('file:///' + m.replace(/\\/g, '/'), 0);
      for (let n = 0; n < 120 && !window.__deck25.slotInfo(0)?.file; n++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 1800));
      const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      v.currentTime = 2;
      v.pause();
    }, MEDIA);
    await page.waitForTimeout(500);
    const out = {};
    out.window = await state();
    await page.screenshot({ path: path.join(OUT, '1-window.png'), animations: 'disabled' });

    // 1. Track stolen during the transition: the guard puts it back.
    await enterWrap();
    await page.evaluate(() => { document.querySelector('.screen-frame[data-slot="0"] .nv-main').textTracks[0].mode = 'disabled'; });
    out.afterSteal = await state();
    await page.waitForTimeout(1100);
    out.afterGuard = await state();
    await page.screenshot({ path: path.join(OUT, '2-fullscreen-restored.png'), animations: 'disabled' });
    await exitAll();

    // 2. Track element lost (player rebuilt): re-created from stored text.
    out.oldKey = await page.evaluate(() => {
      const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      const el = Array.from(v.querySelectorAll('track')).filter((t) => t._deckSub)[0];
      const key = el ? el._deckKey : null;
      if (el) el.remove();
      return key;
    });
    out.afterRemove = await state();
    await enterWrap();
    await page.waitForTimeout(900);
    out.afterRebuild = await state();
    await page.screenshot({ path: path.join(OUT, '3-fullscreen-rebuilt.png'), animations: 'disabled' });
    await exitAll();

    // 3. Explicit Off survives fullscreen in both directions.
    await page.evaluate(() => window.__deck25.subSet(0, -1));
    await page.waitForTimeout(300);
    out.afterOff = await state();
    await enterWrap();
    await page.waitForTimeout(900);
    out.offFullscreen = await state();
    await page.screenshot({ path: path.join(OUT, '4-fullscreen-off.png'), animations: 'disabled' });
    await exitAll();

    // 4. Choosing a track again turns the guard back on.
    await page.evaluate(() => window.__deck25.subSet(0, 0));
    await page.waitForTimeout(300);
    await enterWrap();
    await page.waitForTimeout(900);
    out.backOnFullscreen = await state();
    await page.screenshot({ path: path.join(OUT, '5-fullscreen-back-on.png'), animations: 'disabled' });
    await exitAll();

    // 6. A track that is already showing (e.g. the shifted copy the subtitle
    //    shift makes) must never be replaced by the guard.
    out.foreign = await page.evaluate(() => {
      const v = document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      const old = Array.from(v.querySelectorAll('track')).filter((t) => t._deckSub)[0];
      const url = URL.createObjectURL(new Blob(['WEBVTT\n\n00:00:00.000 --> 00:00:08.000\nShifted copy line.\n'], { type: 'text/vtt' }));
      const nv = document.createElement('track');
      nv.kind = 'subtitles'; nv.label = 'Shifted copy'; nv.srclang = 'en'; nv.src = url;
      if (old) old.remove();
      v.appendChild(nv);
      nv.track.mode = 'showing';
      return { label: nv.label };
    });
    await enterWrap();
    await page.waitForTimeout(900);
    out.foreignFullscreen = await state();
    await page.screenshot({ path: path.join(OUT, '6-fullscreen-foreign-track.png'), animations: 'disabled' });
    await exitAll();

    // 7. Chapter strip must not bleed over the picture in slot fullscreen.
    await page.evaluate(() => window.__deck25.chapterStripPaint(0, [
      { t: 0, title: 'Opening' }, { t: 3, title: 'Second topic' }, { t: 6, title: 'Closing' }
    ], true, null));
    await page.waitForTimeout(300);
    out.stripWindow = await state();
    await allow();
    await page.evaluate(() => window.__deck25.fullscreenFrame(0, false));
    await page.waitForTimeout(1100);
    out.stripSlotFullscreen = await state();
    await page.screenshot({ path: path.join(OUT, '7-slot-fullscreen-strip-hidden.png'), animations: 'disabled' });
    await exitAll();
    out.stripBack = await state();

    assert.equal(errors.length, 0, 'no page errors');
    // baseline
    assert.ok(out.window.modes && out.window.modes[0].mode === 'showing', 'sidecar auto-shows in the window');
    assert.ok(out.window.modes[0].cues >= 2, 'sidecar cues are parsed');
    assert.match(String(out.window.active), /First subtitle line/);
    assert.ok(out.window.want && out.window.want.key, 'wanted track remembered');
    // guard restores a stolen track across fullscreen
    assert.equal(out.afterSteal.modes[0].mode, 'disabled', 'test really disabled the track');
    assert.equal(out.afterGuard.modes[0].mode, 'showing', 'fullscreen transition restores the subtitle track');
    assert.match(String(out.afterGuard.active), /First subtitle line/, 'cue renders again after the guard');
    // rebuilt element
    assert.equal(out.afterRemove.els.length, 0, 'test really removed the track element');
    assert.equal(out.afterRebuild.els.length, 1, 'track element re-created');
    assert.equal(out.afterRebuild.els[0].key, out.oldKey, 'rebuilt track keeps its source key');
    assert.ok(out.afterRebuild.els[0].rebuilt, 'rebuilt by the guard');
    assert.equal(out.afterRebuild.modes[0].mode, 'showing', 'rebuilt track is showing');
    assert.match(String(out.afterRebuild.active), /First subtitle line/, 'rebuilt track renders its cue');
    // Off is respected
    assert.equal(out.offFullscreen.modes[0].mode, 'hidden', 'explicit Off is not overridden in fullscreen');
    assert.equal(out.offFullscreen.want.off, true, 'Off state recorded');
    assert.ok(out.offFullscreen.modes.every((m) => m.mode !== 'showing'), 'nothing shows while Off');
    // back on
    assert.equal(out.backOnFullscreen.modes[0].mode, 'showing', 'choosing a track again shows it in fullscreen');
    assert.match(String(out.backOnFullscreen.active), /First subtitle line/);
    // a live foreign track is never replaced
    assert.equal(out.foreignFullscreen.modes.length, 1, 'the showing copy stays the only track');
    assert.equal(out.foreignFullscreen.modes[0].label, 'Shifted copy', 'guard does not replace a track that is showing');
    assert.equal(out.foreignFullscreen.modes[0].mode, 'showing', 'the showing copy stays on');
    assert.equal(out.foreignFullscreen.els.length, 0, 'no Deck track was re-created over it');
    // chapter strip
    assert.notEqual(out.stripWindow.strip, 'none', 'chapter strip visible in the window');
    assert.equal(out.stripSlotFullscreen.strip, 'none', 'chapter strip hidden in slot fullscreen');
    assert.match(String(out.stripSlotFullscreen.active), /Shifted copy line/, 'subtitles still render in slot fullscreen');
    assert.notEqual(out.stripBack.strip, 'none', 'chapter strip returns after fullscreen');

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: 21, result: out, errors }, null, 2));
    passed = true;
    console.log('PASS 21 subtitle fullscreen checks');
  } finally {
    await app.close();
    if (passed) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch((error) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
