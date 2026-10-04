// Convenience pass: Escape never stops streams (opt-in), the URL box selects
// all on click and turns a channel name + Enter into channel results, the
// copied-link chip, empty-slot actions, chat filters behind a button, slot
// settings quick speeds / hidden rows, and the Media queue rail.
// Usage: node test/qa/qa-convenience.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-conv'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }).on('error', () => res('')));

(async () => {
  const tw = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:2){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges.map(e => e.node.broadcaster.login);
  const kv = JSON.parse(await get('https://kick.com/api/v2/channels/xqc/videos')).find(v => v.video && v.video.uuid).video.uuid;
  const T1 = 'https://www.twitch.tv/' + tw[0], T2 = 'https://www.twitch.tv/' + tw[1], KV = 'https://kick.com/xqc/videos/' + kv;
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'web-follow', 'web-login', 'twitch-send', 'youtube-send'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const clip = (t) => app.evaluate(({ clipboard }, t) => clipboard.writeText(t), t);
  const url = (i) => page.evaluate((i) => window.__deck25.slotUrl(i), i);
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);

  // ——— Queue rail + empty slot actions (fresh profile) ———
  check('Empty Media queue is a slim rail', await page.evaluate(() => window.__deck25.queueRail() && document.getElementById('queuePanel').getBoundingClientRect().width < 60), await page.evaluate(() => document.getElementById('queuePanel').getBoundingClientRect().width));
  const acts = await page.evaluate(() => [...document.querySelectorAll('.screen-frame[data-slot="0"] .dk-empty-acts button')].map(b => b.textContent.trim()));
  check('Empty slot offers Paste link / Recent & favorites / Who is live? / Find a channel', acts.join('|') === 'Paste link|Recent & favorites|Who is live?|Find a channel', JSON.stringify(acts));
  await clip(T1);
  await page.click('.screen-frame[data-slot="0"] .dk-empty-acts [data-act="paste"]'); await page.waitForTimeout(3000);
  check('Paste link plays the copied link in that slot', await url(0) === T1, await url(0));
  // ——— Copied-link chip ———
  await page.evaluate(() => window.__deck25.run('/layout 2'));
  await clip(T2);
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(600);
  await page.evaluate(() => window.__deck25.clipCheck()); await page.waitForTimeout(400);
  const chip = await page.evaluate(() => { const c = document.querySelector('.dk-clip'); return c ? { text: c.textContent, play: c.querySelector('.dk-clip-play').textContent } : null; });
  check('Copying a stream link offers it (play in the empty slot)', chip && /Play in slot 2 \(empty\)/.test(chip.play), JSON.stringify(chip));
  await page.click('.dk-clip .dk-clip-play'); await page.waitForTimeout(3000);
  check('…Play puts it in the empty slot, the first stream keeps playing', await url(1) === T2 && await url(0) === T1, (await url(0)) + ' / ' + (await url(1)));
  await page.evaluate(() => window.__deck25.clipCheck()); await page.waitForTimeout(300);
  check('…a link that is already playing is not offered again', await page.evaluate(() => !document.querySelector('.dk-clip')));
  await clip(KV); await page.evaluate(() => window.__deck25.clipCheck()); await page.waitForTimeout(400);
  await page.click('.dk-clip .dk-clip-queue'); await page.waitForTimeout(600);
  check('…Queue adds it to the Media queue, which opens from its rail', (await page.evaluate(() => window.__deck25.queueUrls())).indexOf(KV) >= 0 && !(await page.evaluate(() => window.__deck25.queueRail())), JSON.stringify(await page.evaluate(() => window.__deck25.queueUrls())));
  await page.evaluate(() => window.__deck25.queueClear()); await page.waitForTimeout(300);
  check('Clearing the queue folds it back to the rail', await page.evaluate(() => window.__deck25.queueRail()));
  await page.evaluate(() => document.dispatchEvent(new DragEvent('dragenter', { bubbles: true })));
  check('Dragging over the window opens the full queue drop zone', await page.evaluate(() => document.body.classList.contains('queue-drag') && document.getElementById('queuePanel').getBoundingClientRect().width > 150));
  await page.evaluate(() => document.dispatchEvent(new DragEvent('drop', { bubbles: true }))); await page.waitForTimeout(500);

  // ——— Escape never stops streams ———
  await page.mouse.click(800, 20); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  check('Escape with nothing open keeps both streams playing', await url(0) === T1 && await url(1) === T2);
  await page.evaluate(() => document.querySelector('.screen-frame[data-slot="0"] .slot-more-btn').click()); await page.waitForTimeout(200);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check('Escape after the slot ⋯ menu only folds it (streams keep playing)', await url(0) === T1 && await url(1) === T2 && await page.evaluate(() => !document.querySelector('.slot-controls.expanded')));
  await page.evaluate(() => localStorage.setItem('deck_esc_stops', '1'));
  await page.mouse.click(800, 20); await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  check('With the setting on, Escape stops all (Undo available)', !(await url(0)) && !(await url(1)) && await page.evaluate(() => /Undo/.test(document.body.textContent)));
  await page.evaluate(() => localStorage.setItem('deck_esc_stops', '0'));
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /^Undo/.test(x.textContent.trim())); if (b) b.click(); }); await page.waitForTimeout(3000);

  // ——— URL box ———
  await page.evaluate(() => { const s = document.getElementById('slotPicker'); s.value = '0'; s.dispatchEvent(new Event('change')); });
  await page.fill('#urlInput', T1); await page.mouse.click(800, 20);
  const ib = await page.evaluate(() => { const r = document.getElementById('urlInput').getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; });
  await page.mouse.click(ib.x, ib.y); await page.waitForTimeout(200);
  const sel = await page.evaluate(() => { const i = document.getElementById('urlInput'); return [i.selectionStart, i.selectionEnd, i.value.length]; });
  check('Clicking the URL box selects the old link (a paste replaces it)', sel[0] === 0 && sel[1] === sel[2] && sel[2] > 10, JSON.stringify(sel));
  await page.fill('#urlInput', 'xqc'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const r = document.querySelector('#urlSuggest .us-chan.on'); return !!r; }, null, { timeout: 30000 }).catch(() => {});
  const found = await page.evaluate(() => ({ on: (document.querySelector('#urlSuggest .us-chan.on') || {}).dataset, msg: document.getElementById('errorLine').textContent }));
  check('A channel name + Enter lists channels, first one highlighted (no "Unsupported link")', found.on && /channel/.test(found.msg) && !/Unsupported/.test(found.msg), JSON.stringify(found));
  // ↓ to the first Kick / Twitch channel (no YouTube dependency), Enter plays it
  for (let k = 0; k < 12; k++) {
    const cur = await page.evaluate(() => (document.querySelector('#urlSuggest .us-row.on') || { dataset: {} }).dataset.url || '');
    if (/kick\.com|twitch\.tv/.test(cur)) break;
    await page.keyboard.press('ArrowDown');
  }
  const pick = await page.evaluate(() => (document.querySelector('#urlSuggest .us-row.on') || { dataset: {} }).dataset.url || '');
  await page.keyboard.press('Enter'); await page.waitForTimeout(3000);
  const now0 = await url(0);
  check('…↓ to another channel + Enter plays it', /kick\.com|twitch\.tv/.test(pick) && !!now0 && (now0 === pick || now0.indexOf(pick + '/') === 0), now0 + ' vs ' + pick);

  // ——— Chat filters ———
  const cf = await page.evaluate(() => ({ row: getComputedStyle(document.getElementById('chatFilterRow')).display, btn: !!document.getElementById('chatFiltersBtn') }));
  check('Chat filters are tucked behind a "Filters" button', cf.btn && cf.row === 'none', JSON.stringify(cf));
  await page.click('#chatFiltersBtn');
  await page.check('#cfBots'); await page.waitForTimeout(200);
  const cf2 = await page.evaluate(() => ({ row: getComputedStyle(document.getElementById('chatFilterRow')).display, badge: (document.querySelector('#chatFiltersBtn em') || {}).textContent }));
  check('…the button opens them and counts the active ones', cf2.row !== 'none' && cf2.badge === '1', JSON.stringify(cf2));
  await page.uncheck('#cfBots'); await page.click('#chatFiltersBtn');

  // ——— Slot settings popup ———
  const openPop = async (i) => { await page.evaluate((i) => { document.querySelector('.screen-frame[data-slot="' + i + '"] .slot-settings-btn').click(); }, i); await page.waitForTimeout(400); };
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.slot-popup .slot-popup-row > span:first-child')].map(s => s.textContent.trim()));
  await page.fill('#urlInput', T1); await page.click('button.load'); await page.waitForTimeout(3000);
  await openPop(0);
  const liveRows = await rows();
  check('Live stream settings: no Speed / Captions rows (they do not apply)', liveRows.length > 3 && liveRows.indexOf('Speed') < 0 && liveRows.indexOf('Captions') < 0, JSON.stringify(liveRows));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check('…and Escape just closed it', await url(0) === T1 && await page.evaluate(() => !document.querySelector('.slot-popup')));
  await page.fill('#urlInput', KV); await page.click('button.load'); await page.waitForTimeout(6000);
  await openPop(0);
  const vodRows = await rows();
  const chips = await page.evaluate(() => [...document.querySelectorAll('.slot-popup .dk-speeds button')].map(b => b.textContent));
  check('VOD settings: Speed with quick buttons 1×–2×, no Captions row (Kick)', vodRows.indexOf('Speed') >= 0 && vodRows.indexOf('Captions') < 0 && chips.join(' ') === '1× 1.25× 1.5× 1.75× 2×', JSON.stringify({ vodRows, chips }));
  await page.click('.slot-popup .dk-speeds button[data-spd="1.75"]'); await page.waitForTimeout(500);
  const sp = await page.evaluate(() => ({ speed: window.__deck25.slotSpeedOf(0), on: (document.querySelector('.slot-popup .dk-speeds button.on') || {}).textContent, video: (document.querySelector('.screen-frame[data-slot="0"] .nv-main, .screen-frame[data-slot="0"] video') || {}).playbackRate }));
  check('…a quick speed applies at once (and is marked)', sp.speed === 1.75 && sp.on === '1.75×' && Math.abs(sp.video - 1.75) < 0.01, JSON.stringify(sp));
  await page.keyboard.press('Escape');
  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} process.exit(1); });
