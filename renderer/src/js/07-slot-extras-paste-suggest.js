  // ——— Slot extras: like/sub/chapters/details (YT), events/follow (Twitch), modes (Kick) ———
  function deckExtrasOut(msg) {
    try {
      const el = document.getElementById('slotExtrasOut');
      if (el) el.textContent = msg;
      errorLine.textContent = msg;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:7', e); }
  }
  function deckYTChannelIdForSlot(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return null;
      if (s.parsed.kind === 'youtube-channel') return s.parsed.channelId || null;
      return null;
    } catch (e) { return null; }
  }
  async function deckSlotLike(i) {
    try {
      const s = slots[i];
      const vid = s && s.parsed && s.parsed.id;
      if (!vid) return;
      if (!window.deck || !window.deck.youtubeRate) { errorLine.textContent = 'Bridge missing.'; return; }
      errorLine.textContent = 'Liking…';
      const r = await window.deck.youtubeRate({ videoId: vid, rating: 'like' });
      errorLine.textContent = (r && r.ok) ? 'Liked ♥.' : ('Like failed: ' + ((r && r.error) || '?'));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:26', e); }
  }
  async function deckSlotSubToggle(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return;
      if (!window.deck || !window.deck.youtubeSubStatus) { errorLine.textContent = 'Bridge missing.'; return; }
      let cid = deckYTChannelIdForSlot(i);
      if (!cid && s.parsed.kind === 'youtube' && s.parsed.id && window.deck.ytVideoDetails) {
        errorLine.textContent = 'Resolving channel…';
        try {
          const d = await window.deck.ytVideoDetails(s.parsed.id);
          if (d && d.ok && d.channelId) cid = d.channelId;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:39', e); }
      }
      if (!cid) { errorLine.textContent = 'Subscribe needs a channel ID — set a YouTube API key in Settings for channel links.'; return; }
      errorLine.textContent = 'Checking subscription…';
      const st = await window.deck.youtubeSubStatus(cid);
      if (!st || !st.ok) { errorLine.textContent = 'Subscribe check failed: ' + ((st && st.error) || '?'); return; }
      if (st.subscribed && st.subId) {
        const r = await window.deck.youtubeUnsubscribe(st.subId);
        errorLine.textContent = (r && r.ok) ? 'Unsubscribed.' : ('Unsubscribe failed: ' + ((r && r.error) || '?'));
      } else {
        const r = await window.deck.youtubeSubscribe(cid);
        errorLine.textContent = (r && r.ok) ? 'Subscribed ✓.' : ('Subscribe failed: ' + ((r && r.error) || '?'));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:52', e); }
  }
  // Chapter hopping: previous / next chapter on the strip (edge buttons,
  // shortcuts, palette). Tolerances keep boundary taps stable: near a
  // boundary counts as inside the chapter that starts there.
  function deckChapterStep(i, dir) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      const btns = fr ? Array.from(fr.querySelectorAll('.deck-chapters button[data-t]')) : [];
      if (!btns.length) { errorLine.textContent = 'No chapters on slot ' + (i + 1) + ' — YouTube chapters or AI chapters first.'; return false; }
      let pos = deckChapterPos(i);
      if (!(pos >= 0)) {
        // Position unknown (the YouTube player has not reported in yet): a
        // slow load can miss the one-shot event handshake, so re-attach it
        // here — listening-only, never resuming a paused video — then hop
        // from the best known spot instead of doing nothing.
        try {
          const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
          if (f && f.contentWindow) {
            f.contentWindow.postMessage(JSON.stringify({ event: 'listening', channel: 'deck' }), '*');
            f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:75', e); }
        try { pos = deckChapterPos(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:76', e); }
      }
      const ts = btns.map(b => parseFloat(b.dataset.t)).filter(t => isFinite(t));
      if (!ts.length) return false;
      let dst = null;
      if (dir < 0) {
        const prev = ts.filter(t => t < pos - 2);
        dst = prev.length ? prev[prev.length - 1] : 0;
      } else {
        const next = ts.filter(t => t > pos + 1);
        if (!next.length) { errorLine.textContent = 'Already in the last chapter.'; return false; }
        dst = next[0];
      }
      let sought = false;
      try { sought = deckSeekSlot(i, dst) !== false; } catch (e) { sought = false; }
      if (!sought) { errorLine.textContent = 'Could not seek slot ' + (i + 1) + ' — its player is not responding yet.'; return false; }
      try { deckChapterPaint(i, dst, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:92', e); }
      return true;
    } catch (e) { return false; }
  }
  // Unified hop: native/podcast chapters win when the slot has them, else the
  // on-screen strip. (Both are function declarations, so referencing them
  // here is safe no matter which part evaluated first.)
  function deckChapterStepAuto(i, dir) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const v = (typeof pbMedia === 'function') ? pbMedia(i) : null;
      if (v && v._chapters && v._chapters.length && typeof dmChapterStep === 'function') return dmChapterStep(i, dir);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:104', e); }
    return deckChapterStep(i, dir);
  }
  // Palette entries register after the whole bundle evaluates
  // (deckPaletteExtra is declared in a later part).
  setTimeout(() => {
    try {
      if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra && !deckPaletteExtra.__chapnav) {
        deckPaletteExtra.__chapnav = true;
        deckPaletteExtra.push(
          { label: 'Chapter: previous on active slot', run: () => deckChapterStepAuto(activeSlot, -1), icon: 'text', hay: 'chapter previous back section audio podcast' },
          { label: 'Chapter: next on active slot', run: () => deckChapterStepAuto(activeSlot, 1), icon: 'text', hay: 'chapter next forward section audio podcast skip' }
        );
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:118', e); }
  }, 0);
  function deckChaptersModal(title, chapters, i) {
    return deckChapterBrowserOpen(title, chapters, i);
  }
  // Persistent chapter strip under the slot player (YouTube descriptions).
  // Clickable: seeks native players directly, YouTube via postMessage.
  // AI chapters reuse the same strip (isAI) — never a separate window — and
  // never replace YouTube chapters: YT always wins, AI is the fallback.
  function deckChapterLabel(b, title, isAI) {
    const name = String(title || '');
    const time = fmtTime(parseFloat(b.dataset.t) || 0);
    b.dataset.chapterTitle = name;
    const stamp = document.createElement('span');
    stamp.className = 'chap-time';
    stamp.textContent = time;
    const label = document.createElement('span');
    label.className = 'chap-name';
    // Full title: the chip grows to its content and CSS ellipsis is the only
    // truncation, so a short strip never leaves dead space after a long name.
    label.textContent = name;
    b.replaceChildren(stamp, document.createTextNode(' '), label);
    b.title = (isAI ? 'AI · ' : '') + name + ' · ' + time + ' — click to jump';
  }
  function deckChapterStripPaint(i, ch, isAI, vid, metadata) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr || !ch || !ch.length || vid && chapterVideoId(slots[i])!==vid) return false;
      fr.querySelectorAll('.deck-chapters').forEach(el => el.remove());
      const strip = document.createElement('div');
      strip.className = 'deck-chapters' + (isAI ? ' ai-chapters' : '');
      if (vid) strip.dataset.vid = vid;
      strip.dataset.mediaUrl=slots[i]?.url||'';
      if (isAI) strip.dataset.ai = '1';
      strip._chapters = ch.map(c => ({...c}));
      strip._chapterMeta = metadata || null;
      const browse = document.createElement('button');
      browse.type = 'button'; browse.className = 'chap-open'; browse.textContent = 'Chapters';
      browse.setAttribute('aria-label', 'Open chapter browser');
      browse.addEventListener('click', e => { e.stopPropagation(); chapterBrowserOpenForSlot(i); });
      strip.appendChild(browse);
      if (isAI) {
        const tag = document.createElement('span');
        tag.className = 'ai-tag';
        tag.textContent = 'AI';
        tag.title = (metadata && metadata.local)
          ? 'Generated from the selected subtitle transcript and local-file metadata'
          : 'Generated chapters — YouTube has none for this video';
        strip.appendChild(tag);
      }
      const mkNav = (dir, label, title) => {
        const nv = document.createElement('button');
        nv.type = 'button';
        nv.dataset.nav = dir < 0 ? 'prev' : 'next';
        nv.className = 'chap-nav';
        nv.textContent = label;
        nv.title = title;
        nv.addEventListener('click', (e) => {
          e.stopPropagation();
          try { deckChapterStep(i, dir); } catch (err) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:189', err); }
        });
        return nv;
      };
      const prevBtn = mkNav(-1, '‹', typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Previous chapter', 'chapter-prev') : 'Previous chapter');
      prevBtn.setAttribute('data-sc-id', 'chapter-prev'); prevBtn.setAttribute('data-sc-base', 'Previous chapter');
      strip.appendChild(prevBtn);
      ch.forEach(c => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.t = String(c.t || 0);
        deckChapterLabel(b, c.title, isAI);
        if (isAI) b.dataset.ai = '1';
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          try { deckSeekSlot(i, c.t || 0); } catch (err) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:203', err); }
          try { deckChapterPaint(i, c.t || 0, true); } catch (err2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:204', err2); }
        });
        strip.appendChild(b);
      });
      const nextBtn = mkNav(1, '›', typeof deckShortcutTitle === 'function' ? deckShortcutTitle('Next chapter', 'chapter-next') : 'Next chapter');
      nextBtn.setAttribute('data-sc-id', 'chapter-next'); nextBtn.setAttribute('data-sc-base', 'Next chapter');
      strip.appendChild(nextBtn);
      const scr = fr.querySelector('.screen');
      if (scr && scr.parentElement === fr) fr.insertBefore(strip, scr.nextSibling);
      else fr.appendChild(strip);
      try { deckChapterPaint(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:212', e); }
      return true;
    } catch (e) { return false; }
  }
  // AI chapters onto the strip. Never replaces YouTube chapters (or a newer
  // strip): returns 'exists' when something is already there.
  function deckAiChapterStrip(i, list) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr || !list || !list.length) return false;
      const s = slots[i];
      if (!s) return false;
      const vid = s.parsed && s.parsed.id;
      const kind = String((s.parsed && s.parsed.kind) || s.kind || '');
      const local = !vid && (/^local/.test(kind) || kind === 'direct' || /^file:/i.test(s.url || ''));
      if (!vid && !local) return false;
      const cur = fr.querySelector('.deck-chapters');
      // YouTube chapters always win. A local file's generic embedded chapters
      // are exactly what AI chapters should replace.
      if (cur && !cur.dataset.ai && !local) return 'exists';
      return deckChapterStripPaint(i, list, true, vid || null, { local }) ? 'painted' : false;
    } catch (e) { return false; }
  }
  async function deckYtPageChaptersFromWebview(i, vid) {
    try {
      const w = screens[i] && screens[i].querySelector('webview[data-yt-page]');
      if (!w || !w.isConnected || w.dataset.ytPage !== vid || typeof w.executeJavaScript !== 'function') return [];
      const res = await w.executeJavaScript(`(() => {
        try {
          const d = window.ytInitialData;
          if (!d || typeof d !== 'object') return [];
          const textOf = (n) => !n ? '' : typeof n === 'string' ? n.trim() : typeof n.simpleText === 'string' ? n.simpleText.trim() : Array.isArray(n.runs) ? n.runs.map(r => (r && r.text) || '').join('').trim() : '';
          const overlay = d.playerOverlays && d.playerOverlays.playerOverlayRenderer;
          const decOuter = overlay && overlay.decoratedPlayerBarRenderer;
          const decBar = (decOuter && decOuter.decoratedPlayerBarRenderer) || decOuter;
          const multi = decBar && decBar.playerBar && decBar.playerBar.multiMarkersPlayerBarRenderer;
          const map = multi && Array.isArray(multi.markersMap) ? multi.markersMap : [];
          const pick = [];
          for (const key of ['DESCRIPTION_CHAPTERS', 'AUTO_CHAPTERS']) {
            for (const e of map) if (e && e.key === key && e.value && Array.isArray(e.value.chapters) && e.value.chapters.length) pick.push(e.value.chapters);
          }
          for (const list of pick) {
            const out = [];
            for (const row of list) {
              const cr = row && row.chapterRenderer;
              if (!cr) continue;
              const ms = Number(cr.timeRangeStartMillis);
              const title = textOf(cr.title);
              if (Number.isFinite(ms) && ms >= 0 && title) out.push({ t: Math.floor(ms / 1000), title });
            }
            if (out.length) return out;
          }
        } catch (_) {}
        return [];
      })()`);
      return Array.isArray(res) ? res : [];
    } catch (_) {
      return [];
    }
  }
  async function deckChapterStrip(i, _retryCount) {
    try {
      const retryCount = _retryCount | 0;
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr) return;
      const myToken = ((fr._chapToken | 0) + 1);
      fr._chapToken = myToken;
      const s = slots[i];
      const vid = s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id;
      if (!vid || !window.deck || !window.deck.ytVideoDetails) {
        // Local files keep an AI subtitle strip for the same media. A strip
        // for another file must not survive a slot change.
        if (!vid) {
          const cur = fr.querySelector('.deck-chapters');
          if (cur && cur.dataset.mediaUrl !== ((s && s.url) || '')) cur.remove();
        }
        return;
      }
      const old=fr.querySelector('.deck-chapters');if(old&&old.dataset.vid!==vid)old.remove();
      const d = await window.deck.ytVideoDetails(vid);
      if (fr._chapToken !== myToken) return;
      let ch = (d && d.chapters) || [];
      if (!slots[i] || !slots[i].parsed || slots[i].parsed.id !== vid) return;
      if(d?.live===true){fr.querySelectorAll('.deck-chapters').forEach(el=>el.remove());return;}
      if (!ch.length) {
        const wvCh = await deckYtPageChaptersFromWebview(i, vid);
        if (fr._chapToken !== myToken || !slots[i] || !slots[i].parsed || slots[i].parsed.id !== vid) return;
        if (wvCh.length) ch = wvCh;
      }
      if (ch.length) { deckChapterStripPaint(i, ch, false, vid, d); return; }
      // Transient network failure on ytVideoDetails: retry before giving up.
      if ((!d || d.ok === false) && retryCount < 2) {
        setTimeout(() => {
          try {
            if (fr._chapToken === myToken && slots[i]?.parsed?.id === vid && !fr.querySelector('.deck-chapters')) {
              deckChapterStrip(i, retryCount + 1);
            }
          } catch (_) {}
        }, 2500);
        return;
      }
      // No YouTube chapters: drop only another video's strip — an AI strip
      // for THIS video is the fallback, not stale. Then offer auto-chapters.
      const cur = fr.querySelector('.deck-chapters');
      if (cur && cur.dataset.vid !== vid) cur.remove();
      try { if (typeof aiAutoChaptersMaybe === 'function') aiAutoChaptersMaybe(i, vid); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:251', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:252', e); }
  }
  // Current playback position of a slot (native video first, YouTube reports
  // via infoDelivery, empty slot = -1).
  // Estimated YouTube-embed position: the iframe reports currentTime only a
  // few times per second, so while it plays we extrapolate from the last
  // report (playerState 1 = playing). Capped at the duration, never stale.
  function deckYtEstPos(i) {
    try {
      const s = slots[i];
      const t = s && s.ytTime;
      if (typeof t !== 'number' || !isFinite(t)) return null;
      const age = Date.now() - (s._ytAt || 0);
      if (s._ytState === 1 && age >= 0 && age < 30000) {
        const dur = (typeof s.ytDur === 'number' && isFinite(s.ytDur) && s.ytDur > 0) ? s.ytDur : Infinity;
        return Math.max(0, Math.min(dur, t + age / 1000));
      }
      return t;
    } catch (e) { return null; }
  }
  function deckChapterPos(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      const v = fr && (fr.querySelector('.nv-main') || fr.querySelector('video'));
      if (v && isFinite(v.currentTime)) return v.currentTime;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:277', e); }
    try {
      const t = deckYtEstPos(i);
      if (typeof t === 'number' && isFinite(t)) return t;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:281', e); }
    return -1;
  }
  // Follow the active chapter with context on both sides. Keep a pending
  // follow while the user browses so leaving the strip catches up even if
  // playback has not crossed another chapter boundary. Explicit chapter
  // clicks/hops follow immediately; resizing or revealing a slot refits it.
  const deckChapterResizeObs = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
    for (const ent of entries) {
      if (ent && ent.target) ent.target._chapFollow = true;
    }
  }) : null;
  function deckChapterPaint(i, pos, followNow = false) {
    const fr = (typeof frames !== 'undefined' && frames[i]) || document.querySelector('.screen-frame[data-slot="' + i + '"]');
    const strip = fr && fr.querySelector('.deck-chapters');
    if (!strip) return false;
    if (!strip._chapResizeObserved && deckChapterResizeObs) {
      strip._chapResizeObserved = true;
      try { deckChapterResizeObs.observe(strip); } catch (_) {}
    }
    if (pos == null) pos = deckChapterPos(i);
    let btns = strip._chapBtns;
    let times = strip._chapTimes;
    if (!btns || !btns.length || (btns[0] && btns[0].parentNode !== strip)) {
      btns = Array.from(strip.querySelectorAll('button[data-t]'));
      times = btns.map(b => parseFloat(b.dataset.t));
      strip._chapBtns = btns;
      strip._chapTimes = times;
    }
    if (!btns.length || !(pos >= 0)) {
      if (strip._chapOn !== -1) {
        btns.forEach(b => b.classList.remove('on'));
        strip._chapOn = -1;
      }
      strip._chapFollow = false;
      return false;
    }
    let on = 0;
    for (let j = 0; j < times.length; j++) { if (times[j] <= pos) on = j; }
    const changed = strip._chapOn !== on;
    if (changed) {
      if (strip._chapOn >= 0 && btns[strip._chapOn]) btns[strip._chapOn].classList.remove('on');
      if (btns[on]) btns[on].classList.add('on');
      strip._chapOn = on;
      strip._chapFollow = true;
    }
    if (followNow) strip._chapFollow = true;
    // Avoid 4x/sec forced layout reads (clientWidth/scrollWidth/getClientRects)
    // when neither the active chapter nor the strip size changed.
    if (!strip._chapFollow) return true;
    const width = strip.clientWidth, extent = strip.scrollWidth;
    strip._chapWidth = width;
    strip._chapExtent = extent;
    if (width && strip.getClientRects().length &&
        (followNow || (!strip.matches(':hover') && !strip.contains(document.activeElement)))) {
      try {
        const outer = strip.getBoundingClientRect(), chip = btns[on].getBoundingClientRect();
        const left = strip.scrollLeft + chip.left - outer.left - strip.clientLeft + (chip.width - width) / 2;
        // Scroll only this strip: scrollIntoView can also move the page or
        // another slot. Clamp the opening/closing chapters to the ends.
        strip.scrollTo({left: Math.max(0, Math.min(extent - width, left)), behavior:'instant'});
        strip._chapFollow = false;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:chapter-follow', e); }
    }
    return true;
  }
  // Paint ~4×/s so the active chapter flips the moment playback crosses a
  // boundary (position itself is extrapolated between iframe reports).
  setInterval(() => {
    try {
      if (document.hidden || !slots.some(Boolean)) return;
      const n = typeof layoutCount === 'number' ? layoutCount : (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 9);
      for (let i = 0; i < n; i++) {
        if (!slots[i]) continue;
        const fr = (typeof frames !== 'undefined' && frames[i]) || document.querySelector('.screen-frame[data-slot="' + i + '"]');
        if (fr && fr.querySelector('.deck-chapters')) deckChapterPaint(i);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:310', e); }
  }, 250);
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      chapterPaint: (i, pos) => deckChapterPaint(i, pos),
      chapterPos: (i) => deckChapterPos(i),
      chapterStripPaint: (i, ch, ai, vid) => { try { return deckChapterStripPaint(i, ch, !!ai, vid); } catch (e) { return false; } },
      chapterStep: (i, dir) => deckChapterStep(typeof i === 'number' ? i : activeSlot, dir),
      chaptersModal: (t, ch, i) => { try { deckChaptersModal(t, ch, i); return true; } catch (e) { return false; } },
      loadUrlSlot: (url, i) => { try { return loadUrl(url, (typeof i === 'number') ? i : activeSlot); } catch (e) { return false; } },
      chapterTestTime: (i, t) => {
        if (!slots[i]) { if (t == null) return 'no-slot'; slots[i] = {}; }
        const s = slots[i];
        const prev = (typeof s.ytTime === 'number') ? s.ytTime : null;
        if (t == null) delete s.ytTime; else s.ytTime = t;
        return prev;
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:328', e); }
  async function deckSlotChapters(i) {
    return chapterBrowserOpenForSlot(i);
  }
  async function deckSlotDetails(i) {
    try {
      const s = slots[i];
      const vid = s && s.parsed && s.parsed.id;
      if (!vid || !window.deck || !window.deck.ytVideoDetails) return;
      errorLine.textContent = 'Loading details…';
      const d = await window.deck.ytVideoDetails(vid);
      if (!d || !d.ok) { errorLine.textContent = 'Details failed: ' + ((d && d.error) || '?'); return; }
      errorLine.textContent = '';
      document.querySelectorAll('#ytDetailsModal').forEach(m => m.remove());
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'ytDetailsModal';
      bd.innerHTML = '<div class="modal"><h2>' + escHtml(d.title || 'Video') + '</h2>' +
        (d.channel ? '<p class="hint">' + escHtml(d.channel) + '</p>' : '') +
        '<div style="white-space:pre-wrap;font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1));color:var(--text-dim);max-height:40vh;overflow-y:auto">' + escHtml(d.desc || 'No description.') + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="ytDetailsClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:360', e); } };
      bd.querySelector('#ytDetailsClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:363', e); }
  }
  async function deckSlotEvents(i) {
    try {
      const s = slots[i];
      const login = s && s.parsed && s.parsed.channel;
      if (!login || !window.deck || !window.deck.twitchChannelEvents) return;
      errorLine.textContent = 'Loading channel events…';
      const r = await window.deck.twitchChannelEvents(login);
      if (!r || !r.ok) { errorLine.textContent = 'Events failed: ' + ((r && r.error) || '?'); return; }
      errorLine.textContent = '';
      const ev = r.events || {};
      const fmtSide = (outs) => outs && outs.length ? outs.map(o => escHtml((o.title || o.topic || o.id || '?') + ' (' + (o.status || o.state || '?') + ')')).join(', ') : 'none live';
      document.querySelectorAll('#twEventsModal').forEach(m => m.remove());
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'twEventsModal';
      const row = (name, v) => '<div class="settings-section">' + escHtml(name) + '</div><div style="font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1));color:var(--text-dim)">' + v + '</div>';
      const err = (e) => e ? '<span style="color:var(--text-faint)">' + escHtml(e) + '</span>' : '';
      bd.innerHTML = '<div class="modal"><h2>' + escHtml(login) + ' — events</h2>' +
        row('Predictions', (ev.predictions && ev.predictions.ok) ? fmtSide(ev.predictions.data) : err(ev.predictions && ev.predictions.error)) +
        row('Polls', (ev.polls && ev.polls.ok) ? fmtSide(ev.polls.data) : err(ev.polls && ev.polls.error)) +
        row('Hype train', (ev.hype && ev.hype.ok) ? fmtSide(ev.hype.data) : err(ev.hype && ev.hype.error)) +
        row('Recent markers', (ev.markers && ev.markers.ok) ? fmtSide((ev.markers.data || []).map(m => ({ title: (m.description || m.id), topic: fmtTime(m.position_seconds || 0) }))) : err(ev.markers && ev.markers.error)) +
        '<p class="hint">Predictions / polls / hype need a broadcaster or moderator token; reconnect Twitch if you are one.</p>' +
        '<div class="actions"><button type="button" class="primary" id="twEventsClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:390', e); } };
      bd.querySelector('#twEventsClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:393', e); }
  }
  async function deckSlotFollowToggle(i) {
    try {
      const s = slots[i];
      const login = s && s.parsed && s.parsed.channel;
      if (!login) return;
      const isFav = favorites.some(f => f.url === s.url);
      errorLine.textContent = (isFav ? 'Unfollowing ' : 'Following ') + login + '…';
      let platformOk = true, platformErr = '';
      try {
        if (isFav) {
          const r = await window.deck.twitchUnfollow(login);
          if (!r || !r.ok) { platformOk = false; platformErr = (r && r.error) || '?'; }
        } else {
          const r = await window.deck.twitchFollow(login);
          if (!r || !r.ok) { platformOk = false; platformErr = (r && r.error) || '?'; }
        }
      } catch (e) { platformOk = false; platformErr = String((e && e.message) || e).slice(0, 120); }
      if (isFav) favorites = favorites.filter(f => f.url !== s.url);
      else favorites.unshift({ url: s.url, label: s.label, kind: 'twitch' });
      saveFavorites(); renderFavorites(); renderChips(); refreshLiveBadges();
      errorLine.textContent = (isFav ? 'Unfollowed ' : 'Followed ') + login + ' in Deck' + (platformOk ? ' + Twitch.' : ' (Twitch: ' + platformErr + ').');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:416', e); }
  }
  async function deckSlotModes(i) {
    try {
      const s = slots[i];
      const slug = s && s.parsed && s.parsed.channel;
      if (!slug || !window.deck || !window.deck.fetchJson) return;
      errorLine.textContent = 'Loading chat modes…';
      const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug) + '/chatroom');
      const d = res && res.ok && res.data ? (res.data.data || res.data) : null;
      if (!d) { errorLine.textContent = 'Chat modes unavailable.'; return; }
      errorLine.textContent = '';
      const bit = (on, label) => (on ? '✅ ' : '❌ ') + label;
      const parts = [
        bit(d.slow_mode && d.slow_mode.enabled, 'Slow mode' + (d.slow_mode && d.slow_mode.enabled && d.slow_mode.message_interval ? ' (' + d.slow_mode.message_interval + 's)' : '')),
        bit(d.subscribers_mode && d.subscribers_mode.enabled, 'Subscribers only'),
        bit(d.followers_mode && d.followers_mode.enabled, 'Followers only' + (d.followers_mode && d.followers_mode.enabled ? ' (' + (d.followers_mode.min_duration || '?') + 'm)' : '')),
        bit(d.emotes_mode && d.emotes_mode.enabled, 'Emotes only')
      ];
      document.querySelectorAll('#kickModesModal').forEach(m => m.remove());
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'kickModesModal';
      bd.innerHTML = '<div class="modal"><h2>' + escHtml(slug) + ' — chat modes</h2>' +
        '<div style="font-size:calc(13px * var(--font-scale, 1) * var(--ui-scale, 1));line-height:2">' + parts.map(escHtml).join('<br>') + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="kickModesClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:443', e); } };
      bd.querySelector('#kickModesClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:446', e); }
  }
  document.addEventListener('mousedown', (e) => {
    if (slotPopupEl && !slotPopupEl.contains(e.target)) closeSlotPopup();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && slotPopupEl) closeSlotPopup();
  });

  function loadUrl(raw, targetSlot) {
    if (typeof deckSessionRequestCurrent === 'function' && !deckSessionRequestCurrent(arguments[2])) return;
    errorLine.textContent = '';
    const parsed = parseUrl(raw);
    if (!parsed) {
      errorLine.textContent = "Unsupported link. Use YouTube, Twitch, Kick, Rumble, Trovo, Facebook, Spotify, or File for local media. JioHotstar / Apple TV have no public embed API.";
      return;
    }
    // Loading into a higher slot grows the grid (auto-fit) so the stream is
    // never hidden off-layout — must happen before the slot clamp.
    try { ensureLayoutForSlot(typeof targetSlot === 'number' ? targetSlot : activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:465', e); }
    let slot = typeof targetSlot === 'number' ? Math.min(targetSlot, MAX_SLOTS - 1) : activeSlot;
    // Keep an explicitly chosen empty slot open while it loads: auto-fit packs the grid to
    // occupied slots and would otherwise collapse it before the media lands.
    if (typeof targetSlot === 'number') { try { deckReserveSlot(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:469', e); } }
    // An explicit slot (rules, the slot picker, end actions…) grows the grid
    // even with auto-fit off — never silently replaces slot 1 instead.
    if (slot >= layoutCount && slot > 0) { try { deckReserveSlot(slot); layoutCount = minimalLayoutFor(slot + 1); applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:472', e); } }
    if (slot >= layoutCount) slot = 0;

    // Bandwidth guard: degrade a background slot first, pause only as last resort.
    // Only YouTube + local files can truly pause/resume; other embeds refuse.
    const maxC = appSettings.maxConcurrent || 4;
    if (parsed.kind !== 'website' && !slots[slot] && countLoaded() >= maxC) {
      // Capping background slots to 480p may stretch the guard to at most 2×
      // its value; beyond that a background slot is paused. (Capping alone let
      // every new stream cap the previous one, so the limit never held.)
      const cands = countLoaded() < maxC * 2 ? deckPoolCandidates(slot) : [];
      if (cands.length && deckDegradeSlot(cands[0], 'pool')) {
        setTimeout(() => {
          try {
            errorLine.textContent = 'Bandwidth pool: capped a background slot at 480p (guard is ' + maxC + ').';
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:487', e); }
        }, 400);
      } else {
        const victim = pickBandwidthVictim(slot);
        if (victim >= 0) {
          pauseSlotForBandwidth(victim);
        } else {
          // No safe victim (only the active slot is pausable) - play anyway and
          // say so instead of refusing the load.
          setTimeout(() => {
            try {
              errorLine.textContent = 'Heads-up: ' + (countLoaded()) + ' streams are playing (guard is ' + maxC + '). Raise the limit in Settings if playback stutters.';
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:499', e); }
          }, 400);
        }
      }
    }

    setActiveSlot(slot);
    let kind = 'youtube';
    if (parsed.kind.startsWith('twitch')) kind = 'twitch';
    else if (parsed.kind.startsWith('kick')) kind = 'kick';
    else if (parsed.kind.startsWith('rumble')) kind = 'rumble';
    else if (parsed.kind.startsWith('trovo')) kind = 'trovo';
    else if (parsed.kind.startsWith('facebook')) kind = 'facebook';
    else if (parsed.kind.startsWith('spotify')) kind = 'spotify';
    else if (parsed.kind === 'website') kind = 'website';
    else if (parsed.kind === 'document') kind = 'document';

    // Preserve per-slot settings across reloads + preset/crash restores.
    const pendingSlotFlags = pendingSlotFlagsMap[slot] || null;
    if (pendingSlotFlags) { try { delete pendingSlotFlagsMap[slot]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:517', e); } }
    let keepSpotifyFull = false;
    const keepFlags = {};
    try {
      const prev = slots[slot];
      let sameMedia = prev && prev.url === raw;
      try { sameMedia = !!prev && deckCanonUrl(prev.url) === deckCanonUrl(raw); } catch (e) { /* Retain the exact URL comparison. */ }
      if (prev) {
        // Reloading keeps transport state; a different item starts with its own defaults.
        if (sameMedia) {
          const paused = typeof dkSlotPaused === 'function' ? dkSlotPaused(slot) : null;
          keepFlags.userPaused = paused == null ? !!prev.userPaused : paused;
          ['muted', 'volume'].forEach(k => { if (prev[k] !== undefined) keepFlags[k] = prev[k]; });
        }
        ['solo', 'duckLevel'].forEach(k => { if (prev[k] !== undefined) keepFlags[k] = prev[k]; });
      }
      keepSpotifyFull = !!(prev && prev.parsed && prev.parsed.kind === 'spotify' && prev.spotifyFull && parsed.kind === 'spotify');
      if (prev && prev.parsed && prev.parsed.kind === parsed.kind) {
        ['quality', 'speed', 'cc', 'autoNext', 'note', 'tags', 'duckLevel'].forEach(k => { if (prev[k] !== undefined) keepFlags[k] = prev[k]; });
        try { if (prev.zoom && typeof prev.zoom === 'object') keepFlags.zoom = { mode: prev.zoom.mode || 'fit', z: prev.zoom.z || 1, x: prev.zoom.x || 0, y: prev.zoom.y || 0, rot: prev.zoom.rot || 0, fh: !!prev.zoom.fh, fv: !!prev.zoom.fv }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:525', e); }
      }
      if (pendingSlotFlags) Object.assign(keepFlags, pendingSlotFlags);
      // Private mode sticks to the same item across reloads, never to a new URL.
      try { if (prev && prev.private && deckCanonUrl(prev.url) === deckCanonUrl(raw)) keepFlags.private = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:529', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:530', e); }
    // Flush the outgoing file while it still owns the slot and player.
    saveResumeForSlot(slot, true);
    try { destroySlotMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:533', e); }
    slots[slot] = {
      url: raw, label: parsed.label, kind, parsed, muted: !!keepFlags.muted, spotifyFull: keepSpotifyFull, private: !!keepFlags.private,
      userPaused: !!keepFlags.userPaused, solo: !!keepFlags.solo,
      quality: keepFlags.quality || (typeof deckDefaultQualityFor === 'function' ? deckDefaultQualityFor(parsed.kind) : 'auto'), speed: keepFlags.speed,
      cc: !!keepFlags.cc, autoNext: keepFlags.autoNext,
      zoom: keepFlags.zoom || { mode: 'fit', z: 1, x: 0, y: 0 },
      volume: (typeof keepFlags.volume === 'number') ? keepFlags.volume : undefined,
      note: keepFlags.note || '', tags: keepFlags.tags || '',
      duckLevel: (typeof keepFlags.duckLevel === 'number') ? keepFlags.duckLevel : undefined,
      bwPaused: false, touchedAt: Date.now(), _avApplied: false
    };
    // Re-attach a saved note/tags for this URL (fresh loads don't inherit them).
    try {
      if (!slots[slot].note && !slots[slot].tags) {
        const nt = deckSlotNoteGet(raw);
        if (nt) { slots[slot].note = nt.note || ''; slots[slot].tags = nt.tags || ''; }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:550', e); }
    if (keepSpotifyFull) { try { parsed.spotifyFull = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:551', e); } }
    // Per-item theater memory: re-theater this slot for videos saved that way.
    try { if (keepFlags.theater) setTimeout(() => { try { if (slots[slot] && slots[slot].url === raw) deckSetSlotTheater(slot, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:553', e); } }, 900); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:553', e); }
    // Quality/captions bake into embed URLs at build time.
    try {
      if ((parsed.kind === 'youtube' || parsed.kind === 'youtube-channel') && slots[slot].quality && slots[slot].quality !== 'auto') {
        parsed._vq = ytQualityParam(slots[slot].quality);
      } else { delete parsed._vq; }
      if ((parsed.kind === 'youtube' || parsed.kind === 'youtube-channel') && slots[slot].cc) {
        parsed._cc = 1;
      } else { delete parsed._cc; }
      if ((parsed.kind === 'twitch' || parsed.kind === 'twitch-vod') && slots[slot].quality && slots[slot].quality !== 'auto') {
        parsed._tq = twQualityParam(slots[slot].quality);
      } else { delete parsed._tq; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:565', e); }
    // VOD resume: pick up where you left off (YouTube embeds + local files)
    try {
      const rs = getResume(raw);
      if (rs && parsed.kind && (parsed.kind === 'youtube' || parsed.kind === 'youtube-channel')) {
        parsed._resumeStart = Math.floor(rs.t);
      } else if (parsed._resumeStart) {
        delete parsed._resumeStart;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:574', e); }
    try {
      if (!parsed._resumeStart && parsed.kind && (parsed.kind === 'twitch' || parsed.kind === 'kick')) {
        const rs2 = getResume(raw);
        if (rs2 && rs2.t >= 10) { parsed._resumeStart = Math.floor(rs2.t); parsed._resumeLabel = rs2.label || null; }
      }
    } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:580', e2); }
    screens[slot].innerHTML = '';
    parsed._startPaused = !!slots[slot].userPaused;
    if (parsed._resumeStart) slots[slot].ytTime = parsed._resumeStart;
    const iframe = buildIframe(parsed, !!slots[slot].muted);
    screens[slot].appendChild(iframe);
    wireHealth(slot, iframe);
    try { applySlotSpeed(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:585', e); }
    try { deckChapterStrip(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:586', e); }
    try { deckSlotStatsRefreshAll(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:587', e); }
    // A slow load must not pull the chat away from a slot focused meanwhile
    // (with "Chat follows the focused slot" the focused slot owns the chat).
    if ((slot === activeSlot || typeof deckChatFollowOn !== 'function' || !deckChatFollowOn()) && !(typeof deckChatLockSlot === 'function' && deckChatLockSlot() !== -1 && deckChatLockSlot() !== slot)) activeChatTab = slot;
    refreshChats();
    try { deckRefreshMixerIfOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:592', e); }
    // Live status is otherwise only checked for favorites — a channel pasted
    // straight into a slot would never resolve live, leaving live chat dead.
    try {
      if (typeof checkLive === 'function' && (parsed.kind === 'youtube-channel' || parsed.kind === 'youtube' || parsed.kind === 'twitch' || parsed.kind === 'kick')) {
        checkLive({ url: raw }).then(() => {
          try { if (slots[slot] && slots[slot].url === raw) refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:598', e); }
        }).catch(() => {});
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:601', e); }
    updateStatus();
    updateSlotPicker();
    updateSlotChrome();
    if (parsed.kind === 'spotify') {
      errorLine.textContent = 'Spotify loaded — if Play does nothing, use More ▸ Log in to Spotify first (Premium signs in once, then full songs play). ▣ toggles the full player.';
    }
    if (parsed._resumeStart) {
      let resumeName = parsed._resumeLabel || parsed.label || 'video';
      try { if (typeof deckFriendlyLabel === 'function') resumeName = deckFriendlyLabel(raw, resumeName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:610', e); }
      errorLine.textContent = 'Resumed ' + resumeName + ' from ' + fmtTime(parsed._resumeStart) + (deckRestartPreservesPosition(slot) ? ' — ↻ reloads from this position.' : ' — ↻ restarts from the beginning.');
    }

    // history — private slots leave no trace (recent, URL history, last URL).
    const privSlot = slots[slot] && slots[slot].private;
    if (!privSlot) pushHistory(raw);
    if (!privSlot) {
      try {
        const ck = deckCanonUrl(raw);
        recent = recent.filter(r => deckCanonUrl(r.url) !== ck);
      } catch (e) { recent = recent.filter(r => r.url !== raw); }
      recent.unshift({ url: raw, label: parsed.label, kind });
      saveRecent(); renderChips();
      try { if(!deckWorkspacePlaybackWindow())localStorage.setItem('deck_last_url', raw); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:624', e); }
    }
  }
  try { loadUrl = deckHookable('loadUrl', loadUrl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:627', e); }   // hooks: 01a

  // Search / URL history
  let urlHistory = [];
  try { const h = localStorage.getItem('deck_url_history'); if (h) urlHistory = JSON.parse(h); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:631', e); }
  function pushHistory(u) {
    urlHistory = [u].concat(urlHistory.filter(x => x !== u)).slice(0, 30);
    try { localStorage.setItem('deck_url_history', JSON.stringify(urlHistory)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:634', e); }
    if (urlHistoryList) urlHistoryList.innerHTML = urlHistory.map(x => '<option value="'+escHtml(String(x || ''))+'">').join('');
  }
  if (urlHistoryList) urlHistoryList.innerHTML = urlHistory.map(x => '<option value="'+escHtml(String(x || ''))+'">').join('');

  // ——— Paste-field suggestions ———
  // Friendlier than the old native <datalist> list: platform avatar, a readable
  // title where one is cached, the raw URL in mono, and the platform tag.
  const urlSuggestEl = document.getElementById('urlSuggest');
  let urlSuggestRows = [], urlSuggestAt = -1;
  function urlPrettyLabel(u) {
    try {
      const p = parseUrl(u);
      if (p && p.kind === 'youtube' && p.id) {
        if (typeof titleCache === 'object' && titleCache && titleCache[p.id]) return condenseTitle(titleCache[p.id]);
        return 'YouTube · ' + p.id;
      }
      if (p && p.kind === 'youtube-channel') return p.label || u;
      if (p && p.label) return p.label;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:653', e); }
    try {
      if (!/^https?:/i.test(u)) return String(u).split(/[\\/]/).pop() || u;
      return u.replace(/^https?:\/\/(www\.)?/, '').split('?')[0];
    } catch (e) { return u; }
  }
  function urlKindTag(u) {
    try {
      const p = parseUrl(u);
      if (!p) return /^https?:/i.test(u) ? 'WEB' : 'FILE';
      if (p.kind === 'youtube') return 'VIDEO';
      if (p.kind === 'youtube-channel') return 'CHANNEL';
      if (p.kind.startsWith('twitch')) return p.kind === 'twitch' ? 'LIVE' : 'VOD';
      if (p.kind.startsWith('kick')) return p.kind === 'kick' ? 'LIVE' : 'VOD';
      if (p.kind.startsWith('local')) return 'FILE';
      return p.kind.replace(/-/g, ' ').toUpperCase();
    } catch (e) { return ''; }
  }
  function showUrlSuggest() {
    if (!urlSuggestEl) return;
    const q = String(input.value || '').trim().toLowerCase();
    const pool = [];
    const seen = {};
    (urlHistory || []).forEach((u) => { if (u && !seen[u]) { seen[u] = 1; pool.push(u); } });
    (recent || []).forEach((r) => { if (r && r.url && !seen[r.url]) { seen[r.url] = 1; pool.push(r.url); } });
    const rows = pool.filter((u) => {
      if (!q) return true;
      return (u + ' ' + urlPrettyLabel(u)).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 8);
    if (!rows.length) { urlSuggestEl.hidden = true; urlSuggestRows = []; urlSuggestAt = -1; return; }
    urlSuggestRows = rows; urlSuggestAt = -1;
    let html = '<div class="us-head">' + (q ? 'Matches' : 'Recent') + '</div>';
    rows.forEach((u, i) => {
      html += '<button type="button" class="us-row" data-i="' + i + '" data-url="' + String(u).replace(/"/g, '&quot;') + '">' +
        deckAvatarTag(u, 18) +
        '<span class="us-meta"><span class="us-title"></span><span class="us-url"></span></span>' +
        '<span class="us-kind"></span></button>';
    });
    urlSuggestEl.innerHTML = html;
    rows.forEach((u, i) => {
      const row = urlSuggestEl.querySelector('.us-row[data-i="' + i + '"]');
      row.querySelector('.us-title').textContent = urlPrettyLabel(u);
      row.querySelector('.us-url').textContent = '';
      const kindEl = row.querySelector('.us-kind');
      kindEl.textContent = urlKindTag(u);
      const uBtn = typeof deckUrlIconEl === 'function' ? deckUrlIconEl(u, { tag: 'span', cls: 'us-url-ic' }) : null;
      if (uBtn) row.insertBefore(uBtn, kindEl);
      row.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus, let click land
      row.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('.us-url-ic')) return;
        e.preventDefault();
        hideUrlSuggest();
        input.value = u;
        loadUrl(u);
        try { input.blur(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:703', err); }
      });
    });
    urlSuggestEl.hidden = false;
  }
  function hideUrlSuggest() {
    if (urlSuggestEl) urlSuggestEl.hidden = true;
    urlSuggestRows = []; urlSuggestAt = -1;
  }
  function moveUrlSuggest(dir) {
    if (!urlSuggestEl || urlSuggestEl.hidden || !urlSuggestRows.length) return false;
    urlSuggestAt = (urlSuggestAt + dir + urlSuggestRows.length) % urlSuggestRows.length;
    urlSuggestEl.querySelectorAll('.us-row').forEach((r) => r.classList.toggle('on', +r.dataset.i === urlSuggestAt));
    return true;
  }
  try {
    input.addEventListener('focus', () => { try { showUrlSuggest(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:719', e); } });
    input.addEventListener('input', () => { try { showUrlSuggest(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:720', e); } });
    input.addEventListener('keydown', (e) => {
      if (!urlSuggestEl || urlSuggestEl.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (moveUrlSuggest(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
      } else if (e.key === 'Escape') {
        hideUrlSuggest(); e.preventDefault();
      }
    });
    input.addEventListener('blur', () => { setTimeout(hideUrlSuggest, 150); });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:730', e); }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = input.value.trim();
    if (!raw) {
      errorLine.textContent = 'Paste or type a YouTube, Twitch, Kick… link first.';
      try { input.focus(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:737', err); }
      return;
    }
    // Several links pasted at once arrive glued together (the one-line box
    // drops line breaks: "…?v=AAAhttps://…?v=BBB"). Split on every http(s)://
    // and whitespace: the first plays here, the rest go to the media queue.
    // A Kodi-style  url|Referer=https://…  is one link, not two.
    const links = /^https?:\/\/[^\s|]*\|/i.test(raw) ? [raw] : raw.split(/\s+|(?=https?:\/\/)/i).map(s => s.trim()).filter(Boolean);
    // Only when 2+ http(s) links are present — "/theme paper" or a search
    // phrase with spaces is not a list of links.
    if (links.length > 1 && (raw.match(/https?:\/\//gi) || []).length > 1) {
      loadUrl(links[0], activeSlot);
      let added = 0, skipped = 0;
      links.slice(1).forEach((u) => {
        const p = parseUrl(u);
        if (!p) { skipped++; return; }
        try { if (deckInQueue(u) >= 0) { skipped++; return; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:753', err); }
        ytQueue.push({ url: u, label: p.label || u, kind: p.kind, id: p.id });
        added++;
      });
      if (added) {
        saveQueue(); renderQueue();
              }
      setTimeout(() => {
        errorLine.textContent = 'Playing the first link' + (added ? ' — queued ' + added + ' more (Media queue)' : '') +
          (skipped ? ' · skipped ' + skipped + ' (unsupported or already queued)' : '') + '.';
      }, 1500);
      input.value = links[0];
      return;
    }
    loadUrl(raw, activeSlot);
  });

  // Recent + favorites
  let recent = [], favorites = [];
  try { const s = localStorage.getItem('deck_recent_v1'); if (s) recent = DeckLibraryData.items(JSON.parse(s)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:773', e); }
  try { const s = localStorage.getItem('deck_favorites_v1'); if (s) favorites = DeckLibraryData.items(JSON.parse(s)); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:774', e); }
  function saveRecent() { try { const raw=JSON.stringify(recent.slice(0,6));localStorage.setItem('deck_recent_v1',raw);deckCollectionChanged('recent',raw); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:775', e); } }
  function saveFavorites() { try { const raw=JSON.stringify(favorites);localStorage.setItem('deck_favorites_v1',raw);deckCollectionChanged('favorites',raw); } catch(e){ if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:776', e); } }
  try { saveFavorites = deckHookable('saveFavorites', saveFavorites); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:777', e); }   // hooks: 01a

  // The recent item a rendered chip stands for. Chips carry their URL, so a
  // search filter can't shift layers onto the wrong item by position.
  function deckRecentItemOf(chip, idx) {
    const url = chip && chip.dataset ? chip.dataset.url : '';
    return (url && recent.find(r => r.url === url)) || (url ? null : recent[idx]) || null;
  }
  function renderChips() { if(!DeckPanelRuntime.owns('recent'))return;
    const list = recent.filter(item => { try { if (typeof deckMatchItem === 'function') return deckMatchItem(item); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:786', e); } return matchesQuery(item.label) || matchesQuery(item.url); });
    chips.innerHTML = '';
    const recentEmpty = document.getElementById('recentEmpty');
    if (!list.length) {
      if (recentEmpty) recentEmpty.style.display = 'block';
      return;
    }
    if (recentEmpty) recentEmpty.style.display = 'none';
    const favUrlSet = new Set(favorites.map(f => f.url));
    const chipsFrag = document.createDocumentFragment();
    list.slice(0,6).forEach((item, idx) => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'chip';
      // Later render layers resolve icons, titles and drag data from this URL.
      chip.dataset.url = item.url;
      const isFav = favUrlSet.has(item.url);
      chip.innerHTML = '<span class="key">'+(idx+1)+'</span><span class="dot" style="background:'+kindColor(item.kind)+'"></span><span class="label"></span>' +
        '<button type="button" class="star'+(isFav?' on':'')+'" title="Favorite">★</button><button type="button" class="remove">×</button>';
      chip.querySelector('.label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:802', e); }
        return item.label;
      })();
      chip.addEventListener('click', (e) => {
        if (e.target.classList.contains('remove') || e.target.classList.contains('star')) return;
        input.value = item.url;
        loadUrl(item.url, e.shiftKey ? Math.min(activeSlot+1, layoutCount-1) : activeSlot);
      });
      chip.querySelector('.star').addEventListener('click', (e) => { e.stopPropagation(); toggleFavorite(item); });
      chip.querySelector('.remove').addEventListener('click', (e) => {
        e.stopPropagation(); recent = recent.filter(r => r.url !== item.url); saveRecent(); renderChips();
      });
      chipsFrag.appendChild(chip);
    });
    chips.appendChild(chipsFrag);
  }
  // Last-live hover: channel URL -> { at(ms), label } persisted locally.
  const LASTLIVE_KEY = 'deck_lastlive_v1';
  let __lastLiveRaw = null, __lastLiveObj = null;
  function deckLoadLastLive() {
    try {
      const raw = (typeof deckPrefGet === 'function' ? deckPrefGet(LASTLIVE_KEY) : localStorage.getItem(LASTLIVE_KEY)) || '{}';
      if (raw === __lastLiveRaw && __lastLiveObj) return __lastLiveObj;
      __lastLiveRaw = raw;
      __lastLiveObj = JSON.parse(raw) || {};
      return __lastLiveObj;
    } catch (e) { return {}; }
  }
  function deckSaveLastLive(m) {
    try {
      const raw = JSON.stringify(m);
      __lastLiveRaw = raw;
      __lastLiveObj = m || {};
      localStorage.setItem(LASTLIVE_KEY, raw);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:820', e); }
  }
  function deckTrackLive(url, st, label) {
    try {
      if (!url) return;
      const mm = deckLoadLastLive();
      if (st === 'on') { mm[url] = { at: Date.now(), label: String(label || '').slice(0, 80) }; deckSaveLastLive(mm); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:826', e); }
  }
  function deckLastLiveLine(url, map) {
    try {
      const mm = map || deckLoadLastLive(); const r = mm[url];
      if (!r || !r.at) return '';
      const age = Date.now() - r.at; const mins = Math.floor(age / 60000);
      const ago = mins < 1 ? 'just now' : mins < 60 ? mins + 'm ago' : Math.floor(mins / 60) < 24 ? Math.floor(mins / 60) + 'h ago' : Math.floor(mins / 1440) + 'd ago';
      const cur = liveStatus[url];
      if (cur === 'on') return 'live now';
      return 'last live ' + ago;
    } catch (e) { return ''; }
  }
  function badgeHtml(url) {
    const st = liveStatus[url] || 'unk';
    if (st === 'on') return '<span class="live-badge on">LIVE</span>';
    return deckContentTag(url) + (st === 'off'
      ? '<span class="live-badge off">OFF</span>'
      : '<span class="live-badge unk">·</span>');
  }
  try { badgeHtml = deckHookable('badgeHtml', badgeHtml); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:846', e); }   // hooks: 01a
  // Content-type tag so VODs, videos and livestreams read differently
  // everywhere (chips, queue, continue, related). Live channels rely on the
  // LIVE/OFF badge; everything else gets an explicit kind tag.
  function deckTipThumb(url) {
    // Video thumbnail for hover tooltips (up-next / queue / continue rows).
    // Channel artwork comes from the same metadata as its hover card.
    try {
      const cached=typeof deckVinfoGet==='function'&&deckVinfoGet(url);
      if(cached?.thumb)return cached.thumb;
      const p = parseUrl(String(url || ''));
      if(p&&DECK_CHANNEL_KINDS[p.kind]){
        const preview=deckChanPrevSync(url);
        return preview?.live?.thumb||(liveStatus[url]==='on'&&deckLiveThumb(url))||avatarCacheGet(url)||preview?.avatar||cached?.avatar||null;
      }
      if (p && p.kind === 'youtube' && p.id) return 'https://i.ytimg.com/vi/' + p.id + '/mqdefault.jpg';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:856', e); }
    return null;
  }
  function deckContentTag(url) {
    try {
      const p = parseUrl(String(url || ''));
      const k = p && p.kind;
      if (!k) return '';
      if (k === 'twitch-vod' || k === 'kick-vod') return '<span class="live-badge vod">VOD</span>';
      if (k === 'youtube' || k === 'twitch-clip') return '<span class="live-badge vid">VIDEO</span>';
      if (k === 'spotify') return '<span class="live-badge vid">AUDIO</span>';
      if (k && k.indexOf('local') === 0) return '<span class="live-badge vid">FILE</span>';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:868', e); }
    return '';
  }
  function renderFavorites() { if(!DeckPanelRuntime.owns('favorites'))return;
    favReel.style.display = 'block';
    const list = favorites.filter(item => matchesQuery(item.label) || matchesQuery(item.url));
    // A rebuild must not yank the list under the user (or under an open
    // right-click menu): remember every scrolled ancestor, restore after.
    const keepScroll = [];
    try {
      let p = favChips;
      while (p && p !== document.body) {
        if (p.scrollHeight > p.clientHeight + 1) keepScroll.push([p, p.scrollTop]);
        p = p.parentElement;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:883', e); }
    favChips.innerHTML = '';
    const favEmpty = document.getElementById('favEmpty');
    if (!list.length) {
      if (favEmpty) {
        favEmpty.style.display = 'block';
        favEmpty.textContent = favorites.length ? 'No favorites match your search' : 'No favorites yet — play a stream and press ★';
      }
      return;
    }
    if (favEmpty) favEmpty.style.display = 'none';
    const lastLiveMap = deckLoadLastLive();
    const favFrag = document.createDocumentFragment();
    list.forEach(item => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'chip'; chip.draggable = true;
      chip.dataset.url = item.url;
      chip.innerHTML = badgeHtml(item.url)+'<span class="dot" style="background:'+kindColor(item.kind)+'"></span><span class="label"></span><button type="button" class="remove">×</button>';
      chip.querySelector('.label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:899', e); }
        return item.label;
      })();
      try {
        const ll = deckLastLiveLine(item.url, lastLiveMap);
        chip.title = item.label + (ll ? ' — ' + ll : '') + ' — drag to slot · click to load';
      } catch (e2) { try { chip.title = item.label; } catch (e3) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:905', e3); } }
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-deck-fav', item.url);
        e.dataTransfer.setData('text/plain', item.url);
        e.dataTransfer.effectAllowed = 'copy';
      });
      chip.addEventListener('click', (e) => {
        if (e.target.classList.contains('remove')) return;
        input.value = item.url;
        loadUrl(item.url, e.shiftKey ? Math.min(activeSlot+1, layoutCount-1) : activeSlot);
      });
      chip.querySelector('.remove').addEventListener('click', (e) => {
        e.stopPropagation();
        favorites = favorites.filter(f => f.url !== item.url);
        saveFavorites(); renderFavorites(); renderChips();
      });
      favFrag.appendChild(chip);
    });
    favChips.appendChild(favFrag);
    try { keepScroll.forEach(([el, top]) => { el.scrollTop = top; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:923', e); }
  }
  function toggleFavorite(item) {
    if (favorites.some(f => f.url === item.url)) favorites = favorites.filter(f => f.url !== item.url);
    else {
      let fl = item.label;
      try { if (typeof deckFriendlyLabel === 'function') fl = deckFriendlyLabel(item.url, item.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:929', e); }
      const favEntry = { url: item.url, label: fl, kind: item.kind };
      if (item.openAs) favEntry.openAs = item.openAs;
      favorites.unshift(favEntry);
    }
    saveFavorites(); renderFavorites(); renderChips(); refreshLiveBadges();
  }
  favAddBtn.addEventListener('click', () => {
    const raw = input.value.trim();
    if (!raw) { errorLine.textContent = 'Enter a URL first.'; return; }
    const parsed = parseUrl(raw);
    if (!parsed) { errorLine.textContent = "Couldn't read that link."; return; }
    try {
      const dup = deckFindFavorite(raw);
      if (dup) { let dn = dup.label || dup.url; try { if (typeof deckFriendlyLabel === 'function') dn = deckFriendlyLabel(dup.url, dn); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:941', e); } errorLine.textContent = 'Already in ★ favorites (' + dn + ').'; return; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:942', e); }
    let k = 'youtube';
    if (parsed.kind.startsWith('twitch')) k = 'twitch';
    else if (parsed.kind.startsWith('kick')) k = 'kick';
    else if (parsed.kind.startsWith('rumble')) k = 'rumble';
    else if (parsed.kind.startsWith('trovo')) k = 'trovo';
    else if (parsed.kind.startsWith('facebook')) k = 'facebook';
    else if (parsed.kind.startsWith('spotify')) k = 'spotify';
    else if (parsed.kind === 'website') k = 'website';
    toggleFavorite({ url: raw, label: parsed.label, kind: k });
    errorLine.textContent = '';
  });
  // Initial chips/favorites render runs once in 211-audit-fixes after all decorators install.

  // Live status
  // A failed request says nothing about whether a channel is live. Keep the
  // last confirmed verdict so one throttled poll cannot empty "Live only"
  // (which collapsed the Favorites reel and clamped the page to the top).
  function deckLiveUnknown(url) {
    try {
      const st = liveStatus[url];
      if (st !== 'on' && st !== 'off') liveStatus[url] = 'unk';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:959', e); }
  }
  async function checkLive(item) {
    let oldSt = null;
    try { oldSt = liveStatus[item.url]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:961', e); }
    try {
      const parsed = parseUrl(item.url);
      if (!parsed) { deckLiveUnknown(item.url); return; }
      if (parsed.kind === 'kick' && parsed.channel && window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(parsed.channel));
        if (res && res.ok && res.data && Object.prototype.hasOwnProperty.call(res.data, 'livestream')) {
          liveStatus[item.url] = res.data.livestream ? 'on' : 'off';
          const ls=res.data.livestream;if(ls)deckLiveMetaStore(item.url,{viewers:ls.viewer_count||ls.viewers||0,game:(ls.categories&&ls.categories[0]&&ls.categories[0].name)||''});
          try { if (res.data.livestream && typeof deckLiveStartNote === 'function') deckLiveStartNote(item.url, res.data.livestream.start_time || res.data.livestream.created_at); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:967', e2); }
          try { deckTrackLive(item.url, liveStatus[item.url], parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:968', e2); }
          return;
        }
      }
      if (parsed.kind === 'twitch' && parsed.channel && deckTwitchReads() && window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(parsed.channel.toLowerCase())
        );
        if (res && res.ok && res.data && (Array.isArray(res.data.data) || Array.isArray(res.data))) {
          const arr = Array.isArray(res.data.data) ? res.data.data : res.data;
          liveStatus[item.url] = arr.length ? 'on' : 'off';
          try { if (arr[0] && typeof deckLiveStartNote === 'function') deckLiveStartNote(item.url, arr[0].started_at); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:979', e2); }
          try { deckTrackLive(item.url, liveStatus[item.url], parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:980', e2); }
          return;
        }
        if (res && !res.ok) {
          deckLiveUnknown(item.url);
          liveStatus['__err_' + item.url] = (res.status || '') + ' ' + (res.error || 'Twitch did not answer');
          return;
        }
      }
      if (parsed.kind === 'youtube' && parsed.id && window.deck && window.deck.ytVideoLive) {
        // Key-free first: is this watch URL live right now? Catches live
        // videos without an API key (which used to sit on VOD replay).
        try {
          const vl = await window.deck.ytVideoLive(parsed.id);
          if (vl && vl.ok) {
            if (vl.live) { liveStatus[item.url] = 'on'; try { deckTrackLive(item.url, 'on', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:995', e2); } return; }
            if (vl.page === true) { liveStatus[item.url] = 'off'; try { deckTrackLive(item.url, 'off', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:996', e2); } return; }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:998', e); }
      }
      // Last resort for youtube-channel with no verdict (e.g. CNN UCupvZG-5ko_eiXAupbDfxWw on consent pages):
      // retry the /live probe with every known target form before giving up.
      if (parsed.kind === 'youtube-channel' && liveStatus[item.url] !== 'on' && window.deck && window.deck.ytChannelLive) {
        try {
          const targets = [];
          if (parsed.channelId) { targets.push(parsed.channelId); targets.push('https://www.youtube.com/channel/' + parsed.channelId + '/live'); }
          if (parsed.handle) targets.push('@' + parsed.handle);
          if (parsed.legacy) targets.push('@' + parsed.legacy);
          for (let ti = 0; ti < targets.length; ti++) {
            try {
              const rr = await window.deck.ytChannelLive(targets[ti]);
              if (rr && rr.ok && rr.live && rr.videoId) {
                liveStatus[item.url] = 'on';
                try { deckLiveMetaStore(item.url,{ videoId: rr.videoId, viewers: (rr.viewers != null ? rr.viewers : null) }); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1013', e2); }
                try { deckTrackLive(item.url, 'on', parsed.handle || parsed.channelId); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1014', e2); }
                return;
              }
            } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1017', e2); }
          }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1019', e2); }
      }
      if (parsed.kind === 'youtube' && parsed.id && appSettings.youtubeApiKey && window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/videos?part=snippet&id=' + encodeURIComponent(parsed.id) +
          '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        if (res && res.ok && res.data && res.data.items && res.data.items[0]) {
          const live = res.data.items[0].snippet && res.data.items[0].snippet.liveBroadcastContent === 'live';
          liveStatus[item.url] = live ? 'on' : 'off';
          try { deckTrackLive(item.url, liveStatus[item.url], parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1029', e2); }
          return;
        }
      }
      deckLiveUnknown(item.url);
    } catch(e) { deckLiveUnknown(item.url); }
    // A resolved status can flip the chat panel (replay vs live). If this URL
    // sits in a loaded slot, rebuild chats once (debounced) so a late "live"
    // doesn't leave a stale replay panel behind.
    try {
      const nowSt = liveStatus[item.url];
      if (nowSt !== oldSt && (nowSt === 'on' || oldSt === 'on')) {
        let loaded = false;
        for (let k = 0; k < MAX_SLOTS; k++) {
          if (slots[k] && slots[k].url === item.url) { loaded = true; break; }
        }
        if (loaded) {
          if (deckLiveChatRefreshT) clearTimeout(deckLiveChatRefreshT);
          deckLiveChatRefreshT = setTimeout(() => { try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1047', e); } }, 1200);
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1050', e); }
  }
  var deckLiveChatRefreshT = null;
  // Live polling with per-URL cache + error backoff (cuts YouTube page
  // scrapes: recent OFFs aren't re-fetched for 3 min, errors back off up
  // to 15 min). Interval is configurable in Settings.
  var deckLiveCache = {};
  function deckLivePollMs() {
    try {
      const s = parseInt(localStorage.getItem('deck_live_poll_s'), 10);
      if (isFinite(s)) return Math.max(20000, Math.min(900000, s * 1000));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1061', e); }
    return 60000;
  }
  function deckLiveShouldCheck(url) {
    try {
      const c = deckLiveCache[url];
      if (!c) return true;
      const age = Date.now() - (c.at || 0);
      if ((c.fails | 0) > 0) return age > Math.min(15 * 60000, (c.fails | 0) * 2 * 60000);
      if (c.state === 'off') return age > 3 * 60000;
      if (c.state === 'on') return age >= Math.min(15000,deckLivePollMs());
      return true;
    } catch (e) { return true; }
  }
  function deckLiveRecorded(url, ok) {
    try {
      const c = deckLiveCache[url] || { fails: 0 };
      c.at = Date.now();
      c.state = liveStatus[url] || 'unk';
      c.fails = ok ? 0 : ((c.fails | 0) + 1);
      deckLiveCache[url] = c;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1081', e); }
  }
  var deckLivePollTimer = null;
  // Both live pollers (this one and the batched favourites+slots poll in 09)
  // run on the same interval. Letting them race doubled every channel-page
  // fetch - the burst is what throttled YouTube into "unknown" verdicts and
  // dropped live favourites out of Live only. One shared gate: whoever starts
  // first runs, the other waits its turn.
  var deckLivePollGate = null,deckLivePollTargets='';
  function deckLivePollRun(fn) {
    const targets=JSON.stringify([(favorites||[]).map(x=>x.url),(slots||[]).slice(0,layoutCount).map(x=>x?.url||'')]);
    if(deckLivePollGate){
      if(targets===deckLivePollTargets)return deckLivePollGate;
      return deckLivePollGate.then(()=>deckLivePollRun(fn),()=>deckLivePollRun(fn));
    }
    deckLivePollTargets=targets;
    // Both entry points use the complete favorites + loaded-slots poll.
    // Otherwise coalescing behind the older favorites-only poll loses slots.
    const run=Promise.resolve().then(typeof refreshLiveBadgesBatchedCore==='function'?refreshLiveBadgesBatchedCore:fn);
    deckLivePollGate=run.finally(()=>{deckLivePollGate=null;});return deckLivePollGate;
  }
  function deckLivePaintKey(items) {
    return JSON.stringify(items.map(it=>{
      const v=typeof deckVinfoGet==='function'?deckVinfoGet(it.url)||{}:{},p=parseUrl(it.url)||{};
      return [it,liveStatus[it.url],liveMeta[it.url],typeof avatarCacheGet==='function'?avatarCacheGet(it.url):'',v.title,v.channel,v.thumb,v.avatar,v.views,v.viewers,v.live,typeof titleCache==='object'?titleCache[p.id]:''];
    }));
  }
  let deckLivePaintPending=0;
  function deckLivePaint(flags) {
    if(deckAppHidden||document.hidden){deckLivePaintPending|=flags;return;}
    if(flags&1)renderFavorites();if(flags&2)renderChips();
  }
  deckEvery(2000,()=>{const flags=deckLivePaintPending;deckLivePaintPending=0;deckLivePaint(flags);},{when:()=>deckLivePaintPending>0});
  function deckScheduleLivePoll() {
    try {
      if (deckLivePollTimer) clearInterval(deckLivePollTimer);
      deckLivePollTimer = setInterval(refreshLiveBadges, deckLivePollMs());
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('07-slot-extras-paste-suggest:1088', e); }
  }
  async function refreshLiveBadgesCore() {
    if (!favorites.length) return;
    const before=deckLivePaintKey(favorites);
    // Bounded concurrency: a dozen-plus 1.2 MB channel pages at once gets
    // throttled by YouTube, which used to leave half the badges wrong.
    const queue = favorites.slice();
    const workers = [];
    for (let w = 0; w < 4; w++) {
      workers.push((async () => {
        while (queue.length) {
          const f = queue.shift();
          try {
            if (!deckLiveShouldCheck(f.url)) continue;
            await checkLive(f);
            deckLiveRecorded(f.url, true);
          } catch (e) { deckLiveRecorded(f.url, false); }
        }
      })());
    }
    await Promise.all(workers);
    if(before!==deckLivePaintKey(favorites))deckLivePaint(1);
  }
  // Gate the fan-out so this poller and the batched one never check the same
  // channel pages at the same time.
  function refreshLiveBadges() { return deckLivePollRun(refreshLiveBadgesCore); }
  setTimeout(refreshLiveBadges, 1500);
  deckScheduleLivePoll();
