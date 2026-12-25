// Local media helpers for the main process: native multi-file open dialog
// (returns real paths, so files survive restarts, resume and subtitle lookup
// work), frame thumbnails for local videos (ffmpeg, cached on disk; falls back
// to the OS shell thumbnail), "Show in folder", and OpenSubtitles downloads
// (login + download + optional .srt saved next to the video).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const child_process = require('child_process');
const util = require('util');

const execFile = util.promisify(child_process.execFile);
const MEDIA_EXT = ['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'ts', 'm2ts', 'mpg', 'mpeg', 'wmv', 'flv', 'ogv', '3gp',
  'mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wma'];
const AUDIO_EXT = ['.mp3', '.m4a', '.m4b', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav', '.wma'];
const RUNNABLE = /\.(?:exe|com|bat|cmd|ps1|psm1|psd1|ps1xml|vbs|vbe|js|jse|mjs|cjs|wsf|wsh|ws|msi|msp|msix|msixbundle|appx|appxbundle|scr|pif|lnk|url|hta|reg|jar|jnlp|cpl|appref-ms|application|gadget|scf|inf|chm|msc|iso|img|vhd|vhdx|docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|ppsm|sldm|xll|wll|py|pyw|pyc|pyo|rb|sh|bash|zsh|pl|perl|php|vb|library-ms|search-ms|diagcab|settingcontent-ms|website|mht|mhtml|svg|dll|ocx|sys|xbap)$/i;
const OS_BASE = process.env.DECK_OPENSUBS_BASE || 'https://api.opensubtitles.com/api/v1';
const OS_UA = 'Deck v1.2';

function isAbs(p) { return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/'); }
function isUncOrNetworkPath(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/^file:\/\/(?!(?:localhost|127\.0\.0\.1)(?:\/|$))[^/]/i.test(s)) return true;
  if (/^(?:\\\\|\/\/)[?.][/\\]UNC(?:[/\\]|$)/i.test(s)) return true;
  if (/^(?:\\\\|\/\/)[?.][/\\][A-Za-z]:[/\\]/.test(s)) return false;
  return /^(?:\\\\|\/\/)/.test(s);
}
function hasUnsafePathSuffix(raw, resolved) {
  const r = String(raw || ''), f = String(resolved || '');
  if (/[. ]+$/.test(r) || /[. ]+$/.test(f)) return true;
  const afterDrive = /^[A-Za-z]:/.test(f) ? f.slice(2) : f;
  return afterDrive.includes(':');
}
function isBlockedOpenPath(raw, resolved) {
  if (isUncOrNetworkPath(raw) || isUncOrNetworkPath(resolved) || hasUnsafePathSuffix(raw, resolved)) return true;
  const clean = String(resolved || raw || '').replace(/[. ]+$/, '');
  return RUNNABLE.test(clean);
}

// ——— Thumbnails ———
let ffmpegOk = null;
async function haveFfmpeg() {
  if (ffmpegOk != null) return ffmpegOk;
  try { await execFile('ffmpeg', ['-version'], { timeout: 8000, windowsHide: true }); ffmpegOk = true; } catch (_) { ffmpegOk = false; }
  return ffmpegOk;
}
async function probeDuration(file) {
  try {
    const r = await execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeout: 15000, windowsHide: true });
    const d = parseFloat(String(r.stdout || '').trim());
    return isFinite(d) && d > 0 ? d : null;
  } catch (_) { return null; }
}
// A frame from ~12% in (skips black intros / cold opens), clamped so long
// films don't seek deep for nothing.
function thumbAt(dur) {
  if (!dur) return 20;
  if (dur < 30) return dur / 3;
  return Math.max(8, Math.min(dur * 0.12, 420));
}
// Spread N frame timestamps across a video duration, skipping the very start
// (black frames / studio logos) and the credits tail. Each set picks a
// different interleave of positions, so refreshing screenshots yields a new
// set of frames instead of the same ones.
function frameTimes(dur, n, set = 0, sets = 4) {
  if (!dur || dur <= 0) return [thumbAt(dur)];
  n = Math.max(1, Math.min(20, n | 0));
  sets = Math.max(1, sets | 0);
  set = ((set | 0) % sets + sets) % sets;
  if (n === 1 && set === 0) return [thumbAt(dur)];
  const times = [];
  for (let i = 0; i < n; i++) {
    const pos = (i * sets + set + 0.5) / (n * sets);
    const t = dur * (0.05 + 0.90 * pos);
    times.push(Math.max(0.5, Math.min(t, Math.max(0.5, dur - 0.3))));
  }
  return times;
}
// Cached durations: download rows probe each video once, then reuse the value
// across refreshes instead of spawning ffprobe every few seconds.
const durCache = new Map();
async function probeDurationCached(file) {
  let key = file;
  try { const st = fs.statSync(file); key = file + '|' + st.size + '|' + Math.round(st.mtimeMs); } catch (_) { return null; }
  if (durCache.has(key)) return durCache.get(key);
  const dur = await probeDuration(file);
  durCache.set(key, dur);
  if (durCache.size > 200) durCache.delete(durCache.keys().next().value);
  return dur;
}
async function ffmpegThumb(file, out) {
  const dur = await probeDuration(file);
  const at = thumbAt(dur);
  const run = (t) => execFile('ffmpeg', ['-v', 'error', '-y', '-ss', String(t.toFixed(2)), '-i', file,
    '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', out], { timeout: 45000, windowsHide: true });
  try { await run(at); } catch (_) {}
  try { if (fs.statSync(out).size > 0) return { dur }; } catch (_) {}
  // Seek past the end (bad duration) → first frame.
  try { await run(0); } catch (_) {}
  try { if (fs.statSync(out).size > 0) return { dur }; } catch (_) {}
  return null;
}

