// X (Twitter) feed: the real x.com, signed in with the user's own account,
// in a webview on its own cookie jar (persist:deck-xfeed — kept apart from
// the main session and from cookie containers). Link and photo controls stay
// inside Deck; the page keeps its own session:
//   • x.com / twitter.com navigations and new tabs stay in the webview
//   • Google / Apple sign-in may open its popup (same cookie jar)
//   • every other link goes to the renderer (x-link), which plays what Deck
//     can play and opens the rest in Deck's website view
//   • right-click sends the link under the pointer (x-ctx) for Deck's menu
// IPC: x-feed-resolve-link { url } -> { ok, url }   (t.co → final URL)
//      x-feed-sign-out -> { ok }                     (clears the cookie jar)
'use strict';

const PARTITION = 'persist:deck-xfeed';
const { isPublicHostResolved, pinnedFetch } = require('./fetch-public');
const X_HOST = /^(?:[a-z0-9-]+\.)?(?:x\.com|twitter\.com|twimg\.com)$/i;
const AUTH_HOST = /^(?:accounts\.google\.com|accounts\.google\.[a-z.]+|accounts\.youtube\.com|appleid\.apple\.com|idmsa\.apple\.com)$/i;

function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } }
function isXUrl(url) { return /^https:/i.test(String(url || '')) && X_HOST.test(hostOf(url)); }
function isAuthUrl(url) { return /^https:/i.test(String(url || '')) && AUTH_HOST.test(hostOf(url)); }

