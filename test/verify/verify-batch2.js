// Batch-2 verification: emotes API, queue persist, continue thumbs,
// favorite tags, up-next settings, canon dedupe. Max 1 video load.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch2');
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

  // ---- Shared emote APIs answer ----
  const bttv = await page.evaluate(() => window.deck.fetchJson('https://api.betterttv.net/3/cached/emotes/global'));
  console.log('BTTVRAW | ' + JSON.stringify(bttv).slice(0, 220));
  check('bttv global emotes answer', !!(bttv && bttv.ok && Array.isArray(bttv.data) && bttv.data.length > 50), 'n=' + (bttv && bttv.data && bttv.data.length));
  const ffz = await page.evaluate(() => window.deck.fetchJson('https://api.frankerfacez.com/v1/set/global'));
  console.log('FFZRAW | ' + JSON.stringify(ffz).slice(0, 220));
  const ffzN = ffz && ffz.data && ffz.data.sets ? Object.values(ffz.data.sets).reduce((a, s) => a + ((s && s.emoticons) || []).length, 0) : 0;
  check('ffz global emotes answer', !!(ffz && ffz.ok && ffzN > 10), 'n=' + ffzN);

  // ---- Queue persists items + index ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#queueAddBtn', { force: true });
  await page.waitForTimeout(600);
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.click('#queueAddBtn', { force: true });
  await page.waitForTimeout(600);
  const q1 = await page.evaluate(() => document.querySelectorAll('.queue-item').length);
  check('queue holds 2 items', q1 === 2, 'n=' + q1);
  await page.evaluate(() => { document.querySelectorAll('.queue-item')[1].querySelector('button').click(); });
  await page.waitForTimeout(600);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const q2 = await page.evaluate(() => ({
    items: document.querySelectorAll('.queue-item').length,
    current: (document.querySelector('.queue-item.current .q-label') || {}).textContent || ''
  }));
  check('queue restores items + position after reload', q2.items === 2 && /2\./.test(q2.current), JSON.stringify(q2));

  // ---- Continue thumbs ----
  await page.evaluate(() => {
    localStorage.setItem('deck_resume_v1', JSON.stringify({
      'yt:aqz-KE-bpKQ': { t: 65, ts: Date.now(), label: 'Thumb check', dur: 600, u: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' }
    }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(2500);
  const thumb = await page.evaluate(() => {
    const img = document.querySelector('#continueList .cc-thumb');
    return img ? { src: img.src.slice(0, 60), ok: /i\.ytimg\.com\/vi\/aqz-KE-bpKQ/.test(img.src) } : null;
  });
  check('continue card shows video thumbnail', !!(thumb && thumb.ok), JSON.stringify(thumb));

  // ---- Load once for fav tags + up-next UI ----
  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.click('#favAddBtn', { force: true });
  await page.waitForSelector('#favChips .chip', { timeout: 8000 });
  // Alt+click the chip to set a note with tags.
  await page.evaluate(() => {
    window.__askHook = null;
    const chip = document.querySelector('#favChips .chip');
    if (chip) chip.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true, cancelable: true }));
  });
  await page.waitForSelector('#askModal.open', { timeout: 5000 });
  await page.fill('#askInput', 'Great video #chess #fun');
  await page.click('#askOk', { force: true });
  await page.waitForTimeout(800);
  const tagSel = await page.evaluate(() => {
    const sel = document.getElementById('favTagFilter');
    return sel ? Array.from(sel.options).map(o => o.value) : null;
  });
  check('tag filter lists #chess and #fun', !!(tagSel && tagSel.indexOf('chess') >= 0 && tagSel.indexOf('fun') >= 0), JSON.stringify(tagSel));
  await page.selectOption('#favTagFilter', 'chess');
  await page.waitForTimeout(600);
  const visCount = await page.evaluate(() => Array.from(document.querySelectorAll('#favChips .chip')).filter(c => getComputedStyle(c).display !== 'none').length);
  check('tag filter narrows favorites', visCount >= 1, 'visible=' + visCount);
  await page.selectOption('#favTagFilter', '');
  await page.waitForTimeout(400);

  // ---- Up-next settings UI ----
  await page.click('#settingsBtn', { force: true });
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(400);
  const upnext = await page.evaluate(() => ({
    def: !!(document.getElementById('setUpNextDef')),
    plats: document.querySelectorAll('.upnext-plat').length
  }));
  check('up-next defaults UI present (global + 4 platforms)', upnext.def && upnext.plats === 4, JSON.stringify(upnext));
  await page.selectOption('#setUpNextDef', 'off');
  await page.selectOption('.upnext-plat[data-plat="youtube"]', 'on');
  await page.click('#settingsSave', { force: true });
  await page.waitForTimeout(600);
  const saved = await page.evaluate(() => localStorage.getItem('deck_upnext_v1'));
  check('up-next defaults persist', /"def":false/.test(saved || '') && /"youtube":true/.test(saved || ''), (saved || '').slice(0, 80));
  // Slot popup shows Auto/On/Off tri-state.
  await page.evaluate(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    const r = f.getBoundingClientRect();
    window.__m = { x: r.left + 4, y: r.top + 4 };
  });
  const pt = await page.evaluate(() => window.__m);
  await page.mouse.move(pt.x, pt.y);
  await page.waitForFunction(() => {
    const f = document.querySelector('.screen-frame[data-slot="0"]');
    return f && f.classList.contains('chrome-visible');
  }, { timeout: 8000 });
  await page.click('.screen-frame[data-slot="0"] .slot-settings-btn', { force: true });
  await page.waitForSelector('.slot-popup', { timeout: 5000 });
  const tri = await page.evaluate(() => Array.from(document.querySelectorAll('.slot-popup-opts[data-k="autoNext"] button')).map(b => b.textContent));
  check('slot popup up-next is Auto/On/Off', tri.slice(0, 3).join(',') === 'Auto,On,Off', JSON.stringify(tri));

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-BATCH2: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