let thumbBusy = 0;
const thumbWaiters = [];
const thumbInflight = new Map();
async function withSlot(fn) {
  if (thumbBusy >= 2) await new Promise(res => thumbWaiters.push(res));
  thumbBusy++;
  try { return await fn(); } finally {
    thumbBusy--;
    const next = thumbWaiters.shift();
    if (next) next();
  }
}

function makeThumb(file, cacheDir, nativeImage) {
  let st;
  try { st = fs.statSync(file); } catch (_) { return Promise.resolve({ ok: false, error: 'missing' }); }
  if (!st.isFile()) return Promise.resolve({ ok: false, error: 'not a file' });
  if (AUDIO_EXT.includes(path.extname(file).toLowerCase())) return Promise.resolve({ ok: false, error: 'audio' });
  const key = crypto.createHash('sha1').update(file + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex');
  const out = path.join(cacheDir, key + '.jpg');
  const read = () => ({ ok: true, data: 'data:image/jpeg;base64,' + fs.readFileSync(out).toString('base64') });
  try { if (fs.statSync(out).size > 0) return Promise.resolve(read()); } catch (_) {}
  if (thumbInflight.has(out)) return thumbInflight.get(out);
  const job = withSlot(async () => {
    try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
    if (await haveFfmpeg()) {
      const r = await ffmpegThumb(file, out);
      if (r) return read();
    }
    // No ffmpeg (or it could not decode): the OS shell thumbnail (Windows / macOS).
    try {
      if (nativeImage && nativeImage.createThumbnailFromPath) {
        const img = await nativeImage.createThumbnailFromPath(file, { width: 480, height: 270 });
        if (img && !img.isEmpty()) {
          fs.writeFileSync(out, img.toJPEG(80));
          return read();
        }
      }
    } catch (_) {}
    return { ok: false, error: 'no frame' };
  }).finally(() => thumbInflight.delete(out));
  thumbInflight.set(out, job);
  return job;
}

// One frame from an exact timestamp (for multi-frame download rows). Each
// timestamp has its own disk cache entry, so frames are extracted once and
// reused across refreshes, restarts and viewer visits.
function makeFrame(file, cacheDir, nativeImage, at, set = 0) {
  let st;
  try { st = fs.statSync(file); } catch (_) { return Promise.resolve({ ok: false, error: 'missing' }); }
  if (!st.isFile()) return Promise.resolve({ ok: false, error: 'not a file' });
  if (AUDIO_EXT.includes(path.extname(file).toLowerCase())) return Promise.resolve({ ok: false, error: 'audio' });
  const key = crypto.createHash('sha1').update(file + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex');
  const out = path.join(cacheDir, key + '-s' + (set | 0) + '-t' + Number(at).toFixed(1) + '.jpg');
  const read = () => ({ ok: true, data: 'data:image/jpeg;base64,' + fs.readFileSync(out).toString('base64') });
  try { if (fs.statSync(out).size > 0) return Promise.resolve(read()); } catch (_) {}
  if (thumbInflight.has(out)) return thumbInflight.get(out);
  const job = withSlot(async () => {
    try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
    if (await haveFfmpeg()) {
      try {
        await execFile('ffmpeg', ['-v', 'error', '-y', '-ss', String(Number(at).toFixed(2)), '-i', file,
          '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', out], { timeout: 45000, windowsHide: true });
        if (fs.statSync(out).size > 0) return read();
      } catch (_) {}
    }
    return { ok: false, error: 'no frame' };
  }).finally(() => thumbInflight.delete(out));
  thumbInflight.set(out, job);
  return job;
}

// ——— OpenSubtitles ———
const osTokens = new Map(); // credKey -> { token, base, at }
function osCredKey(key, user, pass) {
  return String(user || '') + '\0' + crypto.createHash('sha256').update(String(key || '') + '\0' + String(pass || '')).digest('hex');
}
async function osJson(url, opts) {
  const net=process.versions.electron?require('electron').net:null;
  const request=net?.fetch?net.fetch.bind(net):fetch;
  const res = await request(url, Object.assign({ signal: AbortSignal.timeout(20000) }, opts));
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) {}
  return { status: res.status, ok: res.ok, data, text };
}
async function osLogin(key, user, pass, force) {
  const ck = osCredKey(key, user, pass);
  const hit = !force ? osTokens.get(ck) : null;
  if (hit && Date.now() - hit.at < 12 * 3600 * 1000) return hit;
  const r = await osJson(OS_BASE + '/login', {
    method: 'POST',
    headers: { 'Api-Key': key, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': OS_UA },
    body: JSON.stringify({ username: user, password: pass })
  });
  if (!r.ok || !r.data || !r.data.token) {
    osTokens.delete(ck);
    const msg = (r.data && (r.data.message || r.data.error)) || ('http ' + r.status);
    throw new Error('login failed: ' + String(msg).slice(0, 80));
  }
  // Logged-in users are served from a per-user host (base_url).
  const base = r.data.base_url ? ('https://' + String(r.data.base_url).replace(/^https?:\/\//, '') + '/api/v1') : OS_BASE;
  const out = { token: r.data.token, base: process.env.DECK_OPENSUBS_BASE ? OS_BASE : base, at: Date.now() };
  osTokens.set(ck, out);
  return out;
}
function safeLang(l) { return String(l || '').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 8); }
async function osDownload(p) {
  const key = String((p && p.key) || '').trim();
  if (!key) return { ok: false, error: 'need-key' };
  const fileId = parseInt(p.fileId, 10);
  if (!fileId) return { ok: false, error: 'bad file id' };
  const headers = { 'Api-Key': key, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': OS_UA };
  let base = OS_BASE;
  const hasCreds = !!(p.user && p.pass);
  if (hasCreds) {
    try {
      const lg = await osLogin(key, String(p.user), String(p.pass), false);
      headers.Authorization = 'Bearer ' + lg.token;
      base = lg.base;
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }
  let r;
  try {
    r = await osJson(base + '/download', { method: 'POST', headers, body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }) });
  } catch (e) { return { ok: false, error: 'network error — check connection and retry' }; }
  if ((r.status === 401 || r.status === 403) && hasCreds) {
    osTokens.delete(osCredKey(key, String(p.user), String(p.pass)));
    try {
      const lg = await osLogin(key, String(p.user), String(p.pass), true);
      headers.Authorization = 'Bearer ' + lg.token;
      base = lg.base;
      r = await osJson(base + '/download', { method: 'POST', headers, body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }) });
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }
  if (r.status === 401 || r.status === 403) return { ok: false, error: p.user ? 'bad-login' : 'need-login' };
  if (r.status === 406 || (r.data && r.data.remaining === 0 && !r.data.link)) {
    return { ok: false, error: 'quota', reset: r.data && (r.data.reset_time || r.data.reset_time_utc) };
  }
  if (!r.ok || !r.data || !r.data.link) {
    const msg = (r.data && (r.data.message || r.data.error)) || ('http ' + r.status);
    return { ok: false, error: String(msg).slice(0, 100) };
  }
  let text;
  try {
    let chromiumFetch;
    if(process.versions.electron){const net=require('electron').net;if(net?.fetch)chromiumFetch=net.fetch.bind(net);}
    text = await require('./subtitle-transfer').transfer(r.data.link,{userAgent:OS_UA,chromiumFetch});
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 180) }; }
  if (!text || !/-->/.test(text)) return { ok: false, error: 'downloaded file has no subtitle cues' };
  const out = { ok: true, text, fileName: String(r.data.file_name || 'subtitle.srt'), remaining: r.data.remaining, saved: null };
  // Optional sidecar next to the video so Auto-load finds it next time.
  if (p.saveNextTo && isAbs(String(p.saveNextTo)) && !isUncOrNetworkPath(p.saveNextTo)) {
    try {
      const vp = String(p.saveNextTo);
      const base0 = path.basename(vp).replace(/\.[^.]+$/, '');
      const lang = safeLang(p.lang);
      let dest = path.join(path.dirname(vp), base0 + (lang ? '.' + lang : '') + '.srt');
      if (fs.existsSync(dest)) dest = path.join(path.dirname(vp), base0 + (lang ? '.' + lang : '') + '.' + fileId + '.srt');
      fs.writeFileSync(dest, text, 'utf8');
      out.saved = dest;
    } catch (e) { out.saveError = String((e && e.message) || e).slice(0, 80); }
  }
  return out;
}

