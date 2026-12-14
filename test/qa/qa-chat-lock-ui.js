'use strict';
// Chat lock on the DGG tab too: the padlock locks DGG in place while other
// slots are focused, manual tab switches unlock (both directions), and the
// lock persists. Silent QA: no audio reaches the speakers.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/chat-lock');
const PROFILE = path.join(OUT, 'profile');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let failed = false;
  try {
    await page.setViewportSize({ width: 1706, height: 950 });
    await page.evaluate(() => {
      window.DeckStartup.all();
      localStorage.setItem('deck_dgg_mode', 'both');
      localStorage.setItem('deck_layout_autofit', '0');
    });
    await page.evaluate(async () => {
      await window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=00000000001', 0);
      await window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=00000000002', 1);
    });
    await page.waitForFunction(() => document.querySelector('#chatTabs [data-dgg-tab]') && document.querySelectorAll('#chatTabs .chat-tab[data-slot]').length >= 2, null, { timeout: 60000 });
    await page.evaluate(() => {
      const lib = document.getElementById('library');
      if (lib) lib.classList.remove('collapsed');
      const panel = document.getElementById('chatPanel');
      if (panel) { panel.hidden = false; panel.classList.remove('hidden'); }
    });
    await page.waitForTimeout(400);

    const lockState = () => page.evaluate(() => ({
      lock: window.__deck25.chatLock(),
      stored: localStorage.getItem('deck_chat_lock_slot'),
      dggLockPressed: (document.querySelector('#chatTabs [data-dgg-tab] [data-chat-lock="dgg"]') || {}).getAttribute?.('aria-pressed') || null,
      bodyHtml: (document.getElementById('chatBody') || {}).innerHTML || ''
    })).then(s => ({ ...s, bodyHasDgg: s.bodyHtml.includes('destiny.gg') }));

    await check('DGG tab carries a lock button like the slot tabs', async () => {
      assert.equal(await page.locator('#chatTabs [data-dgg-tab] [data-chat-lock="dgg"]').count(), 1);
      assert.equal(await page.locator('#chatTabs [data-chat-lock="0"]').count(), 1);
      assert.equal((await lockState()).lock, -1);
    });

    await check('Locking DGG keeps its panel while another slot is focused', async () => {
      await page.locator('#chatTabs [data-dgg-tab] [data-chat-lock="dgg"]').click();
      await page.waitForTimeout(600);
      let s = await lockState();
      assert.equal(s.lock, 'dgg');
      assert.equal(s.stored, 'dgg');
      assert.equal(s.dggLockPressed, 'true');
      assert.equal(s.bodyHasDgg, true, 'DGG panel shown after locking');
      // Focus slot 2 by pressing into its frame (not its chat tab).
      await page.evaluate(() => {
        const fr = document.querySelector('.screen-frame[data-slot="1"]');
        if (fr) fr.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      });
      await page.waitForTimeout(700);
      s = await lockState();
      assert.equal(s.lock, 'dgg', 'lock survives slot focus change');
      assert.equal(s.bodyHasDgg, true, 'DGG panel still shown after focusing slot 2');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.evaluate(() => window.DeckStartup.all());
      await page.evaluate(async () => { await window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=00000000001', 0); });
      await page.waitForFunction(() => document.querySelector('#chatTabs [data-dgg-tab] [data-chat-lock="dgg"]'), null, { timeout: 60000 });
      await page.waitForTimeout(600);
      s = await lockState();
      assert.equal(s.lock, 'dgg', 'DGG lock restored after reload');
      assert.equal(s.bodyHasDgg, true, 'DGG panel restored after reload');
    });

    await check('Manual slot-tab switch unlocks DGG', async () => {
      await page.locator('#chatTabs .chat-tab[data-slot="0"]').click();
      await page.waitForTimeout(600);
      const s = await lockState();
      assert.equal(s.lock, -1);
      assert.equal(s.bodyHasDgg, false, 'slot chat replaces DGG after manual switch');
    });

    await check('Locking a slot then clicking the DGG tab clears the slot lock', async () => {
      await page.locator('#chatTabs [data-chat-lock="0"]').click();
      await page.waitForTimeout(400);
      assert.equal((await lockState()).lock, 0);
      await page.locator('#chatTabs [data-dgg-tab]').click();
      await page.waitForTimeout(600);
      const s = await lockState();
      assert.equal(s.lock, -1, 'DGG tab click unlocks the slot lock');
      assert.equal(s.bodyHasDgg, true, 'DGG panel shown after click');
    });

    await check('No page errors', async () => assert.deepEqual(errors, []));

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('PASS ' + checks.length + ' chat lock checks');
  } catch (e) {
    failed = true;
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: e.stack, checks, errors }, null, 2));
    console.error(e);
  } finally {
    const closed = await Promise.race([
      app.close().then(() => true).catch(() => true),
      new Promise(r => setTimeout(() => r(false), 15000))
    ]);
    if (!closed) { try { app.process().kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(PROFILE, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  }
})();
