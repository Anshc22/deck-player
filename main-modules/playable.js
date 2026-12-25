// Makes any local file playable in Chromium, the way VLC would play it.
//   • media-probe: one ffprobe per file (streams, codecs, chapters) with a
//     plan: what Chromium can't play (AC-3 / E-AC-3 / DTS / TrueHD sound,
//     MPEG-4 ASP / MPEG-2 / VC-1 video, AVI / TS / WMV containers).
//   • playable-start: converts what's needed into a cached .mkv (video copied
//     as is, only the unsupported parts re-encoded) and reports progress.
//     The copy is served under the original file's identity (media-sources
//     serveAs), so resume, subtitles and Show in folder keep working.
//   • /__aud/<token>?t=&a=: live AAC of one audio track from a given second,
//     so the picture has sound while the copy is still being made.
//   • subs-embedded-all: every text subtitle track in one ffmpeg pass (cached).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const util = require('util');

const execFile = util.promisify(cp.execFile);
const trackedProcs = new Set();
function execFileTracked(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const child = cp.execFile(cmd, args, opts, (err, stdout, stderr) => {
      trackedProcs.delete(child);
      if (err) reject(err);
      else resolve({ stdout, stderr });
    });
    if (child) trackedProcs.add(child);
  });
}
let probeBusy = 0;
const probeWaiters = [];
async function withProbeSlot(fn) {
  if (probeBusy >= 2) await new Promise(res => probeWaiters.push(res));
  probeBusy++;
  try { return await fn(); } finally {
    probeBusy--;
    const next = probeWaiters.shift();
    if (next) next();
  }
}
const BG_QUEUE_CAP = 6;
const SAFE_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
const SAFE_VIDEO = new Set(['h264', 'hevc', 'vp8', 'vp9', 'av1', 'theora']);
const SAFE_FORMAT = /^(mov,mp4|matroska|ogg|wav|mp3|flac|aac)/;
const TEXT_SUBS = new Set(['subrip', 'ass', 'ssa', 'mov_text', 'webvtt', 'srt', 'text', 'utf8', 'microdvd', 'subviewer', 'jacosub', 'sami', 'realtext', 'mpl2', 'pjs', 'vplayer', 'stl']);
const CODEC_NAMES = {
  ac3: 'Dolby Digital (AC-3)', eac3: 'Dolby Digital Plus (E-AC-3)', dts: 'DTS', truehd: 'Dolby TrueHD', mlp: 'MLP',
  aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', mp2: 'MPEG audio', wmav2: 'WMA', wmapro: 'WMA Pro',
  alac: 'ALAC', pcm_s16le: 'PCM', pcm_s24le: 'PCM', pcm_bluray: 'PCM (Blu-ray)', pcm_dvd: 'PCM (DVD)',
  h264: 'H.264', hevc: 'HEVC (H.265)', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', mpeg4: 'MPEG-4 (Xvid / DivX)', mpeg2video: 'MPEG-2',
  mpeg1video: 'MPEG-1', vc1: 'VC-1', wmv3: 'WMV', msmpeg4v3: 'DivX 3', theora: 'Theora',
  subrip: 'SRT', ass: 'ASS', ssa: 'SSA', mov_text: 'MP4 text', webvtt: 'WebVTT', hdmv_pgs_subtitle: 'PGS (picture)', dvd_subtitle: 'VobSub (picture)', dvb_subtitle: 'DVB (picture)'
};
const CACHE_CAP = 15 * 1024 * 1024 * 1024;
const CACHE_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

let cacheDir = null, subDir = null;
let ctx = { getWin: () => null, getPort: () => 0, media: null, resolve: () => null };
const probes = new Map();     // statKey -> Promise<info> (LRU capped)
const jobs = new Map();       // out path -> job
const subCache = new Map();   // statKey -> Promise<result> (LRU capped; disk cache backs it)
const liveProcs = new Map();  // pid -> { proc, file } (live sound streams)
const PROBE_CACHE_MAX = 120;
const SUB_CACHE_MAX = 20;
function mapSetLru(map, key, val, max) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > max) map.delete(map.keys().next().value);
}

const codecName = (c) => CODEC_NAMES[c] || String(c || '?').toUpperCase();
function chLabel(ch) { return ch === 1 ? 'mono' : ch === 2 ? 'stereo' : ch === 6 ? '5.1' : ch === 8 ? '7.1' : ch === 3 ? '2.1' : ch ? ch + ' ch' : ''; }
function statKey(file) { const st = fs.statSync(file); return file + '|' + st.size + '|' + Math.round(st.mtimeMs); }
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 20);
const tag = (s, k) => String((s && s.tags && (s.tags[k] || s.tags[k.toUpperCase()] || s.tags[k.charAt(0).toUpperCase() + k.slice(1)])) || '');
function fps(r) { const m = /^(\d+)\/(\d+)$/.exec(String(r || '')); return m && +m[2] ? Math.round(+m[1] / +m[2] * 1000) / 1000 : null; }

async function probe(file) {
  const key = statKey(file);
  if (probes.has(key)) return probes.get(key);
  const p = (async () => {
    let j;
    try {
      const r = await withProbeSlot(() => execFileTracked('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', file], { timeout: 30000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }));
      j = JSON.parse(r.stdout);
    } catch (e) {
      const msg = String((e && e.message) || e);
      return { ok: false, error: e && e.code === 'ENOENT' ? 'no-ffmpeg' : 'probe failed: ' + msg.slice(0, 120) };
    }
    const streams = j.streams || [], fmt = j.format || {};
    const vs = streams.filter(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    const v0 = vs[0];
    const audio = streams.filter(s => s.codec_type === 'audio').map((s, n) => ({
      n, index: s.index, codec: s.codec_name || '', name: codecName(s.codec_name), ch: s.channels || 0, layout: chLabel(s.channels || 0),
      lang: tag(s, 'language'), title: tag(s, 'title'), def: !!(s.disposition && s.disposition.default), rate: +s.sample_rate || null,
      bitrate: +s.bit_rate || null, ok: SAFE_AUDIO.has(s.codec_name) || (s.codec_name === 'pcm_s16le' && /^wav(?:,|$)/.test(String(fmt.format_name || '')))
    }));
    const subs = streams.filter(s => s.codec_type === 'subtitle').map((s, n) => ({
      n, index: s.index, codec: s.codec_name || '', name: codecName(s.codec_name), lang: tag(s, 'language') || tag(s, 'language_ietf'), title: tag(s, 'title'),
      def: !!(s.disposition && s.disposition.default), forced: !!(s.disposition && s.disposition.forced), sdh: !!(s.disposition && s.disposition.hearing_impaired), text: TEXT_SUBS.has(s.codec_name)
    }));
    const chapters = (j.chapters || []).map(c => ({ t: +c.start_time || 0, end: +c.end_time || 0, title: tag(c, 'title') })).filter(c => isFinite(c.t));
    const video = v0 ? {
      codec: v0.codec_name || '', name: codecName(v0.codec_name), profile: v0.profile || '', w: v0.width || 0, h: v0.height || 0,
      fps: fps(v0.avg_frame_rate) || fps(v0.r_frame_rate),variableRate:!!(fps(v0.avg_frame_rate)&&fps(v0.r_frame_rate)&&Math.abs(fps(v0.avg_frame_rate)-fps(v0.r_frame_rate))>.01),pix: v0.pix_fmt || '', bitDepth: +v0.bits_per_raw_sample || (/10le|10be|p010/.test(v0.pix_fmt || '') ? 10 : 8),
      hdr: /smpte2084|arib-std-b67/.test(v0.color_transfer || '') ? (/smpte2084/.test(v0.color_transfer) ? 'HDR10' : 'HLG') : '',
      transfer:v0.color_transfer||'',primaries:v0.color_primaries||'',colorSpace:v0.color_space||'',
      // Field-coded video (DVD / broadcast captures): Chromium shows combing.
      interlaced: /^(tt|bb|tb|bt)$/.test(String(v0.field_order || '')),
      ok: SAFE_VIDEO.has(v0.codec_name)
    } : null;
    const format = String(fmt.format_name || '');
    const isAudioFile = !video;
    const plan = { audio: audio.some(a => !a.ok), firstAudioBad: !!(audio[0] && !audio[0].ok), video: !!(video && !video.ok), container: !SAFE_FORMAT.test(format) };
    plan.need = plan.audio || plan.video || plan.container;
    const why = [];
    if (plan.video) why.push(video.name + ' video');
    if (plan.audio) why.push(audio.filter(a => !a.ok).map(a => a.name + (a.layout ? ' ' + a.layout : '')).filter((x, k, arr) => arr.indexOf(x) === k).join(' / ') + ' sound');
    if (plan.container && !why.length) why.push('the ' + (fmt.format_long_name || format).replace(/\s*\(.*\)$/, '') + ' container');
    plan.why = why.join(' and ');
    return {
      ok: true, file, size: +fmt.size || 0, duration: +fmt.duration || 0, bitrate: +fmt.bit_rate || 0, format, formatLong: fmt.format_long_name || '',
      title: tag(fmt, 'title'), video, audio, subs, chapters, plan, audioOnly: isAudioFile
    };
  })();
  mapSetLru(probes, key, p, PROBE_CACHE_MAX);
  p.then(r => { if (!r.ok) probes.delete(key); }, () => probes.delete(key));
  return p;
}

// ——— conversion jobs ———
// Cache tag v2: the encode settings changed (ultrafast / hw H.264, crf 23),
// so copies made by older Deck builds are never reused.
const PLAYABLE_TAG = 'deck-playable-2';
function outFor(file, key, forceVideo, deint) { return path.join(cacheDir, hash(key + '|' + PLAYABLE_TAG + (forceVideo ? '|v' : '') + (deint ? '|d' : '')) + '.mkv'); }

// ——— encoder selection: hardware H.264 first, libx264 fallback ———
// Probed once (`ffmpeg -hide_banner -encoders`, cached). Listing an encoder
// does not mean it runs here (no NVIDIA / QSV / AMF driver → init fails),
// so a hardware job that dies within seconds falls back to software.
const HW_ORDER = ['h264_nvenc', 'h264_qsv', 'h264_amf'];
const ENGINE_LABEL = { h264_nvenc: 'NVENC', h264_qsv: 'QSV', h264_amf: 'AMF', libx264: 'x264 ultrafast' };
const HW_FALLBACK_MS = 30000;
let hwCache = null, hwProbePromise = null;
function selectEngine(encText) {
  const t = String(encText || '');
  for (const e of HW_ORDER) if (new RegExp('(^|\\s)' + e + '(\\s|$)').test(t)) return e;
  return 'libx264';
}
function probeHwEngine() {
  if (hwProbePromise) return hwProbePromise;
  hwProbePromise = execFile('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
    .then((r) => { hwCache = selectEngine(r.stdout); return hwCache; })
    .catch(() => { hwCache = 'libx264'; return hwCache; });
  return hwProbePromise;
}
const engineLabel = (e) => ENGINE_LABEL[e] || String(e || 'x264');
const isHwEngine = (e) => HW_ORDER.indexOf(e) >= 0;
// Software: ultrafast + fastdecode tune (cheap to decode while converting)
// at crf 23 to bound ultrafast's file bloat; threads 0 = auto. Hardware:
// fastest presets at a matching quality (~23). Audio is untouched.
function videoEncodeArgs(engine) {
  if (engine === 'h264_nvenc') return ['-c:v', 'h264_nvenc', '-preset', 'p1', '-cq', '23', '-pix_fmt', 'yuv420p'];
  if (engine === 'h264_qsv') return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '23'];
  if (engine === 'h264_amf') return ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', 'speed'];
  return ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'fastdecode', '-crf', '23', '-pix_fmt', 'yuv420p', '-threads', '0'];
}
// A running job's still-growing .part file, once it has a playable prefix
// (EBML header + first clusters), served over the normal Range route.
const PROG_MIN_BYTES = 256 * 1024;
function progFor(job) {
  if (!job || job.state !== 'running') return null;
  try {
    if (fs.statSync(job.out + '.part').size < PROG_MIN_BYTES) return null;
  } catch (_) { return null; }
  return urlFor(job.out + '.part', job.file);
}
function jobEngine(job) { return engineLabel(job.engine || hwCache || 'libx264'); }
function send(ch, payload) { try { const w = ctx.getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, payload); } catch (_) {} }
function urlFor(out, file) { return ctx.media.serveAs(out, file, ctx.getPort()); }
function emit(job) {
  send('playable-progress', { file: job.file, state: job.state, pct: job.pct, eta: job.eta, url: job.state === 'done' ? urlFor(job.out, job.file) : null, error: job.error || null, video: job.video, deint: !!job.deint,
    prog: job.state === 'running' ? progFor(job) : null, fps: job.fps || null, engine: jobEngine(job) });
}
function convertArgs(info, out, opts) {
  opts = opts || {};
  const a = ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', info.file];
  const reVideo = !!(opts.forceVideo || (info.plan && info.plan.video));
  if (info.video) a.push('-map', reVideo ? '0:V:0' : '0:V?');
  a.push('-map', '0:a?');
  if (!opts.noSubs) a.push('-map', '0:s?', '-map', '0:t?');
  a.push('-map_metadata', '0', '-map_chapters', '0', '-c', 'copy');
  // Deinterlace: bwdif at field rate (25i → 50p), so motion stays smooth.
  if (info.video && reVideo && opts.deint) a.push('-vf', 'bwdif=mode=send_field:parity=auto:deint=all');
  if (info.video && reVideo) a.push.apply(a, videoEncodeArgs(opts.engine || hwCache || 'libx264'));
  info.audio.forEach((s) => {
    if (s.ok) return;
    const ch = s.ch > 2 ? 6 : Math.max(1, s.ch || 2);
    a.push('-c:a:' + s.n, 'aac', '-b:a:' + s.n, ch > 2 ? '384k' : '192k', '-ac:a:' + s.n, String(ch));
  });
  if (!opts.noSubs) info.subs.forEach((s) => { if (s.codec === 'mov_text') a.push('-c:s:' + s.n, 'srt'); });
  a.push('-max_muxing_queue_size', '4096', '-progress', 'pipe:1', '-nostats', '-f', 'matroska', out + '.part');
  return a;
}
function runJob(job) {
  job.state = 'running'; job.started = Date.now(); job.fps = null; job.engine = null;
  emit(job);
  const go = (opts) => {
    if (job.state === 'cancelled') { finish(job); return; }
    const launch = (engine) => {
    if (job.state === 'cancelled') { finish(job); return; }
    job.engine = engine;
    const proc = cp.spawn('ffmpeg', convertArgs(job.info, job.out, Object.assign({}, opts, { engine })), { windowsHide: true });
    job.proc = proc;
    try { if (job.prio > 0) os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) {}
    let err = '', buf = '', last = 0;
    proc.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    proc.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n'); buf = lines.pop();
      lines.forEach((ln) => {
        const f = /^fps=([\d.]+)/.exec(ln);
        if (f && isFinite(+f[1])) job.fps = +f[1];
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(ln);
        if (m && job.info.duration > 0) {
          const t = +m[1] / 1e6;
          job.pct = Math.max(0, Math.min(99, Math.round(t / job.info.duration * 100)));
          const el = (Date.now() - job.started) / 1000;
          job.eta = t > 1 ? Math.round(el * (job.info.duration - t) / t) : null;
          if (Date.now() - last > 600) { last = Date.now(); emit(job); }
        }
      });
    });
    proc.on('error', (e) => { job.state = 'error'; job.error = e && e.code === 'ENOENT' ? 'no-ffmpeg' : String((e && e.message) || e).slice(0, 160); finish(job); });
    proc.on('close', (code) => {
      if (job.state === 'cancelled') { try { fs.unlinkSync(job.out + '.part'); } catch (_) {} finish(job); return; }
      if (job.state === 'error') return;
      if (code === 0) {
        try {
          try { fs.renameSync(job.out + '.part', job.out); }
          catch (re) {
            if (re && (re.code === 'EPERM' || re.code === 'EBUSY')) {
              fs.copyFileSync(job.out + '.part', job.out);
              try { fs.unlinkSync(job.out + '.part'); } catch (_) {}
            } else throw re;
          }
          job.state = 'done'; job.pct = 100;
        } catch (e) { job.state = 'error'; job.error = String(e.message || e).slice(0, 160); }
        finish(job);
        return;
      }
      try { fs.unlinkSync(job.out + '.part'); } catch (_) {}
      // Hardware encoder missing / misconfigured (no such GPU here): it dies
      // almost at once, so retry the same request in software.
      if (isHwEngine(engine) && !opts.hwFallback && Date.now() - job.started < HW_FALLBACK_MS) { go(Object.assign({}, opts, { engine: 'libx264', hwFallback: true })); return; }
      if (!opts.noSubs) { go(Object.assign({}, opts, { noSubs: true })); return; }   // odd subtitle / attachment streams: try without them
      job.state = 'error'; job.error = (err.trim().split('\n').pop() || ('ffmpeg exited ' + code)).slice(0, 200);
      finish(job);
    });
    };
    if (opts.engine) launch(opts.engine);
    else probeHwEngine().then(launch, () => launch('libx264'));
  };
  const hold = +process.env.DECK_PLAYABLE_HOLD_MS || 0;   // QA: keep the live-sound phase visible
  if (hold) setTimeout(() => go({ forceVideo: job.video, deint: !!job.deint, noSubs: false }), hold);
  else go({ forceVideo: job.video, deint: !!job.deint, noSubs: false });
}
function finish(job) {
  job.proc = null;
  emit(job);
  if (job.state !== 'done') jobs.delete(job.out);
  prune();
  pump();
}
function pump() {
  const all = Array.from(jobs.values());
  const running = all.filter(j => j.state === 'running');
  const queued = all.filter(j => j.state === 'queued').sort((a, b) => a.prio - b.prio || a.at - b.at);
  for (const j of queued) {
    const busy = running.length;
    if (j.prio === 0 ? busy < 2 : busy < 1) { running.push(j); runJob(j); }
  }
}
async function start(file, opts) {
  opts = opts || {};
  const info = await probe(file);
  if (!info.ok) return info;
  const deint = !!(opts.deinterlace && info.video);
  const forceVideo = !!opts.forceVideo || deint;
  if (!info.plan.need && !forceVideo) return { ok: true, state: 'not-needed' };
  const out = outFor(file, statKey(file), forceVideo, deint);
  if (fs.existsSync(out)) { try { const n = new Date(); fs.utimesSync(out, n, n); } catch (_) {} return { ok: true, state: 'done', url: urlFor(out, file) }; }
  let job = jobs.get(out);
  if (job && job.state !== 'error') {
    if (opts.prio === 0 && job.prio > 0) { job.prio = 0; if (job.proc) { try { os.setPriority(job.proc.pid, os.constants.priority.PRIORITY_NORMAL); } catch (_) {} } pump(); }
    return { ok: true, state: job.state, pct: job.pct, prog: progFor(job), fps: job.fps || null, engine: jobEngine(job) };
  }
  const prio = opts.prio == null ? 1 : opts.prio;
  if (prio > 0) {
    const queuedBg = Array.from(jobs.values()).filter(j => j.prio > 0 && j.state === 'queued').length;
    if (queuedBg >= BG_QUEUE_CAP) return { ok: true, state: 'deferred', pct: 0 };
  }
  job = { file, out, info, prio, state: 'queued', pct: 0, at: Date.now(), video: forceVideo || info.plan.video, deint };
  jobs.set(out, job);
  pump();
  return { ok: true, state: job.state, pct: 0 };
}
function cancel(file) {
  let cancelled = 0;
  for (const j of jobs.values()) {
    if (j.file === file && (j.state === 'queued' || j.state === 'running')) {
      j.state = 'cancelled';
      if (j.proc) { try { j.proc.kill('SIGKILL'); } catch (_) {} j.proc = null; }
      try { fs.unlinkSync(j.out + '.part'); } catch (_) {}
      jobs.delete(j.out);
      cancelled++;
    }
  }
  if (cancelled) pump();
  return { ok: true, cancelled };
}
function prune(opts) {
  const o = opts || {};
  const dir = o.dir || cacheDir;
  if (!dir) return { removed: 0, bytesFreed: 0 };
  const cap = Number.isFinite(o.capBytes) ? o.capBytes : CACHE_CAP;
  const maxAge = Number.isFinite(o.maxAgeMs) ? o.maxAgeMs : CACHE_MAX_AGE_MS;
  const now = Number.isFinite(o.now) ? o.now : Date.now();
  let removed = 0, bytesFreed = 0;
  try {
    const keep = new Set(Array.from(jobs.values()).filter(j => j.state === 'running' || j.state === 'queued').map(j => j.out));
    const files = fs.readdirSync(dir).filter(n => /\.mkv$/.test(n)).map((n) => {
      const p = path.join(dir, n);
      try { const st = fs.statSync(p); return { p, size: st.size, t: st.mtimeMs }; } catch (_) { return null; }
    }).filter(Boolean).sort((a, b) => b.t - a.t);
    let total = 0;
    files.forEach((f) => {
      const expired = maxAge > 0 && (now - f.t) > maxAge;
      const overCap = (total + f.size) > cap;
      if ((expired || overCap) && !keep.has(f.p)) {
        try { fs.unlinkSync(f.p); removed++; bytesFreed += f.size; } catch (_) {}
      } else {
        total += f.size;
      }
    });
  } catch (_) {}
  return { removed, bytesFreed };
}
function cacheInfo() {
  let n = 0, bytes = 0;
  try { fs.readdirSync(cacheDir).forEach((f) => { if (/\.mkv$/.test(f)) { n++; try { bytes += fs.statSync(path.join(cacheDir, f)).size; } catch (_) {} } }); } catch (_) {}
  return { ok: true, files: n, bytes, dir: cacheDir };
}

// ——— live sound while converting ———
function handleHttp(req, res, u) {
  if (u.pathname.indexOf('/__aud/') !== 0) return false;
  let tok = '';
  try { tok = decodeURIComponent(u.pathname.split('/')[2] || ''); } catch (_) { res.writeHead(400); res.end(); return true; }
  const file = ctx.media.pathForToken(tok);
  if (!file) { res.writeHead(404); res.end(); return true; }
  const t = Math.max(0, parseFloat(u.searchParams.get('t')) || 0);
  const a = Math.max(0, parseInt(u.searchParams.get('a'), 10) || 0);
  if (liveProcs.size >= 4) { res.writeHead(503); res.end(); return true; }
  const proc = cp.spawn('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-ss', t.toFixed(3), '-i', file, '-map', '0:a:' + a, '-vn', '-sn', '-dn',
    '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-f', 'adts', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  if (proc.pid) { liveProcs.set(proc.pid, { proc, file }); proc.on('close', () => liveProcs.delete(proc.pid)); }
  res.writeHead(200, { 'Content-Type': 'audio/aac', 'Cache-Control': 'no-store' });
  proc.stdout.pipe(res);
  proc.on('error', () => { try { res.destroy(); } catch (_) {} });
  const kill = () => { try { if (!proc.killed) proc.kill('SIGKILL'); } catch (_) {} };
  res.on('close', () => { if (!res.writableEnded) kill(); });
  res.on('error', kill);
  return true;
}

// ——— embedded subtitles, all text tracks in one read ———
async function embeddedSubs(file) {
  const key = statKey(file);
  if (subCache.has(key)) return subCache.get(key);
  const p = (async () => {
    const info = await probe(file);
    if (!info.ok) return info;
    const text = info.subs.filter(s => s.text);
    const tracks = info.subs.map(s => ({ n: s.n, codec: s.codec, name: s.name, lang: s.lang, title: s.title, def: s.def, forced: s.forced, sdh: !!s.sdh, text: s.text }));
    if (!text.length) return { ok: true, tracks };
    const dir = path.join(subDir, hash(key));
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    const outs = text.map(s => path.join(dir, 's' + s.n + '.srt'));
    if (!outs.every(o => fs.existsSync(o))) {
      const args = ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', file];
      text.forEach((s, k) => args.push('-map', '0:s:' + s.n, '-c:s', 'srt', outs[k]));
      try { await execFileTracked('ffmpeg', args, { timeout: 180000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }); }
      catch (e) { return { ok: false, error: e && e.code === 'ENOENT' ? 'no-ffmpeg' : 'extract-failed: ' + String((e && e.message) || e).slice(0, 140), tracks }; }
    }
    text.forEach((s, k) => {
      try { const t = tracks.find(x => x.n === s.n); const body = fs.readFileSync(outs[k], 'utf8'); t.body = body.length > 4 * 1024 * 1024 ? '' : body; } catch (_) {}
    });
    return { ok: true, tracks };
  })();
  mapSetLru(subCache, key, p, SUB_CACHE_MAX);
  p.then(r => { if (!r.ok) subCache.delete(key); }, () => subCache.delete(key));
  return p;
}
// Any subtitle format ffmpeg reads (.ass / .ssa / .sub / .sbv / .smi…) → SRT text.
async function subToSrt(file) {
  const tmp = path.join(os.tmpdir(), 'deck-sub-' + process.pid + '-' + Date.now() + '.srt');
  try {
    await execFileTracked('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', file, '-c:s', 'srt', tmp], { timeout: 30000, windowsHide: true });
    let text = '';
    try {
      const subsMod = require('./subs');
      text = typeof subsMod.decodeSubBuffer === 'function' ? subsMod.decodeSubBuffer(fs.readFileSync(tmp)) : fs.readFileSync(tmp, 'utf8');
    } catch (_) {
      text = fs.readFileSync(tmp, 'utf8');
    }
    return { ok: true, text, ext: '.srt' };
  } catch (e) { return { ok: false, error: e && e.code === 'ENOENT' ? 'no-ffmpeg' : 'could not read that subtitle format' }; }
  finally { try { fs.unlinkSync(tmp); } catch (_) {} }
}

