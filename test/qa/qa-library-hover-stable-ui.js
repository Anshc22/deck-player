'use strict';
// Library hover previews must not flicker while the cursor sits still on a
// row/group header, even while the list repaints underneath it (live-badge
// ticks replace row nodes). Stationary-cursor hover + forced repaint churn
// (qaRender) mid-hover: the tip must stay shown without hide/show flashes.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/library-hover-stable');
const PROFILE = path.join(OUT, 'profile');
const VID = n => 'https://www.youtube.com/watch?v=' + String(n).padStart(11, '0');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let failed = false;
  try {
    await page.setViewportSize({ width: 1706, height: 950 });
    await page.evaluate((items) => {
      window.DeckStartup.all();
      localStorage.setItem('deck_yt_queue_v1', JSON.stringify({ items, index: 0 }));
      localStorage.setItem('deck_layout_autofit', '0');
    }, [
      ...[1, 2, 3, 4, 5, 6].map(n => ({ url: VID(n), label: 'Video Number ' + n, kind: 'youtube' })),
      { url: 'https://kick.com/dariusirl', label: 'dariusirl', kind: 'kick' },
      { url: 'https://www.youtube.com/@CNN', label: 'Cnn', kind: 'youtube-channel' }
    ]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => document.querySelectorAll('#queueList .queue-item').length >= 6, null, { timeout: 60000 });
    await page.evaluate(() => {
      const lib = document.getElementById('library');
      if (lib) lib.classList.remove('collapsed');
      window.__deck25.websiteOpen('https://example.com/', 0);
    });
    await page.waitForTimeout(1000);

    const install = () => page.evaluate(() => {
      const tip = document.getElementById('deckFloatTip');
      window.__fl = { shows: 0, hides: 0, on: false, timeline: '' };
      new MutationObserver(() => {
        const s = tip.classList.contains('show');
        if (s !== window.__fl.on) { window.__fl.on = s; if (s) window.__fl.shows++; else window.__fl.hides++; }
      }).observe(tip, { attributes: true, attributeFilter: ['class'] });
      window.__fl.timer = setInterval(() => {
        const tipNow = document.getElementById('deckFloatTip');
        window.__fl.timeline += (tipNow && tipNow.classList.contains('show')) ? '1' : '0';
      }, 100);
    });
    const hoverChurn = async (selector) => {
      await page.evaluate(() => { if (window.__fl && window.__fl.timer) clearInterval(window.__fl.timer); });
      await install();
      const rect = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, selector);
      assert.ok(rect, 'hover target exists: ' + selector);
      await page.mouse.move(rect.x, rect.y);
      await page.waitForTimeout(900);
      await page.evaluate(() => { try { window.__deck25.qaRender(); } catch (_) {} });
      await page.waitForTimeout(900);
      await page.evaluate(() => { try { window.__deck25.qaRender(); } catch (_) {} });
      await page.waitForTimeout(2200);
      return page.evaluate(() => {
        clearInterval(window.__fl.timer);
        const tip = document.getElementById('deckFloatTip');
        return { shows: window.__fl.shows, hides: window.__fl.hides, timeline: window.__fl.timeline, onNow: tip.classList.contains('show') };
      });
    };
    const gapCount = (tl) => { let gaps = 0, seen = false; for (const c of tl || '') { if (c === '1') seen = true; else if (seen) gaps++; } return gaps; };

    await check('Queue row preview survives repaint churn under a stationary cursor', async () => {
      const fl = await hoverChurn('#queueList .queue-item');
      assert.equal(fl.onNow, true, 'tip still shown at end: ' + JSON.stringify(fl));
      assert.ok(gapCount(fl.timeline) <= 3, 'no prolonged hidden gaps: ' + fl.timeline);
      assert.ok(fl.shows <= 3 && fl.hides <= 1, 'no hide/show flashing: ' + JSON.stringify(fl));
    });
    const hasHead = await page.evaluate(() => !!document.querySelector('#queueList .lg-head'));
    if (hasHead) {
      await check('Group header preview survives repaint churn under a stationary cursor', async () => {
        const fl = await hoverChurn('#queueList .lg-head');
        assert.equal(fl.onNow, true, 'section preview still shown at end: ' + JSON.stringify(fl));
        assert.ok(gapCount(fl.timeline) <= 3, 'no prolonged hidden gaps: ' + fl.timeline);
      });
    }
    await check('No page errors', async () => assert.deepEqual(errors, []));

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('PASS ' + checks.length + ' library hover stability checks');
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
