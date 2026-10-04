const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = 'C:\\Users\\ansht\\OneDrive\\Desktop\\MyPythonScripts\\GUI\\Youtube Player';
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\dbg-queue';
const SHOT = 'C:\\Users\\ansht\\AppData\\Local\\Temp\\opencode\\queue';
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOT, { recursive: true });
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

  // Seed a queue like the user's: kick live, kick VOD, youtube video, youtube channel.
  await page.evaluate(() => {
    localStorage.setItem('deck_yt_queue_v1', JSON.stringify([
      { url: 'https://kick.com/destiny', label: 'kick.com/destiny' },
      { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', label: 'YouTube · aqz-KE-bpKQ', id: 'aqz-KE-bpKQ' },
      { url: 'https://www.youtube.com/@SpaceX', label: 'YouTube · @SpaceX' }
    ]));
  });
  await page.reload();
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(4000);
  // Wait for enrichment (oEmbed + channel + kick fetches).
  let labels = [];
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(3000);
    labels = await page.evaluate(() => Array.from(document.querySelectorAll('#queueList .q-label')).map(el => el.textContent));
    if (labels.some(l => /Big Buck Bunny/i.test(l))) break;
  }
  console.log('LABELS: ' + JSON.stringify(labels));
  check('youtube video title resolves', labels.some(l => /Big Buck Bunny/i.test(l)), JSON.stringify(labels));
  check('kick label prettified (no bare url)', labels.some(l => /^1\. Kick · destiny/i.test(l)), JSON.stringify(labels));
  check('youtube channel name resolves (no bare UC/handle)', labels.some(l => /SpaceX/i.test(l) && !/YouTube · @/.test(l)), JSON.stringify(labels));

  // Rail docked left of slot 1: queue panel is first child of stage, visible, vertical.
  const geom = await page.evaluate(() => {
    const qp = document.getElementById('queuePanel');
    const st = document.getElementById('stage');
    const p1 = document.querySelector('.screen-frame[data-slot="0"]');
    const qr = qp.getBoundingClientRect(), pr = p1.getBoundingClientRect();
    const cs = getComputedStyle(qp);
    return {
      firstChild: st.children[0] === qp,
      visible: cs.display !== 'none' && qr.width > 100,
      leftOfSlot1: qr.right <= pr.left + 4,
      railWidth: Math.round(qr.width),
      listScrollable: (() => { const l = document.getElementById('queueList'); return l && getComputedStyle(l).overflowY !== 'visible'; })()
    };
  });
  console.log('GEOM: ' + JSON.stringify(geom));
  check('queue docked left of slot 1', geom.firstChild && geom.visible && geom.leftOfSlot1, JSON.stringify(geom));
  await page.screenshot({ path: path.join(SHOT, 'queue-rail.png') });
  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);

  await app.close().catch(() => {});
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-QUEUE: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  if (failed.length) process.exitCode = 1;
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; });