// Media files next to this one, natural order (next / previous in folder).
const MEDIA_RE = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mpg|mpeg|wmv|flv|ogv|3gp|mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma)$/i;
function siblings(file) {
  try {
    const dir = path.dirname(file);
    const names = fs.readdirSync(dir).filter(n => MEDIA_RE.test(n) && n.charAt(0) !== '.').sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    return { ok: true, dir, files: names.map(n => path.join(dir, n)), index: names.indexOf(path.basename(file)) };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
}

function register(ipcMain, electron, opts) {
  ctx = Object.assign(ctx, opts || {});
  cacheDir = path.join(electron.app.getPath('userData'), 'playable');
  subDir = path.join(electron.app.getPath('userData'), 'subcache');
  try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
  try { fs.readdirSync(cacheDir).forEach((n) => { if (/\.part$/.test(n)) { try { fs.unlinkSync(path.join(cacheDir, n)); } catch (_) {} } }); } catch (_) {}
  const startupPrune = setTimeout(() => prune(), 4000);
  if (startupPrune && typeof startupPrune.unref === 'function') startupPrune.unref();
  probeHwEngine().catch(() => {});   // encoder list, once; convertArgs falls back to libx264 until it resolves
  const P = (t) => ctx.resolve(t);
  ipcMain.handle('media-probe', async (_e, target) => {
    const file = P(target);
    if (!file) return { ok: false, error: 'no-path' };
    try {
      const info = await probe(file);
      if (!info.ok) return info;
      let ready = null, job = null;
      if (info.plan.need) {
        const out = outFor(file, statKey(file), false);
        if (fs.existsSync(out)) ready = urlFor(out, file);
        const j = jobs.get(out);
        if (j) job = { state: j.state, pct: j.pct, prog: progFor(j), fps: j.fps || null, engine: jobEngine(j) };
      }
      const vOut = outFor(file, statKey(file), true);
      const readyVideo = fs.existsSync(vOut) ? urlFor(vOut, file) : null;
      const dOut = outFor(file, statKey(file), true, true);
      const readyDeint = fs.existsSync(dOut) ? urlFor(dOut, file) : null;
      return Object.assign({}, info, { ready: ready || readyVideo, readyDeint, job, token: ctx.media.tokenFor(file) });
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
  ipcMain.handle('playable-start', async (_e, p) => {
    p = p || {};
    const file = P(p.target);
    if (!file) return { ok: false, error: 'no-path' };
    try { return await start(file, { prio: p.prio, forceVideo: p.forceVideo, deinterlace: p.deinterlace }); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
  ipcMain.handle('playable-cancel', (_e, target) => {
    const file = P(target);
    if (!file) return { ok: false, error: 'no-path' };
    return cancel(file);
  });
  ipcMain.handle('playable-cache', (_e, op) => {
    if (op === 'clear') {
      const busy = new Set(Array.from(jobs.values()).filter(j => j.state === 'running' || j.state === 'queued').map(j => j.out));
      const busyParts = new Set(Array.from(busy).map(p => p + '.part'));
      try { fs.readdirSync(cacheDir).forEach((n) => { const p = path.join(cacheDir, n); if ((/\.mkv$/.test(n) && !busy.has(p)) || (/\.part$/.test(n) && !busyParts.has(p))) { try { fs.unlinkSync(p); } catch (_) {} } }); } catch (_) {}
      Array.from(jobs.keys()).forEach((k) => { if (!busy.has(k)) jobs.delete(k); });
    }
    return cacheInfo();
  });
  ipcMain.handle('subs-embedded-all', async (_e, target) => {
    const file = P(target);
    if (!file) return { ok: false, error: 'no-path' };
    try { return await embeddedSubs(file); } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
  ipcMain.handle('media-siblings', (_e, target) => {
    const file = P(target);
    if (!file) return { ok: false, error: 'no-path' };
    return siblings(file);
  });
  try {
    if (electron && electron.app && typeof electron.app.once === 'function') {
      electron.app.once('before-quit', killAll);
      electron.app.once('will-quit', killAll);
    }
  } catch (_) {}
}

function killAll() {
  for (const j of jobs.values()) {
    j.state = 'cancelled';
    if (j.proc) { try { j.proc.kill('SIGKILL'); } catch (_) {} j.proc = null; }
    if (j.out) { try { fs.unlinkSync(j.out + '.part'); } catch (_) {} }
  }
  for (const l of liveProcs.values()) {
    if (l && l.proc) { try { l.proc.kill('SIGKILL'); } catch (_) {} }
  }
  liveProcs.clear();
  for (const c of trackedProcs) {
    try { c.kill('SIGKILL'); } catch (_) {}
  }
  trackedProcs.clear();
}

// For the Memory panel: ffmpeg helpers running right now.
function children() {
  const out = [];
  jobs.forEach((j) => { if (j.proc && j.proc.pid) out.push({ pid: j.proc.pid, kind: 'convert', file: j.file, pct: j.pct || 0, video: !!j.video, engine: jobEngine(j) }); });
  liveProcs.forEach((x, pid) => out.push({ pid, kind: 'live-sound', file: x.file }));
  return out;
}
function killChild(pid) {
  pid = +pid;
  for (const j of jobs.values()) if (j.proc && j.proc.pid === pid) { j.state = 'cancelled'; try { j.proc.kill('SIGKILL'); } catch (_) {} return true; }
  const l = liveProcs.get(pid);
  if (l) { try { l.proc.kill('SIGKILL'); } catch (_) {} return true; }
  return false;
}

module.exports = { register, children, killChild, handleHttp, probe, start, prune, CACHE_CAP, CACHE_MAX_AGE_MS, subToSrt, embeddedSubs, siblings, SAFE_AUDIO, SAFE_VIDEO,
  convertArgs, outFor, selectEngine, videoEncodeArgs, engineLabel, progFor, PROG_MIN_BYTES, PLAYABLE_TAG };
