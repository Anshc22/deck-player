'use strict';
// On-demand script loader for heavy, rarely-opened renderer modules.
// Modules live in renderer/src/lazy/<name>.js, are validated & copied by
// scripts/build-renderer.js into renderer/shared/lazy/<name>.js, and are
// minified alongside deck.min.js during packaging.
(function (root) {
  const factories = Object.create(null);
  const instances = Object.create(null);
  const inflight = Object.create(null);

  function register(name, factory) {
    if (!name || typeof factory !== 'function') return;
    factories[String(name)] = factory;
  }

  const baseUrl = (() => {
    try {
      const cur = document.currentScript && document.currentScript.src;
      if (cur) return new URL('./lazy/', cur).href;
    } catch (_) {}
    return '/shared/lazy/';
  })();

  function loadScript(name) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = baseUrl + encodeURIComponent(name) + '.js';
      s.async = true;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        try { s.remove(); } catch (_) {}
        reject(new Error('Timed out loading lazy module: ' + name));
      }, 15000);
      s.onload = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
      s.onerror = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { s.remove(); } catch (_) {}
        reject(new Error('Failed to load lazy module: ' + name));
      };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  async function load(name, ctx) {
    const key = String(name || '');
    if (!key) throw new Error('Lazy module name required');
    if (instances[key]) return instances[key];
    if (!inflight[key]) {
      inflight[key] = (async () => {
        if (!factories[key]) await loadScript(key);
        const fn = factories[key];
        if (typeof fn !== 'function') throw new Error('Lazy module did not register: ' + key);
        const api = fn(ctx || {});
        instances[key] = api || {};
        return instances[key];
      })().catch((err) => {
        delete inflight[key];
        throw err;
      });
    }
    return inflight[key];
  }

  function isLoaded(name) { return !!instances[String(name || '')]; }
  function loaded() { return Object.keys(instances); }

  const DeckLazy = { register, load, isLoaded, loaded };
  root.DeckLazy = DeckLazy;
  try {
    root.__deck25 = Object.assign(root.__deck25 || {}, {
      lazyLoaded: () => loaded(),
      lazyIsLoaded: (n) => isLoaded(n),
    });
  } catch (_) {}
})(typeof window !== 'undefined' ? window : globalThis);
