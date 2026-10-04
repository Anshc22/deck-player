const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-statsfs');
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
  page.on('pageerror', (e) => console.log('PAGEERROR | ' + String((e && e.message) || e).slice(0, 200)));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1200);

  const det = await page.evaluate(async () => {
    try { return await window.deck.ytVideoDetails('jNQXAC9IVRw'); }
    catch (e) { return { error: String(e && e.message) }; }
  });
  console.log('DETAILS | ' + JSON.stringify({ ok: det && det.ok, viewCount: det && det.viewCount, live: det && det.live, title: det && det.title }).slice(0, 200));

  await page.fill('#urlInput', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.waitForTimeout(6000);

  const vod = await page.evaluate(() => window.__deck25.slotStatsSet(0, { views: 1234567, live: false }));
  console.log('VODSTATS | ' + JSON.stringify(vod));
  check('VOD shows view count', vod && /views/.test(vod.text) && vod.shown && !vod.live, vod && vod.text);
  check('VOD count compacted to 1.2M', vod && /1\.2M/.test(vod.text), vod && vod.text);

  const live = await page.evaluate(() => window.__deck25.slotStatsSet(0, { viewers: 42100, live: true }));
  console.log('LIVESTATS | ' + JSON.stringify(live));
  check('live shows watching count', live && /watching/.test(live.text) && live.live, live && live.text);
  check('live count compacted to 42.1K', live && /42\.1K/.test(live.text), live && live.text);

  const fsEnter = await page.evaluate(() => window.__deck25.fullscreenFrame(0, false));
  console.log('FULLSCREEN | ' + JSON.stringify(fsEnter));
  check('slot frame can enter fullscreen', fsEnter && fsEnter.ok, JSON.stringify(fsEnter));
  const fsExit = await page.evaluate(() => window.__deck25.fullscreenFrame(0, true));
  check('slot frame can exit fullscreen', fsExit && fsExit.ok, JSON.stringify(fsExit));

  // Real UI path: More menu → Fullscreen active slot.
  await page.click('#moreBtn', { force: true });
  await page.waitForTimeout(400);
  await page.click('#fullscreenSlotBtn', { force: true });
  await page.waitForTimeout(900);
  const fsBtnRes = await page.evaluate(() => ({
    fe: !!document.fullscreenElement,
    cls: document.fullscreenElement ? document.fullscreenElement.className : null
  }));
  console.log('FSBUTTON | ' + JSON.stringify(fsBtnRes));
  check('More ▸ Fullscreen button enters fullscreen on the slot', fsBtnRes && fsBtnRes.fe, JSON.stringify(fsBtnRes));
  await page.evaluate(() => { if (document.fullscreenElement) document.exitFullscreen(); });
  await page.waitForTimeout(300);

  const chap = await page.evaluate(async () => {
    const fr = document.querySelector('.screen-frame[data-slot="0"]');
    const stale = document.createElement('div');
    stale.className = 'deck-chapters';
    stale.innerHTML = '<button>Stale chapter</button>';
    fr.appendChild(stale);
    const before = window.__deck25.chapterCount(0);
    window.__deck25.chaptersRefresh(0);
    await new Promise(r => setTimeout(r, 150));
    return { before, after: window.__deck25.chapterCount(0) };
  });
  console.log('CHAPTERS | ' + JSON.stringify(chap));
  check('stale chapters cleared on video change', chap && chap.before >= 1 && chap.after === 0, JSON.stringify(chap));

  const yt = await page.evaluate(async () => {
    const fr = document.querySelector('.screen-frame[data-slot="0"]');
    const stale = document.createElement('div');
    stale.className = 'deck-chapters';
    fr.appendChild(stale);
    window.__deck25.setSlotVideoId(0, 'ORIGINALID');
    const sent = window.__deck25.ytInfoDelivery(0, { currentTime: 1, playerState: 1, videoData: { video_id: 'NEWVIDEOID' } });
    await new Promise(r => setTimeout(r, 300));
    return { sent, id: window.__deck25.slotParsedId(0), strips: window.__deck25.chapterCount(0) };
  });
  console.log('YTCHANGE | ' + JSON.stringify(yt));
  check('in-iframe change updates id + clears chapters', yt && yt.sent && yt.id === 'NEWVIDEOID' && yt.strips === 0, JSON.stringify(yt));

  // Visual evidence: restore a realistic VOD state and screenshot.
  await page.evaluate(() => {
    window.__deck25.slotStatsSet(0, { views: 436513601, live: false });
    window.__deck25.setSlotVideoId(0, 'jNQXAC9IVRw');
    window.__deck25.chaptersRefresh(0);
  });
  await page.waitForTimeout(2500);
  const shotPath = path.join(PROJECT, 'test', 'output', 'out-stats-fs.png');
  await page.screenshot({ path: shotPath });
  console.log('SCREENSHOT | ' + shotPath);

  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-STATS-FS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
