  // ═══ Pack-new: per-slot auto-close + loop/shuffle, saved views, cross-list dupes,
  // ═══ import wizards, pitch-correct, codec pref, channel playback health, co-stream groups ═══
  // All helpers are deck189*-prefixed. Every hook is guarded so a missing
  // base function never breaks boot. Pure parsers are exposed on
  // window.__deck189 for the offline QA suite.

  // ——— tiny storage helpers ———
  function deck189Read(key, def) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? def : v;
    } catch (e) { return def; }
  }
  function deck189ReadJSON(key, def) {
    try {
      const v = localStorage.getItem(key);
      if (v == null) return def;
      const o = JSON.parse(v);
      return o == null ? def : o;
    } catch (e) { return def; }
  }
  function deck189WriteJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:23', e); }
  }
  function deck189Say(msg) { try { errorLine.textContent = String(msg); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:25', e); } }
  function deck189KindOf(i) {
    try {
      const s = (typeof slots !== 'undefined' && slots[i]) || null;
      return (s && s.parsed && s.parsed.kind) || '';
    } catch (e) { return ''; }
  }
  function deck189PlatOfKind(kind) {
    kind = String(kind || '');
    if (kind.indexOf('youtube') === 0) return 'youtube';
    if (kind.indexOf('twitch') === 0) return 'twitch';
    if (kind.indexOf('kick') === 0) return 'kick';
    if (kind.indexOf('local') === 0 || kind === 'direct') return 'local';
    return 'other';
  }

  // ═════════ 1. Per-slot auto-close (+ global default setting) ═════════
  const DECK189_AUTOCLOSE_KEY = 'deck_autoclose_default';
  function deck189AutoCloseDef() {
    try { return deck189Read(DECK189_AUTOCLOSE_KEY, '0') === '1'; } catch (e) { return false; }
  }
  function deck189AutoCloseEff(i) {
    try {
      const s = (typeof slots !== 'undefined' && slots[i]) || null;
      if (!s) return deck189AutoCloseDef();
      if (s.autoClose === true) return true;
      if (s.autoClose === false) return false;
      return deck189AutoCloseDef();
    } catch (e) { return false; }
  }
  function deck189CloseSlotNow(si, why) {
    try { if (typeof deckWatchMarkDone === 'function') { const s = slots[si]; if (s && !why.live) deckWatchMarkDone(s.url, s.label); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:56', e); }
    try {
      if (typeof closeSlot === 'function') closeSlot(si);
      else if (slots[si]) { slots[si] = null; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:60', e); }
    deck189Say('Slot ' + (si + 1) + ' ended — closed' + (why && why.label ? ' (' + String(why.label).slice(0, 40) + ')' : '') + '.');
  }
  // Loop-one helper shared by the end-action wrapper.
  function deck189ReplaySlot(si) {
    try {
      // Queue item playing here: replay the same queue row.
      if (typeof deckQueueItemMatchesSlot === 'function' && typeof ytQueue !== 'undefined' && ytQueue.length) {
        const cur = ytQueue[typeof ytQueueIndex === 'number' ? ytQueueIndex : -1];
        if (cur && deckQueueItemMatchesSlot(cur, slots[si]) && typeof playQueueIndex === 'function') {
          playQueueIndex(ytQueueIndex);
          deck189Say('Slot ' + (si + 1) + ' ended — repeating this item.');
          return true;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:75', e); }
    try {
      // Native media: restart in place without rebuilding the player.
      const m = (typeof screens !== 'undefined' && screens[si]) ? screens[si].querySelector('video, audio') : null;
      if (m) {
        try { m.currentTime = 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:80', e); }
        try { const p = m.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:81', e); }
        deck189Say('Slot ' + (si + 1) + ' ended — repeating this item.');
        return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:85', e); }
    try {
      if (typeof deckLoopSlot === 'function') { deckLoopSlot(si); deck189Say('Slot ' + (si + 1) + ' ended — repeating this item.'); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:88', e); }
    try {
      const s = slots[si];
      if (s && s.url && typeof loadUrl === 'function') { loadUrl(s.url, si); deck189Say('Slot ' + (si + 1) + ' ended — repeating this item.'); return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:92', e); }
    return false;
  }
  function deck189ShuffleSlot(si) {
    try {
      const pq = window.DeckPlayQueue;
      const st = pq && typeof pq.state === 'function' ? pq.state() : null;
      const items = (st && Array.isArray(st.items)) ? st.items : [];
      if (items.length > 1) {
        let k = typeof st.index === 'number' ? st.index : -1;
        let guard = 0;
        while (guard++ < 12) {
          const n = Math.floor(Math.random() * items.length);
          if (n !== k) { pq.play(n, si); deck189Say('Slot ' + (si + 1) + ' ended — shuffled to Media queue #' + (n + 1) + '.'); return true; }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:105', e); }
    // No Media queue items to shuffle: fall back to replaying this item.
    return deck189ReplaySlot(si);
  }
  function deck189LoopAllWrap(si) {
    // Media queue wrap-to-start when exhausted. Never wraps Media library.
    try {
      const pq = window.DeckPlayQueue;
      const st = pq && typeof pq.state === 'function' ? pq.state() : null;
      const items = (st && Array.isArray(st.items)) ? st.items : [];
      if (items.length > 1) {
        const qi = typeof st.index === 'number' ? st.index : -1;
        const cur = qi >= 0 ? items[qi] : null;
        let playingHere = false;
        try { playingHere = !!(cur && typeof deckQueueItemMatchesSlot === 'function' && deckQueueItemMatchesSlot(cur, slots[si])); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:117', e); }
        if (playingHere && qi >= items.length - 1) {
          pq.play(0, si);
          deck189Say('Slot ' + (si + 1) + ' ended — looping the Media queue from the start.');
          return true;
        }
        if (!playingHere) return false;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:129', e); }
    return false;
  }
  // Combined end-action wrapper: per-slot loop-one / shuffle / loop-all-wrap / auto-close.
  // Runs before the global endAction so a slot choice wins for that slot only.
  try {
    const __deck189EndAction = deckEndAction;
    deckEndAction = function(si, live) {
      try {
        const s = (typeof slots !== 'undefined' && slots[si]) || null;
        if (s) {
          const lm = s.loopMode || 'off';
          if (lm === 'one') { deck189ReplaySlot(si); return true; }
          if (s.shuffle === true) { deck189ShuffleSlot(si); return true; }
          if (lm === 'all' && deck189LoopAllWrap(si)) return true;
          // loopMode 'all' with more queue/series ahead: fall through to the
          // default chain (queue → related → series), which advances normally.
          if (deck189AutoCloseEff(si)) {
            deck189CloseSlotNow(si, { live: !!live, label: s.label });
            return true;
          }
        } else if (deck189AutoCloseEff(si)) {
          deck189CloseSlotNow(si, { live: !!live });
          return true;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:154', e); }
      try { return __deck189EndAction.apply(this, arguments); } catch (e) { return false; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:157', e); }
  // Native <audio> ends (albums, podcasts, audio-only): the base capture
  // listener only watches VIDEO, so handle AUDIO the same way.
  try {
    document.addEventListener('ended', (e) => {
      try {
        const v = e.target;
        if (!v || v.tagName !== 'AUDIO') return;
        let si = -1;
        for (let k = 0; k < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16); k++) {
          try { if (typeof screens !== 'undefined' && screens[k] && screens[k].contains(v)) { si = k; break; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:167', err); }
        }
        if (si < 0) return;
        if (typeof deckEndAction === 'function' && deckEndAction(si, false)) {
          try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:171', err); }
          try { e.stopImmediatePropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:172', err); }
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:174', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:176', e); }
  // Folder wrap for per-slot Repeat-all: the local player's own ended handler
  // steps to the next sibling but stops at the last file unless its global
  // folder-loop is on. Wrap it so a slot set to Repeat-all wraps to file 1.
  try {
    if (typeof plOnEnded === 'function') {
      const __deck189PlEnded = plOnEnded;
      plOnEnded = function(v) {
        try {
          let si = -1;
          try { si = plSlotOf(v); } catch (e) { si = -1; }
          const s = (si >= 0 && typeof slots !== 'undefined' && slots[si]) || null;
          if (s && (s.loopMode || 'off') === 'all' && !s.shuffle) {
            const url = s.url;
            // Let the base handler step first; if it stays on the same URL a
            // moment later (last file, no wrap), wrap to the first sibling.
            try { __deck189PlEnded.apply(this, arguments); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:192', e); }
            setTimeout(() => {
              try {
                if (!slots[si] || slots[si].url !== url) return;
                if (typeof plSiblings !== 'function' || typeof deckOpenLocalPaths !== 'function') return;
                plSiblings(v).then((sib) => {
                  try {
                    if (!sib || !sib.files || !sib.files.length) return;
                    if (!slots[si] || slots[si].url !== url) return;
                    // Still on the last file → wrap to the first.
                    if (sib.index >= sib.files.length - 1) {
                      deckOpenLocalPaths([sib.files[0]], si, { replace: true });
                      try { errorLine.textContent = 'Slot ' + (si + 1) + ' ended — looping the folder from the start.'; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:204', e2); }
                    }
                  } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:206', e2); }
                }).catch(() => {});
              } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:208', e2); }
            }, 900);
            return;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:212', e); }
        return __deck189PlEnded.apply(this, arguments);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:216', e); }

  // ═════════ 2. Per-slot Repeat + Shuffle (slot popup row) ═════════
  function deck189LoopCapable(kind) {
    kind = String(kind || '');
    return kind === 'youtube' || kind === 'youtube-channel' || kind === 'twitch-vod' ||
      kind === 'kick-vod' || kind.indexOf('local') === 0 || kind === 'direct' || kind === 'x';
  }

  // ═════════ Slot popup additions (auto-close, repeat/shuffle, pitch, codec) ═════════
  try {
    const __deck189OpenPopup = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __deck189OpenPopup.apply(this, arguments);
      try {
        const pop = (typeof slotPopupEl !== 'undefined' && slotPopupEl) || document.querySelector('.slot-popup');
        const s = (typeof slots !== 'undefined' && slots[i]) || null;
        if (!pop || !s || !pop.isConnected) return r;
        if (pop.dataset.deck189 === '1') return r;
        pop.dataset.deck189 = '1';
        const mkRow = (label) => {
          const row = document.createElement('div');
          row.className = 'slot-popup-row deck189-row';
          const a = document.createElement('span'); a.textContent = label;
          const b = document.createElement('span'); b.className = 'slot-popup-opts';
          row.appendChild(a); row.appendChild(b);
          // Insert before the Sleep row when present so media-end controls sit
          // next to Up-next; otherwise append.
          const sleepRow = [...pop.querySelectorAll('.slot-popup-row')].find(x => x.firstElementChild && x.firstElementChild.textContent.trim() === 'Sleep');
          if (sleepRow) sleepRow.insertAdjacentElement('beforebegin', row);
          else pop.appendChild(row);
          return b;
        };
        const mkBtn = (host, text, on, fn, tip) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = text;
          if (on) b.classList.add('on');
          if (tip) b.title = tip;
          b.addEventListener('click', (e) => { try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:254', err); } try { fn(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:254', err); } try { updateSlotChrome(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:254', err); } try { openSlotPopupRefresh(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:254', err); } });
          host.appendChild(b);
          return b;
        };
        // — Auto-close —
        {
          const host = mkRow('Auto-close');
          const cur = s.autoClose;
          mkBtn(host, 'Auto', cur === undefined, () => { delete slots[i].autoClose; deck189Say('Slot ' + (i + 1) + ' auto-close follows the default (' + (deck189AutoCloseDef() ? 'on' : 'off') + ').'); }, 'Follow Settings ▸ Playback ▸ Close slots when finished');
          mkBtn(host, 'On', cur === true, () => { slots[i].autoClose = true; deck189Say('Slot ' + (i + 1) + ' will close when this finishes.'); }, 'Close this slot when the video ends');
          mkBtn(host, 'Off', cur === false, () => { slots[i].autoClose = false; deck189Say('Slot ' + (i + 1) + ' stays open when this finishes.'); }, 'Keep this slot open at the end');
        }
        // — Repeat / shuffle —
        if (deck189LoopCapable((s.parsed && s.parsed.kind) || '')) {
          const host = mkRow('Repeat');
          const lm = s.loopMode || 'off';
          mkBtn(host, 'Off', lm === 'off', () => { slots[i].loopMode = 'off'; if (slots[i].shuffle) delete slots[i].shuffle; deck189Say('Slot ' + (i + 1) + ' repeat off.'); }, 'Advance normally at the end');
          mkBtn(host, 'One', lm === 'one', () => { slots[i].loopMode = 'one'; deck189Say('Slot ' + (i + 1) + ' repeats this item.'); }, 'Replay this item when it ends');
          mkBtn(host, 'All', lm === 'all', () => { slots[i].loopMode = 'all'; deck189Say('Slot ' + (i + 1) + ' loops the queue / folder from the start.'); }, 'Loop the queue (or folder) from the start at the end');
          mkBtn(host, 'Shuffle: ' + (s.shuffle ? 'on' : 'off'), !!s.shuffle, () => { slots[i].shuffle = !slots[i].shuffle; deck189Say('Slot ' + (i + 1) + ' shuffle ' + (slots[i].shuffle ? 'on.' : 'off.')); }, 'Pick a random queue item next');
        }
        // — Pitch correction —
        {
          const kind = (s.parsed && s.parsed.kind) || '';
          const canPitch = kind === 'youtube' || kind === 'youtube-channel' || (kind && kind.indexOf('local') === 0) || kind === 'kick-vod' || kind === 'twitch-vod' || kind === 'direct';
          if (canPitch) {
            const host = mkRow('Pitch');
            const eff = deck189PitchEff(i);
            mkBtn(host, 'Correct: ' + (eff ? 'on' : 'off'), eff, () => {
              const c = slots[i]; if (!c) return;
              const now = deck189PitchEff(i);
              c.pitch = !now;
              try { deck189ApplyPitch(i); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:286', e2); }
              deck189Say('Slot ' + (i + 1) + ' pitch correction ' + (!now ? 'on (natural voice).' : 'off (chipmunk at high speed).'));
            }, 'Keep voices natural above 1× (native players; embeds keep their own behavior)');
          }
        }
        // — Codec preference —
        {
          const kind = (s.parsed && s.parsed.kind) || '';
          const canCodec = kind === 'kick-vod' || kind === 'twitch-vod' || (kind && kind.indexOf('local') === 0) || kind === 'direct';
          if (canCodec) {
            const host = mkRow('Codec');
            const cur = (s.codec || deck189CodecDef()).toLowerCase();
            [['auto', 'Auto'], ['h264', 'H264'], ['vp9', 'VP9'], ['av1', 'AV1']].forEach(([v, t]) => {
              mkBtn(host, t, cur === v, () => {
                slots[i].codec = v;
                try { deck189CodecApply(i); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:301', e2); }
                deck189Say(v === 'auto' ? 'Slot ' + (i + 1) + ' codec: auto.' : 'Slot ' + (i + 1) + ' prefers ' + t + ' (native HLS/DASH; embeds decide their own).');
              }, v === 'auto' ? 'Let the player choose' : 'Prefer ' + t + ' for this slot (weak GPUs: H264)');
            });
          }
        }
        // Keep the taller popup on screen.
        try {
          const pr = pop.getBoundingClientRect();
          if (pr.bottom > window.innerHeight - 8) pop.style.top = Math.max(8, window.innerHeight - pr.height - 8) + 'px';
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:311', e2); }
      } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:312', e2); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:315', e); }

  // ═════════ 3. Saved views / filters (queue + Watch Later + favorites) ═════════
  const DECK189_VIEWS_KEY = 'deck_saved_views_v1';
  const DECK189_VIEW_ACTIVE_KEY = 'deck_view_active_v1';
  function deck189ViewsAll() {
    const o = deck189ReadJSON(DECK189_VIEWS_KEY, null);
    if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    return {};
  }
  function deck189ViewActive(list) {
    try {
      const o = deck189ReadJSON(DECK189_VIEW_ACTIVE_KEY, {});
      return (o && o[list]) || '';
    } catch (e) { return ''; }
  }
  function deck189SetViewActive(list, name) {
    try {
      const o = deck189ReadJSON(DECK189_VIEW_ACTIVE_KEY, {});
      if (name) o[list] = name; else delete o[list];
      deck189WriteJSON(DECK189_VIEW_ACTIVE_KEY, o);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:336', e); }
  }
  // Pure predicate, also used by QA. ctx: { watched:boolean, live:boolean|null, durSec:number|null }.
  function deck189ViewMatch(view, ctx) {
    try {
      if (!view) return true;
      if (view.unwatched && ctx.watched) return false;
      if (view.liveOnly && ctx.live !== true) return false;
      if (view.maxMin != null && isFinite(+view.maxMin) && +view.maxMin > 0) {
        if (ctx.durSec != null && isFinite(+ctx.durSec) && +ctx.durSec > +view.maxMin * 60) return false;
      }
      return true;
    } catch (e) { return true; }
  }
  function deck189CtxFor(url) {
    let watched = false, live = null, durSec = null;
    try { if (typeof deckIsWatched === 'function') watched = !!deckIsWatched(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:352', e); }
    try { if (typeof liveStatus !== 'undefined' && liveStatus && url in liveStatus) live = liveStatus[url] === 'on'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:353', e); }
    try {
      if (typeof getResume === 'function') { const r = getResume(url); if (r && isFinite(+r.dur) && +r.dur > 0) durSec = +r.dur; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:356', e); }
    try {
      if (durSec == null && typeof deckVinfoGet === 'function') {
        const vi = deckVinfoGet(url) || {};
        if (isFinite(+vi.dur) && +vi.dur > 0) durSec = +vi.dur;
        else if (isFinite(+vi.durSec) && +vi.durSec > 0) durSec = +vi.durSec;
        else if (isFinite(+vi.length) && +vi.length > 0) durSec = +vi.length;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:364', e); }
    try {
      if (durSec == null && typeof metaFor === 'function') {
        const m = metaFor(url) || {};
        if (isFinite(+m.dur) && +m.dur > 0) durSec = +m.dur;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:370', e); }
    return { watched, live, durSec };
  }
  function deck189CurrentFilter(list) {
    const name = deck189ViewActive(list);
    if (!name) return null;
    const v = deck189ViewsAll()[name];
    return v || null;
  }
  function deck189ApplyQueueFilter() {
    try {
      const list = document.getElementById('queueList');
      if (!list) return;
      const view = deck189CurrentFilter('queue');
      const rows = (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el && el.matches && el.matches('.queue-item'));
      rows.forEach((row, domIdx) => {
        try {
          // DOM order matches ytQueue order (grouping uses CSS order only).
          const it = (typeof ytQueue !== 'undefined' && ytQueue[domIdx]) || null;
          const url = (it && it.url) || row._qurl || '';
          const show = !view || deck189ViewMatch(view, deck189CtxFor(url));
          row.style.display = show ? '' : 'none';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:392', e); }
      });
      deck189HideEmptyGroups(list);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:395', e); }
  }
  function deck189ApplyWLFilter() {
    try {
      const list = document.getElementById('wlList');
      if (!list) return;
      const view = deck189CurrentFilter('watchlater');
      const cards = list.querySelectorAll(':scope > .continue-card');
      cards.forEach((card, domIdx) => {
        try {
          const w = (typeof watchLater !== 'undefined' && watchLater[domIdx]) || null;
          const url = (w && w.url) || '';
          const show = !view || deck189ViewMatch(view, deck189CtxFor(url));
          card.style.display = show ? '' : 'none';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:409', e); }
      });
      deck189HideEmptyGroups(list);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:412', e); }
  }
  function deck189ApplyFavFilter() {
    try {
      const host = document.getElementById('favChips');
      if (!host) return;
      const view = deck189CurrentFilter('library');
      if (!view) {
        host.querySelectorAll('.chip').forEach((c) => { try { if (c.dataset.deck189Hide === '1') { c.style.display = ''; delete c.dataset.deck189Hide; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:420', e); } });
        return;
      }
      host.querySelectorAll('.chip').forEach((c) => {
        try {
          const url = (c.dataset && c.dataset.url) || '';
          const show = deck189ViewMatch(view, deck189CtxFor(url));
          if (show) { if (c.dataset.deck189Hide === '1') { c.style.display = ''; delete c.dataset.deck189Hide; } }
          else { c.style.display = 'none'; c.dataset.deck189Hide = '1'; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:429', e); }
      });
      // Hide group headers left with no visible chips.
      host.querySelectorAll('.fav-group').forEach((g) => {
        try {
          const chips = g.querySelectorAll('.chip');
          let vis = 0;
          chips.forEach((c) => { if (c.style.display !== 'none') vis++; });
          g.style.display = vis ? '' : 'none';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:438', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:440', e); }
  }
  function deck189HideEmptyGroups(list) {
    try {
      // Group headers inserted by list-grouping: hide ones with no visible rows.
      const headers = (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el && el.matches && el.matches('.lg-head'));
      const hasRow = row => row && (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.contains(row) : row.isConnected);
      headers.forEach((h) => {
        try {
          // Headers follow CSS order, not DOM order; roots may contain several
          // nested headers. Collapsing or list windowing must not count as
          // filtering an item out.
          const rows=h._lgItems||[],visible=rows.filter(row=>hasRow(row)&&row.style.display!=='none'&&!row.classList.contains('q-search-hide'));
          h.style.display = visible.length ? '' : 'none';
          const count=h.querySelector('.lg-count');if(count)count.textContent=String(visible.length);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:455', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:457', e); }
  }
  function deck189ViewsBar(list, anchorSel, title) {
    try {
      if (document.getElementById('deck189Views-' + list)) return;
      const anchor = document.querySelector(anchorSel);
      if (!anchor || !anchor.parentElement) return;
      const bar = document.createElement('div');
      bar.id = 'deck189Views-' + list;
      bar.className = 'deck189-views';
      const repaint = () => {
        try {
          const focused=bar.contains(document.activeElement)?document.activeElement.dataset.viewControl:null;
          const views = deck189ViewsAll();
          const names = Object.keys(views).sort((a, b) => a.localeCompare(b));
          const active = deck189ViewActive(list);
          const cur = views[active];
          bar.innerHTML = '';
          const lab = document.createElement('span');
          lab.className = 'deck189-views-t';
          lab.textContent = title + ' view:';
          bar.appendChild(lab);
          const sel = document.createElement('select');
          sel.dataset.viewControl='view';
          sel.setAttribute('aria-label', title + ' saved view');
          const o0 = document.createElement('option');
          o0.value = ''; o0.textContent = 'All';
          sel.appendChild(o0);
          names.forEach((n) => {
            const o = document.createElement('option');
            o.value = n; o.textContent = n + deck189ViewSuffix(views[n]);
            if (n === active) o.selected = true;
            sel.appendChild(o);
          });
          sel.addEventListener('change', () => {
            deck189SetViewActive(list, sel.value || '');
            deck189ViewsApply(list);
            const v = sel.value ? deck189ViewsAll()[sel.value] : null;
            deck189Say(sel.value ? 'View "' + sel.value + '" on ' + title + '.' : title + ' filter cleared.');
          });
          bar.appendChild(sel);
          // Quick toggles reflect the active view (or defaults when All).
          const mkT = (key, text, tip) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.dataset.viewControl=key;
            b.textContent = text;
            const on = !!(cur && cur[key]);
            if (on) b.classList.add('on');
            b.setAttribute('aria-pressed',String(on));
            b.title = tip;
            b.addEventListener('click', () => {
              const all = deck189ViewsAll();
              let name = deck189ViewActive(list);
              let v = (name && all[name]) ? Object.assign({}, all[name]) : { unwatched: false, liveOnly: false, maxMin: 0 };
              if (key === 'maxMin') v.maxMin = v.maxMin ? 0 : 20;
              else v[key] = !v[key];
              if (!v.unwatched && !v.liveOnly && !v.maxMin) {
                if (name) { delete all[name]; deck189WriteJSON(DECK189_VIEWS_KEY, all); }
                deck189SetViewActive(list, '');
              } else if (name && all[name]) {
                all[name] = v; deck189WriteJSON(DECK189_VIEWS_KEY, all);
              } else {
                // Ad-hoc filter without saving: keep it session-only under a
                // scratch view so select/apply stay consistent.
                all['…quick'] = v; deck189WriteJSON(DECK189_VIEWS_KEY, all);
                deck189SetViewActive(list, '…quick');
              }
              repaint(); deck189ViewsApply(list);
            });
            return b;
          };
          bar.appendChild(mkT('unwatched', 'Unwatched', 'Hide fully watched videos'));
          bar.appendChild(mkT('liveOnly', 'Live-only', 'Only channels live right now'));
          bar.appendChild(mkT('maxMin', '<20m', 'Only videos under 20 minutes (unknown lengths stay)'));
          const save = document.createElement('button');
          save.dataset.viewControl='save';
          save.type = 'button'; save.textContent = 'Save…'; save.title = 'Save the current quick filter as a named view';
          save.addEventListener('click', () => { deck189ViewSaveAs(list).then(() => { repaint(); deck189ViewsApply(list); }).catch(() => {}); });
          bar.appendChild(save);
          if (active && names.indexOf(active) >= 0) {
            const del = document.createElement('button');
            del.dataset.viewControl='delete';
            del.type = 'button'; del.textContent = '×'; del.title = 'Delete view "' + active + '"';
            del.addEventListener('click', () => {
              const all = deck189ViewsAll();
              delete all[active]; deck189WriteJSON(DECK189_VIEWS_KEY, all);
              deck189SetViewActive(list, '');
              repaint(); deck189ViewsApply(list);
              deck189Say('Deleted view "' + active + '".');
            });
            bar.appendChild(del);
          }
          if(focused)([...bar.querySelectorAll('[data-view-control]')].find(el=>el.dataset.viewControl===focused)||sel).focus({preventScroll:true});
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:544', e); }
      };
      anchor.parentElement.insertBefore(bar, anchor);
      repaint();
      bar._deck189Repaint = repaint;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:549', e); }
  }
  function deck189ViewSuffix(v) {
    try {
      const bits = [];
      if (v.unwatched) bits.push('unwatched');
      if (v.liveOnly) bits.push('live');
      if (v.maxMin) bits.push('<' + v.maxMin + 'm');
      return bits.length ? ' (' + bits.join(' · ') + ')' : '';
    } catch (e) { return ''; }
  }
  async function deck189ViewSaveAs(list) {
    try {
      const all = deck189ViewsAll();
      const active = deck189ViewActive(list);
      const cur = (active && all[active]) ? all[active] : { unwatched: true, liveOnly: false, maxMin: 20 };
      let name = '';
      if (typeof askText === 'function') name = await askText('Save view as…', active && active !== '…quick' ? active : 'Short unwatched', 'e.g. Unwatched + <20min + Live-only. Applies to ' + list + '.');
      if (name == null) return false;
      name = String(name).trim().slice(0, 40) || 'Untitled view';
      all[name] = { unwatched: !!cur.unwatched, liveOnly: !!cur.liveOnly, maxMin: Math.max(0, +cur.maxMin || 0) };
      if (active === '…quick') delete all['…quick'];
      deck189WriteJSON(DECK189_VIEWS_KEY, all);
      deck189SetViewActive(list, name);
      deck189Say('Saved view "' + name + '".');
      return true;
    } catch (e) { return false; }
  }
  function deck189ViewsApply(list) {
    try {
      if (!list || list === 'queue') deck189ApplyQueueFilter();
      if (!list || list === 'watchlater') deck189ApplyWLFilter();
      if (!list || list === 'library') deck189ApplyFavFilter();
      ['queue', 'watchlater', 'library'].forEach((k) => {
        try {
          const bar = document.getElementById('deck189Views-' + k);
          if (bar && bar._deck189Repaint) bar._deck189Repaint();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:586', e); }
      });
      if((!list||list==='queue')&&typeof deckUxArrangeQueueTools==='function')deckUxArrangeQueueTools();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:588', e); }
  }
  function deck189MountViews() {
    try { deck189ViewsBar('queue', '#queueList', 'Queue'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:591', e); }
    try { deck189ViewsBar('watchlater', '#wlList', 'Watch Later'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:592', e); }
    try { deck189ViewsBar('library', '#favChips', 'Library'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:593', e); }
    if(typeof deckUxArrangeQueueTools==='function')deckUxArrangeQueueTools();
  }
  // Re-apply after every render (outer wrappers so grouping/packing keep working).
  try {

    deckHook('renderQueue', '189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream-__deck189RQ', function(next, args) { const __deck189RQ = function() { return next(Array.from(arguments)); }; return (function() {
      const r = __deck189RQ.apply(this, arguments);
      try { deck189ApplyQueueFilter(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:600', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:603', e); }
  try {
    if (typeof renderWL === 'function') {
      const __deck189RWL = renderWL;
      renderWL = function() { if(!DeckPanelRuntime.owns('watchlater'))return;
        const r = __deck189RWL.apply(this, arguments);
        try { deck189ApplyWLFilter(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:609', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:613', e); }
  try {
    if (typeof renderFavorites === 'function') {
      const __deck189RF = renderFavorites;
      renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return;
        const r = __deck189RF.apply(this, arguments);
        try { deck189ApplyFavFilter(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:619', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:623', e); }
  setTimeout(deck189MountViews, 1200);
  setTimeout(deck189MountViews, 4000);

  // ═════════ 4. Cross-list duplicate warnings ═════════
  // Pure core for QA: lists supplied as { favs:[urls], queue:[urls], wl:[urls], pls:{name:[urls]} }.
  function deck189NormList(urls) {
    const out = [];
    (urls || []).forEach((u) => {
      try {
        const c = (typeof deckCanonUrl === 'function') ? deckCanonUrl(u) : String(u || '').trim().toLowerCase();
        if (c) out.push(c);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:635', e); }
    });
    return out;
  }
  function deck189CrossFindPure(url, lists) {
    const hits = [];
    try {
      const c = (typeof deckCanonUrl === 'function') ? deckCanonUrl(url) : String(url || '').trim().toLowerCase();
      if (!c) return hits;
      const has = (arr) => deck189NormList(arr).indexOf(c) >= 0;
      if (lists && has(lists.queue)) {
        let idx = -1;
        try {
          if (typeof deckInQueue === 'function' && lists.liveQueue !== false) idx = deckInQueue(url);
          else idx = deck189NormList(lists.queue).indexOf(c);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:650', e); }
        hits.push({ list: 'queue', index: idx });
      }
      if (lists && has(lists.wl)) hits.push({ list: 'watchlater' });
      if (lists && has(lists.favs)) hits.push({ list: 'favorites' });
      if (lists && lists.pls) {
        Object.keys(lists.pls).forEach((n) => {
          try { if (has(lists.pls[n])) hits.push({ list: 'playlist', name: n }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:657', e); }
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:660', e); }
    return hits;
  }
  function deck189LiveLists() {
    const lists = { favs: [], queue: [], wl: [], pls: {} };
    try { lists.favs = (typeof favorites !== 'undefined' && favorites ? favorites.map(f => f && f.url) : []).filter(Boolean); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:665', e); }
    try { lists.queue = (typeof ytQueue !== 'undefined' && ytQueue ? ytQueue.map(q => q && q.url) : []).filter(Boolean); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:666', e); }
    try { lists.wl = (typeof watchLater !== 'undefined' && watchLater ? watchLater.map(w => w && w.url) : []).filter(Boolean); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:667', e); }
    try {
      if (typeof deckPlaylists !== 'undefined' && deckPlaylists) {
        Object.keys(deckPlaylists).forEach((n) => {
          try { lists.pls[n] = (deckPlaylists[n] || []).map(it => it && it.url).filter(Boolean); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:671', e); }
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:674', e); }
    return lists;
  }
  function deck189CrossText(hits, skipList) {
    const bits = [];
    (hits || []).forEach((h) => {
      if (!h || h.list === skipList) return;
      if (h.list === 'queue') bits.push('queue' + (h.index >= 0 ? ' (#' + (h.index + 1) + ')' : ''));
      else if (h.list === 'watchlater') bits.push('Watch Later');
      else if (h.list === 'favorites') bits.push('★ favorites');
      else if (h.list === 'playlist') bits.push('playlist "' + (h.name || '?') + '"');
    });
    return bits.length ? 'Already in ' + bits.join(' + ') + '.' : '';
  }
  // Queue adds: keep the existing row-flash for queue dupes, and append where
  // else the URL already lives.
  try {
    const __deck189QAdd = deckQueueAddItem;
    deckQueueAddItem = function(url, label, extra) {
      const r = __deck189QAdd.apply(this, arguments);
      try {
        if (r === 'added') {
          const hits = deck189CrossFindPure(url, deck189LiveLists());
          const t = deck189CrossText(hits, 'queue');
          if (t) deck189Say('Queued. ' + t);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:700', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:703', e); }
  // Watch Later: canonical dup check (was exact-URL only) + cross-list note.
  try {
    if (typeof deckWLAdd === 'function') {
      const __deck189WLAdd = deckWLAdd;
      deckWLAdd = function(url, label, kind) {
        try {
          const u = String(url || '').trim();
          if (u && typeof deckCanonUrl === 'function' && typeof watchLater !== 'undefined' && Array.isArray(watchLater)) {
            const c = deckCanonUrl(u);
            const at = watchLater.findIndex((w) => { try { return deckCanonUrl(w.url) === c; } catch (e) { return w.url === u; } });
            if (at >= 0) {
              deck189Say('Already in Watch Later.');
              try {
                const cards = document.querySelectorAll('#wlList .continue-card');
                const row = cards[at];
                if (row) {
                  try { deckScrollRowWithin(document.getElementById('wlList'),row); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:720', e2); }
                  row.classList.add('q-flash');
                  setTimeout(() => { try { row.classList.remove('q-flash'); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:722', e2); } }, 1400);
                }
              } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:724', e2); }
              return false;
            }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:728', e); }
        const r = __deck189WLAdd.apply(this, arguments);
        try {
          if (r === true) {
            const hits = deck189CrossFindPure(url, deck189LiveLists());
            const t = deck189CrossText(hits, 'watchlater');
            if (t) deck189Say('Added to Watch Later. ' + t);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:736', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:740', e); }
  // Favorites toggle: report cross-list membership on add.
  try {
    if (typeof toggleFavorite === 'function') {
      const __deck189FavT = toggleFavorite;
      toggleFavorite = function(item) {
        const was = (typeof favorites !== 'undefined' && item) ? favorites.some(f => f.url === item.url) : false;
        const r = __deck189FavT.apply(this, arguments);
        try {
          if (item && !was) {
            const hits = deck189CrossFindPure(item.url, deck189LiveLists());
            const t = deck189CrossText(hits, 'favorites');
            if (t) deck189Say('Added to ★ favorites. ' + t);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:754', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:758', e); }

  // ═════════ 5. Import wizards (Takeout / Twitch CSV / OPML / deckpl anywhere) ═════════
  function deck189SplitCsvLine(line) {
    const out = [];
    let cur = '', q = false;
    for (let k = 0; k < line.length; k++) {
      const ch = line[k];
      if (q) {
        if (ch === '"') {
          if (line[k + 1] === '"') { cur += '"'; k++; }
          else q = false;
        } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim());
  }
  // Pure: YouTube Takeout subscriptions.csv → [{url,label}].
  function deck189ParseTakeout(text) {
    const rows = [];
    try {
      const lines = String(text || '').split(/\r?\n/).filter(l => l.trim());
      if (!lines.length) return rows;
      const head = deck189SplitCsvLine(lines[0]).map(s => s.toLowerCase());
      const iId = head.findIndex(h => h.indexOf('channel id') >= 0);
      const iUrl = head.findIndex(h => h.indexOf('channel url') >= 0);
      const iTitle = head.findIndex(h => h.indexOf('channel title') >= 0);
      const start = (iId >= 0 || iUrl >= 0) ? 1 : 0;
      for (let k = start; k < lines.length; k++) {
        try {
          const c = deck189SplitCsvLine(lines[k]);
          let id = '', url = '', title = '';
          if (iId >= 0 || iUrl >= 0 || iTitle >= 0) {
            id = iId >= 0 ? (c[iId] || '') : '';
            url = iUrl >= 0 ? (c[iUrl] || '') : '';
            title = iTitle >= 0 ? (c[iTitle] || '') : '';
          } else {
            // Headerless: guess columns (url, id, title).
            url = c[0] || ''; id = c[1] || ''; title = c[2] || c[0] || '';
          }
          url = String(url).trim(); id = String(id).trim(); title = String(title).trim();
          if (!url && id) url = 'https://www.youtube.com/channel/' + id;
          if (!url) continue;
          rows.push({ url, label: title || url });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:805', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:807', e); }
    return rows;
  }
  // Pure: Twitch export (one login or URL per line, header tolerated) → [{url,label}].
  function deck189ParseTwitchCsv(text) {
    const rows = [];
    try {
      const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      lines.forEach((line, idx) => {
        try {
          if (idx === 0 && /login|channel|url|name/i.test(line) && !/twitch\.tv\//i.test(line) && /^[a-z_,\s]+$/i.test(line)) return;
          const cells = deck189SplitCsvLine(line);
          const tok = (cells.find(c => /twitch\.tv/i.test(c)) || cells[0] || '').trim();
          if (!tok) return;
          let login = '';
          const m = tok.match(/twitch\.tv\/([A-Za-z0-9_]{1,25})/i);
          if (m) login = m[1].toLowerCase();
          else if (/^[A-Za-z0-9_]{1,25}$/.test(tok)) login = tok.toLowerCase();
          else return;
          rows.push({ url: 'https://www.twitch.tv/' + login, label: login });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:827', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:829', e); }
    return rows;
  }
  // Pure: OPML → [{feedUrl,title}].
  function deck189ParseOpml(text) {
    const rows = [];
    try {
      const doc = new DOMParser().parseFromString(String(text || ''), 'text/xml');
      if (doc.querySelector('parsererror')) return rows;
      const outlines = doc.getElementsByTagName('outline');
      for (let k = 0; k < outlines.length; k++) {
        try {
          const o = outlines[k];
          const u = o.getAttribute('xmlUrl') || o.getAttribute('xmlurl') || o.getAttribute('url') || '';
          if (!/^https?:/i.test(u)) continue;
          const t = o.getAttribute('text') || o.getAttribute('title') || u;
          rows.push({ feedUrl: u, title: String(t).slice(0, 120) });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:846', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:848', e); }
    return rows;
  }
  function deck189DecodeDeckpl(text) {
    try {
      if (typeof deckPlDecode === 'function') return deckPlDecode(text);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:854', e); }
    try {
      const t = String(text || '').trim();
      if (t.indexOf('deckpl1.') === 0) return JSON.parse(decodeURIComponent(escape(atob(t.slice(8)))));
      return JSON.parse(t);
    } catch (e) { return null; }
  }
  function deck189ImportFavs(rows) {
    let added = 0, dup = 0;
    (rows || []).forEach((r) => {
      try {
        if (!r || !r.url) return;
        if (typeof deckFindFavorite === 'function' && deckFindFavorite(r.url)) { dup++; return; }
        if (typeof favorites !== 'undefined') {
          favorites.push({ url: r.url, label: (r.label || r.url).slice(0, 120), kind: r.kind || 'youtube-channel' });
          added++;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:871', e); }
    });
    try { if (added && typeof saveFavorites === 'function') saveFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:873', e); }
    try { if (added && typeof renderFavorites === 'function') renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:874', e); }
    try { if (added && typeof renderChips === 'function') renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:875', e); }
    return { added, dup };
  }
  function deck189ImportPods(rows) {
    let added = 0, dup = 0;
    try {
      if (typeof podLoad !== 'function' || typeof podSave !== 'function') return { added: 0, dup: 0, error: 'podcasts unavailable' };
      const cur = podLoad();
      (rows || []).forEach((r) => {
        try {
          if (!r || !r.feedUrl) return;
          if (cur.some(f => f && f.url === r.feedUrl)) { dup++; return; }
          cur.unshift({ url: r.feedUrl, title: (r.title || r.feedUrl).slice(0, 120), image: '', seen: 0 });
          added++;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:889', e); }
      });
      podSave(cur);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:892', e); }
    return { added, dup };
  }
  function deck189ImportDeckplText(text, name) {
    try {
      const data = deck189DecodeDeckpl(text);
      if (!data || !Array.isArray(data.items)) return { ok: false };
      const nm = String((data.name || name || 'imported')).slice(0, 60);
      if (typeof deckPlaylists !== 'undefined') {
        const list = (deckPlaylists[nm] || []).slice();
        let added = 0, dup = 0;
        data.items.filter(it => it && it.url).forEach((it) => {
          if (list.some(x => x.url === it.url)) { dup++; return; }
          list.push({ url: it.url, label: (it.label || it.url).slice(0, 160), id: it.id });
          added++;
        });
        deckPlaylists[nm] = list;
        try { if (typeof deckPlSave === 'function') deckPlSave(); else deck189WriteJSON('deck_playlists_v1', deckPlaylists); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:909', e); }
        try { if (typeof deckPlRefreshSelect === 'function') deckPlRefreshSelect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:910', e); }
        return { ok: true, name: nm, added, dup };
      }
      if (typeof lfPlImportContent === 'function') {
        lfPlImportContent(typeof text === 'string' ? text : JSON.stringify(data), nm);
        return { ok: true, name: nm, added: data.items.length, dup: 0 };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:917', e); }
    return { ok: false };
  }
  function deck189ImportOpen() {
    try {
      const modalFn = (typeof msModal === 'function') ? msModal : null;
      if (!modalFn) { deck189Say('Import needs the main window.'); return false; }
      const bd = modalFn('deck189Import', '<h2>Import into Deck</h2>' +
        '<p class="hint">Takeout / Twitch lists become ★ favorites, OPML feeds become podcast subscriptions, .deckpl files become playlists. Duplicates are skipped.</p>' +
        '<div class="ev-list">' +
        '<div class="tg-row"><b>YouTube Takeout</b><span class="tg-sp"></span><button type="button" data-f="takeout">Choose subscriptions.csv…</button></div>' +
        '<div class="tg-row"><b>Twitch list</b><span class="tg-sp"></span><button type="button" data-f="twitch">Choose .csv…</button></div>' +
        '<div class="tg-row"><b>Podcasts OPML</b><span class="tg-sp"></span><button type="button" data-f="opml">Choose .opml / .xml…</button></div>' +
        '<div class="tg-row"><b>Deck playlist</b><span class="tg-sp"></span><button type="button" data-f="deckpl">Choose .deckpl / .json…</button></div>' +
        '</div>' +
        '<p class="hint">Tip: you can also drag subscriptions.csv / .opml / .deckpl files anywhere onto Deck.</p>' +
        '<div class="actions"><button type="button" class="primary" id="deck189ImpX">Done</button></div>' +
        '<input type="file" id="deck189ImpFile" style="display:none">', 'ms-modal');
      const fileInp = bd.querySelector('#deck189ImpFile');
      bd.querySelector('#deck189ImpX').addEventListener('click', () => bd.remove());
      const readAs = (file, asText) => new Promise((res, rej) => {
        try {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result || ''));
          fr.onerror = () => rej(new Error('read failed'));
          fr.readAsText(file);
        } catch (e) { rej(e); }
      });
      bd.addEventListener('click', (e) => {
        const b = e.target && e.target.closest && e.target.closest('button[data-f]');
        if (!b) return;
        fileInp.setAttribute('data-kind', b.getAttribute('data-f'));
        fileInp.setAttribute('accept', b.getAttribute('data-f') === 'opml' ? '.opml,.xml' : b.getAttribute('data-f') === 'deckpl' ? '.deckpl,.json' : '.csv');
        fileInp.click();
      });
      fileInp.addEventListener('change', async () => {
        try {
          const f = fileInp.files && fileInp.files[0];
          if (!f) return;
          const kind = fileInp.getAttribute('data-kind');
          const text = await readAs(f);
          deck189ImportText(text, kind, f.name);
          fileInp.value = '';
        } catch (e) { deck189Say('Could not read that file.'); }
      });
      return true;
    } catch (e) { return false; }
  }
  function deck189ImportText(text, kind, name) {
    try {
      if (kind === 'takeout') {
        const rows = deck189ParseTakeout(text).map(r => ({ url: r.url, label: r.label, kind: 'youtube-channel' }));
        const r = deck189ImportFavs(rows);
        deck189Say(rows.length ? ('Takeout: +' + r.added + (r.added === 1 ? ' favorite' : ' favorites') + (r.dup ? ' · ' + r.dup + ' already saved' : '') + '.') : 'No channels found in that CSV.');
        return true;
      }
      if (kind === 'twitch') {
        const rows = deck189ParseTwitchCsv(text).map(r => ({ url: r.url, label: r.label, kind: 'twitch' }));
        const r = deck189ImportFavs(rows);
        deck189Say(rows.length ? ('Twitch list: +' + r.added + (r.added === 1 ? ' favorite' : ' favorites') + (r.dup ? ' · ' + r.dup + ' already saved' : '') + '.') : 'No Twitch channels found in that file.');
        return true;
      }
      if (kind === 'opml') {
        const rows = deck189ParseOpml(text);
        const r = deck189ImportPods(rows);
        deck189Say(rows.length ? ('OPML: +' + r.added + ' podcast subscriptions' + (r.dup ? ' · ' + r.dup + ' already subscribed' : '') + '.') : 'No feeds found in that OPML.');
        return true;
      }
      const r = deck189ImportDeckplText(text, (name || '').replace(/\.(deckpl|json)$/i, ''));
      deck189Say(r.ok ? ('Imported playlist "' + r.name + '" (+' + (r.added || 0) + (r.dup ? ', ' + r.dup + ' dupes' : '') + ').') : 'Could not parse that playlist file.');
      return r.ok;
    } catch (e) { deck189Say('Import failed.'); return false; }
  }
  // Drag .deckpl / .opml / Takeout .csv anywhere onto Deck.
  try {
    document.addEventListener('dragover', (e) => {
      try {
        const dt = e.dataTransfer;
        if (!dt || !dt.files || !dt.files.length) return;
        const f = dt.files[0];
        if (/\.(deckpl|opml|xml|csv)$/i.test(f.name)) { e.preventDefault(); }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:998', err); }
    });
    document.addEventListener('drop', (e) => {
      try {
        const dt = e.dataTransfer;
        if (!dt || !dt.files || !dt.files.length) return;
        const f = dt.files[0];
        const m = /\.([^.]+)$/.exec(f.name || '');
        const ext = (m && m[1] || '').toLowerCase();
        if (!(ext === 'deckpl' || ext === 'opml' || ext === 'xml' || ext === 'csv')) return;
        // Let playlist drops onto the playlist list keep their own behavior.
        try {
          if (e.target && e.target.closest && e.target.closest('#plList')) return;
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1011', err); }
        e.preventDefault();
        e.stopImmediatePropagation();
        const fr = new FileReader();
        fr.onload = () => {
          try {
            const text = String(fr.result || '');
            if (ext === 'deckpl') deck189ImportText(text, 'deckpl', f.name);
            else if (ext === 'opml' || ext === 'xml') {
              if (/<(rss|feed|channel)\b/i.test(text.slice(0, 4000)) && !/<opml\b/i.test(text.slice(0, 4000))) {
                deck189Say('That looks like a single RSS feed — paste it in More ▸ Podcasts to subscribe.');
              } else deck189ImportText(text, 'opml', f.name);
            } else {
              if (/channel id|channel url/i.test(text.slice(0, 2000))) deck189ImportText(text, 'takeout', f.name);
              else deck189ImportText(text, 'twitch', f.name);
            }
          } catch (err) { deck189Say('Could not import that file.'); }
        };
        fr.onerror = () => deck189Say('Could not read that file.');
        fr.readAsText(f);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1031', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1033', e); }

  // ═════════ 6. Pitch correction (preserve speech at 1.25–2×) ═════════
  const DECK189_PITCH_KEY = 'deck_pitch_correct_v1';
  function deck189PitchPrefs() {
    const o = deck189ReadJSON(DECK189_PITCH_KEY, null);
    if (o && typeof o === 'object') return { def: o.def !== false, plat: (o.plat && typeof o.plat === 'object') ? o.plat : {} };
    return { def: true, plat: {} };
  }
  // Pure core for QA.
  function deck189PitchEffPure(kind, slotFlag, prefs) {
    try {
      if (slotFlag === true) return true;
      if (slotFlag === false) return false;
      const p = prefs || { def: true, plat: {} };
      const k = deck189PlatOfKind(kind);
      if (p.plat && typeof p.plat[k] === 'boolean') return p.plat[k];
      return p.def !== false;
    } catch (e) { return true; }
  }
  function deck189PitchEff(i) {
    try {
      const s = (typeof slots !== 'undefined' && slots[i]) || null;
      const kind = (s && s.parsed && s.parsed.kind) || '';
      const flag = s ? s.pitch : undefined;
      return deck189PitchEffPure(kind, flag === undefined ? null : !!flag, deck189PitchPrefs());
    } catch (e) { return true; }
  }
  function deck189PitchSetMedia(m, on) {
    try {
      if (!m) return;
      m.preservesPitch = !!on;
      try { m.webkitPreservesPitch = !!on; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1065', e); }
      try { m.mozPreservesPitch = !!on; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1066', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1067', e); }
  }
  function deck189ApplyPitch(i) {
    try {
      const on = deck189PitchEff(i);
      const fr = (typeof screens !== 'undefined' && screens[i]) || null;
      if (!fr) return on;
      fr.querySelectorAll('video, audio').forEach((m) => deck189PitchSetMedia(m, on));
      return on;
    } catch (e) { return true; }
  }
  // Native rate changes all funnel through these: keep pitch policy attached.
  try {
    const __deck189ApplySpeed = applySlotSpeed;
    applySlotSpeed = function(i) {
      const r = __deck189ApplySpeed.apply(this, arguments);
      try { deck189ApplyPitch(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1083', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1086', e); }
  try {
    if (typeof plSpeed === 'function') {
      const __deck189PlSpeed = plSpeed;
      plSpeed = function(v, to) {
        const r = __deck189PlSpeed.apply(this, arguments);
        try {
          let si = -1;
          try {
            for (let k = 0; k < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16); k++) {
              if (typeof screens !== 'undefined' && screens[k] && screens[k].contains(v)) { si = k; break; }
            }
          } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1098', e2); }
          deck189PitchSetMedia(v, si >= 0 ? deck189PitchEff(si) : deck189PitchPrefs().def !== false);
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1100', e2); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1104', e); }
  // New native media starts with the browser default (pitch preserved); enforce policy on add.
  try {
    const __deck189MutObs = new MutationObserver((muts) => {
      try {
        muts.forEach((m) => {
          (m.addedNodes || []).forEach((n) => {
            try {
              if (!n || n.nodeType !== 1) return;
              const els = [];
              if (/^(VIDEO|AUDIO)$/.test(n.tagName)) els.push(n);
              (n.querySelectorAll ? n.querySelectorAll('video, audio') : []).forEach(x => els.push(x));
              els.forEach((v) => {
                try {
                  let si = -1;
                  for (let k = 0; k < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16); k++) {
                    if (typeof screens !== 'undefined' && screens[k] && screens[k].contains(v)) { si = k; break; }
                  }
                  if (si >= 0) deck189PitchSetMedia(v, deck189PitchEff(si));
                } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1123', e2); }
              });
            } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1125', e2); }
          });
        });
      } catch (e2) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1128', e2); }
    });
    const players = document.getElementById('players');
    if (players) __deck189MutObs.observe(players, { childList: true, subtree: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1132', e); }

  // ═════════ 7. Codec preference (native HLS/DASH; embeds decide their own) ═════════
  const DECK189_CODEC_KEY = 'deck_codec_pref_v1';
  function deck189CodecDef() {
    try {
      const v = String(deck189Read(DECK189_CODEC_KEY, 'auto')).toLowerCase();
      return (v === 'av1' || v === 'vp9' || v === 'h264') ? v : 'auto';
    } catch (e) { return 'auto'; }
  }
  function deck189CodecWant(i) {
    try {
      const s = (typeof slots !== 'undefined' && slots[i]) || null;
      const c = String((s && s.codec) || deck189CodecDef()).toLowerCase();
      return (c === 'av1' || c === 'vp9' || c === 'h264') ? c : 'auto';
    } catch (e) { return 'auto'; }
  }
  function deck189LevelCodec(lv) {
    try {
      const s = String((lv && (lv.videoCodec || lv.videoCodecName || lv.codecs || lv.codec || '')) || '').toLowerCase();
      if (/av01/.test(s)) return 'av1';
      if (/vp09|vp9/.test(s)) return 'vp9';
      if (/avc1|avc3|h264/.test(s)) return 'h264';
      return '';
    } catch (e) { return ''; }
  }
  // Pure core for QA: pick a level index restricted to pref (height-aware).
  function deck189CodecPick(levels, pref, maxH) {
    try {
      if (!levels || !levels.length || !pref || pref === 'auto') return -1;
      let best = -1, bestH = -1;
      levels.forEach((lv, idx) => {
        try {
          if (deck189LevelCodec(lv) !== pref) return;
          const h = +(lv.height || 0);
          if (maxH && h > maxH) return;
          if (h >= bestH) { bestH = h; best = idx; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1169', e); }
      });
      if (best < 0) {
        // No level in this codec: stay on auto (return -1) rather than
        // forcing the lowest rendition.
        return -1;
      }
      return best;
    } catch (e) { return -1; }
  }
  function deck189CodecApply(i) {
    try {
      const want = deck189CodecWant(i);
      const fr = (typeof screens !== 'undefined' && screens[i]) || null;
      const m = fr ? (fr.querySelector('.nv-main') || fr.querySelector('video')) : null;
      const h = m && m._deckHls;
      if (!m) return false;
      try { m._deckCodec = want; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1186', e); }
      if (!h || !h.levels || !h.levels.length || want === 'auto') {
        // Back to ABR. Quality caps (ladder / bandwidth pool) still apply
        // through their own paths.
        return false;
      }
      const s = slots[i];
      const q = s && s.quality && s.quality !== 'auto' && s.quality !== 'ladder' ? parseInt(s.quality, 10) : 0;
      const pick = deck189CodecPick(h.levels, want, q || 0);
      if (pick >= 0) {
        try { h.currentLevel = pick; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1196', e); }
        return true;
      }
      return false;
    } catch (e) { return false; }
  }
  // Re-apply when the ladder / bandwidth pool moves the rendition.
  try {
    if (typeof deckApplyKickQuality === 'function') {
      const __deck189Q = deckApplyKickQuality;
      deckApplyKickQuality = function(v, q) {
        const r = __deck189Q.apply(this, arguments);
        try {
          let si = -1;
          for (let k = 0; k < (typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16); k++) {
            if (typeof screens !== 'undefined' && screens[k] && screens[k].contains(v)) { si = k; break; }
          }
          if (si >= 0 && deck189CodecWant(si) !== 'auto') deck189CodecApply(si);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1214', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1218', e); }
  // Show the served codec + preference in the stats overlay.
  try {
    if (typeof pbStatsLines === 'function') {
      const __deck189Stats = pbStatsLines;
      pbStatsLines = function(i) {
        const L = __deck189Stats.apply(this, arguments);
        try {
          const fr = (typeof screens !== 'undefined' && screens[i]) || null;
          const m = fr ? (fr.querySelector('.nv-main') || fr.querySelector('video')) : null;
          const h = m && m._deckHls;
          if (h && h.levels && h.levels.length) {
            const lv = h.levels[h.currentLevel >= 0 ? h.currentLevel : 0];
            const served = (lv && (lv.videoCodec || lv.codecs)) || '';
            const want = deck189CodecWant(i);
            if (L && served) L.push(['Codec', String(served).slice(0, 24) + (want !== 'auto' ? ' (prefer ' + want.toUpperCase() + ')' : '')]);
            else if (L && want !== 'auto') L.push(['Codec', 'prefer ' + want.toUpperCase()]);
          } else if (L && deck189CodecWant(i) !== 'auto') {
            L.push(['Codec', 'prefer ' + deck189CodecWant(i).toUpperCase() + ' (embed decides)']);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1238', e); }
        return L;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1242', e); }

  // ═════════ 8. Playback health per channel (drops/stalls → score, hover card) ═════════
  const DECK189_HEALTH_KEY = 'deck_pb_health_v1';
  function deck189HealthAll() { return deck189ReadJSON(DECK189_HEALTH_KEY, {}); }
  function deck189ChanKey(url) {
    try {
      if (typeof parseUrl === 'function') {
        const p = parseUrl(url);
        if (p) {
          if (p.kind === 'youtube' && p.channelId) return 'yt:' + p.channelId;
          if (p.kind === 'youtube-channel') {
            if (p.channelId) return 'yt:' + p.channelId;
            return 'yt:@' + String(p.handle || p.legacy || '').toLowerCase();
          }
          if (p.kind === 'youtube' && p.id && typeof deckVinfoGet === 'function') {
            try { const vi = deckVinfoGet(url) || {}; if (vi.channelId) return 'yt:' + vi.channelId; } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1258', e); }
          }
          if (p.kind === 'twitch' && p.channel) return 'tw:' + String(p.channel).toLowerCase();
          if (p.kind === 'twitch-vod' && p.video) {
            try {
              if (typeof deckVodChannel !== 'undefined' && deckVodChannel[p.video]) return 'tw:' + String(deckVodChannel[p.video]).toLowerCase();
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1264', e); }
            return 'twv:' + p.video;
          }
          if (p.kind === 'kick' && p.channel) return 'kk:' + String(p.channel).toLowerCase();
          if (p.kind === 'kick-vod' && p.channel) return 'kk:' + String(p.channel).toLowerCase();
        }
      }
      if (typeof deckCanonUrl === 'function') return deckCanonUrl(url);
      return 'raw:' + String(url || '').toLowerCase();
    } catch (e) { return 'raw:' + String(url || '').toLowerCase(); }
  }
  // Pure scorer for QA.
  function deck189HealthScore(agg) {
    try {
      const frames = Math.max(1, +agg.frames || 0);
      const drops = Math.max(0, +agg.drops || 0);
      const stalls = Math.max(0, +agg.stalls || 0);
      const rate = drops / frames;
      let score = 100 - Math.min(60, rate * 100 * 3) - Math.min(30, stalls * 2);
      return Math.max(0, Math.min(100, Math.round(score)));
    } catch (e) { return 100; }
  }
  const DECK189_HL = { last: {} };
  function deck189HealthSample() {
    try {
      if (typeof slots === 'undefined') return;
      const all = deck189HealthAll();
      let dirty = false;
      for (let i = 0; i < (typeof layoutCount === 'number' ? layoutCount : 0); i++) {
        try {
          const s = slots[i];
          if (!s || !s.url) continue;
          const fr = (typeof screens !== 'undefined' && screens[i]) || null;
          const m = fr ? (fr.querySelector('.nv-main') || fr.querySelector('video')) : null;
          let drops = null, frames = null, stall = false;
          if (m && m.getVideoPlaybackQuality) {
            try {
              const q = m.getVideoPlaybackQuality();
              if (q) { drops = +q.droppedVideoFrames || 0; frames = +q.totalVideoFrames || 0; }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1303', e); }
            try {
              if (!m.paused && !m.ended && m.readyState < 3 && m.currentTime > 1) stall = true;
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1306', e); }
          } else if (m) {
            try {
              if (!m.paused && !m.ended && m.readyState < 3 && m.currentTime > 1) stall = true;
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1310', e); }
          }
          if (drops == null && !stall) continue;
          const key = deck189ChanKey(s.url);
          const prev = DECK189_HL.last[s.url] || { drops: drops || 0, frames: frames || 0 };
          const dD = drops != null ? Math.max(0, drops - (prev.drops || 0)) : 0;
          const dF = frames != null ? Math.max(1, frames - (prev.frames || 0)) : 1;
          DECK189_HL.last[s.url] = { drops: drops || 0, frames: frames || 0 };
          if (dD === 0 && !stall && dF <= 2) continue;
          const a = all[key] || { n: 0, drops: 0, frames: 0, stalls: 0 };
          a.n++;
          a.drops += dD;
          a.frames += dF;
          if (stall) a.stalls++;
          // Cap history so old sessions fade (keep ~last 500 samples).
          if (a.n > 500) { const k = 500 / a.n; a.n = 500; a.drops = Math.round(a.drops * k); a.frames = Math.round(a.frames * k); a.stalls = Math.round(a.stalls * k); }
          a.score = deck189HealthScore(a);
          a.at = Date.now();
          try {
            let nm = '';
            if (typeof deckFriendlyLabel === 'function') nm = deckFriendlyLabel(s.url, s.label || '');
            a.name = String(nm || s.label || key).slice(0, 80);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1332', e); }
          all[key] = a;
          dirty = true;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1335', e); }
      }
      if (dirty) deck189WriteJSON(DECK189_HEALTH_KEY, all);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1338', e); }
  }
  setInterval(deck189HealthSample, 8000);
  function deck189HealthFor(url) {
    try {
      const all = deck189HealthAll();
      return all[deck189ChanKey(url)] || null;
    } catch (e) { return null; }
  }
  function deck189HealthOpen() {
    try {
      if (typeof msModal !== 'function') return false;
      const all = deck189HealthAll();
      const rows = Object.keys(all).map(k => Object.assign({ key: k }, all[k])).sort((a, b) => (a.score || 0) - (b.score || 0));
      const bd = msModal('deck189Health', '<h2>Playback health by channel</h2>' +
        '<p class="hint">From the stats overlay counters (dropped frames + stalls) on native players. 100 = clean.</p>' +
        (rows.length ? '<div class="ev-list">' + rows.map((r) => {
          const pct = Math.max(0, Math.min(100, +r.score || 0));
          return '<div class="tg-row"><b></b><em></em><span class="tg-sp"></span><span class="deck189-score">' + pct + '</span></div>';
        }).join('') + '</div>' : '<div class="ms-empty">No samples yet — play something in a native slot for a few minutes.</div>') +
        '<div class="actions"><button type="button" class="primary" id="deck189HlX">Done</button></div>', 'ms-modal');
      bd.querySelector('#deck189HlX').addEventListener('click', () => bd.remove());
      bd.querySelectorAll('.tg-row').forEach((row, k) => {
        try {
          const r = rows[k];
          row.querySelector('b').textContent = String(r.name || r.key).slice(0, 50);
          const rate = r.frames ? (r.drops / Math.max(1, r.frames) * 100).toFixed(1) + '% dropped' : 'no frame counters';
          row.querySelector('em').textContent = rate + ' · ' + (r.stalls || 0) + ' stalls · ' + (r.n || 0) + ' samples';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1366', e); }
      });
      return true;
    } catch (e) { return false; }
  }
  // Append the channel score inside the favorites hover dock (the hover card).
  try {
    const dock = document.getElementById('favInspector');
    if (dock && typeof MutationObserver === 'function') {
      const obs = new MutationObserver(() => {
        try {
          if (dock.querySelector('[data-deck189-hl]')) return;
          const btn = dock.querySelector('.fi-btns');
          if (!btn) return;
          // Recover the hovered URL from the dock buttons is unreliable; use
          // the visible channel name → favorites lookup instead.
          const nameEl = dock.querySelector('.fi-main b');
          const nm = nameEl ? nameEl.textContent : '';
          let url = '';
          try {
            const favs = (typeof favorites !== 'undefined' && favorites) || [];
            const hit = favs.find(f => {
              try {
                let n = f.label || f.url;
                if (typeof deckFriendlyLabel === 'function') n = deckFriendlyLabel(f.url, n);
                return n === nm;
              } catch (e) { return false; }
            });
            if (hit) url = hit.url;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1395', e); }
          if (!url) return;
          const h = deck189HealthFor(url);
          if (!h || h.n < 2) return;
          const sp = document.createElement('span');
          sp.setAttribute('data-deck189-hl', '1');
          sp.className = 'fi-health';
          sp.title = (h.drops || 0) + ' dropped / ' + (h.frames || 0) + ' frames · ' + (h.stalls || 0) + ' stalls over ' + (h.n || 0) + ' samples';
          sp.textContent = ' ♥' + h.score;
          sp.style.cssText = 'margin-left:6px;font-size:calc(12px * var(--font-scale, 1) * var(--ui-scale, 1));color:var(--text-dim)';
          btn.insertAdjacentElement('beforebegin', sp);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1406', e); }
      });
      obs.observe(dock, { childList: true, subtree: true });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1410', e); }

  // ═════════ 9. Co-stream auto-groups (same game live → suggest /link) ═════════
  const DECK189_COTOLD = {};
  function deck189LiveGame(f) {
    try {
      if (typeof liveMeta !== 'undefined' && liveMeta && liveMeta[f.url]) return String(liveMeta[f.url].game || '').trim();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1417', e); }
    return '';
  }
  // Pure core for QA: [{url,name,game}] live-only → groups of 2+ by game.
  function deck189CoGroups(live) {
    const by = {};
    (live || []).forEach((f) => {
      try {
        const g = String((f && f.game) || '').trim().toLowerCase();
        if (!g) return;
        (by[g] = by[g] || []).push(f);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1428', e); }
    });
    return Object.keys(by).map(k => ({ game: k, items: by[k] })).filter(g => g.items.length >= 2)
      .sort((a, b) => b.items.length - a.items.length);
  }
  function deck189CoLive() {
    const out = [];
    try {
      const favs = (typeof favorites !== 'undefined' && favorites) || [];
      favs.forEach((f) => {
        try {
          if (!f || !f.url) return;
          if (typeof liveStatus === 'undefined' || liveStatus[f.url] !== 'on') return;
          const game = deck189LiveGame(f);
          if (!game) return;
          let nm = f.label || f.url;
          try { if (typeof deckFriendlyLabel === 'function') nm = deckFriendlyLabel(f.url, nm); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1444', e); }
          out.push({ url: f.url, name: nm, game });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1446', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1448', e); }
    return out;
  }
  function deck189SlotForUrl(url) {
    try {
      for (let k = 0; k < (typeof layoutCount === 'number' ? layoutCount : 0); k++) {
        try {
          const s = slots[k];
          if (!s || !s.url) continue;
          if (typeof deckQueueItemMatchesSlot === 'function' && deckQueueItemMatchesSlot({ url }, s)) return k;
          if (typeof deckCanonUrl === 'function' && deckCanonUrl(s.url) === deckCanonUrl(url)) return k;
          if (s.url === url) return k;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1460', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1462', e); }
    return -1;
  }
  function deck189FreeSlot() {
    try {
      for (let k = 0; k < (typeof layoutCount === 'number' ? layoutCount : 0); k++) {
        if (!slots[k]) return k;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1470', e); }
    return -1;
  }
  function deck189CoOpen(group) {
    try {
      const items = (group && group.items) || [];
      if (items.length < 2) return false;
      // Find a free group id.
      let gid = 0;
      try {
        const used = {};
        if (typeof GRP !== 'undefined' && GRP.map) Object.keys(GRP.map).forEach(k => { used[GRP.map[k]] = true; });
        while (used[gid] && gid < 3) gid++;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1483', e); }
      let linked = [];
      items.slice(0, 4).forEach((it) => {
        try {
          let si = deck189SlotForUrl(it.url);
          if (si < 0) {
            si = deck189FreeSlot();
            if (si < 0) return;
            if (typeof loadUrl === 'function') loadUrl(it.url, si);
          }
          linked.push(si);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1494', e); }
      });
      if (linked.length >= 2 && typeof grpSet === 'function') {
        linked.forEach((si) => { try { grpSet(si, gid); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1497', e); } });
        deck189Say('Linked slots ' + linked.map(k => k + 1).join(' + ') + ' (same game: ' + String(group.game).slice(0, 40) + ').');
        return true;
      }
      deck189Say(linked.length >= 2 ? 'Opened together — link them in More ▸ Slot groups…' : 'No free slots for the co-stream.');
      return linked.length > 0;
    } catch (e) { return false; }
  }
  function deck189CoPanel() {
    try {
      if (typeof msModal !== 'function') return false;
      const groups = deck189CoGroups(deck189CoLive());
      const bd = msModal('deck189Co', '<h2>Co-streams on now</h2>' +
        '<p class="hint">Favorites live with the same game. Opening links their slots (mute / volume / play / quality act together).</p>' +
        (groups.length ? '<div class="ev-list">' + groups.map((g, k) =>
          '<div class="tg-row" data-k="' + k + '"><b></b><em></em><span class="tg-sp"></span><button type="button" data-a="open">Open + link</button></div>').join('') +
          '</div>' : '<div class="ms-empty">No shared games live right now.</div>') +
        '<div class="actions"><button type="button" class="primary" id="deck189CoX">Done</button></div>', 'ms-modal');
      bd.querySelector('#deck189CoX').addEventListener('click', () => bd.remove());
      bd.querySelectorAll('.tg-row').forEach((row) => {
        try {
          const g = groups[+row.dataset.k];
          row.querySelector('b').textContent = g.game.slice(0, 40) + ' ×' + g.items.length;
          row.querySelector('em').textContent = g.items.map(x => x.name).join(' · ').slice(0, 90);
          row.querySelector('[data-a="open"]').addEventListener('click', () => { deck189CoOpen(g); bd.remove(); });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1522', e); }
      });
      return true;
    } catch (e) { return false; }
  }
  function deck189CoTick(quiet) {
    try {
      const groups = deck189CoGroups(deck189CoLive());
      if (!groups.length) return false;
      const g = groups[0];
      const key = String(g.game).toLowerCase();
      if (DECK189_COTOLD[key] && Date.now() - DECK189_COTOLD[key] < 6 * 3600000) return false;
      DECK189_COTOLD[key] = Date.now();
      if (!quiet) deck189Say(g.items.length + ' favorites live on "' + g.game.slice(0, 40) + '" — Ctrl+K → Co-streams to open + link them.');
      return true;
    } catch (e) { return false; }
  }
  setInterval(() => { try { deck189CoTick(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1539', e); } }, 5 * 60 * 1000);
  setTimeout(() => { try { deck189CoTick(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1540', e); } }, 90000);
  // Suggest inside Slot groups… too.
  try {
    if (typeof grpPanel === 'function') {
      const __deck189Grp = grpPanel;
      grpPanel = function() {
        const bd = __deck189Grp.apply(this, arguments);
        try {
          const groups = deck189CoGroups(deck189CoLive());
          if (bd && groups.length) {
            const box = document.createElement('div');
            box.className = 'deck189-co';
            box.innerHTML = '<div class="sub-sec-t">Same game live now</div>' +
              groups.slice(0, 3).map((g, k) => '<div class="tg-row" data-k="' + k + '"><b></b><em></em><span class="tg-sp"></span><button type="button">Link</button></div>').join('');
            const list = bd.querySelector('.grp-list');
            if (list) list.insertAdjacentElement('beforebegin', box);
            box.querySelectorAll('.tg-row').forEach((row) => {
              try {
                const g = groups[+row.dataset.k];
                row.querySelector('b').textContent = g.game.slice(0, 30) + ' ×' + g.items.length;
                row.querySelector('em').textContent = g.items.map(x => x.name).join(' · ').slice(0, 60);
                row.querySelector('button').addEventListener('click', () => { deck189CoOpen(g); try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1561', e); } });
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1562', e); }
            });
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1565', e); }
        return bd;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1569', e); }

  // ═════════ Settings rows (Playback + Library) ═════════
  function deck189mkRow(anchorId, id, labelHtml, controlHtml, hint) {
    try {
      if (document.getElementById(id)) return document.getElementById(id);
      const anchor = document.getElementById(anchorId);
      const anchorRow = anchor && anchor.closest ? anchor.closest('.row') : null;
      if (!anchorRow) return null;
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<label for="' + id + '">' + labelHtml + (hint ? ' <small class="set-hint">' + hint + '</small>' : '') + '</label>' + controlHtml;
      anchorRow.insertAdjacentElement('afterend', row);
      return row.querySelector('#' + id);
    } catch (e) { return null; }
  }
  function deck189Settings() {
    try {
      // Playback ▸ When a video ends: default auto-close for new slots.
      const ac = deck189mkRow('setEndAction', 'setAutoCloseDef', 'Close slots when finished',
        '<input type="checkbox" id="setAutoCloseDef">', 'Default for new slots. Per slot: ⚙ ▸ Auto-close.');
      if (ac) {
        ac.checked = deck189AutoCloseDef();
        ac.onchange = () => { try { localStorage.setItem(DECK189_AUTOCLOSE_KEY, ac.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1592', e); } deck189Say('New slots ' + (ac.checked ? 'close' : 'stay open') + ' when videos finish.'); };
      }
      // Playback ▸ pitch + codec defaults.
      const pc = deck189mkRow('pbPlatSpeed-local', 'setPitchDef', 'Pitch correction',
        '<input type="checkbox" id="setPitchDef">', 'Keep voices natural above 1× (native players).');
      if (pc) {
        pc.checked = deck189PitchPrefs().def !== false;
        pc.onchange = () => {
          try {
            const o = deck189PitchPrefs();
            o.def = pc.checked;
            deck189WriteJSON(DECK189_PITCH_KEY, o);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1604', e); }
        };
      }
      const cd = deck189mkRow('setPitchDef', 'setCodecDef', 'Preferred video codec',
        '<select id="setCodecDef"><option value="auto">Auto</option><option value="h264">H264 (weak GPUs)</option><option value="vp9">VP9</option><option value="av1">AV1</option></select>',
        'Native HLS/DASH only — embeds decide their own.');
      if (cd) {
        cd.value = deck189CodecDef();
        cd.onchange = () => { try { localStorage.setItem(DECK189_CODEC_KEY, cd.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1612', e); } };
      }
      ['youtube', 'twitch', 'kick', 'local'].forEach((p) => {
        const el = deck189mkRow('setCodecDef', 'setPitch-' + p, 'Pitch: ' + p[0].toUpperCase() + p.slice(1),
          '<select id="setPitch-' + p + '"><option value="">Follow default</option><option value="on">Correct</option><option value="off">Off (chipmunk)</option></select>', '');
        if (el) {
          const o = deck189PitchPrefs();
          el.value = o.plat[p] === true ? 'on' : o.plat[p] === false ? 'off' : '';
          el.onchange = () => {
            try {
              const cur = deck189PitchPrefs();
              if (!el.value) delete cur.plat[p];
              else cur.plat[p] = el.value === 'on';
              deck189WriteJSON(DECK189_PITCH_KEY, cur);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1626', e); }
          };
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1630', e); }
  }
  setTimeout(deck189Settings, 800);
  try {
    const __deck189SetBtn = document.getElementById('settingsBtn');
    if (__deck189SetBtn) __deck189SetBtn.addEventListener('click', () => setTimeout(deck189Settings, 60));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1636', e); }

  // ═════════ Palette + styles ═════════
  try {
    if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra) {
      deckPaletteExtra.push(
        { label: 'Auto-close: toggle for the active slot', run: () => {
          try {
            const s = slots[activeSlot];
            if (!s) { deck189Say('Active slot is empty.'); return; }
            if (s.autoClose === true) { delete s.autoClose; deck189Say('Slot ' + (activeSlot + 1) + ' auto-close follows the default.'); }
            else if (s.autoClose === false) { s.autoClose = true; deck189Say('Slot ' + (activeSlot + 1) + ' closes when this finishes.'); }
            else { s.autoClose = deck189AutoCloseDef() ? false : true; deck189Say('Slot ' + (activeSlot + 1) + ' auto-close ' + (s.autoClose ? 'on.' : 'off.')); }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1649', e); }
        }, icon: 'x', hay: 'auto close slot finished end trailer clip wall' },
        { label: 'Repeat / shuffle for the active slot…', run: () => {
          try {
            const s = slots[activeSlot];
            if (!s) { deck189Say('Active slot is empty.'); return; }
            const order = ['off', 'one', 'all'];
            const nx = order[(order.indexOf(s.loopMode || 'off') + 1) % order.length];
            s.loopMode = nx;
            deck189Say('Slot ' + (activeSlot + 1) + ' repeat: ' + nx + '.');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1659', e); }
        }, icon: 'repeat', hay: 'repeat loop shuffle playlist queue album slot' },
        { label: 'Saved views: save current filter…', run: () => { deck189ViewSaveAs('queue'); setTimeout(() => deck189ViewsApply(), 50); }, icon: 'filter', hay: 'saved view filter unwatched live duration queue library watch later' },
        { label: 'Import subscriptions / feeds / playlists…', run: () => deck189ImportOpen(), icon: 'import', hay: 'import takeout subscriptions twitch csv opml podcast deckpl playlist' },
        { label: 'Playback health by channel…', run: () => deck189HealthOpen(), icon: 'heart', hay: 'playback health drops stalls channel score quality' },
        { label: 'Co-streams: suggest groups…', run: () => deck189CoPanel(), icon: 'link', hay: 'co-stream same game link group multiview sync' },
        { label: 'Where is the active video saved?…', run: () => {
          try {
            const s = slots[activeSlot];
            if (!s || !s.url) { deck189Say('Active slot is empty.'); return; }
            const hits = deck189CrossFindPure(s.url, deck189LiveLists());
            deck189Say(hits.length ? deck189CrossText(hits, '') : 'Not in the queue, Watch Later, favorites or playlists.');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1671', e); }
        }, icon: 'search', hay: 'duplicate already where saved queue watch later favorites playlist' }
      );
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1675', e); }
  /* Static styles live in 50-runtime-services.css. */

  // ═════════ Test hooks ═════════
  try {
    window.__deck189 = Object.assign({}, window.__deck189, {
      autoCloseDef: () => deck189AutoCloseDef(),
      autoCloseSet: (v) => { try { localStorage.setItem(DECK189_AUTOCLOSE_KEY, v ? '1' : '0'); return deck189AutoCloseDef(); } catch (e) { return false; } },
      autoCloseEff: (i) => deck189AutoCloseEff(i),
      loopSet: (i, mode, shuffle) => { try { if (slots[i]) { slots[i].loopMode = mode; if (shuffle !== undefined) slots[i].shuffle = !!shuffle; return true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1684', e); } return false; },
      viewsAll: () => deck189ViewsAll(),
      viewsSet: (o) => deck189WriteJSON(DECK189_VIEWS_KEY, o || {}),
      viewMatch: (v, c) => deck189ViewMatch(v, c),
      viewsApply: (l) => { deck189ViewsApply(l); return true; },
      crossPure: (u, l) => deck189CrossFindPure(u, l),
      crossLive: (u) => deck189CrossFindPure(u, deck189LiveLists()),
      parseTakeout: (t) => deck189ParseTakeout(t),
      parseTwitch: (t) => deck189ParseTwitchCsv(t),
      parseOpml: (t) => deck189ParseOpml(t),
      pitchPure: (k, f, p) => deck189PitchEffPure(k, f, p),
      pitchPrefs: () => deck189PitchPrefs(),
      codecPick: (l, p, m) => deck189CodecPick(l, p, m),
      healthScore: (a) => deck189HealthScore(a),
      healthFor: (u) => deck189HealthFor(u),
      coGroups: (l) => deck189CoGroups(l),
      coOpen: (g) => deck189CoOpen(g),
      paletteLabels: () => { try { return deckPaletteExtra.map(e => e.label); } catch (e) { return []; } },
      importOpen: () => deck189ImportOpen(),
      endAction: (si, live) => deckEndAction(si, !!live)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('189-slot-autoclose-loop-views-dupe-import-pitch-codec-health-costream:1705', e); }
