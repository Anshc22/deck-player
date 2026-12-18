'use strict';
// Regression guard for YouTube "Something went wrong. Refresh or try again later."
// recovery gaps:
// 1. Embed <iframe> rendering a visible error in .ytp-error-content /
//    #error-screen when a hidden .ytp-error precedes it in the DOM.
// 2. Watch-page <webview> rendering the error inside #error-screen /
//    yt-playability-error-supported-renderers (not only .ytp-error), and
//    reloading even when nextSrc === w.src (t=0).
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/yt-error-recovery');
const profile = path.join(OUT, 'profile');
if (fs.existsSync(profile)) fs.rmSync(profile, { recursive: true, force: true });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile });
  const checks = [];
  const check = async (name, fn) => {
    await fn();
    checks.push(name);
    console.log('PASS ' + name);
  };

  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      window.DeckStartup.all();
      for (let i = 0; i < 16; i++) window.__deck25.closeSlot(i);
      window.__deck25.qaLayout(1);
    });

    await check('embed iframe detects visible .ytp-error-content even when a hidden .ytp-error precedes it', async () => {
      const normalUrl = 'https://www.youtube.com/watch?v=gY4iO-xaTEk';
      await page.evaluate(url => window.__deck25.loadUrlSlot(url, 0), normalUrl);
      await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] iframe'), null, { timeout: 25000 });
      // Wait until the YouTube iframe video has actually played >= 6s
      // so mid-playback code-5 switches directly to <webview>.
      const deadline = Date.now() + 25000;
      let playedSec = 0;
      while (Date.now() < deadline) {
        playedSec = await app.evaluate(async ({ webContents }) => {
          for (const wc of webContents.getAllWebContents()) {
            const frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : [];
            for (const f of frames) {
              if (/youtube\.com\/embed\//.test(f.url || '')) {
                try {
                  return await f.executeJavaScript('(() => { const v = document.querySelector("video"); return v ? v.currentTime : 0; })()');
                } catch (_) {}
              }
            }
          }
          return 0;
        });
        if (playedSec >= 6) break;
        await page.waitForTimeout(500);
      }
      assert.ok(playedSec >= 6, 'YouTube embed must reach >= 6s before injecting error, got ' + playedSec);

      const injected = await app.evaluate(async ({ webContents }) => {
        for (const wc of webContents.getAllWebContents()) {
          const frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : [];
          for (const f of frames) {
            if (/youtube\.com\/embed\//.test(f.url || '')) {
              await f.executeJavaScript(`(() => {
                window.__deckYtErrAt = 0;
                const hidden = document.createElement('div');
                hidden.className = 'ytp-error';
                hidden.style.display = 'none';
                document.body.prepend(hidden);
                const vis = document.createElement('div');
                vis.className = 'ytp-error-content';
                vis.style.cssText = 'position:fixed;inset:0;display:block;height:200px;background:#111;color:#fff;z-index:999999;';
                vis.textContent = 'Something went wrong. Refresh or try again later. Learn more';
                document.body.appendChild(vis);
              })()`);
              return true;
            }
          }
        }
        return false;
      });
      assert.equal(injected, true, 'YouTube embed subframe must be present');

      try {
        await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] webview'), null, { timeout: 15000 });
      } catch (e) {
        const d1 = await page.evaluate(() => ({
          iframe: !!document.querySelector('.screen-frame[data-slot="0"] iframe'),
          webview: !!document.querySelector('.screen-frame[data-slot="0"] webview'),
          retry: window.__deck25.youtubeRetryState(0),
          errLine: document.getElementById('errorLine')?.textContent || ''
        }));
        console.error('CHECK1_DIAG:', JSON.stringify(d1));
        throw e;
      }
      const wvSrc = await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] webview')?.src || '');
      assert.ok(wvSrc.includes('/watch?v=gY4iO-xaTEk'), 'Must switch to watch page player for gY4iO-xaTEk: ' + wvSrc);
      assert.ok(wvSrc.includes('deck-start='), 'Must pass deck-start timestamp in hash: ' + wvSrc);
      await page.screenshot({ path: path.join(OUT, '01-embed-recovered-to-webview.png'), animations: 'disabled' });
    });

    await check('watch webview detects #error-screen / yt-playability-error-supported-renderers and reloads even when src is unchanged', async () => {
      const wvId = await page.evaluate(() => {
        const w = document.querySelector('.screen-frame[data-slot="0"] webview');
        window.__qaReloadCount = 0;
        window.__qaSrcAssigned = [];
        const origReload = w.reload.bind(w);
        const origReloadNoCache = typeof w.reloadIgnoringCache === 'function' ? w.reloadIgnoringCache.bind(w) : null;
        w.reload = function() { window.__qaReloadCount++; return origReload(); };
        if (origReloadNoCache) {
          w.reloadIgnoringCache = function() { window.__qaReloadCount++; return origReloadNoCache(); };
        }
        // Normalize src to t=0 form so nextSrc === w.src when video currentTime is 0
        w.src = 'https://www.youtube.com/watch?v=gY4iO-xaTEk#deck-watch=1&deck-paused=0';
        return w.getWebContentsId();
      });

      await page.waitForTimeout(5500);
      await app.evaluate(async ({ webContents }, id) => {
        const wc = webContents.fromId(id);
        if (!wc) throw new Error('webview webContents missing');
        await wc.executeJavaScript(`(() => {
          document.querySelectorAll('.ytp-error').forEach(el => { el.style.setProperty('display', 'none', 'important'); });
          const v = document.querySelector('#movie_player video, video');
          if (v) { try { v.pause(); v.currentTime = 0; } catch (_) {} }
          let es = document.getElementById('error-screen');
          if (!es || es.tagName !== 'DIV') {
            es = document.createElement('div');
            es.id = 'error-screen';
          }
          document.body.appendChild(es);
          es.removeAttribute('hidden');
          es.style.cssText = 'position:fixed !important;inset:0 !important;display:flex !important;align-items:center;justify-content:center;background:#181818;color:#fff;z-index:2147483647;height:100vh !important;width:100vw !important;';
          while (es.firstChild) es.removeChild(es.firstChild);
          const r = document.createElement('div');
          r.className = 'yt-player-error-message-renderer';
          r.style.cssText = 'display:block !important;padding:24px;height:120px;';
          r.textContent = 'Something went wrong. Refresh or try again later. Learn more';
          es.appendChild(r);
          return { h: es.offsetHeight, rh: r.offsetHeight, txt: es.innerText };
        })()`);
      }, wvId);

      // Wait up to 9s for deckYtPagePoll (3s interval) to detect #error-screen and reload
      try {
        await page.waitForFunction(() => {
          const errLine = document.getElementById('errorLine')?.textContent || '';
          return window.__qaReloadCount > 0 || /refreshing/i.test(errLine);
        }, null, { timeout: 9000 });
      } catch (e) {
        const d2 = await page.evaluate(async () => {
          const w = document.querySelector('.screen-frame[data-slot="0"] webview');
          let evalRes = null;
          try {
            evalRes = w ? await w.executeJavaScript('(() => { const nodes = document.querySelectorAll("#error-screen, yt-playability-error-supported-renderers"); return Array.from(nodes).map(n => ({ tag: n.tagName, id: n.id, h: n.offsetHeight, d: getComputedStyle(n).display, t: (n.innerText||"").slice(0,80) })); })()') : null;
          } catch (ex) { evalRes = String(ex); }
          return {
            reloads: window.__qaReloadCount,
            errLine: document.getElementById('errorLine')?.textContent || '',
            wvSrc: w ? w.src : null,
            evalRes
          };
        });
        console.error('CHECK2_DIAG:', JSON.stringify(d2));
        throw e;
      }

      const result = await page.evaluate(() => ({
        reloads: window.__qaReloadCount,
        errLine: document.getElementById('errorLine')?.textContent || ''
      }));
      assert.match(result.errLine, /refreshing/i, 'Expected refreshing status in #errorLine: ' + result.errLine);
      await page.screenshot({ path: path.join(OUT, '02-webview-error-reloaded.png'), animations: 'disabled' });
    });

    await check('watch webview clears the refresh status once playback advances again', async () => {
      const deadline = Date.now() + 40000;
      let diag = null;
      while (Date.now() < deadline) {
        diag = await page.evaluate(async () => {
          const w = document.querySelector('.screen-frame[data-slot="0"] webview');
          let media = null;
          try {
            if (w) media = await w.executeJavaScript('(() => { const v = document.querySelector("#movie_player video, video"); return v ? { t: v.currentTime, p: v.paused, rs: v.readyState } : null; })()');
          } catch (_) {}
          return { hasWebview: !!w, errLine: document.getElementById('errorLine')?.textContent || '', media };
        });
        if (diag.hasWebview && diag.errLine === '' && diag.media && !diag.media.p && diag.media.t > 1) break;
        await page.waitForTimeout(500);
      }
      assert.ok(diag && diag.hasWebview && diag.errLine === '' && diag.media && !diag.media.p && diag.media.t > 1,
        'Expected refresh status cleared once page playback advances: ' + JSON.stringify(diag));
      await page.screenshot({ path: path.join(OUT, '03-webview-refresh-status-cleared.png'), animations: 'disabled' });
    });

    await check('silent embed reset after playback switches to page player at last good timestamp and clears status', async () => {
      await page.evaluate(() => {
        try { window.__deck25.closeSlot(0); } catch (_) {}
      });
      await page.waitForTimeout(400);
      await page.evaluate(() => window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=gY4iO-xaTEk', 0));
      await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] iframe'), null, { timeout: 25000 });
      const readEmbedTime = () => app.evaluate(async ({ webContents }) => {
        for (const wc of webContents.getAllWebContents()) {
          const frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : [];
          for (const f of frames) {
            if (/youtube\.com\/embed\//.test(f.url || '')) {
              try { return await f.executeJavaScript('(() => { const v = document.querySelector("video"); return v ? v.currentTime : 0; })()'); } catch (_) {}
            }
          }
        }
        return 0;
      });
      const playDeadline = Date.now() + 30000;
      let playedSec = 0;
      while (Date.now() < playDeadline) {
        playedSec = await readEmbedTime();
        if (playedSec >= 6) break;
        await page.waitForTimeout(500);
      }
      assert.ok(playedSec >= 6, 'Embed must play >= 6s before simulated silent reset, got ' + playedSec);
      await page.waitForTimeout(1200); // let the embed monitor record the last good position

      const injected = await app.evaluate(async ({ webContents }) => {
        for (const wc of webContents.getAllWebContents()) {
          const frames = wc.mainFrame ? wc.mainFrame.framesInSubtree : [];
          for (const f of frames) {
            if (/youtube\.com\/embed\//.test(f.url || '')) {
              await f.executeJavaScript(`(() => {
                const v = document.querySelector('video');
                if (v) { try { v.pause(); v.currentTime = 0; } catch (_) {} }
                parent.postMessage(JSON.stringify({ event: 'infoDelivery', info: { currentTime: 0, playerState: 2, duration: 213 } }), '*');
              })()`);
              return true;
            }
          }
        }
        return false;
      });
      assert.equal(injected, true, 'YouTube embed subframe must be present for reset simulation');

      try {
        await page.waitForFunction(() => !!document.querySelector('.screen-frame[data-slot="0"] webview'), null, { timeout: 15000 });
      } catch (e) {
        const d4 = await page.evaluate(() => ({
          iframe: !!document.querySelector('.screen-frame[data-slot="0"] iframe'),
          webview: !!document.querySelector('.screen-frame[data-slot="0"] webview'),
          errLine: document.getElementById('errorLine')?.textContent || ''
        }));
        console.error('CHECK4_DIAG:', JSON.stringify(d4));
        throw e;
      }
      const recovered = await page.evaluate(() => {
        const w = document.querySelector('.screen-frame[data-slot="0"] webview');
        return { src: w?.src || '', errLine: document.getElementById('errorLine')?.textContent || '' };
      });
      const m = /deck-start=(\d+)/.exec(recovered.src);
      assert.ok(m, 'Page fallback must carry deck-start timestamp: ' + recovered.src);
      const resumeT = Number(m[1]);
      assert.ok(resumeT >= Math.max(4, Math.floor(playedSec) - 3), 'Fallback must resume near last good position (~' + playedSec + 's): ' + resumeT);
      assert.match(recovered.errLine, /switched to the YouTube page player/i, 'Expected switch status before playback resumes: ' + recovered.errLine);
      await page.screenshot({ path: path.join(OUT, '04-silent-reset-recovered.png'), animations: 'disabled' });

      const clearDeadline = Date.now() + 40000;
      let cleared = null;
      while (Date.now() < clearDeadline) {
        cleared = await page.evaluate(async () => {
          const w = document.querySelector('.screen-frame[data-slot="0"] webview');
          let media = null;
          try {
            if (w) media = await w.executeJavaScript('(() => { const v = document.querySelector("#movie_player video, video"); return v ? { t: v.currentTime, p: v.paused } : null; })()');
          } catch (_) {}
          return { hasWebview: !!w, errLine: document.getElementById('errorLine')?.textContent || '', media };
        });
        if (cleared.hasWebview && cleared.errLine === '' && cleared.media && !cleared.media.p && cleared.media.t > resumeT + 1) break;
        await page.waitForTimeout(500);
      }
      assert.ok(cleared && cleared.hasWebview && cleared.errLine === '' && cleared.media && !cleared.media.p && cleared.media.t > resumeT + 1,
        'Expected fallback status cleared once page playback advances: ' + JSON.stringify(cleared));
      await page.screenshot({ path: path.join(OUT, '05-silent-reset-status-cleared.png'), animations: 'disabled' });
    });

    assert.equal(errors.length, 0, 'Zero page errors expected: ' + JSON.stringify(errors));
    console.log(`ALL ${checks.length} CHECKS PASSED`);
  } finally {
    await app.close();
    if (fs.existsSync(profile)) fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
