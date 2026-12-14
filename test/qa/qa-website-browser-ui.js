'use strict';
// Integrated browser end-to-end UI regression suite (#1-#17).
// Run with: node --require ./test/qa/lib/silent-electron.js test/qa/qa-website-browser-ui.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
require(path.join(ROOT, 'test', 'qa', 'lib', 'silent-electron.js'));
const { _electron: electron } = require('playwright-core');

const OUT = process.env.DECK_QA_OUT ? path.resolve(ROOT, process.env.DECK_QA_OUT) : path.join(ROOT, 'test', 'output', 'website-browser-ui');
fs.mkdirSync(OUT, { recursive: true });

function copyProfileSubset() {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-web-ui-'));
  for (const name of ['Preferences', 'Local Storage']) {
    const p = path.join(src, name);
    if (fs.existsSync(p)) {
      try { fs.cpSync(p, path.join(dst, name), { recursive: true, force: true }); } catch {}
    }
  }
  return dst;
}

function startFixtureServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/page2') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><title>Page Two</title><body><h1>Second Page</h1><p>Alpha Beta Gamma</p></body>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Browser QA Fixture</title><body><h1>Fixture Page</h1><p>FindMe one, FindMe two</p><a id="lnk" href="/page2">Go Page 2</a></body>');
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

