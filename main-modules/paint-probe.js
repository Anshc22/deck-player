// Is a region of the window actually painted? Used by the fullscreen guard:
// a slot whose player lost its compositing surface shows only the empty-slot
// colour (#05060a) — every sampled pixel identical. The renderer cannot read
// pixels of cross-origin iframes / webviews; the main process can capture the
// window. Returns the share of sampled pixels equal to `color` (±1).
function register(ipcMain, electron) {
  const { BrowserWindow } = electron;
  ipcMain.handle('deck-paint-probe', async (e, p) => {
    try {
      p = p || {};
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!win || win.isMinimized() || !win.isVisible()) return { ok: false, error: 'window hidden' };
      const rect = { x: Math.max(0, Math.round(+p.x || 0)), y: Math.max(0, Math.round(+p.y || 0)), width: Math.max(8, Math.round(+p.w || 0)), height: Math.max(8, Math.round(+p.h || 0)) };
      const img = await win.webContents.capturePage(rect);
      const { width, height } = img.getSize();
      if (!width || !height) return { ok: false, error: 'empty capture' };
      const bm = img.toBitmap();   // BGRA
      const c = Array.isArray(p.color) ? p.color : [5, 6, 10];
      const nx = 28, ny = 16;
      let hit = 0, tot = 0;
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const x = Math.min(width - 1, Math.floor((i + 0.5) * width / nx)), y = Math.min(height - 1, Math.floor((j + 0.5) * height / ny));
          const k = (y * width + x) * 4;
          tot++;
          if (Math.abs(bm[k + 2] - c[0]) <= 1 && Math.abs(bm[k + 1] - c[1]) <= 1 && Math.abs(bm[k] - c[2]) <= 1) hit++;
        }
      }
      return { ok: true, frac: hit / tot, samples: tot };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err).slice(0, 100) };
    }
  });
}

module.exports = { register };
