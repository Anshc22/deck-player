const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-pack2';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Palette: fuzzy + new entries.
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(600);
  await page.fill('#paletteInput', 'recap');
  await page.waitForTimeout(600);
  const rec = await page.evaluate(() => Array.from(document.querySelectorAll('#paletteList .palette-item')).map(el => el.textContent));
  check('palette fuzzy finds recap', rec.some(t => /recap/i.test(t)), JSON.stringify(rec));
  await page.fill('#paletteInput', 'cheat');
  await page.waitForTimeout(600);
  const ch = await page.evaluate(() => Array.from(document.querySelectorAll('#paletteList .palette-item')).map(el => el.textContent));
  check('palette fuzzy finds cheat sheet', ch.some(t => /cheat/i.test(t)), JSON.stringify(ch));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // New actions are IIFE-scoped (not window globals): verify via palette entries.
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(600);
  await page.fill('#paletteInput', 'slot extras');
  await page.waitForTimeout(600);
  const extras = await page.evaluate(() => Array.from(document.querySelectorAll('#paletteList .palette-item')).map(el => el.textContent));
  check('all slot-extras actions registered', ['like video', 'subscribe toggle', 'video chapters', 'video details', 'Twitch events', 'chat modes'].every(k => extras.some(t => t.toLowerCase().includes(k.toLowerCase()))), JSON.stringify(extras));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // Rules UI: add a rule, row appears.
  await page.click('#settingsBtn', { force: true });
  await page.waitForTimeout(800);
  await page.fill('#ruleChannel', 'destiny');
  await page.fill('#ruleGame', 'chess');
  await page.click('#ruleAddBtn', { force: true });
  await page.waitForTimeout(600);
  const rules = await page.evaluate(() => document.getElementById('rulesList').textContent);
  check('automation rule row renders', /destiny/i.test(rules) && /chess/i.test(rules), rules.slice(0, 120));
  await page.click('#settingsCancel', { force: true });
  await page.waitForTimeout(400);

  // Spotify queue buttons exist.
  const spb = await page.evaluate(() => ({ q: !!document.getElementById('spQueueBtn'), d: !!document.getElementById('spToDeckBtn') }));
  check('spotify queue buttons present', spb.q && spb.d, JSON.stringify(spb));

  // Update channel select present.
  await page.click('#settingsBtn', { force: true });
  await page.waitForTimeout(600);
  const upd = await page.evaluate(() => ({ c: !!document.getElementById('setUpdateChannel'), r: !!document.getElementById('setUpdateRepo'), aq: !!document.getElementById('setAutoQuality'), af: !!document.getElementById('setAudioFocus') }));
  check('settings has update channel + autoquality + audiofocus', upd.c && upd.r && upd.aq && upd.af, JSON.stringify(upd));
  await page.click('#settingsCancel', { force: true });

  // Main IPCs (no auth needed for details; bot-wall may limit to title-only).
  const det = await page.evaluate(() => window.deck.ytVideoDetails('aqz-KE-bpKQ'));
  check('yt-video-details answers (full or limited)', !!(det && (det.ok || /rate-limiting/.test(det.error || ''))), JSON.stringify(det).slice(0, 160));
  const tev = await page.evaluate(() => window.deck.twitchChannelEvents('destiny'));
  check('twitch events degrades gracefully without login', tev && tev.ok === false, JSON.stringify(tev).slice(0, 120));
  const sub = await page.evaluate(() => window.deck.youtubeSubStatus('UCtest'));
  check('youtube sub-status degrades gracefully without login', sub && sub.ok === false, JSON.stringify(sub).slice(0, 120));
  const logs = await page.evaluate(() => window.deck.getLogs());
  check('log buffer reachable', !!(logs && logs.ok && Array.isArray(logs.logs)), 'entries=' + (logs && logs.logs && logs.logs.length));

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-PACK2: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
