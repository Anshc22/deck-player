const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-sweepbtn'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const SHOTS = path.join(PROJECT, 'test/output/sweep/btn'); fs.mkdirSync(SHOTS, { recursive: true });
const DENY = /import|export|quit|exit|record|clip buffer|capture|choose file|open file|folder|download|save bundle|reset all|clear all|delete|check for update|restart|reload|backup|window|detach|pop.?out|connect|sign in|log in|login|install|uninstall|screenshot|burst|obs|midi|microphone|commentary|wipe|factory|forget/i;
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  // Never let a native dialog block the run.
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }); dialog.showSaveDialog = async () => ({ canceled: true }); dialog.showMessageBox = async () => ({ response: 0 }); dialog.showOpenDialogSync = () => undefined; dialog.showSaveDialogSync = () => undefined; dialog.showMessageBoxSync = () => 0; });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1500, height: 920 }); await page.waitForTimeout(3000);
  let errs = []; page.on('pageerror', e => errs.push('PAGEERR ' + e.message.split('\n')[0])); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::|ERR_|favicon|403|404|429/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 160)); });
  page.on('dialog', d => d.dismiss().catch(() => {}));
  const mode = process.env.MODE || 'menu';
  if (process.env.LOAD) { await page.evaluate((u) => window.__deck25.qaLoad(u, 0), process.env.LOAD); await page.waitForTimeout(12000); }
  const cleanup = async () => {
    await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(150);
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => {
      document.querySelectorAll('.modal-backdrop.open, .ms-modal, .open').forEach(el => { if (el.id === 'players' || el.closest('#players')) return; if (el.classList.contains('modal-backdrop') || el.id === 'palette' || el.id === 'moreMenu' || el.classList.contains('ms-modal')) { el.classList.remove('open'); if (el.classList.contains('ms-modal') || el.dataset.msModal) el.remove(); } });
      if (document.activeElement) document.activeElement.blur();
    }).catch(() => {});
  };
  const out = [];
  if (mode === 'menu') {
    const btns = await page.evaluate(() => Array.from(document.querySelectorAll('#moreMenu button')).map((b, k) => ({ k, id: b.id, t: (b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70), dis: b.disabled })));
    console.log('menu buttons:', btns.length);
    for (const b of btns) {
      if (b.dis || DENY.test(b.t)) { out.push('SKIP ' + b.t); continue; }
      errs = [];
      await page.evaluate(() => { const m = document.getElementById('moreMenu'); if (m) m.classList.add('open'); });
      await page.evaluate((k) => { const el = document.querySelectorAll('#moreMenu button')[k]; if (el) el.click(); }, b.k).catch(e => errs.push('CLICKFAIL ' + e.message));
      await page.waitForTimeout(700);
      const st = await page.evaluate(() => ({ msg: (document.getElementById('errorLine') || {}).textContent || '', modals: Array.from(document.querySelectorAll('.modal-backdrop.open, .ms-modal')).map(m => m.id || m.className).slice(0, 3) }));
      if (process.env.SHOTS && st.modals.length) await page.screenshot({ path: path.join(SHOTS, (b.id || 'b' + b.k) + '.png') });
      out.push((errs.length ? 'ERR  ' : 'ok   ') + b.t + ' | modal=' + st.modals.join(',') + ' | msg=' + st.msg.slice(0, 90) + (errs.length ? ' | ' + errs.join(' ; ') : ''));
      await cleanup();
    }
  } else {
    const labels = await page.evaluate(() => window.__deck25.paletteLabels ? window.__deck25.paletteLabels() : []);
    console.log('palette labels:', labels.length);
    for (const l of labels) {
      if (DENY.test(l)) { out.push('SKIP ' + l); continue; }
      errs = [];
      await page.keyboard.press('Control+k'); await page.waitForTimeout(120);
      await page.fill('#paletteInput', l); await page.waitForTimeout(250);
      const first = await page.evaluate(() => { const r = document.querySelector('#paletteList .palette-item.active') || document.querySelector('#paletteList .palette-item'); return r ? r.textContent : null; });
      await page.keyboard.press('Enter'); await page.waitForTimeout(600);
      const st = await page.evaluate(() => ({ msg: (document.getElementById('errorLine') || {}).textContent || '', modals: Array.from(document.querySelectorAll('.modal-backdrop.open, .ms-modal')).map(m => m.id || m.className).slice(0, 3) }));
      const mism = first && first.replace(/^↻ /, '').indexOf(l) < 0 ? ' | RAN-OTHER: ' + first.slice(0, 60) : '';
      out.push((errs.length ? 'ERR  ' : 'ok   ') + l + mism + ' | modal=' + st.modals.join(',') + ' | msg=' + st.msg.slice(0, 80) + (errs.length ? ' | ' + errs.join(' ; ') : ''));
      await cleanup();
    }
  }
  fs.writeFileSync(path.join(PROJECT, 'test/output/sweep/' + mode + (process.env.LOAD ? '-loaded' : '') + '.txt'), out.join('\n'));
  console.log(out.filter(l => /^ERR|RAN-OTHER/.test(l)).join('\n'));
  console.log('total', out.length, 'err', out.filter(l => /^ERR/.test(l)).length);
  await app.close(); process.exit(0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
