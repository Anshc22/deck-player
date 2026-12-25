// Subtitle helpers for the main process: sidecar discovery/ranking, subtitle
// file reads, and embedded MKV subtitle listing/extraction via ffprobe+ffmpeg
// (both optional: when missing on PATH the handlers report 'no-ffmpeg' and the
// renderer shows an install hint instead of failing silently).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const child_process = require('child_process');
const util = require('util');

const execFile = util.promisify(child_process.execFile);
const SUB_EXT = ['.srt', '.vtt'];
const MAX_SUB_BYTES = 4 * 1024 * 1024;

// Resolve whatever the renderer hands us (file:// URL, raw absolute path, or
// the local http://127.0.0.1:<port>/__media/<token>/… URL local files play
// through) back to an absolute video path. pathForToken comes from
// main-modules/media-sources (token -> absolute path map).
function resolveVideoPath(input, pathForToken) {
  try {
    const raw = String(input || '').trim();
    if (!raw) return null;
    // Served-over-local-HTTP form: /__media/<token>/<name>
    let m = raw.match(/^https?:\/\/127\.0\.0\.1(?::\d+)?\/__media\/([^/?#]+)/i) ||
      raw.match(/^https?:\/\/localhost(?::\d+)?\/__media\/([^/?#]+)/i);
    if (m) {
      try {
        const p = pathForToken && pathForToken(decodeURIComponent(m[1]));
        return (p && String(p)) || null;
      } catch (_) { return null; }
    }
    if (/^file:/i.test(raw)) {
      const U = new URL(raw);
      let fp = decodeURIComponent(U.pathname);
      if (process.platform === 'win32') {
        if (U.host && U.host !== '') return '\\\\' + U.host + fp.replace(/\//g, '\\');
        fp = fp.replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\');
      }
      return fp;
    }
    // Raw path (parsed.file for local-direct slots, subs-pick results).
    if (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('/')) return raw;
    return null;
  } catch (_) { return null; }
}

function epTag(name) {
  const m = String(name || '').match(/S(\d{1,2})E(\d{1,3})/i) || String(name || '').match(/(\d{1,2})x(\d{1,3})/);
  return m ? ('s' + String(m[1]).padStart(2, '0') + 'e' + String(m[2]).padStart(2, '0')) : null;
}

// Ranked sidecar pick: exact basename prefix first, then same episode tag
// (covers Show.S01E01.srt next to Show.S01E01.1080p.x265-Elite….mkv), then any
// other .srt/.vtt in the folder. Returns absolute paths, best first.
function rankSiblings(dirFiles, videoBase) {
  const base = String(videoBase || '').toLowerCase();
  const tag = epTag(base);
  const scored = [];
  for (const f of dirFiles) {
    if (!/\.(srt|vtt|ass|ssa|sub|sbv)$/i.test(f)) continue;
    const low = f.toLowerCase();
    let score = 1;
    const leaf = low.split(/[\\/]/).pop();
    const inSubs = leaf !== low;
    if (base && leaf.startsWith(base)) score = 3;
    else if (tag && epTag(low) === tag) score = 2;
    else if (inSubs && !tag && !epTag(low)) score = 2;   // a movie's Subs/ folder
    scored.push({ f, score });
  }
  scored.sort((a, b) => (b.score - a.score) || a.f.localeCompare(b.f, undefined, { numeric: true, sensitivity: 'base' }));
  return scored;
}

function siblingSubs(videoPath) {
  const dir = path.dirname(videoPath);
  const base = path.basename(videoPath).replace(/\.[^.]+$/, '').toLowerCase();
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 100) };
  }
  // Release folders often keep them in Subs/ or Subs/<episode name>/.
  try {
    names.filter(n => /^(subs?|subtitles?)$/i.test(n)).forEach((d) => {
      const sd = path.join(dir, d);
      try {
        fs.readdirSync(sd, { withFileTypes: true }).forEach((e) => {
          if (e.isFile()) names.push(path.join(d, e.name));
          else if (e.isDirectory() && e.name.toLowerCase().startsWith(base.slice(0, 12))) {
            try { fs.readdirSync(path.join(sd, e.name)).forEach(n => names.push(path.join(d, e.name, n))); } catch (_) {}
          }
        });
      } catch (_) {}
    });
  } catch (_) {}
  const ranked = rankSiblings(names, base);
  // Auto-attach only confident matches (exact prefix or same episode tag);
  // unrelated same-folder files are reported via total for messaging, never
  // silently attached.
  const matched = ranked.filter(r => r.score >= 2).slice(0, 4).map(r => path.join(dir, r.f));
  return { ok: true, files: matched, total: ranked.length, all: ranked.slice(0, 40).map(r => ({ path: path.join(dir, r.f), name: r.f, match: r.score >= 2 })) };
}

// Subtitle files come in whatever encoding the tool that made them used:
// UTF-8 (with or without BOM), UTF-16 (Notepad's "Unicode", many subtitle
// sites) or a Windows code page. Reading everything as UTF-8 turned UTF-16
// files into NUL-riddled text with no parseable timestamps.
function decodeSubBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) return buf.subarray(3).toString('utf8');
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) return Buffer.from(buf.subarray(2)).swap16().toString('utf16le');
  // UTF-16 without a BOM: ASCII text leaves every other byte zero.
  const n = Math.min(buf.length - (buf.length % 2), 4096);
  let even = 0, odd = 0;
  for (let k = 0; k < n; k += 2) { if (buf[k] === 0) even++; if (buf[k + 1] === 0) odd++; }
  if (n >= 16 && odd > n / 2 * 0.3 && even < odd / 4) return buf.subarray(0, buf.length - (buf.length % 2)).toString('utf16le');
  if (n >= 16 && even > n / 2 * 0.3 && odd < even / 4) return Buffer.from(buf.subarray(0, buf.length - (buf.length % 2))).swap16().toString('utf16le');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) {}
  try { return new TextDecoder('windows-1252').decode(buf); } catch (_) {}
  return buf.toString('latin1');
}

