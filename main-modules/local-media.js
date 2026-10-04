// Local media helpers for the main process: native multi-file open dialog
// (returns real paths, so files survive restarts, resume and subtitle lookup
// work), frame thumbnails for local videos (ffmpeg, cached on disk; falls back
// to the OS shell thumbnail), "Show in folder", and OpenSubtitles downloads
// (login + download + optional .srt saved next to the video).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const child_process = require('child_process');
const util = require('util');

const execFile = util.promisify(child_process.execFile);
const MEDIA_EXT = ['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'ts', 'm2ts', 'mpg', 'mpeg', 'wmv', 'flv', 'ogv', '3gp',
  'mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wma'];
const AUDIO_EXT = ['.mp3', '.m4a', '.m4b', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav', '.wma'];
const OS_BASE = process.env.DECK_OPENSUBS_BASE || 'https://api.opensubtitles.com/api/v1';
const OS_UA = 'Deck v1.2';

function isAbs(p) { return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/'); }

// ——— Thumbnails ———
let ffmpegOk = null;
async function haveFfmpeg() {
  if (ffmpegOk != null) return ffmpegOk;
  try { await execFile('ffmpeg', ['-version'], { timeout: 8000 }); ffmpegOk = true; } catch (_) { ffmpegOk = false; }
  return ffmpegOk;
}
async function probeDuration(file) {
  try {
    const r = await execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeout: 15000 });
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
async function ffmpegThumb(file, out) {
  const dur = await probeDuration(file);
  const at = thumbAt(dur);
  const run = (t) => execFile('ffmpeg', ['-v', 'error', '-y', '-ss', String(t.toFixed(2)), '-i', file,
    '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', out], { timeout: 45000 });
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

// ——— OpenSubtitles ———
const osTokens = new Map(); // user -> { token, base, at }
async function osJson(url, opts) {
  const res = await fetch(url, Object.assign({ signal: AbortSignal.timeout(20000) }, opts));
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) {}
  return { status: res.status, ok: res.ok, data, text };
}
async function osLogin(key, user, pass) {
  const hit = osTokens.get(user);
  if (hit && Date.now() - hit.at < 12 * 3600 * 1000) return hit;
  const r = await osJson(OS_BASE + '/login', {
    method: 'POST',
    headers: { 'Api-Key': key, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': OS_UA },
    body: JSON.stringify({ username: user, password: pass })
  });
  if (!r.ok || !r.data || !r.data.token) {
    const msg = (r.data && (r.data.message || r.data.error)) || ('http ' + r.status);
    throw new Error('login failed: ' + String(msg).slice(0, 80));
  }
  // Logged-in users are served from a per-user host (base_url).
  const base = r.data.base_url ? ('https://' + String(r.data.base_url).replace(/^https?:\/\//, '') + '/api/v1') : OS_BASE;
  const out = { token: r.data.token, base: process.env.DECK_OPENSUBS_BASE ? OS_BASE : base, at: Date.now() };
  osTokens.set(user, out);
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
  if (p.user && p.pass) {
    try {
      const lg = await osLogin(key, String(p.user), String(p.pass));
      headers.Authorization = 'Bearer ' + lg.token;
      base = lg.base;
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }
  let r;
  try {
    r = await osJson(base + '/download', { method: 'POST', headers, body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }) });
  } catch (e) { return { ok: false, error: 'network error — check connection and retry' }; }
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
    const f = await fetch(r.data.link, { headers: { 'User-Agent': OS_UA }, signal: AbortSignal.timeout(30000) });
    if (!f.ok) return { ok: false, error: 'download failed: http ' + f.status };
    const buf = Buffer.from(await f.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return { ok: false, error: 'subtitle file is larger than 4 MB' };
    text = buf.toString('utf8');
    if (text.indexOf('�') >= 0) text = buf.toString('latin1');
  } catch (e) { return { ok: false, error: 'download failed: ' + String((e && e.message) || e).slice(0, 80) }; }
  if (!text || !/-->/.test(text)) return { ok: false, error: 'downloaded file has no subtitle cues' };
  const out = { ok: true, text, fileName: String(r.data.file_name || 'subtitle.srt'), remaining: r.data.remaining, saved: null };
  // Optional sidecar next to the video so Auto-load finds it next time.
  if (p.saveNextTo && isAbs(String(p.saveNextTo))) {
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

function register(ipcMain, electron, opts) {
  const { dialog, shell, nativeImage, app } = electron;
  const resolve = opts.resolve; // url | path -> absolute path or null
  const cacheDir = path.join(app.getPath('userData'), 'thumbs');
  ipcMain.handle('media-pick', async () => {
    try {
      const w = opts.getWin && opts.getWin();
      const r = await dialog.showOpenDialog(w && !w.isDestroyed() ? w : undefined, {
        title: 'Open media files',
        filters: [{ name: 'Video and audio', extensions: MEDIA_EXT }, { name: 'All files', extensions: ['*'] }],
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
      const file = resolve(target);
      if (!file) return { ok: false, error: 'no path' };
      if (!fs.existsSync(file)) {
        // Moved or deleted: open the folder it lived in, if that is still there.
        const dir = path.dirname(file);
        if (fs.existsSync(dir)) { await shell.openPath(dir); return { ok: true, missing: true }; }
        return { ok: false, error: 'missing' };
      }
      shell.showItemInFolder(file);
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
  ipcMain.handle('local-open', async (_e, target) => {
    try {
      const file = resolve(target);
      if (!file || !fs.existsSync(file)) return { ok: false, error: 'not found' };
      const err = await shell.openPath(file);
      return err ? { ok: false, error: String(err).slice(0, 100) } : { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
  ipcMain.handle('local-exists', async (_e, target) => {
    try { const file = resolve(target); return { ok: true, exists: !!(file && fs.existsSync(file)), path: file || null }; } catch (e) { return { ok: false }; }
  });
  ipcMain.handle('subs-os-download', async (_e, p) => {
    try {
      p = Object.assign({}, p || {});
      if (p.saveNextTo) p.saveNextTo = resolve(p.saveNextTo);
      return await osDownload(p);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
  });
}

module.exports = { register, thumbAt, osDownload, makeThumb };
