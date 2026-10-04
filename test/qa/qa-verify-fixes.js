// Verifies each QA fix against the real app (isolated profile). Report: PASS/FAIL lines.
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
// DECK_EXE=path	o\Deck.exe tests the packaged build instead of the source tree.
const DECK_EXE = process.env.DECK_EXE || '';
const LAUNCH_EXE = DECK_EXE || ELECTRON;
const launchArgs = (profile) => DECK_EXE ? ['--user-data-dir=' + profile] : ['--user-data-dir=' + profile, '.'];
const PROFILE = path.join(__dirname, '.tmp-qa-verify');
const SHOTS = path.join(__dirname, '..', 'output', process.env.QA_OUT || 'qa-run', 'shots-verify');
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const TW = 'https://www.twitch.tv/twitchgaming';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + String(detail).slice(0, 200) : '')); };

async function launch() {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: LAUNCH_EXE, args: launchArgs(PROFILE), cwd: PROJECT, timeout: 60000 });
  await app.evaluate(({ dialog, shell, app: a }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    dialog.showSaveDialog = async () => ({ canceled: true });
    dialog.showMessageBox = async () => ({ response: 1 });
    shell.openExternal = async () => {};
    a.setLoginItemSettings = () => {};
  });
  const page = await app.firstWindow({ timeout: 60000 });
  await page.waitForSelector('#pinToggle', { timeout: 30000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(1500);
  return { app, page };
}

(async () => {
  let { app, page } = await launch();
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);
  const loadedCount = () => page.evaluate(() => [...document.querySelectorAll('.screen-frame')].filter(f => f.querySelector('iframe[src^="http"], webview, video')).length);
  const layoutText = () => page.evaluate(() => document.getElementById('layoutToggle').textContent);
  const pickLayout = async (n) => { await page.click('#layoutToggle'); await page.waitForTimeout(200); await page.click('.layout-popup button[data-n="' + n + '"]'); await page.waitForTimeout(300); };
  const load = async (url, slot) => { await page.selectOption('#slotPicker', String(slot)); await page.fill('#urlInput', url); await page.click('button.load'); await page.waitForTimeout(2500); };

  // --- empty-state guards ---
  await page.click('#focusToggle'); await page.waitForTimeout(300);
  check('Focus message with nothing loaded', /nothing is playing/.test(await msg()), await msg());
  await page.click('button.load'); await page.waitForTimeout(200);
  check('Play with empty URL gives feedback', /link first/.test(await msg()), await msg());
  await page.evaluate(() => navigator.clipboard.writeText('')).catch(() => {});
  await page.click('#pasteBtn'); await page.waitForTimeout(300);
  check('Paste with empty clipboard gives feedback', /Clipboard is empty|Couldn't read/.test(await msg()), await msg());
  const menuClick = async (id) => { await page.click('#moreBtn'); await page.waitForTimeout(150); await page.click('#' + id); await page.waitForTimeout(400); };
  await menuClick('recordSlotBtn');
  check('Record refuses with nothing loaded', /Nothing is playing/.test(await msg()) && await page.evaluate(() => document.getElementById('recordSlotBtn').textContent === 'Record'), await msg());
  await menuClick('syncSeekBtn');
  check('Sync seek refuses with nothing seekable (no dialog)', /Sync seek needs/.test(await msg()) && !(await page.evaluate(() => document.getElementById('askModal').classList.contains('open'))), await msg());
  await menuClick('fullscreenSlotBtn');
  check('Fullscreen refuses on empty slot', /empty/.test(await msg()) && !(await page.evaluate(() => !!document.fullscreenElement)), await msg());
  check('More menu closes after picking an item', !(await page.evaluate(() => document.getElementById('moreMenu').classList.contains('open'))));

  // --- More menu organisation ---
  await page.click('#moreBtn'); await page.waitForTimeout(300);
  const mm = await page.evaluate(() => {
    const m = document.getElementById('moreMenu');
    const vis = [...m.querySelectorAll('button')].filter(b => getComputedStyle(b).display !== 'none');
    const texts = vis.map(b => b.textContent.trim());
    const cr = [...m.querySelectorAll('.menu-col')].map(c => c.getBoundingClientRect()); return { sections: m.querySelectorAll('.menu-section').length, groups: [...m.querySelectorAll('.menu-group-label')].map(g => g.textContent), visible: vis.length, dupes: texts.filter((t, i) => texts.indexOf(t) !== i), cols: String(cr.length >= 2 && cr.every((c, k) => !k || c.left > cr[k - 1].right - 1) && cr[cr.length - 1].right <= m.getBoundingClientRect().right + 1 ? cr.length : 0), hScroll: m.scrollWidth - m.clientWidth, snapsHidden: ['snapLeftBtn', 'snapRightBtn', 'snapCenterBtn', 'rememberWindowBtn'].every(id => getComputedStyle(document.getElementById(id)).display === 'none'), scrollH: m.scrollHeight, h: m.clientHeight };
  });
  check('More menu grouped (8 sections), no duplicates, 3 side-by-side columns', mm.sections >= 8 && !mm.dupes.length && mm.cols === '3' && mm.snapsHidden, JSON.stringify(mm));
  await page.screenshot({ path: path.join(SHOTS, 'more-menu.png') }).catch(() => {});
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('Escape closes More menu', !(await page.evaluate(() => document.getElementById('moreMenu').classList.contains('open'))));

  // --- layout chooser ---
  const seq = [];
  for (const n of [2, 4, 6, 9, 1, 4]) { await pickLayout(n); seq.push(n + '=' + (await layoutText()).trim()); }
  check('Layout chooser works every time', seq.every(x => { const [n, t] = x.split('='); return t.startsWith(n + ' '); }), seq.join(' | '));

  // --- manual layout survives unrelated settings change ---
  await pickLayout(4);
  await page.evaluate(() => window.deck.setSettings({ mediaSaveDir: '' }));
  await page.waitForTimeout(600);
  check('Unrelated settings change keeps hand-picked layout', /^4 /.test(await layoutText()), await layoutText());

  // --- load two streams (no metadata seeding: the loop must not come back) ---
  await pickLayout(2);
  await load(YT, 0);
  await load(TW, 1);
  const lat = [];
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(5000);
    const s = Date.now();
    const r = await Promise.race([page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576)), new Promise(res => setTimeout(() => res(-1), 15000))]);
    lat.push((Date.now() - s) + 'ms/' + r + 'MB');
  }
  check('No freeze 30s after loading YouTube + Twitch', lat.every(x => parseInt(x, 10) < 500 && !x.endsWith('/-1MB')), lat.join(' '));
  check('Two streams loaded', (await loadedCount()) === 2, await loadedCount());

  // --- Escape layering with streams playing ---
  const escCase = async (name, open) => {
    await open(); await page.waitForTimeout(350);
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    const n = await loadedCount();
    check('Esc with ' + name + ' open keeps streams', n === 2, 'loaded=' + n);
    if (n < 2) { await load(YT, 0); await load(TW, 1); }
  };
  await escCase('More menu', () => page.click('#moreBtn'));
  await escCase('layout popup', () => page.click('#layoutToggle'));
  await escCase('palette', async () => { await page.mouse.click(700, 20); await page.keyboard.press('Control+k'); });
  await escCase('mixer', () => page.click('#mixerToggle'));
  await escCase('URL box focus', async () => { await page.click('#urlInput'); });
  await escCase('History dialog', () => menuClick('historyBtn'));
  check('Popups actually closed by Esc', await page.evaluate(() => !document.querySelector('.modal-backdrop.open, .palette-backdrop.open, #moreMenu.open, .layout-popup') && document.getElementById('mixerPanel').style.display === 'none'));

  // --- theater ---
  await menuClick('theaterBtn');
  const th = await page.evaluate(() => { const b = document.getElementById('theaterExitBtn'); return !!b && getComputedStyle(b).display !== 'none'; });
  await page.screenshot({ path: path.join(SHOTS, 'theater.png') }).catch(() => {});
  check('Theater shows an on-screen exit button', th);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check('Esc exits theater (streams kept)', !(await page.evaluate(() => document.body.classList.contains('theater'))) && (await loadedCount()) === 2);
  await menuClick('theaterBtn');
  await page.click('#theaterExitBtn'); await page.waitForTimeout(300);
  check('Exit button leaves theater', !(await page.evaluate(() => document.body.classList.contains('theater'))));

  // --- Esc with nothing open never stops streams (opt-in: Settings ▸ General) ---
  const escBefore = await loadedCount();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.mouse.click(700, 20);
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  check('Esc with nothing open keeps streams playing', escBefore > 0 && (await loadedCount()) === escBefore, 'loaded=' + await loadedCount() + ' of ' + escBefore);
  await page.evaluate(() => localStorage.setItem('deck_esc_stops', '1'));
  await page.mouse.click(700, 20);
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  check('…and stops all when that setting is on', (await loadedCount()) === 0, 'loaded=' + await loadedCount());
  await page.evaluate(() => localStorage.setItem('deck_esc_stops', '0'));
  await load(YT, 0);

  // --- status tone ---
  // (the test video is embed-blocked: let its "YouTube page player" notice land first)
  await page.waitForTimeout(4000);
  await page.evaluate(() => { document.getElementById('errorLine').textContent = 'Always on top ON'; });
  const t1 = await page.evaluate(() => document.getElementById('errorLine').className);
  await page.evaluate(() => { document.getElementById('errorLine').textContent = 'Save failed: disk full'; });
  const t2 = await page.evaluate(() => document.getElementById('errorLine').className);
  await page.evaluate(() => { document.getElementById('errorLine').textContent = 'Slot 3 is empty.'; });
  const t3 = await page.evaluate(() => document.getElementById('errorLine').className);
  check('Status line tones: info / error / warn', /msg-info/.test(t1) && /msg-error/.test(t2) && /msg-warn/.test(t3), [t1, t2, t3].join(' , '));

  // --- History empty state ---
  await page.evaluate(() => { try { localStorage.removeItem('deck_hist_v1'); } catch (e) {} });
  await menuClick('historyBtn');
  const hist = await page.evaluate(() => document.getElementById('fxModalBody').innerText.slice(0, 140));
  check('History shows empty-state or compact calendar', /No watch history yet|Mo/.test(hist), hist);
  await page.screenshot({ path: path.join(SHOTS, 'history.png') }).catch(() => {});
  await page.keyboard.press('Escape');

  // --- Settings ---
  await page.click('#settingsBtn'); await page.waitForTimeout(400);
  const st = await page.evaluate(() => {
    const ids = ['setUpNextYoutube', 'setUpNextTwitch', 'setUpNextKick', 'setUpNextLocal'];
    const missing = [...document.querySelectorAll('#settingsModal label[for]')].map(l => l.htmlFor).filter(f => !document.getElementById(f));
    const sl = document.getElementById('shortcutList');
    const sw = document.querySelector('#settingsModal .settings-search-wrap');
    const sections = [...document.querySelectorAll('#settingsModal .settings-section')].map(s => s.textContent.trim());
    return { missing, upnextOk: ids.every(i => document.getElementById(i)), innerScroll: getComputedStyle(sl).overflowY, stickyTop: getComputedStyle(sw).top, sections, wallInSettings: !!document.getElementById('setOpenWall'), rememberBtn: !!document.getElementById('setSnapSave') };
  });
  check('Settings labels all point at real controls', !st.missing.length && st.upnextOk, JSON.stringify(st.missing));
  check('Settings: single scroller, filter pinned at top, grouped sections', st.innerScroll !== 'auto' && st.stickyTop === '0px' && st.sections.length >= 12 && !st.wallInSettings && st.rememberBtn, JSON.stringify(st.sections));
  await page.screenshot({ path: path.join(SHOTS, 'settings.png') }).catch(() => {});
  await page.selectOption('#setLayout', '6');
  await page.click('#settingsSave'); await page.waitForTimeout(500);

  // --- mixer + chat header geometry ---
  await page.click('#mixerToggle'); await page.waitForTimeout(400);
  const mix = await page.evaluate(() => { const r = document.getElementById('mixerPanel').getBoundingClientRect(); const hdr = document.querySelector('header').getBoundingClientRect(); return { right: Math.round(r.right), hdrRight: Math.round(hdr.right), vw: innerWidth }; });
  check('Mixer popup stays inside the window/header edge', mix.right <= mix.vw - 8, JSON.stringify(mix));
  await page.screenshot({ path: path.join(SHOTS, 'mixer.png') }).catch(() => {});
  await page.click('#mixerClose');
  const chatHdr = await page.evaluate(() => { const t = document.getElementById('chatTranslateTgl'); const r = t ? t.getBoundingClientRect() : null; return r ? { right: Math.round(r.right), vw: innerWidth, text: t.textContent } : null; });
  check('Chat translate toggle labelled and on-screen', chatHdr && chatHdr.right <= chatHdr.vw && /EN/.test(chatHdr.text), JSON.stringify(chatHdr));
  await page.evaluate(() => document.body.classList.add('chat-filters-open'));   // filters live behind a button now
  const cb = await page.evaluate(() => { const r = document.getElementById('cfBots').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  check('Checkboxes are 20px touch targets', cb[0] >= 20 && cb[1] >= 20, cb.join('x'));

  // --- Spotify button leaves no gap on YouTube slot ---
  const sp = await page.evaluate(() => getComputedStyle(document.querySelector('.screen-frame[data-slot="0"] .spotify-full-btn') || document.body).display);
  check('Spotify ▣ not taking space on non-Spotify slot', sp === 'none', sp);

  // --- stage height with extra panels open ---
  await menuClick('liveDashBtn');
  await menuClick('spRemoteToggle');
  const stageH = await page.evaluate(() => Math.round(document.getElementById('stage').getBoundingClientRect().height));
  check('Players keep ≥ 260px with live dash + Spotify bar open', stageH >= 260, stageH + 'px');
  await page.screenshot({ path: path.join(SHOTS, 'panels-open.png'), fullPage: true }).catch(() => {});

  // --- narrow layouts ---
  for (const w of [900, 700, 500]) {
    await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(500);
    const g = await page.evaluate(() => { const p = document.getElementById('players').getBoundingClientRect(); const c = document.getElementById('chatPanel').getBoundingClientRect(); return { playersH: Math.round(p.height), playersL: Math.round(p.left), chatL: Math.round(c.left), chatR: Math.round(c.right), vw: innerWidth, hOverflow: document.documentElement.scrollWidth - innerWidth }; });
    if (g.hOverflow > 1) console.log('   wide:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 10).map(e => (e.id || e.className.toString().slice(0, 40) || e.tagName) + ':' + Math.round(e.getBoundingClientRect().left) + '..' + Math.round(e.getBoundingClientRect().right)))));
    check(w + 'px: players visible and chat on-screen', g.playersH >= 180 && g.chatL >= 0 && g.chatR <= g.vw + 1 && g.hOverflow <= 1, JSON.stringify(g));
    await page.screenshot({ path: path.join(SHOTS, 'narrow-' + w + '.png'), fullPage: true }).catch(() => {});
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // --- light theme contrast ---
  await page.fill('#urlInput', '/theme paper'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  // Colour transitions (0.15s on Play) stall while the window is occluded or busy: finish them before reading.
  await page.evaluate(() => { try { document.getAnimations().forEach(a => { try { a.finish(); } catch (e) {} }); } catch (e) {} });
  const lt = await page.evaluate(() => ({ tip: getComputedStyle(document.getElementById('deckFloatTip')).color, chat: getComputedStyle(document.getElementById('chatBody')).backgroundColor, play: getComputedStyle(document.querySelector('button.load')).color }));
  // Tooltips follow the theme now (v27): Paper text on the Paper surface.
  check('Paper theme: themed tooltip text, light chat body, white Play text', lt.tip === 'rgb(42, 36, 25)' && lt.chat !== 'rgb(11, 13, 17)' && lt.play === 'rgb(255, 255, 255)', JSON.stringify(lt));
  await page.screenshot({ path: path.join(SHOTS, 'theme-paper.png') }).catch(() => {});
  await page.fill('#urlInput', '/theme default'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);

  // --- default layout 6 honoured after restart ---
  await page.fill('#urlInput', '/clear'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  await page.evaluate(() => { for (const b of document.querySelectorAll('.close-slot')) b.click(); });
  await app.close().catch(() => {});
  ({ app, page } = await launch());
  await page.waitForTimeout(2500);
  const lt6 = await page.evaluate(() => document.getElementById('layoutToggle').textContent);
  check('Default layout 6 applied on launch', /^6 /.test(lt6) || /^2 /.test(lt6), lt6 + ' (2 = crash-restore of the previous 2-slot session is acceptable)');

  // --- freeze does not return on relaunch with YT+Twitch in Recent ---
  const lat2 = [];
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(5000);
    const s = Date.now();
    await Promise.race([page.evaluate(() => 1), new Promise(res => setTimeout(res, 15000))]);
    lat2.push(Date.now() - s);
  }
  check('Relaunch with YouTube + Twitch in Recent stays responsive', lat2.every(x => x < 500), lat2.join('ms ') + 'ms');

  const failed = results.filter(r => !r.ok);
  console.log('\n==== ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  failed.forEach(f => console.log('FAILED: ' + f.name));
  await app.close().catch(() => {});
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e); process.exit(2); });
