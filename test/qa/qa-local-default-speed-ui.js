'use strict';
// Local files default speed: Settings ▸ Playback "Local files default speed"
// (appSettings.speedLocal) must beat a stale learned platform layer
// (deck_speed_defaults_v1.plat.local). spdDefault consulted plat BEFORE the
// appSettings fallback, so plat.local=1.75 silently overrode a saved
// speedLocal=2 (user report 2026-12-12). The two stores now mirror: opening
// Settings (or saving it) syncs plat from the selects, and changing the
// pbPlatSpeed-local select mirrors back into appSettings. A per-video
// remembered speed still wins over both. Real fixture file hardlinked under
// two names. Silent QA: no audio reaches the speakers.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const { resolveTvFixture } = require('./lib/tv-fixture');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/local-default-speed');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA_DIR = path.join(OUT, 'media');
const SOURCE = resolveTvFixture();
const EP1 = path.join(MEDIA_DIR, 'LocalSpeedEp1.mkv');
const EP2 = path.join(MEDIA_DIR, 'LocalSpeedEp2.mkv');

function link(target) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  try { fs.rmSync(target, { force: true }); } catch (_) {}
  fs.linkSync(SOURCE, target);
}

(async () => {
  if (!fs.existsSync(SOURCE)) throw new Error('Missing TV fixture: ' + SOURCE);
  fs.mkdirSync(OUT, { recursive: true });
  if (!process.env.DECK_TEST_PROFILE) fs.rmSync(PROFILE, { recursive: true, force: true });
  link(EP1); link(EP2);
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let passed = false;
  let result = null;
  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    result = await page.evaluate(async ({ ep1, ep2 }) => {
      window.DeckStartup.all();
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      // Stale learned platform layer + saved app defaults (the reported state).
      localStorage.setItem('deck_speed_defaults_v1', JSON.stringify({ chan: {}, plat: { local: 1.75, youtube: 1.25 } }));
      localStorage.removeItem('deck_speed_mem_v1');
      localStorage.removeItem('deck_chan_prefs_v1');
      await window.deck.setSettings({ speedLocal: 2, speedYoutube: 1.5 });
      await sleep(500);
      // Opening Settings self-heals the stale plat layer from the selects.
      document.getElementById('settingsBtn')?.click();
      await sleep(900);
      document.getElementById('settingsSave')?.dispatchEvent(new CustomEvent('deck-settings-saved', { bubbles: true }));
      await sleep(300);
      const out = {};
      out.platAfterSync = JSON.parse(localStorage.getItem('deck_speed_defaults_v1') || '{}').plat || {};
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
      const rateOf = async (want) => {
        for (let n = 0; n < 50; n++) {
          const v = video();
          if (v && Math.abs(v.playbackRate - want) < 0.01) return v.playbackRate;
          await sleep(100);
        }
        const v = video();
        return v ? v.playbackRate : 0;
      };
      out.ep1Loaded = await load(ep1);
      out.rateEp1 = await rateOf(2);
      out.pbDefEp1 = window.__deck25.pbSpeedDefault(0);
      // The pbPlatSpeed-local select mirrors back into appSettings + the
      // "Local files default speed" select.
      const sel = document.getElementById('pbPlatSpeed-local');
      out.hasPlatSel = !!sel;
      if (sel) { sel.value = '1.25'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      await sleep(700);
      out.speedLocalAfterMirror = (await window.deck.getSettings()).speedLocal;
      out.setSpeedLocalAfterMirror = document.getElementById('setSpeedLocal')?.value;
      out.ep2Loaded = await load(ep2);
      out.rateEp2 = await rateOf(1.25);
      // Per-video remembered speed still wins over the platform/default.
      // EP1 has no saved speed yet, so it now follows the mirrored 1.25;
      // nudging it to 1.5 saves a per-file speed that must then win.
      await load(ep1);
      out.rateEp1Again = await rateOf(1.25);
      window.__deck25.pbSpeedNudge(0, 0.25);
      await sleep(2200); // per-item mem debounce
      out.rateAfterNudge = await rateOf(1.5);
      out.ep1Reloaded = await load(ep1);
      out.rateEp1Mem = await rateOf(1.5);
      return out;
    }, { ep1: EP1, ep2: EP2 });

    await check('Opening/saving Settings syncs plat layer from the default-speed selects', async () => {
      assert.equal(result.platAfterSync.local, 2, 'stale plat.local=1.75 must be overwritten by speedLocal=2: ' + JSON.stringify(result.platAfterSync));
      assert.equal(result.platAfterSync.youtube, 1.5, 'stale plat.youtube=1.25 must be overwritten by speedYoutube=1.5');
    });
    await check('Local file with no own speed opens at the Local files default (2x)', async () => {
      assert.equal(result.ep1Loaded, true);
      assert.equal(result.rateEp1, 2, 'native rate should be speedLocal=2, got ' + result.rateEp1 + ' via ' + JSON.stringify(result.pbDefEp1));
    });
    await check('pbPlatSpeed-local mirrors into appSettings and the default-speed select', async () => {
      assert.equal(result.hasPlatSel, true);
      assert.equal(result.speedLocalAfterMirror, 1.25);
      assert.equal(result.setSpeedLocalAfterMirror, '1.25');
      assert.equal(result.ep2Loaded, true);
      assert.equal(result.rateEp2, 1.25, 'fresh local file should follow the mirrored default');
    });
    await check('Per-video remembered speed still wins over the local default', async () => {
      assert.equal(result.ep1Reloaded, true);
      assert.equal(result.rateEp1Mem, 1.5, 'remembered per-file speed must beat platform/default');
    });
    await check('No page errors', async () => assert.deepEqual(errors, []));

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors, result }, null, 2));
    passed = true;
    console.log('PASS ' + checks.length + ' local default speed checks');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors, result }, null, 2));
    throw error;
  } finally {
    await app.close();
    if (passed) {
      fs.rmSync(PROFILE, { recursive: true, force: true });
      fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