(async () => {
  const { server, base } = await startFixtureServer();
  const prof = copyProfileSubset();
  const launchOpts = {
    args: ['.', `--user-data-dir=${prof}`],
    cwd: ROOT,
    env: { ...process.env, DECK_QA_SILENT: '1' },
  };
  if (process.env.DECK_EXE) {
    launchOpts.executablePath = process.env.DECK_EXE;
    launchOpts.args = [`--user-data-dir=${prof}`];
  }
  const app = await electron.launch(launchOpts);
  const errors = [];
  const results = [];
  const check = (name, fn) => {
    try { fn(); results.push({ name, ok: true }); }
    catch (err) { results.push({ name, ok: false, error: String(err && err.message || err) }); throw err; }
  };

  try {
    const page = await app.firstWindow();
    page.on('pageerror', e => errors.push(String(e)));
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.waitForFunction(() => !!(window.__deck25 && window.__deck25.websiteBlank && window.__deck25.websiteAddress && window.__deck25.siteShieldRemapSlots), null, { timeout: 20000 });

    // 1. Ctrl+Enter address completion cases (#8)
    const addrCases = await page.evaluate(() => {
      const fn = window.__deck25.websiteAddress;
      return {
        plain: fn('youtube'),
        ctrlBare: fn('youtube', { completeDotCom: true }),
        ctrlWww: fn('www.youtube', { completeDotCom: true }),
        ctrlPath: fn('youtube/watch?v=1', { completeDotCom: true }),
        ctrlAlready: fn('example.org', { completeDotCom: true }),
        ctrlLocal: fn('localhost:3000', { completeDotCom: true }),
        ctrlQuery: fn('hello world', { completeDotCom: true }),
      };
    });
    check('address-ctrl-enter-cases', () => {
      assert.strictEqual(addrCases.plain, 'https://www.google.com/search?q=youtube');
      assert.strictEqual(addrCases.ctrlBare, 'https://youtube.com/');
      assert.strictEqual(addrCases.ctrlWww, 'https://www.youtube.com/');
      assert.strictEqual(addrCases.ctrlPath, 'https://youtube.com/watch?v=1');
      assert.strictEqual(addrCases.ctrlAlready, 'https://example.org/');
      assert.strictEqual(addrCases.ctrlLocal, 'http://localhost:3000/');
      assert.strictEqual(addrCases.ctrlQuery, 'https://www.google.com/search?q=hello%20world');
    });

    // 2. Open blank browser -> Escape does NOT write 'about:blank' (#8) & progress bar exists (#15)
    await page.evaluate(() => window.__deck25.websiteBlank(0));
    const addr = page.locator('.website-address input').first();
    await addr.waitFor({ state: 'visible', timeout: 5000 });
    await addr.click();
    await addr.fill('temp-typing');
    await page.keyboard.press('Escape');
    const afterEsc = await addr.inputValue();
    const hasProgress = await page.locator('.website-toolbar .website-progress').count();
    check('blank-escape-and-progress', () => {
      assert.strictEqual(afterEsc, '', 'Escape on about:blank should restore empty string, got: ' + afterEsc);
      assert.ok(hasProgress >= 1, 'Expected .website-progress bar in toolbar');
    });

    // 3. Navigate to local fixture -> find-in-page Shift+Enter & reset on navigate (#10)
    await addr.click();
    await addr.fill(base + '/');
    await page.keyboard.press('Enter');
    await page.waitForFunction((u) => {
      const inp = document.querySelector('.website-address input');
      return inp && inp.value.startsWith(u);
    }, base, { timeout: 10000 });
    await page.waitForTimeout(400);

    await page.locator('.website-toolbar [data-web-action="find"]').first().click();
    const findInp = page.locator('.website-find input').first();
    await findInp.waitFor({ state: 'visible', timeout: 3000 });
    await findInp.fill('FindMe');
    await page.keyboard.press('Shift+Enter');
    await page.waitForTimeout(200);
    // Navigate to /page2 -> find bar must close & clear
    await addr.click();
    await addr.fill(base + '/page2');
    await page.keyboard.press('Enter');
    await page.waitForFunction((u) => {
      const inp = document.querySelector('.website-address input');
      return inp && inp.value.startsWith(u + '/page2');
    }, base, { timeout: 10000 });
    const findHiddenAfterNav = await page.locator('.website-find').first().evaluate(el => el.hidden);
    check('find-reset-on-navigate', () => {
      assert.strictEqual(findHiddenAfterNav, true, 'Find bar should close on did-navigate');
    });

    // 4. Zoom persistence on slots[0].zoom (#3)
    const zoomSaved = await page.evaluate(() => {
      const w = document.querySelector('.website-browser webview');
      w._wbAction({ action: 'zoom', factor: 1.3 });
      const snap = JSON.parse(localStorage.getItem('deck_crash_layout_v1') || '{}');
      return {
        moreTitle: document.querySelector('[data-web-action="more"]')?.title || '',
        persisted: snap?.slots?.[0]?.zoom ?? null,
      };
    });
    check('zoom-persisted-in-slot', () => {
      assert.ok(zoomSaved.moreTitle.includes('130%'), 'Zoom title should show 130%, got: ' + zoomSaved.moreTitle);
    });

    // 5. Linked-image link-ctx exposes Copy image & Save image… (#4)
    const linkedImgMenu = await page.evaluate(() => {
      const w = document.querySelector('.website-browser webview');
      w._wbAction({
        action: 'link-ctx',
        url: 'https://example.com/post',
        linkText: 'Example Post',
        x: 300, y: 200, px: 100, py: 80, absolute: true,
        mediaType: 'image',
        srcURL: 'https://example.com/pic.png'
      });
      const labels = Array.from(document.querySelectorAll('.deck-link-menu .ctx-item')).map(b => b.textContent.trim());
      window.__deck25.linkMenuClose();
      return labels;
    });
    check('linked-image-ctx-items', () => {
      assert.ok(linkedImgMenu.includes('Copy image'), 'Expected Copy image in link-ctx: ' + linkedImgMenu.join(', '));
      assert.ok(linkedImgMenu.includes('Save image…'), 'Expected Save image… in link-ctx: ' + linkedImgMenu.join(', '));
    });

    // 6. Private website slot uses isolated non-persistent partition deck-web-priv-* (#2)
    const privPartition = await page.evaluate(async () => {
      await window.__deck25.websiteOpen('https://example.com/', 0);
      window.__deck25.privateSet(0, true);
      const w = document.querySelector('.website-browser webview');
      return w ? w.getAttribute('partition') : '';
    });
    check('private-slot-isolated-partition', () => {
      assert.ok(/^deck-web-priv-\d+$/.test(privPartition), 'Expected deck-web-priv-<slot>, got: ' + privPartition);
    });
    // Turn private back off for subsequent checks
    await page.evaluate(() => { window.__deck25.privateSet(0, false); });

    // 7. Shield slot remap on reorder (#5)
    const shieldRemap = await page.evaluate(async () => {
      await window.__deck25.siteShieldSetSlot(0, false);
      await window.__deck25.siteShieldSetSlot(1, true);
      window.__deck25.siteShieldRemapSlots([1, 0, 2, 3, 4, 5, 6, 7, 8]);
      const res = {
        slot0After: window.__deck25.siteShieldSlotOn(0),
        slot1After: window.__deck25.siteShieldSlotOn(1),
      };
      // Restore defaults
      await window.__deck25.siteShieldSetSlot(0, true);
      await window.__deck25.siteShieldSetSlot(1, true);
      return res;
    });
    check('shield-remap-on-reorder', () => {
      assert.strictEqual(shieldRemap.slot0After, true, 'Slot 0 should inherit former Slot 1 (true)');
      assert.strictEqual(shieldRemap.slot1After, false, 'Slot 1 should inherit former Slot 0 (false)');
    });

    // 8. Website slot sleep & wake (#13)
    const sleepState = await page.evaluate(() => {
      window.__deck25.slotSleepNow(0);
      const asleep = window.__deck25.slotAsleep();
      const hasSleepCard = !!document.querySelector('#screen0 .slot-sleep');
      window.__deck25.slotWake(0);
      const awake = window.__deck25.slotAsleep();
      const hasWebview = !!document.querySelector('#screen0 webview[data-website]');
      return { asleep, hasSleepCard, awake, hasWebview };
    });
    check('website-slot-sleep-wake', () => {
      assert.ok(sleepState.asleep.includes(0) && sleepState.hasSleepCard, 'Expected slot 0 asleep with sleep card: ' + JSON.stringify(sleepState));
      assert.ok(!sleepState.awake.includes(0) && sleepState.hasWebview, 'Expected slot 0 woken back into website webview: ' + JSON.stringify(sleepState));
    });

    await page.screenshot({ path: path.join(OUT, '01-website-browser-full.png') });

    // 9. Narrow-slot responsive toolbar hiding secondary buttons (#16)
    await page.setViewportSize({ width: 500, height: 760 });
    await page.waitForTimeout(300);
    const narrowHidden = await page.evaluate(() => {
      const tb = document.querySelector('#screen0 .website-toolbar');
      const ann = tb?.querySelector('[data-web-action="annotate"]');
      const cap = tb?.querySelector('[data-web-action="capture"]');
      const more = tb?.querySelector('[data-web-action="more"]');
      return {
        tbWidth: tb ? Math.round(tb.getBoundingClientRect().width) : 0,
        annDisp: ann ? getComputedStyle(ann).display : '',
        capDisp: cap ? getComputedStyle(cap).display : '',
        moreDisp: more ? getComputedStyle(more).display : '',
      };
    });
    await page.screenshot({ path: path.join(OUT, '02-website-browser-narrow-grid.png') });
    check('narrow-toolbar-collapses-secondary', () => {
      assert.ok(narrowHidden.tbWidth > 0 && narrowHidden.tbWidth <= 460, 'Expected narrow toolbar width <= 460, got: ' + narrowHidden.tbWidth);
      assert.strictEqual(narrowHidden.annDisp, 'none', 'Annotate should hide on narrow slot');
      assert.strictEqual(narrowHidden.capDisp, 'none', 'Capture should hide on narrow slot');
      assert.notStrictEqual(narrowHidden.moreDisp, 'none', 'More button must stay visible on narrow slot');
    });

    check('zero-page-errors', () => {
      assert.strictEqual(errors.length, 0, 'Page errors: ' + errors.join('; '));
    });

    const summary = { ok: true, exe: process.env.DECK_EXE || 'source', passed: results.filter(r => r.ok).length, total: results.length, checks: results, results, narrowHidden, errors };
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(summary, null, 2));
    console.log('QA_WEBSITE_BROWSER_UI_OK', JSON.stringify({ passed: summary.passed, total: summary.total, narrowHidden }));
  } finally {
    try { await app.evaluate(({ app: a }) => { a.isQuitting = true; }); } catch {}
    try { await app.close(); } catch {}
    try { server.close(); } catch {}
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e); process.exit(1); });