function showKeyOfName(file) {
  const raw = String(file || '');
  let base = path.basename(raw).replace(/\.[a-z0-9]{2,5}$/i, '');
  const epTok = /\b(?:\d{1,2}x\d{1,4}|s\d{1,2}[\s._-]*e\d{1,4}|(?:season|episode|ep)\s*\d{1,4})\b/i.exec(base);
  if (epTok && epTok.index > 0) base = base.slice(0, epTok.index);
  let name = base
    .replace(/\b\d{1,2}x\d{1,4}\b/gi, ' ')
    .replace(/\bs\d{1,2}(?:[\s._-]*e\d{1,4})?\b/gi, ' ')
    .replace(/\b(?:season|episode|ep)\s*\d{1,4}\b/gi, ' ')
    .replace(/[[(][^\])]*[\])]/g, ' ')
    .replace(/\b(?:2160p|1080p|720p|576p|480p|4k|uhd|hdr|bluray|blu-ray|brrip|bdrip|webrip|web-dl|webdl|web|hdtv|dvdrip|dvd|x264|x265|h264|h265|hevc|avc|aac|ac3|eac3|dts|ddp?[\s._-]*5[._]1|truehd|atmos|proper|repack|remux|yify|rarbg|amzn|nf|dsnp|hmax)\b/gi, ' ')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!name || /^\d{1,4}$/.test(name)) {
    const parent = path.basename(path.dirname(raw)).replace(/[[(][^\])]*[\])]/g, ' ').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (parent && parent !== '.' && parent !== '..') name = parent;
  }
  return name ? 'show:' + name : '';
}

