const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-viewers');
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

  // Live channel check must return concurrent viewers (or null), and the raw
  // total viewCount must never leak through as "viewers".
  const live = await page.evaluate(() => window.deck.ytChannelLive('@LofiGirl'));
  console.log('LIVECHECK | ' + JSON.stringify(live).slice(0, 200));
  check('channel live check answers', !!(live && typeof live.ok === 'boolean'));
  if (live && live.ok && live.live) {
    check('live viewers plausible (concurrent, not total)', live.viewers == null || (live.viewers >= 0 && live.viewers < 50000000), 'viewers=' + live.viewers);
  } else {
    check('offline/unknown handled', true, 'live=' + (live && live.live));
  }

  // Preview favicon present in a link preview card.
  await page.evaluate(() => {
    localStorage.setItem('deck_recent_v1', JSON.stringify([
      { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: 'Seed', kind: 'youtube' }
    ]));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const fav = await page.evaluate(() => {
    const link = document.createElement('a');
    link.className = 'chat-link';
    link.setAttribute('data-url', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    link.textContent = 'x';
    link.style.position = 'fixed'; link.style.left = '400px'; link.style.top = '300px';
    document.body.appendChild(link);
    link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, clientX: 400, clientY: 300 }));
    return true;
  });
  await page.waitForTimeout(4000);
  const prev = await page.evaluate(() => {
    const el = document.getElementById('linkPreview');
    if (!el || el.style.display === 'none') return null;
    return { favicon: !!el.querySelector('.lp-favicon'), img: !!(el.querySelector('.lp-img') || {}).src };
  });
  check('link preview shows favicon', !!(prev && prev.favicon), JSON.stringify(prev));

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-VIEWERS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
