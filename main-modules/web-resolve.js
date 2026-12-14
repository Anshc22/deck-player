// Playable media for arbitrary web pages, after the renderer's own page scrape
// comes up empty (players that fetch their stream with JavaScript, signed
// URLs, sites with a dedicated extractor):
//   • yt-dlp: optional helper, downloaded on request into userData/bin (or
//     found on PATH). `yt-dlp -J` gives the stream URL plus the headers the
//     CDN expects; DASH/HLS sites answer with their manifest so audio and
//     video stay together in one URL the native player can take.
//   • Network sniff: the page loads in a hidden, muted, sandboxed window; the
//     first media response (HLS/DASH manifest first, then a whole audio /
//     video file) is the answer. Ad hosts and stream segments are ignored.
// IPC:
//   web-sniff { url }                 -> { ok, url, ext, headers, title, via:'sniff' }
//   ytdlp-resolve { url }             -> { ok, url, ext, headers, title, thumb, duration, live, via:'yt-dlp' }
//   ytdlp-status                      -> { ok, installed, own, path, version }
//   ytdlp-install / ytdlp-update / ytdlp-remove -> status (+ error)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const videoRuntime = require('./ytdlp-runtime');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const AD_RE = /(doubleclick|googlesyndication|googleadservices|imasdk|adservice|adnxs|moatads|springserve|spotxchange|pubmatic|rubiconproject|criteo|teads|vast|\/ads?\/|[?&/]preroll|adsystem)/i;
const SEGMENT_RE = /\.(ts|m4s|m4f|m4v_seg|cmfv|cmfa|aac_seg|vtt|webvtt|key)(\?|#|$)/i;
const FILE_EXT_RE = /\.(mp4|m4v|webm|mov|ogv|mkv|mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav)(\?|#|$)/i;
const CT_EXT = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/ogg': 'ogv', 'video/x-matroska': 'mkv',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac',
  'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm'
};
const DL_ASSET = process.platform === 'win32'
  ? 'yt-dlp.exe'
  : process.platform === 'darwin'
    ? 'yt-dlp_macos'
    : 'yt-dlp_linux';
const DL_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + DL_ASSET;
const SUMS_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS';

// Formats Chromium + hls.js / dash.js can take, best first; split streams
// last (chooseStream then falls back to their manifest).
const FORMAT = 'b[ext=mp4]/b[ext=webm]/b[protocol*=m3u8]/b[ext=m4a]/b[ext=mp3]/b[ext=ogg]/b[ext=opus]/b[ext=flac]/b[ext=wav]/b/bv*+ba';
const PLAYABLE_EXT = /^(mp4|m4v|webm|mov|ogv|mkv|mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav)$/;

let electronRef = null;
let binDir = null;
let found = null;          // cached { path, own, version } | false
let busy = null;           // install/update promise

const errText = (e) => String((e && e.message) || e || 'failed').slice(0, 160);
const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u) && u.length < 4096;

