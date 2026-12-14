'use strict';
// Small, bounded image fetcher for AI vision context. The renderer cannot fetch
// cross-origin thumbnails (i.ytimg.com, Twitch/Kick CDNs), so the main process
// downloads them and returns a data URL. Capped by size, type and cache age so
// a broken CDN can never stall an AI request.
const { isPublicHostResolved, safePublicFetch, readBoundedBuffer } = require('./link-check');
const MAX_BYTES = 1536 * 1024;
const CACHE_MS = 30 * 60 * 1000;
const CACHE_MAX = 40;
const CACHE_BYTES_MAX = 32 * 1024 * 1024;
const cache = new Map();
let cacheBytes = 0;

function keyOf(value) {
  return String(value || '').slice(0, 2048);
}

async function fetchImage(rawUrl) {
  const url = keyOf(rawUrl);
  let parsed;
  try { parsed = new URL(url); } catch (_) { return { ok: false, error: 'not an http(s) url' }; }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !(await isPublicHostResolved(parsed.hostname))) {
    return { ok: false, error: 'not a public http(s) url' };
  }
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    let res;
    try {
      ({ res } = await safePublicFetch(url, { headers: { 'User-Agent': 'DeckPlayer/1.0', Accept: 'image/*' }, signal: AbortSignal.timeout(8000) }));
    } catch (e) {
      if (e && /blocked|redirect/.test(String(e.message || ''))) return { ok: false, error: 'redirect blocked' };
      throw e;
    }
    if (!res || !res.ok) { try { await res?.body?.cancel?.(); } catch (_) {} return { ok: false, error: 'HTTP ' + (res ? res.status : 'error') }; }
    const type = String(res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (!/^image\/(?:png|jpe?g|gif|webp|avif)$/.test(type)) { try { await res.body?.cancel?.(); } catch (_) {} return { ok: false, error: 'not a supported image' }; }
    const buf = await readBoundedBuffer(res, MAX_BYTES).catch(() => null);
    if (!buf || !buf.length || buf.length > MAX_BYTES) return { ok: false, error: 'image too large' };
    const data = 'data:' + type + ';base64,' + buf.toString('base64');
    const value = { ok: true, data, mime: type, bytes: buf.length };
    if (cache.has(url)) cacheBytes -= cache.get(url).size || 0;
    cache.set(url, { at: Date.now(), value, size: data.length });
    cacheBytes += data.length;
    while (cache.size > CACHE_MAX || cacheBytes > CACHE_BYTES_MAX) {
      const firstKey = cache.keys().next().value;
      if (!firstKey) break;
      cacheBytes -= cache.get(firstKey)?.size || 0;
      cache.delete(firstKey);
    }
    return value;
  } catch (e) {
    const timedOut = /timeout|abort/i.test(String((e && e.name) || ''));
    return { ok: false, error: timedOut ? 'image timeout' : String((e && e.message) || e).slice(0, 120) };
  }
}

module.exports = { fetchImage };
