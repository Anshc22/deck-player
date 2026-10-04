// Account-feature pass on the packaged Deck.exe using a COPY of the real
// profile (QA_PROFILE_SRC). Anything that would change the real accounts
// (follow, subscribe, like, send chat) is stubbed in the main process.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const EXE = process.env.DECK_EXE;
const SRC = process.env.QA_PROFILE_SRC;
if (!EXE || !SRC) { console.error('set DECK_EXE and QA_PROFILE_SRC'); process.exit(2); }
const PROFILE = path.join(__dirname, '.tmp-qa-real-accounts');
const OUT = path.join(__dirname, '..', 'output', 'qa-run-exe');
const SHOTS = path.join(OUT, 'shots-accounts');
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.cpSync(SRC, PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const log = [];
const out = (s) => { console.log(s); log.push(s); };
const findings = [];
const find = (m) => { findings.push(m); out('  !! ' + m); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  delete process.env.DECK_SKIP_UPDATE; // real update behaviour, like a normal launch
  const app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 60000 });
  const stderr = fs.createWriteStream(path.join(OUT, 'accounts-main.log'));
  app.process().stdout.on('data', d => stderr.write(d));
  app.process().stderr.on('data', d => stderr.write(d));
  app.process().on('exit', (c) => out('  !!! APP EXIT code=' + c));
  await app.evaluate(({ ipcMain, dialog, shell, app: a }) => {
    global.__qa = { blocked: [], external: [], dialogs: [] };
    const block = ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'youtube-rate', 'twitch-send', 'youtube-send'];
    for (const ch of block) {
      if (ipcMain._invokeHandlers.has(ch)) {
        ipcMain.removeHandler(ch);
        ipcMain.handle(ch, (_e, ...args) => { global.__qa.blocked.push(ch + ' ' + JSON.stringify(args).slice(0, 80)); return { ok: false, error: 'blocked by QA' }; });
      }
    }
    shell.openExternal = async (u) => { global.__qa.external.push(u); };
    dialog.showMessageBox = async (w, o) => { global.__qa.dialogs.push((o || w || {}).message || ''); return { response: 0 }; };
    a.setLoginItemSettings = () => {};
    const oq = a.quit.bind(a);
    a.quit = () => { console.log('QA app.quit called:\n' + new Error().stack); oq(); };
  });
  const page = await app.firstWindow({ timeout: 60000 });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 160)));
  page.on('close', () => out('  !!! MAIN PAGE CLOSED'));
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.setViewportSize({ width: 1600, height: 950 });
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png'), timeout: 12000 }).catch(() => {});
  const lat = async () => { const s = Date.now(); const r = await Promise.race([page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576)), new Promise(res => setTimeout(() => res(-1), 20000))]); return (Date.now() - s) + 'ms/' + r + 'MB'; };
  const menu = async (id, wait) => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(200); await page.click('#' + id, { force: true }); await page.waitForTimeout(wait || 1500); };

  // 1. launch state
  await page.waitForTimeout(8000);
  const st = await page.evaluate(() => ({
    favs: document.querySelectorAll('#favChips .chip').length,
    live: document.querySelectorAll('#favChips .chip .live-badge, #favChips .chip.live, #favChips .chip [class*="live"]').length,
    liveCount: (document.getElementById('favLiveCount') || {}).textContent,
    layout: document.getElementById('layoutToggle').textContent,
    loaded: [...document.querySelectorAll('.screen-frame')].filter(f => f.querySelector('iframe[src^="http"],webview,video')).length,
    msg: document.getElementById('errorLine').textContent
  }));
  out('launch: ' + JSON.stringify(st) + ' latency ' + await lat());
  if (/Update error/i.test(st.msg)) find('Launch shows raw update error in the status line: ' + st.msg.slice(0, 140));
  await shot('01-launch');
  // wait for the live poll + update check window
  await page.waitForTimeout(25000);
  const st2 = await page.evaluate(() => ({ liveCount: (document.getElementById('favLiveCount') || {}).textContent, msg: document.getElementById('errorLine').textContent }));
  out('after 33s: ' + JSON.stringify(st2) + ' latency ' + await lat());
  if (/Update error/i.test(st2.msg) && !/Update error/i.test(st.msg)) find('Background update check shows raw error: ' + st2.msg.slice(0, 140));
  await shot('02-after-poll');

  // 2. Settings: account status
  await page.click('#settingsBtn'); await page.waitForTimeout(1500);
  const acc = await page.evaluate(() => ({
    twitch: (document.getElementById('twitchOAuthStatus') || {}).textContent,
    youtube: (document.getElementById('ytOAuthStatus') || {}).textContent,
    spotify: (document.getElementById('spOAuthStatus') || {}).textContent
  }));
  out('account status: ' + JSON.stringify(acc));
  await page.evaluate(() => document.getElementById('btnTwitchConnect').scrollIntoView({ block: 'center' }));
  await shot('03-settings-accounts');
  for (const id of ['btnTwitchImport', 'btnYtImport']) {
    const before = await page.evaluate(() => document.querySelectorAll('#favChips .chip').length);
    await page.click('#' + id);
    await page.waitForFunction(() => /import|added|follows|subscri|fail|error|nothing|already/i.test(document.getElementById('errorLine').textContent), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => document.querySelectorAll('#favChips .chip').length);
    out(id + ' -> "' + (await msg()).slice(0, 160) + '" favorites ' + before + ' -> ' + after);
  }
  await page.click('#settingsCancel').catch(() => {});

  // 3. Sync all
  await page.click('#syncAllBtn');
  await page.waitForFunction(() => /Sync all/i.test(document.getElementById('errorLine').textContent) && !/…$|\.\.\.$/.test(document.getElementById('errorLine').textContent), null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(3000);
  out('Sync all -> "' + (await msg()).slice(0, 200) + '" latency ' + await lat());
  await shot('04-sync-all');

  // 4. Who is live
  await menu('liveDashBtn', 8000);
  const dash = await page.evaluate(() => { const d = document.getElementById('liveDash'); return { open: d.classList.contains('open'), text: d.innerText.slice(0, 600) }; });
  out('Who is live: ' + JSON.stringify(dash));
  await shot('05-who-is-live');

  // 5. Queue all live favorites / Smart live
  await menu('queueLiveBtn', 4000);
  out('Queue all live favorites -> "' + (await msg()).slice(0, 160) + '" queue=' + await page.evaluate(() => document.querySelectorAll('#queueList .queue-item').length));
  await menu('smartLiveBtn', 6000);
  out('Smart live favorites -> "' + (await msg()).slice(0, 160) + '" loaded=' + await page.evaluate(() => [...document.querySelectorAll('.screen-frame')].filter(f => f.querySelector('iframe[src^="http"],webview,video')).length));
  await shot('06-smart-live');

  // 6. Twitch channel: chat, VOD browser, related sidebar
  const tw = await page.evaluate(() => { const c = [...document.querySelectorAll('#favChips .chip')].find(c => /twitch/i.test(c.getAttribute('data-url') || '')); return c ? c.getAttribute('data-url') : null; });
  out('twitch favorite used: ' + tw);
  if (tw) {
    await page.click('#layoutToggle'); await page.click('.layout-popup button[data-n="2"]'); await page.waitForTimeout(300);
    await page.selectOption('#slotPicker', '1'); await page.fill('#urlInput', tw); await page.click('button.load'); await page.waitForTimeout(8000);
    const chat = await page.evaluate(() => ({ tabs: document.getElementById('chatTabs').innerText, send: getComputedStyle(document.getElementById('chatSend')).display, sendPh: document.getElementById('chatSendInput').placeholder, frames: [...document.querySelectorAll('#chatBody iframe')].map(f => f.src.slice(0, 80)) }));
    out('chat: ' + JSON.stringify(chat));
    for (const f of page.frames().filter(f => /embed\/.*\/chat/.test(f.url()))) {
      out('  chat frame text: ' + JSON.stringify(await f.evaluate(() => document.body.innerText.slice(0, 120)).catch(e => 'ERR ' + e.message.slice(0, 60))));
    }
    await shot('07-twitch-chat');
    await menu('vodBrowserBtn', 9000);
    const vod = await page.evaluate(() => { const b = document.getElementById('fxModalBody') || document.querySelector('.modal-backdrop.open'); return b ? { text: b.innerText.slice(0, 300), thumbs: b.querySelectorAll('img').length } : null; });
    out('VOD browser: ' + JSON.stringify(vod) + ' msg="' + (await msg()).slice(0, 120) + '"');
    await shot('08-vod-browser');
    await page.evaluate(() => document.querySelectorAll('.modal-backdrop.open').forEach(e => e.classList.remove('open')));
    await menu('relatedBtn', 9000);
    const rel = await page.evaluate(() => ({ shown: getComputedStyle(document.getElementById('relatedPanel')).display, text: document.getElementById('relatedList').innerText.slice(0, 300), rows: document.getElementById('relatedList').children.length }));
    out('Related sidebar: ' + JSON.stringify(rel));
    await shot('09-related');
  }

  // 7. YouTube favorite (live if possible) — chat + details
  const yt = await page.evaluate(() => { const cs = [...document.querySelectorAll('#favChips .chip')].filter(c => /youtube/i.test(c.getAttribute('data-url') || '')); const live = cs.find(c => /LIVE/.test(c.innerText)); return (live || cs[0] || {}).getAttribute ? (live || cs[0]).getAttribute('data-url') : null; });
  out('youtube favorite used: ' + yt);
  if (yt) {
    await page.selectOption('#slotPicker', '0'); await page.fill('#urlInput', yt); await page.click('button.load'); await page.waitForTimeout(10000);
    const ys = await page.evaluate(() => ({ src: ((document.querySelector('.screen-frame[data-slot="0"] iframe') || {}).src || '').slice(0, 90), chat: document.getElementById('chatBody').innerText.slice(0, 160), msg: document.getElementById('errorLine').textContent }));
    out('YouTube slot: ' + JSON.stringify(ys));
    await shot('10-youtube');
  }
  out('latency with streams: ' + await lat());

  // 8. Spotify remote + library
  await menu('spRemoteToggle', 4000);
  const sp = await page.evaluate(() => ({ bar: getComputedStyle(document.getElementById('spBar')).display, title: document.getElementById('spTitle').textContent, plan: document.getElementById('spPlan').textContent, msg: document.getElementById('errorLine').textContent }));
  out('Spotify bar: ' + JSON.stringify(sp));
  await page.click('#spBrowserBtn').catch(() => {}); await page.waitForTimeout(6000);
  const spl = await page.evaluate(() => ({ open: document.getElementById('spModal').classList.contains('open'), items: document.getElementById('spBrowserList').children.length, text: document.getElementById('spBrowserList').innerText.slice(0, 200) }));
  out('Spotify library: ' + JSON.stringify(spl));
  await shot('11-spotify');
  await page.click('#spModalClose').catch(() => {});

  // 9. Manual update check (packaged)
  await menu('updateBtn', 12000);
  const up = await msg();
  out('Check for updates -> "' + up.slice(0, 220) + '"');
  if (/YOUR_GITHUB_USER|404|authentication token/i.test(up)) find('Check for updates shows raw GitHub 404 for the placeholder repo "YOUR_GITHUB_USER/deck"');
  await shot('12-update');

  // 10. stability over time
  const l = [];
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(5000); l.push(await lat()); }
  out('latency over 30s with real profile: ' + l.join(' '));
  if (l.some(x => parseInt(x, 10) > 1000)) find('UI slow with real profile: ' + l.join(' '));

  out('page errors: ' + JSON.stringify([...new Set(pageErrors)].slice(0, 15)));
  out('QA stubs: ' + JSON.stringify(await app.evaluate(() => global.__qa)));
  out('findings: ' + JSON.stringify(findings));
  fs.writeFileSync(path.join(OUT, 'accounts-report.txt'), log.join('\n'));
  await app.close().catch(() => {});
})().catch(e => { console.error('HARNESS ERROR', e); fs.writeFileSync(path.join(OUT, 'accounts-report.txt'), log.join('\n') + '\nHARNESS ERROR ' + e.stack); process.exit(2); });
