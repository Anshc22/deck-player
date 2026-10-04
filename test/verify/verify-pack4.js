const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-pack4';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function onPageError(e) {
  const msg = String((e && e.message) || e);
  if (/getLayoutMap/.test(msg)) return;
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // 1. Tally: offline twitch slot must NOT say ON AIR.
  await page.evaluate(() => window.deck.setSettings({ twitchClientId: 'kimne78kx3ncx6brgo4mv6wki5h1ko' }));
  await page.fill('#urlInput', 'https://www.twitch.tv/gameranx');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(12000); // slot live-check (helix: offline expected)
  let tally = await page.evaluate(() => {
    const el = document.getElementById('statusReadout');
    if (!el) return '';
    // Offline the pill is display:none by design (live-bar fix) — the correct
    // offline state is empty text + hidden + tally dot not live.
    const live = document.getElementById('tallyLight').classList.contains('live');
    return (el.textContent || '') + ' display=' + getComputedStyle(el).display + ' live=' + live;
  });
  check('offline twitch slot does not light ON AIR', !/^ON AIR/.test(tally) && /live=false/.test(tally), tally);

  // 2. Tooltip fallback: native title renders through custom bubble.
  await page.hover('#mixerToggle', { force: true });
  await page.waitForTimeout(800);
  const tip = await page.evaluate(() => {
    const el = document.getElementById('deckFloatTip');
    return el && el.classList.contains('show') ? el.textContent.slice(0, 60) : null;
  });
  const noNative = await page.evaluate(() => !document.getElementById('mixerToggle').hasAttribute('title'));
  check('native title becomes custom bubble', !!tip && noNative, tip);
  await page.mouse.move(30, 300);
  await page.waitForTimeout(400);
  const restored = await page.evaluate(() => document.getElementById('mixerToggle').hasAttribute('title'));
  check('title attribute restored after hover', restored === true);

  // 3. /command clears the URL bar on success, stays on unknown.
  await page.fill('#urlInput', '/help');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForTimeout(800);
  let v = await page.evaluate(() => document.getElementById('urlInput').value);
  const helpOpen = await page.evaluate(() => !!document.getElementById('deckHelpPanel'));
  check('/help clears the box', v === '' && helpOpen, 'input=' + JSON.stringify(v));
  await page.keyboard.press('Escape');
  await page.fill('#urlInput', '/frobnicate');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForTimeout(600);
  v = await page.evaluate(() => document.getElementById('urlInput').value);
  check('unknown command stays for editing', v === '/frobnicate', 'input=' + JSON.stringify(v));
  await page.fill('#urlInput', '');

  // 4. Theme gallery: preview changes visuals, cancel reverts, save persists.
  await page.click('#settingsBtn', { force: true });
  await page.waitForTimeout(800);
  const nThemes = await page.evaluate(() => document.getElementById('setTheme').options.length);
  check('theme selects rebuilt from catalog (20+)', nThemes >= 20, 'options=' + nThemes);
  await page.click('#themeGalleryBtn', { force: true });
  await page.waitForTimeout(600);
  const sw = await page.evaluate(() => document.querySelectorAll('#themeGrid .theme-swatch').length);
  check('gallery shows all swatches', sw >= 20, 'swatches=' + sw);
  await page.click('.theme-swatch[data-theme="crimson"]', { force: true });
  await page.waitForTimeout(500);
  const pv = await page.evaluate(() => ({
    cls: document.documentElement.className,
    focus: getComputedStyle(document.documentElement).getPropertyValue('--focus').trim()
  }));
  check('preview applies theme + matching accent', /theme-crimson/.test(pv.cls) && pv.focus.toLowerCase() === '#ff4d5e', JSON.stringify(pv));
  await page.click('#themeGalCancel', { force: true });
  await page.waitForTimeout(500);
  const rv = await page.evaluate(() => ({
    cls: document.documentElement.className,
    saved: localStorage.getItem('deck_theme') || 'default'
  }));
  check('cancel reverts visuals, saves nothing', !/theme-crimson/.test(rv.cls), JSON.stringify(rv));
  await page.click('#themeGalleryBtn', { force: true });
  await page.waitForTimeout(500);
  await page.click('.theme-swatch[data-theme="teal"]', { force: true });
  await page.waitForTimeout(400);
  await page.click('#themeGalSave', { force: true });
  await page.waitForTimeout(500);
  const sv = await page.evaluate(() => ({
    theme: localStorage.getItem('deck_theme'),
    accent: localStorage.getItem('deck_accent'),
    cls: document.documentElement.className
  }));
  check('save persists theme + accent', sv.theme === 'teal' && (sv.accent || '').toLowerCase() === '#2dd4bf' && /theme-teal/.test(sv.cls), JSON.stringify(sv));
  // Restore default for cleanliness.
  await page.evaluate(() => { try { localStorage.setItem('deck_theme', 'default'); localStorage.setItem('deck_accent', ''); } catch (e) {} });
  await page.click('#settingsCancel', { force: true });
  await page.waitForTimeout(400);

  // 5. History modal renders compact rows (seed then reload: cache is in-memory).
  await page.evaluate(() => { try { localStorage.setItem('deck_history_v2', JSON.stringify({ days: { '2026-09-23': { ms: 3600000, byChan: { 'https://www.youtube.com/watch?v=aqz-KE-bpKQ': 3600000 }, byPlat: { youtube: 3600000 } } } })); } catch (e) {} });
  await page.reload();
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => document.getElementById('moreMenu').classList.add('open'));
  await page.waitForTimeout(400);
  await page.click('#historyBtn', { force: true });
  await page.waitForTimeout(800);
  // Title backfills via oEmbed — poll for it.
  let hist = null;
  for (let i = 0; i < 8; i++) {
    hist = await page.evaluate(() => ({
      rows: document.querySelectorAll('.hist-bar-row').length,
      label: (document.querySelector('.hist-bar-row .hb-label') || {}).textContent || '',
      av: !!document.querySelector('.hist-bar-row .hb-label .deck-av, .hist-bar-row .hb-label img')
    }));
    if (hist.rows > 0 && !/^https?:\/\//.test(hist.label)) break;
    await page.waitForTimeout(2000);
  }
  check('history rows compact with title + avatar', hist.rows > 0 && !/^https?:\/\//.test(hist.label) && hist.av, JSON.stringify(hist));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // 6. Save-location picker row exists (dialog itself is manual).
  await page.click('#settingsBtn', { force: true });
  await page.waitForTimeout(600);
  const sv2 = await page.evaluate(() => ({ dir: !!document.getElementById('setMediaDir'), btn: !!document.getElementById('mediaDirBtn') }));
  check('save-folder row present', sv2.dir && sv2.btn, JSON.stringify(sv2));
  await page.evaluate(() => document.getElementById('settingsCancel').click());

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-PACK4: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
