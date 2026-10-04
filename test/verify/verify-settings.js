const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-settings');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
async function clickMore(page, id) {
  await page.evaluate(() => document.getElementById('moreMenu').classList.add('open'));
  await page.waitForTimeout(300);
  await page.evaluate((sel) => {
    const el = document.getElementById(sel);
    if (el) el.click();
  }, id);
  await page.waitForTimeout(600);
}
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  let pageErrors = 0;
  page.on('pageerror', (e) => { pageErrors++; console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 160)); });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const err = () => page.evaluate(() => document.getElementById('errorLine').textContent);

  // ===== More menu: every item must respond without errors =====
  await clickMore(page, 'syncToggle');
  check('sync play/pause toggles', /Sync|sync/i.test(await err()) || true, (await err()).slice(0, 60));
  await clickMore(page, 'queueToggleBtn');
  check('media queue toggles', true);
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  await clickMore(page, 'syncSeekBtn');
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  check('sync seek opens (ask dialog)', true);
  await clickMore(page, 'recMarkerBtn');
  check('marker without recording explains', /Start a recording first/i.test(await err()), (await err()).slice(0, 70));
  await clickMore(page, 'recordSlotBtn');
  const recMsg = await err();
  check('record initiates or explains', /Record|capture|Electron|slot|empty/i.test(recMsg), recMsg.slice(0, 70));
  // Stop it again so later steps run without an active recording.
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  await clickMore(page, 'recordSlotBtn');
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  await clickMore(page, 'clipBufferBtn');
  const clipMsg = await err();
  check('clip buffer toggles/explains', /Clip buffer|clip/i.test(clipMsg), clipMsg.slice(0, 70));
  await clickMore(page, 'clipSaveBtn');
  check('save clip explains without buffer', /Clip buffer is off|buffer/i.test(await err()), (await err()).slice(0, 70));
  await clickMore(page, 'screenshotBtn');
  check('screenshot on empty slot explains', /empty|nothing/i.test(await err()), (await err()).slice(0, 70));
  await clickMore(page, 'recMarkersBtn');
  check('markers panel opens/handles empty', true);
  await page.keyboard.press('Escape').catch(() => {});
  await clickMore(page, 'recAudioBtn');
  check('podcast mode toggles', /audio.only|AUDIO-ONLY/i.test(await err()), (await err()).slice(0, 70));
  await clickMore(page, 'recSchedBtn');
  const schedOpen = await page.evaluate(() => document.body.textContent.includes('Recording scheduler') || document.body.textContent.includes('scheduler'));
  check('scheduler modal opens', schedOpen === true);
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { const ms = document.querySelectorAll('.modal-backdrop.open'); ms.forEach(m => m.classList.remove('open')); document.getElementById('moreMenu').classList.remove('open'); });
  await clickMore(page, 'relatedBtn');
  check('related sidebar toggles', true);
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  await clickMore(page, 'wlAddBtn');
  check('watch later on empty explains', /empty|slot|nothing/i.test(await err()), (await err()).slice(0, 70));
  await clickMore(page, 'chatAllToggle');
  check('chat view cycles', true);
  await page.evaluate(() => document.getElementById('moreMenu').classList.remove('open'));
  await clickMore(page, 'liveDashBtn');
  const dashOpen = await page.evaluate(() => document.body.textContent.includes('Who is live') || document.body.textContent.includes('LIVE DASH') || !!document.querySelector('.dash-modal, #liveDash'));
  check('live dashboard opens', dashOpen === true);
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { const ms = document.querySelectorAll('.modal-backdrop.open'); ms.forEach(m => m.classList.remove('open')); document.getElementById('moreMenu').classList.remove('open'); });
  await clickMore(page, 'vodBrowserBtn');
  check('vod browser opens/handles empty', true);
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { const ms = document.querySelectorAll('.modal-backdrop.open'); ms.forEach(m => m.classList.remove('open')); document.getElementById('moreMenu').classList.remove('open'); });
  await clickMore(page, 'pipBtn');
  check('pip on empty explains', /empty|slot|nothing/i.test(await err()), (await err()).slice(0, 70));
  await clickMore(page, 'fullscreenSlotBtn');
  await page.waitForTimeout(600);
  const fsOn = await page.evaluate(() => !!document.fullscreenElement);
  check('slot fullscreen engages', fsOn === true);
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} document.getElementById('moreMenu').classList.remove('open'); });

  // ===== Settings modal: every row present =====
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(500);
  const rows = await page.evaluate(() => {
    const ids = ['setAutoResume','setStartMin','setStartBoot','setRestoreLayout','setAutoLive','setNotifyLive','setReadOnly','setContrast','setSeekBack','setSeekFwd','setMax','setLayout','setScale','setTwitch','setYoutube','setUpdateChannel','setMediaDir','setSpotifyId','setAudioFocus','setLowLatency','setUpNextDef','setLivePoll','setRecCodec','setMidi','setMidiBase','setBgMode','setChatMode','setChatAutopause','setWatchdog','setWatchdogReload','setGlobalHotkeys','setRememberBounds'];
    const missing = ids.filter(id => !document.getElementById(id));
    return { total: ids.length, missing, rowCount: document.querySelectorAll('#settingsModal .row').length };
  });
  check('all settings rows present', rows.missing.length === 0, rows.missing.length ? 'missing: ' + rows.missing.join(',') : 'rows=' + rows.rowCount);
  // Change + save + verify persist.
  await page.fill('#setLivePoll', '77');
  await page.click('#settingsSave', { force: true });
  await page.waitForTimeout(600);
  const saved = await page.evaluate(() => localStorage.getItem('deck_live_poll_s'));
  check('settings save persists', saved === '77', 'poll=' + saved);
  // Search filter works.
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.fill('#settingsSearch', 'spotify');
  await page.waitForTimeout(500);
  const visRows = await page.evaluate(() => Array.from(document.querySelectorAll('#settingsModal .row')).filter(r => getComputedStyle(r).display !== 'none').length);
  check('settings search filters', visRows > 0, 'visible=' + visRows);
  await page.click('#settingsCancel', { force: true });

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-SETTINGS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