function create({ app, ipcMain, session, getMainWindow }) {
  let ses = null;
  const xSession = () => { if (!ses) ses = session.fromPartition(PARTITION); return ses; };
  const isXGuest = (guest) => { try { return !!guest && guest.session === xSession(); } catch (_) { return false; } };
  const send = (guest, ch, d) => {
    try {
      const owner = guest.hostWebContents;
      if (owner && !owner.isDestroyed()) owner.send(ch, d);
      else { const w = getMainWindow(); if (w && !w.isDestroyed()) w.webContents.send(ch, d); }
    } catch (_) {}
  };
  const attached = new WeakSet();

  const cursorPoint = (guest) => {
    try {
      const { BrowserWindow, screen } = require('electron');
      const owner = guest && guest.hostWebContents;
      const win = (owner && !owner.isDestroyed() && BrowserWindow.fromWebContents(owner)) || getMainWindow();
      if (!win || win.isDestroyed()) return null;
      const p = screen.getCursorScreenPoint();
      const b = win.getContentBounds();
      if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return null;
      const hostWc = (owner && !owner.isDestroyed()) ? owner : win.webContents;
      const z = (hostWc && typeof hostWc.getZoomFactor === 'function' ? hostWc.getZoomFactor() : 1) || 1;
      return { x: Math.round((p.x - b.x) / z), y: Math.round((p.y - b.y) / z), absolute: true };
    } catch (_) { return null; }
  };

  function attach(guest) {
    if (!isXGuest(guest)) return false;
    if (attached.has(guest)) return true;
    attached.add(guest);
    // Registered after Deck's generic webview handler, so this one wins.
    guest.setWindowOpenHandler(({ url }) => {
      const u = String(url || '');
      if (isAuthUrl(u)) {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, title: 'Sign in',
          webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true } } };
      }
      if (isXUrl(u)) { try { guest.loadURL(u); } catch (_) {} return { action: 'deny' }; }
      if (/^https?:/i.test(u)) {
        const pt = cursorPoint(guest);
        send(guest, 'x-link', Object.assign({ url: u, guestId: guest.id }, pt || {}));
      }
      return { action: 'deny' };
    });
    guest.on('will-navigate', (e, url) => {
      const u = String(url || '');
      if (isXUrl(u) || isAuthUrl(u) || !/^https?:/i.test(u)) return;
      e.preventDefault();
      const pt = cursorPoint(guest);
      send(guest, 'x-link', Object.assign({ url: u, guestId: guest.id }, pt || {}));
    });
    guest.on('context-menu', (_e, p) => {
      try {
        const pt = cursorPoint(guest);
        send(guest, 'x-ctx', { guestId: guest.id, x: pt ? pt.x : p.x, y: pt ? pt.y : p.y, absolute: !!pt, link: String(p.linkURL || ''), linkText: String(p.linkText || '').slice(0, 200),
          src: String(p.srcURL || ''), media: String(p.mediaType || ''), page: String(p.pageURL || ''), selection: String(p.selectionText || '').slice(0, 500) });
      } catch (_) {}
    });
    return true;
  }
  // The main shell attaches after its generic media handlers. Detached feed
  // windows need the same navigation/context behavior, sent to their owner.
  if (app) app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (_e, prefs, params) => {
      if (params.partition !== PARTITION) return;
      prefs.preload = require('node:path').join(__dirname, 'x-feed-preload.js');
      prefs.nodeIntegration = false;
      prefs.contextIsolation = true;
      prefs.sandbox = true;
    });
    contents.on('did-attach-webview', (_e, guest) => {
      const main = getMainWindow();
      if (!main || contents !== main.webContents) attach(guest);
    });
  });

  const isDeckSender = (event) => {
    try {
      const s = event && event.sender;
      if (!s) return false;
      if (isXGuest(s)) return false;
      if (typeof s.getType === 'function' && s.getType() === 'webview') return false;
      return true;
    } catch (_) { return false; }
  };

  ipcMain.handle('x-feed-resolve-link', async (event, p) => {
    if (!isDeckSender(event)) return { ok: false, error: 'Unauthorized sender' };
    try {
      const url = String((p && p.url) || '');
      if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'not a link' };
      if (!/^t\.co$/i.test(hostOf(url))) return { ok: true, url };
      const sig = AbortSignal.timeout(8000);
      let cur = new URL(url);
      let res = null;
      let finalUrl = cur.href;
      for (let hop = 0; hop < 5; hop++) {
        let r;
        try {
          r = await pinnedFetch(cur.href, { signal: sig });
        } catch (e) {
          if (e && /blocked|redirect/.test(String(e.message || ''))) return { ok: false, error: 'redirect blocked' };
          throw e;
        }
        const loc = r.headers && r.headers.get('location');
        if ([301, 302, 303, 307, 308].includes(r.status) && loc) {
          try { await r.body?.cancel?.(); } catch (_) {}
          const next = new URL(loc, cur.href);
          if (!/^https?:$/i.test(next.protocol) || !(await isPublicHostResolved(next.hostname))) {
            return { ok: false, error: 'redirect blocked' };
          }
          if (!/^t\.co$/i.test(next.hostname)) return { ok: true, url: next.href };
          cur = next;
          finalUrl = cur.href;
          continue;
        }
        res = r;
        finalUrl = cur.href;
        break;
      }
      if (!res) return { ok: false, error: 'redirect blocked' };
      if (!/^t\.co$/i.test(hostOf(finalUrl))) {
        try { await res.body?.cancel?.(); } catch (_) {}
        return { ok: true, url: finalUrl };
      }
      // t.co can respond 200 with a meta-refresh or location.replace() HTML interstitial.
      let html = '';
      try {
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const chunks = [];
          let total = 0;
          while (total < 8192) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(Buffer.from(value));
            total += value.byteLength;
          }
          try { await reader.cancel(); } catch (_) {}
          html = Buffer.concat(chunks).toString('utf8');
        } else {
          html = (await res.text()).slice(0, 8192);
        }
      } catch (_) {}
      const m = html.match(/URL=(https?:\/\/[^"'\s>]+)/i) || html.match(/location\.replace\(\s*["'](https?:\/\/[^"']+)["']\s*\)/i);
      if (m && m[1]) {
        const target = m[1].replace(/\\\/+/g, '/').replace(/&amp;|&#38;/gi, '&').replace(/&#x2f;/gi, '/');
        const next = new URL(target, finalUrl);
        if (/^https?:$/i.test(next.protocol) && await isPublicHostResolved(next.hostname)) return { ok: true, url: next.href };
      }
      return { ok: true, url: finalUrl };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  // Signed in = X's session cookie is in this jar (reading the page is
  // unreliable: X's markup changes, and signed-out pages vary).
  async function signedIn() {
    try {
      const list = await xSession().cookies.get({ name: 'auth_token' });
      return list.some(c => /(^|\.)(x|twitter)\.com$/i.test(String(c.domain || '').replace(/^\./, '')) && c.value);
    } catch (_) { return false; }
  }
  ipcMain.handle('x-feed-status', async (event) => isDeckSender(event) ? { ok: true, signedIn: await signedIn() } : { ok: false, error: 'Unauthorized sender' });
  // X's sign-in page in a normal-sized window on the same cookie jar (the
  // chat panel is too narrow for X's sign-in dialog). Closes by itself once
  // the session cookie lands; resolves with the final state either way.
  let loginWin = null;
  ipcMain.handle('x-feed-login', async (event) => {
    if (!isDeckSender(event)) return { ok: false, error: 'Unauthorized sender' };
    try {
      if (loginWin && !loginWin.isDestroyed()) { loginWin.focus(); return { ok: true, pending: true }; }
      if (await signedIn()) return { ok: true, signedIn: true };
      const { BrowserWindow } = require('electron');
      const parent = getMainWindow();
      loginWin = new BrowserWindow({
        width: 560, height: 780, title: 'Sign in to X', autoHideMenuBar: true, show: false,
        parent: parent && !parent.isDestroyed() ? parent : undefined,
        webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true }
      });
      const win = loginWin;
      win.webContents.setWindowOpenHandler(({ url }) => (isAuthUrl(url)
        ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true } } }
        : { action: 'deny' }));
      win.webContents.on('will-navigate', (ev, url) => { if (!isAuthUrl(url)) ev.preventDefault(); });
      win.once('ready-to-show', () => { try { win.show(); } catch (_) {} });
      return await new Promise((resolve) => {
        let done = false;
        const finish = async () => {
          if (done) return;
          done = true;
          try { xSession().cookies.removeListener('changed', onCookie); } catch (_) {}
          const ok = await signedIn();
          try { if (!win.isDestroyed()) win.close(); } catch (_) {}
          loginWin = null;
          resolve({ ok: true, signedIn: ok });
        };
        const onCookie = (_e, cookie, _cause, removed) => {
          try {
            const dom = String((cookie && cookie.domain) || '').toLowerCase().replace(/^\./, '');
            const isXDom = dom === 'x.com' || dom.endsWith('.x.com') || dom === 'twitter.com' || dom.endsWith('.twitter.com');
            if (!removed && cookie && cookie.name === 'auth_token' && cookie.value && isXDom) setTimeout(finish, 1200);
          } catch (_) {}
        };
        xSession().cookies.on('changed', onCookie);
        win.on('closed', () => { finish(); });
        win.loadURL('https://x.com/i/flow/login').catch(() => {});
      });
    } catch (e) { loginWin = null; return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  ipcMain.handle('x-feed-sign-out', async (event) => {
    if (!isDeckSender(event)) return { ok: false, error: 'Deck window required' };
    try {
      await xSession().clearStorageData();
      try { await xSession().clearCache(); } catch (_) {}
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });

  function closeAll() {
    try { if (loginWin && !loginWin.isDestroyed()) loginWin.close(); } catch (_) {}
    loginWin = null;
  }

  return { PARTITION, attach, isXGuest, closeAll, close: closeAll };
}

module.exports = { create, isXUrl, isAuthUrl, PARTITION };
