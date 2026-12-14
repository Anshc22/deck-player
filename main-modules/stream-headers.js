// Direct stream URLs (.m3u8 / .mpd / .mp4 / .mkv / .webm …): many hosts want a
// Referer / User-Agent / Origin the page cannot set, and most send no CORS
// headers, which the renderer needs to play them through hls.js / dash.js and
// through the Web Audio mixer. The renderer registers the hosts it plays;
// this module adds the configured request headers to requests for those
// hosts and permissive CORS to their responses.
//
// Rules (Settings ▸ Direct streams), one per line:
//     host-pattern | Header: value | Header: value
//     *.example.com | Referer: https://example.com/ | User-Agent: Foo/1.0
//     *             | User-Agent: Mozilla/5.0 …
// A URL pasted as  url|Referer=https://x&User-Agent=y  (Kodi style) registers
// the same thing for its own host, for this session.
'use strict';

const FORBIDDEN = /^(host|content-length|connection|transfer-encoding|upgrade|te)$/i;

let userRules = [];         // parsed from settings
const sessionRules = [];    // { re, headers } from pasted url|Header=value
const directHosts = new Map();   // host -> last seen ms
let activeAt = 0;                // renderer says a direct stream is playing (refreshed while it does)
const ACTIVE_MS = 90 * 1000;
const changeListeners = [];
function hasDynamicRules() {
  return userRules.length > 0 || sessionRules.length > 0 || directHosts.size > 0 || (Date.now() - activeAt) < ACTIVE_MS;
}
function onChange(fn) {
  if (typeof fn === 'function' && !changeListeners.includes(fn)) changeListeners.push(fn);
}
function notifyChange() {
  for (const fn of changeListeners) { try { fn(hasDynamicRules()); } catch (_) {} }
}

function patternToRe(p) {
  p = String(p || '').trim().toLowerCase();
  if (!p || p === '*') return /.*/;
  if (p.indexOf('*.') === 0) return new RegExp('(^|\\.)' + p.slice(2).replace(/[.+?^${}()|[\]\\]/g, '\\$&') + '$');
  return new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
}

function parseRules(text) {
  const out = [];
  String(text || '').split(/\r?\n/).forEach((line) => {
    line = line.trim();
    if (!line || line.charAt(0) === '#') return;
    const parts = line.split('|').map(s => s.trim()).filter(Boolean);
    if (parts.length < 2) return;
    const headers = {};
    parts.slice(1).forEach((h) => {
      const c = h.indexOf(':');
      if (c < 1) return;
      const name = h.slice(0, c).trim();
      if (FORBIDDEN.test(name) || !/^[A-Za-z0-9-]+$/.test(name)) return;
      headers[name] = h.slice(c + 1).trim();
    });
    if (Object.keys(headers).length) out.push({ pattern: parts[0], re: patternToRe(parts[0]), headers });
  });
  return out;
}

function hostOf(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ''; } }

function headersFor(host, details) {
  const merged = {};
  userRules.forEach((r) => { if (r.re.test(host)) Object.assign(merged, r.headers); });
  const fr = details ? fromRenderer(details) : false;
  sessionRules.forEach((r) => { if (r.re.test(host) || (r.all && fr)) Object.assign(merged, r.headers); });
  return merged;
}

// A request Deck's own page made for media (XHR/fetch/<video>) — segment and
// redirect hosts of a direct stream are not known in advance, so while a
// direct stream plays, these count too.
function isDeckOrigin(details) {
  try {
    if (!details) return false;
    const src = String(details.initiator || (details.frame && details.frame.url) || details.referrer || '');
    return /^(?:https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)|file:\/\/)/i.test(src);
  } catch (_) { return false; }
}
function fromRenderer(details) {
  try {
    if (!details || (Date.now() - activeAt) > ACTIVE_MS) return false;
    if (details.resourceType !== 'xhr' && details.resourceType !== 'media') return false;
    return isDeckOrigin(details);
  } catch (_) { return false; }
}

