// Reddit + Bluesky feeds: the real sites, signed in with the user's own
// accounts, in webviews on their own cookie jars (persist:deck-reddit /
// persist:deck-bsky — kept apart from the main session). Same contract as
// the X feed (main-modules/x-feed.js):
//   • same-site navigations and new tabs stay in the webview
//   • Google/Apple sign-in may open its popup (same cookie jar)
//   • every other link goes to the renderer (social-link)
//   • right-click sends the link under the pointer (social-ctx)
// IPC: social-feed-status {site} -> { ok, signedIn: true|false|null }
//      social-feed-login {site}  -> opens the site login on the same jar
//      social-feed-sign-out {site} -> clears that site's jar
'use strict';

const SITES = {
  reddit: {
    label: 'Reddit', partition: 'persist:deck-reddit',
    hosts: /^(?:[a-z0-9-]+\.)?(?:reddit\.com|redd\.it)$/i,
    loginUrl: 'https://www.reddit.com/login/',
    cookieName: 'reddit_session', cookieDomains: ['reddit.com']
  },
  bluesky: {
    label: 'Bluesky', partition: 'persist:deck-bsky',
    hosts: /^(?:[a-z0-9-]+\.)?bsky\.app$/i,
    loginUrl: 'https://bsky.app/login',
    cookieName: null, cookieDomains: []
  }
};
const AUTH_HOST = /^(?:accounts\.google\.com|accounts\.google\.[a-z.]+|accounts\.youtube\.com|appleid\.apple\.com|idmsa\.apple\.com)$/i;

function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } }
function siteUrl(key, url) { const s = SITES[key]; return !!s && /^https:/i.test(String(url || '')) && s.hosts.test(hostOf(url)); }
function isAuthUrl(url) { return /^https:/i.test(String(url || '')) && AUTH_HOST.test(hostOf(url)); }

