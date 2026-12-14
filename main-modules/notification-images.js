'use strict';

// Native notifications cannot use remote URLs as icons. Decode images here
// so a failed renderer canvas/CORS request still leaves the channel portrait.
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DATA_URL = 500000;
const FETCH_TIMEOUT = 2500;

function create({ nativeImage, fetchImage = globalThis.fetch }) {
  function decode(data, isUrl = false) {
    try {
      const image = isUrl ? nativeImage.createFromDataURL(data) : nativeImage.createFromBuffer(data);
      return image && !image.isEmpty() ? image : null;
    } catch (_) { return null; }
  }

  async function load(value) {
    if (typeof value !== 'string') return null;
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(value)) {
      return value.length < MAX_DATA_URL ? decode(value, true) : null;
    }
    if (value.length > 4096 || !/^https?:\/\//i.test(value)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
    let reader;
    try {
      const response = await fetchImage(value, {
        headers: { 'User-Agent': 'DeckPlayer/1.0' }, signal: controller.signal
      });
      if (!response.ok) return null;
      if (Number(response.headers.get('content-length')) > MAX_BYTES) { controller.abort(); return null; }
      if (!response.body) return null;
      reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        size += chunk.byteLength;
        if (size > MAX_BYTES) { controller.abort(); return null; }
        chunks.push(Buffer.from(chunk));
      }
      return decode(Buffer.concat(chunks, size));
    } catch (_) { return null; }
    finally {
      clearTimeout(timer);
      if (reader) { try { await reader.cancel(); } catch (_) {} }
    }
  }

  async function icon(payload = {}) {
    // A composite contains both the thumbnail and the portrait. When that
    // cannot be made, the portrait takes precedence over a video thumbnail.
    const composite = typeof payload.composite === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(payload.composite)
      && payload.composite.length < MAX_DATA_URL ? decode(payload.composite, true) : null;
    if (composite) return composite;
    const avatar = await load(payload.avatar);
    if (avatar) return avatar.resize({ width: 64, height: 64 });
    const thumb = payload.thumbUrl !== payload.avatar ? await load(payload.thumbUrl) : null;
    return thumb ? thumb.resize({ width: 64, height: 64 }) : null;
  }

  return { icon };
}

module.exports = { create };