async function extractPcmEnvelope(file, startSec, durSec) {
  const args = [
    '-hide_banner', '-nostdin', '-v', 'error',
    '-ss', String(Math.max(0, Math.floor(startSec))),
    '-t', String(Math.max(5, Math.floor(durSec))),
    '-i', file,
    '-vn', '-ac', '1', '-ar', '1000', '-f', 's16le', 'pipe:1'
  ];
  try {
    const { stdout } = await execFile('ffmpeg', args, { timeout: 25000, maxBuffer: 4 * 1024 * 1024, encoding: 'buffer', windowsHide: true });
    if (!stdout || stdout.length < 2000) return null;
    const sampleCount = Math.floor(stdout.length / 2);
    const secCount = Math.floor(sampleCount / 1000);
    if (secCount < 10) return null;
    const energy = new Float32Array(secCount);
    const zcr = new Float32Array(secCount);
    for (let s = 0; s < secCount; s++) {
      const base = s * 1000;
      let sumSq = 0, zc = 0, prev = stdout.readInt16LE(base * 2);
      for (let k = 0; k < 1000; k++) {
        const sample = stdout.readInt16LE((base + k) * 2);
        const v = sample / 32768;
        sumSq += v * v;
        if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) zc++;
        prev = sample;
      }
      energy[s] = Math.log10(1e-6 + Math.sqrt(sumSq / 1000));
      zcr[s] = zc / 1000;
    }
    return { energy, zcr, count: secCount };
  } catch (_) {
    return null;
  }
}

function findCorrelatedBlock(a, b, minLen, maxLen, maxLag) {
  if (!a || !b || a.count < minLen || b.count < minLen) return null;
  let best = null;
  for (let lag = -maxLag; lag <= maxLag; lag += 2) {
    const startA = Math.max(0, -lag);
    const endA = Math.min(a.count, b.count - lag);
    if (endA - startA < minLen) continue;
    // Sliding window of size w
    for (const w of [30, 45, 60, 75, 90]) {
      if (w < minLen || w > maxLen || endA - startA < w) continue;
      for (let i = startA; i <= endA - w; i += 2) {
        const j = i + lag;
        let mA = 0, mB = 0;
        for (let k = 0; k < w; k++) { mA += a.energy[i + k]; mB += b.energy[j + k]; }
        mA /= w; mB /= w;
        let num = 0, dA = 0, dB = 0, zDiff = 0;
        for (let k = 0; k < w; k++) {
          const da = a.energy[i + k] - mA, db = b.energy[j + k] - mB;
          num += da * db; dA += da * da; dB += db * db;
          zDiff += Math.abs(a.zcr[i + k] - b.zcr[j + k]);
        }
        if (dA < 1e-4 || dB < 1e-4) continue;
        const corr = (num / Math.sqrt(dA * dB)) - (zDiff / w) * 0.35;
        if (corr >= 0.72 && (!best || corr * Math.sqrt(w) > best.score)) {
          best = { start: i, end: i + w, corr, score: corr * Math.sqrt(w), lag };
        }
      }
    }
  }
  return best;
}

