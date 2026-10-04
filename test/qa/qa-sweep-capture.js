// Visual sweep: opens every surface with realistic data and screenshots it.
// Usage: node test/qa/qa-sweep-capture.js   env: PART=main,palette,settings  W=1500 H=920 TAG=-x THEME=<name>
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-capture' + (process.env.TAG || '')); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try { fs.copyFileSync(path.join(process.env.APPDATA, 'Deck', 'deck-settings.json'), path.join(PROFILE, 'deck-settings.json')); } catch (e) {}
const OUT = path.join(PROJECT, 'test/output/sweep/cap' + (process.env.TAG || '')); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const PART = (process.env.PART || 'main,palette,settings').split(',');
const W = +process.env.W || 1500, H = +process.env.H || 920;
const DENY = /import|export|quit|exit|^record|record:|clip buffer|capture|choose file|open file|download|save bundle|reset all|clear all|delete|check for update|restart|reload|backup|window:|windows &|open .*window|detach|pop.?out|connect|sign in|log in|login|log out|install|screenshot|burst|obs|midi|microphone|commentary|wipe|forget|stop all|close all|clear (queue|history)|^play |pip|picture-in|mini player|fullscreen/i;
let n = 0;
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }); dialog.showSaveDialog = async () => ({ canceled: true }); dialog.showMessageBox = async () => ({ response: 0 }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: W, height: H }); await page.waitForTimeout(2500);
  const errs = []; page.on('pageerror', e => errs.push(String(e.stack || e.message).split('\n').slice(0, 2).join(' <- ')));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  const ev = (f, a) => page.evaluate(f, a);
  const shot = async (name) => { n++; await page.screenshot({ path: path.join(OUT, String(n).padStart(3, '0') + '-' + name.replace(/[^\w.-]+/g, '_').slice(0, 60) + '.png') }).catch(() => {}); };
  const overlays = () => ev(() => {
    const out = [];
    document.querySelectorAll('body *').forEach(el => {
      if (el.closest('#players') || el.closest('#deckToasts')) return;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && !(cs.position === 'absolute' && +cs.zIndex >= 20)) return;
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.2) return;
      const r = el.getBoundingClientRect();
      if (r.width * r.height < 30000 || r.width < 120) return;
      out.push((el.id || '') + '.' + String(el.className || '').split(' ')[0]);
    });
    return out;
  });
  const cleanup = async () => {
    for (let k = 0; k < 3; k++) { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(120); }
    await ev(() => {
      document.querySelectorAll('.modal-backdrop.open').forEach(bd => {
        const c = Array.from(bd.querySelectorAll('button')).find(b => /^(close|cancel|done)$/i.test((b.textContent || '').trim()));
        if (c) c.click(); else bd.classList.remove('open');
      });
      ['moreMenu', 'palette'].forEach(id => { const e = document.getElementById(id); if (e) e.classList.remove('open'); });
      if (document.activeElement) document.activeElement.blur();
    }).catch(() => {});
    await page.mouse.move(W - 5, H - 5); await page.waitForTimeout(150);
  };
  if (process.env.THEME) { await ev((t) => { const s = document.getElementById('setTheme'); if (s) { s.value = t; s.dispatchEvent(new Event('change', { bubbles: true })); } }, process.env.THEME); await page.waitForTimeout(600); }
  // ——— Seed realistic data ———
  await ev(() => {
    const d = window.__deck25;
    [['https://www.twitch.tv/xqc', 'Twitch · xQc'], ['https://kick.com/xqc', 'Kick · xqc'], ['https://www.youtube.com/@NASA', 'YouTube · NASA'], ['https://www.twitch.tv/caedrel', 'Twitch · Caedrel'], ['https://kick.com/adinross', 'Kick · AdinRoss'], ['https://www.youtube.com/@LofiGirl', 'YouTube · Lofi Girl'], ['https://www.twitch.tv/zackrawrr', 'Twitch · zackrawrr']].forEach(([u, l]) => { try { d.favAdd(u, l, []); } catch (e) {} });
    [['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Rick Astley - Never Gonna Give You Up'], ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Me at the zoo'], ['https://www.youtube.com/watch?v=9bZkp7q19f0', 'PSY - GANGNAM STYLE'], ['https://www.youtube.com/watch?v=kJQP7kiw5Fk', 'Luis Fonsi - Despacito ft. Daddy Yankee'], ['https://www.youtube.com/watch?v=YQHsXMglC9A', 'Adele - Hello']].forEach(([u, l]) => { try { d.queueAdd(u, l); } catch (e) {} });
    try { d.wlAdd('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K'); d.wlAdd('https://www.youtube.com/watch?v=ScMzIvxBSi4', 'Sintel'); } catch (e) {}
  });
  await ev(() => window.__deck25.qaLayout(2));
  await ev(() => window.__deck25.qaLoad('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 0)); await page.waitForTimeout(1500);
  await ev(() => window.__deck25.qaLoad('https://kick.com/xqc', 1)); await page.waitForTimeout(14000);
  await cleanup();

  if (PART.includes('main')) {
    await shot('main-2slots');
    await ev(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(500); await shot('main-scrolled-library');
    await ev(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    const fr = await ev(() => { const r = document.querySelector('.screen-frame[data-slot="0"]').getBoundingClientRect(); return { x: r.left + 6, y: r.top + 6, w: r.width, h: r.height }; });
    await page.mouse.move(fr.x, fr.y); await page.waitForTimeout(700); await shot('slot-chrome-hover');
    const slotBtns = await ev(() => Array.from(document.querySelectorAll('.screen-frame[data-slot="0"] button')).filter(b => b.offsetParent).map((b, k) => ({ k, t: (b.title || b.textContent || '').trim().slice(0, 30) })));
    console.log('slot buttons', JSON.stringify(slotBtns));
    for (const b of slotBtns) {
      if (/close|×|mute|reload|retry|↻|swap|theater|full|pip|screenshot|record/i.test(b.t)) continue;
      const before = (await overlays()).join('|');
      await page.mouse.move(fr.x, fr.y); await page.waitForTimeout(300);
      await ev((k) => { const x = Array.from(document.querySelectorAll('.screen-frame[data-slot="0"] button')).filter(b => b.offsetParent)[k]; if (x) x.click(); }, b.k);
      await page.waitForTimeout(800);
      if ((await overlays()).join('|') !== before) await shot('slot-btn-' + b.t);
      await cleanup();
    }
    await page.mouse.click(fr.x + 60, fr.y + 60, { button: 'right' }); await page.waitForTimeout(600); await shot('ctx-slot'); await cleanup();
    const chip = await ev(() => { const c = document.querySelector('#favChips [data-url]'); if (!c) return null; c.scrollIntoView({ block: 'center' }); const r = c.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
    if (chip) { await page.mouse.move(chip.x, chip.y); await page.waitForTimeout(1800); await shot('fav-hover'); await page.mouse.click(chip.x, chip.y, { button: 'right' }); await page.waitForTimeout(600); await shot('ctx-fav'); await cleanup(); }
    await ev(() => window.scrollTo(0, 0));
    for (const [id, name] of [['layoutToggle', 'layout-picker'], ['moreBtn', 'more-menu'], ['mixerToggle', 'mixer'], ['queueToggleBtn', 'queue'], ['focusToggle', 'focus'], ['theaterBtn', 'theater'], ['liveDashBtn', 'live-dash'], ['vodBrowserBtn', 'vod-browser'], ['relatedBtn', 'related'], ['playlistsBtn', 'playlists'], ['historyBtn', 'history'], ['presetsBtn', 'presets'], ['chatAllToggle', 'chat-mode-1'], ['chatAllToggle', 'chat-mode-2'], ['chatAllToggle', 'chat-mode-3']]) {
      const ok = await ev((id) => { const b = document.getElementById(id); if (!b) return false; b.click(); return true; }, id);
      if (!ok) continue;
      await page.waitForTimeout(1500); await shot(name);
      if (id === 'queueToggleBtn') {
        const q = await ev(() => { const r = document.querySelector('.queue-item'); if (!r) return null; const b = r.getBoundingClientRect(); return { x: b.left + 30, y: b.top + b.height / 2 }; });
        if (q) { await page.mouse.click(q.x, q.y, { button: 'right' }); await page.waitForTimeout(500); await shot('ctx-queue'); await page.keyboard.press('Escape'); }
        await ev(() => document.getElementById('queueToggleBtn').click());
      }
      if (id === 'focusToggle' || id === 'theaterBtn' || id === 'mixerToggle') await ev((id) => document.getElementById(id).click(), id);
      if (!/chat-mode/.test(name)) await cleanup();
    }
    await ev(() => document.getElementById('chatAllToggle').click());
    await page.click('#urlInput'); await page.keyboard.type('nasa', { delay: 40 }); await page.waitForTimeout(2500); await shot('url-suggest');
    await page.fill('#urlInput', ''); await cleanup();
    await page.keyboard.press('Control+k'); await page.waitForTimeout(500); await shot('palette-empty');
    await page.keyboard.type('xqc', { delay: 40 }); await page.waitForTimeout(5000); await shot('palette-xqc'); await cleanup();
    await ev(() => { const s = document.getElementById('librarySearch'); s.scrollIntoView({ block: 'center' }); s.value = 'nasa'; s.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(3000); await shot('library-search');
    await ev(() => { const s = document.getElementById('librarySearch'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); window.scrollTo(0, 0); });
  }
  if (PART.includes('settings')) {
    await ev(() => document.getElementById('settingsBtn').click()); await page.waitForTimeout(800);
    const total = await ev(() => { const m = document.querySelector('#settingsModal .modal'); return m ? m.scrollHeight : 0; });
    const vh = await ev(() => { const m = document.querySelector('#settingsModal .modal'); return m ? m.clientHeight : 1; });
    for (let y = 0, k = 0; y < total && k < 40; y += Math.max(200, vh - 80), k++) { await ev((y) => { document.querySelector('#settingsModal .modal').scrollTop = y; }, y); await page.waitForTimeout(250); await shot('settings-' + k); }
    await cleanup();
  }
  if (PART.includes('palette')) {
    const labels = await ev(() => window.__deck25.paletteLabels());
    for (const l of labels) {
      if (DENY.test(l)) continue;
      const before = (await overlays()).join('|');
      await page.keyboard.press('Control+k'); await page.waitForTimeout(100);
      await page.fill('#paletteInput', l); await page.waitForTimeout(220);
      await page.keyboard.press('Enter'); await page.waitForTimeout(1300);
      const after = await overlays();
      if (after.join('|') !== before && after.length) await shot('pal-' + l);
      await cleanup();
    }
  }
  console.log('shots', n, 'errs', JSON.stringify(errs.slice(0, 6)));
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
