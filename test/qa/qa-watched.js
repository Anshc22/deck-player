// Checks: multi-link paste, "watched before" badges, compact Continue watching.
// Usage: node test/qa/qa-watched.js   (DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-watched'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const A = 'https://www.youtube.com/watch?v=bhKKR5He_Fo', B = 'https://www.youtube.com/watch?v=DADXq99NEPk';
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 200) : '')); };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  // 1. two links pasted at once (the one-line box glues them together)
  await page.evaluate((v) => { const i = document.getElementById('urlInput'); i.value = v; }, A + '\n' + B);
  await page.click('button.load');
  await page.waitForFunction(() => /queued 1 more/.test(document.getElementById('errorLine').textContent), null, { timeout: 10000 }).catch(() => {});
  const st = await page.evaluate(() => ({ src: ((document.querySelector('#screen0 iframe') || {}).src || ''), msg: document.getElementById('errorLine').textContent, queue: [...document.querySelectorAll('#queueList .queue-item')].map(r => r.title) }));
  check('Two pasted links: first plays', /bhKKR5He_Fo/.test(st.src), st.src.slice(0, 60));
  check('Two pasted links: second is queued', st.queue.some(t => /DADXq99NEPk|YouTube/.test(t)) && /queued 1 more/.test(st.msg), st.msg + ' | queue=' + JSON.stringify(st.queue));
  // 2. watch A for a bit → recent chip + continue card show it
  await page.waitForTimeout(16000);
  await page.evaluate(() => { try { window.deck && 0; } catch (e) {} });
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_watched_v1') || '{}'));
  check('Watch log records progress', !!log['yt:bhKKR5He_Fo'] && log['yt:bhKKR5He_Fo'].max > 3, JSON.stringify(log['yt:bhKKR5He_Fo']));
  // B watched earlier (seeded) → its queue row shows the badge
  await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}'); m['yt:DADXq99NEPk'] = { first: Date.now() - 3 * 86400000, last: Date.now() - 2 * 86400000, max: 300, dur: 600, label: 'seed' }; localStorage.setItem('deck_watched_v1', JSON.stringify(m)); });
  await page.click('#queueToolsBtn').catch(() => {}); await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { const t = document.getElementById('queueToggleBtn'); t.click(); t.click(); }); // re-render queue
  await page.waitForTimeout(800);
  const qb = await page.evaluate(() => [...document.querySelectorAll('#queueList .queue-item > .watched-badge')].map(b => b.textContent + ' [' + b.title + ']'));
  check('Queue row shows watched badge (how much + when)', qb.some(t => /50% · 2d ago/.test(t)), JSON.stringify(qb));
  const chip = await page.evaluate(() => [...document.querySelectorAll('#chips .chip.watched .watched-dot')].map(d => d.textContent + ' [' + d.title + ']'));
  check('Recent chip marks watched video', chip.length >= 1, JSON.stringify(chip));
  // 3. compact continue card
  await page.evaluate(() => { try { document.getElementById('continueReel').style.display = ''; } catch (e) {} });
  await page.waitForTimeout(500);
  const cc = await page.evaluate(() => { const c = document.querySelector('#continueList .continue-card'); if (!c) return null; const r = c.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), sub: c.querySelector('.cc-sub').textContent }; });
  check('Continue watching card is compact (≤ 80px tall) and says when', cc && cc.h <= 80 && /ago|just now/.test(cc.sub), JSON.stringify(cc));
  await page.evaluate(() => document.getElementById('library').scrollIntoView());
  await page.screenshot({ path: path.join(OUT, 'watched-library.png') }).catch(() => {});
  // 4. up next shows badges for watched suggestions
  await page.click('#moreBtn'); await page.click('#relatedBtn');
  await page.waitForFunction(() => document.querySelectorAll('#relatedList .rel-item').length > 3, null, { timeout: 45000 }).catch(() => {});
  const firstRel = await page.evaluate(() => { const b = document.querySelector('#relatedList .rel-item .rel-play'); return null; });
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#relatedList .rel-item')];
    const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}');
    // mark the 2nd suggestion as fully watched yesterday
    const url = rows[1] && rows[1].querySelector('.rel-title-text') && window.__qaRelUrl;
    return url;
  });
  const relUrls = await page.evaluate(() => [...document.querySelectorAll('#relatedList .rel-item img')].map(i => (i.src.match(/vi\/([\w-]{11})\//) || [])[1]).filter(Boolean));
  if (relUrls[1]) {
    await page.evaluate((id) => { const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}'); m['yt:' + id] = { first: Date.now() - 86400000, last: Date.now() - 86400000, max: 100, dur: 100, done: true }; localStorage.setItem('deck_watched_v1', JSON.stringify(m)); localStorage.setItem('deck_hide_watched', '0'); }, relUrls[1]);   // show finished videos (the v27 default hides them)
    await page.click('#relatedRefresh'); await page.waitForTimeout(12000);
    const rb = await page.evaluate(() => [...document.querySelectorAll('#relatedList .watched-badge')].map(b => b.textContent));
    check('Up Next row shows "✓ Watched · 1d ago" for a finished video', rb.some(t => /Watched · 1d ago/.test(t)), JSON.stringify(rb));
  } else check('Up Next rows loaded', false, 'no related thumbnails');
  await page.screenshot({ path: path.join(OUT, 'watched-upnext.png') }).catch(() => {});
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  await app.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.error('FAIL', e.message); process.exit(2); });
