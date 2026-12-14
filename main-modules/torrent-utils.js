'use strict';
const crypto = require('crypto');
const net = require('net');
function localURL(value) {
  const u = new URL(String(value || ''));
  if (!['http:', 'https:'].includes(u.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) throw new Error('Use a local address such as http://127.0.0.1:8080');
  return u.origin;
}
function publicURL(value, base) {
  try {
    if (!String(value || '').trim()) return '';
    const u = new URL(String(value || ''), base);
    const host = u.hostname.toLowerCase();
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost') || !host.includes('.') || net.isIP(host.replace(/^\[|\]$/g, ''))) return '';
    return u.href.length <= 4096 ? u.href : '';
  } catch (_) { return ''; }
}
function hashOf(value) {
  const s = String(value || '').trim();
  if (/^[a-f\d]{40}$/i.test(s)) return s.toLowerCase();
  if (/^[a-f\d]{64}$/i.test(s)) return s.toLowerCase();
  if (/^[a-z2-7]{32}$/i.test(s)) {
    let bits = 0, data = 0; const bytes = [];
    for (const c of s.toUpperCase()) { data = (data << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; bytes.push((data >> bits) & 255); } }
    return Buffer.from(bytes).toString('hex');
  }
  return '';
}
function magnet(value) {
  try {
    const u = new URL(String(value || ''));
    if (u.protocol !== 'magnet:' || u.href.length > 16000) return null;
    for (const xt of u.searchParams.getAll('xt')) {
      const m = /^urn:btih:([a-f\d]{40}|[a-z2-7]{32})$/i.exec(xt) || /^urn:btmh:1220([a-f\d]{64})$/i.exec(xt);
      if (m && hashOf(m[1])) return { url: u.href, hash: hashOf(m[1]) };
    }
  } catch (_) {}
  return null;
}
function size(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const m = /^([\d.,]+)\s*([KMGTPE]?)(i?B)?\b/i.exec(String(value || '').trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '')), power = Math.max(0, ' KMGTPE'.indexOf(m[2].toUpperCase()));
  return Number.isFinite(n) ? Math.round(n * Math.pow((m[3] || '').toLowerCase() === 'ib' ? 1024 : 1000, power)) : null;
}
function count(value) { const n = Number(String(value ?? '').replace(/,/g, '')); return value !== null && value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; }
function result(item, source) {
  const title = String(item.title || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const m = magnet(item.magnet || item.download || item.url);
  const detail = publicURL(item.detail, source.url);
  const download = m ? m.url : publicURL(item.download || item.url, source.url);
  const hash = m?.hash || hashOf(item.hash);
  if (!title || (!download && !detail && !hash)) return null;
  const finalMagnet = m?.url || (hash ? 'magnet:?xt=urn:' + (hash.length === 64 ? 'btmh:1220' : 'btih:') + hash + '&dn=' + encodeURIComponent(title) : '');
  const id = crypto.createHash('sha256').update(source.id + '|' + (hash || download || detail)).digest('hex').slice(0, 24);
  const images = require('./torrent-images').urls(item.images || item.image || [], detail || source.url);
  const Q = require('./torrent-quality'), bytes = size(item.size), seeds = count(item.seeds), kind = String(item.kind || '').slice(0, 30);
  const files = count(item.fileCount);
  const directUrl = item.directUrl ? publicURL(item.directUrl, source.url) : '';
  return { id, title, magnet: finalMagnet, download: finalMagnet || download, detail, hash, size: bytes, seeds, leeches: count(item.leeches), date: String(item.date || '').slice(0, 50), dateMs: Q.dateMs(item.date), fileCount: files && files < 1e6 ? files : null, source: source.name, sourceId: source.id, images, kind, directUrl: directUrl && /^https:\/\/(?:[a-z0-9-]+\.)?archive\.org\//i.test(directUrl) ? directUrl : '', directName: String(item.directName || '').slice(0, 300), directSize: size(item.directSize), directFormat: String(item.directFormat || '').slice(0, 20), ...Q.analyze({ title, size: bytes, seeds, kind, sourceId: source.id }) };
}
function errorText(error) {
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'The source timed out. Try again.';
  const code = /^net::(ERR_[A-Z_]+)/.exec(String(error?.message || error || ''))?.[1];
  if (/NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED/.test(code)) return 'The site address could not be found. It may have moved or be blocked on your network.';
  if (/CONNECTION_(?:RESET|REFUSED|CLOSED|FAILED|TIMED_OUT)|TIMED_OUT|ADDRESS_UNREACHABLE|INTERNET_DISCONNECTED|EMPTY_RESPONSE/.test(code)) return 'The site could not be reached (' + code + '). It may be down or blocked on your network.';
  if (/CERT|SSL/.test(code)) return 'The site’s secure connection failed (' + code + '). It may be blocked or misconfigured.';
  return String(error?.message || error || 'Request failed').replace(/(api_?key|password|SID)=([^\s&;]+)/gi, '$1=[hidden]').slice(0, 240);
}
module.exports = { localURL, publicURL, magnet, hashOf, size, count, result, errorText };
