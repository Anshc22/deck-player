'use strict';
// Repeatable UI regression for the state-machine layer:
// - kernel/catalog load before the app and the inspector renders a live machine
// - the main-process transcription machine list is reachable through IPC
// - watchdog Dismiss stays dismissed across ticks and a fresh error re-shows it
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/state-machines');
const OWN_PROFILE = !process.env.DECK_TEST_PROFILE;
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEDIA = path.resolve('test/fixtures/selected-extensions/reference-guide.pdf');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    const checks = [];
    await page.evaluate(() => window.DeckStartup.all());
    const info = await page.evaluate(async () => {
      const report = await window.__deck25.stateMachines();
      const main = await window.deck.transcription({ action: 'machines' });
      window.__deck25.openStateMachines();
      return {
        kernel: typeof window.DeckStateMachines?.create,
        catalog: window.DeckStateMachineCatalog?.inventory?.length,
        report: !!report && Array.isArray(report.renderer) && Array.isArray(report.main),
        main: main?.ok === true && Array.isArray(main.machines),
        code: window.__deck25.youtubeErrorCode('owner-blocked'),
        noise: window.__deck25.youtubeErrorCode('no-response'),
        gone: window.__deck25.youtubeErrorCode('gone')
      };
    });
    assert.equal(info.kernel, 'function');
    assert.equal(info.catalog, 54);
    assert.equal(info.report, true);
    assert.equal(info.main, true);
    assert.deepEqual([info.code, info.noise, info.gone], [150, 5, 100]);
    checks.push('kernel and catalog load; main-process machines are reachable');
    await page.waitForFunction(() => document.querySelector('#stateMachines pre')?.textContent.includes('KNOWN IMPLICIT MACHINES'), null, { timeout: 10000 });
    await page.screenshot({ path: path.join(OUT, 'inspector.png'), animations: 'disabled' });
    checks.push('inspector renders live machines and the implicit inventory');
    await page.evaluate(() => document.getElementById('stateMachines')?.remove());

    await page.evaluate(async file => {
      await window.__deck25.loadUrlSlot('file:///' + file.replace(/\\/g, '/'), 0);
    }, MEDIA);
    await page.waitForFunction(() => window.__deck25.slotInfo(0)?.kind === 'document', null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.__deck25.wdMark(0, 'error', 'QA state-machine dismiss check');
    });
    await page.locator('.screen-frame[data-slot="0"] .slot-offline').waitFor({ timeout: 5000 });
    const before = await page.evaluate(() => ({
      frame: document.querySelector('.screen-frame[data-slot="0"]').className,
      card: getComputedStyle(document.querySelector('.screen-frame[data-slot="0"] .slot-offline')).display
    }));
    assert.ok(before.frame.includes('offline'));
    assert.notEqual(before.card, 'none');
    await page.screenshot({ path: path.join(OUT, 'watchdog-before-dismiss.png'), animations: 'disabled' });

    await page.evaluate(() => {
      const button = document.querySelector('.screen-frame[data-slot="0"] .so-dismiss');
      if (button) button.click();
    });
    const dismissed = await page.evaluate(() => window.__deck25.wdState(0).state);
    assert.equal(dismissed, 'dismissed');
    await page.waitForTimeout(5200);
    const after = await page.evaluate(() => ({
      frame: document.querySelector('.screen-frame[data-slot="0"]').className,
      card: getComputedStyle(document.querySelector('.screen-frame[data-slot="0"] .slot-offline')).display,
      status: document.getElementById('errorLine')?.textContent || ''
    }));
    assert.equal(after.frame.includes('offline'), false, 'Dismiss must survive watchdog ticks');
    assert.equal(after.card, 'none');
    assert.equal(after.status, '');
    await page.screenshot({ path: path.join(OUT, 'watchdog-after-dismiss.png'), animations: 'disabled' });
    checks.push('Dismiss hides the card across watchdog ticks');

    await page.evaluate(() => window.__deck25.wdMark(0, 'error', 'QA fresh error'));
    await page.locator('.screen-frame[data-slot="0"] .slot-offline').waitFor({ timeout: 5000 });
    const fresh = await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"]').className);
    assert.ok(fresh.includes('offline'), 'a fresh error must re-show the card');
    checks.push('a fresh error re-shows the card');

    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, info, errors }, null, 2));
    passed = true;
    console.log('PASS ' + checks.length + ' state-machine UI checks');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png'), animations: 'disabled' }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, errors }, null, 2));
    throw error;
  } finally {
    await app.close();
    if (passed && OWN_PROFILE) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
