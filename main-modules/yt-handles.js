// YouTube channel id (UC…) → @handle, without an API key.
//
// YouTube can rate-limit /channel/UC… pages for a network (the "sorry" page,
// HTTP 429) while @handle pages keep answering. Every favourite saved as a
// /channel/ URL then reads as "unknown": no live badges, no uploads. Page
// fetches go to the @handle form instead.
//
// The handle comes from two small requests that are not throttled with the
// channel pages: the uploads RSS feed (newest video id), then oEmbed for that
// video (author_url = https://www.youtube.com/@handle). Kept on disk: a
// channel's handle rarely changes.
'use strict';

const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
const UC_RE = /^UC[A-Za-z0-9_-]{22}$/;
const MISS_RETRY_MS = 6 * 3600e3;

let store = null;          // { [uc]: { h: '@handle' } | { miss: ts } }
let saveT = null;
const pending = new Map();

function file() {
  try { return path.join(require('electron').app.getPath('userData'), 'deck-yt-handles.json'); } catch (_) { return null; }
}
function load() {
  if (store) return store;
  store = {};
  try { const f = file(); if (f) store = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (_) { store = {}; }
  return store;
}
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { const f = file(); if (f) fs.writeFile(f, JSON.stringify(store), () => {}); } catch (_) {}
  }, 500);
}

async function getText(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: ctl.signal });
    return { ok: res.ok, text: await res.text() };
  } finally { clearTimeout(t); }
}

// A handle seen elsewhere (channel page vanity URL, oEmbed): remember it.
function learn(uc, handle) {
  const h = String(handle || '').trim().replace(/^https?:\/\/(www\.)?youtube\.com\//, '').replace(/[/?#].*$/, '');
  if (!UC_RE.test(String(uc || '')) || !/^@[\w.\-%]+$/.test(h)) return;
  const s = load();
  if (s[uc] && s[uc].h === h) return;
  s[uc] = { h };
  save();
}

function cached(uc) { const e = load()[uc]; return e && e.h ? e.h : null; }

// '@handle' or null (no uploads, or the lookup failed).
async function resolve(uc) {
  uc = String(uc || '').trim();
  if (!UC_RE.test(uc)) return null;
  const e = load()[uc];
  if (e && e.h) return e.h;
  if (e && e.miss && Date.now() - e.miss < MISS_RETRY_MS) return null;
  if (pending.has(uc)) return pending.get(uc);
  const p = (async () => {
    try {
      const feed = await getText('https://www.youtube.com/feeds/videos.xml?channel_id=' + uc);
      const vid = feed.ok && (feed.text.match(/<yt:videoId>([A-Za-z0-9_-]{11})</) || [])[1];
      if (vid) {
        const o = await getText('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid));
        let j = null;
        try { j = o.ok ? JSON.parse(o.text) : null; } catch (_) {}
        const m = j && String(j.author_url || '').match(/youtube\.com\/(@[^/?#]+)/);
        if (m) { learn(uc, decodeURIComponent(m[1])); return cached(uc); }
      }
      // Only a definite answer counts as a miss (not a network failure).
      if (feed.ok) { load()[uc] = { miss: Date.now() }; save(); }
    } catch (_) {}
    return null;
  })();
  pending.set(uc, p);
  try { return await p; } finally { pending.delete(uc); }
}

// Base page URL for a channel id: the @handle form when known.
async function channelBase(uc) {
  const h = await resolve(uc);
  return h ? 'https://www.youtube.com/' + h : 'https://www.youtube.com/channel/' + uc;
}

// Any youtube.com/channel/UC… URL → the same URL on the @handle path.
async function rewriteUrl(url) {
  const m = String(url || '').match(/^(https?:\/\/(?:www\.|m\.)?youtube\.com)\/channel\/(UC[A-Za-z0-9_-]{22})(.*)$/);
  if (!m) return url;
  const h = await resolve(m[2]);
  return h ? 'https://www.youtube.com/' + h + m[3] : url;
}

module.exports = { resolve, learn, cached, channelBase, rewriteUrl };
