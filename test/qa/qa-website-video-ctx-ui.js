'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/website-video-ctx');

function copyRealProfile(dst) {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const skip = new Set(['playable', 'transcripts', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker', 'blob_storage', 'Crashpad', 'subcache', 'backups']);
  for (const name of fs.readdirSync(src)) {
    if (skip.has(name)) continue;
    try { fs.cpSync(path.join(src, name), path.join(dst, name), { recursive: true, force: true }); } catch (_) {}
  }
}

function startGenericVideoServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Generic Video Site — Demo Clip</title></head>
      <body style="margin:0;background:#0f172a;color:#fff;font-family:sans-serif;display:grid;place-items:center;height:100vh">
        <div class="video-player" style="position:relative;width:640px;height:360px;background:#1e293b;border-radius:12px;overflow:hidden">
          <video id="v" width="640" height="360" src="http://127.0.0.1:${srv.address().port}/clip.mp4" style="width:100%;height:100%;display:block"></video>
          <div id="overlay" style="position:absolute;inset:0;display:grid;place-items:center;font-size:20px">Generic site video player (blocks right-click)</div>
        </div>
        <script>
          document.getElementById('overlay').addEventListener('contextmenu', (e) => { e.preventDefault(); });
        </script>
      </body></html>`);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startGenericVideoServer();
  const genericUrl = `http://127.0.0.1:${srv.address().port}/watch`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-webvidctx-qa-'));
  copyRealProfile(profile);

  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(2500);

  const pageErrors = [];
  win.on('pageerror', e => pageErrors.push(String(e)));

  try {
    // 1. Open an integrated website browser slot and navigate to the exact YouTube video from user's screenshot
    await win.fill('#urlInput', 'https://example.com');
    await win.press('#urlInput', 'Enter');
    await win.waitForSelector('.website-address input', { timeout: 10000 });
    const addr = win.locator('.website-address input').first();
    await addr.fill('https://www.youtube.com/watch?v=XBVFp0D2APM');
    await addr.press('Enter');
    await win.waitForTimeout(6000);

    // Right-click in the middle of the YouTube video player inside the webview
    const wbBox = await win.locator('.website-slot webview').first().boundingBox();
    assert.ok(wbBox && wbBox.width > 200, 'webview must be visible');
    await win.mouse.click(wbBox.x + wbBox.width * 0.45, wbBox.y + wbBox.height * 0.42, { button: 'right' });
    await win.waitForSelector('.deck-ctx-menu, .deck-link-menu', { timeout: 6000 });
    await win.waitForTimeout(250);

    const ytMenu = await win.evaluate(() => {
      const m = document.querySelector('.deck-ctx-menu, .deck-link-menu');
      return m ? [...m.querySelectorAll('button')].map(b => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
    });
    console.log('YT_VIDEO_CTX_ITEMS:', JSON.stringify(ytMenu));
    assert.ok(ytMenu.length >= 6, 'Deck context menu must open on YouTube video inside integrated browser');
    assert.ok(ytMenu.some(t => /Media library|Media queue/i.test(t)), 'must include Media library/queue options');
    assert.ok(ytMenu.some(t => /Identify song/i.test(t)), 'must include Identify song option');
    assert.ok(ytMenu.some(t => /Loop video/i.test(t)), 'must include Loop video option');
    await win.screenshot({ path: path.join(OUT, '01-youtube-video-ctx.png') });

    // Close menu and test a generic third-party site with a custom overlay blocking contextmenu
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);
    await addr.fill(genericUrl);
    await addr.press('Enter');
    await win.waitForTimeout(2000);

    await win.mouse.click(wbBox.x + wbBox.width * 0.5, wbBox.y + wbBox.height * 0.5, { button: 'right' });
    await win.waitForSelector('.deck-ctx-menu, .deck-link-menu', { timeout: 6000 });
    await win.waitForTimeout(250);

    const genMenu = await win.evaluate(() => {
      const m = document.querySelector('.deck-ctx-menu, .deck-link-menu');
      return m ? [...m.querySelectorAll('button')].map(b => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
    });
    console.log('GENERIC_VIDEO_CTX_ITEMS:', JSON.stringify(genMenu));
    assert.ok(genMenu.length >= 6, 'Deck context menu must open on generic third-party video');
    assert.ok(genMenu.some(t => /Media queue|Media library/i.test(t)), 'generic video menu must include queue/library');
    assert.ok(genMenu.some(t => /Identify song/i.test(t)), 'generic video menu must include Identify song');
    assert.ok(genMenu.some(t => /Loop video/i.test(t)), 'generic video menu must include Loop video');
    assert.equal(pageErrors.length, 0, 'expected 0 page errors, got: ' + pageErrors.join('; '));

    await win.screenshot({ path: path.join(OUT, '02-generic-site-video-ctx.png') });
    console.log('PASS: qa-website-video-ctx-ui');
  } finally {
    await app.close();
    srv.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
