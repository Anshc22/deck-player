'use strict';
// Verifies YouTube auto-generated chapters (AUTO_CHAPTERS via InnerTube /next
// and watch HTML) load into both the inline slot chapter strip and the Chapters
// browser modal for videos whose plain-text description has no timestamps.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { _electron: electron } = require('playwright-core');

function copyRealProfile() {
  const src = path.join(process.env.APPDATA || '', 'Deck');
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-autochap-'));
  const skip = new Set([
    'Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
    'GrShaderCache', 'ShaderCache', 'Crashpad', 'backups', 'logs', 'blob_storage',
    'Service Worker', 'deck-sync-state.json', 'deck-sync-state.json.bak', 'deck-lan-peer.json'
  ]);
  if (fs.existsSync(src)) {
    for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      try { fs.cpSync(path.join(src, ent.name), path.join(dst, ent.name), { recursive: true, force: true }); } catch (_) {}
    }
  }
  return dst;
}

(async () => {
  const outDir = path.join(process.cwd(), 'test', 'output', 'auto-chapters-ui');
  fs.mkdirSync(outDir, { recursive: true });
  const userData = copyRealProfile();
  let app;
  const pageErrors = [];
  try {
    app = await electron.launch({
      args: [process.cwd(), '--user-data-dir=' + userData],
      env: { ...process.env, DECK_USER_DATA: userData }
    });
    const win = await app.firstWindow();
    await win.setViewportSize({ width: 1440, height: 900 });
    win.on('pageerror', e => pageErrors.push(String(e)));
    await win.waitForLoadState('domcontentloaded');
    await win.waitForTimeout(1500);

    // 1. Verify IPC ytVideoDetails returns auto-generated chapters for Theo's video (vndWIXZtD1A)
    const ipcRes = await win.evaluate(() => window.deck.ytVideoDetails('vndWIXZtD1A'));
    console.log('IPC ytVideoDetails(vndWIXZtD1A):', JSON.stringify({
      ok: ipcRes && ipcRes.ok,
      title: ipcRes && ipcRes.title,
      chaptersCount: ipcRes && Array.isArray(ipcRes.chapters) ? ipcRes.chapters.length : 0,
      first6: ipcRes && Array.isArray(ipcRes.chapters) ? ipcRes.chapters.slice(0, 6) : []
    }));
    if (!ipcRes || !ipcRes.ok || !Array.isArray(ipcRes.chapters) || ipcRes.chapters.length < 10) {
      throw new Error('Expected >=10 auto chapters for vndWIXZtD1A, got ' + JSON.stringify(ipcRes && ipcRes.chapters));
    }
    if (ipcRes.chapters[0].title !== 'Understanding token limits' || ipcRes.chapters[1].t !== 153) {
      throw new Error('Unexpected chapter entries: ' + JSON.stringify(ipcRes.chapters.slice(0, 3)));
    }

    // 2. Load the exact video into Slot 1 and wait for the inline .deck-chapters strip
    await win.fill('#urlInput', 'https://www.youtube.com/watch?v=vndWIXZtD1A');
    await win.press('#urlInput', 'Enter');
    await win.waitForSelector('.screen-frame[data-slot="0"] .deck-chapters button[data-t]', { timeout: 20000 });
    await win.waitForTimeout(1500);

    const stripInfo = await win.evaluate(() => {
      const strip = document.querySelector('.screen-frame[data-slot="0"] .deck-chapters');
      if (!strip) return null;
      const btns = [...strip.querySelectorAll('button[data-t]')].map(b => ({ t: Number(b.dataset.t), text: b.textContent.trim() }));
      return { isAI: !!strip.dataset.ai, vid: strip.dataset.vid, count: btns.length, first6: btns.slice(0, 6) };
    });
    console.log('STRIP_INFO:', JSON.stringify(stripInfo));
    if (!stripInfo || stripInfo.isAI || stripInfo.count < 10) {
      throw new Error('Expected non-AI chapter strip with >=10 chapters, got ' + JSON.stringify(stripInfo));
    }
    await win.screenshot({ path: path.join(outDir, '01-theo-auto-chapters-strip.png') });

    // 3. Open the Chapters browser modal and verify all chapters appear
    await win.click('.screen-frame[data-slot="0"] .deck-chapters .chap-open');
    await win.waitForSelector('#chaptersModal .cp-row', { timeout: 10000 });
    await win.waitForTimeout(1200);
    const modalInfo = await win.evaluate(() => {
      const rows = [...document.querySelectorAll('#chaptersModal .cp-row')];
      const meta = document.querySelector('#chaptersModal .cp-video-meta')?.textContent || '';
      const count = document.querySelector('#chaptersModal .cp-count')?.textContent || '';
      return {
        meta,
        count,
        rowCount: rows.length,
        first6: rows.slice(0, 6).map(r => r.querySelector('.cp-name')?.textContent + ' @ ' + r.querySelector('.cp-preview-time')?.textContent)
      };
    });
    console.log('MODAL_INFO:', JSON.stringify(modalInfo));
    if (!modalInfo || modalInfo.rowCount < 10) {
      throw new Error('Expected >=10 rows in Chapters modal, got ' + JSON.stringify(modalInfo));
    }
    await win.screenshot({ path: path.join(outDir, '02-theo-auto-chapters-modal.png') });

    // 4. Hard reload and re-check chapters survive reload cleanly
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForTimeout(2000);
    const ipcAfterReload = await win.evaluate(() => window.deck.ytVideoDetails('vndWIXZtD1A'));
    if (!ipcAfterReload || !Array.isArray(ipcAfterReload.chapters) || ipcAfterReload.chapters.length < 10) {
      throw new Error('Auto chapters failed after reload');
    }

    if (pageErrors.length) throw new Error('pageErrors: ' + pageErrors.join('; '));
    console.log('AUTO_CHAPTERS_UI_ALL_PASS');
  } finally {
    if (app) try { await app.close(); } catch (_) {}
    fs.rmSync(userData, { recursive: true, force: true });
  }
})();