// ——— yt-dlp ———
function ownPath() { return path.join(binDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'); }
const liveChildren = new Set();
function killChildren() {
  for (const c of liveChildren) { try { c.kill('SIGKILL'); } catch (_) {} }
  liveChildren.clear();
}
function run(bin, args, ms, maxBuffer) {
  return new Promise((resolve) => {
    const child = cp.execFile(bin, args, { timeout: ms || 60000, maxBuffer: maxBuffer || 64 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        liveChildren.delete(child);
        resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
      });
    if (child) liveChildren.add(child);
  });
}
async function locate(force) {
  if (found !== null && !force) return found;
  found = false;
  const own = ownPath();
  if (fs.existsSync(own)) {
    const r = await run(own, ['--version'], 20000);
    if (!r.err) found = { path: own, own: true, version: r.stdout.trim() };
  }
  if (!found) {
    const r = await run('yt-dlp', ['--version'], 20000);
    if (!r.err && r.stdout.trim()) found = { path: 'yt-dlp', own: false, version: r.stdout.trim() };
  }
  return found;
}
async function status(force) {
  const f = await locate(force);
  return f ? { ok: true, installed: true, own: f.own, path: f.path, version: f.version, busy: !!busy } : { ok: true, installed: false, busy: !!busy };
}
function parseSha256Sum(sumsText, assetName = DL_ASSET) {
  const target = String(assetName || '').trim();
  if (!target) return null;
  for (const rawLine of String(sumsText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = /^([a-fA-F0-9]{64})\s+\*?([^\s]+)$/.exec(line);
    if (m && path.posix.basename(m[2]) === target) return m[1].toLowerCase();
  }
  return null;
}
async function download() {
  fs.mkdirSync(binDir, { recursive: true });
  const part = ownPath() + '.part';
  try {
    const sumsRes = await fetch(SUMS_URL, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!sumsRes.ok) throw new Error('checksum download failed (HTTP ' + sumsRes.status + ')');
    const sumsText = await sumsRes.text();
    const expectedHash = parseSha256Sum(sumsText, DL_ASSET);
    if (!expectedHash) throw new Error('missing SHA-256 checksum for ' + DL_ASSET);
    // Pin the binary download to the exact redirected release tag of SHA2-256SUMS
    // so a release published mid-download cannot cause a mismatch.
    let assetUrl = DL_URL;
    try {
      const resolvedSums = new URL(sumsRes.url || SUMS_URL);
      if (resolvedSums.protocol === 'https:' && /github\.com$|githubusercontent\.com$/i.test(resolvedSums.hostname)) {
        assetUrl = new URL(DL_ASSET, resolvedSums).href;
      }
    } catch (_) {}
    const res = await fetch(assetUrl, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(180000) });
    if (!res.ok) throw new Error('download failed (HTTP ' + res.status + ')');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024 * 1024) throw new Error('download looked wrong (' + buf.length + ' bytes)');
    const actualHash = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
    if (actualHash !== expectedHash) {
      throw new Error('SHA-256 verification failed for ' + DL_ASSET);
    }
    fs.writeFileSync(part, buf);
    if (process.platform !== 'win32') fs.chmodSync(part, 0o755);
    const dest = ownPath(), bak = dest + '.bak';
    const hadOld = fs.existsSync(dest);
    try {
      if (hadOld) { try { fs.rmSync(bak, { force: true }); } catch (_) {} fs.renameSync(dest, bak); }
      fs.renameSync(part, dest);
      if (hadOld) { try { fs.rmSync(bak, { force: true }); } catch (_) {} }
    } catch (swapErr) {
      if (hadOld && !fs.existsSync(dest) && fs.existsSync(bak)) { try { fs.renameSync(bak, dest); } catch (_) {} }
      throw swapErr;
    }
  } catch (err) {
    try { fs.rmSync(part, { force: true }); } catch (_) {}
    throw err;
  }
}
function exclusive(fn) {
  if (busy) return busy;
  busy = (async () => {
    let err = null;
    try { await fn(); } catch (e) { err = e; }
    busy = null;
    const s = await status(true);
    return err ? Object.assign(s, { ok: false, error: errText(err) }) : s;
  })();
  return busy;
}
const install = () => exclusive(async()=>{await download();await videoRuntime.ensure(binDir);});
const update = () => exclusive(async () => {
  const f = await locate(true);
  // Our copy is replaced wholesale (works even when -U can't self-update);
  // a PATH copy belongs to the user's package manager: ask it to self-update.
  if (!f || f.own) {await download();return videoRuntime.ensure(binDir);}
  const r = await run(f.path, ['-U'], 180000);
  if (r.err) throw new Error((r.stderr || r.stdout || errText(r.err)).trim().split(/\r?\n/).pop());
  await videoRuntime.ensure(binDir);
});
const remove = () => exclusive(async () => { fs.rmSync(ownPath(), { force: true }); });

function pickHeaders(h, page) {
  const out = {};
  h = h || {};
  ['User-Agent', 'Referer', 'Origin'].forEach((k) => {
    const v = h[k] || h[k.toLowerCase()];
    if (v) out[k] = String(v);
  });
  if (!out.Referer && page) out.Referer = page;
  return out;
}
// The one URL the native player can take for this extraction: a manifest
// when the site splits audio and video, else a muxed file / variant.
function chooseStream(j) {
  const proto = (f) => String((f && f.protocol) || '');
  const asManifest = (f) => {
    if (!f || !f.manifest_url) return null;
    if (/m3u8/.test(proto(f))) return { url: f.manifest_url, ext: 'm3u8', f };
    if (/dash/.test(proto(f))) return { url: f.manifest_url, ext: 'mpd', f };
    return null;
  };
  const direct = (f) => {
    if (!f || !f.url) return null;
    const p = proto(f);
    if (/m3u8/.test(p)) return { url: f.url, ext: 'm3u8', f };
    if (/dash/.test(p)) return f.manifest_url ? { url: f.manifest_url, ext: 'mpd', f } : null;
    const ext = String(f.ext || 'mp4').toLowerCase();
    if ((/^https?$/.test(p) || !p) && PLAYABLE_EXT.test(ext)) return { url: f.url, ext, f };
    return null;   // rtmp, f4m, ism, avi / flv / wmv…
  };
  if (j.url) { const d = direct(j); if (d) return d; }
  const req = Array.isArray(j.requested_formats) ? j.requested_formats : [];
  for (const f of req) { const m = asManifest(f); if (m) return m; }
  // Split streams without a manifest: best muxed format the site offers.
  const fmts = (Array.isArray(j.formats) ? j.formats : []).slice().reverse();
  for (const f of fmts) {
    if (f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none') { const d = direct(f); if (d) return d; }
  }
  for (const f of fmts) { const m = asManifest(f); if (m) return m; }
  for (const f of fmts) { if (f.acodec && f.acodec !== 'none') { const d = direct(f); if (d) return d; } }
  return null;
}
async function ytdlpResolve(url) {
  if (!isHttp(url)) return { ok: false, error: 'bad url' };
  const f = await locate();
  if (!f) return { ok: false, error: 'yt-dlp not installed', missing: true };
  const runtime = await videoRuntime.argsFor(url, binDir);
  const r = await run(f.path, ['--ignore-config', '-J', ...runtime, '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '15', '-f', FORMAT, '--', url], 60000);
  if (r.err) {
    const line = (r.stderr || errText(r.err)).trim().split(/\r?\n/).filter(l => /ERROR/.test(l)).pop() || (r.stderr || errText(r.err)).trim().split(/\r?\n/).pop();
    const msg = String(line || 'yt-dlp failed').replace(/^ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*/, '').replace(/\s*\(caused by[\s\S]*$/i, '').replace(/;\s*please report[\s\S]*$/i, '');
    if (/unsupported url/i.test(msg)) return { ok: false, error: 'site not supported by yt-dlp' };
    if (/drm/i.test(msg)) return { ok: false, error: 'DRM-protected (cannot be played outside the site)', drm: true };
    return { ok: false, error: msg.slice(0, 160) };
  }
  let j;
  try { j = JSON.parse(r.stdout); } catch (_) { return { ok: false, error: 'yt-dlp gave unreadable output' }; }
  if (j && j._type === 'playlist' && Array.isArray(j.entries)) j = j.entries.find(Boolean) || null;
  if (!j) return { ok: false, error: 'no video on that page' };
  const s = chooseStream(j);
  if (!s) return { ok: false, error: 'only formats the player cannot take (rtmp / split streams)' };
  return {
    ok: true, via: 'yt-dlp', url: s.url, ext: s.ext,
    headers: pickHeaders((s.f && s.f.http_headers) || j.http_headers, url),
    title: j.title || j.fulltitle || null, thumb: j.thumbnail || null,
    duration: j.duration || null, live: !!j.is_live
  };
}

// ——— Network sniff ———
let sniffChain = Promise.resolve();
function classify(url, ct, len, code) {
  if (!isHttp(url) || AD_RE.test(url)) return null;
  if (code && (code < 200 || code >= 400)) return null;
  ct = String(ct || '').toLowerCase().split(';')[0].trim();
  if (/\.m3u8(\?|#|$)/i.test(url) || /mpegurl/.test(ct)) return { ext: 'm3u8', rank: 0 };
  if (/\.mpd(\?|#|$)/i.test(url) || ct === 'application/dash+xml') return { ext: 'mpd', rank: 0 };
  if (SEGMENT_RE.test(url) || ct === 'video/mp2t' || ct === 'video/iso.segment') return null;
  const m = FILE_EXT_RE.exec(url);
  const ext = (m && m[1].toLowerCase()) || CT_EXT[ct] || null;
  if (!ext) return null;
  if (!/^(video|audio)\//.test(ct) && !m) return null;
  // Tiny whole files are UI sounds / loops; a 206 is a range of a big file.
  if (code !== 206 && len && len < 300 * 1024) return null;
  return { ext, rank: /^audio\//.test(ct) || /^(mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav)$/.test(ext) ? 2 : 1 };
}
const KICK_PLAY = '(() => {' +
  'try { document.querySelectorAll("video, audio").forEach(v => { try { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }); } catch (e) {}' +
  'try { const sel = [".vjs-big-play-button", ".jw-display-icon-display", ".jw-icon-display", ".plyr__control--overlaid", ".fp-play", ".mejs__overlay-button", ".ytp-large-play-button", "[class*=play-button]", "[class*=playButton]", "[class*=PlayButton]", "button[aria-label*=Play i]", "[role=button][aria-label*=Play i]", "button[title*=Play i]", ".play", "#play"];' +
  '  for (const s of sel) { const el = document.querySelector(s); if (el && el.offsetParent !== null) { el.click(); break; } } } catch (e) {}' +
  'try { const v = Array.from(document.querySelectorAll("video, audio, video source, audio source")).map(v => v.currentSrc || v.src).find(s => s && /^https?:/i.test(s)); return v || null; } catch (e) { return null; }' +
  '})()';
function sniffOnce(pageUrl, ms) {
  return new Promise((resolve) => {
    const { BrowserWindow, session } = electronRef;
    let done = false, win = null, sesh = null, best = null, settle = null, domSrc = null, kicks = [];
    const filt = { urls: ['http://*/*', 'https://*/*'] };
    const onDl = (ev, item) => {
      try {
        const c = classify(item.getURL(), item.getMimeType(), item.getTotalBytes(), 200);
        if (c) offer(item.getURL(), c, item.getURL());
      } catch (_) {}
      try { ev.preventDefault(); } catch (_) {}
    };
    const finish = (out) => {
      if (done) return;
      done = true;
      [timer, settle].concat(kicks).forEach(t => { try { clearTimeout(t); } catch (_) {} });
      try { if (sesh) sesh.webRequest.onResponseStarted(filt, null); } catch (_) {}
      try { if (sesh) sesh.removeListener('will-download', onDl); } catch (_) {}
      let title = null;
      try { if (win && !win.isDestroyed()) title = win.webContents.getTitle() || null; } catch (_) {}
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (_) {}
      if (out && out.ok) out.title = title && !/^https?:/i.test(title) ? title : null;
      resolve(out);
    };
    const hit = () => finish({ ok: true, via: 'sniff', url: best.url, ext: best.ext, headers: pickHeaders({ 'User-Agent': UA, Referer: best.referrer || pageUrl }, pageUrl) });
    function offer(url, c, referrer) {
      if (done) return;
      if (best && best.rank <= c.rank) return;
      best = { url, ext: c.ext, rank: c.rank, referrer };
      clearTimeout(settle);
      // A manifest is the answer; a whole file waits briefly in case the
      // player's manifest is about to follow (the file may be a teaser).
      settle = setTimeout(hit, c.rank === 0 ? 250 : 2000);
    }
    const timer = setTimeout(() => {
      if (best) return hit();
      if (domSrc) {
        const m = FILE_EXT_RE.exec(domSrc) || /\.(m3u8|mpd)(\?|#|$)/i.exec(domSrc);
        if (m) return finish({ ok: true, via: 'sniff', url: domSrc, ext: m[1].toLowerCase(), headers: pickHeaders({ 'User-Agent': UA }, pageUrl) });
      }
      finish({ ok: false, error: 'no media request within ' + Math.round(ms / 1000) + ' s (page may need a click or a login)' });
    }, ms);
    try {
      sesh = session.fromPartition('persist:web-sniff');
      try { sesh.setUserAgent(UA); } catch (_) {}
      sesh.webRequest.onResponseStarted(filt, (d) => {
        try {
          const h = d.responseHeaders || {};
          const get = (k) => { const key = Object.keys(h).find(x => x.toLowerCase() === k); const v = key ? h[key] : null; return Array.isArray(v) ? v[0] : v; };
          const c = classify(d.url, get('content-type'), parseInt(get('content-length') || '0', 10) || 0, d.statusCode);
          if (c) offer(d.url, c, d.referrer);
        } catch (_) {}
      });
      sesh.on('will-download', onDl);
      win = new BrowserWindow({
        show: false, width: 1280, height: 800, autoHideMenuBar: true, backgroundColor: '#000000',
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'persist:web-sniff', backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
      });
      try { win.webContents.setAudioMuted(true); } catch (_) {}
      try { win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); } catch (_) {}
      try { win.webContents.on('will-prevent-unload', (e) => e.preventDefault()); } catch (_) {}
      const kick = async () => {
        if (done || !win || win.isDestroyed()) return;
        try {
          const frames = win.webContents.mainFrame.framesInSubtree || [win.webContents.mainFrame];
          for (const fr of frames) {
            try { const s = await fr.executeJavaScript(KICK_PLAY, true); if (s && !domSrc) domSrc = s; } catch (_) {}
          }
        } catch (_) {}
      };
      win.webContents.on('did-finish-load', () => { kicks.push(setTimeout(kick, 600), setTimeout(kick, 3500), setTimeout(kick, 8000)); });
      win.webContents.on('did-fail-load', (_e, code, desc, _u, isMain) => { if (isMain && code !== -3) finish({ ok: false, error: 'page failed to load (' + (desc || code) + ')' }); });
      win.loadURL(pageUrl, { userAgent: UA }).catch(() => {});
    } catch (e) { finish({ ok: false, error: errText(e) }); }
  });
}
function sniff(url, ms) {
  if (!isHttp(url)) return Promise.resolve({ ok: false, error: 'bad url' });
  const job = sniffChain.then(() => sniffOnce(url, Math.max(5000, Math.min(60000, ms || 25000))));
  sniffChain = job.catch(() => null).then(() => null);
  return job;
}

function register(ipcMain, electron, opts) {
  electronRef = electron;
  binDir = path.join(electron.app.getPath('userData'), 'bin');
  const wrap = (fn) => async (_e, p) => { try { return await fn(p || {}); } catch (e) { return { ok: false, error: errText(e) }; } };
  ipcMain.handle('web-sniff', wrap((p) => sniff(p.url, p.ms)));
  ipcMain.handle('ytdlp-resolve', wrap((p) => ytdlpResolve(p.url)));
  ipcMain.handle('ytdlp-status', wrap((p) => status(!!p.force)));
  ipcMain.handle('ytdlp-install', wrap(() => install()));
  ipcMain.handle('ytdlp-update', wrap(() => update()));
  ipcMain.handle('ytdlp-remove', wrap(() => remove()));
}

module.exports = { register, classify, chooseStream, sniff, ytdlpResolve, status, parseSha256Sum, runtimeArgs:url=>videoRuntime.argsFor(url,binDir) };
