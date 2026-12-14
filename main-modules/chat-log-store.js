// Chat day-logs: the live chats Deck reads (Twitch / Kick / YouTube) can be
// kept on disk, one JSON-lines file per day, and searched later.
//   userData/chatlogs/2026-09-30.jsonl   {"t":<ms>,"p":"twitch","c":"xqc","u":"name","m":"text"}
'use strict';
const fs = require('fs');
const path = require('path');

function create({ app, ipcMain, shell }) {
  const dir = () => { const d = path.join(app.getPath('userData'), 'chatlogs'); try { fs.mkdirSync(d, { recursive: true }); } catch (_) {} return d; };
  const fileOf = (day) => path.join(dir(), day + '.jsonl');
  const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const okDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const MAX_READ = 60 * 1024 * 1024;

  function readDay(day) {
    const f = fileOf(day);
    let st = null;
    try { st = fs.statSync(f); } catch (_) { return []; }
    if (st.size > MAX_READ) {
      // Very large day: read the tail only.
      const fd = fs.openSync(f, 'r');
      const buf = Buffer.alloc(MAX_READ);
      try {
        fs.readSync(fd, buf, 0, MAX_READ, st.size - MAX_READ);
      } finally {
        try { fs.closeSync(fd); } catch (_) {}
      }
      return parse(buf.toString('utf8').split('\n').slice(1));
    }
    return parse(fs.readFileSync(f, 'utf8').split('\n'));
  }
  // Emotes a line used that the viewer cannot find again by name:
  // { word: Twitch emote id | https image URL }.
  function emotesOf(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
    const out = {};
    let n = 0;
    for (const k of Object.keys(e)) {
      const v = String(e[k] || '');
      if (n >= 40 || !k || k.length > 100 || /\s/.test(k)) continue;
      if (/^[A-Za-z0-9_]{1,80}$/.test(v) || /^https:\/\/[^\s"'<>]{1,400}$/.test(v)) { out[k] = v; n++; }
    }
    return n ? out : null;
  }
  function parse(lines) {
    const out = [];
    for (const l of lines) { if (!l) continue; try { out.push(JSON.parse(l)); } catch (_) {} }
    return out;
  }
  function matcher(p) {
    const rawQ = String(p.q || '').trim();
    const q = rawQ.toLowerCase();
    let re = null;
    if (rawQ.length > 2 && rawQ.charAt(0) === '/' && rawQ.lastIndexOf('/') > 0) {
      const pat = rawQ.slice(1, rawQ.lastIndexOf('/'));
      const flags = rawQ.slice(rawQ.lastIndexOf('/') + 1).replace(/[^gimsuy]/g, '') || 'i';
      if (pat.length <= 120) {
        try { re = new RegExp(pat, flags); } catch (_) {}
      }
    }
    const ch = String(p.channel || '').toLowerCase(), pl = String(p.platform || '').toLowerCase(), user = String(p.user || '').toLowerCase();
    return (r) => {
      if (pl && r.p !== pl) return false;
      if (ch && String(r.c || '').toLowerCase() !== ch) return false;
      if (user && String(r.u || '').toLowerCase() !== user) return false;
      if (p.from && r.t < p.from) return false;
      if (p.to && r.t > p.to) return false;
      if (!q) return true;
      const hay = (r.u + ' ' + r.m + ' ' + r.c);
      if (re) { re.lastIndex = 0; return re.test(hay); }
      return hay.toLowerCase().indexOf(q) >= 0;
    };
  }

  function register() {
    ipcMain.handle('chatlog-append', async (_e, lines) => {
      try {
        if (!Array.isArray(lines) || !lines.length) return { ok: true, n: 0 };
        const by = {};
        lines.slice(0, 2000).forEach((r) => {
          if (!r || typeof r.m !== 'string') return;
          const ts = Number(r.t);
          const safeT = Number.isFinite(ts) && ts >= 0 && ts <= 4102444800000 ? ts : Date.now();
          const rec = { t: safeT, p: String(r.p || '').slice(0, 12), c: String(r.c || '').slice(0, 60), u: String(r.u || '').slice(0, 40), m: r.m.slice(0, 600) };
          const e = emotesOf(r.e);
          if (e) rec.e = e;
          const day = dayOf(rec.t);
          if (!okDay(day)) return;
          (by[day] = by[day] || []).push(JSON.stringify(rec));
        });
        let n = 0;
        for (const d of Object.keys(by)) { await fs.promises.appendFile(fileOf(d), by[d].join('\n') + '\n'); n += by[d].length; }
        return { ok: true, n };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    });
    ipcMain.handle('chatlog-days', () => {
      try {
        const days = fs.readdirSync(dir()).filter(f => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map((f) => {
          const st = fs.statSync(path.join(dir(), f));
          return { day: f.slice(0, 10), size: st.size };
        }).sort((a, b) => b.day.localeCompare(a.day));
        return { ok: true, days, dir: dir() };
      } catch (e) { return { ok: false, days: [], error: String((e && e.message) || e).slice(0, 120) }; }
    });
    // { day, q, channel, platform, user, offset, limit } → newest last
    ipcMain.handle('chatlog-read', (_e, p) => {
      try {
        p = p || {};
        if (!okDay(p.day)) return { ok: false, error: 'bad day' };
        const all = readDay(p.day);
        // The channel dropdown follows the platform filter: a Kick filter
        // must not list YouTube channels.
        const pl = String(p.platform || '').toLowerCase();
        const channels = {};
        all.forEach((r) => {
          if (pl && String(r.p || '').toLowerCase() !== pl) return;
          const k = r.p + '|' + r.c;
          channels[k] = (channels[k] || 0) + 1;
        });
        const rows = all.filter(matcher(p));
        const limit = Math.max(1, Math.min(2000, p.limit | 0 || 500));
        const end = p.offset != null ? Math.max(0, rows.length - (p.offset | 0)) : rows.length;
        return { ok: true, total: rows.length, day: p.day, rows: rows.slice(Math.max(0, end - limit), end), channels: Object.keys(channels).map(k => ({ p: k.split('|')[0], c: k.slice(k.indexOf('|') + 1), n: channels[k] })).sort((a, b) => b.n - a.n) };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    });
    // Search across days (newest first): { q, days?, limit }
    ipcMain.handle('chatlog-search', (_e, p) => {
      try {
        p = p || {};
        const days = fs.readdirSync(dir()).filter(f => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map(f => f.slice(0, 10)).sort().reverse().slice(0, Math.max(1, Math.min(365, p.days | 0 || 60)));
        const m = matcher(p), limit = Math.max(1, Math.min(1000, p.limit | 0 || 300));
        const out = [];
        for (const d of days) {
          const rows = readDay(d).filter(m);
          for (let k = rows.length - 1; k >= 0 && out.length < limit; k--) out.push(rows[k]);
          if (out.length >= limit) break;
        }
        return { ok: true, rows: out };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    });
    ipcMain.handle('chatlog-delete', (_e, day) => { try { if (!okDay(day)) return { ok: false }; fs.unlinkSync(fileOf(day)); return { ok: true }; } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; } });
    // Keep the newest N days.
    ipcMain.handle('chatlog-prune', (_e, keep) => {
      try {
        keep = Math.max(1, Math.min(3650, keep | 0 || 30));
        const days = fs.readdirSync(dir()).filter(f => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().reverse();
        let n = 0;
        days.slice(keep).forEach((f) => { try { fs.unlinkSync(path.join(dir(), f)); n++; } catch (_) {} });
        return { ok: true, removed: n };
      } catch (e) { return { ok: false }; }
    });
  }
  return { register, dir, readDay };
}

module.exports = { create };
