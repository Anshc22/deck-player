// Google refuses sign-in ("This browser or app may not be secure") when a
// window disguises itself — e.g. a Chrome user agent over Chromium's client
// hints (Deck's follow/sign-in windows used a fixed Chrome/128 UA). Tested:
// Electron's own, honest user agent passes Google's check; every Chrome /
// Firefox disguise is blocked. So any window or webview whose page goes to
// Google sign-in drops its UA override and shows Electron's default again.
'use strict';

const AUTH_HOST = /^(accounts\.google\.com|accounts\.youtube\.com|accounts\.google\.[a-z.]+)$/i;

function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } }
function isGoogleAuth(url) { return AUTH_HOST.test(hostOf(url)); }

function install(app, honestUa, electronSession) {
  const honest = () => (honestUa && String(honestUa).trim()) || app.userAgentFallback;
  const attachAuthHeaders = (ses) => {
    try {
      if (!ses || !ses.webRequest || ses.__deckGoogleAuthUa) return;
      ses.__deckGoogleAuthUa = true;
      ses.webRequest.onBeforeSendHeaders(
        { urls: ['*://accounts.google.com/*', '*://accounts.youtube.com/*'] },
        (details, callback) => {
          try {
            const ua = honest();
            if (ua && details && details.requestHeaders) {
              const headers = Object.assign({}, details.requestHeaders);
              const uaKey = Object.keys(headers).find(k => String(k).toLowerCase() === 'user-agent');
              if (uaKey) delete headers[uaKey];
              headers['User-Agent'] = ua;
              callback({ requestHeaders: headers });
              return;
            }
          } catch (_) {}
          callback({});
        }
      );
    } catch (_) {}
  };
  const maybeRestoreUa = (wc, u) => {
    try {
      const ua = honest();
      if (ua && isGoogleAuth(u) && wc.getUserAgent() !== ua) wc.setUserAgent(ua);
    } catch (_) {}
  };
  app.on('web-contents-created', (_e, wc) => {
    try {
      wc.on('will-navigate', (_ev, u) => maybeRestoreUa(wc, u));
      wc.on('will-redirect', (details, url) => maybeRestoreUa(wc, (details && details.url) || url));
      wc.on('did-start-navigation', (details, url, _inPlace, isMainFrame) => {
        try {
          const u = (details && details.url) || url;
          const main = details && typeof details.isMainFrame === 'boolean' ? details.isMainFrame : isMainFrame;
          if (main) maybeRestoreUa(wc, u);
        } catch (_) {}
      });
    } catch (_) {}
  });
  if (electronSession) {
    try {
      app.whenReady().then(() => {
        try { attachAuthHeaders(electronSession.fromPartition('persist:web')); } catch (_) {}
      });
      app.on('session-created', (ses) => {
        try {
          if (ses !== electronSession.defaultSession && ses !== electronSession.fromPartition('persist:spotify')) {
            attachAuthHeaders(ses);
          }
        } catch (_) {}
      });
    } catch (_) {}
  }
}

module.exports = { isGoogleAuth, install };