async function acousticSkipDetect(file, durationHint) {
  if (!file || !fs.existsSync(file)) return { ok: false, error: 'file not found' };
  const dur = Number(durationHint) > 60 ? Number(durationHint) : (await probeDurationCached(file)) || 0;
  if (!(dur > 120)) return { ok: false, error: 'duration too short' };
  const dir = path.dirname(file);
  const myShow = showKeyOfName(file);
  let sibling = null;
  try {
    const entries = fs.readdirSync(dir);
    for (const name of entries) {
      const full = path.join(dir, name);
      if (full.toLowerCase() === file.toLowerCase()) continue;
      const ext = path.extname(name).toLowerCase().slice(1);
      if (!MEDIA_EXT.includes(ext)) continue;
      if (myShow && showKeyOfName(full) === myShow) { sibling = full; break; }
    }
  } catch (_) {}

  const headSpan = Math.min(360, Math.floor(dur * 0.35));
  const tailSpan = Math.min(240, Math.floor(dur * 0.25));
  const tailStart = Math.max(0, Math.floor(dur - tailSpan));

  if (sibling) {
    const sibDur = (await probeDurationCached(sibling)) || dur;
    const sibTailStart = Math.max(0, Math.floor(sibDur - tailSpan));
    const [headA, headB, tailA, tailB] = await Promise.all([
      extractPcmEnvelope(file, 0, headSpan),
      extractPcmEnvelope(sibling, 0, Math.min(360, Math.floor(sibDur * 0.35))),
      extractPcmEnvelope(file, tailStart, tailSpan),
      extractPcmEnvelope(sibling, sibTailStart, tailSpan)
    ]);
    let intro = null, recap = null, credits = null;
    const hMatch = findCorrelatedBlock(headA, headB, 20, 120, 90);
    if (hMatch) {
      if (hMatch.start <= 30) intro = { a: 0, b: Math.min(headSpan, hMatch.end) };
      else recap = { a: hMatch.start, b: Math.min(headSpan, hMatch.end) };
    }
    const tMatch = findCorrelatedBlock(tailA, tailB, 20, 120, 60);
    if (tMatch && (tailStart + tMatch.start) >= dur - 600) {
      credits = { a: Math.round(tailStart + tMatch.start), b: Math.round(dur) };
    }
    if (intro || recap || credits) {
      return { ok: true, markers: { intro, recap, credits }, source: 'acoustic', sibling: path.basename(sibling) };
    }
  }
  return { ok: true, markers: null, source: 'acoustic', sibling: sibling ? path.basename(sibling) : null };
}

function stripHtmlTags(raw) {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseEpisodeFromName(fileName) {
  const base = path.basename(String(fileName || '')).replace(/\.[a-z0-9]{2,5}$/i, '');
  let season = null, episode = null;
  const se = base.match(/\bs(\d{1,2})[\s._-]*e(\d{1,3})\b/i) || base.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  if (se) { season = parseInt(se[1], 10); episode = parseInt(se[2], 10); }
  else {
    const epOnly = base.match(/\b(?:episode|ep)[\s._-]*(\d{1,3})\b/i);
    if (epOnly) episode = parseInt(epOnly[1], 10);
  }
  const showKey = showKeyOfName(fileName);
  const show = showKey ? showKey.replace(/^show:/, '') : base.replace(/[._-]+/g, ' ').trim();
  return { show, showKey, season, episode };
}

function readSkipWebCache(cacheFile) {
  try {
    if (!cacheFile || !fs.existsSync(cacheFile)) return {};
    const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) { return {}; }
}

function writeSkipWebCache(cacheFile, map) {
  try {
    if (!cacheFile) return;
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    const keys = Object.keys(map);
    if (keys.length > 300) {
      keys.sort((a, b) => ((map[a] && map[a].ts) || 0) - ((map[b] && map[b].ts) || 0));
      keys.slice(0, keys.length - 300).forEach(k => delete map[k]);
    }
    fs.writeFileSync(cacheFile, JSON.stringify(map), 'utf8');
  } catch (_) {}
}

async function fetchDdgSnippets(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q);
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: AbortSignal.timeout(7500)
    });
    if (!res.ok) return [];
    const html = await res.text();
    const out = [];
    const blocks = html.split(/class="result__body"/i).slice(1, 10);
    for (const b of blocks) {
      const tm = b.match(/class="result__a"[^>]*>([\s\S]*?)<\/a>/i);
      const sm = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
      const um = b.match(/class="result__url"[^>]*>([\s\S]*?)<\/(?:a|span)>/i);
      const title = stripHtmlTags(tm && tm[1]).slice(0, 160);
      const snippet = stripHtmlTags(sm && sm[1]).slice(0, 360);
      const link = stripHtmlTags(um && um[1]).slice(0, 160);
      if (title || snippet) out.push({ source: 'web', title, snippet, url: link });
    }
    return out;
  } catch (_) { return []; }
}

