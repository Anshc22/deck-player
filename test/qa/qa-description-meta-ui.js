'use strict';
// The YouTube Description tab must show video/stream metadata above the text:
// channel, upload/stream date, views or live viewers, duration and likes.
// Silent Electron. VOD uses real YouTube data; the live phase resolves the
// 24/7 LofiGirl live stream, then a seeded live patch proves the deterministic
// "Live · N watching / Started" wording even when the network is slow.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/description-meta');
const PROFILE = path.join(OUT, 'profile');
const URL_ = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function ytLiveUrl() {
  try {
    const res = await fetch('https://www.youtube.com/@LofiGirl/live', {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000)
    });
    const html = await res.text();
    const hit = html.match(/watch\?v=([A-Za-z0-9_-]{11})/) || html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    if (hit) return 'https://www.youtube.com/watch?v=' + hit[1];
  } catch (_) {}
  return null;
}

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [], failures = [];
  const check = async (name, run) => {
    try { await run(); checks.push(name); console.log('PASS ' + name); }
    catch (e) { failures.push({ name, error: e.stack }); console.log('FAIL ' + name + ': ' + e.message); }
  };
  const metaText = () => page.evaluate(() => {
    const m = document.querySelector('.ytd-view:not([hidden]) .ytd-meta');
    return m ? m.innerText.replace(/\s+/g, ' ').trim() : '';
  });
  const load = async (url) => {
    await page.evaluate((u) => {
      const inp = document.getElementById('urlInput');
      if (!inp) throw new Error('url bar missing');
      inp.value = u;
      document.getElementById('loadForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }, url);
    await page.waitForSelector('.ytc-tabs button[data-t="description"]', { timeout: 45000 });
  };
  const openDescription = async () => {
    await page.evaluate(() => {
      if (document.getElementById('stage')?.classList.contains('chat-hidden')) document.getElementById('chatToggle')?.click();
    });
    await page.locator('.ytc-tabs button[data-t="description"]').first().click();
    await page.waitForSelector('.ytd-view:not([hidden]) .ytd-meta', { timeout: 15000 });
  };
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => window.DeckStartup.all());
    await page.waitForFunction(() => window.__deckReady === true && !!window.__deck25, null, { timeout: 60000 });

    await load(URL_);
    await openDescription();

    await check('description shows uploaded date, views, channel and duration', async () => {
      await page.waitForFunction(() => {
        const m = document.querySelector('.ytd-view:not([hidden]) .ytd-meta');
        if (!m || m.hidden) return false;
        const t = m.textContent || '';
        return /views/.test(t) && /Uploaded/.test(t) && /\d+:\d\d/.test(t);
      }, null, { timeout: 45000 });
      const meta = await page.evaluate(() => {
        const m = document.querySelector('.ytd-view:not([hidden]) .ytd-meta');
        return {
          text: m.innerText.replace(/\s+/g, ' ').trim(),
          titles: [...m.querySelectorAll('span')].map(s => s.title).filter(Boolean),
          segments: [...m.querySelectorAll('span')].map(s => s.textContent.trim())
        };
      });
      assert.ok(meta.segments.length >= 4, 'metadata needs channel, views, date and duration: ' + JSON.stringify(meta));
      assert.match(meta.text, /\d+(?:\.\d+)?[KMB]? views/);
      assert.match(meta.text, /Uploaded \S/);
      assert.match(meta.text, /\d+:\d\d/);
      assert.match(meta.text, /Rick Astley/);
      assert.ok(meta.titles.some(t => /\d{4}/.test(t)), 'exact date title missing: ' + JSON.stringify(meta.titles));
      console.log('vod meta: ' + meta.text);
      await page.screenshot({ path: path.join(OUT, 'description-meta-vod.png') });
    });

    await check('a real live stream shows watchers and a start date', async () => {
      const live = await ytLiveUrl();
      assert.ok(live, 'could not resolve a live YouTube stream');
      await load(live);
      await openDescription();
      await page.waitForFunction(() => {
        const m = document.querySelector('.ytd-view:not([hidden]) .ytd-meta');
        return !!m && /Live · [\d.]+[KMB]? watching/.test(m.textContent || '');
      }, null, { timeout: 45000 });
      const text = await metaText();
      assert.match(text, /Live · [\d.]+[KMB]? watching/);
      assert.match(text, /(?:Started|Streamed) \S/);
      assert.doesNotMatch(text, /\b views\b/);
      console.log('real live meta: ' + text);
      await page.screenshot({ path: path.join(OUT, 'description-meta-live.png') });
    });

    await check('seeded live wording stays Live/Started/likes', async () => {
      await page.evaluate((u) => {
        window.__deck25.qaVinfoSeed(u, { channel: 'QA Live Channel', live: true, viewers: 52100, likes: 5200, pastLive: null, pubMs: Date.now() - 3600000, pubText: 'Started streaming 1 hour ago' });
        window.dispatchEvent(new CustomEvent('deck-media-info', { detail: { urls: [u] } }));
      }, URL_);
      await load(URL_);
      await openDescription();
      await page.waitForFunction(() => /Live/.test(document.querySelector('.ytd-view:not([hidden]) .ytd-meta')?.textContent || ''), null, { timeout: 5000 });
      const text = await metaText();
      assert.match(text, /Live · 52\.1K watching/);
      assert.match(text, /Started \S/);
      assert.match(text, /5\.2K likes/);
      assert.doesNotMatch(text, /\b views\b/);
      console.log('seeded live meta: ' + text);
      await page.screenshot({ path: path.join(OUT, 'description-meta-seeded-live.png') });
    });

    assert.deepEqual(errors, [], 'renderer errors: ' + errors.join('\n'));
  } finally {
    const result = { ok: !failures.length, checks, failures, pageErrors: errors, at: new Date().toISOString() };
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify(result, null, 2));
    console.log(checks.length + ' passed, ' + failures.length + ' failed -> ' + OUT);
    await app.close();
  }
  if (failures.length) { for (const f of failures) console.error(f.name + '\n' + f.error); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
