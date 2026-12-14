  // ═══ Picture: per-slot video adjustments, HDR, black bars, deinterlace,
  // motion smoothing ═══
  //   • Brightness / contrast / saturation / gamma / sharpness for any slot
  //     (embeds too — the filter applies to the frame), remembered per
  //     channel (local files: per folder, so a series keeps its look).
  //   • HDR (native players): Auto passes HDR through on an HDR display and
  //     tone-maps to SDR elsewhere (an approximate filmic curve: Chromium's own
  //     conversion tends to look flat and dark); HDR / SDR force either way.
  //   • Black bars (native players): samples frames and fits the picture
  //     without the letterbox / pillarbox baked into the video. Conservative —
  //     bars must persist across several frames; dark scenes are skipped.
  //   • Deinterlace (local files): interlaced files play from a deinterlaced
  //     copy made by ffmpeg (bwdif, field rate), automatically or on request.
  //   • Motion smoothing (experimental, ≤ 30 fps sources): blends each frame
  //     into the next on a canvas at display rate; the sound is held back by
  //     one source frame so lips stay in sync.
  const PIC_KEY = 'deck_picture_v1';
  const PIC_DEF = { b: 100, c: 100, s: 100, g: 100, sh: 0, hdr: 'auto', crop: 'auto', deint: 'auto', smooth: false };
  const PIC = { defs: null, open: null };
  function picAll() { try { return JSON.parse(localStorage.getItem(PIC_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function picMedia(i) {
    const sc = screens[i];
    if (!sc) return { v: null, frame: null };
    const v = sc.querySelector('video.nv-main') || sc.querySelector('video');
    const frame = v ? null : sc.querySelector('iframe, webview');
    return { v, frame };
  }
  // Whose look this is: the channel, a local folder, else the video.
  function picKey(i) {
    const s = slots[i];
    if (!s || !s.url) return null;
    try {
      const v = picMedia(i).v;
      if (v && v._plFile) return 'dir:' + String(v._plFile).replace(/[\\/][^\\/]*$/, '').toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:35', e); }
    try { const k = typeof deckCpKey === 'function' ? deckCpKey(s.url) : null; if (k) return k; } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:36', e); }
    try { return resumeKeyFor(s.url); } catch (e) { return s.url; }
  }
  function picKeyLabel(i) {
    const k = picKey(i) || '';
    if (/^dir:/.test(k)) return 'this folder';
    try { const ch = deckChannelOf(slots[i].url); if (ch && ch.channel) return (ch.name || ch.channel) + "'s channel"; } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:42', e); }
    return 'this video';
  }
  function picGet(i) { const k = picKey(i); return Object.assign({}, PIC_DEF, (k && picAll()[k]) || {}); }
  function picPut(i, patch) {
    const k = picKey(i);
    if (!k) return;
    try {
      const m = picAll();
      const next = Object.assign({}, PIC_DEF, m[k] || {}, patch);
      // Only keep what differs from the defaults.
      const slim = {};
      Object.keys(next).forEach((x) => { if (next[x] !== PIC_DEF[x]) slim[x] = next[x]; });
      if (Object.keys(slim).length) m[k] = slim; else delete m[k];
      const ks = Object.keys(m);
      if (ks.length > 400) ks.slice(0, ks.length - 400).forEach(x => delete m[x]);
      localStorage.setItem(PIC_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:59', e); }
  }

  // ——— HDR ———
  const picDisplayHdr = () => { try { return matchMedia('(dynamic-range: high)').matches; } catch (e) { return false; } };
  function picSourceHdr(v) {
    try {
      const vi = v && v._deckInfo && v._deckInfo.video;
      if (vi && vi.hdr) return vi.hdr;
      const h = v && v._deckHls;
      const lv = h && h.levels && h.levels[h.currentLevel >= 0 ? h.currentLevel : 0];
      const r = lv && (lv.videoRange || (lv.attrs && lv.attrs['VIDEO-RANGE']));
      if (r === 'PQ') return 'HDR10';
      if (r === 'HLG') return 'HLG';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:73', e); }
    return '';
  }
  function picToneMap(v, cfg) {
    const src = picSourceHdr(v);
    if (cfg.hdr === 'sdr') return true;
    if (cfg.hdr === 'on') return false;
    return !!src && !picDisplayHdr();
  }

  // ——— Filters ———
  function picDefs() {
    if (PIC.defs && PIC.defs.isConnected) return PIC.defs;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    svg.id = 'dkPicDefs';
    document.body.appendChild(svg);
    PIC.defs = svg;
    return svg;
  }
  // Filmic-ish lift for HDR shown as SDR: raise shadows and mids, roll off
  // highlights (tableValues over 0..1).
  const PIC_TONE = (function() {
    const out = [];
    for (let k = 0; k <= 16; k++) {
      const x = k / 16;
      const lift = Math.pow(x, 0.8);
      const s = lift * lift * (3 - 2 * lift);
      out.push((lift * 0.7 + s * 0.3).toFixed(4));
    }
    return out.join(' ');
  })();
  function picSvgFilter(i, cfg, tone) {
    const g = (cfg.g || 100) / 100, sh = Math.max(0, Math.min(100, cfg.sh || 0)) / 100;
    if (!tone && Math.abs(g - 1) < 0.01 && sh < 0.01) return '';
    const id = 'dkpic-' + i;
    let f = '<filter id="' + id + '" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">';
    if (tone) f += '<feComponentTransfer>' + ['R', 'G', 'B'].map(c => '<feFunc' + c + ' type="table" tableValues="' + PIC_TONE + '"/>').join('') + '</feComponentTransfer>';
    if (Math.abs(g - 1) >= 0.01) f += '<feComponentTransfer>' + ['R', 'G', 'B'].map(c => '<feFunc' + c + ' type="gamma" amplitude="1" exponent="' + (1 / g).toFixed(3) + '" offset="0"/>').join('') + '</feComponentTransfer>';
    if (sh >= 0.01) { const k = (sh * 0.9).toFixed(3), c = (1 + 4 * sh * 0.9).toFixed(3); f += '<feConvolveMatrix order="3" preserveAlpha="true" edgeMode="duplicate" kernelMatrix="0 -' + k + ' 0 -' + k + ' ' + c + ' -' + k + ' 0 -' + k + ' 0"/>'; }
    f += '</filter>';
    const defs = picDefs();
    const old = defs.querySelector('#' + id);
    if (old) old.remove();
    defs.insertAdjacentHTML('beforeend', f);
    return 'url(#' + id + ')';
  }
  function picFilterCss(i, cfg, el, tone) {
    const parts = [];
    if (cfg.b !== 100) parts.push('brightness(' + cfg.b + '%)');
    if (cfg.c !== 100) parts.push('contrast(' + cfg.c + '%)');
    if (cfg.s !== 100 || tone) parts.push('saturate(' + Math.round(cfg.s * (tone ? 1.1 : 1)) + '%)');
    const svg = picSvgFilter(i, cfg, tone);
    if (svg) parts.push(svg);
    return parts.join(' ');
  }
  // The local player keeps its own picture filter (⚙ menu): ours composes after it.
  function picApply(i) {
    const { v, frame } = picMedia(i);
    const el = v || frame;
    if (!el) return null;
    const cfg = picGet(i);
    const tone = v ? picToneMap(v, cfg) : false;
    const base = v ? (v._plFilt != null ? v._plFilt : '') : '';
    const css = picFilterCss(i, cfg, el, tone);
    el.style.filter = [base, css].filter(Boolean).join(' ');
    el._picTone = tone;
    if (v) { picCrop(i, v, cfg); picSmooth(i, v, cfg); picDeint(i, v, cfg); }
    return cfg;
  }
  try {
    const __plGeomPic = plGeom;
    plGeom = function(v) {
      const r = __plGeomPic.apply(this, arguments);
      try { v._plFilt = v.style.filter || ''; const i = plSlotOf(v); if (i >= 0) { const cfg = picGet(i); const css = picFilterCss(i, cfg, v, picToneMap(v, cfg)); if (css) v.style.filter = [v._plFilt, css].filter(Boolean).join(' '); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:150', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:153', e); }

  // ——— Black bars ———
  const PIC_CROP = { cvs: null };
  function picCropSample(v) {
    if (!v.videoWidth || v.readyState < 2) return null;
    const W = 160, H = Math.max(40, Math.round(W * v.videoHeight / v.videoWidth));
    const c = PIC_CROP.cvs || (PIC_CROP.cvs = document.createElement('canvas'));
    if(c.width!==W)c.width=W;if(c.height!==H)c.height=H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    let d;
    try { ctx.drawImage(v, 0, 0, W, H); d = ctx.getImageData(0, 0, W, H).data; } catch (e) { v._picCropBlocked = true; return null; }
    return DeckFrameAnalysis.crop(d,W,H);
  }
  function picCropTransform(v) {
    const bars = v._picBars;
    if (!bars) { v.style.scale = ''; v.style.translate = ''; return; }
    const W = v.clientWidth, H = v.clientHeight, vw = v.videoWidth, vh = v.videoHeight;
    if (!W || !H || !vw || !vh) return;
    const s0 = Math.min(W / vw, H / vh), fw = vw * s0, fh = vh * s0;
    const aw = fw * (1 - bars.l - bars.r), ah = fh * (1 - bars.t - bars.b);
    const k = Math.min(W / aw, H / ah);
    if (!(k > 1.01)) { v.style.scale = ''; v.style.translate = ''; return; }
    const cx = fw * (bars.l - bars.r) / 2, cy = fh * (bars.t - bars.b) / 2;
    v.style.scale = k.toFixed(4);
    v.style.translate = (-cx * k).toFixed(1) + 'px ' + (-cy * k).toFixed(1) + 'px';
  }
  function picCrop(i, v, cfg) {
    if (cfg.crop === 'off') {
      if (v._picCropT) { clearTimeout(v._picCropT); v._picCropT = 0; }
      v._picBars = null; v._picCropSamples = []; picCropTransform(v);
      return;
    }
    if (v._picCropT || v._picCropBusy || v._picCropBlocked) return;
    const owner=slots[i];
    v._picCropSamples = v._picCropSamples || [];
    if (!v._picCropRO) {
      try { v._picCropRO = new ResizeObserver(() => picCropTransform(v)); v._picCropRO.observe(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:205', e); }
      v.addEventListener('emptied', () => { v._picBars = null; v._picCropSamples = []; picCropTransform(v); });
    }
    const tick = async () => {
      v._picCropT = 0;
      if (!v.isConnected || slots[i]!==owner || picGet(i).crop === 'off') return;
      // Reading video pixels back from the GPU is visual-only work. Media
      // playback continues in background windows, crop sampling need not.
      if (!v.paused && !deckAppHidden && !document.hidden) {
        let smp;v._picCropBusy=true;
        try{smp=DeckVideoSampling.supported()?await DeckVideoSampling.sample(v):picCropSample(v);}
        catch(error){if(error.name==='SecurityError')v._picCropBlocked=true;}
        finally{v._picCropBusy=false;}
        if(!v.isConnected||slots[i]!==owner||picGet(i).crop==='off')return;
        if(deckAppHidden||document.hidden){v._picCropT=setTimeout(tick,1500);return;}
        if (v._picCropBlocked) { picPanelRefresh(i); return; }
        if (smp) { v._picCropSamples.push(smp); if (v._picCropSamples.length > 6) v._picCropSamples.shift(); }
        const S = v._picCropSamples;
        if (S.length >= 4) {
          // Bars = what every recent frame agrees on.
          const m = { t: Math.min(...S.map(x => x.t)), b: Math.min(...S.map(x => x.b)), l: Math.min(...S.map(x => x.l)), r: Math.min(...S.map(x => x.r)) };
          const sig = (x) => x >= 0.03 ? x : 0;
          const detected = { t: sig(m.t), b: sig(m.b), l: sig(m.l), r: sig(m.r) };
          const bars = typeof fxCropDecision==='function' ? fxCropDecision(i,v,detected) : detected;
          const any = bars.t || bars.b || bars.l || bars.r;
          const sane = (1 - bars.t - bars.b) > 0.4 && (1 - bars.l - bars.r) > 0.4;
          const cur = v._picBars;
          const diff = !cur || ['t', 'b', 'l', 'r'].some(k2 => Math.abs((cur[k2] || 0) - bars[k2]) > 0.012);
          if (!v._fxCropHold && any && sane && diff) { v._picBars = bars; picCropTransform(v); picPanelRefresh(i); }
          else if (!v._fxCropHold && !any && cur) { v._picBars = null; picCropTransform(v); picPanelRefresh(i); }
        }
      }
      v._picCropT = setTimeout(tick, v._picBars && v._picCropSamples.length >= 6 ? 6000 : 1500);
    };
    v._picCropT = setTimeout(tick, 1200+i*150);
  }

  // ——— Deinterlace (local files) ———
  async function picDeint(i, v, cfg) {
    if (!v._plFile || !window.deck || !window.deck.playableStart) return;
    const info = v._deckInfo;
    if (!info || !info.video) return;
    const want = cfg.deint === 'on' || (cfg.deint === 'auto' && !!info.video.interlaced);
    if (!want || v._plDeint) return;
    v._plDeint = true; v._plForceVideo = true; v._plFixed = false;
    try {
      const r = await window.deck.playableStart({ target: v._plFile, prio: 0, deinterlace: true });
      if (r && r.state === 'done' && r.url) {
        v._plFixed = true;
        const pv = v.closest('.nv-wrap') && v.closest('.nv-wrap').querySelector('.nv-hidden-pv');
        plSetSrc(v, pv, r.url, true);
      } else if (r && r.ok) {
        try { plOsd(v, 'Deinterlacing — the smooth copy takes over when it is ready'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:249', e); }
      } else {
        v._plDeint = false; v._plForceVideo = false;
        errorLine.textContent = 'Deinterlace failed: ' + ((r && r.error) === 'no-ffmpeg' ? 'ffmpeg is not installed' : ((r && r.error) || 'unknown error'));
      }
    } catch (e) { v._plDeint = false; }
    picPanelRefresh(i);
  }

  // ——— Motion smoothing (experimental) ———
  function picFps(v) {
    const st = v._sm || v._picFps;
    if (st && st.dur) return Math.round(1 / st.dur * 10) / 10;
    try { const vi = v._deckInfo && v._deckInfo.video; if (vi && vi.fps) return vi.fps; } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:262', e); }
    return null;
  }
  // Measure the source rate even while smoothing is off (decides if it applies).
  function picFpsProbe(v) {
    if (v._picFps || !('requestVideoFrameCallback' in v)) return;
    const st = v._picFps = { dur: 0, last: null };
    const cb = (now, md) => {
      if (st.last != null) { const d = (md.mediaTime - st.last) / (v.playbackRate || 1); if (d > 0.004 && d < 0.5) st.dur = st.dur ? st.dur * 0.85 + d * 0.15 : d; }
      st.last = md.mediaTime;
      if (v.isConnected && (st.n = (st.n || 0) + 1) < 120) v.requestVideoFrameCallback(cb);
    };
    v.requestVideoFrameCallback(cb);
  }
  function picSmoothOff(v) {
    const st = v._sm;
    if (!st) return;
    st.on = false;
    try { cancelAnimationFrame(st.raf); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:280', e); }
    try { if (st.cb && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(st.cb); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:281', e); }
    try { st.c.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:282', e); }
    v.classList.remove('pic-smoothed');
    v._sm = null;
  }
  function picSmooth(i, v, cfg) {
    picFpsProbe(v);
    const fps = picFps(v);
    const want = !!cfg.smooth && (fps == null || fps <= 31);
    if (!want) { if (v._sm) { picSmoothOff(v); try { deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:290', e); } } return; }
    if (v._sm || !('requestVideoFrameCallback' in v)) return;
    const c = document.createElement('canvas');
    c.className = 'pic-smooth';
    v.insertAdjacentElement('afterend', c);
    const A = document.createElement('canvas'), B = document.createElement('canvas');
    const st = v._sm = { on: true, c, prev: A, cur: B, at: 0, dur: (v._picFps && v._picFps.dur) || 1 / 30, has: 0, raf: 0, cb: 0, last: null };
    v.classList.add('pic-smoothed');
    const size = () => {
      const w = Math.min(v.videoWidth || 1280, 1920), h = Math.round(w * (v.videoHeight || 720) / (v.videoWidth || 1280));
      [c, A, B].forEach((x) => { if (x.width !== w || x.height !== h) { x.width = w; x.height = h; } });
    };
    const onFrame = (now, md) => {
      if (!st.on) return;
      size();
      if (st.last != null) { const d = (md.mediaTime - st.last) / (v.playbackRate || 1); if (d > 0.004 && d < 0.5) st.dur = st.dur * 0.85 + d * 0.15; }
      st.last = md.mediaTime;
      const t = st.prev; st.prev = st.cur; st.cur = t;
      try { st.cur.getContext('2d').drawImage(v, 0, 0, st.cur.width, st.cur.height); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:308', e); }
      st.at = performance.now(); st.has++;
      st.cb = v.requestVideoFrameCallback(onFrame);
    };
    st.cb = v.requestVideoFrameCallback(onFrame);
    v.addEventListener('seeking', () => { if (v._sm) v._sm.has = 0; });
    const draw = () => {
      if (!st.on) return;
      if (!v.isConnected) { picSmoothOff(v); return; }
      const ctx = c.getContext('2d');
      if (st.has >= 2) {
        const a = v.paused ? 1 : Math.max(0, Math.min(1, (performance.now() - st.at) / (st.dur * 1000)));
        ctx.globalAlpha = 1; ctx.drawImage(st.prev, 0, 0);
        if (a > 0) { ctx.globalAlpha = a; ctx.drawImage(st.cur, 0, 0); }
      } else if (st.has === 1) { ctx.globalAlpha = 1; ctx.drawImage(st.cur, 0, 0); }
      c.style.left = v.offsetLeft + 'px'; c.style.top = v.offsetTop + 'px';
      c.style.width = v.offsetWidth + 'px'; c.style.height = v.offsetHeight + 'px';
      c.style.filter = v.style.filter; c.style.transform = v.style.transform;
      c.style.scale = v.style.scale; c.style.translate = v.style.translate;
      st.raf = requestAnimationFrame(draw);
    };
    st.raf = requestAnimationFrame(draw);
    try { deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:330', e); }
  }
  // The picture runs one source frame behind: hold the sound back as much.
  try {
    const __applyAudioPic = deckApplySlotAudio;
    deckApplySlotAudio = function(i) {
      const r = __applyAudioPic.apply(this, arguments);
      try {
        const v = picMedia(i).v, nodes = deckAudioNodes[i];
        if (v && v._sm && nodes && nodes.delay && deckAC) {
          const base = Math.max(0, Math.min(500, deckSlotAudio(i).delayMs || 0)) / 1000;
          nodes.delay.delayTime.setTargetAtTime(Math.min(0.99, base + v._sm.dur), deckAC.currentTime, 0.03);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:343', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:346', e); }

  // ——— Keep every slot in step ———
  let picSyncT = 0;
  function picSyncAll() {
    clearTimeout(picSyncT);
    picSyncT = setTimeout(() => {
      for (let i = 0; i < MAX_SLOTS; i++) {
        try {
          const { v, frame } = picMedia(i);
          const el = v || frame;
          if (!el) continue;
          const sig = picKey(i) + '|' + (v ? 'v' : 'f');
          if (el._picSig === sig && !el._picDirty) continue;
          el._picSig = sig; el._picDirty = false;
          if (v && !v._picHooked) {
            v._picHooked = true;
            v.addEventListener('loadedmetadata', () => { try { picApply(i); picPanelRefresh(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:363', e); } });
          }
          picApply(i);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:366', e); }
      }
    }, 150);
  }
  try {
    const __uscPic = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; const r = __uscPic.apply(this, arguments); picSyncAll(); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:373', e); }
  try { matchMedia('(dynamic-range: high)').addEventListener('change', () => { for (let i = 0; i < MAX_SLOTS; i++) { try { picApply(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:374', e); } } picPanelRefresh(PIC.open && PIC.open.i); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:374', e); }

  // ——— Panel ———
  function picClose() { try { if (PIC.open) PIC.open.el.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:377', e); } PIC.open = null; }
  function picStatus(i) {
    const { v, frame } = picMedia(i);
    if (!v) return { native: false, line: frame ? 'Embedded player: picture adjustments apply; HDR, black bars, deinterlace and smoothing need a native player (local files, Twitch / Kick VODs, direct links).' : 'Nothing playing in this slot.' };
    const cfg = picGet(i);
    const parts = [];
    if (v.videoWidth) parts.push(v.videoWidth + '×' + v.videoHeight);
    const fps = picFps(v);
    if (fps) parts.push(fps + ' fps');
    const src = picSourceHdr(v);
    parts.push(src ? src+' source metadata' : 'source dynamic range unreported');
    parts.push('browser reports ' + (picDisplayHdr() ? 'high dynamic range capability' : 'standard dynamic range capability'));
    const hdr = (v._picTone ? 'Approximate SDR picture filter active. ' : 'No Deck HDR filter active. ')+'Actual HDR output mode and end-to-end bit depth are not reported by this backend.';
    const b = v._picBars;
    const crop = cfg.crop === 'off' ? 'Off.' : v._picCropBlocked ? 'This source can’t be analysed (no cross-origin access).' :
      b ? 'Removed ' + [b.t || b.b ? Math.round((b.t + b.b) * 100) + '% top / bottom' : '', b.l || b.r ? Math.round((b.l + b.r) * 100) + '% sides' : ''].filter(Boolean).join(', ') + '.' : 'Watching for bars — none found yet.';
    const info = v._deckInfo && v._deckInfo.video;
    const deint = !v._plFile ? 'Local files only (streams are progressive).' : v._plDeint ? (v._plFixed ? 'Playing the deinterlaced copy.' : 'Making the deinterlaced copy…') : info && info.interlaced ? 'Interlaced file.' : 'Progressive — not needed.';
    const smooth = !('requestVideoFrameCallback' in v) ? 'Not supported here.' : v._sm ? 'On — blending at display rate (' + (fps || '?') + ' fps source).' : fps && fps > 31 ? 'Already ' + fps + ' fps — not needed.' : 'Off.';
    return { native: true, line: parts.join(' · '), hdr, crop, deint, smooth };
  }
  function picPanelRefresh(i) {
    if (!PIC.open || PIC.open.i !== i) return;
    const st = picStatus(i), el = PIC.open.el;
    const set = (sel, t) => { const x = el.querySelector(sel); if (x) x.textContent = t || ''; };
    set('.pic-src', st.line); set('.pic-n-hdr', st.hdr); set('.pic-n-crop', st.crop); set('.pic-n-deint', st.deint); set('.pic-n-smooth', st.smooth);
  }
  function deckPictureOpen(i, anchor) {
    if (typeof i !== 'number') i = activeSlot;
    picClose();
    if (!slots[i]) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty — load something first.'; return null; }
    const cfg = picGet(i), st = picStatus(i);
    const pop = document.createElement('div');
    pop.className = 'slot-popup pic-popup';
    const rng = (k, min, max, step, val, fmt) => '<div class="slot-popup-row pic-r"><span>' + { b: 'Brightness', c: 'Contrast', s: 'Saturation', g: 'Gamma', sh: 'Sharpness' }[k] + '</span>' +
      '<input type="range" aria-label="' + { b: 'Brightness', c: 'Contrast', s: 'Saturation', g: 'Gamma', sh: 'Sharpness' }[k] + '" data-k="' + k + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"><em data-v="' + k + '">' + fmt(val) + '</em></div>';
    const pct = (v) => v + '%', gam = (v) => (v / 100).toFixed(2), shp = (v) => v ? v + '%' : 'off';
    const opts = (k, list, cur) => '<span class="slot-popup-opts" data-k="' + k + '">' + list.map(([val, lab]) => '<button type="button" data-val="' + val + '"' + (String(cur) === String(val) ? ' class="on"' : '') + '>' + lab + '</button>').join('') + '</span>';
    const nat = st.native ? '' : ' disabled';
    pop.innerHTML = '<div class="slot-popup-title">Picture · Slot ' + (i + 1) + '</div><div class="pic-src slot-popup-note"></div>' +
      rng('b', 50, 150, 1, cfg.b, pct) + rng('c', 50, 150, 1, cfg.c, pct) + rng('s', 0, 200, 1, cfg.s, pct) + rng('g', 50, 200, 1, cfg.g, gam) + rng('sh', 0, 100, 5, cfg.sh, shp) +
      '<fieldset class="pic-native"' + nat + '>' +
      '<div class="slot-popup-row"><span>HDR</span>' + opts('hdr', [['auto', 'Auto'], ['on', 'HDR'], ['sdr', 'SDR']], cfg.hdr) + '</div><div class="slot-popup-note pic-n-hdr"></div>' +
      '<div class="slot-popup-row"><span>Black bars</span>' + opts('crop', [['auto', 'Remove'], ['off', 'Keep']], cfg.crop) + '</div><div class="slot-popup-note pic-n-crop"></div>' +
      '<div class="slot-popup-row"><span>Deinterlace</span>' + opts('deint', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], cfg.deint) + '</div><div class="slot-popup-note pic-n-deint"></div>' +
      '<div class="slot-popup-row"><span>Smoothing</span>' + opts('smooth', [['false', 'Off'], ['true', 'On']], cfg.smooth) + '<small class="pic-exp">experimental</small></div><div class="slot-popup-note pic-n-smooth"></div>' +
      '</fieldset>' +
      '<div class="pic-foot"><span class="slot-popup-note">Remembered for ' + escHtml(picKeyLabel(i)) + '.</span><button type="button" class="pin-btn pic-reset">Reset</button></div>';
    document.body.appendChild(pop);
    try {
      const r = (anchor && anchor.getBoundingClientRect && anchor.getBoundingClientRect().width ? anchor : frames[i]).getBoundingClientRect();
      const w = 320;
      pop.style.width = w + 'px';
      pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px';
      const h = pop.offsetHeight;
      pop.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, r.bottom + 6)) + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:433', e); }
    PIC.open = { i, el: pop };
    picPanelRefresh(i);
    pop.addEventListener('input', (e) => {
      const k = e.target && e.target.dataset.k;
      if (!k || e.target.type !== 'range') return;
      const val = +e.target.value;
      const em = pop.querySelector('[data-v="' + k + '"]');
      if (em) em.textContent = k === 'g' ? gam(val) : k === 'sh' ? shp(val) : pct(val);
      picPut(i, { [k]: val }); picApply(i);
    });
    pop.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('button[data-val]');
      if (b) {
        const k = b.parentElement.dataset.k;
        let val = b.dataset.val;
        if (k === 'smooth') val = val === 'true';
        b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        picPut(i, { [k]: val }); picApply(i);
        setTimeout(() => picPanelRefresh(i), 60);
        return;
      }
      if (e.target.closest('.pic-reset')) {
        picPut(i, Object.assign({}, PIC_DEF)); picApply(i);
        const anchorEl = anchor;
        deckPictureOpen(i, anchorEl);
      }
    });
    // This popover's listeners only: once it is gone (closed, or reopened by
    // Reset) they detach without touching the popover that replaced it.
    const unbind = () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
    const mine = () => !!(PIC.open && PIC.open.el === pop);
    const away = (ev) => { if (!mine()) { unbind(); return; } if (!pop.contains(ev.target)) { picClose(); unbind(); } };
    const esc = (ev) => { if (!mine()) { unbind(); return; } if (ev.key === 'Escape') { picClose(); unbind(); } };
    setTimeout(() => { document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true); }, 0);
    return pop;
  }
  // Slot ⚙ popup gets a Picture row.
  try {
    const __ospPic = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __ospPic.apply(this, arguments);
      try {
        const pops = document.querySelectorAll('.slot-popup:not(.layout-popup):not(.pic-popup)');
        const pop = pops[pops.length - 1];
        if (pop && !pop.querySelector('.pic-row')) {
          const row = document.createElement('div');
          row.className = 'slot-popup-row pic-row';
          row.innerHTML = '<span>Picture</span><span class="slot-popup-opts"><button type="button" class="pic-open">Adjust…</button></span>';
          const note = pop.querySelector('.slot-popup-note');
          pop.insertBefore(row, note || null);
          row.querySelector('.pic-open').addEventListener('click', (ev) => { ev.stopPropagation(); const a = anchorBtn; try { closeSlotPopup(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('166-picture:485', e2); } deckPictureOpen(i, a); });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:487', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:490', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Picture: brightness, contrast, HDR, black bars… (active slot)', run: () => deckPictureOpen(activeSlot), hay: 'picture video adjust brightness contrast saturation gamma sharpness hdr tone map letterbox crop black bars deinterlace motion smoothing interpolation' },
      { label: 'Motion smoothing on / off (active slot, experimental)', run: () => { const c = picGet(activeSlot); picPut(activeSlot, { smooth: !c.smooth }); picApply(activeSlot); errorLine.textContent = 'Motion smoothing ' + (!c.smooth ? 'on' : 'off') + ' for slot ' + (activeSlot + 1) + '.'; }, hay: 'motion smoothing interpolation frame blend fps' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:496', e); }
  try {
    Object.assign(window.__deck25, {
      pictureOpen: (i) => !!deckPictureOpen(typeof i === 'number' ? i : activeSlot),
      pictureGet: (i) => picGet(i),
      pictureSet: (i, p) => { picPut(i, p || {}); return picApply(i); },
      pictureState: (i) => { const { v, frame } = picMedia(i); const el = v || frame; return el ? { filter: el.style.filter, scale: v ? v.style.scale : '', translate: v ? v.style.translate : '', bars: v ? v._picBars || null : null, blocked: v ? !!v._picCropBlocked : false, smooth: !!(v && v._sm), smoothDur: v && v._sm ? v._sm.dur : null, audioDelay: (function() { try { return deckAudioNodes[i] ? deckAudioNodes[i].delay.delayTime.value : null; } catch (e) { return null; } })(), tone: !!el._picTone, status: picStatus(i) } : null; },
      pictureCropSample: (i) => { const v = picMedia(i).v; return v ? picCropSample(v) : null; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('166-picture:505', e); }
