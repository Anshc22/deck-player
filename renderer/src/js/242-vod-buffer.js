  // ═══ Loaded-ahead range on every native seek bar ═══
  // The track keeps a light fill for the parts the player has buffered past
  // the playhead, so a VOD visibly shows how much further is loaded. HLS VODs
  // also fill deeper than the grid cap (see deckTuneVodBuffer in
  // 23-kick-vod-copy-native-player.js). Live playlists and torrents keep their
  // existing bars; this layer only answers "what is already here?".
  (function () {
    const WIDTH = 1024, HEIGHT = 4;
    function ensure(track) {
      let canvas = track.querySelector(':scope > .nv-buffered');
      if (canvas) return canvas;
      canvas = document.createElement('canvas');
      canvas.className = 'nv-buffered';
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      canvas.setAttribute('aria-hidden', 'true');
      const played = track.querySelector('.nv-played');
      track.insertBefore(canvas, played || track.firstChild);
      return canvas;
    }
    let cachedThemeKey = '', cachedThemeColor = '#e9e7e0';
    function themeText() {
      try {
        const key = document.documentElement.className + '|' + document.documentElement.style.cssText;
        if (key === cachedThemeKey) return cachedThemeColor;
        cachedThemeKey = key;
        const c = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
        cachedThemeColor = (/^#(?:[0-9a-f]{3,8})$/i.test(c) || /^rgba?\(/i.test(c)) ? c : '#e9e7e0';
        return cachedThemeColor;
      } catch (e) { /* keep the fallback */ }
      return '#e9e7e0';
    }
    function clear(canvas) {
      try {
        if (canvas._vbSig === '') return;
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas._vbSig = '';
      } catch (e) { /* nothing to clear */ }
    }
    function draw(video, track, canvas) {
      try {
        const dur = video.duration;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        if (!isFinite(dur) || dur <= 0) { clear(canvas); return; }
        const ranges = [];
        try {
          for (let i = 0; i < video.buffered.length; i++) {
            const a = video.buffered.start(i), b = video.buffered.end(i);
            if (isFinite(a) && isFinite(b) && b > a) ranges.push([a, b]);
          }
        } catch (e) { ranges.length = 0; }
        if (!ranges.length) { clear(canvas); return; }
        const sig = ranges.map((r) => r[0].toFixed(2) + '-' + r[1].toFixed(2)).join('|') + '@' + dur.toFixed(2);
        if (canvas._vbSig === sig) return;
        canvas._vbSig = sig;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = themeText();
        for (const [a, b] of ranges) {
          const x = Math.max(0, Math.min(1, a / dur));
          const end = Math.max(0, Math.min(1, b / dur));
          const w = end - x;
          if (w > 0) ctx.fillRect(Math.floor(x * canvas.width), 0, Math.max(1, Math.ceil(w * canvas.width)), canvas.height);
        }
        ctx.globalAlpha = 1;
        const prog = track.closest('.nv-progress');
        if (prog) {
          const end = ranges.reduce((m, r) => Math.max(m, r[1]), 0);
          prog.dataset.buffered = (Math.min(100, end / dur * 100)).toFixed(1) + '%';
          prog.dataset.bufferedTo = String(Math.round(end)) + 's';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('242-vod-buffer:draw', e); }
    }
    function paintWrap(wrap) {
      try {
        const track = wrap.querySelector('.nv-track');
        if (!track) return;
        const video = wrap.querySelector('video.nv-main') || wrap.querySelector('video');
        if (!video || !video.isConnected) return;
        draw(video, track, ensure(track));
      } catch (e) { /* one bad player must not stop the rest */ }
    }
    function paint(ev) {
      if (document.hidden) return;
      if (typeof slots !== 'undefined' && !slots.some(Boolean)) return;
      if (ev && ev.target && ev.target.closest) {
        const wrap = ev.target.closest('.nv-wrap');
        if (wrap) { paintWrap(wrap); return; }
        return;
      }
      document.querySelectorAll('.nv-wrap').forEach(paintWrap);
    }
    setInterval(() => paint(), 700);
    ['loadedmetadata', 'durationchange', 'progress', 'timeupdate', 'seeking', 'seeked',
      'playing', 'waiting', 'stalled', 'suspend', 'canplay'].forEach((name) => {
      document.addEventListener(name, paint, true);
    });
    try {
      const obs = new MutationObserver(() => {
        if (typeof slots !== 'undefined' && !slots.some(Boolean)) return;
        clearTimeout(obs._vbT);
        obs._vbT = setTimeout(() => paint(), 80);
      });
      obs.observe(document.getElementById('players') || document.body, { childList: true, subtree: true });
    } catch (e) { /* no observer */ }
    try { Object.assign(window.__deck25 || (window.__deck25 = {}), { bufferedPaint: paint }); } catch (e) { /* no hooks */ }
  })();
