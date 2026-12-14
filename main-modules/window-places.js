// Multi-monitor memory: where every Deck window (main, PiPs, video wall,
// control deck, pop-out panels) was — bounds, which display, maximized,
// always-on-top — and which of them were open, so they come back after a
// restart (or a reboot) on the same monitor. If that monitor is gone the
// window lands on the nearest one instead of off-screen.
'use strict';
const fs = require('fs');
const path = require('path');
const writes = require('./async-writes');

function create({ app, screen, ipcMain }) {
  writes.attach(app);
  const FILE = () => path.join(app.getPath('userData'), 'deck-window-places.json');
  let state = null;
  const live = new Map();      // key -> BrowserWindow
  const topStates = new WeakMap();
  const onTop = win => topStates.has(win) ? topStates.get(win) : win.isAlwaysOnTop();
  let saveTimer = null;
  let closing = false;
  let watchingDisplays = false;
  const recovering = new Set();

  function load() {
    if (state) return state;
    try { state = JSON.parse(fs.readFileSync(FILE(), 'utf8')) || {}; } catch (_) { state = {}; }
    if (typeof state !== 'object' || Array.isArray(state)) state = {};
    const records = state.wins;
    state.wins = Object.create(null);
    if (records && typeof records === 'object' && !Array.isArray(records)) {
      for (const [key, value] of Object.entries(records)) {
        if (value && typeof value === 'object' && !Array.isArray(value)) state.wins[key] = value;
      }
    }
    if (typeof state.restore !== 'boolean') state.restore = true;
    return state;
  }
  function save(now) {
    clearTimeout(saveTimer);
    const go = () => writes.write(FILE(), JSON.stringify(load(), null, 1)).catch(e => console.warn('[Deck] window places:', e.message));
    if (now) return go(); else saveTimer = setTimeout(go, 500);
  }
  function displays() { try { return screen.getAllDisplays(); } catch (_) { return []; } }
  function displayOf(b) { try { return screen.getDisplayMatching(b); } catch (_) { return null; } }
  function overlap(a, b) {
    const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return Math.max(0, w) * Math.max(0, h);
  }

  // Saved bounds → bounds that are visible now (or null: caller picks a default).
  function fit(rec) {
    if (!rec || !rec.b) return null;
    const ds = displays();
    if (!ds.length) return null;
    const b = rec.b;
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return null;
    let best = null, bestA = 0;
    ds.forEach((d) => { const a = overlap(b, d.workArea); if (a > bestA) { bestA = a; best = d; } });
    // Mostly on a display that exists now: keep as is.
    if (best && bestA >= Math.min(b.width * b.height * 0.4, 160 * 120 * 4)) {
      const wa = best.workArea;
      return { x: Math.max(wa.x, Math.min(b.x, wa.x + wa.width - Math.min(b.width, wa.width))), y: Math.max(wa.y, Math.min(b.y, wa.y + wa.height - Math.min(b.height, wa.height))), width: Math.min(b.width, wa.width), height: Math.min(b.height, wa.height), displayId: best.id };
    }
    // Its display id is still there (resolution / layout changed): same relative spot.
    const same = ds.find(d => rec.disp && d.id === rec.disp.id);
    if (same && rec.disp.bounds) {
      const old = rec.disp.bounds, wa = same.workArea;
      const rx = (b.x - old.x) / Math.max(1, old.width), ry = (b.y - old.y) / Math.max(1, old.height);
      const w = Math.min(b.width, wa.width), h = Math.min(b.height, wa.height);
      return { x: Math.round(wa.x + Math.max(0, Math.min(1 - w / wa.width, rx)) * wa.width), y: Math.round(wa.y + Math.max(0, Math.min(1 - h / wa.height, ry)) * wa.height), width: w, height: h, displayId: same.id };
    }
    // Its display is gone: the primary display, centered.
    const p = screen.getPrimaryDisplay().workArea;
    const w = Math.min(b.width, p.width), h = Math.min(b.height, p.height);
    return { x: p.x + Math.round((p.width - w) / 2), y: p.y + Math.round((p.height - h) / 2), width: w, height: h, displayId: null, moved: true };
  }

  // Showing an existing window must repair its position too: the display can
  // disappear while Deck is hidden in the tray or minimized.
  function recover(key) {
    const win = live.get(key);
    if (closing || !win || win.isDestroyed()) return { ok: false };
    if (recovering.has(key)) return { ok: true, moved: false };
    recovering.add(key);
    try {
      const minimized = win.isMinimized(), maximized = win.isMaximized(), fullscreen = win.isFullScreen();
      const hidden = typeof win.isVisible === 'function' && !win.isVisible();
      const b = (minimized || maximized || fullscreen) && win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
      const rec = load().wins[key] || {};
      const fitted = fit({ b, disp: rec.disp });
      if (!fitted) return { ok: false };
      const bounds = { x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height };
      // Invisible Windows resize borders can add 1-2 logical pixels at mixed
      // DPI. Do not repeatedly resize a safely placed window on show/restore.
      if (Object.keys(bounds).every(k => Math.abs(bounds[k] - b[k]) <= 2)) return { ok: true, moved: false };
      if (minimized) {
        // Windows ignores sizing while minimized. Remember the safe normal
        // rectangle now, and apply it through the restore/focus path instead
        // of bringing a hidden/minimized window forward during a hot-plug.
        rec.b = bounds;
        const d = displayOf(bounds);
        if (d) rec.disp = { id: d.id, bounds: { ...d.bounds }, label: d.label || '' };
        save();
        return { ok: true, moved: false, deferred: true };
      }
      if (fullscreen) win.setFullScreen(false);
      if (maximized) win.unmaximize();
      win.setBounds(bounds);
      if (maximized) win.maximize();
      if (fullscreen) win.setFullScreen(true);
      if (hidden && win.isVisible()) win.hide();
      snapshot(key, win);
      return { ok: true, moved: true };
    } catch (error) { return { ok: false, error: String(error.message || error) }; }
    finally { recovering.delete(key); }
  }
  function focus(key) {
    const win = live.get(key);
    if (!win || win.isDestroyed()) return { ok: false };
    try {
      if (win.isMinimized()) win.restore();
      recover(key);
      win.show(); win.focus();
      return { ok: true };
    } catch (_) { return { ok: false }; }
  }
  const recoverAll = () => { if (!closing) live.forEach((_win, key) => recover(key)); };
  const displayEvents = ['display-added', 'display-removed', 'display-metrics-changed'];
  // Electron's screen is a lazy proxy: even reading screen.on before ready
  // throws. Defer every access to the display watcher until app readiness.
  const watchDisplays = () => {
    if (closing || typeof screen.on !== 'function') return;
    displayEvents.forEach(event => screen.on(event, recoverAll));
    watchingDisplays = true;
  };
  function markClosing() {
    closing = true;
    if (watchingDisplays) displayEvents.forEach(event => screen.removeListener(event, recoverAll));
    save(true);
  }
  if (typeof app.isReady === 'function' && !app.isReady()) app.once('ready', watchDisplays);
  else watchDisplays();
  if (typeof app.on === 'function') app.on('before-quit', markClosing);

  function snapshot(key, win) {
    try {
      if (!win || win.isDestroyed() || win.isMinimized()) return;
      const rec = load().wins[key] || (load().wins[key] = {});
      const max = win.isMaximized() || win.isFullScreen();
      const b = max && win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
      const d = displayOf(win.getBounds());
      rec.b = { x: b.x, y: b.y, width: b.width, height: b.height };
      rec.max = !!max;
      if (d) rec.disp = { id: d.id, bounds: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height }, label: d.label || '' };
      rec.top = onTop(win);
      save();
    } catch (_) {}
  }

  // meta: { kind, payload } — payload is what reopening needs.
  function track(key, win, meta) {
    const st = load();
    const rec = st.wins[key] || (st.wins[key] = {});
    rec.kind = (meta && meta.kind) || rec.kind || 'window';
    if (meta && meta.payload) rec.payload = meta.payload;
    rec.open = true;
    rec.seen = Date.now();
    live.set(key, win);
    ['show', 'restore'].forEach(event => win.on(event, () => recover(key)));
    // Some Windows/Electron versions report a stale getter even after the
    // native change event. The event carries the acknowledged window state.
    win.on('always-on-top-changed', (_event, top) => { topStates.set(win, !!top); snapshot(key, win); });
    let t = null;
    const deb = () => { clearTimeout(t); t = setTimeout(() => snapshot(key, win), 500); };
    ['move', 'resize', 'maximize', 'unmaximize'].forEach((ev) => { try { win.on(ev, deb); } catch (_) {} });
    win.on('closed', () => {
      if (live.get(key) === win) live.delete(key);
      const st2 = load();
      // Ephemeral workspace:<uuid> keys cannot be restored across restarts: prune on close.
      if (key.indexOf('workspace:') === 0) {
        delete st2.wins[key];
      } else {
        const r = st2.wins[key];
        // Closed by the user (not by quitting): it should not come back.
        if (r && !app.isQuitting && !closing) r.open = false;
      }
      save();
    });
    snapshot(key, win);
    save();
  }
  function setPayload(key, payload) { const r = load().wins[key]; if (r) { r.payload = payload; save(); } }
  function get(key) { return load().wins[key] || null; }

  function setTop(key, on) {
    const w = live.get(key);
    if (!w || w.isDestroyed()) return { ok: false, error: 'window not open' };
    const next = typeof on === 'boolean' ? on : !onTop(w);
    try { w.setAlwaysOnTop(next, 'floating'); } catch (_) { try { w.setAlwaysOnTop(next); } catch (__) {} }
    const r = load().wins[key] || (load().wins[key] = {});
    r.top = onTop(w);
    save();
    return { ok: true, key, onTop: r.top };
  }
  function moveToDisplay(key, target) {
    const w = live.get(key);
    if (!w || w.isDestroyed()) return { ok: false, error: 'window not open' };
    const ds = displays();
    if (!ds.length) return { ok: false, error: 'No connected displays detected. Reconnect a display and try again.' };
    const cur = displayOf(w.getBounds());
    const explicit = target && typeof target === 'object';
    const i = explicit ? ds.findIndex(d => String(d.id) === String(target.displayId)) : typeof target === 'number' && Number.isInteger(target) ? target : (Math.max(0, ds.findIndex(d => cur && d.id === cur.id)) + 1) % ds.length;
    if (i < 0 || i >= ds.length) return { ok: false, error: 'That display is no longer connected. Choose a connected display.' };
    if (ds.length === 1 && !explicit && target === undefined) return { ok: false, error: 'Only one display detected' };
    if (cur && cur.id === ds[i].id) return { ok: true, key, display: i, displays: ds.length, unchanged: true };
    const wa = ds[i].workArea, b = w.getNormalBounds ? w.getNormalBounds() : w.getBounds();
    const width = Math.min(b.width, wa.width), height = Math.min(b.height, wa.height);
    const wasMax = w.isMaximized();
    const wasFull = !!w.isFullScreen?.();
    if (wasFull) w.setFullScreen(false);
    if (wasMax) w.unmaximize();
    w.setBounds({ x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2), width, height });
    if (wasMax) w.maximize();
    if (wasFull) w.setFullScreen(true);
    if (w.isMinimized()) w.restore();
    w.focus();
    snapshot(key, w);
    return { ok: true, key, display: i, displays: ds.length };
  }

  function describe() {
    const st = load();
    const ds = displays();
    const primary = (() => { try { return screen.getPrimaryDisplay().id; } catch (_) { return null; } })();
    const idx = (id) => ds.findIndex(d => d.id === id);
    return {
      restore: st.restore,
      displays: ds.map((d, i) => ({ index: i, id: d.id, primary: d.id === primary, w: d.bounds.width, h: d.bounds.height, x: d.bounds.x, y: d.bounds.y, scale: d.scaleFactor, label: d.label || '' })),
      windows: Object.keys(st.wins).map((k) => {
        const r = st.wins[k], w = live.get(k);
        const cur = w && !w.isDestroyed() ? displayOf(w.getBounds()) : null;
        const disp = cur || (r.disp && ds.find(d => d.id === r.disp.id)) || null;
        return { key: k, kind: r.kind, open: !!(w && !w.isDestroyed()), wasOpen: !!r.open, display: disp ? idx(disp.id) : (r.disp ? -1 : null), top: w && !w.isDestroyed() ? onTop(w) : r.top, max: !!r.max, bounds: r.b || null, title:w&&!w.isDestroyed()?w.getTitle():null,content:r.payload?.workspace||r.payload?.url||r.payload?.channel||r.payload?.search||r.payload?.panel||'',payload:r.payload||null };
      })
    };
  }

  // Reopen what was open when Deck last quit. handlers: ipc channel -> fn.
  function restoreOpen(handlers) {
    const st = load();
    if (!st.restore) return [];
    const done = [];
    Object.keys(st.wins).forEach((k, n) => {
      const r = st.wins[k];
      if (!r.open || k === 'main' || live.has(k)) return;
      setTimeout(() => {
        try {
          if (k.indexOf('pip:') === 0 && r.payload && handlers['open-pip-slot']) handlers['open-pip-slot'](null, r.payload);
          else if ((k === 'wall' || k === 'control') && handlers['open-deck-window']) handlers['open-deck-window'](null, { mode: k });
          else if (k.indexOf('panel:') === 0 && handlers['open-panel-window']) handlers['open-panel-window'](null, Object.assign({}, r.payload || {}, { panel: k.slice(6) }));
        } catch (_) {}
      }, 1200 + n * 350);
      done.push(k);
    });
    return done;
  }

  function register(handlers) {
    ipcMain.handle('places-info', () => Object.assign({ ok: true }, describe()));
    ipcMain.handle('places-set', (_e, p) => { if (p && typeof p.restore === 'boolean') { load().restore = p.restore; save(true); } return { ok: true, restore: load().restore }; });
    ipcMain.handle('places-forget', (_e, key) => {
      const st = load();
      if (key) delete st.wins[String(key)]; else Object.keys(st.wins).forEach((k) => { if (!live.has(k)) delete st.wins[k]; });
      save(true);
      return { ok: true };
    });
    ipcMain.handle('window-top', (_e, key, on) => setTop(String(key), typeof on === 'boolean' ? on : undefined));
    ipcMain.handle('window-to-display', (_e, key, target) => moveToDisplay(String(key), target));
    ipcMain.handle('window-focus', (_e, key) => focus(String(key)));
    ipcMain.handle('window-place-close', (_e, key) => { const w = live.get(String(key)); if (!w || w.isDestroyed()) return { ok: false }; try { w.close(); } catch (_) {} return { ok: true }; });
    ipcMain.handle('window-reopen', (_e, key) => {
      const k = String(key), r = load().wins[k];
      if (!r || live.has(k)) return { ok: !!live.has(k) };
      if (k.indexOf('pip:') === 0 && r.payload) return handlers['open-pip-slot'](null, r.payload);
      if (k === 'wall' || k === 'control') return handlers['open-deck-window'](null, { mode: k });
      if (k.indexOf('panel:') === 0) return handlers['open-panel-window'](null, Object.assign({}, r.payload || {}, { panel: k.slice(6) }));
      return { ok: false };
    });
  }

  return { load, save, fit, track, get, recover, focus, setPayload, setTop, moveToDisplay, describe, restoreOpen, register, live, markClosing };
}

module.exports = { create };
