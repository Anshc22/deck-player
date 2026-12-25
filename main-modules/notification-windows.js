'use strict';
const path = require('node:path');

// Electron's native Windows toasts cannot choose a monitor. These small
// app-owned windows use the work area of Deck's display, in logical pixels.
// heights are newest-first: the newest sits on the anchored edge and older
// notices stack away from it.
const PLACEMENTS = ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'bottom-center', 'top-center'];
// A notice that waited this long while Deck was away is stale. Replaying the
// whole backlog the moment Deck regains focus buries the user in old alerts;
// dropping it keeps "New video" pop-ups limited to what is still current.
const PENDING_TTL_MS = 5 * 60 * 1000;
const MAX_VISIBLE = 3;
function placementOf(value) {
  const v = String(value || '');
  return PLACEMENTS.includes(v) ? v : 'bottom-right';
}
function positions(workArea, heights, width = 370, placement = 'bottom-right') {
  const gap = 10, margin = Math.min(16, Math.floor(Math.min(workArea.width, workArea.height) / 10));
  const w = Math.max(1, Math.min(width, workArea.width - margin * 2));
  const [vertical, horizontal] = placementOf(placement).split('-');
  const x = horizontal === 'left' ? workArea.x + margin
    : horizontal === 'center' ? workArea.x + Math.round((workArea.width - w) / 2)
    : workArea.x + workArea.width - margin - w;
  let edge = vertical === 'top' ? workArea.y + margin : workArea.y + workArea.height - margin;
  return heights.map(height => {
    const h = Math.max(1, Math.min(height, workArea.height - margin * 2));
    const y = vertical === 'top' ? edge : edge - h;
    const r = { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
    edge = vertical === 'top' ? r.y + h + gap : r.y - gap;
    return r;
  });
}

function create({ app, BrowserWindow, screen, ipcMain, getMainWindow, getSettings }) {
  const notices = new Map();
  const pending = [];
  const layoutEvents = ['move', 'resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'];
  const displayEvents = ['display-added', 'display-removed', 'display-metrics-changed'];
  let owner = null, listening = false, quitting = false, drainScheduled = false, blurTimer = null;
  // Deck alerts only appear while you are in Deck: the main window is open
  // (not minimized or in the tray) and a Deck window has focus. Clicking a
  // popup focuses the popup itself, which still counts as being in Deck.
  // Anything that arrives meanwhile waits and shows when you return.
  function appFocused() {
    try {
      if (owner.isFocused()) return true;
      const win = typeof BrowserWindow.getFocusedWindow === 'function' ? BrowserWindow.getFocusedWindow() : null;
      return !!win && !win.isDestroyed();
    } catch (_) { return false; }
  }
  function canPresent() {
    if (quitting) return false;
    if (!owner || owner.isDestroyed() || owner.isMinimized() || !owner.isVisible()) return false;
    return appFocused();
  }
  // Focus moves window to window in two steps (blur, then focus), so check a
  // moment later; a click from Deck onto its own popup never hides it.
  function appBlurred() {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => { blurTimer = null; if (!quitting && owner && !canPresent()) suspend(); }, 150);
    blurTimer.unref?.();
  }
  function appFocusChanged() { if (owner && !owner.isDestroyed()) sync(); }
  function pause(entry) {
    clearTimeout(entry.timer);
    entry.timer = null;
    if (entry.expiresAt) entry.remaining = Math.max(1, entry.expiresAt - Date.now());
    entry.expiresAt = 0;
  }
  function suspend() {
    notices.forEach(entry => {
      pause(entry);
      entry.presented = false;
      entry.interacting = false;
      if (!entry.win.isDestroyed()) entry.win.hide();
    });
  }
  // Stacked pop-ups expose one "Close all" control; the count keeps every
  // popup's label in step as notices arrive, expire or are dismissed.
  function countAll() { return notices.size + pending.length; }
  function broadcastCount() {
    const total = countAll();
    notices.forEach(entry => {
      if (!entry.win.isDestroyed()) entry.win.webContents.send('deck-alert-count', total);
    });
  }
  // Dismiss the visible stack and the backlog behind it in one action.
  function closeAll() {
    pending.length = 0;
    [...notices.values()].forEach(close);
    broadcastCount();
  }
  // The queue only exists while Deck is unfocused or the stack is full. Drop
  // entries that have waited past PENDING_TTL_MS before opening anything.
  function dropStalePending() {
    const now = Date.now();
    let dropped = false;
    while (pending.length && now - pending[0].queuedAt >= PENDING_TTL_MS) { pending.shift(); dropped = true; }
    if (dropped) broadcastCount();
  }
  function scheduleDrain() {
    if (drainScheduled || quitting) return;
    drainScheduled = true;
    queueMicrotask(async () => {
      try {
        while (pending.length && canPresent() && notices.size < MAX_VISIBLE) {
          dropStalePending();
          if (!pending.length) break;
          const height = pending[0].data.actions.length ? 180 : 146;
          const used = [...notices.values()].reduce((sum, entry) => sum + entry.height + 10, 16);
          if (notices.size && used + height + 10 > anchorArea().height - 16) break;
          // Load one at a time so a small work area never evicts another
          // deferred notice before the user has had a chance to see it.
          await open(pending.shift());
          broadcastCount();
        }
      } catch (_) {
        // Deferred alerts were already accepted by the dispatcher; never
        // leak an asynchronous rejection or send an unexpected OS fallback.
      } finally { drainScheduled = false; }
    });
  }
  function display() {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) return screen.getDisplayMatching(main.isMinimized() ? main.getNormalBounds() : main.getBounds());
    return screen.getPrimaryDisplay();
  }
  // Keep alerts over Deck when the display is split between Deck and another
  // app. A maximized/full-display Deck still uses the work area (taskbar-safe);
  // a snapped or smaller window anchors the popup to Deck's own bounds.
  function anchorArea() {
    const area = display().workArea;
    try {
      const main = getMainWindow();
      if (main && !main.isDestroyed() && !main.isMinimized() && !main.isFullScreen()) {
        const b = main.getBounds();
        if (b.width > 0 && b.height > 0 && (b.width < area.width * 0.9 || b.height < area.height * 0.9)) {
          return { x: b.x, y: b.y, width: b.width, height: b.height };
        }
      }
    } catch (_) {}
    return area;
  }
  function currentPosition() {
    try { return placementOf(getSettings && getSettings().notifPosition); } catch (_) { return 'bottom-right'; }
  }
  function close(entry) {
    if (!entry) return;
    clearTimeout(entry.timer);
    notices.delete(entry.id);
    if (!entry.win.isDestroyed()) entry.win.destroy();
    broadcastCount();
    scheduleDrain();
  }
  function relayout() {
    if (!canPresent()) { suspend(); return; }
    if (!notices.size) return;
    const area = anchorArea();
    const newest = [...notices.values()].reverse();
    let used = 16;
    // Keep the entire stack on screen even on a small display. Retire the
    // oldest notice first; no invisible windows or unbounded alert queue.
    newest.forEach((entry, i) => {
      if (i >= MAX_VISIBLE || (i > 0 && used + entry.height + 10 > area.height - 16)) close(entry);
      else used += entry.height + 10;
    });
    const active = [...notices.values()].reverse();
    const groups = new Map();
    active.forEach(entry => {
      const p = entry.position || currentPosition();
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(entry);
    });
    groups.forEach((entries, placement) => {
      const bounds = positions(area, entries.map(e => e.height), 370, placement);
      entries.forEach((e, i) => { if (!e.win.isDestroyed()) e.win.setBounds(bounds[i], false); });
    });
  }
  function unbindOwner() {
    if (owner) {
      layoutEvents.forEach(event => owner.removeListener(event, relayout));
      ['minimize', 'hide'].forEach(event => owner.removeListener(event, suspend));
      ['restore', 'show', 'focus'].forEach(event => owner.removeListener(event, sync));
      owner.removeListener('closed', ownerClosed);
    }
    owner = null;
  }
  function ownerClosed() { pending.length = 0; [...notices.values()].forEach(close); unbindOwner(); }
  function sync() {
    if (!canPresent()) { suspend(); return; }
    relayout();
    notices.forEach(present);
    scheduleDrain();
  }
  function bind() {
    const main = getMainWindow();
    if (owner !== main) {
      ownerClosed(); owner = main;
      if (owner && !owner.isDestroyed()) {
        layoutEvents.forEach(event => owner.on(event, relayout));
        ['minimize', 'hide'].forEach(event => owner.on(event, suspend));
        ['restore', 'show', 'focus'].forEach(event => owner.on(event, sync));
        owner.once('closed', ownerClosed);
      }
    }
    if (!listening) {
      listening = true;
      displayEvents.forEach(event => screen.on(event, relayout));
      app.on('browser-window-blur', appBlurred);
      app.on('browser-window-focus', appFocusChanged);
    }
  }
  function duration() {
    let secs = 10;
    try { const v = Number(getSettings && getSettings().notifPopupSecs); if (isFinite(v)) secs = Math.min(120, Math.max(1, v)); } catch (_) {}
    return secs * 1000;
  }
  function resume(entry, reset = false) {
    clearTimeout(entry.timer);
    if (!entry.presented || !canPresent() || entry.interacting) return;
    if (reset || entry.remaining == null) entry.remaining = duration();
    entry.expiresAt = Date.now() + entry.remaining;
    entry.timer = setTimeout(() => { close(entry); relayout(); }, entry.remaining);
    entry.timer.unref?.();
  }
  function present(entry) {
    if (!entry.ready || entry.presented || entry.win.isDestroyed() || !canPresent()) return;
    entry.presented = true;
    entry.win.showInactive();
    resume(entry);
  }
  ipcMain.on('deck-alert-action', (event, command) => {
    const entry = notices.get(event.sender.id);
    // A popup the user can see always answers its own buttons, even while
    // focus is settling between Deck and the popup. Hidden ones never do.
    if (!entry || entry.win.isDestroyed() || event.senderFrame !== entry.win.webContents.mainFrame || !entry.presented || !entry.win.isVisible()) return;
    if (command === 'pause') { entry.interacting = true; pause(entry); return; }
    if (command === 'resume') { entry.interacting = false; resume(entry, true); return; }
    if (command === 'close') { close(entry); relayout(); return; }
    if (command === 'close-all') { closeAll(); return; }
    if (command !== 'open' && !(Number.isInteger(command) && command >= 0 && command < entry.data.actions.length)) return;
    close(entry); relayout();
    if (command === 'open') entry.onOpen(); else entry.onAction(command);
  });
  ipcMain.on('deck-alert-size', (event, height) => {
    const entry = notices.get(event.sender.id);
    if (!entry || entry.win.isDestroyed() || event.senderFrame !== entry.win.webContents.mainFrame || !Number.isFinite(height)) return;
    // Only the isolated local page can size its own notice. Reflow again if
    // moving to a narrow display changes title wrapping.
    const next = Math.max(60, Math.min(300, Math.ceil(height)));
    if (entry.height !== next) { entry.height = next; relayout(); scheduleDrain(); }
  });
  app.on('before-quit', () => {
    quitting = true; pending.length = 0;
    [...notices.values()].forEach(close); unbindOwner();
    displayEvents.forEach(event => screen.removeListener(event, relayout));
    app.removeListener('browser-window-blur', appBlurred);
    app.removeListener('browser-window-focus', appFocusChanged);
    clearTimeout(blurTimer);
  });
  async function open({ data, onOpen, onAction }) {
    let win, entry;
    try {
      const height = data.actions.length ? 180 : 146;
      const position = data.position ? placementOf(data.position) : currentPosition();
      const st = (typeof getSettings === 'function' ? getSettings() : {}) || {};
      const themeName = String(st.theme || '').toLowerCase();
      const lightTheme = /^(day|paper|arctic|snow|cream|linen|ivory|sand|pearl|chalk|light|alabaster|porcelain|frost|mist|cloud|latte|parchment|solarized-light|github-light|catppuccin-latte)/i.test(themeName) || /\blight\b/i.test(themeName);
      win = new BrowserWindow({
        ...positions(anchorArea(), [height], 370, position)[0], show: false, frame: false,
        title: 'Deck notification', backgroundColor: lightTheme ? '#f8f9fc' : '#202231', resizable: false,
        minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true,
        autoHideMenuBar: true,
        webPreferences: { preload: path.join(__dirname, 'notification-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
      });
      entry = { win, id: win.webContents.id, height, position, data, onOpen, onAction, timer: null, expiresAt: 0, remaining: null, ready: false, presented: false, interacting: false };
      notices.set(entry.id, entry);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', event => event.preventDefault());
      win.on('closed', () => { clearTimeout(entry.timer); notices.delete(entry.id); broadcastCount(); relayout(); scheduleDrain(); });
      await win.loadFile(path.join(__dirname, 'notification.html'));
      // A newer alert can intentionally retire this one while it loads.
      // It was handled; do not fall back to an extra Windows toast.
      if (win.isDestroyed() || quitting) return true;
      // The popup paints its own "Close all" from the same snapshot, so it is
      // correct the moment it appears; later changes arrive on deck-alert-count.
      win.webContents.send('deck-alert-data', { ...data, lightTheme, total: countAll() });
      entry.ready = true;
      relayout();
      if (win.isDestroyed()) return true;
      present(entry);
      return true;
    } catch (error) {
      const retired = !!win && win.isDestroyed();
      if (entry) close(entry);
      else if (win && !win.isDestroyed()) win.destroy();
      relayout(); return retired;
    }
  }
  return {
    get count() { return countAll(); },
    closeAll,
    async show(data, onOpen, onAction) {
      if (quitting) return false;
      bind();
      const available = canPresent();
      if (!available) suspend();
      if (!available || pending.length) {
        // Keep only data/callbacks while Deck is away. No hidden renderer per
        // incoming event, no unseen expiry, and no native fallback on defer.
        pending.push({ data, onOpen, onAction, queuedAt: Date.now() });
        while (pending.length + notices.size > 20 && pending.length) pending.shift();
        broadcastCount();
        scheduleDrain();
        return true;
      }
      const shown = await open({ data, onOpen, onAction });
      broadcastCount();
      return shown;
    }
  };
}
module.exports = { create, positions };
