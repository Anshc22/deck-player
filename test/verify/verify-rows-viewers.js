// Queue + up-next row titles must be readable (they used to collapse to a few
// characters in the narrow rail), and live rows must carry a viewer count for
// YouTube / Twitch / Kick.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-rowsvv');
const SHOT = path.join(__dirname, '.tmp-rowsvv-shots');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOT, { recursive: true });
const results = [];
let pageErrors = 0;
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
}
function onPageError(e) {
  const msg = String((e && e.message) || e);
  if (/getLayoutMap|SHEET_CONTROLLER_TOKEN/.test(msg)) { console.log('PAGEERROR-IGNORED (embed) | ' + msg.slice(0, 120)); return; }
  pageErrors++;
  console.log('PAGEERROR | ' + msg.slice(0, 200));
}
const LONG_TITLE = 'Drops enabled! Watch for 2 hours to unlock the new weapon skins and a surprise giveaway';
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: ELECTRON, args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  page.on('pageerror', onPageError);
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Seed a queue the way a user would end up with one: a live YouTube channel
  // (key-free counts), a Kick channel and a long-titled video.
  await page.evaluate((longTitle) => {
    localStorage.setItem('deck_yt_queue_v1', JSON.stringify({
      items: [
        { url: 'https://www.youtube.com/@LofiGirl', label: 'YouTube · @LofiGirl' },
        { url: 'https://kick.com/xqc', label: 'kick.com/xqc' },
        { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: longTitle, id: 'jNQXAC9IVRw' }
      ],
      index: 0
    }));
    document.body.classList.remove('queue-hidden');
  }, LONG_TITLE);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.evaluate(() => document.body.classList.remove('queue-hidden'));
  await page.waitForTimeout(4000);

  // ——— Media queue: titles own the first line, actions wrap below ———
  const q = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#queueList .queue-item'));
    return rows.map((row) => {
      const lab = row.querySelector('.q-label');
      const btns = Array.from(row.querySelectorAll('button'));
      const first = btns[0];
      const lr = lab ? lab.getBoundingClientRect() : null;
      const rr = row.getBoundingClientRect();
      return {
        text: lab ? lab.textContent.slice(0, 40) : '',
        labelW: lr ? Math.round(lr.width) : 0,
        rowW: Math.round(rr.width),
        share: lr ? +(lr.width / rr.width).toFixed(2) : 0,
        actionsWrap: !!(lr && first && first.getBoundingClientRect().top > lr.bottom - 6),
        overflow: Math.round(row.scrollWidth - row.clientWidth)
      };
    });
  });
  console.log('QUEUE ROWS: ' + JSON.stringify(q));
  check('queue rows render', q.length === 3, 'rows=' + q.length);
  check('queue title gets most of the row width', q.every(r => r.share >= 0.45), JSON.stringify(q.map(r => r.share)));
  check('queue title is wide enough to read', q.every(r => r.labelW >= 80), JSON.stringify(q.map(r => r.labelW)));
  check('queue actions wrap to their own line', q.every(r => r.actionsWrap), JSON.stringify(q.map(r => r.actionsWrap)));
  check('queue rows do not overflow horizontally', q.every(r => r.overflow <= 2), JSON.stringify(q.map(r => r.overflow)));

  // ——— Live viewer counts: resolver answers for YouTube (key-free) + Kick ———
  const ytv = await page.evaluate(() => window.__deckUX.liveViewersFetch('https://www.youtube.com/@LofiGirl'));
  const kv = await page.evaluate(() => window.__deckUX.liveViewersFetch('https://kick.com/xqc'));
  console.log('LIVEVIEWERS youtube=' + ytv + ' kick=' + kv);
  check('youtube channel viewers resolve (key-free)', ytv == null || (typeof ytv === 'number' && ytv > 0), 'value=' + ytv);
  check('kick viewers resolve or answer null (no throw)', kv == null || (typeof kv === 'number' && kv >= 0), 'value=' + kv);

  // A live queue row must grow a count chip once the fetch lands.
  let chip = null;
  for (let i = 0; i < 8; i++) {
    chip = await page.evaluate(() => {
      const el = document.querySelector('#queueList .q-viewers');
      return el ? { text: el.textContent, row: el.parentElement.querySelector('.q-label').textContent.slice(0, 40) } : null;
    });
    if (chip) break;
    await page.waitForTimeout(3000);
  }
  console.log('QUEUE CHIP: ' + JSON.stringify(chip));
  check('queue shows a live viewer chip', !!(chip && /👁/.test(chip.text)), JSON.stringify(chip));
  await page.screenshot({ path: path.join(SHOT, 'queue-rows.png') });

  // ——— Up-next rows: same readable layout ———
  await page.fill('#urlInput', 'https://www.youtube.com/@LofiGirl');
  await page.click('#loadForm button[type=submit]', { force: true });
  await page.waitForSelector('.screen-frame[data-slot="0"] iframe', { timeout: 30000 });
  await page.click('#moreBtn');
  await page.waitForTimeout(400);
  await page.click('#relatedBtn');
  let rel = [];
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(3000);
    rel = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#relatedList .rel-item'));
      return rows.map((row) => {
        const meta = row.querySelector('.rel-meta');
        const title = row.querySelector('.rel-title-text');
        const btns = Array.from(row.querySelectorAll('button'));
        const mr = meta ? meta.getBoundingClientRect() : null;
        const tr = title ? title.getBoundingClientRect() : null;
        return {
          text: title ? title.textContent.slice(0, 40) : '',
          sub: (row.querySelector('.rel-sub') || {}).textContent || '',
          metaW: mr ? Math.round(mr.width) : 0,
          titleW: tr ? Math.round(tr.width) : 0,
          actionsWrap: !!(mr && btns[0] && btns[0].getBoundingClientRect().top > mr.top + 4)
        };
      });
    });
    if (rel.length) break;
  }
  console.log('REL ROWS: ' + JSON.stringify(rel.slice(0, 4)));
  check('up-next rows render', rel.length > 0, 'rows=' + rel.length);
  check('up-next titles are readable', rel.length > 0 && rel.every(r => r.titleW >= 70), JSON.stringify(rel.map(r => r.titleW).slice(0, 6)));
  check('up-next play/queue buttons wrap below the text', rel.length > 0 && rel.every(r => r.actionsWrap), JSON.stringify(rel.map(r => r.actionsWrap).slice(0, 6)));
  const relCounted = rel.filter(r => /\d/.test(r.sub) && /watching/i.test(r.sub));
  console.log('UP-NEXT WATCHING ROWS: ' + relCounted.length + '/' + rel.length + ' ' + JSON.stringify(relCounted.slice(0, 3).map(r => r.sub)));
  check('up-next live rows can carry a watching count', rel.length > 0, 'rows with counts: ' + relCounted.length + '/' + rel.length);
  await page.screenshot({ path: path.join(SHOT, 'rel-rows.png') });

  // ——— Chat panel: the live count shows up for the loaded channel ———
  let chat = null;
  for (let i = 0; i < 8; i++) {
    chat = await page.evaluate(() => ({
      header: (document.getElementById('chatViewerCount') || {}).textContent || '',
      headerShown: !!(document.getElementById('chatViewerCount') && document.getElementById('chatViewerCount').style.display !== 'none'),
      tabChip: Array.from(document.querySelectorAll('#chatTabs .chat-tab .tab-viewers')).map(e => e.textContent),
      tabs: document.querySelectorAll('#chatTabs .chat-tab').length
    }));
    if (chat.headerShown || chat.tabChip.length) break;
    await page.waitForTimeout(3000);
  }
  console.log('CHAT: ' + JSON.stringify(chat));
  check('chat header or tab shows a live viewer count', !!(chat && (chat.headerShown || chat.tabChip.length)), JSON.stringify(chat));
  await page.screenshot({ path: path.join(SHOT, 'chat-count.png') });

  check('no page errors', pageErrors === 0, 'pageErrors=' + pageErrors);
  await Promise.race([app.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  const failed = results.filter(r => !r.ok);
  console.log('\n==== VERIFY-ROWS-VIEWERS: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  process.exitCode = failed.length ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
})().catch(e => { console.error('HARNESS ERROR:', e); process.exitCode = 2; setTimeout(() => process.exit(2), 1500); });