// CORS is injected for hosts the renderer is playing (and hosts with rules).
function wantsCors(url, details) {
  const h = hostOf(url);
  if (!h) return false;
  if (details && !isDeckOrigin(details)) return false;
  if (directHosts.has(h)) return true;
  if (fromRenderer(details)) return true;
  return userRules.some(r => r.pattern !== '*' && r.re.test(h));
}

function applyRequestHeaders(details, baseHeaders) {
  try {
    const h = hostOf(details && details.url);
    if (!h || (!userRules.length && !sessionRules.length)) return null;
    const add = headersFor(h, details);
    if (!Object.keys(add).length) return null;
    // A stream that was refused before a rule existed must be asked again,
    // not answered from a cached failure.
    if (!add['Cache-Control']) add['Cache-Control'] = 'no-cache';
    const rh = Object.assign({}, baseHeaders || (details && details.requestHeaders));
    Object.keys(add).forEach((k) => {
      Object.keys(rh).forEach((ek) => { if (ek.toLowerCase() === k.toLowerCase()) delete rh[ek]; });
      rh[k] = add[k];
    });
    return rh;
  } catch (_) { return null; }
}

function beforeSend(details, callback) {
  try {
    const rh = applyRequestHeaders(details);
    callback(rh ? { requestHeaders: rh } : {});
  } catch (_) { try { callback({}); } catch (__) {} }
}

// Permissive CORS (also answers preflights that the origin server rejects).
function corsResponse(details) {
  const orig = details.responseHeaders || {};
  const hasCreds = Object.keys(orig).some(k => k.toLowerCase() === 'access-control-allow-credentials' && String(orig[k]).toLowerCase() === 'true');
  if (hasCreds) return {};
  const headers = {};
  Object.keys(orig).forEach((k) => {
    if (!/^access-control-/i.test(k)) headers[k] = orig[k];
  });
  headers['access-control-allow-origin'] = ['*'];
  headers['access-control-allow-methods'] = ['GET, HEAD, OPTIONS'];
  headers['access-control-allow-headers'] = ['*'];
  headers['access-control-expose-headers'] = ['*'];
  const res = { responseHeaders: headers };
  if (String(details.method).toUpperCase() === 'OPTIONS') res.statusLine = 'HTTP/1.1 204 No Content';
  return res;
}

function register(ipcMain, electron) {
  const { app, session } = electron;
  // Renderer: { rules: 'text', hosts: ['a.com'], session: [{ host, headers }] }
  ipcMain.handle('stream-headers-set', (_e, p) => {
    p = p || {};
    if (typeof p.rules === 'string') userRules = parseRules(p.rules.slice(0, 20000));
    if (p.active) activeAt = Date.now();
    (Array.isArray(p.hosts) ? p.hosts : []).slice(0, 50).forEach((h) => { h = String(h || '').toLowerCase(); if (h) directHosts.set(h, Date.now()); });
    (Array.isArray(p.session) ? p.session : []).slice(0, 20).forEach((s) => {
      if (!s || !s.host || !s.headers) return;
      const headers = {};
      Object.keys(s.headers).forEach((k) => { if (/^[A-Za-z0-9-]+$/.test(k) && !FORBIDDEN.test(k)) headers[k] = String(s.headers[k]).slice(0, 2000); });
      const host = String(s.host).toLowerCase();
      const i = sessionRules.findIndex(r => r.host === host);
      const entry = { host, re: patternToRe(host), headers, all: !!s.all };
      if (i >= 0) sessionRules[i] = entry; else sessionRules.push(entry);
      directHosts.set(host, Date.now());
    });
    notifyChange();
    return { ok: true, rules: userRules.length, hosts: directHosts.size };
  });
  ipcMain.handle('stream-headers-test', (_e, url) => ({ ok: true, host: hostOf(url), headers: headersFor(hostOf(url)), cors: wantsCors(url), active: (Date.now() - activeAt) < ACTIVE_MS }));
}

module.exports = { register, wantsCors, corsResponse, parseRules, headersFor, hostOf, applyRequestHeaders, beforeSend, hasDynamicRules, onChange };
