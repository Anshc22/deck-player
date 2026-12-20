  // Manual-only Media Queue (Play Queue) floating popup window + pop-out bridge.
  // Strictly manual: never auto-filled by smart fill, auto-queue uploads, or AI.
  // Autoplay-next advances from this queue while the sidebar remains Media library.
  window.DeckPlayQueue = (() => {
    const STORE_KEY = 'deck_play_queue_v1';
    const POS_KEY = 'deck_play_queue_pos_v1';
    const AUTORM_KEY = 'deck_play_queue_autorm';
    const COLLAPSED_KEY = 'deck_play_queue_collapsed_v1';
    const MAX_ITEMS = 2000;
    let quotaWarnedAt = 0;
    let state = loadState();
    let panel = null;
    let isOpen = false;
    let detached = false;
    let collapsed = (() => { try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch (_) { return false; } })();
    let remoteId = '';
    let lastPub = '';
    let statusMsg = '';
    let dragRowIdx = -1;
    let selected = new Set();
    const selRange = window.DeckRangeSelection ? window.DeckRangeSelection.create() : null;

    function normUrl(u) {
      const s = String(u || '').trim();
      if (!s) return '';
      try { if (typeof deckCanonUrl === 'function') return deckCanonUrl(s) || s; } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      return s;
    }
    function loadState() {
      try {
        const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        if (raw && Array.isArray(raw.items)) {
          const items = raw.items.filter(x => x && typeof x.url === 'string' && x.url.trim()).map(x => ({
            id: String(x.id || ('pq_' + Math.random().toString(36).slice(2, 10))),
            url: String(x.url).trim(),
            label: String(x.label || x.url).trim(),
            addedAt: Number(x.addedAt) || Date.now()
          }));
          const index = typeof raw.index === 'number' && raw.index >= -1 && raw.index < items.length ? raw.index : -1;
          const autoplay = raw.autoplay !== false;
          return { items, index, autoplay };
        }
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      return { items: [], index: -1, autoplay: true };
    }
    function saveState() {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
      } catch (e) {
        const now = Date.now();
        if (now - quotaWarnedAt > 15000) {
          quotaWarnedAt = now;
          const msg = 'Media queue could not be saved (storage full) — remove some items to persist changes.';
          try { setStatus(msg); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
          try { if (typeof deckToast === 'function') deckToast(msg, 'warn'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
        }
      }
      try { window.dispatchEvent(new CustomEvent('deck-play-queue-changed')); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
    }
    function itemLabel(item) {
      if (!item) return '';
      try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(item.url, item.label || item.url); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      return item.label || item.url;
    }
    function itemInfo(item) {
      const out = { thumb: '', sub: '', channel: '', duration: '', views: '', uploaded: '', watchedPct: null, watchedDone: false, watchedText: '' };
      if (!item || !item.url) return out;
      try {
        let durSec = 0;
        if (typeof deckVinfoGet === 'function') {
          const vi = deckVinfoGet(item.url);
          if (vi) {
            if (vi.thumb) out.thumb = vi.thumb;
            if (vi.channel || vi.author) out.channel = String(vi.channel || vi.author);
            const rawDur = Number(vi.durSec || vi.dur || vi.duration);
            if (Number.isFinite(rawDur) && rawDur > 0) {
              durSec = rawDur;
              out.duration = typeof fmtTime === 'function' ? fmtTime(rawDur) : String(rawDur);
            }
            if (vi.views != null && vi.views !== '' && vi.live !== true) {
              const vn = Number(vi.views);
              if (Number.isFinite(vn)) {
                out.views = (typeof deckCompactViewers === 'function' ? deckCompactViewers(vn) : vn.toLocaleString()) + ' views';
              } else {
                out.views = String(vi.views);
              }
            }
            if (vi.pubMs && typeof deckAgo === 'function') out.uploaded = deckAgo(vi.pubMs);
            else if (vi.pubText) out.uploaded = String(vi.pubText);
          }
        }
        if (!out.thumb && typeof deckTipThumb === 'function') out.thumb = deckTipThumb(item.url) || '';
        if (!out.thumb && typeof parseUrl === 'function') {
          const p = parseUrl(item.url);
          if (p && p.kind === 'youtube' && p.id) out.thumb = 'https://i.ytimg.com/vi/' + encodeURIComponent(p.id) + '/mqdefault.jpg';
        }
        const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(item.url) : null;
        const r = typeof getResume === 'function' ? getResume(item.url) : null;
        if (!durSec && w && w.dur) {
          durSec = Number(w.dur) || 0;
          if (durSec > 0 && !out.duration && typeof fmtTime === 'function') out.duration = fmtTime(durSec);
        }
        if (w && w.done) {
          out.watchedDone = true;
          out.watchedPct = 100;
          out.watchedText = '✓ Watched' + (w.last && typeof deckAgo === 'function' ? ' · ' + deckAgo(w.last) : '');
        } else if (w || r) {
          const at = Math.max((r && r.t) || 0, (w && w.max) || 0);
          const pct = durSec > 0 ? Math.max(0, Math.min(100, Math.round(at / durSec * 100))) : (w && w.pct != null ? w.pct : null);
          out.watchedPct = pct;
          const bits = ['Watched ' + (pct != null ? pct + '%' : 'partly')];
          if (at >= 10 && typeof fmtTime === 'function') bits.push(fmtTime(at) + (durSec > 0 ? ' / ' + fmtTime(durSec) : ''));
          const when = (w && w.last) || (r && r.ts);
          if (when && typeof deckAgo === 'function') bits.push(deckAgo(when));
          out.watchedText = bits.join(' · ');
        } else {
          out.watchedText = 'Not watched yet';
        }
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      const watchChip = out.watchedDone ? '✓ Watched' : (out.watchedPct != null && out.watchedPct > 0 ? out.watchedPct + '% watched' : '');
      out.sub = [out.channel, out.duration, out.views, out.uploaded, watchChip].filter(Boolean).join(' · ');
      return out;
    }
    function setStatus(msg) {
      statusMsg = String(msg || '');
      if (panel) {
        const el = panel.querySelector('.pq-status');
        if (el) el.textContent = statusMsg;
      }
      publish();
    }
    function updateMenuBadge() {
      const btn = document.getElementById('playQueueOpenBtn');
      if (btn) btn.textContent = state.items.length ? ('Media queue (' + state.items.length + ')') : 'Media queue';
    }
    function findIndex(urlOrId) {
      if (typeof urlOrId === 'number') return urlOrId >= 0 && urlOrId < state.items.length ? urlOrId : -1;
      const needle = String(urlOrId || '').trim();
      if (!needle) return -1;
      const byId = state.items.findIndex(x => x.id === needle);
      if (byId >= 0) return byId;
      const cn = normUrl(needle);
      return state.items.findIndex(x => normUrl(x.url) === cn);
    }
    function has(url) { return findIndex(url) >= 0; }

    function add(url, label, opts) {
      const clean = String(url || '').trim();
      if (!clean) return 'bad';
      if (state.items.length >= MAX_ITEMS) {
        if (!opts?.silent) {
          const msg = 'Media queue is full (' + MAX_ITEMS + ' items max).';
          setStatus(msg);
          try { if (typeof deckToast === 'function') deckToast(msg, 'warn'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
        }
        return 'full';
      }
      if (has(clean)) {
        if (!opts?.silent) {
          setStatus('Already in Media queue.');
          try { if (typeof deckToast === 'function') deckToast('Already in Media queue.'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
        }
        return 'dup';
      }
      let nice = String(label || '').trim();
      if (!nice) {
        try { if (typeof deckFriendlyLabel === 'function') nice = deckFriendlyLabel(clean, clean); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      }
      const item = {
        id: 'pq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
        url: clean,
        label: nice || clean,
        addedAt: Date.now()
      };
      try { if (typeof deckIsWatched === 'function' && deckIsWatched(clean)) item.keepWatchedAt = Date.now(); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (opts && typeof opts.insertAt === 'number' && opts.insertAt >= 0 && opts.insertAt <= state.items.length) {
        state.items.splice(opts.insertAt, 0, item);
        if (state.index >= opts.insertAt) state.index++;
      } else if (opts && opts.front) {
        state.items.unshift(item);
        if (state.index >= 0) state.index++;
      } else {
        state.items.push(item);
      }
      saveState();
      render();
      try { if (typeof deckPreconvertLocal === 'function') deckPreconvertLocal(clean); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      try {
        if (typeof deckVinfoGet === 'function' && typeof deckVinfoFetch === 'function' && !deckVinfoGet(clean).title) {
          const p = typeof parseUrl === 'function' ? parseUrl(clean) : null;
          if (p && p.kind !== 'twitch' && p.kind !== 'kick' && p.kind !== 'youtube-channel') {
            deckVinfoFetch(clean);
          }
        }
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (!opts?.silent) {
        const msg = 'Added to Media queue: ' + itemLabel(item).slice(0, 60);
        setStatus('Added to Media queue.');
        try { if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = msg; } catch (_e) { deckDebugCatch('284-play-queue', _e); }
        try { if (typeof deckToast === 'function') deckToast(msg); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      }
      return 'added';
    }
    function addMany(entries, opts) {
      const list = Array.isArray(entries) ? entries : [];
      let added = 0;
      let pos = opts && typeof opts.insertAt === 'number' ? opts.insertAt : null;
      for (const entry of list) {
        const u = typeof entry === 'string' ? entry : entry?.url;
        const l = typeof entry === 'string' ? '' : (entry?.label || entry?.title || '');
        const r = add(u, l, { silent: true, ...(pos != null ? { insertAt: pos } : {}) });
        if (r === 'added') { added++; if (pos != null) pos++; }
      }
      if (added) {
        setStatus('Added ' + added + (added === 1 ? ' item' : ' items') + ' to Media queue.');
        try { if (typeof deckToast === 'function') deckToast('Added ' + added + (added === 1 ? ' item' : ' items') + ' to Media queue.'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      }
      return added;
    }
    function addCurrent() {
      const s = typeof slots !== 'undefined' ? slots[typeof activeSlot === 'number' ? activeSlot : 0] : null;
      if (!s || !s.url) {
        setStatus('No video loaded in the active slot.');
        return 'bad';
      }
      return add(s.url, s.title || s.label || s.url);
    }
    function remove(urlOrIdOrIdx, opts) {
      const idx = findIndex(urlOrIdOrIdx);
      if (idx < 0) return false;
      const [removed] = state.items.splice(idx, 1);
      selected.delete(removed.id);
      if (idx < state.index) state.index--;
      else if (idx === state.index) state.index = idx - 1;
      if (!state.items.length) state.index = -1;
      saveState();
      render();
      if (!opts?.silent) {
        setStatus('Removed from Media queue.');
        try { if (typeof deckToast === 'function') deckToast('Removed from Media queue: ' + itemLabel(removed).slice(0, 60)); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      }
      return true;
    }
    function removeMany(ids) {
      const set = new Set(Array.isArray(ids) ? ids : []);
      if (!set.size) return 0;
      const prevIdx = state.index;
      const curId = state.items[prevIdx]?.id;
      const removedBefore = prevIdx > 0 ? state.items.slice(0, prevIdx).filter(it => set.has(it.id)).length : 0;
      const before = state.items.length;
      state.items = state.items.filter(it => !set.has(it.id));
      const removed = before - state.items.length;
      for (const id of set) selected.delete(id);
      if (selRange) selRange.reset();
      const found = curId ? state.items.findIndex(it => it.id === curId) : -1;
      state.index = found >= 0 ? found : (prevIdx >= 0 && state.items.length ? Math.max(-1, Math.min(prevIdx - removedBefore - 1, state.items.length - 1)) : -1);
      saveState();
      render();
      if (removed) setStatus('Removed ' + removed + (removed === 1 ? ' item' : ' items') + ' from Media queue.');
      return removed;
    }
    function move(from, to) {
      if (from < 0 || from >= state.items.length || to < 0 || to >= state.items.length || from === to) return false;
      const [it] = state.items.splice(from, 1);
      state.items.splice(to, 0, it);
      if (state.index === from) state.index = to;
      else if (from < state.index && to >= state.index) state.index--;
      else if (from > state.index && to <= state.index) state.index++;
      saveState();
      render();
      return true;
    }
    function clear() {
      if (!state.items.length) return false;
      state.items = [];
      state.index = -1;
      selected.clear();
      if (selRange) selRange.reset();
      saveState();
      render();
      setStatus('Media queue cleared.');
      return true;
    }
    function play(idx, slot) {
      if (idx < 0 || idx >= state.items.length) return false;
      const item = state.items[idx];
      state.index = idx;
      saveState();
      render();
      const targetSlot = typeof slot === 'number' ? slot : (typeof activeSlot === 'number' ? activeSlot : 0);
      try {
        if (typeof loadUrl === 'function') loadUrl(item.url, targetSlot);
        if (typeof wireYouTubeEnd === 'function') wireYouTubeEnd(targetSlot);
        if (typeof deckVinfoGet === 'function' && typeof deckVinfoFetch === 'function' && !deckVinfoGet(item.url).title) {
          deckVinfoFetch(item.url);
        }
      } catch (e) {
        if (typeof deckWarn === 'function') deckWarn('284-play-queue:play', e);
      }
      setStatus('Playing #' + (idx + 1) + ': ' + itemLabel(item).slice(0, 60));
      return true;
    }
    function peekNext() {
      if (!state.items.length) return null;
      const nextIdx = state.index < 0 ? 0 : state.index + 1;
      if (nextIdx >= state.items.length) return null;
      return { index: nextIdx, item: state.items[nextIdx] };
    }
    function hasNext() { return !!peekNext(); }
    function atEnd() { return state.items.length > 0 && state.index >= state.items.length - 1; }
    function playNext(slot) {
      const nxt = peekNext();
      if (!nxt) return false;
      return play(nxt.index, slot);
    }
    function playPrev(slot) {
      if (!state.items.length || state.index <= 0) return false;
      return play(state.index - 1, slot);
    }
    function autoplayOn() { return !!state.autoplay; }
    function setAutoplay(on) {
      state.autoplay = !!on;
      saveState();
      render();
    }
    function autoRemoveWatchedOn() {
      try { const v = localStorage.getItem(AUTORM_KEY); return v == null ? true : v === '1'; } catch (_) { return true; }
    }
    function setAutoRemoveWatched(on) {
      try { localStorage.setItem(AUTORM_KEY, on ? '1' : '0'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (on) sweepWatched();
      return autoRemoveWatchedOn();
    }
    function sweepWatched() {
      if (!autoRemoveWatchedOn() || !state.items.length || typeof deckIsWatched !== 'function') return 0;
      let removed = 0;
      try {
        const snapshot = typeof deckWatchSnapshot === 'function' ? deckWatchSnapshot() : undefined;
        const held = new Set();
        if (typeof slots !== 'undefined' && Array.isArray(slots)) {
          for (let si = 0; si < slots.length; si++) {
            const isHeld = window.__deck25 && typeof window.__deck25.qAutoSlotHeld === 'function' ? window.__deck25.qAutoSlotHeld(si) : !!(slots[si] && slots[si].url);
            if (isHeld && slots[si] && slots[si].url) held.add(normUrl(slots[si].url));
          }
        }
        const curId = state.items[state.index]?.id;
        const kept = state.items.filter(it => {
          if (held.has(normUrl(it.url))) return true;
          if (deckIsWatched(it.url, snapshot)) {
            if (it && it.keepWatchedAt) {
              let lastWatched = 0;
              try {
                const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(it.url, snapshot) : null;
                const r = typeof getResume === 'function' ? getResume(it.url, snapshot) : null;
                lastWatched = Math.max((w && w.last) || 0, (r && r.ts) || 0);
              } catch (_e) {}
              if (lastWatched <= it.keepWatchedAt) return true;
            }
            removed++;
            return false;
          }
          return true;
        });
        if (!removed) return 0;
        const removedBefore = state.index >= 0 ? state.items.slice(0, state.index).filter(it => !kept.includes(it)).length : 0;
        state.items = kept;
        const ni = curId ? state.items.findIndex(it => it.id === curId) : -1;
        state.index = ni >= 0 ? ni : (state.items.length ? Math.max(-1, Math.min(state.index - removedBefore - 1, state.items.length - 1)) : -1);
        saveState();
        render();
        setStatus('Removed ' + removed + ' watched video' + (removed === 1 ? '' : 's') + ' from Media queue.');
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      return removed;
    }

    function extractDropEntries(dt) {
      const out = [];
      if (!dt) return out;
      try {
        const catRaw = dt.getData('application/x-deck-category-items');
        if (catRaw) {
          const arr = JSON.parse(catRaw);
          if (Array.isArray(arr)) {
            for (const x of arr) if (x && x.url) out.push({ url: String(x.url), label: String(x.title || x.label || '') });
          }
        }
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (!out.length) {
        const deckUrl = dt.getData('application/x-deck-url') || dt.getData('application/x-deck-queue') || dt.getData('application/x-deck-fav') || dt.getData('application/x-deck-recent');
        if (deckUrl && deckUrl.trim()) out.push({ url: deckUrl.trim(), label: '' });
      }
      if (!out.length) {
        const txt = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
        const lines = txt.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#') && /^(https?:\/\/|file:\/\/|[a-zA-Z]:[\\/])/.test(s));
        const wd = window.__deckWebDrag;
        for (const u of lines) {
          const lbl = (wd && wd.title && (wd.url === u || (typeof deckWebsiteNorm === 'function' && deckWebsiteNorm(wd.url) === deckWebsiteNorm(u)))) ? wd.title : '';
          out.push({ url: u, label: lbl });
        }
      }
      if (!out.length && dt.files && dt.files.length) {
        for (const f of dt.files) {
          const raw = f.path || (window.deck?.pathForFile ? window.deck.pathForFile(f) : '');
          if (raw) {
            const u = (typeof pathToFileUrl === 'function' && !/^(?:https?|file):/i.test(raw)) ? pathToFileUrl(raw) : raw;
            out.push({ url: u, label: f.name || raw });
          }
        }
      }
      return out;
    }

    function place(value) {
      if (!panel) return;
      const modal = panel.querySelector('.pq-modal');
      if (!modal) return;
      const rect = modal.getBoundingClientRect();
      const w = rect.width || 410, h = rect.height || 440;
      const point = typeof DeckChapterPosition !== 'undefined' && DeckChapterPosition.clamp
        ? DeckChapterPosition.clamp(value, w, h, { width: innerWidth, height: innerHeight })
        : { x: Math.max(8, Math.min(innerWidth - w - 8, Number(value?.x) || 14)), y: Math.max(8, Math.min(innerHeight - h - 8, Number(value?.y) || 60)) };
      Object.assign(panel.style, { left: point.x + 'px', top: point.y + 'px', right: 'auto', bottom: 'auto', transform: 'none' });
      return point;
    }

    function ensurePanel() {
      if (panel) return panel;
      remoteId = remoteId || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
      panel = document.createElement('div');
      panel.id = 'playQueueModal';
      panel.className = 'pq-panel';
      panel.innerHTML =
        '<div class="modal pq-modal" role="dialog" aria-label="Media queue">' +
          '<div class="pq-header">' +
            '<h2>Media queue</h2>' +
            '<p class="pq-meta"></p>' +
            '<button type="button" class="pq-min" id="playQueueMin" title="Minimize Media queue" aria-label="Minimize Media queue" data-no-action-icon="">−</button>' +
            '<button type="button" class="pq-pop-out" id="playQueuePopOut" title="Pop out Media queue — drag to another display" aria-label="Pop out Media queue" data-no-action-icon="">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7M21 3l-9 9M10 5H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>' +
            '</button>' +
            '<button type="button" class="modal-x" id="playQueueClose" title="Close Media queue" aria-label="Close Media queue">×</button>' +
            '<div class="pq-toolbar">' +
              '<input id="playQueueAddInput" type="text" aria-label="Add URL to Media queue" placeholder="Paste URL or drop videos here…">' +
              '<button type="button" id="playQueueAddBtn" title="Add URL to Media queue">Add</button>' +
            '</div>' +
            '<div class="pq-subrow">' +
              '<label class="pq-auto-row"><input type="checkbox" id="playQueueAutoplay"><span>Autoplay next in queue</span></label>' +
              '<div class="pq-sel-bar" hidden><span class="pq-sel-count"></span><button type="button" class="danger" data-pq-action="removeSelected">Remove selected</button></div>' +
            '</div>' +
          '</div>' +
          '<ol class="pq-list" aria-label="Media queue items"></ol>' +
          '<p class="pq-status" role="status" aria-live="polite"></p>' +
          '<div class="actions">' +
            '<button type="button" data-pq-action="addCurrent" title="Add active slot to Media queue">+ Current</button>' +
            '<button type="button" data-pq-action="next" title="Play next item in Media queue">Play next</button>' +
            '<button type="button" data-pq-action="clear" title="Clear Media queue">Clear</button>' +
            '<button type="button" data-pq-action="close" title="Close Media queue">Close</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(panel);

      const modal = panel.querySelector('.pq-modal');
      const header = panel.querySelector('.pq-header');
      const minBtn = panel.querySelector('#playQueueMin');
      const popBtn = panel.querySelector('#playQueuePopOut');
      const closeBtn = panel.querySelector('#playQueueClose');
      const addInput = panel.querySelector('#playQueueAddInput');
      const addBtn = panel.querySelector('#playQueueAddBtn');
      const autoCb = panel.querySelector('#playQueueAutoplay');
      const selBar = panel.querySelector('.pq-sel-bar');
      const actionsEl = panel.querySelector('.actions');

      // Drag header to reposition floating card.
      let drag = null;
      header.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.target.closest('button,input,select,a,.pq-toolbar,.pq-subrow')) return;
        event.preventDefault();
        const rect = modal.getBoundingClientRect();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
        header.setPointerCapture(event.pointerId);
        header.classList.add('pq-dragging');
      });
      header.addEventListener('pointermove', event => {
        if (drag?.id === event.pointerId) place({ x: drag.left + event.clientX - drag.x, y: drag.top + event.clientY - drag.y });
      });
      const finishDrag = () => {
        if (!drag) return;
        drag = null;
        header.classList.remove('pq-dragging');
        const rect = modal.getBoundingClientRect();
        try { localStorage.setItem(POS_KEY, JSON.stringify({ x: rect.left, y: rect.top })); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      };
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) header.addEventListener(ev, finishDrag);
      window.addEventListener('resize', () => { if (isOpen && !detached) { const r = modal.getBoundingClientRect(); place({ x: r.left, y: r.top }); } });

      // Drag-drop URLs / Library items / Favorites / local files onto the Play Queue card.
      modal.addEventListener('dragover', e => {
        if (dragRowIdx >= 0) return;
        if (e.dataTransfer) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          panel.classList.add('pq-drag-over');
        }
      });
      modal.addEventListener('dragleave', e => {
        if (!modal.contains(e.relatedTarget)) panel.classList.remove('pq-drag-over');
      });
      modal.addEventListener('drop', e => {
        panel.classList.remove('pq-drag-over');
        if (dragRowIdx >= 0) return;
        const entries = extractDropEntries(e.dataTransfer);
        if (entries.length) {
          e.preventDefault();
          e.stopPropagation();
          addMany(entries);
        }
      });

      const submitAdd = () => {
        const val = String(addInput.value || '').trim();
        if (!val) return;
        add(val);
        addInput.value = '';
      };
      addBtn.onclick = submitAdd;
      addInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitAdd(); } });
      autoCb.addEventListener('change', () => setAutoplay(autoCb.checked));
      closeBtn.onclick = () => close();
      minBtn.onclick = () => setCollapsed(!collapsed);
      header.addEventListener('dblclick', e => {
        if (e.target.closest('button,input,select,a,.pq-toolbar,.pq-subrow')) return;
        setCollapsed(!collapsed);
      });
      popBtn.hidden = !window.deck?.playQueueWindowOpen;
      popBtn.onclick = () => popOut();
      selBar.addEventListener('click', e => {
        const btn = e.target.closest('[data-pq-action="removeSelected"]');
        if (btn) removeMany([...selected]);
      });
      actionsEl.addEventListener('click', e => {
        const btn = e.target.closest('button[data-pq-action]');
        if (!btn || btn.disabled) return;
        const act = btn.dataset.pqAction;
        if (act === 'close') close();
        else if (act === 'addCurrent') addCurrent();
        else if (act === 'next') playNext();
        else if (act === 'clear') clear();
      });

      return panel;
    }

    function metaText() {
      const n = state.items.length;
      if (!n) return 'Manual queue · Empty';
      const pos = state.index >= 0 && state.index < n ? ('Playing #' + (state.index + 1) + ' of ' + n) : (n + (n === 1 ? ' item' : ' items'));
      return 'Manual queue · ' + pos;
    }

    function render() {
      updateMenuBadge();
      const validIds = new Set(state.items.map(it => it.id));
      for (const id of [...selected]) if (!validIds.has(id)) selected.delete(id);

      if (panel) {
        panel.classList.toggle('pq-has-sel', selected.size > 0);
        panel.querySelector('.pq-meta').textContent = metaText();
        panel.querySelector('#playQueueAutoplay').checked = !!state.autoplay;
        const selBar = panel.querySelector('.pq-sel-bar');
        if (selBar) {
          selBar.hidden = !selected.size;
          const cnt = selBar.querySelector('.pq-sel-count');
          if (cnt) cnt.textContent = selected.size + ' selected';
        }
        const list = panel.querySelector('.pq-list');
        const top = list.scrollTop;
        list.replaceChildren();
        if (!state.items.length) {
          const li = document.createElement('li');
          li.className = 'pq-empty';
          li.textContent = 'Media queue is empty — drop videos/links here, paste a URL above, click + Current, or right-click any video → Add to Media queue.';
          list.appendChild(li);
        } else {
          state.items.forEach((item, idx) => {
            const lbl = itemLabel(item);
            const info = itemInfo(item);
            const li = document.createElement('li');
            li.className = 'pq-row' + (idx === state.index ? ' on' : '');
            li.draggable = true;
            li.dataset.idx = String(idx);
            li.dataset.pqId = item.id;
            // Wire Deck's standard hover preview pane (#deckFloatTip) & right-click context menu.
            li.dataset.tipUrl = item.url;
            li.dataset.tipTitle = lbl;
            li.dataset.dragUrl = item.url;

            li.addEventListener('dragstart', e => {
              dragRowIdx = idx;
              li.classList.add('pq-dragging-row');
              try {
                e.dataTransfer.effectAllowed = 'copyMove';
                e.dataTransfer.setData('text/x-pq-idx', String(idx));
                e.dataTransfer.setData('application/x-deck-url', item.url);
                e.dataTransfer.setData('text/uri-list', item.url);
                e.dataTransfer.setData('text/plain', item.url);
              } catch (_e) { deckDebugCatch('284-play-queue', _e); }
            });
            li.addEventListener('dragover', e => {
              e.preventDefault();
              e.stopPropagation();
              const rect = li.getBoundingClientRect();
              const after = (e.clientY - rect.top) > rect.height / 2;
              li.classList.toggle('pq-over-before', !after);
              li.classList.toggle('pq-over-after', after);
              if (dragRowIdx < 0) panel.classList.add('pq-drag-over');
            });
            li.addEventListener('dragleave', () => {
              li.classList.remove('pq-over-before', 'pq-over-after');
            });
            li.addEventListener('drop', e => {
              const after = li.classList.contains('pq-over-after');
              li.classList.remove('pq-over-before', 'pq-over-after');
              panel.classList.remove('pq-drag-over');
              e.preventDefault();
              e.stopPropagation();
              if (dragRowIdx >= 0) {
                const from = dragRowIdx;
                dragRowIdx = -1;
                let to = after ? idx + 1 : idx;
                if (from < to) to--;
                if (from !== to) move(from, Math.max(0, Math.min(state.items.length - 1, to)));
                return;
              }
              const entries = extractDropEntries(e.dataTransfer);
              if (entries.length) addMany(entries, { insertAt: after ? idx + 1 : idx });
            });
            li.addEventListener('dragend', () => {
              dragRowIdx = -1;
              li.classList.remove('pq-dragging-row', 'pq-over-before', 'pq-over-after');
            });

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'pq-sel';
            cb.checked = selected.has(item.id);
            cb.title = 'Select item (Shift+click for range)';
            cb.setAttribute('aria-label', 'Select ' + lbl);
            cb.addEventListener('click', e => {
              e.stopPropagation();
              if (selRange) {
                selected = selRange.apply(state.items.map(x => x.id), selected, item.id, cb.checked, e.shiftKey).selected;
              } else {
                if (cb.checked) selected.add(item.id); else selected.delete(item.id);
              }
              render();
            });

            const grip = document.createElement('span');
            grip.className = 'pq-grip';
            grip.textContent = '⠿';
            grip.title = 'Drag to reorder';
            grip.setAttribute('aria-hidden', 'true');

            const num = document.createElement('span');
            num.className = 'pq-idx';
            num.textContent = String(idx + 1);

            const playBtn = document.createElement('button');
            playBtn.type = 'button';
            playBtn.className = 'pq-play';
            playBtn.dataset.tipUrl = item.url;
            playBtn.dataset.tipLabel = lbl;
            playBtn.setAttribute('aria-label', 'Play ' + lbl);
            playBtn.onclick = () => play(idx);
            if (info.thumb) {
              const img = document.createElement('img');
              img.className = 'pq-thumb';
              img.loading = 'lazy';
              img.decoding = 'async';
              img.src = info.thumb;
              img.alt = '';
              img.onerror = () => img.remove();
              playBtn.appendChild(img);
            }
            const copy = document.createElement('span');
            copy.className = 'pq-copy';
            const title = document.createElement('span');
            title.className = 'pq-title';
            title.textContent = lbl;
            const sub = document.createElement('span');
            sub.className = 'pq-sub';
            sub.textContent = info.sub;
            copy.append(title, sub);
            playBtn.appendChild(copy);

            const ctl = document.createElement('span');
            ctl.className = 'pq-ctl';
            const up = document.createElement('button');
            up.type = 'button'; up.textContent = '↑'; up.title = 'Move up'; up.setAttribute('aria-label', 'Move up'); up.disabled = idx === 0;
            up.onclick = () => move(idx, idx - 1);
            const dn = document.createElement('button');
            dn.type = 'button'; dn.textContent = '↓'; dn.title = 'Move down'; dn.setAttribute('aria-label', 'Move down'); dn.disabled = idx === state.items.length - 1;
            dn.onclick = () => move(idx, idx + 1);
            const rm = document.createElement('button');
            rm.type = 'button'; rm.textContent = '×'; rm.title = 'Remove from Media queue';
            rm.onclick = () => remove(idx);
            ctl.append(up, dn, rm);

            li.append(cb, grip, num, playBtn, ctl);
            if (info.watchedPct != null && info.watchedPct > 0) {
              const bar = document.createElement('span');
              bar.className = 'pq-row-bar' + (info.watchedDone ? ' done' : '');
              const fill = document.createElement('i');
              fill.style.width = info.watchedPct + '%';
              bar.appendChild(fill);
              li.appendChild(bar);
            }
            list.appendChild(li);
          });
        }
        list.scrollTop = top;
        const nextBtn = panel.querySelector('[data-pq-action="next"]');
        const clearBtn = panel.querySelector('[data-pq-action="clear"]');
        if (nextBtn) nextBtn.disabled = !hasNext();
        if (clearBtn) clearBtn.disabled = !state.items.length;
      }
      publish();
    }

    function publish() {
      if (!detached || !window.deck?.playQueueWindowPublish) return;
      const theme = {};
      const style = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      for (const key of ['--bg', '--bg-raised', '--bg-inset', '--line', '--text', '--text-dim', '--focus', '--focus-ink', '--font-ui', '--font-mono', '--font-scale', '--ui-scale', '--fs-10', '--fs-11', '--fs-12', '--fs-13', '--fs-14']) {
        const v = body.getPropertyValue(key).trim() || style.getPropertyValue(key).trim();
        if (v) theme[key] = v;
      }
      const snapshot = {
        token: remoteId || 'pq',
        theme,
        meta: metaText(),
        status: statusMsg,
        autoplay: !!state.autoplay,
        index: state.index,
        items: state.items.map(it => {
          const info = itemInfo(it);
          return {
            id: it.id, url: it.url, label: itemLabel(it),
            thumb: info.thumb, sub: info.sub, channel: info.channel,
            duration: info.duration, views: info.views, uploaded: info.uploaded,
            watchedPct: info.watchedPct, watchedDone: info.watchedDone, watchedText: info.watchedText
          };
        })
      };
      const sig = JSON.stringify(snapshot);
      if (sig === lastPub) return;
      lastPub = sig;
      window.deck.playQueueWindowPublish(snapshot);
    }
    try { window.addEventListener('deck-prefs', () => { if (detached) { lastPub = ''; publish(); } }); } catch (_e) { deckDebugCatch('284-play-queue', _e); }

    function setDetached(val) {
      detached = !!val;
      if (panel) {
        panel.classList.toggle('pq-detached', detached);
        panel.inert = detached;
        if (detached) panel.setAttribute('aria-hidden', 'true');
        else {
          panel.removeAttribute('aria-hidden');
          lastPub = '';
          const r = panel.querySelector('.pq-modal').getBoundingClientRect();
          place({ x: r.left, y: r.top });
        }
      }
      if (detached) { lastPub = ''; publish(); }
    }

    function setCollapsed(on) {
      collapsed = !!on;
      try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (panel) {
        panel.classList.toggle('pq-collapsed', collapsed);
        const minBtn = panel.querySelector('#playQueueMin');
        if (minBtn) {
          minBtn.textContent = collapsed ? '+' : '−';
          minBtn.title = collapsed ? 'Expand Media queue' : 'Minimize Media queue';
          minBtn.setAttribute('aria-label', minBtn.title);
          minBtn.setAttribute('aria-expanded', String(!collapsed));
        }
        if (isOpen && !detached) {
          const r = panel.querySelector('.pq-modal').getBoundingClientRect();
          place({ x: r.left, y: r.top });
        }
      }
      return collapsed;
    }

    function open() {
      ensurePanel();
      isOpen = true;
      panel.classList.add('open');
      setCollapsed(collapsed);
      render();
      try {
        const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
        if (saved) place(saved);
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (!detached && !collapsed) {
        const inp = panel.querySelector('#playQueueAddInput');
        if (inp) inp.focus({ preventScroll: true });
      }
      return true;
    }
    function close() {
      isOpen = false;
      if (panel) panel.classList.remove('open');
      if (detached) {
        detached = false;
        if (panel) { panel.classList.remove('pq-detached'); panel.inert = false; panel.removeAttribute('aria-hidden'); }
        window.deck?.playQueueWindowClose?.('close');
      }
      return true;
    }
    function toggle() { return isOpen ? close() : open(); }

    async function popOut() {
      open();
      const popBtn = panel.querySelector('#playQueuePopOut');
      if (popBtn) popBtn.disabled = true;
      setDetached(true);
      const rect = panel.querySelector('.pq-modal').getBoundingClientRect();
      try {
        const res = await window.deck.playQueueWindowOpen({ x: rect.left, y: rect.top });
        if (!res?.ok) throw Error(res?.error || 'Could not open Media queue window.');
      } catch (e) {
        setDetached(false);
        setStatus(e.message);
      } finally {
        if (popBtn) popBtn.disabled = false;
      }
    }
    function dock() { return window.deck?.playQueueWindowClose?.('dock'); }

    // Wire IPC from popped-out Play Queue window.
    window.deck?.onPlayQueueWindow?.((channel, value) => {
      if (channel === 'play-queue-window-request') {
        if (!isOpen) open();
        setDetached(true);
        lastPub = '';
        publish();
        return;
      }
      if (channel === 'play-queue-window-closed') {
        if (value?.reason === 'dock') setDetached(false);
        else { detached = false; isOpen = false; if (panel) { panel.classList.remove('open', 'pq-detached'); panel.inert = false; panel.removeAttribute('aria-hidden'); } }
        return;
      }
      if (channel === 'play-queue-window-action' && value) {
        if (value.action === 'play') play(Number(value.index));
        else if (value.action === 'next') playNext();
        else if (value.action === 'remove') remove(Number(value.index));
        else if (value.action === 'removeMany') removeMany(value.ids);
        else if (value.action === 'move') move(Number(value.from), Number(value.to));
        else if (value.action === 'clear') clear();
        else if (value.action === 'addCurrent') addCurrent();
        else if (value.action === 'addUrl') add(value.url);
        else if (value.action === 'addMany') addMany(value.items, value.insertAt != null ? { insertAt: Number(value.insertAt) } : undefined);
        else if (value.action === 'autoplay') setAutoplay(value.value);
      }
    });

    // Repaint thumbnails, titles & watched progress when video details or watch progress arrive.
    window.addEventListener('deck-media-info', () => {
      let dirty = false;
      try {
        for (const it of state.items) {
          if (typeof deckVinfoGet === 'function') {
            const t = deckVinfoGet(it.url)?.title;
            if (t && (it.label === it.url || /^https?:\/\//i.test(it.label))) { it.label = t; dirty = true; }
          }
        }
        if (dirty) saveState();
      } catch (_e) { deckDebugCatch('284-play-queue', _e); }
      if (isOpen || detached) render();
    });
    window.addEventListener('deck-watch-changed', (ev) => {
      if (!isOpen && !detached) return;
      const det = ev?.detail || {};
      if (det.all || (Array.isArray(det.urls) && det.urls.some(u => has(u)))) render();
    });
    // Sync Media queue active pointer when any surface (Library, Up Next, etc.) loads an item that is also in Media queue.
    try {
      if (typeof deckHookAfter === 'function') {
        deckHookAfter('loadUrl', '284-play-queue-sync', (r, args) => {
          try {
            const raw = args && args[0];
            if (!raw || !state.items.length) return;
            const idx = findIndex(raw);
            if (idx >= 0 && idx !== state.index) {
              state.index = idx;
              saveState();
              if (isOpen || detached) render();
            }
          } catch (_e) { deckDebugCatch('284-play-queue', _e); }
        }, { order: 800 });
      }
    } catch (_e) { deckDebugCatch('284-play-queue', _e); }
    // Sync & save independent Media queue watched-removal rule in Settings.
    const pqSyncAutoRm = () => { const cb = document.getElementById('setPlayQueueAutoRm'); if (cb) cb.checked = autoRemoveWatchedOn(); };
    const pqSaveAutoRm = () => { const cb = document.getElementById('setPlayQueueAutoRm'); if (cb) setAutoRemoveWatched(cb.checked); };
    try {
      const sbtn = document.getElementById('settingsBtn');
      if (sbtn) sbtn.addEventListener('click', () => setTimeout(pqSyncAutoRm, 90));
      const ssave = document.getElementById('settingsSave');
      if (ssave && typeof deckSettingsOnCommit === 'function') deckSettingsOnCommit(ssave, pqSaveAutoRm);
      const cb = document.getElementById('setPlayQueueAutoRm');
      if (cb) cb.addEventListener('change', pqSaveAutoRm);
      document.addEventListener('deck-prefs', () => sweepWatched());
    } catch (_e) { deckDebugCatch('284-play-queue', _e); }
    setInterval(() => { try { sweepWatched(); } catch (_e) { deckDebugCatch('284-play-queue', _e); } }, 5000);

    // Wire header menu button & Escape key.
    const openBtn = document.getElementById('playQueueOpenBtn');
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        try { document.getElementById('moreMenu')?.classList.remove('open'); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
        toggle();
      });
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isOpen && !detached && panel && panel.contains(document.activeElement)) {
        e.stopPropagation();
        close();
      }
    });
    updateMenuBadge();
    try {
      if (typeof deckPaletteExtra !== 'undefined' && Array.isArray(deckPaletteExtra)) {
        deckPaletteExtra.push(
          { label: 'Open Media queue', run: open, hay: 'play queue popup window manual next' },
          { label: 'Add current video to Media queue', run: addCurrent, hay: 'play queue add current slot' },
          { label: 'Play next in Media queue', run: () => playNext(), hay: 'play queue next skip' },
          { label: 'Pop out Media queue', run: popOut, hay: 'play queue detach separate window' }
        );
      }
    } catch (_e) { deckDebugCatch('284-play-queue', _e); }
    window.deck?.playQueueWindowStatus?.().then(res => { if (res?.open) { open(); setDetached(true); } });
    window.addEventListener('deck-cloud-sync-applied', () => {
      try { state = loadState(); render(); updateMenuBadge(); } catch (_e) { deckDebugCatch('284-play-queue', _e); }
    });

    const api = {
      open, close, toggle, isOpen: () => isOpen, popOut, dock, setCollapsed, isCollapsed: () => collapsed,
      add, addMany, addCurrent, remove, removeMany, has, move, clear,
      play, playNext, playPrev, peekNext, hasNext, atEnd,
      autoplayOn, setAutoplay, autoRemoveWatchedOn, setAutoRemoveWatched, sweepWatched,
      state: () => ({ items: state.items.slice(), index: state.index, autoplay: state.autoplay, open: isOpen, detached, collapsed, selected: [...selected] })
    };
    Object.assign(window.__deck25, {
      playQueueOpen: open,
      playQueueClose: close,
      playQueueToggle: toggle,
      playQueuePopOut: popOut,
      playQueueDock: dock,
      playQueueAdd: add,
      playQueueRemove: remove,
      playQueueHas: has,
      playQueueClear: clear,
      playQueuePlay: play,
      playQueueNext: playNext,
      playQueueState: api.state,
      pqAutoRm: (v) => v !== undefined ? setAutoRemoveWatched(v) : autoRemoveWatchedOn(),
      pqAutoSweep: sweepWatched
    });
    return api;
  })();
