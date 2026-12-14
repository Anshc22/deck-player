  // ═══ Timestamp previews (chapters + transcript) ═══
  // One implementation for every timestamp thumbnail in the app. YouTube uses
  // storyboard sprite tiles (one sprite image per interval, cropped by CSS);
  // local media decodes a frame from a hidden, muted copy of its own source.
  // Neither path touches the slot's player, its audio graph, pause state or
  // saved preferences.
  function deckPreviewModel() {
    return window.DeckChapterBrowserModel || null;
  }
  function deckPreviewStoryboard(vid, force, privateMode) {
    try {
      if (!vid) return Promise.resolve(null);
      return Promise.resolve(sbSpecFor(vid, !!force, !!privateMode)).catch(() => null);
    } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('278-preview-frames:storyboard', e);
      return Promise.resolve(null);
    }
  }
  // Sprite crop for the storyboard level that best matches minWidth. The tile
  // time is the start of the interval, so nearby rows share one cache entry.
  function deckPreviewYoutubeFrame(sb, tSec, minWidth) {
    try {
      const model = deckPreviewModel(), sec = Math.max(0, Number(tSec) || 0);
      if (!sb || !model || !Array.isArray(sb.boards) || !sb.boards.length) return null;
      const level = sbLevelFor(sb, Number(minWidth) || 160);
      const tile = level && sbTile(sb, level.lvl, sec);
      const src = tile && model.storyboardURL(tile.url);
      if (!src) return null;
      const board = level.b;
      return {
        src: src, cols: board.cols, rows: board.rows, x: tile.x / tile.w, y: tile.y / tile.h,
        time: board.iv > 0 ? Math.floor(sec / (board.iv / 1000)) * (board.iv / 1000) : null,
        w: tile.w, h: tile.h, poster: false
      };
    } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('278-preview-frames:youtube', e);
      return null;
    }
  }
  // A video's own poster, for rows that have no storyboard at all. One image
  // for the card, never a made-up frame.
  function deckPreviewYoutubePoster(vid) {
    if (!vid) return null;
    return { src: 'https://i.ytimg.com/vi/' + encodeURIComponent(vid) + '/mqdefault.jpg', cols: 0, rows: 0, x: 0, y: 0, time: null, poster: true };
  }
  function deckPreviewSprite(img, data) {
    try {
      if (!img || !data) return img;
      img.alt = ''; img.decoding = 'async'; img.draggable = false;
      if (data.cols && data.rows) {
        img.className = 'cp-sprite';
        img.style.width = data.cols * 100 + '%';
        img.style.height = data.rows * 100 + '%';
        img.style.transform = 'translate(' + (-data.x / data.cols * 100) + '%,' + (-data.y / data.rows * 100) + '%)';
      }
      return img;
    } catch (e) { return img; }
  }
  // Offscreen decoder for local media: a muted hidden <video> seeks and draws
  // one 256x144 JPEG per request. options.current reports whether a frame is
  // still wanted; options.blobUrl allows the slot's own blob: source.
  function deckPreviewMediaDecoder(media, options) {
    const opts = options || {};
    const wanted = typeof opts.current === 'function' ? opts.current : function () { return true; };
    const source = media?.currentSrc || media?.src;
    if (!source || media?.tagName === 'AUDIO' || media?._hls || (source.startsWith('blob:') && !opts.blobUrl)) return null;
    const video = document.createElement('video');
    video.muted = true; video.defaultMuted = true; video.volume = 0; video.autoplay = false; video.preload = 'auto'; video.playsInline = true;
    if (media.crossOrigin) video.crossOrigin = media.crossOrigin;
    let request = null, stopped = false;
    const fail = () => { if (request) { clearTimeout(request.timer); const done = request.done; request = null; done(null); } };
    const draw = () => {
      if (!request || video.readyState < 2 || video.seeking || Math.abs(video.currentTime - request.t) > .3) return;
      const work = request; request = null; clearTimeout(work.timer);
      if (!wanted() || !video.videoWidth || !video.videoHeight) { work.done(null); return; }
      try {
        const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 144;
        const ctx = canvas.getContext('2d'), ratio = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight), w = video.videoWidth * ratio, h = video.videoHeight * ratio;
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 256, 144);
        ctx.drawImage(video, (256 - w) / 2, (144 - h) / 2, w, h);
        work.done({ src: canvas.toDataURL('image/jpeg', .78), time: video.currentTime, cols: 0, rows: 0, x: 0, y: 0, poster: false });
      } catch (_) { work.done(null); }
    };
    const seek = () => {
      if (!request || video.readyState < 1) return;
      try {
        const t = Math.min(request.t, Number.isFinite(video.duration) ? Math.max(0, video.duration - .05) : request.t);
        request.t = t;
        if (Math.abs(video.currentTime - t) > .03) video.currentTime = t;
        draw();
      } catch (_) { fail(); }
    };
    video.addEventListener('loadedmetadata', seek); video.addEventListener('loadeddata', seek); video.addEventListener('seeked', draw);
    video.addEventListener('error', fail); video.addEventListener('play', () => video.pause());
    video.src = source;
    let currentSrc = source;
    return {
      frame: (t) => new Promise((done) => {
        if (stopped) { done(null); return; }
        const liveSrc = media?.currentSrc || media?.src;
        if (liveSrc && liveSrc !== currentSrc && !(liveSrc.startsWith('blob:') && !opts.blobUrl)) {
          currentSrc = liveSrc;
          video.src = liveSrc;
        }
        fail();
        request = { t: Math.max(0, Number(t) || 0), done: done, timer: setTimeout(fail, 7000) };
        seek();
      }),
      close() { stopped = true; fail(); video.pause(); video.removeAttribute('src'); video.load(); }
    };
  }
