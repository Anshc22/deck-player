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

function install(app, honestUa) {
  const honest = () => (honestUa && String(honestUa).trim()) || app.userAgentFallback;
  app.on('web-contents-created', (_e, wc) => {
    try {
      wc.on('did-start-navigation', (details, url, _inPlace, isMainFrame) => {
        try {
          const u = (details && details.url) || url;
          const main = details && typeof details.isMainFrame === 'boolean' ? details.isMainFrame : isMainFrame;
          if (main && isGoogleAuth(u) && wc.getUserAgent() !== honest()) wc.setUserAgent(honest());
        } catch (_) {}
      });
    } catch (_) {}
  });
}

module.exports = { isGoogleAuth, install };
