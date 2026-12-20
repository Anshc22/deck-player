'use strict';
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/website-suggest-auth');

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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-web-sug-qa-'));
  copyRealProfile(profile);
  const app = await electron.launch({
    args: ['.', '--mute-audio', `--user-data-dir=${profile}`],
    cwd: ROOT,
    env: { ...process.env, DECK_SKIP_UPDATE: '1', DECK_NO_SINGLE_INSTANCE: '1' }
  });
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(3000);

  const pageErrors = [];
  win.on('pageerror', e => pageErrors.push(String(e)));

  // 1. Verify persist:web automatically mirrored YouTube auth cookies from defaultSession
  const cookieCheck = await app.evaluate(async ({ session }) => {
    const authNames = ['SAPISID', '__Secure-3PAPISID', 'SID', 'LOGIN_INFO'];
    const check = async (ses) => {
      const list = await ses.cookies.get({ domain: 'youtube.com' });
      const names = new Set((list || []).map(c => c && c.name).filter(Boolean));
      return { count: (list || []).length, signedIn: authNames.some(n => names.has(n)) };
    };
    return {
      def: await check(session.defaultSession),
      web: await check(session.fromPartition('persist:web'))
    };
  });
  console.log('COOKIE_MIRROR:', JSON.stringify(cookieCheck));
  if (cookieCheck.def.signedIn) {
    assert.equal(cookieCheck.web.signedIn, true, 'persist:web must mirror YouTube auth cookies from defaultSession');
  }

  // 2. Seed noisy auth URLs + duplicates into deck_websites_v1 and open an integrated browser slot
  await win.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('deck_websites_v1') || '{"pages":{},"sites":{}}');
    raw.pages = raw.pages || {};
    const now = Date.now();
    raw.pages['https://accounts.google.com/v3/signin/identifier?continue=https://www.youtube.com/signin'] = { url: 'https://accounts.google.com/v3/signin/identifier?continue=https://www.youtube.com/signin', title: 'Sign in - Google Accounts', last: now + 500 };
    raw.pages['https://accounts.google.com/v3/signin/rejected?continue=https://www.youtube.com/signin'] = { url: 'https://accounts.google.com/v3/signin/rejected?continue=https://www.youtube.com/signin', title: 'Couldn’t sign you in', last: now + 400 };
    raw.pages['https://www.youtube.com/?themeRefresh=1'] = { url: 'https://www.youtube.com/?themeRefresh=1', title: 'YouTube', last: now + 300 };
    raw.pages['https://www.youtube.com/'] = { url: 'https://www.youtube.com/', title: 'YouTube Home', last: now + 200 };
    raw.pages['https://www.youtube.com/watch?v=sKrPbRl0YPg'] = { url: 'https://www.youtube.com/watch?v=sKrPbRl0YPg', title: 'RANK 1 FIORA COACHING, (VERY GOOD MACRO GUIDE)', last: now + 100 };
    raw.pages['https://www.youtube.com/results?search_query=hbomberguy'] = { url: 'https://www.youtube.com/results?search_query=hbomberguy', title: 'hbomberguy — YouTube Search', last: now + 50 };
    localStorage.setItem('deck_websites_v1', JSON.stringify(raw));
  });
  await win.reload();
  await win.waitForLoadState('domcontentloaded');
  await win.waitForTimeout(2500);

  // Open an integrated website browser slot via #urlInput
  await win.fill('#urlInput', 'https://example.com');
  await win.press('#urlInput', 'Enter');
  await win.waitForTimeout(1500);

  const addr = win.locator('.website-address input').first();
  assert.equal(await addr.isVisible(), true, 'integrated browser address input must be visible');

  // Verify no native datalist attribute
  const listAttr = await addr.getAttribute('list');
  assert.equal(listAttr, null, 'address input must not use native datalist');

  // Type "you" to trigger custom bounded dropdown
  await addr.click();
  await addr.fill('you');
  await win.waitForTimeout(250);

  const sugInfo = await win.evaluate(() => {
    const el = document.getElementById('deckWebsiteSuggest');
    const addrForm = document.querySelector('.website-address');
    const r = el ? el.getBoundingClientRect() : null;
    const ar = addrForm ? addrForm.getBoundingClientRect() : null;
    const rows = el ? Array.from(el.querySelectorAll('.ws-row')).map(b => ({
      title: b.querySelector('.ws-title')?.textContent || '',
      url: b.querySelector('.ws-url')?.textContent || ''
    })) : [];
    return {
      hidden: el ? el.hidden : true,
      rect: r ? r.toJSON() : null,
      addrRect: ar ? ar.toJSON() : null,
      vw: window.innerWidth,
      vh: window.innerHeight,
      rows
    };
  });
  console.log('SUGGEST_INFO:', JSON.stringify(sugInfo));
  await win.screenshot({ path: path.join(OUT, '01-website-suggest-dropdown.png') });

  assert.equal(sugInfo.hidden, false, 'custom suggestions dropdown must be open');
  assert.ok(sugInfo.rows.length >= 2 && sugInfo.rows.length <= 10, 'should show bounded 2..10 suggestions');
  assert.equal(sugInfo.rows.some(r => /accounts\.google\.com|signin\/rejected|signin\/identifier/i.test(r.url)), false, 'must filter out Google auth/rejected noise');
  assert.equal(sugInfo.rows.filter(r => /^www\.youtube\.com\/?(?:\?themeRefresh=1)?$/i.test(r.url)).length, 1, 'must deduplicate ?themeRefresh=1');
  assert.ok(sugInfo.rect.left >= 0 && sugInfo.rect.right <= sugInfo.vw, 'dropdown must stay within horizontal viewport');
  assert.ok(sugInfo.rect.top >= 0 && sugInfo.rect.bottom <= sugInfo.vh, 'dropdown must stay within vertical viewport');
  assert.ok(sugInfo.rect.width <= sugInfo.addrRect.width + 4, 'dropdown width must match address bar');

  // Keyboard ArrowDown highlights row 0, Escape closes dropdown
  await addr.press('ArrowDown');
  const highlighted = await win.evaluate(() => !!document.querySelector('#deckWebsiteSuggest .ws-row.on'));
  assert.equal(highlighted, true, 'ArrowDown must highlight suggestion row');
  await addr.press('Escape');
  const closedOnEsc = await win.evaluate(() => !!document.getElementById('deckWebsiteSuggest')?.hidden);
  assert.equal(closedOnEsc, true, 'Escape must close suggestions dropdown');

  // 3. Verify Google auth UA on persist:web webview
  const authUaCheck = await app.evaluate(async ({ session, webContents }) => {
    const webSes = session.fromPartition('persist:web');
    const hasHook = !!webSes.__deckGoogleAuthUa;
    const guests = webContents.getAllWebContents().filter(wc => wc.getType() === 'webview');
    return { hasHook, guestCount: guests.length };
  });
  console.log('AUTH_UA_CHECK:', JSON.stringify(authUaCheck));
  assert.equal(authUaCheck.hasHook, true, 'persist:web must have Google auth honest-UA header hook installed');

  assert.equal(pageErrors.length, 0, 'pageErrors: ' + pageErrors.join('; '));
  console.log('WEBSITE_SUGGEST_AUTH_QA: PASS');
  await app.close();
  fs.rmSync(profile, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });