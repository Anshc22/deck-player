// Chat pop-outs: one window per slot (keyed), showing the platform's own
// popout chat (Twitch / Kick / YouTube — signed in with Deck's session, so you
// can type there). Each window gets a small "On top" pin in its corner; the
// pin navigates to deck-popout://ontop, which the main process intercepts to
// toggle always-on-top — no preload or IPC needed inside the chat page.
const wins = new Map();   // key -> BrowserWindow

const PIN_JS = (onTop, accent) => `(() => {
  try {
    let b = document.getElementById('deck-pin');
    if (!b) {
      b = document.createElement('a');
      b.id = 'deck-pin';
      b.href = 'deck-popout://ontop';
      b.title = 'Keep this chat above other windows (Deck)';
      b.style.cssText = 'position:fixed;top:6px;right:8px;z-index:2147483647;font:600 11px system-ui,sans-serif;padding:3px 9px;border-radius:999px;text-decoration:none;backdrop-filter:blur(4px);cursor:pointer';
      (document.body || document.documentElement).appendChild(b);
    }
    b.textContent = ${onTop ? "'● On top'" : "'○ On top'"};
    b.style.color = ${onTop ? JSON.stringify(accent) : "'#c9ccd2'"};
    b.style.background = 'rgba(0,0,0,.55)';
    b.style.border = '1px solid ' + ${onTop ? JSON.stringify(accent) : "'rgba(200,200,200,.35)'"};
    return true;
  } catch (e) { return false; }
})()`;

function register(ipcMain, electron) {
  const { BrowserWindow, shell } = electron;
  const pin = (win) => {
    try { win.webContents.executeJavaScript(PIN_JS(win.isAlwaysOnTop(), (win._deckP && win._deckP.accent) || '#ffb64a')).catch(() => {}); } catch (_) {}
  };
  ipcMain.handle('chat-popout', async (_e, p) => {
    p = p || {};
    const src = String(p.src || '');
    if (!/^https:\/\/(www\.twitch\.tv|kick\.com|www\.youtube\.com)\//.test(src)) return { ok: false, error: 'This chat cannot be popped out.' };
    const key = String(p.key || src);
    let win = wins.get(key);
    if (win && !win.isDestroyed()) {
      if (typeof p.onTop === 'boolean') win.setAlwaysOnTop(p.onTop, 'floating');
      win._deckP = p;
      if (win.webContents.getURL() !== src) win.loadURL(src); else pin(win);
      win.setTitle(p.title || 'Deck Chat');
      win.show(); win.focus();
      return { ok: true, reused: true, onTop: win.isAlwaysOnTop() };
    }
    win = new BrowserWindow({
      width: 380, height: 680, minWidth: 260, minHeight: 300, title: p.title || 'Deck Chat',
      backgroundColor: p.bg || '#0b0d11', autoHideMenuBar: true, alwaysOnTop: !!p.onTop,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    if (p.onTop) win.setAlwaysOnTop(true, 'floating');
    win._deckP = p;
    wins.set(key, win);
    // Counted like every other Deck-owned window: while a popout holds OS
    // focus the main window must not treat itself as backgrounded (its
    // streams would pause, then resume — a visible "refresh" of every slot).
    try { if (typeof module.exports.onWindow === 'function') module.exports.onWindow(win); } catch (_) {}
    win.on('closed', () => { if (wins.get(key) === win) wins.delete(key); });
    win.on('page-title-updated', (ev) => { ev.preventDefault(); });
    win.webContents.on('will-navigate', (ev, url) => {
      if (String(url).indexOf('deck-popout://') !== 0) return;
      ev.preventDefault();
      win.setAlwaysOnTop(!win.isAlwaysOnTop(), 'floating');
      pin(win);
    });
    win.webContents.on('did-finish-load', () => pin(win));
    win.webContents.on('did-navigate-in-page', () => setTimeout(() => pin(win), 300));
    // Links inside the chat open in the system browser; sign-in stays here.
    win.webContents.setWindowOpenHandler(({ url }) => {
      const u = String(url || '');
      if (/accounts\.google\.com|youtube\.com\/signin|twitch\.tv\/login|kick\.com\/login/i.test(u)) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true } };
      if (/^https?:\/\//i.test(u)) { try { shell.openExternal(u).catch(() => {}); } catch (_) {} }
      return { action: 'deny' };
    });
    win.loadURL(src);
    return { ok: true, onTop: win.isAlwaysOnTop() };
  });
  ipcMain.handle('chat-popout-list', () => Array.from(wins.entries()).filter(([, w]) => !w.isDestroyed()).map(([key, w]) => ({ key, onTop: w.isAlwaysOnTop(), title: w.getTitle(), url: w.webContents.getURL() })));
  ipcMain.handle('chat-popout-top', (_e, key, on) => {
    const w = wins.get(String(key));
    if (!w || w.isDestroyed()) return { ok: false };
    w.setAlwaysOnTop(typeof on === 'boolean' ? on : !w.isAlwaysOnTop(), 'floating');
    pin(w);
    return { ok: true, onTop: w.isAlwaysOnTop() };
  });
  ipcMain.handle('chat-popout-close', (_e, key) => {
    const ks = key ? [String(key)] : Array.from(wins.keys());
    ks.forEach(k => { const w = wins.get(k); if (w && !w.isDestroyed()) w.close(); });
    return { ok: true };
  });
  function closeAll() {
    try { Array.from(wins.values()).forEach(w => { try { if (w && !w.isDestroyed()) w.close(); } catch (_) {} }); } catch (_) {}
    try { wins.clear(); } catch (_) {}
  }
}

module.exports = { register, onWindow: null, closeAll };
