  // ═══ Hover-play: muted in-thumb previews for every video/livestream surface ═══
  // One shared single-flight player: hover a thumbnail 350ms and the video
  // plays inside it without audio (direct mp4 / HLS / storyboard frames for
  // YouTube / muted live embeds). Mouse-out, repaint, scroll or modal-close
  // stops it. Wire a grid with deckHoverWire(box, opts); grids call
  // deckHoverStop() when the list intentionally changes (channel / filter).
  // Shared state initializes before boot-time painters.
  const HP_VIDEO_DELAY = 350, HP_EMBED_DELAY = 700;
  function hpParent() { try { return location.hostname || 'localhost'; } catch (e) { return 'localhost'; } }
  // Hover mode: 'all' (video + live embeds), 'video' (no live embeds), 'off'.
  function hpMode() {
    try { const v = localStorage.getItem('deck_hover_mode'); return v === 'off' || v === 'video' ? v : 'all'; } catch (e) { return 'all'; }
  }
  // Live embeds spin up a full player: skip them on metered connections.
  function hpMeteredEmbed() {
    try { if (typeof lfMetered === 'function' && lfMetered()) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:16', e); }
    try {
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (c && (c.saveData || c.type === 'cellular')) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:20', e); }
    return false;
  }
  function deckHoverStop() {
    try { clearTimeout(hpTimer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:24', e); }
    hpTimer = 0;
    hpPendingCard = null;
    hpSeq++;
    const a = hpActive;
    hpActive = null;
    if (!a) return;
    try { if (a.cycle) clearInterval(a.cycle); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:31', e); }
    try { if (a.orig && a.img) a.img.src = a.orig; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:32', e); }
    try { if (a.el && a.el._deckHls) { a.el._deckHls.destroy(); a.el._deckHls = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:33', e); }
    try {
      if (a.el && a.el.tagName === 'VIDEO') { a.el.pause(); a.el.removeAttribute('src'); a.el.load(); }
      else if (a.el && a.el.tagName === 'IFRAME') a.el.src = 'about:blank';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:37', e); }
    try { if (a.el && a.el.parentNode) a.el.parentNode.removeChild(a.el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:38', e); }
    try { if (a.img && a.img.parentNode) { a.img.style.display = a.img._hpDisp || ''; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:39', e); }
    try { if (!hpInStop && typeof window.__hpCbRaw === 'function') { hpInStop = true; window.__hpCbRaw(); hpInStop = false; } } catch (e) { hpInStop = false; }
  }
  // Storyboard frames for YouTube uploads (no direct file exists): the same
  // cycling preview the VOD browser uses, shared by every surface.
  function hpFramesFor(url, thumb) {
    try {
      const m = /[?&]v=([\w-]{11})/.exec(String(url || ''));
      if (m) return ['https://i.ytimg.com/vi/' + m[1] + '/mq1.jpg', 'https://i.ytimg.com/vi/' + m[1] + '/mq2.jpg', 'https://i.ytimg.com/vi/' + m[1] + '/mq3.jpg'];
      if (/thumb\/thumb\d+-/.test(String(thumb || ''))) return [3, 6, 9].map(n => String(thumb).replace(/thumb\/thumb\d+-/, 'thumb/thumb' + n + '-'));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:49', e); }
    return [];
  }
  // Files on disk: register the path with the local media server once (the
  // same route slots play through) and remember the served address.
  const hpLocalSrc = new Map();
  async function hpLocalSource(file) {
    if (hpLocalSrc.has(file)) return hpLocalSrc.get(file);
    if (!window.deck || !window.deck.mediaRegister) return null;
    const r = await window.deck.mediaRegister(file).catch(() => null);
    if (!r || !r.ok || !r.url || r.kind === 'audio') return null;
    let src = r.url;
    try { if (typeof deckLocalMediaSource === 'function') src = deckLocalMediaSource(r.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:61', e); }
    if (hpLocalSrc.size > 200) hpLocalSrc.clear();
    hpLocalSrc.set(file, src);
    return src;
  }
  // Local previews start inside the file, not on its intro.
  const HP_SCRUB_AT = [0.15, 0.35, 0.55, 0.75], HP_SCRUB_MS = 2600;
  // Where the viewer left off: the saved resume point, else the furthest point
  // reached. 0 when unwatched, finished, or within the last 10 s.
  function hpResumeAt(url) {
    try {
      const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(url) : null;
      if (w && w.done) return 0;
      const r = typeof getResume === 'function' ? getResume(url) : null;
      let t = r && typeof r.t === 'number' ? r.t : 0;
      let dur = (r && r.dur) || (w && w.dur) || 0;
      if (!t && w && w.max >= 10) t = w.max;
      if (!(t >= 3) || (dur && t >= dur - 10)) return 0;
      return Math.floor(t);
    } catch (e) { return 0; }
  }
  function hpIsLocal(parsed) {
    return !!parsed && (parsed.kind === 'local-video' || (parsed.kind === 'local-direct' && !!parsed.file));
  }
  function hpIsEmbed(parsed, item) {
    if (!parsed) return false;
    if (parsed.kind === 'twitch') return true;
    if (parsed.kind === 'kick') return !(item && item.mp4);
    if (parsed.kind === 'youtube' || parsed.kind === 'youtube-channel') {
      if (!parsed.id) return false;
      return !!(item && (item.live === true || item.watching));
    }
    return false;
  }
  function hpFirstFrame(url, count) {
    try {
      const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(url) : null;
      if (!w || w.done || !w.pct || count < 2) return 0;
      return Math.max(0, Math.min(count - 1, Math.round(w.pct / 100 * (count + 1)) - 1));
    } catch (e) { return 0; }
  }
  function hpEmbedUrl(parsed, at) {
    try {
      if (parsed.kind === 'twitch' && parsed.channel) return 'https://player.twitch.tv/?channel=' + encodeURIComponent(parsed.channel) + '&parent=' + encodeURIComponent(hpParent()) + '&parent=127.0.0.1&autoplay=true&muted=true';
      if (parsed.kind === 'kick' && parsed.channel) return 'https://player.kick.com/' + encodeURIComponent(parsed.channel) + '?autoplay=true&muted=true';
      if ((parsed.kind === 'youtube' || parsed.kind === 'youtube-channel') && parsed.id) return 'https://www.youtube.com/embed/' + encodeURIComponent(parsed.id) + '?autoplay=1&mute=1&controls=0&disablekb=1&rel=0&playsinline=1' + (at > 0 ? '&start=' + at : '');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:107', e); }
    return null;
  }
  // URL + item -> { t:'video',src,loop } | { t:'hls',hls } | { t:'frames',frames } | { t:'embed',embed } | null
  async function hpSpec(url, item) {
    let parsed = null;
    try { parsed = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:113', e); }
    if (!parsed) {
      if (/^blob:/i.test(String(url || ''))) return { t: 'video', src: url, loop: false };
      return null;
    }
    const k = parsed.kind;
    try {
      if (k === 'twitch-clip' && parsed.clip) {
        let mp4 = (item && item.mp4) || null;
        try { if (!mp4 && typeof CB !== 'undefined' && CB.mp4) mp4 = CB.mp4[url] || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:122', e); }
        if (!mp4 && window.deck && window.deck.clipResolve) {
          const r = await window.deck.clipResolve({ url: 'https://clips.twitch.tv/' + parsed.clip }).catch(() => null);
          if (r && r.ok && r.mp4) { mp4 = r.mp4; try { if (typeof CB !== 'undefined') CB.mp4[url] = mp4; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:125', e); } }
        }
        if (mp4) return { t: 'video', src: mp4, loop: true };
        // mp4 scrape failed (Twitch moved it out of the static page): fall
        // back to the official clip embed, muted — same player slots use.
        // Clips are short previews, not live spins: allowed unless hover is
        // fully off (metered still skips the embed).
        try { if (hpMode() === 'off' || hpMeteredEmbed()) return null; } catch (e) { return null; }
        return { t: 'embed', embed: 'https://clips.twitch.tv/embed?clip=' + encodeURIComponent(parsed.clip) + '&parent=' + encodeURIComponent(hpParent()) + '&parent=127.0.0.1&autoplay=true&muted=true' };
      }
      if (k === 'x' && parsed.id) {
        let hit = null;
        try { hit = (typeof xMediaCache !== 'undefined' && xMediaCache[parsed.id]) || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:137', e); }
        if ((!hit || !hit.mp4) && window.deck && window.deck.xResolve) {
          const r = await window.deck.xResolve({ url }).catch(() => null);
          if (r && r.ok && r.mp4) { hit = { mp4: r.mp4, hls: r.hls || null }; try { if (typeof xMediaCache !== 'undefined') xMediaCache[parsed.id] = hit; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:140', e); } }
        }
        if (hit && hit.mp4) return { t: 'video', src: hit.mp4, loop: true };
        if (hit && hit.hls) return { t: 'hls', hls: hit.hls };
        return null;
      }
      if (k === 'twitch-vod' && parsed.video && typeof resolveTwitchHls === 'function') {
        const hit = await resolveTwitchHls(parsed.video).catch(() => null);
        return hit && hit.hls ? { t: 'hls', hls: hit.hls } : null;
      }
      if (k === 'kick-vod' && parsed.video && typeof resolveKickHls === 'function') {
        const hit = await resolveKickHls(parsed.video, url, parsed.channel).catch(() => null);
        return hit && hit.hls ? { t: 'hls', hls: hit.hls } : null;
      }
      if (k === 'kick' && item && item.mp4) return { t: 'video', src: item.mp4, loop: true };
      if (k === 'local-direct' && parsed.file) {
        if (parsed.audio) return null;
        const src = await hpLocalSource(parsed.file);
        return src ? { t: 'video', src, loop: false, scrub: true } : null;
      }
      if ((k === 'local-video' || k === 'local-direct') && /^blob:|^https?:/i.test(String(url || ''))) return { t: 'video', src: url, loop: false, scrub: k === 'local-video' };
      if (hpIsEmbed(parsed, item)) {
        // Live streams have no position to return to; uploads resume.
        const embed = hpEmbedUrl(parsed, item && item.live ? 0 : hpResumeAt(url));
        return embed ? { t: 'embed', embed } : null;
      }
      if (k === 'youtube' || k === 'youtube-channel') {
        if (!parsed.id) return null;
        const frames = hpFramesFor(url, (item && item.thumb) || null);
        return frames.length ? { t: 'frames', frames, first: hpFirstFrame(url, frames.length) } : null;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:171', e); }
    return null;
  }
  function deckHoverPlay(card, o, url, item, token) {
    if (token !== hpSeq) return;
    hpTimer = 0;
    hpPendingCard = null;
    const img = o.img || card.querySelector(o.imgSel || 'img');
    if (!img || !img.isConnected || !card.isConnected || !card.getClientRects().length || getComputedStyle(card).visibility === 'hidden') return;
    if (document.hidden) return;
    try { if (document.body.classList.contains('deck-dragging')) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:181', e); }
    let local = false;
    try { local = hpIsLocal(parseUrl(url)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:183', e); }
    if (!navigator.onLine && !local) return;
    hpActive = { token, card, img, el: null, cycle: 0, url };
    hpSpec(url, item).then((spec) => {
      if (!hpActive || hpActive.token !== token) return;
      if (!spec || !img.isConnected || !card.isConnected) { if (hpActive && hpActive.token === token) { hpActive = null; try { img.style.display = img._hpDisp || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:188', e); } } return; }
      try {
        if (spec.t === 'frames') {
          // Start the cycle on the frame nearest how far the video was watched.
          let at = spec.first || 0;
          const orig = img.src;
          let cycle = 0;
          const tick = () => {
            try {
              if (!hpActive || hpActive.token !== token || !img.isConnected) { clearInterval(cycle); return; }
              at = (at + 1) % (spec.frames.length + 1);
              img.src = at === 0 ? orig : spec.frames[at - 1];
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:200', e); }
          };
          hpActive.orig = orig;
          hpActive.cycle = cycle = setInterval(tick, 650);
          setTimeout(tick, 380);
          return;
        }
        const w = img.offsetWidth || 0, h = img.offsetHeight || 0;
        let el = null;
        if (spec.t === 'embed') {
          el = document.createElement('iframe');
          el.src = spec.embed;
          el.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media');
          el.setAttribute('frameborder', '0');
        } else {
          el = document.createElement('video');
          el.muted = true;
          el.playsInline = true;
          el.preload = 'auto';
          if (spec.t === 'video') {
            el.src = spec.src;
            el.loop = !!spec.loop;
          }
          // A file Chromium can't decode (some MKV/AVI codecs) keeps its thumbnail.
          el.addEventListener('error', () => { try { if (hpActive && hpActive.token === token) deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:224', e); } });
          // Watched before: pick up where the viewer left off and play on.
          // Otherwise local files hop through the file to show what it is about.
          const resumeAt = hpResumeAt(url);
          if (resumeAt > 0 || spec.scrub) {
            el.addEventListener('loadedmetadata', () => {
              try {
                if (!hpActive || hpActive.token !== token) return;
                const d = el.duration;
                // A barely started local file should sample the content
                // instead of replaying its opening seconds on every hover.
                if (resumeAt > 0 && (!spec.scrub || resumeAt >= 10) && isFinite(d) && resumeAt < d - 10) { el.currentTime = resumeAt; return; }
                if (!spec.scrub) return;
                if (!isFinite(d) || d < 20) { el.loop = true; return; }
                let at = 0;
                el.currentTime = d * HP_SCRUB_AT[0];
                hpActive.cycle = setInterval(() => {
                  try {
                    if (!hpActive || hpActive.token !== token || !el.isConnected) return;
                    at = (at + 1) % HP_SCRUB_AT.length;
                    el.currentTime = d * HP_SCRUB_AT[at];
                  } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:243', e); }
                }, HP_SCRUB_MS);
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:245', e); }
            }, { once: true });
          }
        }
        el.className = 'hp-hov';
        el.style.cssText = 'width:' + Math.max(2, w) + 'px;height:' + Math.max(2, h) + 'px;object-fit:cover;display:block;background:#000;border:0;border-radius:inherit;flex-shrink:0;pointer-events:none;';
        try { el.style.borderRadius = getComputedStyle(img).borderRadius; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:251', e); }
        img._hpDisp = img.style.display;
        img.style.display = 'none';
        img.parentNode.insertBefore(el, img);
        hpActive.el = el;
        if (spec.t === 'hls') {
          try {
            if (typeof deckAttachHlsVideo === 'function') deckAttachHlsVideo(el, spec.hls, 'Hover');
            else { deckHoverStop(); return; }
          } catch (e) { deckHoverStop(); return; }
        } else if (spec.t === 'video') {
          const pr = el.play();
          if (pr && pr.catch) pr.catch(() => { try { if (hpActive && hpActive.token === token) deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:263', e); } });
        }
      } catch (e) { try { deckHoverStop(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:265', err); } }
    });
  }
  function deckHoverArm(card, o) {
    let url = null;
    try { url = o.urlOf(card); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:270', e); }
    if (!url) return;
    try { if (hpMode() === 'off') return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:272', e); }
    let parsed = null;
    try { parsed = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:274', e); }
    if (!parsed) return;
    let item = null;
    try { item = o.itemOf ? o.itemOf(card) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:277', e); }
    if (hpIsEmbed(parsed, item)) {
      // Live embeds cost a full player spin-up: mode + metered gates.
      try { if (hpMode() !== 'all') return; } catch (e) { return; }
      try { if (hpMeteredEmbed()) return; } catch (e) { return; }
    }
    const delay = hpIsEmbed(parsed, item) ? HP_EMBED_DELAY : HP_VIDEO_DELAY;
    const token = ++hpSeq;
    try { clearTimeout(hpTimer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:285', e); }
    hpPendingCard = card;
    hpTimer = setTimeout(() => deckHoverPlay(card, o, url, item, token), delay);
  }
  // Play a preview inside one given picture (hover cards / docks): same
  // gates and single flight as the grids, and it stops on its own after a
  // short look — previews are brief.
  function deckHoverPreviewImg(img, url, item, delay) {
    try {
      if (!img || !url || !img.isConnected) return false;
      if (hpMode() === 'off') return false;
      let parsed = null;
      try { parsed = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:297', e); }
      if (!parsed) return false;
      const embed = hpIsEmbed(parsed, item);
      if (embed && (hpMode() !== 'all' || hpMeteredEmbed())) return false;
      if (hpActive && hpActive.img === img && hpActive.url === url) return true;
      deckHoverStop();
      const token = ++hpSeq;
      const card = img.parentNode;
      hpPendingCard = card;
      hpTimer = setTimeout(() => deckHoverPlay(card, { img }, url, item, token), delay != null ? delay : (embed ? HP_EMBED_DELAY : HP_VIDEO_DELAY));
      setTimeout(() => { try { if (hpActive && hpActive.token === token) deckHoverStop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:307', e); } }, 15000 + (delay || 0));
      return true;
    } catch (e) { return false; }
  }
  // Stop the preview if it lives inside this container (a card closing).
  function deckHoverStopIn(box) {
    try {
      if (box && ((hpPendingCard && box.contains(hpPendingCard)) || (hpActive && ((hpActive.img && box.contains(hpActive.img)) || (hpActive.el && box.contains(hpActive.el)))))) deckHoverStop();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:315', e); }
  }
  // box: grid/list container. opts: { cardSel, imgSel, urlOf(card), itemOf(card)? }
  function deckHoverWire(box, o) {
    if (!box || box._hpWired || !o || !o.cardSel || !o.urlOf) return;
    box._hpWired = true;
    box.addEventListener('mouseover', (e) => {
      let card = null;
      try { card = e.target.closest(o.cardSel); } catch (err) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:323', err); }
      if (!card || !box.contains(card)) return;
      if (hpActive && hpActive.card === card) return;
      deckHoverStop();
      deckHoverArm(card, o);
    });
    box.addEventListener('mouseout', (e) => {
      let card = null;
      try { card = e.target.closest(o.cardSel); } catch (err) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:331', err); }
      if (!card) return;
      let to = null;
      try { to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest(o.cardSel) : null; } catch (err) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:334', err); }
      if (to !== card) deckHoverStop();
    });
    box.addEventListener('scroll', () => deckHoverStop(), { passive: true });
    if (!deckHoverWire._winWired) {
      deckHoverWire._winWired = true;
      window.addEventListener('blur', () => deckHoverStop());
      document.addEventListener('mouseleave', () => deckHoverStop());
      document.addEventListener('visibilitychange', () => { if (document.hidden) deckHoverStop(); });
    }
  }
  // Repaints / closes that strand a preview without a mouse-out heal here.
  try {
    deckBodyObserve((muts) => {
      try {
        if (!hpActive || (!hpActive.el && !hpActive.img)) return;
        const gone = (n) => !!n && (n === hpActive.el || n === hpActive.img);
        for (const m of muts) {
          let dead = false;
          m.removedNodes.forEach((n) => {
            if (gone(n)) dead = true;
            else if (n.nodeType === 1 && n.contains) {
              try { if ((hpActive.el && n.contains(hpActive.el)) || (hpActive.img && n.contains(hpActive.img))) dead = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:350', e); }
            }
          });
          if (dead) { deckHoverStop(); return; }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:355', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:357', e); }
  // Clips keep their own mp4 hover; share the single flight both ways.
  try {
    if (typeof cbHovStop === 'function') {
      window.__hpCbRaw = cbHovStop;
      const __hpCbStop = cbHovStop;
      cbHovStop = function() { deckHoverStop(); return __hpCbStop.apply(this, arguments); };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:365', e); }
  try {
    Object.assign(window.__deck25, {
      hoverStop: () => { deckHoverStop(); return true; },
      hoverPlay: () => !!(hpActive && (hpActive.el || hpActive.cycle)),
      hoverDbg: () => ({ seq: hpSeq, timer: !!hpTimer, active: !!hpActive, url: hpActive && hpActive.url }),
      hoverSpec: (u, it) => hpSpec(u, it || null),
      hoverMode: (v) => {
        if (v === 'off' || v === 'video' || v === 'all') { try { localStorage.setItem('deck_hover_mode', v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:373', e); } }
        try { const el = document.getElementById('setHoverMode'); if (el) el.value = hpMode(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:374', e); }
        return hpMode();
      }
    });
    const hs = document.getElementById('setHoverMode');
    if (hs && !hs.dataset.hp) {
      hs.dataset.hp = '1';
      try { hs.value = hpMode(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:381', e); }
      hs.addEventListener('change', () => {
        try { localStorage.setItem('deck_hover_mode', hs.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:383', e); }
        try { deckHoverStop(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:384', err); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('129-hover-play:387', e); }
