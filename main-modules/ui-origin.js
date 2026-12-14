'use strict';

// Chromium keys localStorage and IndexedDB by origin. Keep the renderer at
// its original address even when another process occupies the HTTP port.
// DECK_UI_PORT exists for QA runs beside a running copy of Deck (it changes
// the origin, so a test profile never shares storage with a real one).
const PORT = /^\d{2,5}$/.test(String(process.env.DECK_UI_PORT || '')) ? +process.env.DECK_UI_PORT : 19234;
const ORIGIN = 'http://127.0.0.1:' + PORT;
function isUIURL(value) {
  try { return new URL(value).origin === ORIGIN; } catch (_) { return false; }
}
function install({ session }, getPort) {
  // PiP shares Spotify's persistent session so signed-in Spotify media can
  // continue there. Register on that session as well as the main UI's session.
  for (const ses of [session.defaultSession, session.fromPartition('persist:spotify')]) {
    ses.protocol.handle('http', request => {
      if (!isUIURL(request.url)) {
        return ses.fetch(request, { bypassCustomProtocolHandlers: true });
      }
      const target = new URL(request.url);
      target.port = String(getPort());
      // Blink revalidates from its memory cache (If-None-Match); a 304 passed
      // back through ses.fetch fails the load (net::ERR_FAILED). This path is
      // never cached anyway, so always ask for the full response.
      const headers = new Headers(request.headers);
      ['if-none-match', 'if-modified-since'].forEach(h => headers.delete(h));
      return ses.fetch(new Request(target.href, { method: request.method, headers, body: request.body, duplex: request.body ? 'half' : undefined, redirect: 'manual' }), { bypassCustomProtocolHandlers: true });
    });
  }
}
module.exports = { ORIGIN, PORT, isUIURL, install };
