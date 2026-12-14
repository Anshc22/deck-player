'use strict';
// Caption style for embedded players: the renderer's caption style (font,
// size, colours, edge, background, position — the same one native players
// use) is applied to YouTube's own captions inside every YouTube embed frame,
// on every frame load and whenever the style changes.
let css = '';

function isYouTubeEmbed(u) { return /^https:\/\/(www\.)?youtube(-nocookie)?\.com\/embed\//.test(String(u || '')); }
const INJECT = (text) => `(() => {
  try {
    let st = document.getElementById('deckCaptionCss');
    if (!st) { st = document.createElement('style'); st.id = 'deckCaptionCss'; (document.head || document.documentElement).appendChild(st); }
    st.textContent = ${JSON.stringify(text)};
    return true;
  } catch (e) { return false; }
})()`;
function applyToFrame(frame) {
  try {
    if (!frame || !isYouTubeEmbed(frame.url)) return;
    frame.executeJavaScript(INJECT(css)).catch(() => {});
  } catch (_) {}
}
function framesOf(webContents) {
  const out = [];
  for (const wc of webContents.getAllWebContents()) {
    try { (wc.mainFrame ? wc.mainFrame.framesInSubtree : []).forEach(f => out.push(f)); } catch (_) {}
  }
  return out;
}
function register(ipcMain, electron) {
  const { app, webContents, webFrameMain } = electron;
  ipcMain.handle('deck-caption-css', (_e, text) => {
    css = String(text || '').slice(0, 8000);
    framesOf(webContents).forEach(applyToFrame);
    return { ok: true, length: css.length };
  });
  // Test / status: what each YouTube embed frame has applied.
  ipcMain.handle('deck-caption-css-status', async () => {
    const frames = [];
    for (const f of framesOf(webContents)) {
      if (!isYouTubeEmbed(f.url)) continue;
      try { frames.push({ url: f.url.slice(0, 80), css: await f.executeJavaScript("(document.getElementById('deckCaptionCss') || {}).textContent || ''") }); } catch (_) {}
    }
    return { ok: true, css, frames };
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.on('did-frame-finish-load', (_ev, _isMain, pid, rid) => {
      if (!css) return;
      try { applyToFrame(webFrameMain.fromId(pid, rid)); } catch (_) {}
    });
  });
}
module.exports = { register, isYouTubeEmbed };
