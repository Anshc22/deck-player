// Verifies the last round of fixes against a COPY of the real profile (source tree).
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-qa-final');
const SHOTS = path.join(__dirname, '..', 'output', 'qa-run-exe', 'shots-final');
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.cpSync(process.env.QA_PROFILE_SRC, PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 220) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ ipcMain, shell }) => {
    shell.openExternal = async () => {};
    global.__qa = { oauthStarts: [] };
    for (const ch of ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'youtube-rate', 'twitch-send', 'youtube-send']) {
      if (ipcMain._invokeHandlers.has(ch)) { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked by QA' })); }
    }
    // Never really start a sign-in from the test: record the attempt instead.
    for (const ch of ['oauth-twitch-start', 'oauth-youtube-start', 'oauth-spotify-start']) {
      if (ipcMain._invokeHandlers.has(ch)) { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => { global.__qa.oauthStarts.push(ch); return { ok: true, message: 'QA: sign-in start recorded' }; }); }
    }
  });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle');
  await page.setViewportSize({ width: 1600, height: 950 });
  await page.waitForTimeout(6000);
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);
  const menu = async (id, wait) => { await page.click('#moreBtn', { force: true }); await page.waitForTimeout(200); await page.click('#' + id, { force: true }); await page.waitForTimeout(wait || 1500); };

  // Reconnect confirm
  await page.click('#settingsBtn'); await page.waitForTimeout(1200);
  const labels = await page.evaluate(() => ['btnTwitchConnect', 'btnYtConnect', 'btnSpConnect'].map(id => document.getElementById(id).textContent));
  check('Connect buttons reflect state', /Reconnect Twitch/.test(labels[0]) && /Reconnect YouTube/.test(labels[1]) && /^Connect Spotify/.test(labels[2]), labels.join(' / '));
  await page.evaluate(() => document.getElementById('btnTwitchConnect').scrollIntoView({ block: 'center' }));
  await page.click('#btnTwitchConnect'); await page.waitForTimeout(500);
  const conf = await page.evaluate(() => ({ open: document.getElementById('askModal').classList.contains('open'), title: document.getElementById('askTitle').textContent, inputHidden: getComputedStyle(document.getElementById('askInput')).display === 'none', ok: document.getElementById('askOk').textContent }));
  await page.screenshot({ path: path.join(SHOTS, 'reconnect-confirm.png') }).catch(() => {});
  check('Reconnect Twitch asks first (no text box)', conf.open && /Reconnect Twitch/.test(conf.title) && conf.inputHidden && conf.ok === 'Reconnect', JSON.stringify(conf));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const afterEsc = await page.evaluate(() => ({ askOpen: document.getElementById('askModal').classList.contains('open'), settingsOpen: document.getElementById('settingsModal').classList.contains('open'), inputBack: getComputedStyle(document.getElementById('askInput')).display !== 'none', okBack: document.getElementById('askOk').textContent }));
  let starts = await app.evaluate(() => global.__qa.oauthStarts.slice());
  check('Esc cancels confirm only: Settings stays open, no sign-in, dialog restored', !afterEsc.askOpen && afterEsc.settingsOpen && afterEsc.inputBack && afterEsc.okBack === 'OK' && !starts.length, JSON.stringify(afterEsc) + ' msg=' + await msg());
  const confTop = await page.evaluate(() => parseInt(getComputedStyle(document.getElementById('askModal')).zIndex, 10) > parseInt(getComputedStyle(document.getElementById('settingsModal')).zIndex, 10));
  check('Prompt dialogs draw above Settings', confTop);
  await page.evaluate(() => document.getElementById('themeGalleryBtn').scrollIntoView({ block: 'center' }));
  await page.click('#themeGalleryBtn'); await page.waitForTimeout(600);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const tg = await page.evaluate(() => ({ gallery: !!document.querySelector('#themeGalleryModal.open'), settings: document.getElementById('settingsModal').classList.contains('open') }));
  check('Esc on Theme gallery closes only the gallery', !tg.gallery && tg.settings, JSON.stringify(tg));
  await page.evaluate(() => document.getElementById('btnTwitchConnect').scrollIntoView({ block: 'center' }));
  await page.click('#btnTwitchConnect'); await page.waitForTimeout(400);
  await page.click('#askOk'); await page.waitForTimeout(1500);
  starts = await app.evaluate(() => global.__qa.oauthStarts.slice());
  check('Confirm → sign-in starts exactly once', starts.filter(s => s === 'oauth-twitch-start').length === 1, JSON.stringify(starts));
  await page.click('#btnSpConnect'); await page.waitForTimeout(800);
  starts = await app.evaluate(() => global.__qa.oauthStarts.slice());
  check('Not-connected Spotify connects directly (no confirm)', starts.includes('oauth-spotify-start') && !(await page.evaluate(() => document.getElementById('askModal').classList.contains('open'))), JSON.stringify(starts));
  await page.click('#settingsCancel').catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});

  // YouTube channel favorite that is live (CNN) → live chat + send bar
  const yt = await page.evaluate(() => { const c = [...document.querySelectorAll('#favChips .chip')].find(c => /youtube\.com\/(channel|@)/i.test(c.getAttribute('data-url') || '') && /LIVE/.test(c.innerText)) || [...document.querySelectorAll('#favChips .chip')].find(c => /CNN/.test(c.innerText)); return c ? c.getAttribute('data-url') : null; });
  if (yt) {
    await page.evaluate(() => { document.querySelectorAll('.close-slot').forEach(b => b.click()); });
    await page.waitForTimeout(500);
    await page.fill('#urlInput', yt); await page.click('button.load'); await page.waitForTimeout(12000);
    const ch = await page.evaluate(() => ({ body: document.getElementById('chatBody').innerText.slice(0, 120), frames: [...document.querySelectorAll('#chatBody iframe')].map(f => f.src.slice(0, 70)), send: getComputedStyle(document.getElementById('chatSend')).display }));
    await page.screenshot({ path: path.join(SHOTS, 'yt-live-chat.png') }).catch(() => {});
    check('Live YouTube channel shows live chat (not HTTP 400)', !/HTTP 400/.test(ch.body) && ch.frames.some(f => /live_chat/.test(f)), JSON.stringify(ch));
    check('Send bar shown for live YouTube chat', ch.send === 'flex', ch.send);
  } else check('Live YouTube channel favorite found', false, 'none live right now');

  // Smart live: already playing
  await menu('smartLiveBtn', 1000); await page.waitForFunction(() => !/Checking which/.test(document.getElementById('errorLine').textContent), null, { timeout: 20000 }).catch(() => {});
  const sm = await msg();
  // Only one live favorite (the one already playing) → "already playing";
  // with more live, Smart live opens the live set into the grid (queues the rest).
  const liveNow = await page.evaluate(() => [...document.querySelectorAll('#favChips .chip')].filter(c => /LIVE/.test(c.innerText)).length);
  const okSmart = liveNow <= 1 ? /already playing|No favorites are live/.test(sm) : /Opened \d+ live stream/.test(sm);
  check('Smart live gives a clear result', okSmart, sm + ' (live favorites: ' + liveNow + ')');

  // light-theme contrast on live badges / readout
  for (const t of ['day', 'paper']) {
    await page.fill('#urlInput', '/theme ' + t); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    const bad = await page.evaluate(() => {
      const lum = (c) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const parse = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(parseFloat); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
      const bgOf = (el) => { let n = el; while (n) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0.5) return c.rgb; n = n.parentElement; } return [255, 255, 255]; };
      const out = [];
      document.querySelectorAll('#statusReadout, #favLiveCount, .tab-viewers, .live-badge, .slot-stats.show').forEach(el => {
        const cs = getComputedStyle(el); if (cs.display === 'none' || !el.textContent.trim()) return;
        const fg = parse(cs.color); if (!fg) return;
        const l1 = lum(fg.rgb), l2 = lum(bgOf(el)); const r = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        if (r < 4.5) out.push((el.id || el.className) + ' "' + el.textContent.trim().slice(0, 20) + '" ' + r.toFixed(2));
      });
      return out;
    });
    check(t + ' theme: live badges/readouts readable', !bad.length, bad.join('; '));
    await page.screenshot({ path: path.join(SHOTS, 'theme-' + t + '.png') }).catch(() => {});
  }
  await page.fill('#urlInput', '/theme default'); await page.keyboard.press('Enter');

  // ultrawide fit
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 2560, height: 1080 }); });
  await page.setViewportSize({ width: 2544, height: 1041 }).catch(() => {});
  await page.waitForTimeout(2000);
  const fit = await page.evaluate(() => { const f = document.getElementById('loadForm').getBoundingClientRect(); return { controlsBottom: Math.round(f.bottom), vh: innerHeight }; });
  check('2560x1080: header + video + controls fit without scrolling', fit.controlsBottom <= fit.vh, JSON.stringify(fit));

  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  await app.close().catch(() => {});
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });
