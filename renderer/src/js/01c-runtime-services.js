  // Shared services for recoverable errors, batched preferences and scripts.
  const DECK_WARNINGS = new Map();
  // Parts share one closure and run in order, so code in an early part that
  // touches a later part's const/let throws "before initialization" while the
  // app is still starting. Those renders repaint once startup ends
  // (211-audit-fixes); counting them only buried real warnings.
  let deckBootDone = false;
  function deckWarn(tag, error) {
    try {
      if (deckSettingsCommitErrors) deckSettingsCommitErrors.push(error instanceof Error ? error : new Error(String(error)));
      if (!deckBootDone && /before initialization/.test(String(error && error.message || error))) return;
      const now = Date.now(), key = String(tag).slice(0, 120);
      let row = DECK_WARNINGS.get(key);
      if (!row) {
        if (DECK_WARNINGS.size >= 200) DECK_WARNINGS.delete(DECK_WARNINGS.keys().next().value);
        row = { tag: key, count: 0, first: now, last: now, printed: 0, message: '' };
        DECK_WARNINGS.set(key, row);
      }
      row.count++; row.last = now;
      row.message = String(error && error.message || error || 'Unknown error').slice(0, 240);
      if (!row.printed || now - row.printed >= 30000) {
        row.printed = now;
        console.warn('[Deck] ' + key + ': ' + row.message);
      }
    } catch (_) { /* Diagnostics must never break a fallback. */ }
  }
  function deckDebugCatch(tag, error) {
    try {
      if (window.__deckDebugCatches || (typeof localStorage !== 'undefined' && localStorage.getItem('deck_debug_catches') === '1')) {
        deckWarn(tag, error);
      }
    } catch (_) {}
  }
  const DECK_PREFS_PENDING = new Map();
  const DECK_PREFS_CACHE = new Map();
  const DECK_JSON_CACHE = new Map();
  const DECK_STORE_REV = new Map();
  let __deckStoreGlobalRev = 0;
  function deckStoreRev(key) { return (DECK_STORE_REV.get(String(key)) || 0) + ':' + __deckStoreGlobalRev; }
  function deckStoreBump(key) { const sk = String(key); DECK_STORE_REV.set(sk, (DECK_STORE_REV.get(sk) || 0) + 1); }
  let __deckParseUrlGen = 0;
  function deckParseUrlInvalidate() { __deckParseUrlGen++; }
  function deckJsonCacheGet(key, parser) {
    const sk = String(key);
    if (DECK_JSON_CACHE.has(sk)) return DECK_JSON_CACHE.get(sk);
    let val;
    try {
      const raw = localStorage.getItem(sk);
      val = parser ? parser(raw) : (raw ? JSON.parse(raw) : null);
    } catch (_) {
      val = parser ? parser(null) : null;
    }
    if (DECK_JSON_CACHE.size >= 48) DECK_JSON_CACHE.delete(DECK_JSON_CACHE.keys().next().value);
    DECK_JSON_CACHE.set(sk, val);
    return val;
  }
  const DECK_PREFS_CACHE_MAX = 160;
  const DECK_PREFS_CACHE_VAL_MAX = 4096;
  function deckPrefCachePut(key, value) {
    if (value != null && typeof value === 'string' && value.length > DECK_PREFS_CACHE_VAL_MAX) {
      DECK_PREFS_CACHE.delete(key);
      return;
    }
    if (DECK_PREFS_CACHE.has(key)) DECK_PREFS_CACHE.delete(key);
    else if (DECK_PREFS_CACHE.size >= DECK_PREFS_CACHE_MAX) DECK_PREFS_CACHE.delete(DECK_PREFS_CACHE.keys().next().value);
    DECK_PREFS_CACHE.set(key, value === undefined ? null : value);
  }
  const DECK_EVICTABLE_CACHE_RE = /^deck_(ai_cache|embed_cache|vinfo_v\d+|ryd_|vod_cache|feed_cache|search_cache|story_|preview_|thumb|chat_log|chat_cache|net_log|net_hist|transcript_cache|chapters_cache|last_live|live_cache)/i;
  function deckIsQuotaError(err) {
    if (!err) return false;
    return err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014 || /quota/i.test(String(err.message || ''));
  }
  function deckStoreEvict(storage, origRem, skipKey) {
    try {
      const candidates = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key || key === skipKey || !DECK_EVICTABLE_CACHE_RE.test(key)) continue;
        const val = storage.getItem(key) || '';
        candidates.push({ key, size: val.length });
      }
      candidates.sort((a, b) => b.size - a.size);
      const evicted = [];
      for (const c of candidates.slice(0, 8)) {
        origRem.call(storage, c.key);
        DECK_PREFS_CACHE.delete(c.key);
        DECK_PREFS_PENDING.delete(c.key);
        DECK_JSON_CACHE.delete(c.key);
        deckStoreBump(c.key);
        evicted.push(c.key);
      }
      return evicted.length;
    } catch (_) { return 0; }
  }
  let __deckOrigSetItem = null;
  let __deckPrefsFlushing = false;
  if (typeof Storage !== 'undefined' && Storage.prototype && !Storage.prototype.__deckPrefCacheWired) {
    Storage.prototype.__deckPrefCacheWired = true;
    const __origSet = Storage.prototype.setItem;
    const __origRem = Storage.prototype.removeItem;
    const __origClr = Storage.prototype.clear;
    __deckOrigSetItem = __origSet;
    Storage.prototype.setItem = function(k, v) {
      const sk = String(k), sv = String(v);
      try {
        const r = __origSet.call(this, sk, sv);
        if (this === localStorage) {
          if (!__deckPrefsFlushing) DECK_PREFS_PENDING.delete(sk);
          DECK_JSON_CACHE.delete(sk);
          deckStoreBump(sk);
          if (sk === 'deck_chan_names_v1' || sk === 'deck_websites_v1') __deckParseUrlGen++;
          deckPrefCachePut(sk, sv);
        }
        return r;
      } catch (err) {
        if (this === localStorage && deckIsQuotaError(err)) {
          let lastErr = err;
          for (let pass = 0; pass < 3; pass++) {
            if (deckStoreEvict(this, __origRem, sk) <= 0) break;
            try {
              const r = __origSet.call(this, sk, sv);
              if (!__deckPrefsFlushing) DECK_PREFS_PENDING.delete(sk);
              DECK_JSON_CACHE.delete(sk);
              deckStoreBump(sk);
              if (sk === 'deck_chan_names_v1' || sk === 'deck_websites_v1') __deckParseUrlGen++;
              deckPrefCachePut(sk, sv);
              return r;
            } catch (err2) {
              lastErr = err2;
              if (!deckIsQuotaError(err2)) throw err2;
            }
          }
          deckWarn('storage.quota', lastErr);
          throw lastErr;
        }
        throw err;
      }
    };
    Storage.prototype.removeItem = function(k) {
      const r = __origRem.call(this, k);
        if (this === localStorage) {
          const sk = String(k);
          DECK_PREFS_CACHE.delete(sk);
          DECK_JSON_CACHE.delete(sk);
          deckStoreBump(sk);
          if (sk === 'deck_chan_names_v1' || sk === 'deck_websites_v1') __deckParseUrlGen++;
          if (!__deckPrefsFlushing) DECK_PREFS_PENDING.delete(sk);
        }
      return r;
    };
    Storage.prototype.clear = function() {
      const r = __origClr.call(this);
      if (this === localStorage) {
        DECK_PREFS_CACHE.clear();
        DECK_JSON_CACHE.clear();
        __deckStoreGlobalRev++;
        __deckParseUrlGen++;
        if (!__deckPrefsFlushing) DECK_PREFS_PENDING.clear();
      }
      return r;
    };
  }
  function deckStoreSet(key, value) {
    try {
      localStorage.setItem(String(key), String(value));
      return localStorage.getItem(String(key)) === String(value);
    } catch (e) {
      deckWarn('storage.set', e);
      return false;
    }
  }
  const DECK_ACTIONS_SORT_KEY = 'deck_actions_sort_az';
  function deckActionsSortAz() {
    try { return deckPrefGet(DECK_ACTIONS_SORT_KEY) === '1'; } catch (_) { return false; }
  }
  function deckActionsSortAzSet(on) {
    const next = !!on;
    try { deckStoreSet(DECK_ACTIONS_SORT_KEY, next ? '1' : '0'); } catch (_) {}
    try { window.dispatchEvent(new CustomEvent('deck-actions-sort-changed', { detail: { az: next } })); } catch (_) {}
    return next;
  }
  function deckPlainChromeUa() {
    const base = String((typeof navigator !== 'undefined' && navigator.userAgent) || '')
      .replace(/\s*Electron\/[^\s]+/gi, '')
      .replace(/\s*(?:deck-player|Deck)\/[^\s]+/gi, '')
      .replace(/\(Windows NT 10\.0\)/, '(Windows NT 10.0; Win64; x64)')
      .replace(/\s+/g, ' ').trim();
    return /Chrome\/\d+/i.test(base) ? base : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';
  }
  function deckUrlIconEl(url, opts) {
    const full = String(url || '').trim();
    if (!full) return null;
    const o = opts || {};
    const disp = o.displayUrl || (typeof deckWebsiteDisplayUrl === 'function' ? deckWebsiteDisplayUrl(full, 120) : full);
    const asSpan = o.tag === 'span';
    const el = document.createElement(asSpan ? 'span' : 'button');
    if (asSpan) {
      el.setAttribute('role', 'button');
      el.tabIndex = -1;
    } else {
      el.type = 'button';
    }
    el.className = 'dk-url-ic' + (o.cls ? ' ' + o.cls : '');
    el.dataset.url = full;
    el.dataset.displayUrl = disp;
    const allowCopy = o.copy !== false;
    el.dataset.tipRaw = '1';
    el.dataset.tip = full;
    if (allowCopy) el.dataset.tipFoot = 'Click to copy link';
    el.setAttribute('aria-label', 'Link: ' + disp + (allowCopy ? ' (click to copy)' : ''));
    el.innerHTML = typeof deckIcon === 'function' ? deckIcon('link') : '🔗';
    el.addEventListener('mousedown', (ev) => {
      ev.stopPropagation();
      if (asSpan) ev.preventDefault();
    });
    if (allowCopy) {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const showCopied = (ok) => {
          if (ok) {
            el.classList.add('copied');
            clearTimeout(el._cpT);
            el._cpT = setTimeout(() => el.classList.remove('copied'), 900);
          }
          try {
            const line = document.getElementById('errorLine');
            if (line) line.textContent = ok ? 'Link copied.' : 'Could not copy link.';
          } catch (_) {}
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(full).then(() => showCopied(true)).catch(() => {
              if (window.deck && typeof window.deck.copyText === 'function') { window.deck.copyText(full); showCopied(true); }
              else showCopied(false);
            });
            return;
          }
          if (window.deck && typeof window.deck.copyText === 'function') { window.deck.copyText(full); showCopied(true); return; }
          showCopied(false);
        } catch (err) { deckWarn('url-icon.copy', err); showCopied(false); }
      });
    }
    return el;
  }
  if (typeof window !== 'undefined') {
    window.deckStoreSet = deckStoreSet;
    window.deckActionsSortAz = deckActionsSortAz;
    window.deckActionsSortAzSet = deckActionsSortAzSet;
    window.deckPlainChromeUa = deckPlainChromeUa;
    window.deckDebugCatch = deckDebugCatch;
    window.deckUrlIconEl = deckUrlIconEl;
  }
  let deckPrefsTimer = null;
  function deckPrefsFlush() {
    clearTimeout(deckPrefsTimer); deckPrefsTimer = null;
    for (const [key, value] of DECK_PREFS_PENDING) {
      try { localStorage.setItem(key, value); DECK_PREFS_PENDING.delete(key); }
      catch (e) { deckWarn('preferences.save', e); }
    }
  }
  function deckPrefGet(key) {
    if (DECK_PREFS_PENDING.has(key)) return DECK_PREFS_PENDING.get(key);
    if (DECK_PREFS_CACHE.has(key)) return DECK_PREFS_CACHE.get(key);
    const val = localStorage.getItem(key);
    deckPrefCachePut(key, val);
    return val;
  }
  function deckPrefSet(key, value) {
    // Data stores, credentials, session checkpoints and library mutations keep
    // their immediate persistence. Only presentation preferences are delayed.
    if (!/^deck_(theme|density|font_scale|accent|anim|ui_|compact|show_|hide_)/.test(key)) return localStorage.setItem(key, String(value));
    DECK_PREFS_PENDING.set(key, String(value));
    if (!deckPrefsTimer) deckPrefsTimer = setTimeout(deckPrefsFlush, 180);
  }
  let __deckMemTrimAt = 0;
  function deckTrimMemCache(force) {
    const now = Date.now();
    if (!force && now - __deckMemTrimAt < 30000) return;
    __deckMemTrimAt = now;
    try { if (window.deck && typeof window.deck.clearMemCache === 'function') window.deck.clearMemCache(); } catch (_) {}
  }
  window.addEventListener('pagehide', () => { deckPrefsFlush(); deckTrimMemCache(true); });
  window.addEventListener('beforeunload', deckPrefsFlush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { deckPrefsFlush(); deckTrimMemCache(false); } });
  window.addEventListener('storage', e => { if (e.storageArea === localStorage) { if (e.key) { DECK_PREFS_PENDING.delete(e.key); DECK_PREFS_CACHE.delete(e.key); DECK_JSON_CACHE.delete(e.key); deckStoreBump(e.key); if (e.key === 'deck_chan_names_v1' || e.key === 'deck_websites_v1') __deckParseUrlGen++; } else { DECK_PREFS_PENDING.clear(); DECK_PREFS_CACHE.clear(); DECK_JSON_CACHE.clear(); __deckStoreGlobalRev++; __deckParseUrlGen++; } } });
  const DECK_SCRIPTS = new Map();
  function deckLoadScript(src, ready) {
    if (ready()) return Promise.resolve(true);
    if (DECK_SCRIPTS.has(src)) return DECK_SCRIPTS.get(src);
    const task = new Promise(resolve => {
      const script = document.createElement('script');
      let ended = false;
      const finish = ok => {
        if (ended) return; ended = true; clearTimeout(timer);
        if (!ok) { script.remove(); DECK_SCRIPTS.delete(src); deckWarn('script.load', new Error(src)); }
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 15000);
      script.src = src; script.async = true;
      script.onload = () => finish(!!ready()); script.onerror = () => finish(false);
      document.head.appendChild(script);
    });
    DECK_SCRIPTS.set(src, task);
    return task;
  }
  function deckLoadHls() {
    return deckLoadScript('vendor/hls.min.js', () => !!window.Hls).then(ok => { if (ok) deckCapHls(); return ok; });
  }
  function deckDiagnosticsOpen() {
    let box = document.getElementById('deckDiagnostics');
    if (!box) {
      box = document.createElement('div'); box.id = 'deckDiagnostics'; box.className = 'modal-backdrop open';
      box.innerHTML = '<div class="modal"><h2>Recent errors</h2><p class="hint">Recoverable errors, grouped by source.</p><pre></pre><p class="hint diag-empty">No recorded errors.</p><div class="actions"><button type="button">Close</button></div></div>';
      box.querySelector('button').onclick = () => box.remove(); document.body.appendChild(box);
    }
    const rows = Array.from(DECK_WARNINGS.values()).map(r => r.tag + ' (' + r.count + ')\n' + r.message).join('\n\n');
    box.querySelector('pre').textContent = rows;
    box.querySelector('pre').hidden = !rows;
    const empty = box.querySelector('.diag-empty'); if (empty) empty.hidden = !!rows;
  }
  Object.assign(window.__deck25 || (window.__deck25 = {}), {
    warnings: () => Array.from(DECK_WARNINGS.values()).map(r => Object.assign({}, r)),
    warn: deckWarn, prefsFlush: deckPrefsFlush, prefSet: deckPrefSet, prefGet: deckPrefGet,
    diagnosticsOpen: deckDiagnosticsOpen, loadHls: deckLoadHls
  });

  function deckMountTemplate(id) {
    let element = document.getElementById(id);
    if (element) return element;
    const template = document.getElementById(id + 'Template');
    if (!template) return null;
    document.body.appendChild(template.content);
    template.remove();
    return document.getElementById(id);
  }
  const DECK_NEAR = new Map();
  const deckNearObserver = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      const pending = DECK_NEAR.get(e.target);
      if (pending) { clearTimeout(pending.timer); DECK_NEAR.delete(e.target); deckNearObserver.unobserve(e.target); pending.resolve(true); }
    }
  }, { rootMargin: '240px' });
  function deckNear(element) {
    const found = DECK_NEAR.get(element); if (found) return found.promise;
    const pending = {};
    pending.promise = new Promise(resolve => { pending.resolve = resolve; });
    pending.timer = setTimeout(() => {
      // A connected offscreen row may stay there for hours. Keep observing it
      // until the user scrolls to it; only abandoned, unmounted rows expire.
      if (element.isConnected) { pending.timer = null; return; }
      DECK_NEAR.delete(element); deckNearObserver.unobserve(element); pending.resolve(false);
    }, 30000);
    DECK_NEAR.set(element, pending); deckNearObserver.observe(element); return pending.promise;
  }
  deckBodyObserve(records => {
    if (!records.some(r => r.removedNodes.length)) return;
    for (const [element, pending] of DECK_NEAR) if (!element.isConnected) {
      clearTimeout(pending.timer); DECK_NEAR.delete(element); deckNearObserver.unobserve(element); pending.resolve(false);
    }
  });

  setTimeout(() => { if (typeof deckPaletteExtra !== 'undefined') deckPaletteExtra.push({ label: 'Diagnostics: recent errors', run: deckDiagnosticsOpen, hay: 'diagnostics errors warnings logs debug' }); }, 0);
  try {
    if (window.deck && typeof window.deck.onRendererLog === 'function') {
      window.deck.onRendererLog((msg) => {
        try {
          const text = String(msg && typeof msg === 'object' ? (msg.message || msg.text || '') : (msg || '')).trim();
          if (!text) return;
          if (typeof deckToast === 'function') deckToast(text, 'err');
          else if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = text;
        } catch (_) {}
      });
    }
  } catch (_) {}
