  // ═══ Resume across platforms ═══
  // Copies of one broadcast (a Twitch VOD and its YouTube re-upload, a Kick
  // VOD and a Twitch archive) can be linked in More ▸ Cross-platform
  // duplicates. Linked copies share one place: open either and it picks up
  // where you stopped in whichever you watched last. Positions carry over
  // using reviewed timeline offsets. Different durations never imply a
  // proportional time mapping: cuts and introductions must be reviewed.
  const DL_KEY = 'deck_dup_links_v1';
  function dlAll() { try { const a = deckJsonCacheGet(DL_KEY, (raw) => { try { const p = JSON.parse(raw || '[]'); return Array.isArray(p) ? p : []; } catch (e) { return []; } }); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function dlSave(a) { try { localStorage.setItem(DL_KEY, JSON.stringify(a.slice(-300))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:10', e); } try { if (typeof deckStoreBump === 'function') deckStoreBump(DL_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:10b', e); } }
  function dlKey(url) { try { return resumeKeyFor(url); } catch (e) { return String(url || ''); } }
  let dlGroupCache = { rev: '', map: null };
  function dlGroupOf(url) {
    const k = dlKey(url);
    const rev = (typeof deckStoreRev === 'function') ? deckStoreRev(DL_KEY) : '';
    if (!dlGroupCache.map || dlGroupCache.rev !== rev) {
      const map = new Map();
      for (const g of dlAll()) for (const kk of (g.keys || [])) if (!map.has(kk)) map.set(kk, g);
      dlGroupCache = { rev, map };
    }
    return dlGroupCache.map.get(k) || null;
  }
  function deckDupLink(urls, title, options={}) {
    const keys = Array.from(new Set((urls || []).map(dlKey).filter(Boolean)));
    if (keys.length < 2) return false;
    const all = dlAll().filter(g => !(g.keys || []).some(k => keys.indexOf(k) >= 0));
    const offsets=DeckDuplicateAliases.offsets(keys,options.offsets||{});
    all.push({ keys, urls: urls.slice(0, 8), title: String(title || '').slice(0, 100), offsets,reviewed:true,shareResume:options.shareResume!==false,at: Date.now() });
    dlSave(all);
    return true;
  }
  function deckDupUnlink(url) {
    const k = dlKey(url);
    dlSave(dlAll().filter(g => (g.keys || []).indexOf(k) < 0));
  }
  // The newest position among linked copies, mapped onto this copy.
  function dlBest(url, own, snap) {
    const g = dlGroupOf(url);
    if (!g || !g.reviewed || g.shareResume===false) return null;
    const me = dlKey(url);
    let m = {};
    try { m = (snap && snap.resume) ? snap.resume : loadResumeMap(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:34', e); }
    let best = null;
    g.keys.forEach((k) => {
      if (k === me) return;
      const r = m[k];
      if (!r || typeof r.t !== 'number' || r.t < 10 || Date.now() - (r.ts || 0) > RESUME_TTL) return;
      if (!best || (r.ts || 0) > (best.ts || 0)) best = Object.assign({ key: k }, r);
    });
    if (!best || (own && (own.ts || 0) >= (best.ts || 0))) return null;
    let t;
    const myDur = (own && own.dur) || (function() { try { const w = deckWatchInfo(url); return (w && w.dur) || 0; } catch (e) { return 0; } })();
    t=DeckDuplicateAliases.mapTime(best.t,Number(g.offsets?.[best.key]||0),Number(g.offsets?.[me]||0),myDur);if(t===null)return null;
    let plat = '';
    try { plat = ({ twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube' })[deckPlatOf(best.u || best.key)] || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:48', e); }
    return Object.assign({}, best, { t, linked: true, fromPlat: plat, fromUrl: best.u || '' });
  }
  try {
    const __getResumeDL = getResume;
    getResume = function(url) {
      const own = __getResumeDL.apply(this, arguments);
      try { const b = dlBest(url, own, arguments[1]); if (b) return b; } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:55', e); }
      return own;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:58', e); }
  // Say where the position came from, once, when a linked copy is opened.
  try {

    deckHook('loadUrl', '168-linked-resume-__loadUrlDL', function(next, args) { const __loadUrlDL = function() { return next(Array.from(arguments)); }; return (async function(raw) {
      let note = null;
      try { const b = dlBest(String(raw || '').trim(), (function() { try { const m = loadResumeMap(); return m[dlKey(raw)] || null; } catch (e) { return null; } })()); if (b) note = b; } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:64', e); }
      const r = await __loadUrlDL.apply(this, arguments);
      if (note) { try { deckToast('Picking up at ' + fmtTime(note.t) + (note.fromPlat ? ' from the ' + note.fromPlat + ' copy' : ' from the linked copy') + '.', 'info'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:66', e); } }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:69', e); }
  // Duplicates dialog: link / unlink each group.
  try {
    const __dupOpenDL = dupOpen;
    dupOpen = function() {
      const bd = __dupOpenDL.apply(this, arguments);
      try {
        const list = bd.querySelector('#dupList');
        const groups = (list && list._groups) || [];
        const hint = bd.querySelector('.hint');
        if (hint && groups.length) hint.textContent += ' Link a group and its copies share one resume position across platforms.';
        bd.querySelectorAll('.dup-group').forEach((box, j) => {
          const g = groups[j];
          if (!g) return;
          const urls = g.items.map(x => x.url);
          const paint = (b) => {
            const linked = !!dlGroupOf(urls[0])?.reviewed && urls.every(u => dlGroupOf(u) === dlGroupOf(urls[0]));
            b.textContent = linked ? '✓ Positions linked' : 'Link positions';
            b.classList.toggle('on', linked);
            b.title = linked ? 'Click to unlink — each copy keeps its own place again' : 'Share one resume position between these copies';
          };
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'pin-btn dup-link';
          paint(b);
          b.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (b.classList.contains('on')) { urls.forEach(deckDupUnlink); errorLine.textContent = 'Unlinked — each copy keeps its own position.'; }
            else { duplicateAliasReview(urls, g.items[0].title); }
            paint(b);
          });
          const t = box.querySelector('.dup-t');
          if (t) t.insertAdjacentElement('afterend', b); else box.prepend(b);
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:103', e); }
      return bd;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:106', e); }
  try {
    Object.assign(window.__deck25, {
      dupLink: (urls, title) => deckDupLink(urls, title),
      dupUnlink: (url) => deckDupUnlink(url),
      dupLinked: (url) => { const g = dlGroupOf(url); return g ? g.keys.slice() : null; },
      resumeFor: (url) => getResume(url)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('168-linked-resume:114', e); }
