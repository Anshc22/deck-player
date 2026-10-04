const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-uifix');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // ---- Mixer Reset button ----
  await page.click('#mixerToggle', { force: true });
  await page.waitForTimeout(800);
  const resetBtn = await page.evaluate(() => !!document.getElementById('mixerReset'));
  check('mixer Reset button exists', resetBtn === true);
  await page.click('#mixerReset', { force: true });
  await page.waitForTimeout(600);
  const resetMsg = await page.evaluate(() => document.getElementById('errorLine').textContent);
  check('mixer Reset reports', /Mixer reset/i.test(resetMsg), resetMsg.slice(0, 70));
  await page.click('#mixerToggle', { force: true });

  // ---- Themed select + selection ----
  const themed = await page.evaluate(() => {
    const sel = document.createElement('select');
    document.body.appendChild(sel);
    const cs = getComputedStyle(sel);
    const bg = cs.backgroundColor, border = cs.borderColor;
    sel.remove();
    let selBg = '', selColor = '';
    try {
      for (const sh of document.styleSheets) {
        try {
          for (const r of sh.cssRules) {
            if (r.selectorText === '::selection') { selBg = r.style.background; selColor = r.style.color; }
          }
        } catch (e) {}
      }
    } catch (e) {}
    return { bg, border, selBg, selColor };
  });
  check('selects use theme background', /26|30|18|20/.test(themed.bg.replace(/\D/g, '').slice(0, 6)) || themed.bg !== 'rgb(255, 255, 255)', JSON.stringify(themed).slice(0, 120));
  check('selection color themed', themed.selBg !== '' && !/0,\s*0,\s*255|0% 0% 100%/.test(themed.selBg), JSON.stringify({ selBg: themed.selBg }));

  // ---- Theater sizes remembered separately ----
  const theater = await page.evaluate(() => {
    localStorage.setItem('deck_chat_width', '300');
    localStorage.setItem('deck_chat_width_theater', '500');
    document.body.classList.remove('theater');
    return true;
  });
  await page.keyboard.press('t');
  await page.waitForTimeout(600);
  const tOn = await page.evaluate(() => ({
    theater: document.body.classList.contains('theater'),
    w: getComputedStyle(document.documentElement).getPropertyValue('--chat-width').trim()
  }));
  check('theater loads its own chat width', tOn.theater && tOn.w === '500px', JSON.stringify(tOn));
  await page.keyboard.press('t');
  await page.waitForTimeout(600);
  const tOff = await page.evaluate(() => ({
    theater: document.body.classList.contains('theater'),
    w: getComputedStyle(document.documentElement).getPropertyValue('--chat-width').trim()
  }));
  check('exit restores home chat width', !tOff.theater && tOff.w === '300px', JSON.stringify(tOff));

  // ---- Spotify validation (no browser opens on bad ID) ----
  const sp = await page.evaluate(() => window.deck.startSpotifyOAuth());
  check('spotify connect validates client id first', !!(sp && sp.ok === false && /Client-ID|hex/i.test(sp.error || '')), JSON.stringify(sp).slice(0, 120));

  // ---- Related titles render (seeded library fallback path) ----
  await page.evaluate(() => {
    localStorage.setItem('deck_recent_v1', JSON.stringify([
      { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: 'Seed Video Title', kind: 'youtube' }
    ]));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(400);
  await page.click('#relatedBtn', { force: true });
  await page.waitForTimeout(6000);
  const rel = await page.evaluate(() => ({
    titles: Array.from(document.querySelectorAll('#relatedList .rel-title-text')).map(el => el.textContent),
    subs: Array.from(document.querySelectorAll('#relatedList .rel-sub')).map(el => el.textContent)
  }));
  check('related rows show titles (not just subs)', rel.titles.some(t => t && t.trim().length > 0), JSON.stringify({ titles: rel.titles.slice(0, 3) }));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-UIFIX: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
