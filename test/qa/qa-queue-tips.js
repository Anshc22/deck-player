// Checks: "Add current" queues the focused slot's video (not the URL box);
// ★ favorites the focused slot; anything can be dragged/dropped into the
// media queue (Continue cards, links, thumbnails, several links, slots);
// hover cards show title, channel, upload date, watched + left.
// Usage: node test/qa/qa-queue-tips.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-queue-tips'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const A = 'QZzdxnQe3Yw', B = 'jNQXAC9IVRw', C = 'pArk90-TzXY', D = 'UV4t2N4wXOk', E = 'bhKKR5He_Fo';
const W = (id) => 'https://www.youtube.com/watch?v=' + id;
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const queue = () => page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item')].map(r => ({ url: r.dataset.tipUrl || '', text: (r.querySelector('.q-label') || r).textContent })));
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);

  // 1. Add current = the focused slot's video, even with another link in the box
  await page.fill('#urlInput', W(A)); await page.click('button.load'); await page.waitForTimeout(6000);
  await page.fill('#urlInput', W(B));   // typed, not played
  await page.click('#queueAddBtn'); await page.waitForTimeout(800);
  let q = await queue();
  check('Add current queues the playing video, not the URL box', q.length === 1 && q[0].url.includes(A), JSON.stringify(q) + ' | ' + await msg());
  check('Queued item is labelled with its title', q[0] && /Chinese Pro Player/i.test(q[0].text), q[0] && q[0].text);
  await page.click('#queueAddBtn'); await page.waitForTimeout(300);
  check('Add current twice: "Already in the queue"', (await queue()).length === 1 && /Already in the queue/.test(await msg()), await msg());
  // focused slot empty
  await page.evaluate(() => { const s = document.getElementById('slotPicker'); if (s) { s.value = '1'; s.dispatchEvent(new Event('change')); } });
  await page.waitForTimeout(300);
  await page.click('#queueAddBtn'); await page.waitForTimeout(300);
  check('Add current on an empty focused slot explains, adds nothing', (await queue()).length === 1 && /empty/i.test(await msg()), await msg());
  await page.evaluate(() => { const s = document.getElementById('slotPicker'); if (s) { s.value = '0'; s.dispatchEvent(new Event('change')); } });
  await page.waitForTimeout(300);

  // 2. ★ with an empty box favorites the focused slot's video
  await page.fill('#urlInput', '');
  await page.click('#favAddBtn'); await page.waitForTimeout(500);
  const fav = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').map(f => f.url));
  check('★ with an empty box favorites what the focused slot plays', fav.some(u => u.includes(A)), JSON.stringify(fav) + ' | ' + await msg());

  // 3. Drag a Continue watching card into the queue (real mouse drag)
  await page.evaluate((u) => { const k = 'deck_resume_v1'; const m = JSON.parse(localStorage.getItem(k) || '{}'); m['yt:' + u.id] = { t: 300, dur: 900, ts: Date.now() - 3600000, label: 'seed', u: u.url }; localStorage.setItem(k, JSON.stringify(m)); try { renderContinue(); } catch (e) {} }, { id: C, url: W(C) });
  await page.waitForTimeout(800);
  const card = page.locator('#continueList .continue-card[data-tip-url*="' + C + '"]');
  check('Continue card is draggable', await card.evaluate(c => c.draggable && c.dataset.dragUrl).catch(() => false));
  await card.dragTo(page.locator('#queueList')).catch((e) => console.log('dragTo:', e.message));
  await page.waitForTimeout(800);
  q = await queue();
  check('Continue card dropped into the queue gets queued', q.some(x => x.url.includes(C)), JSON.stringify(q.map(x => x.url)) + ' | ' + await msg());

  // 4. Drops from outside: two links in one text, a YouTube thumbnail, a slot
  const drop = (data) => page.evaluate((data) => {
    const dt = new DataTransfer(); Object.entries(data).forEach(([k, v]) => dt.setData(k, v));
    document.getElementById('queueList').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, data);
  await drop({ 'text/plain': W(D) + '\n' + W(E) }); await page.waitForTimeout(500);
  q = await queue();
  check('Dropping text with two links queues both', q.some(x => x.url.includes(D)) && q.some(x => x.url.includes(E)), await msg());
  await drop({ 'text/uri-list': 'https://i.ytimg.com/vi/' + B + '/hqdefault.jpg' }); await page.waitForTimeout(500);
  q = await queue();
  await page.waitForTimeout(6000);
  const lbl = (await queue()).find(x => x.url.includes(C));
  check('A dropped link gets its real title as the queue label', lbl && /Tristana Jungle Shouldn/.test(lbl.text), lbl && lbl.text);
  check('Dropping a YouTube thumbnail queues its video', q.some(x => x.url.includes(B)), await msg());
  await drop({ 'application/x-deck-slot': '0', 'text/plain': 'slot:0' }); await page.waitForTimeout(300);
  check('Dropping slot 1 queues what it plays (already there → says so)', /Already in the queue/.test(await msg()), await msg());
  await drop({ 'text/plain': 'hello world' }); await page.waitForTimeout(300);
  check('Dropping plain text explains instead of a bogus error', /Nothing playable/.test(await msg()), await msg());

  // 5. Hover cards
  await page.mouse.move(5, 5);
  await card.hover(); await page.waitForTimeout(600);
  await page.waitForFunction(() => /Uploaded/.test((document.getElementById('deckFloatTip') || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
  let tip = await page.evaluate(() => { const t = document.getElementById('deckFloatTip'); return { cls: t.className, title: (t.querySelector('.mt-title') || {}).textContent, chan: (t.querySelector('.mt-chan') || {}).textContent, lines: [...t.querySelectorAll('.mt-line, .mt-watch, .mt-hint')].map(x => x.textContent), thumb: !!t.querySelector('.mt-thumb'), av: !!t.querySelector('.mt-av') }; });
  console.log('   continue tip:', JSON.stringify(tip));
  check('Continue hover card: thumbnail + full title + channel', tip.thumb && /Tristana/i.test(tip.title || '') && /WCL/.test(tip.chan || ''), JSON.stringify(tip));
  check('Continue hover card: upload date + length', tip.lines.some(l => /^Uploaded .+ · \d+:\d{2}/.test(l)), JSON.stringify(tip.lines));
  check('Continue hover card: watched %, stop point, time left, when', tip.lines.some(l => /Watched \d+% · stopped at 5:00 · .+ left · 1h ago/.test(l)), JSON.stringify(tip.lines));
  await page.screenshot({ path: path.join(OUT, 'tip-continue.png') }).catch(() => {});
  await page.mouse.move(5, 5); await page.waitForTimeout(200);
  const row = page.locator('#queueList .queue-item').first();
  await row.hover(); await page.waitForTimeout(800);
  tip = await page.evaluate(() => { const t = document.getElementById('deckFloatTip'); return { cls: t.className, text: t.textContent }; });
  check('Queue row hover is a media card', /media-tip/.test(tip.cls) && /Chinese Pro Player/.test(tip.text), JSON.stringify(tip).slice(0, 200));
  await page.mouse.move(5, 5); await page.waitForTimeout(200);
  const chip = page.locator('#chips .chip[data-url]').first();
  await chip.hover(); await page.waitForTimeout(800);
  tip = await page.evaluate(() => { const t = document.getElementById('deckFloatTip'); return { cls: t.className, text: t.textContent }; });
  check('Recent chip hover is a media card', /media-tip/.test(tip.cls), JSON.stringify(tip).slice(0, 200));
  await page.screenshot({ path: path.join(OUT, 'tip-chip.png') }).catch(() => {});
  // Paper theme: card text stays readable (dark bubble, light text)
  await page.fill('#urlInput', '/theme paper'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  await page.mouse.move(5, 5); await card.hover(); await page.waitForTimeout(600);
  const col = await page.evaluate(() => { const t = document.querySelector('#deckFloatTip .mt-title'); return t ? getComputedStyle(t).color : null; });
  check('Paper theme: card title uses the theme text (tooltips follow the theme)', col === 'rgb(42, 36, 25)', col);

  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
