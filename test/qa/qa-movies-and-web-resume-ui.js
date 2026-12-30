'use strict';
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'test', 'output', 'movies-web-resume');
fs.mkdirSync(OUT_DIR, { recursive: true });

function copyProfile(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  const skip = new Set([
    'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'GrShaderCache',
    'Service Worker', 'blob_storage', 'Session Storage', 'Crashpad',
    'deck-sync-state.json', 'deck-sync-state.json.bak', 'deck-sync-secrets.bin'
  ]);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip.has(ent.name) || ent.name.startsWith('deck-sync')) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    try {
      if (ent.isDirectory()) copyProfile(s, d);
      else fs.copyFileSync(s, d);
    } catch (_) {}
  }
}

(async () => {
  process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC = '1';
  const realProfile = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Deck');
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-movies-web-'));
  if (fs.existsSync(realProfile)) copyProfile(realProfile, tmpProfile);

  const { app, page, errors } = await launch({ profile: tmpProfile });
  try {
    await page.setViewportSize({ width: 1500, height: 960 });
    await page.evaluate(() => window.DeckStartup && window.DeckStartup.all && window.DeckStartup.all());
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 25000 });
    await page.waitForTimeout(1500);

    // 1. Open TV & Local Library modal
    await page.evaluate(() => {
      if (window.__deck25?.tvLibraryOpen) window.__deck25.tvLibraryOpen();
    });
    await page.waitForSelector('#tvLibraryModal', { timeout: 15000 });
    // Wait for iTunes / Wikipedia movie poster fetches to finish
    await page.waitForTimeout(5000);

    const movieInfo = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#tvLibraryModal .tv-movie-card'));
      return {
        count: cards.length,
        inGrid: cards.every(c => !!c.closest('.tv-poster-grid')),
        cards: cards.map(c => {
          const img = c.querySelector('.tv-card-poster img');
          return {
            title: c.querySelector('.tv-card-meta strong')?.textContent?.trim() || '',
            badge: c.querySelector('.tv-card-seasons')?.textContent?.trim() || '',
            dev: c.querySelector('.tv-card-dev')?.textContent?.trim() || '',
            hasImg: !!img,
            imgLoaded: !!(img && img.complete && img.naturalWidth > 0),
            src: img ? img.getAttribute('src') : ''
          };
        })
      };
    });
    console.log('MOVIE_CARDS:', JSON.stringify(movieInfo, null, 2));
    assert.ok(movieInfo.count >= 1, 'Expected movie poster cards in TV & Local Library');
    assert.equal(movieInfo.inGrid, true, 'All movie cards must render inside .tv-poster-grid');

    // Scroll movies section into view and screenshot
    await page.evaluate(() => {
      const firstMovie = document.querySelector('#tvLibraryModal .tv-movie-card');
      if (firstMovie) firstMovie.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(600);
    await page.locator('#tvLibraryModal .tv-lib-modal').screenshot({
      path: path.join(OUT_DIR, '01-movies-poster-cards.png'),
      animations: 'disabled'
    });

    // Close TV modal
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // 2. Verify integrated browser slot <video> progress -> Deck resume map wiring
    const webResumeCheck = await page.evaluate(async () => {
      const testUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      // Load in website mode into slot 0
      if (typeof window.__deck25?.websiteOpen === 'function') {
        window.__deck25.websiteOpen(testUrl, 0);
      } else if (typeof loadUrl === 'function') {
        if (typeof deckWebsiteMode === 'function') deckWebsiteMode(testUrl, 'website');
        loadUrl(testUrl, 0);
      }
      await new Promise(r => setTimeout(r, 600));
      const wv = document.querySelector('webview[data-website]');
      if (!wv) return { hasWebview: false };
      // Simulate the preload's deck-website-video-progress IPC event
      const ev = new Event('ipc-message');
      ev.channel = 'deck-website-video-progress';
      ev.args = [{ url: testUrl, t: 123, dur: 213, paused: false, title: 'Rick Astley - Never Gonna Give You Up - YouTube' }];
      wv.dispatchEvent(ev);
      await new Promise(r => setTimeout(r, 200));
      const raw = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}');
      const hit = raw['yt:dQw4w9WgXcQ'] || null;
      return { hasWebview: true, hit };
    });
    console.log('WEB_RESUME:', JSON.stringify(webResumeCheck));
    assert.equal(webResumeCheck.hasWebview, true, 'Website webview must mount');
    assert.ok(webResumeCheck.hit && webResumeCheck.hit.t === 123 && webResumeCheck.hit.dur === 213,
      'Website video progress must persist to deck_resume_v1 under yt:<id>: ' + JSON.stringify(webResumeCheck.hit));

    assert.deepEqual(errors, [], 'Zero page errors expected');
    console.log('MOVIES_AND_WEB_RESUME_UI_PASS');
  } finally {
    await app.evaluate(({ app }) => { app.isQuitting = true; }).catch(() => {});
    await app.close().catch(() => {});
    try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch (_) {}
  }
})().catch((e) => {
  console.error('MOVIES_AND_WEB_RESUME_UI_FAIL:', e);
  process.exitCode = 1;
});
