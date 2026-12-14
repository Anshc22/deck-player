  // ═══ Hooks: ordered extension points ═══
  // Older parts extend a function by replacing it (`const __x = f; f = function…`),
  // so behaviour depends on file order and every wrapper sees whatever the
  // previous one did. Hookable functions instead keep one dispatcher and a
  // named, ordered list of hooks:
  //   f = deckHookable('name', f)                      — at the definition
  //   deckHook('name', 'my-id', (next, args) => …, { order })
  // A hook gets `next(args)` (the rest of the chain, ending in the original)
  // and the argument array; it returns the result. Lower order runs first
  // (outermost). Re-registering an id replaces it (no doubles on reload). A
  // hook that throws is reported once and skipped — the call still completes.
  // Legacy wrappers keep working: they wrap the dispatcher from outside.
  // __deck25.hooks() lists every chain in order.
  const DECK_HOOKS = {};
  let deckHookSeq = 0;
  let deckWrapperSeq = -1000;
  function deckWrapperOrder() { return --deckWrapperSeq; }
  function deckHookSlot(name) {
    return DECK_HOOKS[name] || (DECK_HOOKS[name] = { name, base: null, list: [], sorted: null, errors: {} });
  }
  function deckHookable(name, base) {
    const h = deckHookSlot(name);
    h.base = base;
    const disp = function() { return deckHookRun(h, this, arguments); };
    disp.__deckHook = name;
    return disp;
  }
  function deckHook(name, id, fn, opts) {
    const h = deckHookSlot(name);
    const order = opts && isFinite(opts.order) ? +opts.order : 100;
    h.list = h.list.filter(x => x.id !== id);
    h.list.push({ id: String(id), fn, order, seq: ++deckHookSeq });
    h.sorted = null;
    return () => deckUnhook(name, id);
  }
  function deckUnhook(name, id) {
    const h = DECK_HOOKS[name];
    if (!h) return false;
    const n = h.list.length;
    h.list = h.list.filter(x => x.id !== id);
    h.sorted = null;
    return h.list.length !== n;
  }
  // Collection saves notify dependent views once per synchronous mutation burst.
  const deckCollectionValues=new Map(),deckCollectionPending=new Set();
  let deckCollectionQueued=false;
  function deckCollectionChanged(scope,value){
    if(value!==undefined&&deckCollectionValues.get(scope)===value)return;
    if(value!==undefined)deckCollectionValues.set(scope,value);
    deckCollectionPending.add(scope);
    if(deckCollectionQueued)return;
    deckCollectionQueued=true;
    queueMicrotask(()=>{const scopes=[...deckCollectionPending];deckCollectionPending.clear();deckCollectionQueued=false;window.dispatchEvent(new CustomEvent('deck-collections-changed',{detail:{scopes}}));});
  }
  // Broken thumbnail/avatar images: inline onerror handlers are blocked by
  // the renderer CSP, so one capture-phase listener owns them. Images that
  // asked to be removed carry data-remove-on-error; the reveal-next variant
  // unhides its placeholder sibling. Other decorative images hide — unless
  // JS assigned its own onerror property handler, which owns the fallback
  // (retry/replace) and must not be pre-empted.
  if (typeof window.addEventListener === 'function') window.addEventListener('error', (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    if (t.hasAttribute('data-remove-on-error')) { t.remove(); return; }
    if (t.hasAttribute('data-reveal-next-on-error')) {
      t.hidden = true;
      if (t.nextElementSibling) t.nextElementSibling.hidden = false;
      return;
    }
    if (t.onerror) return;
    if (t.getAttribute('alt') === '' || /(thumb|poster|logo|avatar|art)/i.test(t.className || '')) {
      t.hidden = true;
      const w = t.closest && t.closest('.dk-home-th');
      if (w) { w.classList.remove('thumb-ready'); w.classList.add('thumb-broken'); }
    }
  }, true);
  // Home thumbnail skeletons (107): mark the wrapper ready once its image
  // actually loads so the pulse stops; broken ones stop via thumb-broken.
  if (typeof window.addEventListener === 'function') window.addEventListener('load', (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    const w = t.closest && t.closest('.dk-home-th');
    if (w) { w.classList.remove('thumb-broken'); w.classList.add('thumb-ready'); }
  }, true);
  // Common shapes.
  function deckHookAfter(name, id, fn, opts) { return deckHook(name, id, function(next, args) { const r = next(args); const o = fn.call(this, r, args); return o === undefined ? r : o; }, opts); }
  function deckHookBefore(name, id, fn, opts) { return deckHook(name, id, function(next, args) { const a = fn.call(this, args); return next(Array.isArray(a) ? a : args); }, opts); }
  function deckHookRun(h, self, args) {
    if (!h.sorted) h.sorted = h.list.slice().sort((a, b) => a.order - b.order || a.seq - b.seq);
    const list = h.sorted;
    const base = h.base;
    const step = (i, a) => {
      if (i >= list.length) return base ? base.apply(self, a) : undefined;
      const it = list[i];
      let called = false;
      const next = (na) => { called = true; return step(i + 1, Array.isArray(na) ? na : a); };
      try { return it.fn.call(self, next, a); }
      catch (e) {
        if (!h.errors[it.id]) { h.errors[it.id] = String((e && e.message) || e).slice(0, 160); try { console.warn('[deck hook] ' + h.name + ' › ' + it.id + ' failed:', e); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('01a-hooks:56', e2); } }
        // Skip the broken hook; if it had already run the rest, don't run it twice.
        if (called) throw e;
        return step(i + 1, a);
      }
    };
    return step(0, Array.from(args));
  }
  try {
    window.__deck25 = Object.assign(window.__deck25 || {}, {
      hooks: () => { const o = {}; Object.keys(DECK_HOOKS).forEach((k) => { const h = DECK_HOOKS[k]; o[k] = { hookable: !!h.base, chain: (h.sorted || h.list.slice().sort((a, b) => a.order - b.order || a.seq - b.seq)).map(x => x.id + '@' + x.order), errors: Object.assign({}, h.errors) }; }); return o; },
      hookTest: (name) => { const f = deckHookable('__test_' + name, (x) => 'base:' + x); return f; },
      hookAdd: (name, id, order, tag) => deckHook(name, id, (next, a) => tag + '(' + next(a) + ')', { order }) && true,
      hookThrow: (name, id, order) => deckHook(name, id, () => { throw new Error('boom'); }, { order }) && true,
      hookRemove: (name, id) => deckUnhook(name, id)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('01a-hooks:72', e); }

  // ═══ One page-wide MutationObserver ═══
  // Parts used to attach their own observer to document.body (subtree): every
  // DOM change — each chat line, each queue repaint — woke all of them and
  // built a record list per observer. They now subscribe here instead:
  //   const sub = deckBodyObserve(fn, { attributes: ['class'], subtree: false })
  //   sub.disconnect()
  // fn(records) receives only the records it asked for: childList always
  // (unless childList: false), attribute records filtered by name, and with
  // subtree: false only changes to body's own children. A subscriber that
  // throws is reported once and the others still run.
  const DECK_BODY_SUBS = [];
  let deckBodyMO = null, deckBodyKey = null;
  function deckBodyDispatch(records) {
    if (!records || !records.length || !DECK_BODY_SUBS.length) return;
    let hasChild = false, hasTopChild = false, hasAttr = false;
    let attrNames = null;
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r.type === 'childList') { hasChild = true; if (r.target === document.body) hasTopChild = true; }
      else { hasAttr = true; if (!attrNames) attrNames = new Set(); attrNames.add(r.attributeName); }
    }
    const allChild = hasChild && !hasAttr;
    for (const sub of DECK_BODY_SUBS.slice()) {
      if (!sub.live) continue;
      const wantChild = sub.childList && (sub.top ? hasTopChild : hasChild);
      let wantAttr = false;
      if (hasAttr && sub.attrs) {
        for (const a of attrNames) { if (sub.attrs.has(a)) { wantAttr = true; break; } }
      }
      if (!wantChild && !wantAttr) continue;
      let mine;
      if (allChild && !sub.top) {
        mine = records;
      } else {
        mine = [];
        for (let i = 0; i < records.length; i++) {
          const r = records[i];
          if (sub.top && r.target !== document.body) continue;
          if (r.type === 'childList') { if (sub.childList) mine.push(r); }
          else if (sub.attrs && sub.attrs.has(r.attributeName)) mine.push(r);
        }
        if (!mine.length) continue;
      }
      try { sub.fn(mine); }
      catch (e) { if (!sub.failed) { sub.failed = true; try { console.warn('[deck body observer] subscriber failed:', e); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('01a-hooks:96', e2); } } }
    }
  }
  function deckBodyArm() {
    const names = new Set();
    DECK_BODY_SUBS.forEach((s) => { if (s.attrs) s.attrs.forEach(a => names.add(a)); });
    const key = DECK_BODY_SUBS.length ? Array.from(names).sort().join(',') : null;
    if (key === deckBodyKey) return;
    if (deckBodyMO) { const pending = deckBodyMO.takeRecords(); deckBodyMO.disconnect(); if (pending.length) deckBodyDispatch(pending); }
    deckBodyKey = key;
    if (key === null || !document.body) { deckBodyMO = null; return; }
    if (!deckBodyMO) deckBodyMO = new MutationObserver(deckBodyDispatch);
    const opts = { childList: true, subtree: true };
    if (names.size) { opts.attributes = true; opts.attributeFilter = Array.from(names); }
    deckBodyMO.observe(document.body, opts);
  }
  function deckBodyObserve(fn, opts) {
    const o = opts || {};
    const sub = { fn, live: true, failed: false, childList: o.childList !== false, top: o.subtree === false, attrs: Array.isArray(o.attributes) && o.attributes.length ? new Set(o.attributes) : null };
    DECK_BODY_SUBS.push(sub);
    deckBodyArm();
    return { disconnect() { if (!sub.live) return; sub.live = false; const k = DECK_BODY_SUBS.indexOf(sub); if (k >= 0) DECK_BODY_SUBS.splice(k, 1); deckBodyArm(); } };
  }
  try { window.__deck25 = Object.assign(window.__deck25 || {}, { bodyObservers: () => ({ subscribers: DECK_BODY_SUBS.length, attributes: deckBodyKey }) }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01a-hooks:119', e); }

  // ═══ Timers that pause while the window is minimized or hidden ═══
  // deckEvery(ms, fn) = setInterval for UI painting. While the main window is
  // minimized or hidden (the main process's deck-bg-state; occlusion does not
  // count) a tick does nothing; on restore each skipped timer runs once so the
  // UI is current. Playback, audio, watchdog and live polling keep plain
  // setInterval: Deck works in the background on purpose. Returns a cancellation function. Secondary windows never get the hidden state.
  function deckAttr(el,name,value) {
    const text=String(value);if(el.getAttribute(name)!==text)el.setAttribute(name,text);
  }
  let deckAppHidden = false;
  const DECK_EVERY = [];
  let deckEveryTimer = null;
  function deckEveryArm() {
    clearTimeout(deckEveryTimer); deckEveryTimer = null;
    if (deckAppHidden || document.hidden || !DECK_EVERY.length) return;
    let due = Infinity; for (const t of DECK_EVERY) if (t.next < due) due = t.next;
    deckEveryTimer = setTimeout(deckEveryTick, Math.max(16, due - Date.now()));
  }
  function deckEveryTick() {
    deckEveryTimer = null;
    if (deckAppHidden || document.hidden) return;
    const now = Date.now();
    for (const t of DECK_EVERY.slice()) {
      if (t.next > now) continue;
      t.next = now + t.ms; t.missed = false;
      try { if (!t.when || t.when()) t.fn(); } catch (e) { deckWarn('visual-timer', e); }
    }
    deckEveryArm();
  }
  function deckEvery(ms, fn, opts) {
    const t = { fn, ms: Math.max(16, ms), next: Date.now() + Math.max(16, ms), missed: false, when: opts && opts.when };
    DECK_EVERY.push(t); deckEveryArm();
    return () => { const i = DECK_EVERY.indexOf(t); if (i >= 0) DECK_EVERY.splice(i, 1); deckEveryArm(); };
  }
  function deckEveryHidden(hidden) {
    if (deckAppHidden === !!hidden) return deckAppHidden;
    deckAppHidden = !!hidden;
    if (deckAppHidden) DECK_EVERY.forEach(t => { t.missed = true; });
    else { const now = Date.now(); DECK_EVERY.forEach((t, i) => { t.next = now + Math.floor(i / 8) * 100; }); deckEveryArm(); }
    deckEveryArm(); return deckAppHidden;
  }
  try { if (window.deck && window.deck.onBgState) window.deck.onBgState(d => deckEveryHidden(d && d.hidden)); } catch (e) { deckWarn('visual-timer.background', e); }
  // Detached panels receive Chromium visibility changes rather than the main
  // window's native background message. Resume overdue painters once on reveal.
  document.addEventListener('visibilitychange',deckEveryArm);
  Object.assign(window.__deck25 || (window.__deck25 = {}), {
    everyTimers: () => ({ count: DECK_EVERY.length, hidden: deckAppHidden, missed: DECK_EVERY.filter(t => t.missed).length, scheduled: deckEveryTimer !== null }),
    everyHidden: deckEveryHidden, everyAdd: deckEvery
  });