function create({ app, ipcMain, session, getMainWindow }) {
  const sessions = {};
  const siteSession = (key) => { if (!sessions[key]) sessions[key] = session.fromPartition(SITES[key].partition); return sessions[key]; };
  const siteOfGuest = (guest) => {
    try {
      if (!guest) return null;
      for (const key of Object.keys(SITES)) if (guest.session === siteSession(key)) return key;
    } catch (_) {}
    return null;
  };
  const isSocialGuest = (guest) => !!siteOfGuest(guest);
  const send = (guest, ch, d) => {
    try {
      const owner = guest.hostWebContents;
      if (owner && !owner.isDestroyed()) owner.send(ch, d);
      else { const w = getMainWindow(); if (w && !w.isDestroyed()) w.webContents.send(ch, d); }
    } catch (_) {}
  };
  const attached = new WeakSet();
  const bskyGuests = new Set();
  let bskySignedIn = false;

  async function evalBskySignedIn(wc) {
    try {
      if (!wc || wc.isDestroyed()) return false;
      const hit = await wc.executeJavaScript(`(() => {
        try {
          const hasJwt = (a) => a && typeof a === 'object' && typeof a.accessJwt === 'string' && a.accessJwt.trim().length > 10;
          const hasDid = (a) => a && typeof a === 'object' && typeof a.did === 'string' && a.did.startsWith('did:');
          const checkBskyStorage = (o) => {
            if (!o || typeof o !== 'object') return false;
            const sess = o.session && typeof o.session === 'object' ? o.session : o;
            const cur = sess.currentAccount;
            if (cur && typeof cur === 'object' && (hasJwt(cur) || hasDid(cur))) return true;
            if (Array.isArray(sess.accounts) && sess.accounts.some(hasJwt)) return true;
            return hasJwt(o) && hasDid(o);
          };
          const raw = localStorage.getItem('BSKY_STORAGE');
          if (raw) {
            try { if (checkBskyStorage(JSON.parse(raw))) return true; } catch (_) {}
          }
          const checkAny = (o, depth) => {
            if (!o || typeof o !== 'object' || depth > 4) return false;
            if (hasJwt(o) && hasDid(o)) return true;
            if (Array.isArray(o)) return o.some(item => checkAny(item, depth + 1));
            return Object.values(o).some(v => v && typeof v === 'object' && checkAny(v, depth + 1));
          };
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || k === 'BSKY_STORAGE' || !/bsky|session|auth/i.test(k)) continue;
            const v = localStorage.getItem(k);
            if (!v || v.indexOf('accessJwt') === -1 || v.indexOf('did:') === -1) continue;
            try { if (checkAny(JSON.parse(v), 0)) return true; } catch (_) {}
          }
          return false;
        } catch (_) { return false; }
      })()`, true);
      return hit === true;
    } catch (_) { return false; }
  }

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
    const key = siteOfGuest(guest);
    if (!key) return false;
    if (attached.has(guest)) return true;
    attached.add(guest);
    if (key === 'bluesky') {
      bskyGuests.add(guest);
      guest.once('destroyed', () => { bskyGuests.delete(guest); });
    }
    const site = SITES[key];
    guest.setWindowOpenHandler(({ url }) => {
      const u = String(url || '');
      if (isAuthUrl(u)) {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, title: 'Sign in',
          webPreferences: { partition: site.partition, contextIsolation: true, nodeIntegration: false, sandbox: true } } };
      }
      if (siteUrl(key, u)) { try { guest.loadURL(u); } catch (_) {} return { action: 'deny' }; }
      if (/^https?:/i.test(u)) {
        const pt = cursorPoint(guest);
        send(guest, 'social-link', Object.assign({ site: key, url: u, guestId: guest.id }, pt || {}));
      }
      return { action: 'deny' };
    });
    guest.on('will-navigate', (e, url) => {
      const u = String(url || '');
      if (siteUrl(key, u) || isAuthUrl(u) || !/^https?:/i.test(u)) return;
      e.preventDefault();
      const pt = cursorPoint(guest);
      send(guest, 'social-link', Object.assign({ site: key, url: u, guestId: guest.id }, pt || {}));
    });
    guest.on('context-menu', (_e, p) => {
      try {
        const pt = cursorPoint(guest);
        send(guest, 'social-ctx', { site: key, guestId: guest.id, x: pt ? pt.x : p.x, y: pt ? pt.y : p.y, absolute: !!pt, link: String(p.linkURL || ''), linkText: String(p.linkText || '').slice(0, 200),
          src: String(p.srcURL || ''), media: String(p.mediaType || ''), page: String(p.pageURL || ''), selection: String(p.selectionText || '').slice(0, 500) });
      } catch (_) {}
    });
    return true;
  }
  if (app) app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (_e, prefs, params) => {
      if (!Object.values(SITES).some(s => s.partition === params.partition)) return;
      prefs.preload = require('node:path').join(__dirname, 'social-feed-preload.js');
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
      if (isSocialGuest(s)) return false;
      if (typeof s.getType === 'function' && s.getType() === 'webview') return false;
      return true;
    } catch (_) { return false; }
  };

  async function signedIn(key) {
    const site = SITES[key];
    if (!site) return null;
    try {
      if (site.cookieName) {
        const list = await siteSession(key).cookies.get({ name: site.cookieName });
        return list.some(c => site.cookieDomains.some(d => String(c.domain || '').replace(/^\./, '').toLowerCase().endsWith(d)) && c.value);
      }
      if (key === 'bluesky') {
        for (const wc of Array.from(bskyGuests)) {
          if (!wc || wc.isDestroyed()) { bskyGuests.delete(wc); continue; }
          const live = await evalBskySignedIn(wc);
          bskySignedIn = live;
          return live;
        }
        return bskySignedIn === true;
      }
    } catch (_) { return false; }
    return false;
  }
  ipcMain.handle('social-feed-status', async (event, p) => {
    if (!isDeckSender(event)) return { ok: false, error: 'Unauthorized sender' };
    const key = String((p && p.site) || '');
    return SITES[key] ? { ok: true, signedIn: await signedIn(key) } : { ok: false, error: 'Unknown site' };
  });

  const loginWins = {};
  ipcMain.handle('social-feed-login', async (event, p) => {
    if (!isDeckSender(event)) return { ok: false, error: 'Unauthorized sender' };
    const key = String((p && p.site) || '');
    const site = SITES[key];
    if (!site) return { ok: false, error: 'Unknown site' };
    try {
      if (loginWins[key] && !loginWins[key].isDestroyed()) { loginWins[key].focus(); return { ok: true, pending: true }; }
      if ((await signedIn(key)) === true) return { ok: true, signedIn: true };
      const { BrowserWindow } = require('electron');
      const parent = getMainWindow();
      const win = new BrowserWindow({
        width: 560, height: 780, title: 'Sign in to ' + site.label, autoHideMenuBar: true, show: false,
        parent: parent && !parent.isDestroyed() ? parent : undefined,
        webPreferences: { partition: site.partition, contextIsolation: true, nodeIntegration: false, sandbox: true }
      });
      loginWins[key] = win;
      win.webContents.setWindowOpenHandler(({ url }) => (isAuthUrl(url) || siteUrl(key, url)
        ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { partition: site.partition, contextIsolation: true, nodeIntegration: false, sandbox: true } } }
        : { action: 'deny' }));
      win.once('ready-to-show', () => { try { win.show(); } catch (_) {} });
      return await new Promise((resolve) => {
        let done = false;
        const finish = async (overrideSignedIn) => {
          if (done) return;
          done = true;
          clearInterval(poll);
          try { siteSession(key).cookies.removeListener('changed', onCookie); } catch (_) {}
          try { loginWins[key] = null; } catch (_) {}
          let ok;
          if (typeof overrideSignedIn === 'boolean') {
            ok = overrideSignedIn;
            if (key === 'bluesky') bskySignedIn = ok;
          } else if (key === 'bluesky') {
            if (!win.isDestroyed()) {
              const live = await evalBskySignedIn(win.webContents);
              if (live) bskySignedIn = true;
            }
            ok = bskySignedIn === true;
          } else {
            ok = (await signedIn(key)) === true;
          }
          try { if (!win.isDestroyed()) win.close(); } catch (_) {}
          resolve({ ok: true, signedIn: ok });
        };
        const onCookie = (_e, cookie, _cause, removed) => {
          try {
            if (removed || !cookie || cookie.name !== site.cookieName || !cookie.value) return;
            const dom = String(cookie.domain || '').toLowerCase().replace(/^\./, '');
            if (site.cookieDomains.some(d => dom === d || dom.endsWith('.' + d))) setTimeout(() => finish(), 1200);
          } catch (_) {}
        };
        if (site.cookieName) { try { siteSession(key).cookies.on('changed', onCookie); } catch (_) {} }
        const checkBskyLogin = async () => {
          if (done || win.isDestroyed()) return;
          const hit = await evalBskySignedIn(win.webContents);
          if (hit) {
            bskySignedIn = true;
            finish(true);
          }
        };
        if (key === 'bluesky') {
          win.webContents.on('did-navigate', () => { checkBskyLogin(); });
          win.webContents.on('did-navigate-in-page', () => { checkBskyLogin(); });
        }
        const poll = setInterval(async () => {
          if (done) { clearInterval(poll); return; }
          if (site.cookieName) { if ((await signedIn(key)) === true) { finish(true); } return; }
          if (key === 'bluesky') { await checkBskyLogin(); }
        }, 2000);
        win.on('closed', () => {
          clearInterval(poll);
          finish(key === 'bluesky' ? (bskySignedIn === true) : undefined);
        });
        win.loadURL(site.loginUrl).catch(() => {});
      });
    } catch (e) { loginWins[key] = null; return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  ipcMain.handle('social-feed-sign-out', async (event, p) => {
    if (!isDeckSender(event)) return { ok: false, error: 'Unauthorized sender' };
    const key = String((p && p.site) || '');
    if (!SITES[key]) return { ok: false, error: 'Unknown site' };
    try {
      await siteSession(key).clearStorageData();
      try { await siteSession(key).clearCache(); } catch (_) {}
      if (key === 'bluesky') bskySignedIn = false;
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });

  function closeAll() {
    for (const key of Object.keys(loginWins)) {
      try { if (loginWins[key] && !loginWins[key].isDestroyed()) loginWins[key].close(); } catch (_) {}
      loginWins[key] = null;
    }
  }

  return { attach, isSocialGuest, siteOfGuest, closeAll, close: closeAll };
}

module.exports = { create, SITES, siteUrl, isAuthUrl };
