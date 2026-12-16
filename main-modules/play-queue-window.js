'use strict';
const fs = require('node:fs'), path = require('node:path');
function register({ app, BrowserWindow, ipcMain }, context) {
  let win = null, snapshot = null, saveTimer = null, reason = 'close', collapsed = false, expandedHeight = 420;
  const savedPath = () => path.join(app.getPath('userData'), 'deck-play-queue-window.json');
  const owner = () => {
    const w = context.getWin();
    if (!w || w.isDestroyed()) return null;
    try {
      const wc = w.webContents;
      return wc && !wc.isDestroyed() ? wc : null;
    } catch (_) {
      return null;
    }
  };
  const send = (channel, value) => { const target = owner(); if (target && !target.isDestroyed()) target.send(channel, value); };
  const save = () => {
    clearTimeout(saveTimer);
    if (win && !win.isDestroyed()) {
      try {
        const b = win.getNormalBounds();
        if (collapsed && expandedHeight >= 280) b.height = expandedHeight;
        fs.writeFileSync(savedPath(), JSON.stringify(b));
      } catch (_) {}
    }
  };
  const status = () => ({ ok: true, open: !!win && !win.isDestroyed(), id: win && !win.isDestroyed() ? win.id : null, bounds: win && !win.isDestroyed() ? win.getBounds() : null, collapsed });
  function setCollapsed(on) {
    if (!win || win.isDestroyed()) return { ok: false };
    const next = !!on;
    if (next === collapsed) return { ok: true, collapsed };
    const b = win.getBounds();
    if (next) {
      if (win.isMaximized()) win.unmaximize();
      const b2 = win.getBounds();
      if (b2.height >= 200) expandedHeight = b2.height;
      collapsed = true;
      win.setMinimumSize(280, 64);
      win.setBounds({ x: b2.x, y: b2.y, width: b2.width, height: 74 });
    } else {
      collapsed = false;
      win.setMinimumSize(300, 280);
      win.setBounds({ x: b.x, y: b.y, width: b.width, height: Math.max(280, expandedHeight || 420) });
    }
    return { ok: true, collapsed };
  }
  function close(why = 'close') { if (win && !win.isDestroyed()) { reason = why; win.close(); } return { ok: true }; }
  function open(rect) {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); send('play-queue-window-request'); return status(); }
    let bounds; try { bounds = JSON.parse(fs.readFileSync(savedPath(), 'utf8')); } catch (_) {}
    const parent = context.getWin();
    if (!bounds && parent && !parent.isDestroyed()) {
      const content = parent.getContentBounds(), zoom = parent.webContents.getZoomFactor();
      bounds = { x: Math.round(content.x + (Number(rect?.x) || 40) * zoom), y: Math.round(content.y + (Number(rect?.y) || 60) * zoom), width: 380, height: 420 };
    }
    bounds = context.places.fit(bounds ? { b: bounds } : null) || { width: 380, height: 420 };
    reason = 'close';
    collapsed = false;
    expandedHeight = Math.max(280, Number(bounds?.height) || 420);
    win = new BrowserWindow({
      ...bounds,
      minWidth: 300,
      minHeight: 280,
      title: 'Deck — Media queue',
      icon: context.getIcon?.(),
      frame: false,
      autoHideMenuBar: true,
      backgroundColor: '#1a1f26',
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'play-queue-window-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    const current = win;
    context.places.track('panel:playqueue', current, { kind: 'panel', payload: { panel: 'playqueue' } });
    current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    current.webContents.on('will-navigate', event => event.preventDefault());
    current.once('ready-to-show', () => { if (!current.isDestroyed()) { current.show(); send('play-queue-window-request'); } });
    for (const event of ['move', 'resize']) current.on(event, () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 200); });
    current.on('close', save);
    current.on('closed', () => { clearTimeout(saveTimer); if (win === current) { win = null; send('play-queue-window-closed', { reason }); } });
    current.loadURL(context.origin + '/play-queue-window.html?deckwindow=panel&panel=playqueue');
    return status();
  }
  const mainEvent = event => { const target = owner(); return !!target && event.sender === target; };
  const childEvent = event => win && !win.isDestroyed() && event.sender === win.webContents;
  ipcMain.handle('play-queue-window-open', (event, rect) => mainEvent(event) ? open(rect) : { ok: false, error: 'Only the player window can open Media queue.' });
  ipcMain.handle('play-queue-window-status', event => mainEvent(event) ? status() : { ok: false });
  ipcMain.handle('play-queue-window-state', event => childEvent(event) ? snapshot : null);
  ipcMain.on('play-queue-window-publish', (event, value) => {
    if (!mainEvent(event) || !value || typeof value.token !== 'string') return;
    let payload = value;
    try {
      if (JSON.stringify(payload).length > 2000000) {
        const items = Array.isArray(value.items) ? value.items.slice(0, 800) : [];
        payload = Object.assign({}, value, { items, truncated: true });
        if (JSON.stringify(payload).length > 2000000) {
          payload = Object.assign({}, value, { items: items.slice(0, 300).map(it => Object.assign({}, it, { thumb: '' })), truncated: true });
        }
      }
    } catch (_) { return; }
    snapshot = payload;
    if (win && !win.isDestroyed()) win.webContents.send('play-queue-window-update', snapshot);
  });
  ipcMain.handle('play-queue-window-close', (event, why) => mainEvent(event) || childEvent(event) ? close(why === 'dock' ? 'dock' : 'close') : { ok: false });
  ipcMain.handle('play-queue-window-collapse', (event, on) => childEvent(event) || mainEvent(event) ? setCollapsed(on) : { ok: false });
  ipcMain.on('play-queue-window-action', (event, action) => {
    if (!childEvent(event) || !action || action.token !== snapshot?.token) return;
    if (!['play', 'next', 'prev', 'remove', 'removeMany', 'move', 'clear', 'addCurrent', 'addUrl', 'addMany', 'autoplay'].includes(action.action)) return;
    if (action.action === 'removeMany' && (!Array.isArray(action.ids) || action.ids.length > 2000)) return;
    send('play-queue-window-action', action);
  });
  app.once('before-quit', () => { save(); close(); });
  return { open, close, closeAll: () => close('close'), status };
}
module.exports = { register };
