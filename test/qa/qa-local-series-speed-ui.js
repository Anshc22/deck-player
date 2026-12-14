'use strict';
// Local series speed learning: changing speed on one episode makes every
// episode of the same series open at that speed (learned like channel
// speeds); a different series keeps the local default. Real fixture file
// hardlinked under three names. Silent QA: no audio reaches the speakers.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const { resolveTvFixture } = require('./lib/tv-fixture');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/local-series-speed');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA_DIR = path.join(OUT, 'media');
const SOURCE = resolveTvFixture();
const EP1 = path.join(MEDIA_DIR, 'SeriesAlpha.2026.S01E01.720p.WEBRip.mkv');
const EP2 = path.join(MEDIA_DIR, 'SeriesAlpha.2026.S01E02.720p.WEBRip.mkv');
const OTHER = path.join(MEDIA_DIR, 'OtherShow.2026.S01E01.720p.WEBRip.mkv');

function link(target) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  try { fs.rmSync(target, { force: true }); } catch (_) {}
  fs.linkSync(SOURCE, target); // never a 400 MB copy, never a changed original
}

(async () => {
  if (!fs.existsSync(SOURCE)) throw new Error('Missing TV fixture: ' + SOURCE);
  fs.mkdirSync(OUT, { recursive: true });
  link(EP1); link(EP2); link(OTHER);
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let passed = false;
  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    const result = await page.evaluate(async ({ ep1, ep2, other }) => {
      window.DeckStartup.all();
      localStorage.removeItem('deck_speed_defaults_v1');
      localStorage.removeItem('deck_localplayer_v1');
      try { localStorage.setItem('deck_chan_speed_auto', '1'); } catch (_) {}
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const video = () => document.querySelector('.screen-frame[data-slot="0"] .nv-main');
      const load = async (file) => {
        await window.__deck25.loadUrlSlot('file:///' + file.replace(/\\/g, '/'), 0);
        for (let n = 0; n < 200; n++) {
          const v = video();
          if (v && v.readyState >= 1 && v._deckInfo && v._deckInfo.duration > 0) return true;
          await sleep(100);
        }
        return false;
      };
      const out = {};
      out.keyFn = [
        window.__deck25.localSeriesKey('file:///tv/SeriesAlpha.2026.S01E01.720p.WEBRip.mkv'),
        window.__deck25.localSeriesKey('file:///tv/SeriesAlpha.2026.S01E02.720p.WEBRip.mkv'),
        window.__deck25.localSeriesKey('file:///anime/[SubsPlease] Frieren - 08 [1080p].mkv'),
        window.__deck25.localSeriesKey('file:///movies/Dune.Part.Two.2024.2160p.WEBRip.mkv')
      ];
      out.ep1Loaded = await load(ep1);
      out.before = window.__deck25.pbSpeedDefault(0);
      window.__deck25.pbSpeedNudge(0, 1.5);
      await sleep(2200); // learn debounce (1200ms) + save
      out.stored = JSON.parse(localStorage.getItem('deck_speed_defaults_v1') || '{}');
      out.ep2Loaded = await load(ep2);
      out.after2 = window.__deck25.pbSpeedDefault(0);
      out.rate2 = 0;
      for (let n = 0; n < 50; n++) {
        const v = video();
        if (v && Math.abs(v.playbackRate - 2.5) < 0.01) { out.rate2 = v.playbackRate; break; }
        await sleep(100);
      }
      if (!out.rate2) { const v = video(); out.rate2 = v ? v.playbackRate : 0; }
      try { window.__deck25.plKey('+'); } catch (_) {}
      out.ratePlus = 0;
      for (let n = 0; n < 30; n++) { const v = video(); if (v && Math.abs(v.playbackRate - 2.6) < 0.01) { out.ratePlus = v.playbackRate; break; } await sleep(100); }
      if (!out.ratePlus) { const v = video(); out.ratePlus = v ? v.playbackRate : 0; }
      try { window.__deck25.plKey('='); } catch (_) {}
      out.rateReset = 0;
      for (let n = 0; n < 30; n++) { const v = video(); if (v && Math.abs(v.playbackRate - 1) < 0.01) { out.rateReset = v.playbackRate; break; } await sleep(100); }
      if (!out.rateReset) { const v = video(); out.rateReset = v ? v.playbackRate : 0; }
      out.otherLoaded = await load(other);
      out.otherDefault = window.__deck25.pbSpeedDefault(0);
      return out;
    }, { ep1: EP1, ep2: EP2, other: OTHER });

    await check('Series key derivation groups episodes and strips quality noise', async () => {
      const [a, b, anime, movie] = result.keyFn;
      assert.equal(a.key, b.key, 'S01E01 and S01E02 must share one series key');
      assert.ok(a.key.startsWith('series:') && a.name.includes('SeriesAlpha'), JSON.stringify(a));
      assert.ok(anime && anime.key.startsWith('series:') && anime.name.includes('Frieren'), JSON.stringify(anime));
      assert.ok(movie && movie.key.includes('dune part two'), JSON.stringify(movie));
    });
    await check('Episode 1 loads with no series default yet', async () => {
      assert.equal(result.ep1Loaded, true);
      assert.ok(!result.before || result.before.src !== 'channel', JSON.stringify(result.before));
    });
    await check('Changing speed on episode 1 learns the series speed', async () => {
      const chan = result.stored.chan || {};
      const hit = Object.keys(chan).find(k => k.startsWith('series:'));
      assert.ok(hit, 'expected a series: key in ' + JSON.stringify(chan));
      assert.equal(chan[hit].v, 2.5);
    });
    await check('Episode 2 opens at the learned series speed', async () => {
      assert.equal(result.ep2Loaded, true);
      assert.deepEqual([result.after2 && result.after2.v, result.after2 && result.after2.src], [2.5, 'channel']);
      assert.equal(result.rate2, 2.5, 'native player rate should be the learned speed');
    });
    await check('Local speed keys (+ and =) drive the player via their bindings', async () => {
      assert.equal(result.ratePlus, 2.6, 'pressing + (shift+= default) steps speed by 0.1 from the learned 2.5');
      assert.equal(result.rateReset, 1, 'pressing = resets speed to 1x');
    });
    await check('A different series keeps the local default', async () => {
      assert.equal(result.otherLoaded, true);
      assert.ok(!result.otherDefault || result.otherDefault.v !== 2.5, JSON.stringify(result.otherDefault));
    });
    await check('No page errors', async () => assert.deepEqual(errors, []));

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors, result }, null, 2));
    passed = true;
    console.log('PASS ' + checks.length + ' local series speed checks');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    throw error;
  } finally {
    await app.close();
    if (passed) {
      fs.rmSync(PROFILE, { recursive: true, force: true });
      fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
