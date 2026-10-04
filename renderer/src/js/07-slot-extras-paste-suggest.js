  // ——— Slot extras: like/sub/chapters/details (YT), events/follow (Twitch), modes (Kick) ———
  function deckExtrasOut(msg) {
    try {
      const el = document.getElementById('slotExtrasOut');
      if (el) el.textContent = msg;
      errorLine.textContent = msg;
    } catch (e) {}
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
    } catch (e) {}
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
        } catch (e) {}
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
    } catch (e) {}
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
      const pos = deckChapterPos(i);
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
      try { deckSeekSlot(i, dst); } catch (e) { return false; }
      try { deckChapterPaint(i, dst); } catch (e) {}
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
    } catch (e) {}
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
    } catch (e) {}
  }, 0);
  function deckChaptersModal(title, chapters, i) {
    try {
      document.querySelectorAll('#chaptersModal').forEach(m => m.remove());
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'chaptersModal';
      bd.innerHTML = '<div class="modal"><h2>' + escHtml(title || 'Chapters') + '</h2>' +
        (chapters.length ? chapters.map(c =>
          '<div class="recap-row" data-t="' + c.t + '"><span class="recap-time">' + escHtml(fmtTime(c.t)) + '</span>' +
          '<span class="recap-sample">' + escHtml(c.title) + '</span></div>'
        ).join('') : '<p class="hint">No timestamp chapters in this video\u2019s description.</p>') +
        '<div class="actions"><button type="button" id="chaptersCopy">Copy</button><button type="button" class="primary" id="chaptersClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#chaptersClose').addEventListener('click', close);
      const cp = bd.querySelector('#chaptersCopy');
      if (cp) cp.addEventListener('click', () => {
        try {
          const txt = (chapters || []).map(c => fmtTime(c.t || 0) + ' - ' + (c.title || '')).join('\n');
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
          errorLine.textContent = 'Chapters copied (' + (chapters || []).length + ').';
        } catch (e) {}
      });
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      try {
        const pos = deckChapterPos(i);
        if (pos >= 0) {
          let on = null;
          bd.querySelectorAll('.recap-row').forEach(row => {
            if (parseFloat(row.getAttribute('data-t')) <= pos) on = row;
          });
          if (on) { on.classList.add('on'); try { on.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
        }
      } catch (e) {}
      bd.querySelectorAll('.recap-row').forEach(row => row.addEventListener('click', () => {
        deckSeekSlot(i, parseFloat(row.getAttribute('data-t')) || 0);
        close();
      }));
    } catch (e) {}
  }
  // Persistent chapter strip under the slot player (YouTube descriptions).
  // Clickable: seeks native players directly, YouTube via postMessage.
  // AI chapters reuse the same strip (isAI) — never a separate window — and
  // never replace YouTube chapters: YT always wins, AI is the fallback.
  function deckChapterStripPaint(i, ch, isAI, vid) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr || !ch || !ch.length) return false;
      fr.querySelectorAll('.deck-chapters').forEach(el => el.remove());
      const strip = document.createElement('div');
      strip.className = 'deck-chapters' + (isAI ? ' ai-chapters' : '');
      if (vid) strip.dataset.vid = vid;
      if (isAI) strip.dataset.ai = '1';
      if (isAI) {
        const tag = document.createElement('span');
        tag.className = 'ai-tag';
        tag.textContent = 'AI';
        tag.title = 'Generated chapters — YouTube has none for this video';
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
          try { deckChapterStep(i, dir); } catch (err) {}
        });
        return nv;
      };
      strip.appendChild(mkNav(-1, '‹', 'Previous chapter (Ctrl+Left)'));
      ch.slice(0, 60).forEach(c => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.t = String(c.t || 0);
        b.textContent = (c.title || '').slice(0, 40);
        b.title = (isAI ? 'AI · ' : '') + (c.title || '') + ' · ' + fmtTime(c.t || 0) + ' — click to jump';
        if (isAI) b.dataset.ai = '1';
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          try { deckSeekSlot(i, c.t || 0); } catch (err) {}
          try { deckChapterPaint(i, c.t || 0); } catch (err2) {}
        });
        strip.appendChild(b);
      });
      strip.appendChild(mkNav(1, '›', 'Next chapter (Ctrl+Right)'));
      const scr = fr.querySelector('.screen');
      if (scr && scr.parentElement === fr) fr.insertBefore(strip, scr.nextSibling);
      else fr.appendChild(strip);
      try { deckChapterPaint(i); } catch (e) {}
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
      const vid = s && s.parsed && s.parsed.id;
      if (!vid) return false;
      const cur = fr.querySelector('.deck-chapters');
      if (cur && !cur.dataset.ai) return 'exists';
      return deckChapterStripPaint(i, list, true, vid) ? 'painted' : false;
    } catch (e) { return false; }
  }
  async function deckChapterStrip(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr) return;
      const myToken = ((fr._chapToken | 0) + 1);
      fr._chapToken = myToken;
      const s = slots[i];
      const vid = s && s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel') && s.parsed.id;
      if (!vid || !window.deck || !window.deck.ytVideoDetails) {
        if (!vid) fr.querySelectorAll('.deck-chapters').forEach(el => el.remove());
        return;
      }
      const d = await window.deck.ytVideoDetails(vid);
      if (fr._chapToken !== myToken) return;
      const ch = (d && d.chapters) || [];
      if (!slots[i] || !slots[i].parsed || slots[i].parsed.id !== vid) return;
      if (ch.length) { deckChapterStripPaint(i, ch, false, vid); return; }
      // No YouTube chapters: drop only another video's strip — an AI strip
      // for THIS video is the fallback, not stale. Then offer auto-chapters.
      const cur = fr.querySelector('.deck-chapters');
      if (cur && cur.dataset.vid !== vid) cur.remove();
      try { if (typeof aiAutoChaptersMaybe === 'function') aiAutoChaptersMaybe(i, vid); } catch (e) {}
    } catch (e) {}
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
    } catch (e) {}
    try {
      const t = deckYtEstPos(i);
      if (typeof t === 'number' && isFinite(t)) return t;
    } catch (e) {}
    return -1;
  }
  // Highlight the chapter containing pos (or the live position). Scrolls the
  // new active chip into view unless the pointer is browsing the strip.
  function deckChapterPaint(i, pos) {
    const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
    const strip = fr && fr.querySelector('.deck-chapters');
    if (!strip) return false;
    if (pos == null) pos = deckChapterPos(i);
    const btns = Array.from(strip.querySelectorAll('button[data-t]'));
    if (!btns.length || !(pos >= 0)) { btns.forEach(b => b.classList.remove('on')); strip._chapOn = -1; return false; }
    let on = 0;
    btns.forEach((b, j) => { if (parseFloat(b.dataset.t) <= pos) on = j; });
    btns.forEach((b, j) => b.classList.toggle('on', j === on));
    if (strip._chapOn !== on) {
      strip._chapOn = on;
      try { if (!strip.matches(':hover')) btns[on].scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    }
    return true;
  }
  // Paint ~4×/s so the active chapter flips the moment playback crosses a
  // boundary (position itself is extrapolated between iframe reports).
  setInterval(() => {
    try {
      for (let i = 0; i < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 9); i++) {
        const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
        if (fr && fr.querySelector('.deck-chapters')) deckChapterPaint(i);
      }
    } catch (e) {}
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
  } catch (e) {}
  async function deckSlotChapters(i) {
    try {
      const s = slots[i];
      const vid = s && s.parsed && s.parsed.id;
      if (!vid || !window.deck || !window.deck.ytVideoDetails) return;
      errorLine.textContent = 'Loading chapters…';
      const d = await window.deck.ytVideoDetails(vid);
      if (!d || !d.ok) { errorLine.textContent = 'Chapters failed: ' + ((d && d.error) || '?'); return; }
      errorLine.textContent = '';
      if (d.limited) errorLine.textContent = 'Full chapters need a YouTube API key in Settings (YouTube is rate-limiting Deck).';
      deckChaptersModal((d.title || 'Chapters'), d.chapters || [], i);
    } catch (e) {}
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
        '<div style="white-space:pre-wrap;font-size:13px;color:var(--text-dim);max-height:40vh;overflow-y:auto">' + escHtml(d.desc || 'No description.') + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="ytDetailsClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#ytDetailsClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
    } catch (e) {}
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
      const row = (name, v) => '<div class="settings-section">' + escHtml(name) + '</div><div style="font-size:13px;color:var(--text-dim)">' + v + '</div>';
      const err = (e) => e ? '<span style="color:var(--text-faint)">' + escHtml(e) + '</span>' : '';
      bd.innerHTML = '<div class="modal"><h2>' + escHtml(login) + ' — events</h2>' +
        row('Predictions', (ev.predictions && ev.predictions.ok) ? fmtSide(ev.predictions.data) : err(ev.predictions && ev.predictions.error)) +
        row('Polls', (ev.polls && ev.polls.ok) ? fmtSide(ev.polls.data) : err(ev.polls && ev.polls.error)) +
        row('Hype train', (ev.hype && ev.hype.ok) ? fmtSide(ev.hype.data) : err(ev.hype && ev.hype.error)) +
        row('Recent markers', (ev.markers && ev.markers.ok) ? fmtSide((ev.markers.data || []).map(m => ({ title: (m.description || m.id), topic: fmtTime(m.position_seconds || 0) }))) : err(ev.markers && ev.markers.error)) +
        '<p class="hint">Predictions / polls / hype need a broadcaster or moderator token; reconnect Twitch if you are one.</p>' +
        '<div class="actions"><button type="button" class="primary" id="twEventsClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#twEventsClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
    } catch (e) {}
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
    } catch (e) {}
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
        '<div style="font-size:13px;line-height:2">' + parts.map(escHtml).join('<br>') + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="kickModesClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#kickModesClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
    } catch (e) {}
  }
  document.addEventListener('mousedown', (e) => {
    if (slotPopupEl && !slotPopupEl.contains(e.target)) closeSlotPopup();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && slotPopupEl) closeSlotPopup();
  });

  function loadUrl(raw, targetSlot) {
    errorLine.textContent = '';
    const parsed = parseUrl(raw);
    if (!parsed) {
      errorLine.textContent = "Unsupported link. Use YouTube, Twitch, Kick, Rumble, Trovo, Facebook, Spotify, or File for local media. JioHotstar / Apple TV have no public embed API.";
      return;
    }
    // Loading into a higher slot grows the grid (auto-fit) so the stream is
    // never hidden off-layout — must happen before the slot clamp.
    try { ensureLayoutForSlot(typeof targetSlot === 'number' ? targetSlot : activeSlot); } catch (e) {}
    let slot = typeof targetSlot === 'number' ? Math.min(targetSlot, MAX_SLOTS - 1) : activeSlot;
    // An explicit slot (rules, the slot picker, end actions…) grows the grid
    // even with auto-fit off — never silently replaces slot 1 instead.
    if (slot >= layoutCount && slot > 0) { try { layoutCount = minimalLayoutFor(slot + 1); applyLayout(); } catch (e) {} }
    if (slot >= layoutCount) slot = 0;

    // Bandwidth guard: degrade a background slot first, pause only as last resort.
    // Only YouTube + local files can truly pause/resume; other embeds refuse.
    const maxC = appSettings.maxConcurrent || 4;
    if (!slots[slot] && countLoaded() >= maxC) {
      // Capping background slots to 480p may stretch the guard to at most 2×
      // its value; beyond that a background slot is paused. (Capping alone let
      // every new stream cap the previous one, so the limit never held.)
      const cands = countLoaded() < maxC * 2 ? deckPoolCandidates(slot) : [];
      if (cands.length && deckDegradeSlot(cands[0], 'pool')) {
        setTimeout(() => {
          try {
            errorLine.textContent = 'Bandwidth pool: capped a background slot at 480p (guard is ' + maxC + ').';
          } catch (e) {}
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
            } catch (e) {}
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

    // Preserve per-slot settings across reloads + preset/crash restores.
    const pendingSlotFlags = pendingSlotFlagsMap[slot] || null;
    if (pendingSlotFlags) { try { delete pendingSlotFlagsMap[slot]; } catch (e) {} }
    let keepSpotifyFull = false;
    const keepFlags = {};
    try {
      const prev = slots[slot];
      keepSpotifyFull = !!(prev && prev.parsed && prev.parsed.kind === 'spotify' && prev.spotifyFull && parsed.kind === 'spotify');
      if (prev && prev.parsed && prev.parsed.kind === parsed.kind) {
        ['quality', 'speed', 'cc', 'autoNext', 'volume', 'muted', 'note', 'tags', 'duckLevel'].forEach(k => { if (prev[k] !== undefined) keepFlags[k] = prev[k]; });
        try { if (prev.zoom && typeof prev.zoom === 'object') keepFlags.zoom = { mode: prev.zoom.mode || 'fit', z: prev.zoom.z || 1, x: prev.zoom.x || 0, y: prev.zoom.y || 0, rot: prev.zoom.rot || 0, fh: !!prev.zoom.fh, fv: !!prev.zoom.fv }; } catch (e) {}
      }
      if (pendingSlotFlags) Object.assign(keepFlags, pendingSlotFlags);
      // Private mode sticks to the same item across reloads, never to a new URL.
      try { if (prev && prev.private && deckCanonUrl(prev.url) === deckCanonUrl(raw)) keepFlags.private = true; } catch (e) {}
    } catch (e) {}
    slots[slot] = {
      url: raw, label: parsed.label, kind, parsed, muted: !!keepFlags.muted, spotifyFull: keepSpotifyFull, private: !!keepFlags.private,
      quality: keepFlags.quality || 'auto', speed: keepFlags.speed,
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
    } catch (e) {}
    if (keepSpotifyFull) { try { parsed.spotifyFull = true; } catch (e) {} }
    // Per-item theater memory: re-theater this slot for videos saved that way.
    try { if (keepFlags.theater) setTimeout(() => { try { if (slots[slot] && slots[slot].url === raw) deckSetSlotTheater(slot, true); } catch (e) {} }, 900); } catch (e) {}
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
    } catch (e) {}
    // VOD resume: pick up where you left off (YouTube embeds + local files)
    try {
      const rs = getResume(raw);
      if (rs && parsed.kind && (parsed.kind === 'youtube' || parsed.kind === 'youtube-channel')) {
        parsed._resumeStart = Math.floor(rs.t);
      } else if (parsed._resumeStart) {
        delete parsed._resumeStart;
      }
    } catch (e) {}
    try {
      if (!parsed._resumeStart && parsed.kind && (parsed.kind === 'twitch' || parsed.kind === 'kick')) {
        const rs2 = getResume(raw);
        if (rs2 && rs2.t >= 10) { parsed._resumeStart = Math.floor(rs2.t); parsed._resumeLabel = rs2.label || null; }
      }
    } catch (e2) {}
    try { destroySlotMedia(slot); } catch (e) {}
    screens[slot].innerHTML = '';
    const iframe = buildIframe(parsed, false);
    screens[slot].appendChild(iframe);
    wireHealth(slot, iframe);
    try { applySlotSpeed(slot); } catch (e) {}
    try { deckChapterStrip(slot); } catch (e) {}
    try { deckSlotStatsRefreshAll(); } catch (e) {}
    activeChatTab = slot;
    refreshChats();
    try { deckRefreshMixerIfOpen(); } catch (e) {}
    // Live status is otherwise only checked for favorites — a channel pasted
    // straight into a slot would never resolve live, leaving live chat dead.
    try {
      if (typeof checkLive === 'function' && (parsed.kind === 'youtube-channel' || parsed.kind === 'youtube' || parsed.kind === 'twitch' || parsed.kind === 'kick')) {
        checkLive({ url: raw }).then(() => {
          try { if (slots[slot] && slots[slot].url === raw) refreshChats(); } catch (e) {}
        }).catch(() => {});
      }
    } catch (e) {}
    updateStatus();
    updateSlotPicker();
    updateSlotChrome();
    if (parsed.kind === 'spotify') {
      errorLine.textContent = 'Spotify loaded — if Play does nothing, use More ▸ Log in to Spotify first (Premium signs in once, then full songs play). ▣ toggles the full player.';
    }
    if (parsed._resumeStart) {
      let resumeName = parsed._resumeLabel || parsed.label || 'video';
      try { if (typeof deckFriendlyLabel === 'function') resumeName = deckFriendlyLabel(raw, resumeName); } catch (e) {}
      errorLine.textContent = 'Resumed ' + resumeName + ' from ' + fmtTime(parsed._resumeStart) + ' — ↻ restarts from the beginning.';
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
      try { localStorage.setItem('deck_last_url', raw); } catch(e){}
    }
  }

  // Search / URL history
  let urlHistory = [];
  try { const h = localStorage.getItem('deck_url_history'); if (h) urlHistory = JSON.parse(h); } catch(e){}
  function pushHistory(u) {
    urlHistory = [u].concat(urlHistory.filter(x => x !== u)).slice(0, 30);
    try { localStorage.setItem('deck_url_history', JSON.stringify(urlHistory)); } catch(e){}
    if (urlHistoryList) urlHistoryList.innerHTML = urlHistory.map(x => '<option value="'+x.replace(/"/g,'&quot;')+'">').join('');
  }
  if (urlHistoryList) urlHistoryList.innerHTML = urlHistory.map(x => '<option value="'+x.replace(/"/g,'&quot;')+'">').join('');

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
    } catch (e) {}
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
      row.querySelector('.us-url').textContent = u;
      row.querySelector('.us-kind').textContent = urlKindTag(u);
      row.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus, let click land
      row.addEventListener('click', (e) => {
        e.preventDefault();
        hideUrlSuggest();
        input.value = u;
        loadUrl(u);
        try { input.blur(); } catch (err) {}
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
    input.addEventListener('focus', () => { try { showUrlSuggest(); } catch (e) {} });
    input.addEventListener('input', () => { try { showUrlSuggest(); } catch (e) {} });
    input.addEventListener('keydown', (e) => {
      if (!urlSuggestEl || urlSuggestEl.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (moveUrlSuggest(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
      } else if (e.key === 'Escape') {
        hideUrlSuggest(); e.preventDefault();
      }
    });
    input.addEventListener('blur', () => { setTimeout(hideUrlSuggest, 150); });
  } catch (e) {}

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = input.value.trim();
    if (!raw) {
      errorLine.textContent = 'Paste or type a YouTube, Twitch, Kick… link first.';
      try { input.focus(); } catch (err) {}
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
        try { if (deckInQueue(u) >= 0) { skipped++; return; } } catch (err) {}
        ytQueue.push({ url: u, label: p.label || u, kind: p.kind, id: p.id });
        added++;
      });
      if (added) {
        saveQueue(); renderQueue();
        document.body.classList.remove('queue-hidden');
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
  try { const s = localStorage.getItem('deck_recent_v1'); if (s) recent = JSON.parse(s); } catch(e){}
  try { const s = localStorage.getItem('deck_favorites_v1'); if (s) favorites = JSON.parse(s); } catch(e){}
  function saveRecent() { try { localStorage.setItem('deck_recent_v1', JSON.stringify(recent.slice(0,6))); } catch(e){} }
  function saveFavorites() { try { localStorage.setItem('deck_favorites_v1', JSON.stringify(favorites)); } catch(e){} }

  function renderChips() {
    const list = recent.filter(item => { try { if (typeof deckMatchItem === 'function') return deckMatchItem(item); } catch (e) {} return matchesQuery(item.label) || matchesQuery(item.url); });
    chips.innerHTML = '';
    const recentEmpty = document.getElementById('recentEmpty');
    if (!list.length) {
      if (recentEmpty) recentEmpty.style.display = 'block';
      return;
    }
    if (recentEmpty) recentEmpty.style.display = 'none';
    list.slice(0,6).forEach((item, idx) => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'chip';
      const isFav = favorites.some(f => f.url === item.url);
      chip.innerHTML = '<span class="key">'+(idx+1)+'</span><span class="dot" style="background:'+kindColor(item.kind)+'"></span><span class="label"></span>' +
        '<button type="button" class="star'+(isFav?' on':'')+'" title="Favorite">★</button><button type="button" class="remove">×</button>';
      chip.querySelector('.label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label); } catch (e) {}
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
      chips.appendChild(chip);
    });
  }
  // Last-live hover: channel URL -> { at(ms), label } persisted locally.
  const LASTLIVE_KEY = 'deck_lastlive_v1';
  function deckLoadLastLive() { try { return JSON.parse(localStorage.getItem(LASTLIVE_KEY) || '{}'); } catch (e) { return {}; } }
  function deckSaveLastLive(m) { try { localStorage.setItem(LASTLIVE_KEY, JSON.stringify(m)); } catch (e) {} }
  function deckTrackLive(url, st, label) {
    try {
      if (!url) return;
      const mm = deckLoadLastLive();
      if (st === 'on') { mm[url] = { at: Date.now(), label: String(label || '').slice(0, 80) }; deckSaveLastLive(mm); }
    } catch (e) {}
  }
  function deckLastLiveLine(url) {
    try {
      const mm = deckLoadLastLive(); const r = mm[url];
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
  // Content-type tag so VODs, videos and livestreams read differently
  // everywhere (chips, queue, continue, related). Live channels rely on the
  // LIVE/OFF badge; everything else gets an explicit kind tag.
  function deckTipThumb(url) {
    // Video thumbnail for hover tooltips (up-next / queue / continue rows).
    // YouTube only — other platforms have no key-free thumb URL pattern.
    try {
      const p = parseUrl(String(url || ''));
      if (p && p.kind === 'youtube' && p.id) return 'https://i.ytimg.com/vi/' + p.id + '/mqdefault.jpg';
    } catch (e) {}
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
    } catch (e) {}
    return '';
  }
  function renderFavorites() {
    favReel.style.display = 'block';
    const list = favorites.filter(item => matchesQuery(item.label) || matchesQuery(item.url));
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
    list.forEach(item => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'chip'; chip.draggable = true;
      chip.dataset.url = item.url;
      chip.innerHTML = badgeHtml(item.url)+'<span class="dot" style="background:'+kindColor(item.kind)+'"></span><span class="label"></span><button type="button" class="remove">×</button>';
      chip.querySelector('.label').textContent = (function() {
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label); } catch (e) {}
        return item.label;
      })();
      try {
        const ll = deckLastLiveLine(item.url);
        chip.title = item.label + (ll ? ' — ' + ll : '') + ' — drag to slot · click to load';
      } catch (e2) { try { chip.title = item.label; } catch (e3) {} }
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
      favChips.appendChild(chip);
    });
  }
  function toggleFavorite(item) {
    if (favorites.some(f => f.url === item.url)) favorites = favorites.filter(f => f.url !== item.url);
    else {
      let fl = item.label;
      try { if (typeof deckFriendlyLabel === 'function') fl = deckFriendlyLabel(item.url, item.label); } catch (e) {}
      favorites.unshift({ url: item.url, label: fl, kind: item.kind });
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
      if (dup) { let dn = dup.label || dup.url; try { if (typeof deckFriendlyLabel === 'function') dn = deckFriendlyLabel(dup.url, dn); } catch (e) {} errorLine.textContent = 'Already in ★ favorites (' + dn + ').'; return; }
    } catch (e) {}
    let k = 'youtube';
    if (parsed.kind.startsWith('twitch')) k = 'twitch';
    else if (parsed.kind.startsWith('kick')) k = 'kick';
    else if (parsed.kind.startsWith('rumble')) k = 'rumble';
    else if (parsed.kind.startsWith('trovo')) k = 'trovo';
    else if (parsed.kind.startsWith('facebook')) k = 'facebook';
    else if (parsed.kind.startsWith('spotify')) k = 'spotify';
    toggleFavorite({ url: raw, label: parsed.label, kind: k });
    errorLine.textContent = '';
  });
  renderChips(); renderFavorites();

  // Live status
  async function checkLive(item) {
    let oldSt = null;
    try { oldSt = liveStatus[item.url]; } catch (e) {}
    try {
      const parsed = parseUrl(item.url);
      if (!parsed) { liveStatus[item.url] = 'unk'; return; }
      if (parsed.kind === 'kick' && parsed.channel && window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(parsed.channel));
        if (res && res.ok && res.data) {
          liveStatus[item.url] = res.data.livestream ? 'on' : 'off';
          try { deckTrackLive(item.url, liveStatus[item.url], parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) {}
          return;
        }
      }
      if (parsed.kind === 'twitch' && parsed.channel && appSettings.twitchClientId && window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(parsed.channel.toLowerCase())
        );
        if (res && res.ok && res.data) {
          const arr = Array.isArray(res.data.data) ? res.data.data : (Array.isArray(res.data) ? res.data : []);
          liveStatus[item.url] = arr.length ? 'on' : 'off';
          try { deckTrackLive(item.url, liveStatus[item.url], parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) {}
          return;
        }
        if (res && !res.ok) {
          liveStatus[item.url] = 'unk';
          liveStatus['__err_' + item.url] = (res.status || '') + ' ' + (res.error || 'helix error — check Client-ID in Settings');
          return;
        }
      }
      if (parsed.kind === 'youtube' && parsed.id && window.deck && window.deck.ytVideoLive) {
        // Key-free first: is this watch URL live right now? Catches live
        // videos without an API key (which used to sit on VOD replay).
        try {
          const vl = await window.deck.ytVideoLive(parsed.id);
          if (vl && vl.ok) {
            if (vl.live) { liveStatus[item.url] = 'on'; try { deckTrackLive(item.url, 'on', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) {} return; }
            if (vl.page === true) { liveStatus[item.url] = 'off'; try { deckTrackLive(item.url, 'off', parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) {} return; }
          }
        } catch (e) {}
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
                try { liveMeta[item.url] = { videoId: rr.videoId, viewers: (rr.viewers != null ? rr.viewers : null) }; } catch (e2) {}
                try { deckTrackLive(item.url, 'on', parsed.handle || parsed.channelId); } catch (e2) {}
                return;
              }
            } catch (e2) {}
          }
        } catch (e2) {}
      }
      if (parsed.kind === 'youtube' && parsed.id && appSettings.youtubeApiKey && window.deck && window.deck.fetchJson) {
        const res = await window.deck.fetchJson(
          'https://www.googleapis.com/youtube/v3/videos?part=snippet&id=' + encodeURIComponent(parsed.id) +
          '&key=' + encodeURIComponent(appSettings.youtubeApiKey)
        );
        if (res && res.ok && res.data && res.data.items && res.data.items[0]) {
          const live = res.data.items[0].snippet && res.data.items[0].snippet.liveBroadcastContent === 'live';
          liveStatus[item.url] = live ? 'on' : 'off';
          try { deckTrackLive(item.url, liveStatus[item.url], parsed && (parsed.channel || parsed.handle || parsed.label)); } catch (e2) {}
          return;
        }
      }
      liveStatus[item.url] = 'unk';
    } catch(e) { liveStatus[item.url] = 'unk'; }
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
          deckLiveChatRefreshT = setTimeout(() => { try { refreshChats(); } catch (e) {} }, 1200);
        }
      }
    } catch (e) {}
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
    } catch (e) {}
    return 60000;
  }
  function deckLiveShouldCheck(url) {
    try {
      const c = deckLiveCache[url];
      if (!c) return true;
      const age = Date.now() - (c.at || 0);
      if ((c.fails | 0) > 0) return age > Math.min(15 * 60000, (c.fails | 0) * 2 * 60000);
      if (c.state === 'off') return age > 3 * 60000;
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
    } catch (e) {}
  }
  var deckLivePollTimer = null;
  function deckScheduleLivePoll() {
    try {
      if (deckLivePollTimer) clearInterval(deckLivePollTimer);
      deckLivePollTimer = setInterval(refreshLiveBadges, deckLivePollMs());
    } catch (e) {}
  }
  async function refreshLiveBadges() {
    if (!favorites.length) return;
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
    renderFavorites();
    if (liveDash.classList.contains('open')) renderLiveDash();
  }
  setTimeout(refreshLiveBadges, 1500);
  deckScheduleLivePoll();

  function renderLiveDash() {
    if (!favorites.length) {
      liveDash.innerHTML = '<div class="item">No favorites yet.</div>';
      return;
    }
    liveDash.innerHTML = favorites.map(f => {
      const st = liveStatus[f.url] || 'unk';
      const badge = st === 'on' ? '<span class="live-badge on">LIVE</span>' : (st === 'off' ? '<span class="live-badge off">OFF</span>' : '<span class="live-badge unk">?</span>');
      let fn = f.label;
      try { if (typeof deckFriendlyLabel === 'function') fn = deckFriendlyLabel(f.url, f.label); } catch (e) {}
      return '<div class="item">'+badge+' ' + deckAvatarTag(f.url, 16) + ' ' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis">'+escHtml(fn)+'</span>'+
        '<button type="button" class="pin-btn" data-url="'+f.url.replace(/"/g,'&quot;')+'" style="padding:2px 8px">Play</button></div>';
    }).join('');
    liveDash.querySelectorAll('button[data-url]').forEach(b => {
      b.addEventListener('click', () => { input.value = b.getAttribute('data-url'); loadUrl(b.getAttribute('data-url')); });
    });
  }
  liveDashBtn.addEventListener('click', () => {
    liveDash.classList.toggle('open');
    liveDashBtn.classList.toggle('active', liveDash.classList.contains('open'));
    if (liveDash.classList.contains('open')) { refreshLiveBadges(); renderLiveDash(); }
  });
