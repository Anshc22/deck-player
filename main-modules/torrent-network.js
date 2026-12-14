'use strict';
// Electron fetch rejects manual redirects instead of returning their response.
// Use ClientRequest to expose the Location header without following it. Callers
// validate every hop; Chromium still supplies this site's cookies and proxy.
function fetchSession(net, session, url, options = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const signal = options.signal;
    if (signal?.aborted) { reject(signal.reason || new DOMException('Aborted', 'AbortError')); return; }
    const request = net.request({ url, session, redirect: 'manual', useSessionCookies: true, credentials: options.credentials || 'include' });
    const cleanup = () => signal?.removeEventListener('abort', abort);
    const abort = () => { request.abort(); if (!settled) { settled = true; cleanup(); reject(signal.reason || new DOMException('Aborted', 'AbortError')); } };
    signal?.addEventListener('abort', abort, { once: true });
    for (const [name, value] of Object.entries(options.headers || {})) request.setHeader(name, String(value));
    request.on('redirect', (status, _method, location, responseHeaders) => {
      if (settled) return;
      try {
        const headers = new Headers();
        for (const [name, value] of Object.entries(responseHeaders || {})) headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
        headers.set('location', String(location || ''));
        const res = new Response(null, { status, headers });
        settled = true; cleanup();
        resolve(res);
      } catch (err) {
        settled = true; cleanup();
        reject(err);
      }
      try { request.abort(); } catch (_) {}
    });
    request.on('error', error => { cleanup(); if (!settled) { settled = true; reject(error); } });
    request.on('response', incoming => {
      if (settled) return;
      try {
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers || {})) headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
        let ended = false;
        const body = new ReadableStream({
          start(controller) {
            incoming.on('data', chunk => { if (!ended) controller.enqueue(new Uint8Array(chunk)); });
            incoming.on('end', () => { cleanup(); if (!ended) { ended = true; controller.close(); } });
            incoming.on('error', error => { cleanup(); if (!ended) { ended = true; controller.error(error); } });
            incoming.on('aborted', () => { cleanup(); if (!ended) { ended = true; controller.error(signal?.reason || new DOMException('Aborted', 'AbortError')); } });
          },
          cancel() { ended = true; cleanup(); request.abort(); }
        });
        const empty = [204, 205, 304].includes(incoming.statusCode);
        const res = new Response(empty ? null : body, { status: incoming.statusCode, headers });
        settled = true;
        resolve(res);
      } catch (err) {
        settled = true; cleanup();
        try { request.abort(); } catch (_) {}
        reject(err);
      }
    });
    request.end();
  });
}
module.exports = { fetchSession };