async function fetchWikiSnippets(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const url = 'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&utf8=1&format=json&srlimit=4';
    const res = await fetch(url, {
      headers: { 'User-Agent': OS_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(6500)
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const items = (data && data.query && Array.isArray(data.query.search)) ? data.query.search : [];
    return items.map(it => ({
      source: 'wikipedia',
      title: stripHtmlTags(it.title || '').slice(0, 140),
      snippet: stripHtmlTags(it.snippet || '').slice(0, 340)
    })).filter(x => x.title || x.snippet);
  } catch (_) { return []; }
}

async function fetchTvMazeInfo(show, season, episode) {
  const q = String(show || '').replace(/\b(19|20)\d{2}\b/g, '').trim();
  if (!q) return null;
  try {
    const res = await fetch('https://api.tvmaze.com/singlesearch/shows?q=' + encodeURIComponent(q), {
      headers: { 'User-Agent': OS_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) return null;
    const sh = await res.json().catch(() => null);
    if (!sh || !sh.id) return null;
    const info = {
      name: String(sh.name || '').slice(0, 140),
      runtimeMinutes: Number(sh.averageRuntime || sh.runtime) || 0,
      genres: Array.isArray(sh.genres) ? sh.genres.slice(0, 4) : [],
      summary: stripHtmlTags(sh.summary || '').slice(0, 320)
    };
    if (Number.isFinite(season) && Number.isFinite(episode)) {
      const epRes = await fetch('https://api.tvmaze.com/shows/' + sh.id + '/episodebynumber?season=' + encodeURIComponent(season) + '&number=' + encodeURIComponent(episode), {
        headers: { 'User-Agent': OS_UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(5500)
      }).catch(() => null);
      if (epRes && epRes.ok) {
        const ep = await epRes.json().catch(() => null);
        if (ep) {
          info.episodeTitle = String(ep.name || '').slice(0, 160);
          info.episodeRuntimeMinutes = Number(ep.runtime) || info.runtimeMinutes;
          info.episodeSummary = stripHtmlTags(ep.summary || '').slice(0, 340);
        }
      }
    }
    return info;
  } catch (_) { return null; }
}

async function fetchAniSkipInfo(show, episode, duration) {
  const q = String(show || '').replace(/\b(19|20)\d{2}\b/g, '').trim();
  const ep = Number(episode);
  if (!q || !Number.isFinite(ep) || ep <= 0) return null;
  try {
    const jRes = await fetch('https://api.jikan.moe/v4/anime?q=' + encodeURIComponent(q) + '&limit=1', {
      headers: { 'User-Agent': OS_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    if (!jRes.ok) return null;
    const jData = await jRes.json().catch(() => null);
    const first = jData && Array.isArray(jData.data) && jData.data[0];
    const malId = first && Number(first.mal_id);
    if (!malId) return null;
    const durParam = Number(duration) > 60 ? '&episodeLength=' + Math.round(Number(duration)) : '';
    const aUrl = 'https://api.aniskip.com/v2/skip-times/' + malId + '/' + ep + '?types[]=op&types[]=ed&types[]=recap&types[]=mixed-op&types[]=mixed-ed' + durParam;
    const aRes = await fetch(aUrl, {
      headers: { 'User-Agent': OS_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    if (!aRes.ok) return null;
    const aData = await aRes.json().catch(() => null);
    const results = (aData && aData.found && Array.isArray(aData.results)) ? aData.results : [];
    if (!results.length) return null;
    const out = { malId, title: String(first.title || '').slice(0, 140), intro: null, recap: null, credits: null };
    for (const r of results) {
      const iv = r && r.interval;
      if (!iv || !Number.isFinite(Number(iv.startTime)) || !Number.isFinite(Number(iv.endTime))) continue;
      const range = { start: Math.round(Number(iv.startTime)), end: Math.round(Number(iv.endTime)) };
      const st = String(r.skipType || '').toLowerCase();
      if ((st === 'op' || st === 'mixed-op') && !out.intro) out.intro = range;
      else if (st === 'recap' && !out.recap) out.recap = range;
      else if ((st === 'ed' || st === 'mixed-ed') && !out.credits) out.credits = range;
    }
    return (out.intro || out.recap || out.credits) ? out : null;
  } catch (_) { return null; }
}

async function skipWebSearch(params, cacheFile) {
  const p = Object.assign({}, params || {});
  const parsed = parseEpisodeFromName(p.fileName || p.show || '');
  const show = String(p.show || parsed.show || '').trim();
  const season = p.season != null ? Number(p.season) : parsed.season;
  const episode = p.episode != null ? Number(p.episode) : parsed.episode;
  const duration = Number(p.duration) || 0;
  const seTag = (Number.isFinite(season) && Number.isFinite(episode))
    ? 'S' + String(season).padStart(2, '0') + 'E' + String(episode).padStart(2, '0')
    : (Number.isFinite(episode) ? 'Episode ' + episode : '');
  const query = String(p.query || [show, seTag, 'intro recap credits timestamp duration'].filter(Boolean).join(' ')).trim().slice(0, 180);
  if (!show && !query) return { ok: false, error: 'no show or query' };
  const cacheKey = [show.toLowerCase(), Number.isFinite(season) ? season : '', Number.isFinite(episode) ? episode : '', query.toLowerCase()].join('|');
  const cache = readSkipWebCache(cacheFile);
  const hit = !p.force && cache[cacheKey];
  if (hit && hit.ts && Date.now() - hit.ts < 30 * 24 * 3600 * 1000) {
    if (Date.now() - hit.ts > 6 * 3600 * 1000) {
      hit.ts = Date.now();
      writeSkipWebCache(cacheFile, cache);
    }
    return Object.assign({}, hit.data, { cached: true });
  }
  const altQuery = [show, seTag, 'opening theme intro length recap end credits'].filter(Boolean).join(' ').trim();
  const [ddg1, ddg2, wiki, tvmaze, aniskip] = await Promise.all([
    fetchDdgSnippets(query),
    (!p.query && altQuery && altQuery !== query) ? fetchDdgSnippets(altQuery) : Promise.resolve([]),
    fetchWikiSnippets([show, seTag].filter(Boolean).join(' ')),
    fetchTvMazeInfo(show, season, episode),
    fetchAniSkipInfo(show, episode, duration)
  ]);
  const seen = new Set();
  const results = [];
  for (const item of [...ddg1, ...ddg2, ...wiki]) {
    if (!item || (!item.title && !item.snippet)) continue;
    const sig = (String(item.title || '') + '|' + String(item.snippet || '').slice(0, 80)).toLowerCase();
    if (seen.has(sig)) continue;
    seen.add(sig);
    results.push(item);
    if (results.length >= 10) break;
  }
  const hadError = !(results.length || tvmaze || aniskip);
  const data = {
    ok: true,
    query,
    show,
    season: Number.isFinite(season) ? season : null,
    episode: Number.isFinite(episode) ? episode : null,
    duration: Math.round(duration),
    results,
    tvmaze: tvmaze || null,
    aniskip: aniskip || null,
    hadError
  };
  if (results.length || tvmaze || aniskip) {
    cache[cacheKey] = { ts: Date.now(), data };
    writeSkipWebCache(cacheFile, cache);
  }
  return data;
}

function register(ipcMain, electron, opts) {
  const { dialog, shell, nativeImage, app } = electron;
  const resolve = opts.resolve; // url | path -> absolute path or null
  const cacheDir = path.join(app.getPath('userData'), 'thumbs');
  ipcMain.handle('media-pick', async () => {
    try {
      const w = opts.getWin && opts.getWin();
      const r = await dialog.showOpenDialog(w && !w.isDestroyed() ? w : undefined, {
        title: 'Open media or reference files',
        filters: [{ name: 'Media and reference files', extensions: [...MEDIA_EXT,'pdf','doc','docx','xls','xlsx','ppt','pptx','odt','ods','odp','epub','txt','md','csv','png','jpg','jpeg','gif','webp','bmp','avif','tif','tiff','heic'] }, { name: 'Video and audio', extensions: MEDIA_EXT }, { name: 'All files', extensions: ['*'] }],
        properties: ['openFile', 'multiSelections']
      });
      if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
      return { ok: true, files: r.filePaths };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  });
  ipcMain.handle('local-thumb', async (_e, target) => {
    try {
      const file = resolve(target);
      if (!file) return { ok: false, error: 'no path' };
      return await makeThumb(file, cacheDir, nativeImage);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
  ipcMain.handle('local-reveal', async (_e, target) => {
    try {
      if (isUncOrNetworkPath(target)) return { ok: false, error: 'network paths are not allowed' };
      const file = resolve(target);
      if (!file) return { ok: false, error: 'no path' };
      if (isUncOrNetworkPath(file) || hasUnsafePathSuffix(target, file)) return { ok: false, error: 'network paths are not allowed' };
      if (!fs.existsSync(file)) {
        // Moved or deleted: open the folder it lived in, if that is still there.
        const dir = path.dirname(file);
        if (!isUncOrNetworkPath(dir) && fs.existsSync(dir)) { await shell.openPath(dir); return { ok: true, missing: true }; }
        return { ok: false, error: 'missing' };
      }
      shell.showItemInFolder(file);
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
  ipcMain.handle('local-open', async (_e, target) => {
    try {
      if (isUncOrNetworkPath(target)) return { ok: false, error: 'network paths are not allowed' };
      const file = resolve(target);
      if (!file) return { ok: false, error: 'not found' };
      if (isUncOrNetworkPath(file)) return { ok: false, error: 'network paths are not allowed' };
      // Media goes to its default player; never launch programs or scripts.
      if (isBlockedOpenPath(target, file)) return { ok: false, error: 'not a media file' };
      if (!fs.existsSync(file)) return { ok: false, error: 'not found' };
      const err = await shell.openPath(file);
      return err ? { ok: false, error: String(err).slice(0, 100) } : { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
  ipcMain.handle('local-exists', async (_e, target) => {
    try { const file = resolve(target); return { ok: true, exists: !!(file && fs.existsSync(file)), path: file || null }; } catch (e) { return { ok: false }; }
  });
  const getDeviceName = (opts && typeof opts.getDeviceName === 'function')
    ? opts.getDeviceName
    : () => os.hostname() || 'This PC';
  ipcMain.handle('local-exists-batch', async (_e, targets) => {
    const devName = String(getDeviceName() || '').trim() || os.hostname() || 'This PC';
    try {
      const list = Array.isArray(targets) ? targets.slice(0, 600) : [];
      const results = {};
      const checkOne = async (raw) => {
        const file = resolve(raw);
        if (!file) { results[raw] = false; return; }
        let timer;
        try {
          await Promise.race([
            fs.promises.access(file, fs.constants.F_OK),
            new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 1500); if (timer.unref) timer.unref(); })
          ]);
          results[raw] = true;
        } catch (_) {
          results[raw] = false;
        } finally {
          if (timer) clearTimeout(timer);
        }
      };
      const CONCURRENCY = 16;
      let cursor = 0;
      const workers = Array.from({ length: Math.min(CONCURRENCY, list.length) }, async () => {
        while (cursor < list.length) {
          const raw = String(list[cursor++] || '');
          if (!raw) continue;
          await checkOne(raw);
        }
      });
      await Promise.all(workers);
      return {
        ok: true,
        results,
        deviceName: devName,
        platform: process.platform,
        arch: process.arch
      };
    } catch (e) {
      return { ok: false, results: {}, deviceName: devName };
    }
  });
  ipcMain.handle('device-info', async () => ({
    ok: true,
    deviceName: String(getDeviceName() || '').trim() || os.hostname() || 'This PC',
    platform: process.platform,
    arch: process.arch
  }));
  ipcMain.handle('subs-os-download', async (_e, p) => {
    try {
      p = Object.assign({}, p || {});
      if (p.saveNextTo) p.saveNextTo = resolve(p.saveNextTo);
      return await osDownload(p);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
  ipcMain.handle('subs-os-search',async(_e,p)=>{
    try{const url=new URL(String(p?.url||'')),base=new URL(OS_BASE);
      if(url.origin!==base.origin||url.pathname!==base.pathname.replace(/\/$/,'')+'/subtitles')return {ok:false,error:'Invalid subtitle search endpoint'};
      return await osJson(url.href,{headers:{'Api-Key':String(p?.headers?.['Api-Key']||'').trim(),Accept:'application/json','User-Agent':OS_UA}});
    }catch(error){return {ok:false,error:'Subtitle search connection failed. Check the connection and retry.'};}
  });
  ipcMain.handle('local-acoustic-skip', async (_e, p) => {
    try {
      const target = (p && (p.target || p.file || p.url)) || p;
      if (isUncOrNetworkPath(target)) return { ok: false, error: 'network paths are not allowed' };
      const file = resolve(target);
      if (!file || isUncOrNetworkPath(file)) return { ok: false, error: 'no path' };
      return await acousticSkipDetect(file, p && p.duration);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
  });
  const skipWebCacheFile = path.join(app.getPath('userData'), 'skip-web-cache.json');
  ipcMain.handle('local-skip-web-search', async (_e, p) => {
    try {
      return await skipWebSearch(p || {}, skipWebCacheFile);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
  });
}

module.exports = { register, thumbAt, frameTimes, probeDurationCached, osDownload, makeThumb, makeFrame, acousticSkipDetect, findCorrelatedBlock, skipWebSearch, parseEpisodeFromName };
