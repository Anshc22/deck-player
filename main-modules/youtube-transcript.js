'use strict';

// Keep the full time span when bounding IPC payloads, including both endpoints.
function sample(list, cap = 4000) {
  list.sort((a,b) => a.t - b.t);
  if (list.length <= cap) return list;
  return Array.from({length:cap}, (_,i) => list[Math.floor(i * (list.length - 1) / (cap - 1))]);
}

function parseBody(bt) {
  const got = [];
  const decodeEntities = (s) => String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => { const n = parseInt(hex, 16); return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; })
    .replace(/&#(\d+);/g, (_m, dec) => { const n = parseInt(dec, 10); return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const clean = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const push = (t, d, text) => {
    text = clean(text).slice(0, 300);
    // Full-video span, not head-only: long videos have thousands of caption
    // lines and AI chapters must reach the end (renderer downsamples for cache).
    if (text && Number.isFinite(+t) && +t >= 0) got.push({ t: Math.floor(+t), d: Number.isFinite(+d) ? Math.max(0, Math.floor(+d)) : 0, text });
  };
  try {
    const jj = JSON.parse(bt);
    (jj.events || []).forEach(e => {
      const text = ((e.segs || []).map(x => x.utf8 || '').join('')).replace(/\n/g, ' ').trim();
      if (text) push((e.tStartMs || 0) / 1000, (e.dDurationMs || 0) / 1000, text);
    });
  } catch (_) {}
  if (!got.length) {
    // srv3: <p t="ms" d="ms">…<s>words</s>…</p>
    const reP = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
    let m;
    while ((m = reP.exec(bt))) {
      const tm = m[1].match(/\bt="(\d+)"/), dm = m[1].match(/\bd="(\d+)"/);
      if (!tm) continue;
      push(+tm[1] / 1000, dm ? +dm[1] / 1000 : 0, m[2]);
    }
  }
  if (!got.length) {
    // srv1: <text start="s" dur="s">…</text>
    const re = /<text[^>]*start="([\d.]+)"[^>]*dur="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g;
    let m2;
    while ((m2 = re.exec(bt))) push(+m2[1], +m2[2], m2[3]);
  }
  if (!got.length) {
    // VTT / SRT blocks
    const tss = (t) => {
      if (t == null) return 0;
      if (typeof t === 'number') return Math.floor(t > 10000 ? t / 1000 : t);
      const m = String(t).match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/);
      if (!m) return 0;
      return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
    };
    const blocks = String(bt).split(/\r?\n\r?\n/);
    blocks.forEach(bl => {
      const lines = bl.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      if (!lines.length) return;
      const ti = lines.findIndex(l => /-->/.test(l));
      if (ti < 0) return;
      const tm = lines[ti].match(/(\S+)\s*-->\s*(\S+)/);
      const text = lines.slice(ti + 1).join(' ');
      if (!text || text.toUpperCase() === 'WEBVTT' || /^NOTE/.test(text)) return;
      push(tss(tm && tm[1]), 0, text);
    });
  }
  return sample(got, 4000);
}

module.exports = { parseBody };

