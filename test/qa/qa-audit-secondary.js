'use strict';
// Secondary-window audit: Media queue pop-out, chat pop-out, detached panel.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve('test/output/audit-2026-12-02/secondary');
const report = { checks: [], console: [] };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: path.join(OUT, 'profile') });
  const check = async (name, fn) => {
    try { const value = await fn(); report.checks.push({ name, ok: true, value }); return value; }
    catch (e) { report.checks.push({ name, ok: false, error: String((e && e.message) || e).slice(0, 400) }); return null; }
  };
  const describe = (w) => w.evaluate(() => {
    const body = document.body;
    const bar = document.querySelector('#tbBar, .titlebar, .panel-titlebar');
    return {
      title: document.title,
      bodyClass: String(body.className).slice(0, 80),
      bodyX: body.scrollWidth > body.clientWidth + 1,
      h: body.scrollHeight,
      w: body.clientWidth,
      titlebar: !!bar,
      buttons: document.querySelectorAll('button').length,
      unlabeled: [...document.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height > 0 && !String(b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').trim()).length,
      text: String(body.innerText || '').replace(/\s+/g, ' ').slice(0, 120)
    };
  }).catch((e) => ({ error: String(e).slice(0, 120) }));

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForTimeout(800);

    await check('media queue pop-out window', async () => {
      await page.evaluate(() => document.getElementById('playQueueOpenBtn').click());
      await page.waitForTimeout(500);
      const before = app.windows().length;
      await page.evaluate(() => document.getElementById('playQueuePopOut')?.click());
      await page.waitForTimeout(1800);
      const wins = app.windows();
      if (wins.length <= before) throw new Error('no pop-out window: ' + before + ' -> ' + wins.length);
      const w = wins[wins.length - 1];
      const info = await describe(w);
      await w.screenshot({ path: path.join(OUT, 'play-queue-popout.png'), animations: 'disabled' });
      await w.close();
      await page.waitForTimeout(400);
      return { before, after: wins.length, info };
    });

    await check('chat pop-out window', async () => {
      const opened = await page.evaluate(() => {
        try {
          if (window.deck?.openChatPopout) { window.deck.openChatPopout(); return 'openChatPopout'; }
          if (window.deck?.popoutChat) { window.deck.popoutChat(); return 'popoutChat'; }
          if (window.DeckChatPopout?.open) { window.DeckChatPopout.open(); return 'DeckChatPopout'; }
          const b = document.getElementById('chatPopOutBtn') || document.getElementById('chatPopoutBtn');
          if (b) { b.click(); return 'button'; }
        } catch (e) { return 'error:' + e.message; }
        return null;
      });
      if (!opened) throw new Error('no chat pop-out entry point found');
      await page.waitForTimeout(1800);
      const wins = app.windows();
      if (wins.length < 2) throw new Error('no chat window (' + opened + ')');
      const w = wins[wins.length - 1];
      const info = await describe(w);
      await w.screenshot({ path: path.join(OUT, 'chat-popout.png'), animations: 'disabled' });
      await w.close();
      return { opened, windows: wins.length, info };
    });

    await check('detached media library panel window', async () => {
      const before = app.windows().length;
      const ok = await page.evaluate(() => {
        const b = document.getElementById('queuePopOut') || document.getElementById('queueDetachBtn');
        if (b) { b.click(); return true; }
        return false;
      });
      if (!ok) return { skipped: 'no detach button in this state' };
      await page.waitForTimeout(1600);
      const wins = app.windows();
      if (wins.length <= before) throw new Error('no detached window');
      const w = wins[wins.length - 1];
      const info = await describe(w);
      await w.screenshot({ path: path.join(OUT, 'library-detached.png'), animations: 'disabled' });
      await w.close();
      return { info };
    });

    report.pageErrors = errors;
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    const failed = report.checks.filter((c) => !c.ok);
    console.log('CHECKS', report.checks.length, 'FAILED', failed.length, 'PAGEERRORS', errors.length);
    failed.forEach((f) => console.log('FAIL', f.name, '=>', f.error));
    report.checks.filter((c) => c.ok).forEach((c) => console.log('OK', c.name, JSON.stringify(c.value).slice(0, 300)));
  } catch (e) {
    report.fatal = String((e && e.stack) || e);
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.error(e);
    process.exitCode = 1;
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
  }
})();
