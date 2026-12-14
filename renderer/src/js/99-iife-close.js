  // Final memoization layer over the complete parseUrl wrapper chain.
  // Returns shallow clones so callers mutating .label/.page/._resumeStart never pollute the cache.
  if (typeof parseUrl === 'function') {
    const __parseUrlRaw = parseUrl;
    const __parseUrlMemo = new Map();
    let __parseUrlMemoGen = -1;
    parseUrl = function(raw) {
      if (arguments.length > 1 || typeof raw !== 'string') return __parseUrlRaw.apply(this, arguments);
      const gen = typeof __deckParseUrlGen === 'number' ? __deckParseUrlGen : 0;
      if (gen !== __parseUrlMemoGen) { __parseUrlMemo.clear(); __parseUrlMemoGen = gen; }
      if (__parseUrlMemo.has(raw)) {
        const hit = __parseUrlMemo.get(raw);
        return hit ? Object.assign({}, hit) : null;
      }
      const res = __parseUrlRaw.call(this, raw);
      if (__parseUrlMemo.size >= 4096) __parseUrlMemo.delete(__parseUrlMemo.keys().next().value);
      __parseUrlMemo.set(raw, res ? Object.assign({}, res) : null);
      return res;
    };
  }
  window.__deckReady = false;
  const dismissBootSplash = () => {
    try {
      const s = document.getElementById('deckBootSplash');
      if (!s || s.classList.contains('out')) return;
      s.classList.add('out');
      setTimeout(() => { try { s.remove(); } catch (_e) { deckDebugCatch('99-iife-close', _e); } }, 220);
    } catch (_e) { deckDebugCatch('99-iife-close', _e); }
  };
  setTimeout(dismissBootSplash, 3500);
  requestAnimationFrame(() => { DeckStartup.ready(); });
  Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 1200))]).then(() => requestAnimationFrame(() => { window.__deckReady = true; dismissBootSplash(); }));
})();
