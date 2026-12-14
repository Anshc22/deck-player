  // ═══ Menu ↔ palette parity + icons for every menu action ═══
  // Menu → palette is automatic: deckPalDynamic() mirrors every More-menu
  // button, header button and queue tool into Ctrl+K each time it opens.
  // This part closes the other direction: every static palette command gets
  // a More-menu button (same action, same icon), so menu and palette offer
  // the same actions. Dynamic per-item rows (per-channel / per-playlist /
  // per-slot / per-chat / per-theme) stay palette-only: they are data, and
  // mirroring them would freeze stale copies in the menu.
  // Menu buttons without an explicit DECK_MENU_ICONS entry get a keyword
  // icon (same fallback the palette rows use), so no action is icon-less.
  const DECK_MP_ICON_RULES = [
    [/spotify|podcast|lyric|sleep sounds/, 'music'],
    [/mic|voice|commentary/, 'mic'],
    [/subtitle|caption/, 'captions'],
    [/chat|emote/, 'chat'],
    [/transcript|chapter|comment|note|timestamp/, 'text'],
    [/marker|bookmark/, 'bookmark'],
    [/download/, 'download'],
    [/upload/, 'upload'],
    [/clip|dvr|replay|buffer|crop|gif|trim/, 'scissors'],
    [/record|studio|take|iso/, 'record'],
    [/camera|screenshot|thumbnail/, 'camera'],
    [/calendar|schedule|event|premiere|countdown|daily|bedtime/, 'calendar'],
    [/sleep|idle/, 'moon'],
    [/timer|watch later/, 'clock'],
    [/network|speed|latency|dlna|wifi|bandwidth|decoder/, 'wifi'],
    [/storage|disk|backup/, 'database'],
    [/history/, 'history'],
    [/filter|block|quarantine/, 'filter'],
    [/search|find|lookup|who said|quote|identify/, 'search'],
    [/keyboard|shortcut|hotkey/, 'keyboard'],
    [/gesture|touch/, 'touch'],
    [/follow|subscribe/, 'follow'],
    [/star|favorite|pin/, 'star'],
    [/shield|private|lock|container/, 'shield'],
    [/bell|notif|mention|alert/, 'bell'],
    [/chart|stat|health|score|meter/, 'chart'],
    [/sparkles|ai|smart/, 'sparkles'],
    [/pip|window|display|monitor|screen|bigscreen|kiosk|wall/, 'monitor'],
    [/layout|arrange|stack|sidebar|grid/, 'layout'],
    [/zoom|rotate|flip/, 'maximize'],
    [/gear|setting|config|setup|option|default|engine|profile/, 'gear'],
    [/theme|appearance|color|vision|density|brush/, 'brush'],
    [/refresh|reload|sync|update|reset|restart/, 'refresh'],
    [/trash|delete|remove|clear|prune|forget/, 'trash'],
    [/queue/, 'queue'],
    [/playlist/, 'playlist'],
    [/play|▶|resume|pause/, 'play'],
    [/share/, 'share'],
    [/copy|duplicate|clone|mirror/, 'copy'],
    [/link|url/, 'link'],
    [/save|export|import|snapshot/, 'save'],
    [/plus|add|new|create/, 'plus'],
    [/shuffle|random/, 'shuffle'],
    [/globe|language|translate/, 'globe'],
    [/eye|watch|preview|show|hide/, 'eye'],
    [/zap|toggle|switch|enable|disable|mode/, 'zap'],
    [/info|help|about|log|diagnos|report|changelog|cheatsheet/, 'info'],
    [/edit|rename/, 'edit'],
    [/x|close|quit|exit|dismiss/, 'x']
  ];
  function deckMpIconFor(label, explicit) {
    try {
      if (explicit && typeof DECK_ICON_PATHS !== 'undefined' && DECK_ICON_PATHS[explicit]) return explicit;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:14', e); }
    const t = String(label || '').toLowerCase();
    for (let i = 0; i < DECK_MP_ICON_RULES.length; i++) {
      if (DECK_MP_ICON_RULES[i][0].test(t)) return DECK_MP_ICON_RULES[i][1];
    }
    return 'zap';
  }
  // Palette wordings that name an action the menu already offers under a
  // different wording (same dialog/feature behind both).
  const DECK_MP_ALIASES = [
    'Recording: start / stop the active slot',
    'Search every saved transcript.',
    'Watch later: add the active slot',
    'VOD browser: channel in the active slot',
    'DVR: pause live (start timeshifting).',
    'Timestamped notes for this video.'
  ];
  // A palette entry is mirrorable when it is a static command: dynamic
  // per-item rows (channels, playlists, slots, chats, themes) are data.
  // Eligibility depends only on the entry: decide once (the check reads the
  // action's source, which is slow to repeat for every entry on every pass).
  const deckMpEligibleSeen = new WeakMap();
  function deckMpEligible(it) {
    if (it && typeof it === 'object' && deckMpEligibleSeen.has(it)) return deckMpEligibleSeen.get(it);
    const ok = deckMpEligibleNow(it);
    try { if (it && typeof it === 'object') deckMpEligibleSeen.set(it, ok); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:86', e); }
    return ok;
  }
  let deckMpAliasNorms = null;
  function deckMpEligibleNow(it) {
    try {
      if (!it || typeof it.run !== 'function') return false;
      if (it.__dk || it.__ch || it.__pop || it.__imem || it.__ytc) return false;
      const lb = String(it.label || '');
      if (!lb) return false;
      if (/^(Play playlist|Open playlist|Add slot video to playlist): /.test(lb)) return false;
      if (/^(Play channel|VOD browser: (?!channel|search|all)|Add to favorites): /.test(lb)) return false;
      if (/^(Pop out|Comments: S\d|Forget saved settings|Theme: )/.test(lb)) return false;
      try {
        if (!deckMpAliasNorms) deckMpAliasNorms = new Set(DECK_MP_ALIASES.map(deckMpNorm));
        if (deckMpAliasNorms.has(deckMpNorm(lb))) return false;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:102', e); }
      try {
        const src = String(it.run);
        if (/\.click\(\)/.test(src) && /(getElementById|querySelector|\bclick\('[A-Za-z]+'\))/.test(src)) return false;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:106', e); }
      return true;
    } catch (e) { return false; }
  }
  function deckMpNorm(s) {
    try { return String(s || '').toLowerCase().replace(/[.…:·|—–-]/g, ' ').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; }
  }
  // Does the More menu already offer this action (by similar wording)?
  // index: the menu's normalized labels, built once per mirroring pass (was
  // re-read and re-normalized for every palette entry: entries × buttons).
  function deckMpMenuIndex() {
    const all = [];
    try { document.querySelectorAll('#moreMenu button').forEach((b) => { const t = deckMpNorm(b.textContent); if (t) all.push(t); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:118', e); }
    return { exact: new Set(all), long: all.filter(t => t.length > 8) };
  }
  function deckMpMenuHas(label, index) {
    try {
      const want = deckMpNorm(label);
      if (!want) return false;
      const ix = index || deckMpMenuIndex();
      if (ix.exact.has(want)) return true;
      if (want.length > 8) for (const t of ix.long) if (t.indexOf(want) >= 0 || want.indexOf(t) >= 0) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:128', e); }
    return false;
  }
  // normLabel -> { entry, btnId }: mirrors whose palette twin must be hidden
  // while the mirror button exists (else Ctrl+K shows both wordings).
  const deckMpMirrorByLabel = new Map();
  const deckMpMirroredEntries = new Set();
  let deckMpN = 0;
  function deckMpMirrorPaletteToMenu() {
    if(DECK25_SECONDARY||deckPipModePage())return;
    try {
      const menu = document.getElementById('moreMenu');
      if (!menu || typeof deckPaletteExtra === 'undefined' || !deckPaletteExtra) return 0;
      // Mirrors go to the search-only "More commands" section: found by menu
      // search and pinnable, but they don't bury the curated menu.
      const home = (typeof deckMenuExtraSec === 'function' && deckMenuExtraSec()) || menu;
      const frag = document.createDocumentFragment();
      const usedIds = new Set();
      let added = 0, index = null;
      deckPaletteExtra.forEach((it) => {
        try {
          if (!deckMpEligible(it) || deckMpMirroredEntries.has(it)) return;
          if (!index) index = deckMpMenuIndex();
          if (deckMpMenuHas(it.label, index)) return;
          // Stable id from the label, so pins survive restarts.
          const slug = deckMpNorm(it.label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || String(++deckMpN);
          let id = 'mpm-' + slug;
          while (usedIds.has(id) || document.getElementById(id)) id = 'mpm-' + slug + '-' + (++deckMpN);
          usedIds.add(id);
          const b = document.createElement('button');
          b.type = 'button';
          b.id = id;
          b.setAttribute('data-dm', '1');
          b.setAttribute('data-no-action-icon', '');
          b.textContent = String(it.label);
          if (it.hay) b.dataset.hay = String(it.hay);
          const entry = it;
          b.addEventListener('click', () => { try { entry.run(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:160', e); } });
          try {
            const icon = deckMpIconFor(it.label, it.icon);
            if (typeof DECK_MENU_ICONS !== 'undefined' && DECK_MENU_ICONS && icon) DECK_MENU_ICONS[id] = icon;
            if (icon && typeof deckIcon === 'function') {
              const svg = deckIcon(icon);
              if (svg) { b.insertAdjacentHTML('afterbegin', svg); b.classList.add('has-ic'); }
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:165', e); }
          frag.appendChild(b);
          deckMpMirroredEntries.add(it);
          try { const n = deckMpNorm(it.label); index.exact.add(n); if (n.length > 8) index.long.push(n); deckMpMirrorByLabel.set(n, { entry: it, btnId: id }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:167', e); }
          added++;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:169', e); }
      });
      if (added) home.appendChild(frag);
      return added;
    } catch (e) { return 0; }
  }
  // Palette build: hide static twins of live menu mirrors (the mirror entry
  // carries the action now), then restore them so deckPaletteExtra is intact.
  try {
    const __bpiParity = buildPaletteItems;
    let paletteMirrorEpoch = -1;
    buildPaletteItems = function(q) {
      let removed = null;
      try {
        try { if (paletteMirrorEpoch !== deckPaletteCatalogEpoch) { deckMpMirrorPaletteToMenu(); paletteMirrorEpoch = deckPaletteCatalogEpoch; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:182', e); }
        removed = [];
        if (deckMpMirrorByLabel && deckMpMirrorByLabel.size) {
          for (const [norm, m] of deckMpMirrorByLabel) {
            try {
              void norm;
              const b = m && m.btnId ? document.getElementById(m.btnId) : null;
              if (!b || !b.isConnected || !m.entry) continue;
              const k = deckPaletteExtra.indexOf(m.entry);
              if (k >= 0) removed.push([k, m.entry]);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:192', e); }
          }
          removed.sort((a, b) => b[0] - a[0]).forEach(([k]) => { try { deckPaletteExtra.splice(k, 1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:194', e); } });
        }
      } catch (e) { removed = null; }
      let r;
      try {
        r = __bpiParity.apply(this, arguments);
      } finally {
        try {
          if (removed && removed.length) {
            removed.sort((a, b) => a[0] - b[0]).forEach(([k, it]) => {
              try { deckPaletteExtra.splice(Math.min(k, deckPaletteExtra.length), 0, it); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:204', e); }
            });
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:207', e); }
      }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:211', e); }
  // Mirror palette actions into More on demand (when More opens, palette builds,
  // or if a saved header pin targets a mirrored mpm-* button) instead of inserting
  // ~370 hidden DOM buttons unconditionally during post-boot idle.
  try {
    const mb = document.getElementById('moreBtn');
    if (mb) mb.addEventListener('click', () => { try { deckMpMirrorPaletteToMenu(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:212', e); } }, true);
    const hasPinnedMirror = () => {
      try { return typeof deckPinned === 'function' && deckPinned().some(p => p && typeof p.id === 'string' && p.id.startsWith('mpm-')); } catch (_) { return false; }
    };
    if (hasPinnedMirror()) setTimeout(() => { try { deckMpMirrorPaletteToMenu(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:212', e); } }, 3200);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:212', e); }
  try {
    Object.assign(window.__deck25, {
      menuParity: () => {
        try {
          deckMpMirrorPaletteToMenu();
          const out = { mirrored: deckMpMirrorByLabel.size, unmirrored: [] }, index = deckMpMenuIndex();
          deckPaletteExtra.forEach((it) => {
            if (deckMpEligible(it) && !deckMpMirroredEntries.has(it) && !deckMpMenuHas(it.label, index)) out.unmirrored.push(String(it.label));
          });
          return out;
        } catch (e) { return { mirrored: 0, unmirrored: [] }; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('146-menu-palette-parity:225', e); }
