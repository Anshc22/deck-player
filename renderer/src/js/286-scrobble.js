  // ═══ Local episode & film scrobbling (Trakt / MyAnimeList / Letterboxd CSV) ═══
  // Thin boot-time hook; full settings & history UI lazy-loads from shared/lazy/scrobble-ui.js.
  (function () {
    function isLocalUrl(u) {
      const s = String(u || '');
      return /^file:\/\//i.test(s) || /^[a-z]:[\\/]/i.test(s) || (typeof deckLocalReal === 'function' && deckLocalReal(s));
    }
    function isPrivateUrl(u) {
      try { return typeof lfPrivateUrl === 'function' && !!lfPrivateUrl(u); } catch (_) { return false; }
    }
    function notifyErr(msg) {
      try { if (typeof deckToast === 'function') { deckToast(msg, 'err'); return; } } catch (_e) { deckDebugCatch('286-scrobble', _e); }
      try { if (typeof toast === 'function') { toast(msg); return; } } catch (_e) { deckDebugCatch('286-scrobble', _e); }
    }
    function deckScrobbleOpen() {
      if (!window.DeckLazy || typeof window.DeckLazy.load !== 'function') {
        notifyErr('Scrobble UI failed to load.');
        return Promise.resolve(null);
      }
      return window.DeckLazy.load('scrobble-ui', { msModal, escHtml }).then(m => m && m.open()).catch(e => {
        if (typeof deckWarn === 'function') deckWarn('286-scrobble:lazy', e);
        notifyErr('Could not open Scrobble settings: ' + String((e && e.message) || e || 'load failed').slice(0, 80));
        return null;
      });
    }
    function deckScrobbleLocal(url, title, percent, force) {
      if (!window.deck || !window.deck.scrobbleRecord) return Promise.resolve(null);
      if (!force && (!isLocalUrl(url) || isPrivateUrl(url))) return Promise.resolve(null);
      return window.deck.scrobbleRecord({ url, title, percent: percent == null ? 100 : percent, force: !!force }).catch(() => null);
    }
    // Auto-scrobble whenever a local file is marked watched (ended / >= threshold).
    const scrobbledSession = new Set();
    const lastProbePct = new Map();
    try {
      if (typeof deckWatchMarkDone === 'function') {
        const __scrDone = deckWatchMarkDone;
        deckWatchMarkDone = function (url, label) {
          const r = __scrDone.apply(this, arguments);
          try {
            if (isLocalUrl(url) && !isPrivateUrl(url)) {
              scrobbledSession.add(String(url));
              deckScrobbleLocal(url, label, 100, false);
            }
          } catch (_e) { deckDebugCatch('286-scrobble', _e); }
          return r;
        };
      }
      if (typeof deckWatchLog === 'function') {
        const __scrLog = deckWatchLog;
        deckWatchLog = function (url, t, dur, label) {
          const r = __scrLog.apply(this, arguments);
          try {
            if (isLocalUrl(url) && !isPrivateUrl(url)) {
              const d = Number(dur), pos = Number(t);
              if (Number.isFinite(d) && d >= 60 && Number.isFinite(pos) && pos > 0) {
                const pct = Math.min(100, Math.round((pos / d) * 100));
                const key = String(url);
                const prevPct = lastProbePct.get(key) || 0;
                if (pct >= 50 && !scrobbledSession.has(key) && (pct >= 85 ? prevPct < 85 : pct >= prevPct + 5)) {
                  lastProbePct.set(key, pct);
                  if (lastProbePct.size > 300) lastProbePct.delete(lastProbePct.keys().next().value);
                  deckScrobbleLocal(url, label, pct, false).then(res => {
                    if (res && (!res.skipped || res.reason === 'duplicate')) scrobbledSession.add(key);
                    if (scrobbledSession.size > 300) scrobbledSession.delete(scrobbledSession.values().next().value);
                  }).catch(() => {});
                }
              }
            }
          } catch (_e) { deckDebugCatch('286-scrobble', _e); }
          return r;
        };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('286-scrobble:hook', e); }
    function autoRetryQueue() {
      try {
        if (window.deck && typeof window.deck.scrobbleRetryQueue === 'function') {
          window.deck.scrobbleRetryQueue().catch(() => {});
        }
      } catch (_e) { deckDebugCatch('286-scrobble', _e); }
    }
    try {
      setTimeout(autoRetryQueue, 12000);
      window.addEventListener('online', autoRetryQueue);
    } catch (_e) { deckDebugCatch('286-scrobble', _e); }
    try {
      if (typeof deckPaletteExtra !== 'undefined' && Array.isArray(deckPaletteExtra)) {
        deckPaletteExtra.push({
          label: 'Scrobble: Trakt / MyAnimeList / Letterboxd…',
          run: () => deckScrobbleOpen(),
          hay: 'scrobble trakt myanimelist mal letterboxd watched episodes movies csv'
        });
      }
    } catch (_e) { deckDebugCatch('286-scrobble', _e); }
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#scrobbleBtn')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = 'scrobbleBtn';
        b.setAttribute('data-dm', '1');
        b.textContent = 'Scrobble (Trakt / MAL / Letterboxd)…';
        b.addEventListener('click', () => deckScrobbleOpen());
        menu.appendChild(b);
      }
    } catch (_e) { deckDebugCatch('286-scrobble', _e); }
    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        scrobbleOpen: deckScrobbleOpen,
        scrobbleLocal: deckScrobbleLocal
      });
    } catch (_e) { deckDebugCatch('286-scrobble', _e); }
  })();
