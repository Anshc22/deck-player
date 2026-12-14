'use strict';
// Regression: stacked Deck pop-ups must carry a "Close all" control that
// dismisses both the visible stack and everything still queued behind it.
// Runs the real Electron app so the popup markup, preload bridge and the
// main-process queue are all exercised together.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/notification-close-all');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: path.join(OUT, 'profile') }), checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const popups = () => app.windows().filter(win => /notification\.html/.test(win.url()));
  const mainWindows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .map(win => ({ url: win.webContents.getURL(), visible: win.isVisible() }))
    .filter(win => /notification\.html/.test(win.url)));
  const waitFor = async (probe, timeout = 10000) => {
    const started = Date.now();
    for (;;) { const value = await probe(); if (value) return value; if (Date.now() - started > timeout) throw new Error('timed out waiting for the popup stack'); await page.waitForTimeout(80); }
  };
  const notify = titles => page.evaluate(async list => {
    const shown = [];
    for (const title of list) shown.push(await window.deck.notifyLive({ title, body: 'Queued popup check', preview: true, previewChannels: { deck: true, system: false } }));
    return shown;
  }, titles);
  const total = async () => (await page.evaluate(() => window.deck.notifLiveCount())).count;
  const focusDeck = focus => app.evaluate(({ BrowserWindow }, wanted) => {
    const main = BrowserWindow.getAllWindows().find(win => !/notification\.html/.test(win.webContents.getURL()));
    if (wanted) main.focus(); else main.blur();
    return main.isFocused();
  }, focus);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.bringToFront();
    await page.waitForTimeout(300);

    await check('a single notice offers only its own dismiss button', async () => {
      await notify(['Deck notice one']);
      const [popup] = await waitFor(async () => { const list = popups(); return list.length === 1 ? list : null; });
      assert.equal(await popup.locator('#closeAll').isVisible(), false, 'Close all must stay hidden for one notice');
      assert.equal(await popup.locator('#dismiss').isVisible(), true, 'single notice keeps its dismiss button');
      await popup.screenshot({ path: path.join(OUT, 'single-notice.png') });
      await popup.locator('#dismiss').click();
      await waitFor(async () => popups().length === 0);
    });

    await check('three popups and a backlog advertise the full count', async () => {
      // A backlog only forms while Deck is away: five alerts arrive unfocused,
      // then three surface on return and two must stay queued behind them.
      await focusDeck(false);
      await page.waitForTimeout(250);
      await notify(['Deck notice A', 'Deck notice B', 'Deck notice C', 'Deck notice D', 'Deck notice E']);
      assert.equal(await total(), 5, 'all five alerts waited while Deck was unfocused');
      await focusDeck(true);
      const stack = await waitFor(async () => { const list = popups(); return list.length === 3 ? list : null; });
      assert.equal(await total(), 5, 'three popups are visible and two more wait in the queue');
      for (const popup of stack) {
        assert.equal(await popup.locator('#closeAll').isVisible(), true, 'every stacked popup shows Close all');
        assert.equal(await popup.locator('#closeAll').textContent(), 'Close all (5)');
        assert.equal(await popup.locator('#closeAll').getAttribute('aria-label'), 'Close all 5 Deck notifications');
      }
      await stack[0].screenshot({ path: path.join(OUT, 'stacked-popup.png') });
      assert.equal((await mainWindows()).length, 3, 'the stack is capped at three windows');
    });

    await check('dismissing one brings the next queued notice forward with the new count', async () => {
      const before = popups();
      await before[0].locator('#dismiss').click();
      const stack = await waitFor(async () => { const list = popups(); return list.length === 3 ? list : null; });
      assert.equal(await total(), 4, 'the backlog notice replaced the dismissed one');
      for (const popup of stack) assert.equal(await popup.locator('#closeAll').textContent(), 'Close all (4)');
    });

    await check('Close all removes the stack and the queue in one click', async () => {
      const stack = popups();
      await stack[stack.length - 1].locator('#closeAll').click();
      await waitFor(async () => popups().length === 0);
      assert.equal(await total(), 0, 'the hidden backlog was cleared too');
      await page.waitForTimeout(600);
      assert.equal(popups().length, 0, 'queued notices never replay after Close all');
      assert.equal(await total(), 0);
    });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('PASS ' + checks.length + ' notification close-all checks');
  } catch (error) {
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors }, null, 2));
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    throw error;
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exit(1); });
