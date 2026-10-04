// Offline library: download direct files + HLS VODs (Twitch/Kick/YouTube
// manifests, direct .m3u8) into userData/offline/. HLS segments download
// with 4-way concurrency and append in order (.ts container, init segment
// first when EXT-X-MAP is present). Live (no ENDLIST) and encrypted
// (EXT-X-KEY) playlists are refused with a clear error. Library manifest:
// userData/offline.json. Renderer polls dl-progress; storage/auto-delete
// policy lives in the renderer.
'use strict';
const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const MAX_SEGMENTS = 6000;
const MAX_BYTES = 8 * 1024 * 1024 * 1024;
const CONC = 4;

function create({ app, ipcMain, shell }) {
  const dir = () => { const d = path.join(app.getPath('userData'), 'offline'); try { fs.mkdirSync(d, { recursive: true }); } catch (_) {} return d; };
  const manFile = () => path.join(app.getPath('userData'), 'offline.json');
  const jobs = {};
  const loadMan = () => { try { return JSON.parse(fs.readFileSync(manFile(), 'utf8')).entries || {}; } catch (_) { return {}; } };
  const saveMan = (e) => { try { fs.writeFileSync(manFile(), JSON.stringify({ entries: e || {} }, null, 1)); } catch (_) {} };
  const cleanName = (s) => String(s || 'download').replace(/[\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'download';
  const uniqFile = (base, ext) => {
    let f = path.join(dir(), base + ext), k = 1;
    while (fs.existsSync(f)) { k++; f = path.join(dir(), base + ' (' + k + ')' + ext); }
    return f;
  };
  const absUrl = (base, rel) => { try { return new URL(rel, base).href; } catch (_) { return rel; } };
  async function getText(url, referer) {
    const H = { 'User-Agent': UA, Accept: '*/*' };
    if (referer) H.Referer = referer;
    const ctrl = new AbortController();
    const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 30000);
    try {
      const r = await fetch(url, { headers: H, redirect: 'follow', signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } finally { clearTimeout(to); }
  }
  async function getBuf(url, referer) {
    const H = { 'User-Agent': UA, Accept: '*/*' };
    if (referer) H.Referer = referer;
    const ctrl = new AbortController();
    const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 30000);
    try {
      let r = await fetch(url, { headers: H, redirect: 'follow', signal: ctrl.signal });
      if ((r.status === 403 || r.status === 401) && !referer) {
        const host = (new URL(url).hostname || '').toLowerCase();
        const ref = /kick|cloudfront/.test(host) ? 'https://kick.com/' : (/twitch|ttvnw/.test(host) ? 'https://player.twitch.tv/' : 'https://www.youtube.com/');
        r = await fetch(url, { headers: Object.assign({}, H, { Referer: ref }), redirect: 'follow', signal: ctrl.signal });
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } finally { clearTimeout(to); }
  }
  const isMaster = (txt) => /#EXT-X-STREAM-INF/i.test(txt);
  function pickVariant(txt, base) {
    const lines = txt.split('\n');
    const vars = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/#EXT-X-STREAM-INF[^:]*:(.*)/i);
      if (!m) continue;
      const attrs = m[1];
      const bw = (+(attrs.match(/BANDWIDTH=(\d+)/i) || [])[1]) || 0;
      const res = (attrs.match(/RESOLUTION=(\d+)x(\d+)/i) || []);
      let uri = '';
      for (let j = i + 1; j < lines.length; j++) { const t = lines[j].trim(); if (t && t.charAt(0) !== '#') { uri = t; break; } }
      if (uri) vars.push({ bw, h: +(res[2] || 0), url: absUrl(base, uri) });
    }
    if (!vars.length) return null;
    const sd = vars.filter(v => v.h && v.h <= 720).sort((a, b) => b.bw - a.bw);
    if (sd.length) return sd[0].url;
    vars.sort((a, b) => a.bw - b.bw);
    return vars[0].url;
  }
  function parseMedia(txt, base) {
    if (!/#EXTM3U/i.test(txt.slice(0, 200))) throw new Error('not an HLS playlist');
    const key = (txt.match(/#EXT-X-KEY[^\n]*METHOD=([^,\s]+)/i) || [])[1];
    if (key && !/^NONE$/i.test(key)) throw new Error('encrypted stream (EXT-X-KEY ' + key + ') — cannot download');
    if (!/#EXT-X-ENDLIST/i.test(txt)) throw new Error('live stream — only finished VODs can be downloaded');
    const map = (txt.match(/#EXT-X-MAP[^\n]*URI="([^"]+)"/i) || [])[1];
    const segs = [];
    txt.split('\n').forEach(l => { const t = l.trim(); if (t && t.charAt(0) !== '#' && !/\.m3u8($|[?#])/i.test(t)) segs.push(absUrl(base, t)); });
    if (!segs.length) throw new Error('playlist has no segments');
    if (segs.length > MAX_SEGMENTS) throw new Error('too long (' + segs.length + ' segments, max ' + MAX_SEGMENTS + ')');
    return { init: map ? absUrl(base, map) : null, segs };
  }
  async function runJob(job) {
    const fail = (msg) => { job.state = 'error'; job.error = String(msg).slice(0, 160); try { if (job.file && fs.existsSync(job.file)) fs.unlinkSync(job.file); } catch (_) {} };
    try {
      job.state = 'resolving';
      const isHls = /\.m3u8($|[?#])/i.test(job.sourceUrl);
      const referer = /kick|cloudfront/i.test(job.sourceUrl) ? 'https://kick.com/' : (/twitch|ttvnw/i.test(job.sourceUrl) ? 'https://player.twitch.tv/' : null);
      if (!isHls) {
        job.state = 'downloading';
        const H = { 'User-Agent': UA };
        if (referer) H.Referer = referer;
        const r = await fetch(job.sourceUrl, { headers: H, redirect: 'follow' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const total = +r.headers.get('content-length') || 0;
        job.total = total || null;
        const ws = fs.createWriteStream(job.file);
        const reader = r.body.getReader();
        for (;;) {
          if (job.cancel) { try { reader.cancel(); } catch (_) {} try { ws.destroy(); } catch (_) {} job.state = 'cancelled'; try { fs.unlinkSync(job.file); } catch (_) {} return; }
          const { done, value } = await reader.read();
          if (done) break;
          job.bytes += value.length;
          if (job.bytes > MAX_BYTES) throw new Error('file exceeds 8 GB cap');
          if (!ws.write(value)) await new Promise(res => ws.once('drain', res));
        }
        ws.end();
        await new Promise((res, rej) => { ws.on('finish', res); ws.on('error', rej); });
      } else {
        let txt = await getText(job.sourceUrl, referer);
        let base = job.sourceUrl;
        if (isMaster(txt)) {
          const v = pickVariant(txt, base);
          if (!v) throw new Error('master playlist has no variants');
          base = v;
          txt = await getText(v, referer);
        }
        const { init, segs } = parseMedia(txt, base);
        job.total = segs.length;
        const fd = fs.openSync(job.file, 'w');
        try {
          if (init) { const b = await getBuf(init, referer); fs.writeSync(fd, b); job.bytes += b.length; }
          const bufs = new Array(segs.length);
          let next = 0, cursor = 0, failed = null;
          const worker = async () => {
            while (cursor < segs.length && !job.cancel && !failed) {
              const at = cursor++;
              try {
                let last = null;
                for (let a = 0; a < 3; a++) { try { bufs[at] = await getBuf(segs[at], referer); last = null; break; } catch (e) { last = e; } }
                if (last) { failed = last; return; }
              } catch (e) { failed = e; return; }
              while (bufs[next] && !job.cancel) { const b = bufs[next]; bufs[next] = null; next++; fs.writeSync(fd, b); job.bytes += b.length; if (job.bytes > MAX_BYTES) { failed = new Error('file exceeds 8 GB cap'); return; } job.done = next; }
            }
          };
          await Promise.all([worker(), worker(), worker(), worker()]);
          while (bufs[next]) { const b = bufs[next]; bufs[next] = null; next++; fs.writeSync(fd, b); job.bytes += b.length; job.done = next; }
          if (job.cancel) throw new Error('cancelled');
          if (failed) throw failed;
          if (next < segs.length) throw new Error('incomplete (' + next + '/' + segs.length + ')');
        } finally { try { fs.closeSync(fd); } catch (_) {} }
        job.done = segs.length;
      }
      const st = fs.statSync(job.file);
      job.state = 'done';
      job.bytes = st.size;
      const man = loadMan();
      man[job.id] = { id: job.id, name: job.name, sourceUrl: job.sourceUrl, file: job.file, bytes: st.size, ts: Date.now(), keep: false };
      saveMan(man);
    } catch (e) {
      if (job.cancel || /cancelled/i.test(String((e && e.message) || e))) { job.state = 'cancelled'; try { if (job.file && fs.existsSync(job.file)) fs.unlinkSync(job.file); } catch (_) {} }
      else fail((e && e.message) || e);
    }
  }
  function register() {
    ipcMain.handle('dl-start', (_e, p) => {
      try {
        p = p || {};
        const url = String(p.sourceUrl || '').trim();
        if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'need an http(s) URL' };
        const isHls = /\.m3u8($|[?#])/i.test(url);
        let ext = '.ts';
        if (!isHls) { const m = url.split('?')[0].match(/\.([a-z0-9]{2,4})$/i); ext = m ? '.' + m[1].toLowerCase() : '.mp4'; }
        const id = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
        const file = uniqFile(cleanName(p.name), ext);
        jobs[id] = { id, name: cleanName(p.name), sourceUrl: url, file, state: 'queued', done: 0, total: null, bytes: 0, error: '', cancel: false, ts: Date.now() };
        setTimeout(() => runJob(jobs[id]), 50);
        return { ok: true, id };
      } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    });
    ipcMain.handle('dl-progress', () => {
      try {
        return { ok: true, jobs: Object.values(jobs).map(j => ({ id: j.id, name: j.name, state: j.state, done: j.done, total: j.total, bytes: j.bytes, error: j.error, file: j.state === 'done' ? j.file : null })) };
      } catch (e) { return { ok: false }; }
    });
    ipcMain.handle('dl-cancel', (_e, id) => { try { if (jobs[id]) jobs[id].cancel = true; return { ok: true }; } catch (e) { return { ok: false }; } });
    ipcMain.handle('dl-list', () => {
      try {
        const man = loadMan();
        Object.keys(man).forEach(id => { try { const st = fs.statSync(man[id].file); man[id].bytes = st.size; man[id].missing = false; } catch (_) { man[id].missing = true; } });
        return { ok: true, dir: dir(), entries: Object.values(man).sort((a, b) => b.ts - a.ts) };
      } catch (e) { return { ok: false }; }
    });
    ipcMain.handle('dl-delete', (_e, id) => {
      try {
        const man = loadMan();
        const e = man[id];
        if (e && e.file) { try { fs.unlinkSync(e.file); } catch (_) {} }
        delete man[id];
        saveMan(man);
        return { ok: true };
      } catch (e) { return { ok: false }; }
    });
    ipcMain.handle('dl-keep', (_e, id, keep) => {
      try { const man = loadMan(); if (man[id]) { man[id].keep = !!keep; saveMan(man); } return { ok: true }; } catch (e) { return { ok: false }; }
    });
    ipcMain.handle('dl-info', () => {
      try {
        const man = loadMan();
        let bytes = 0, n = 0;
        Object.values(man).forEach(e => { try { const st = fs.statSync(e.file); bytes += st.size; n++; } catch (_) {} });
        return { ok: true, dir: dir(), bytes, count: n };
      } catch (e) { return { ok: false }; }
    });
    ipcMain.handle('dl-reveal', (_e, id) => {
      try {
        const man = loadMan();
        const f = id && man[id] ? man[id].file : dir();
        if (fs.existsSync(f)) shell.showItemInFolder(f); else shell.openPath(dir());
        return { ok: true };
      } catch (e) { return { ok: false }; }
    });
  }
  return { register };
}

module.exports = { create };