function readSubFile(absPath) {
  try {
    const p = String(absPath || '');
    const ext = path.extname(p).toLowerCase();
    if (!SUB_EXT.includes(ext)) return { ok: false, error: 'not a subtitle file' };
    let st;
    try {
      st = fs.statSync(p);
    } catch (_) {
      return { ok: false, error: 'unreadable' };
    }
    if (!st.isFile()) return { ok: false, error: 'not a file' };
    if (st.size > MAX_SUB_BYTES) return { ok: false, error: 'subtitle file is larger than 4 MB' };
    let buf;
    try {
      buf = fs.readFileSync(p);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 100) };
    }
    const text = decodeSubBuffer(buf);
    if (!text || !text.trim()) return { ok: false, error: 'subtitle file is empty' };
    return { ok: true, text: text.slice(0, MAX_SUB_BYTES), ext };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 100) };
  }
}

const TEXT_SUB_CODECS = new Set(['subrip', 'ass', 'ssa', 'mov_text', 'webvtt', 'srt', 'text', 'utf8']);
const IMAGE_SUB_CODECS = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub', 'dvd_sub']);

async function probeSubStreams(videoPath) {
  try {
    await execFile('ffprobe', ['-version'], { timeout: 8000, windowsHide: true });
  } catch (e) {
    return { ok: false, error: 'no-ffmpeg' };
  }
  let out;
  try {
    const r = await execFile('ffprobe', [
      '-v', 'error',
      '-select_streams', 's',
      '-show_entries', 'stream=index,codec_name:stream_tags=language,language_ietf,title',
      '-of', 'json',
      videoPath
    ], { timeout: 30000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    out = r.stdout;
  } catch (e) {
    return { ok: false, error: 'probe failed: ' + String((e && e.message) || e).slice(0, 100) };
  }
  let streams = [];
  try {
    const j = JSON.parse(out);
    streams = (j && j.streams) || [];
  } catch (_) {
    return { ok: false, error: 'probe failed: bad output' };
  }
  streams = streams.map((s, n) => ({
    mapIndex: n,
    codec: String((s && s.codec_name) || ''),
    lang: String((s && s.tags && (s.tags.language || s.tags.Language || s.tags.language_ietf || s.tags.LANGUAGE_IETF)) || ''),
    title: String((s && s.tags && (s.tags.title || s.tags.Title)) || '')
  }));
  return { ok: true, streams };
}

function pickTextStream(streams) {
  const text = streams.filter(s => TEXT_SUB_CODECS.has(s.codec));
  if (!text.length) return null;
  const eng = text.find(s => /^eng?$/i.test(s.lang));
  return eng || text[0];
}

// Extract one embedded subtitle stream to SRT text (temp file, removed after
// read). Returns { ok, text, lang, codec, count } or { ok:false, error } with
// error in: no-ffmpeg | none | image-subs | extract-failed | too-big.
async function extractSubStream(videoPath, mapIndex) {
  try {
    await execFile('ffmpeg', ['-version'], { timeout: 8000, windowsHide: true });
  } catch (e) {
    return { ok: false, error: 'no-ffmpeg' };
  }
  const tmp = path.join(os.tmpdir(), 'deck-sub-' + process.pid + '-' + Date.now() + '-' + (mapIndex | 0) + '.srt');
  try {
    await execFile('ffmpeg', [
      '-v', 'error', '-y',
      '-i', videoPath,
      '-map', '0:s:' + (mapIndex | 0),
      '-c:s', 'srt',
      tmp
    ], { timeout: 60000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return { ok: false, error: 'extract-failed: ' + String((e && e.message) || e).slice(0, 100) };
  }
  let st;
  try {
    st = fs.statSync(tmp);
  } catch (_) {
    return { ok: false, error: 'extract-failed: no output' };
  }
  if (!st.isFile() || st.size === 0) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return { ok: false, error: 'extract-failed: empty output' };
  }
  if (st.size > MAX_SUB_BYTES) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return { ok: false, error: 'too-big' };
  }
  let text;
  try {
    text = fs.readFileSync(tmp, 'utf8');
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    return { ok: false, error: String((e && e.message) || e).slice(0, 100) };
  }
  try { fs.unlinkSync(tmp); } catch (_) {}
  if (!text || !text.trim()) return { ok: false, error: 'extract-failed: empty output' };
  return { ok: true, text };
}

module.exports = {
  resolveVideoPath,
  rankSiblings,
  siblingSubs,
  readSubFile,
  decodeSubBuffer,
  probeSubStreams,
  pickTextStream,
  extractSubStream,
  TEXT_SUB_CODECS,
  IMAGE_SUB_CODECS
};
