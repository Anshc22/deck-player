  // ═══ Per-slot play history: back / forward ═══
  // Every slot keeps the list of items it has played, like a browser tab.
  // Back reloads the item before the current one, Forward moves through the
  // entries again, and a brand-new load drops the forward entries. History
  // lives on the slot object, so swaps, moves, close/undo and session restore
  // carry it with the stream. Private slots and website/document loads leave
  // no trace.
  const DECK_HIST_MAX = 30;
  let deckHistNav = null;   // { i, url, pos } while a back/forward load runs
  // Closing a slot throws the slot object away, which used to throw the trail
  // with it: open a stream, close the slot, open another one and Back had
  // nowhere to go. The last trail per slot survives the close here, so the
  // next item loaded in that slot can still step back to what was closed.
  const deckHistStash = {};

  function deckHistCanon(url) {
    try { return typeof deckCanonUrl === 'function' ? deckCanonUrl(url) : String(url || ''); }
    catch (e) { return String(url || ''); }
  }
  function deckHistClean(list) {
    const out = [];
    if (!Array.isArray(list)) return out;
    const src = list.length > 400 ? list.slice(list.length - 400) : list;
    for (let k = 0; k < src.length; k++) {
      const e = src[k];
      if (!e || typeof e.u !== 'string') continue;
      const u = e.u.trim();
      if (!u) continue;
      out.push({
        u: u,
        l: typeof e.l === 'string' ? e.l.slice(0, 160) : '',
        k: typeof e.k === 'string' ? e.k.slice(0, 20) : ''
      });
    }
    return out;
  }
  // Oldest entries fall off the front; the position follows the same shift so
  // a restored or hand-edited list never points at the wrong item.
  function deckHistTrim(hist, pos) {
    if (hist.length <= DECK_HIST_MAX) return { hist: hist, pos: pos };
    const drop = hist.length - DECK_HIST_MAX;
    return { hist: hist.slice(drop), pos: Math.max(0, pos - drop) };
  }
  function deckSlotHistLabel(entry) {
    if (!entry) return '';
    if (entry.l) return entry.l;
    try {
      const p = parseUrl(entry.u);
      if (p && p.label) return p.label;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:42', e); }
    const tail = String(entry.u).split(/[\\/]/).filter(Boolean).pop() || entry.u;
    return tail.slice(0, 60);
  }
  // pos === hist.length means the current item is not in the list yet, so Back
  // still reaches the last played item.
  function deckHistState(i) {
    const s = slots[i];
    if (!s) return { hist: [], pos: 0, cur: -1 };
    const hist = Array.isArray(s.hist) ? s.hist : [];
    let pos = Number.isInteger(s.hpos) ? s.hpos : hist.length;
    if (pos < 0) pos = 0;
    if (pos > hist.length) pos = hist.length;
    const cur = pos < hist.length && hist[pos] && deckHistCanon(hist[pos].u) === deckHistCanon(s.url) ? pos : -1;
    return { hist: hist, pos: pos, cur: cur };
  }
  function deckHistSkip(s) {
    if (!s) return true;
    if (s.private) return true;
    return s.kind === 'website' || s.kind === 'document';
  }
  // Runs after the slot object has been rebuilt: carry the previous list (or
  // the session-restored one), honour a pending back/forward target, and push
  // a fresh entry only for a genuinely new load.
  function deckHistAdopt(i, before, pending) {
    const s = slots[i];
    if (!s || deckHistSkip(s)) return;
    const prev = before && before[i] && !deckHistSkip(before[i]) ? before[i] : null;
    let hist = [];
    let pos = 0;
    if (pending && (Array.isArray(pending.hist) || Number.isInteger(pending.hpos))) {
      hist = deckHistClean(pending.hist);
      pos = Number.isInteger(pending.hpos) ? pending.hpos : hist.length;
    } else if (prev && Array.isArray(prev.hist)) {
      hist = deckHistClean(prev.hist);
      pos = Number.isInteger(prev.hpos) ? prev.hpos : hist.length;
    } else if (!prev) {
      const stash = deckHistStash[i];
      if (stash && Array.isArray(stash.hist) && stash.hist.length) {
        hist = deckHistClean(stash.hist);
        pos = Number.isInteger(stash.hpos) ? stash.hpos : hist.length;
      }
    }
    if (pos < 0) pos = 0;
    if (pos > hist.length) pos = hist.length;
    const beforeTrim = hist.length;
    const trimmed = deckHistTrim(hist, pos);
    hist = trimmed.hist;
    pos = trimmed.pos;
    const drop = beforeTrim - hist.length;
    // A back/forward load keeps its marker until the step settles, so a slow
    // resolver cannot turn the same jump into a new history entry.
    const nav = deckHistNav;
    const navPos = nav ? nav.pos - drop : -1;
    if (nav && nav.i === i && navPos >= 0 && navPos < hist.length && hist[navPos] &&
        deckHistCanon(nav.url) === deckHistCanon(s.url) && deckHistCanon(hist[navPos].u) === deckHistCanon(s.url)) {
      s.hist = hist;
      s.hpos = navPos;
      return;
    }
    const here = pos < hist.length && hist[pos] ? deckHistCanon(hist[pos].u) : '';
    if (here && here === deckHistCanon(s.url)) {
      s.hist = hist;
      s.hpos = pos;
      return;
    }
    hist = hist.slice(0, pos + 1);
    hist.push({ u: s.url, l: String(s.label || '').slice(0, 160), k: String(s.kind || '').slice(0, 20) });
    if (hist.length > DECK_HIST_MAX) hist = hist.slice(hist.length - DECK_HIST_MAX);
    s.hist = hist;
    s.hpos = hist.length - 1;
  }
  function deckHistTarget(i, dir) {
    const st = deckHistState(i);
    const target = dir < 0 ? st.pos - 1 : st.pos + 1;
    return { st: st, target: target >= 0 && target < st.hist.length ? target : -1 };
  }
  function deckSlotHistoryStep(i, dir) {
    const s = slots[i];
    if (!s) return false;
    const t = deckHistTarget(i, dir < 0 ? -1 : 1);
    if (t.target < 0) return false;
    const entry = t.st.hist[t.target];
    if (!entry || !entry.u) return false;
    const nav = { i: i, url: entry.u, pos: t.target };
    deckHistNav = nav;
    // Loads can be synchronous (files, direct embeds) or asynchronous (a Kick
    // VOD resolves its stream first), so confirm the landing only once the
    // load settles; the nav marker is consumed by deckHistAdopt either way.
    const settle = () => {
      const ok = !!(slots[i] && deckHistCanon(slots[i].url) === deckHistCanon(entry.u));
      if (deckHistNav === nav) deckHistNav = null;
      if (!ok) {
        deckSlotHistoryPaint();
        return false;
      }
      try { errorLine.textContent = (dir < 0 ? 'Back to ' : 'Forward to ') + deckSlotHistLabel(entry) + ' — slot ' + (i + 1) + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:114', e); }
      deckSlotHistoryPaint();
      return true;
    };
    const fail = () => {
      if (deckHistNav === nav) deckHistNav = null;
      deckSlotHistoryPaint();
      return false;
    };
    let out;
    try { out = loadUrl(entry.u, i); } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('232-slot-history:111', e);
      return fail();
    }
    if (out && typeof out.then === 'function') return out.then(settle, fail);
    return settle();
  }
  function deckHistButton(i, dir) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'slot-hist-btn ' + (dir < 0 ? 'slot-hist-prev' : 'slot-hist-next');
    b.setAttribute('data-slot', String(i));
    b.setAttribute('data-hist', dir < 0 ? 'prev' : 'next');
    b.innerHTML = typeof deckIcon === 'function' ? deckIcon(dir < 0 ? 'back' : 'forward') : (dir < 0 ? '‹' : '›');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      deckSlotHistoryStep(i, dir);
    });
    return b;
  }
  function deckSlotHistoryPaint() {
    try {
      // Bars are rebuilt with the layout; put the buttons back before
      // measuring so they never silently disappear on a grid change.
      if (!document.querySelector('.slot-controls .slot-hist-btn')) deckSlotHistoryInstall();
      const list = document.querySelectorAll('.slot-controls .slot-hist-btn');
      if (!list.length) return;
      list.forEach((b) => {
        const i = Number(b.getAttribute('data-slot'));
        const dir = b.getAttribute('data-hist') === 'prev' ? -1 : 1;
        const s = slots[i];
        const t = deckHistTarget(i, dir);
        const ok = !!s && t.target >= 0;
        if (b.disabled !== !ok) b.disabled = !ok;
        const entry = ok ? t.st.hist[t.target] : null;
        const combo = dir < 0 ? 'Alt+Shift+←' : 'Alt+Shift+→';
        const title = !s ? 'Load a stream first'
          : ok ? (dir < 0 ? 'Back to ' : 'Forward to ') + deckSlotHistLabel(entry) + ' (' + combo + ')'
          : (dir < 0 ? 'No earlier video in this slot' : 'No newer video in this slot');
        const titleAttr = b.hasAttribute('data-orig-title') ? 'data-orig-title' : 'title';
        if (b.getAttribute(titleAttr) !== title) b.setAttribute(titleAttr,title);
        if (entry && ok) {
          const changed=b.dataset.tipUrl!==entry.u||b.dataset.tipHint!==title||b.dataset.tipLabel!==deckSlotHistLabel(entry);
          if (b.dataset.tipUrl !== entry.u) b.dataset.tipUrl = entry.u;
          if (b.dataset.tipHint !== title) b.dataset.tipHint = title;
          const name = deckSlotHistLabel(entry);
          if (b.dataset.tipLabel !== name) b.dataset.tipLabel = name;
          if(changed&&b.matches(':hover,:focus'))window.dispatchEvent(new CustomEvent('deck-tooltip-refresh',{detail:{urls:[entry.u]}}));
        } else {
          ['data-tip-url','data-tip-hint','data-tip-label','data-orig-title'].forEach(a=>b.removeAttribute(a));if(b.title!==title)b.title=title;
        }
        const label = (dir < 0 ? 'Previous' : 'Next') + ' video in slot ' + (i + 1);
        if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
        // Empty slots keep their bar compact; the buttons come back with a stream.
        // Website slots have their own in-page back/forward, so skip those.
        const hide = !s || s.kind === 'website' || s.kind === 'document';
        if (b.hidden !== hide) b.hidden = hide;
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:160', e); }
  }
  function deckSlotHistoryInstall() {
    try {
      frames.forEach((f, i) => {
        if (!f) return;
        const bar = f.querySelector('.slot-controls');
        if (!bar) return;
        const anchor = bar.querySelector('.slot-more-btn');
        if (!bar.querySelector('.slot-hist-prev')) bar.insertBefore(deckHistButton(i, -1), anchor || null);
        if (!bar.querySelector('.slot-hist-next')) bar.insertBefore(deckHistButton(i, 1), anchor || null);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:174', e); }
  }
  try { deckSlotHistoryInstall(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:177', e); }
  // Closing a slot drops the slot object; keep its trail for the next item
  // loaded in the same slot. Wrappers added later (session state, loading
  // overlay) call through this one, so the stash is captured first.
  try {
    if (typeof closeSlot === 'function') {
      const deckHistClose = closeSlot;
      closeSlot = function (i) {
        try {
          const s = slots[i];
          if (s && !deckHistSkip(s) && Array.isArray(s.hist) && s.hist.length) {
            deckHistStash[i] = {
              hist: deckHistClean(s.hist),
              hpos: Number.isInteger(s.hpos) ? s.hpos : s.hist.length - 1
            };
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:188', e); }
        return deckHistClose.apply(this, arguments);
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:192', e); }
  // Every load path ends here (queue, favorites, rules, autoplay, restore).
  try {
    deckHook('loadUrl', '232-slot-history-record', function (next, args) {
      const before = slots.slice();
      let pending = null;
      try {
        // Restore is the only path that seeds history through pending flags
        // (normal loads may carry unrelated per-item flags here).
        const target = Math.max(0, Math.min(MAX_SLOTS - 1, Number.isFinite(args[1]) ? Math.trunc(args[1]) : activeSlot));
        pending = pendingSlotFlagsMap[target] || null;
      } catch (e) { pending = null; }
      // Record once the slot object exists. Some resolvers finish their work
      // after an await, so run the same pass again when the load settles; the
      // result is identical for the slot object the sync pass already saw.
      const record = () => {
        try {
          let index = -1, newest = -1;
          for (let i = 0; i < MAX_SLOTS; i++) {
            const s = slots[i];
            if (!s || s === before[i]) continue;
            const at = Number(s.touchedAt) || 0;
            if (at >= newest) { newest = at; index = i; }
          }
          if (index >= 0) deckHistAdopt(index, before, pending);
          deckSlotHistoryPaint();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:199', e); }
      };
      const result = next(args);
      record();
      if (result && typeof result.then === 'function') {
        result.then(record, () => { try { deckSlotHistoryPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:212', e); } });
      }
      return result;
    }, { order: 90 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:203', e); }
  // Repaint after every chrome refresh: loads, closes, undo, swaps and moves.
  try {
    const deckHistChrome = updateSlotChrome;
    updateSlotChrome = function () { if(!DeckPanelRuntime.owns('players'))return;
      const result = deckHistChrome.apply(this, arguments);
      deckSlotHistoryPaint();
      return result;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:212', e); }
  // Going private drops the visible trail at once; later loads stay unrecorded.
  try {
    if (typeof lfPrivateSet === 'function') {
      const deckHistPrivate = lfPrivateSet;
      lfPrivateSet = function (i, on) {
        const result = deckHistPrivate.apply(this, arguments);
        try {
          if (on && slots[i]) { delete slots[i].hist; delete slots[i].hpos; }
          deckSlotHistoryPaint();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:223', e); }
        return result;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:228', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      slotHistory: (i) => {
        const st = deckHistState(i);
        return {
          hist: st.hist.map(e => ({ u: e.u, l: e.l, k: e.k })),
          pos: st.pos,
          cur: st.cur,
          prev: st.pos - 1 >= 0 && st.pos - 1 < st.hist.length ? st.pos - 1 : -1,
          next: st.pos + 1 >= 0 && st.pos + 1 < st.hist.length ? st.pos + 1 : -1
        };
      },
      slotHistStep: (i, dir) => deckSlotHistoryStep(i, dir),
      slotHistPaint: () => deckSlotHistoryPaint()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('232-slot-history:230', e); }
  deckSlotHistoryPaint();
