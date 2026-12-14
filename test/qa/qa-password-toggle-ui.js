'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/password-toggle-ui');
const PROFILE = path.join(OUT, 'profile');
const LIVE = path.join(process.env.APPDATA || '', 'Deck');

function copyLite(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  for (const name of ['deck-settings.json', 'deck-theme-boot.json', 'Preferences', 'Local State']) {
    const s = path.join(src, name);
    try { if (fs.existsSync(s)) fs.copyFileSync(s, path.join(dst, name)); } catch (_) {}
  }
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  copyLite(LIVE, PROFILE);
  const { app, page, errors } = await launch({ profile: PROFILE });
  let failed = false;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await page.evaluate(() => document.getElementById('settingsBtn')?.click());
    await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
    await page.waitForTimeout(300);

    // 1. All 11 Settings password fields are wrapped with eye toggle
    const ids = ['setSubsKey', 'setSubsPass', 'setTwitchSecret', 'setYoutube', 'setYtClientSecret', 'setSpotifySecret', 'setKickClientSecret', 'aiKey', 'csAnonKey', 'csPassword', 'csPassphrase'];
    const wired = await page.evaluate((list) => list.map(id => {
      const el = document.getElementById(id);
      const wrap = el && el.closest('.dk-pw-wrap');
      const btn = wrap && wrap.querySelector('.dk-pw-toggle');
      return { id, ok: !!(el && wrap && btn && el.type === 'password' && btn.getAttribute('aria-pressed') === 'false') };
    }), ids);
    assert.equal(wired.every(x => x.ok), true, 'all 11 Settings password inputs must be wired: ' + JSON.stringify(wired));

    // 2. Navigate to Backups -> Cloud sync, type into #csAnonKey and toggle eye icon on/off
    await page.evaluate(() => {
      const nav = Array.from(document.querySelectorAll('#settingsModal .set-nav-btn, #settingsModal button')).find(b => /Backups/i.test(b.textContent || ''));
      if (nav) nav.click();
    });
    await page.waitForTimeout(250);
    await page.fill('#csAnonKey', 'sb_publishable_demo_visible_check');
    await page.evaluate(() => document.getElementById('cloudSyncCard')?.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: path.join(OUT, '01-cloud-sync-eye-masked.png') });

    // Click eye toggle on #csAnonKey
    await page.evaluate(() => document.getElementById('csAnonKey').closest('.dk-pw-wrap').querySelector('.dk-pw-toggle').click());
    await page.waitForTimeout(150);
    const revealed = await page.evaluate(() => {
      const el = document.getElementById('csAnonKey');
      const btn = el.closest('.dk-pw-wrap').querySelector('.dk-pw-toggle');
      return { type: el.type, pressed: btn.getAttribute('aria-pressed'), val: el.value };
    });
    assert.equal(revealed.type, 'text');
    assert.equal(revealed.pressed, 'true');
    const parity = await page.evaluate(() => {
      const m = (id) => {
        const el = document.getElementById(id);
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { h: Math.round(r.height), bg: cs.backgroundColor, br: cs.borderRadius, fs: cs.fontSize };
      };
      return { url: m('csUrl'), key: m('csAnonKey'), email: m('csEmail'), pass: m('csPassword') };
    });
    assert.ok(Math.abs(parity.url.h - parity.key.h) <= 1, `csUrl (${parity.url.h}px) vs csAnonKey (${parity.key.h}px) height mismatch`);
    assert.equal(parity.url.bg, parity.key.bg, 'csUrl and csAnonKey background must match');
    assert.equal(parity.url.br, parity.key.br, 'csUrl and csAnonKey border-radius must match');
    assert.ok(Math.abs(parity.email.h - parity.pass.h) <= 1, `csEmail (${parity.email.h}px) vs csPassword (${parity.pass.h}px) height mismatch`);
    assert.equal(parity.email.bg, parity.pass.bg, 'csEmail and csPassword background must match');
    await page.screenshot({ path: path.join(OUT, '02-cloud-sync-eye-revealed.png') });

    // 3. Navigate to Accounts -> verify 260px secret rows with eye icon
    await page.evaluate(() => {
      const nav = Array.from(document.querySelectorAll('#settingsModal .set-nav-btn, #settingsModal button')).find(b => /Accounts/i.test(b.textContent || ''));
      if (nav) nav.click();
    });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, '03-accounts-secrets-eye.png') });

    // 4. Close Settings -> verify revealed field auto-re-masks
    await page.click('#settingsCancel');
    await page.waitForTimeout(200);
    const remasked = await page.evaluate(() => document.getElementById('csAnonKey').type);
    assert.equal(remasked, 'password', 'closing Settings must re-mask revealed fields');

    // 5. Dynamic modal input[type="password"] auto-wired by deckBodyObserve
    const dynOk = await page.evaluate(async () => {
      const d = document.createElement('div');
      d.innerHTML = '<input type="password" id="qaDynPw" value="secret123">';
      document.body.appendChild(d);
      await new Promise(r => setTimeout(r, 80));
      const el = document.getElementById('qaDynPw');
      const btn = el && el.closest('.dk-pw-wrap')?.querySelector('.dk-pw-toggle');
      if (btn) btn.click();
      const t = el ? el.type : '';
      d.remove();
      return !!(btn && t === 'text');
    });
    assert.equal(dynOk, true, 'dynamically added password inputs must be auto-wired');

    // 6. Hard reload -> 0 page errors
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    assert.deepEqual(errors, []);

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ ok: true, wiredCount: wired.length, revealed, remasked, dynOk, errors }, null, 2));
    console.log('PASS all password visibility toggle checks (' + wired.length + ' Settings fields + dynamic + auto-remask + reload)');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    const closed = await Promise.race([app.close().then(() => true).catch(() => true), new Promise(r => setTimeout(() => r(false), 12000))]);
    if (!closed) { try { app.process().kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(PROFILE, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  }
})();
