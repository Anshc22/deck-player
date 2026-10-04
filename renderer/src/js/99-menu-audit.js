  // === More-menu audit: every action lives in a labeled category ===
  // Parts append buttons at various times (before AND after the boot
  // organizer), so strays end up at the menu root: invisible to menu search,
  // unlabeled, and category-less in Ctrl+K. This late pass files every
  // button[id] into a labeled .menu-section (reusing existing sections),
  // adds the missing AI section, and removes orphan labels.
  // [regex list, section] — first match wins. Tests: window.__deck25.menuAudit.
  const MENU_CATS = [
    [/^aiMenu|(?:^|\s)ai[:\s]/, 'AI'],
    [/pip/, 'Picture-in-picture'],
    [/spotify/, 'Spotify'],
    [/^(wall|control)|video wall|control deck/, 'Windows'],
    [/queue|playlist|watch later|history|resume|continue|favorite|tag|health|dupe|vod browser|up next|series|rank|triage|forgotten|smart search|follow pack|watch-next|channel/, 'Library'],
    [/note|moment|transcript/, 'Notes'],
    [/sleep|timer|idle|binge|sync|audio|mute|solo|volume|speed|loop|undo|ad |sponsor|skip|loop|play|pause|seek|lyric|karaoke|practice/, 'Playback'],
    [/record|clip|screenshot|marker|dvr|scheduler|commentary|studio|take|iso|crop|gif|contact sheet|soundboard/, 'Recording & capture'],
    [/chat|mention|emote|event|premiere|live |live$|giveaway|drops|poll|shoutout/, 'Chat & live'],
    [/theater|focus|grid|mini|fullscreen|slot(?!.*audio)|zoom|layout|touch|gesture|car mode|kiosk|elder|one-hand/, 'View & slots'],
    [/rule|automation|profile|workspace|preset|macro|webhook|mqtt|backup|export|import|sync\b/, 'Automation'],
    [/source|dlna|folder|rss|feed|download|offline|media source|file.?watch|arrival/, 'Sources & events'],
    [/setting|shortcut|key|update|log|container|private|diagnos|quarantine|obs|engine|command|help|report|issue|onboard|tour|changelog|theme|accent|density|font|icon|css|language|translat|calc|fuzzy|finder|template|default|mirror|health/, 'App & help']
  ];
  function menuAudit() {
    try {
      const menu = document.getElementById('moreMenu');
      if (!menu) return false;
      // Ensure an id on every button (id-less ones are invisible to Ctrl+K).
      let anon = 0;
      menu.querySelectorAll('button:not([id])').forEach(b => {
        b.id = 'menuAuto' + (++anon) + Date.now().toString(36);
      });
      // Index existing labeled sections (inside columns or root).
      const sections = {};
      menu.querySelectorAll('.menu-section').forEach(sec => {
        const g = sec.querySelector('.menu-group-label');
        const name = g ? g.textContent.trim() : '';
        if (name && !sections[name]) sections[name] = sec;
      });
      const cols = menu.querySelectorAll(':scope > .menu-col');
      const homeCol = cols.length ? cols[cols.length - 1] : menu;
      const ensureSec = (name) => {
        if (sections[name] && sections[name].isConnected) return sections[name];
        const sec = document.createElement('div');
        sec.className = 'menu-section';
        const g = document.createElement('div');
        g.className = 'menu-group-label';
        g.textContent = name;
        sec.appendChild(g);
        (cols.length ? cols[cols.length - 1] : menu).appendChild(sec);
        sections[name] = sec;
        return sec;
      };
      const catOf = (b) => {
        const hay = ((b.id || '') + ' ' + (b.textContent || '') + ' ' + (b.title || '')).toLowerCase();
        for (const [re, name] of MENU_CATS) if (re.test(hay)) return name;
        return 'Tools & more';
      };
      // Collect strays: root buttons, buttons in unlabeled sections, buttons
      // under orphan root labels.
      const strays = [];
      Array.from(menu.children).forEach(kid => {
        if (kid.id === 'moreSearch' || kid.classList.contains('more-empty')) return;
        if (kid.tagName === 'BUTTON') strays.push(kid);
        else if (kid.classList && kid.classList.contains('menu-col')) {
          Array.from(kid.children).forEach(sub => {
            if (sub.tagName === 'BUTTON') strays.push(sub);
            else if (sub.classList && sub.classList.contains('menu-section') && !sub.querySelector('.menu-group-label')) {
              Array.from(sub.querySelectorAll('button[id]')).forEach(b => strays.push(b));
            }
          });
        } else if (kid.classList && kid.classList.contains('menu-section') && !kid.querySelector('.menu-group-label')) {
          Array.from(kid.querySelectorAll('button[id]')).forEach(b => strays.push(b));
        }
      });
      // Orphan root labels: adopt matching text as the category for buttons
      // until the next label, then drop the orphan.
      let adopted = [];
      Array.from(menu.children).forEach(kid => {
        if (kid.classList && kid.classList.contains('menu-group-label') && kid.parentElement === menu) adopted.push(kid);
      });
      strays.forEach(b => {
        try {
          const sec = ensureSec(catOf(b));
          sec.appendChild(b);
        } catch (e) {}
      });
      adopted.forEach(lab => { try { lab.remove(); } catch (e) {} });
      // Drop emptied unlabeled sections.
      menu.querySelectorAll('.menu-section').forEach(sec => {
        try {
          if (!sec.querySelector('.menu-group-label') && !sec.querySelector('button')) sec.remove();
        } catch (e) {}
      });
      // A–Z within every section (grouping untouched; idempotent across runs).
      menu.querySelectorAll('.menu-section').forEach(sec => {
        try {
          const btns = Array.from(sec.querySelectorAll(':scope > button'));
          btns.sort((a, b) => String(a.textContent || '').trim().localeCompare(String(b.textContent || '').trim(), undefined, { sensitivity: 'base' }));
          btns.forEach(b => sec.appendChild(b));
        } catch (e) {}
      });
      try { menuBalance(menu); } catch (e) {}
      try { if (typeof deckApplyIconsSoon === 'function') deckApplyIconsSoon(); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  // Three columns of about the same length (sections keep their order), and
  // sections whose every item is switched off are left out.
  function menuBalance(menu) {
    let cols = Array.from(menu.querySelectorAll(':scope > .menu-col'));
    if (!cols.length) return;
    while (cols.length < 3) {
      const c = document.createElement('div');
      c.className = 'menu-col';
      cols[cols.length - 1].insertAdjacentElement('afterend', c);
      cols.push(c);
    }
    const secs = [];
    cols.forEach(c => Array.from(c.children).forEach(k => { if (k.classList.contains('menu-section')) secs.push(k); }));
    Array.from(menu.children).forEach(k => { if (k.classList && k.classList.contains('menu-section')) secs.push(k); });
    // Most used first; App & help last.
    const ORDER = ['Playback', 'Recording & capture', 'Chat & live', 'View & slots', 'Picture-in-picture', 'Windows', 'AI', 'Library', 'Notes', 'Sources & events', 'Automation', 'Spotify', 'Tools & more', 'App & help'];
    const rank = (sec) => { const g = sec.querySelector('.menu-group-label'); const k = ORDER.indexOf(g ? g.textContent.trim() : ''); return k < 0 ? ORDER.length - 1.5 : k; };
    secs.sort((a, b) => rank(a) - rank(b));
    const shown = (b) => b.style.display !== 'none' && !b.hidden;
    const size = (sec) => {
      const n = Array.from(sec.querySelectorAll('button[id]')).filter(shown).length;
      sec.classList.toggle('menu-sec-empty', n === 0);
      return n ? n + 1.5 : 0;   // + the header
    };
    const sizes = secs.map(size);
    const total = sizes.reduce((a, b) => a + b, 0);
    let col = 0, acc = 0, left = total;
    secs.forEach((sec, k) => {
      const s = sizes[k];
      // Next column when this section would take this one well past its share.
      const share = (acc + left) / (cols.length - col);
      if (col < cols.length - 1 && acc > 0 && s > 0 && acc + s / 2 > share) { col++; acc = 0; }
      cols[col].appendChild(sec);
      acc += s; left -= s;
    });
  }
  // AI section: the handful of AI actions worth one click in the menu.
  function menuAiButtons() {
    try {
      const menu = document.getElementById('moreMenu');
      if (!menu || menu.querySelector('#aiMenuRecap')) return false;
      const mk = (id, text, title, fn) => {
        const b = document.createElement('button');
        b.type = 'button'; b.id = id; b.textContent = text; b.title = title;
        b.setAttribute('data-deck25', id);
        b.addEventListener('click', fn);
        return b;
      };
      const btns = [
        mk('aiMenuRecap', 'AI recap', 'Summarize the active video with seekable moments', () => { try { aiRecap(activeSlot); } catch (e) {} }),
        mk('aiMenuTranscript', 'Transcript…', 'Fetch or paste the transcript, search within', () => { try { transcriptOpen(activeSlot); } catch (e) {} }),
        mk('aiMenuChapters', 'AI chapters…', 'Chapters for chapterless videos', () => { try { aiChapters(activeSlot); } catch (e) {} }),
        mk('aiMenuSearch', 'AI smart search…', 'Describe what to watch; AI ranks your library', () => { try { aiSmartSearch(); } catch (e) {} }),
        mk('aiMenuSetup', 'AI setup…', 'Key, endpoint, model (Settings → AI)', () => { try { aiOpenSettings(); } catch (e) {} })
      ];
      const sec = (function() {
        let s = null;
        menu.querySelectorAll('.menu-section').forEach(x => {
          const g = x.querySelector('.menu-group-label');
          if (g && g.textContent.trim() === 'AI') s = x;
        });
        if (!s) {
          s = document.createElement('div');
          s.className = 'menu-section';
          const g = document.createElement('div');
          g.className = 'menu-group-label';
          g.textContent = 'AI';
          s.appendChild(g);
          menu.appendChild(s);
        }
        return s;
      })();
      btns.forEach(b => sec.appendChild(b));
      return true;
    } catch (e) { return false; }
  }
  // Run late (after every part appended its buttons), and re-run when the
  // menu opens in case a straggler arrived later.
  setTimeout(() => { try { menuAiButtons(); } catch (e) {} try { menuAudit(); } catch (e) {} }, 2500);
  document.addEventListener('click', (e) => {
    try {
      if (e.target && e.target.closest && e.target.closest('#moreBtn')) {
        setTimeout(() => { try { menuAudit(); } catch (err) {} }, 60);
      }
    } catch (err) {}
  }, true);
  // ——— Toggles keep one label; their state is .active + aria-pressed ———
  // Several parts rewrite a toggle's text ("Mixer: on", "Hide chat" /
  // "Show chat", "Audio-only: ON"…), so header buttons changed width and the
  // menu read inconsistently. Whoever writes the text, it is put back to the
  // static label here, and the state goes to the class / aria-pressed (the
  // More menu shows a ✓ for pressed items).
  const TOGGLES = {
    mixerToggle: { label: 'Mixer', on: () => { try { return !!deckMixerIsOpen(); } catch (e) { return null; } } },
    chatToggle: { label: 'Chat', on: () => { try { return !!chatVisible; } catch (e) { return null; } }, tip: (on) => on ? 'Chat is showing — click to hide it' : 'Chat is hidden — click to show it' },
    audioOnlyToggle: { label: 'Audio-only', on: () => { try { return !!audioOnly; } catch (e) { return null; } } },
    clipBufferBtn: { label: 'Clip buffer', on: () => { try { return !!deckClip.on; } catch (e) { return null; } },
      tip: (on) => on ? 'Clip buffer is on — keeping the last ' + (function() { try { return deckClipSeconds(); } catch (e) { return 30; } })() + ' s of the active slot (C saves a clip)' : 'Rolling capture of the active slot — keeps the last N seconds ready to save' },
    recAudioBtn: { label: 'Audio-only recording', on: () => { try { return !!deckRecAudioOnly; } catch (e) { return null; } },
      tip: () => 'Record saves audio only (podcast mode) — taps the slot\'s mixer audio' },
    lfPrivBtn: { label: 'Private slot', on: () => { try { return !!(slots[activeSlot] && slots[activeSlot].private); } catch (e) { return null; } },
      tip: () => 'Active slot: no history, resume, stats or chat logs while on' },
    focusToggle: { on: () => { try { return !!focusMode; } catch (e) { return null; } } },
    pinToggle: { on: (b) => b.classList.contains('active') },
    syncToggle: { on: (b) => b.classList.contains('active') },
    relatedBtn: { on: () => { const p = document.getElementById('relatedPanel'); return p ? p.style.display !== 'none' : null; } },
    queueToggleBtn: { on: () => { try { return !document.body.classList.contains('queue-hidden'); } catch (e) { return null; } } },
    gridHandlesBtn: { on: () => { try { return !!DECK_GRID.handles; } catch (e) { return null; } } }
  };
  // Menu items that only act (or ask the system), never open a dialog: no "…".
  const NO_DOTS = { lfDlBtn: 'Download active slot for offline', pfDiagBtn: 'Diagnostics: copy bundle', dvrBtn: 'DVR: pause / resume live' };
  let tgBusy = false;
  function tgSetLabel(b, label) {
    if (!label) return;
    const ic = b.querySelector(':scope > .dk-ic');
    const cur = Array.from(b.childNodes).filter(n => n !== ic).map(n => n.textContent).join('').trim();
    if (cur === label) return;
    b.textContent = label;
    if (ic) b.insertBefore(ic, b.firstChild);
  }
  function tgPaint() {
    if (tgBusy) return;
    tgBusy = true;
    try {
      Object.keys(TOGGLES).forEach((id) => {
        const b = document.getElementById(id);
        if (!b) return;
        const t = TOGGLES[id];
        if (t.label && !t.keepText) tgSetLabel(b, t.label);
        const on = t.on(b);
        if (on == null) return;
        if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
        if (id !== 'pinToggle' && id !== 'syncToggle' && b.classList.contains('active') !== on) b.classList.toggle('active', on);
        if (t.tip) { const tip = t.tip(on); if (b.title !== tip) b.title = tip; }
      });
      Object.keys(NO_DOTS).forEach((id) => { const b = document.getElementById(id); if (b) tgSetLabel(b, NO_DOTS[id]); });
    } catch (e) {}
    tgBusy = false;
  }
  let tgT = 0;
  function tgPaintSoon() { if (tgBusy) return; clearTimeout(tgT); tgT = setTimeout(tgPaint, 0); }
  try {
    const watch = () => {
      Object.keys(TOGGLES).concat(Object.keys(NO_DOTS)).forEach((id) => {
        const b = document.getElementById(id);
        if (!b || b._tgWatch) return;
        b._tgWatch = true;
        new MutationObserver(tgPaintSoon).observe(b, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      });
    };
    watch();
    setTimeout(() => { watch(); tgPaint(); }, 2600);
    document.addEventListener('click', () => setTimeout(tgPaint, 30), true);
    new MutationObserver(tgPaintSoon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    tgPaint();
  } catch (e) {}

  // ——— More menu: items that cannot act right now are disabled, with why ———
  // Evaluated each time the menu opens; switched back on when it closes, so
  // the buttons stay scriptable (palette, tests) outside the menu.
  function naYouTube() {
    try { const s = slots[activeSlot]; return s && s.parsed && s.parsed.kind === 'youtube' && s.parsed.id ? '' : 'Needs a YouTube video in the active slot'; } catch (e) { return ''; }
  }
  const MENU_NEEDS = {
    aiMenuRecap: naYouTube, aiMenuTranscript: naYouTube, aiMenuChapters: naYouTube,
    gridResetBtn: () => (layoutCount < 2 ? 'Needs 2+ streams in the grid' : ''),
    gridHandlesBtn: () => (layoutCount < 2 ? 'Needs 2+ streams in the grid' : ''),
    clipSaveBtn: () => { try { return deckClip.on ? '' : 'Turn on Clip buffer first (Shift+C)'; } catch (e) { return ''; } },
    cbBtn: () => { try { return cbChannels().length ? '' : 'Favorite a Twitch channel first'; } catch (e) { return ''; } },
    wlAddBtn: () => { try { return slots[activeSlot] ? '' : 'The active slot is empty'; } catch (e) { return ''; } },
    lfDlBtn: () => { try { const s = slots[activeSlot]; if (!s) return 'The active slot is empty'; return /^file:/i.test(s.url || '') ? 'Already a file on this computer' : ''; } catch (e) { return ''; } }
  };
  function menuNa(open) {
    Object.keys(MENU_NEEDS).forEach((id) => {
      const b = document.getElementById(id);
      if (!b) return;
      if (b._naTitle === undefined) b._naTitle = b.title || '';
      const why = open ? MENU_NEEDS[id]() : '';
      if (why) { b.disabled = true; b.classList.add('menu-na'); b.title = why; }
      else if (b.classList.contains('menu-na')) { b.disabled = false; b.classList.remove('menu-na'); b.title = b._naTitle; }
    });
  }
  try {
    const mm = document.getElementById('moreMenu');
    if (mm) {
      let was = mm.classList.contains('open');
      new MutationObserver(() => {
        const now = mm.classList.contains('open');
        if (now === was) return;
        was = now;
        menuNa(now);
        if (now) tgPaint();
      }).observe(mm, { attributes: true, attributeFilter: ['class'] });
    }
  } catch (e) {}
  // Header Focus: dimmed with the reason while there is nothing to focus
  // between (a click still explains it, as before).
  function focusNa() {
    try {
      const b = document.getElementById('focusToggle');
      if (!b) return;
      const n = loadedSlotCount();
      const na = !focusMode && n < 2;
      // Dimmed, not disabled: a click still says why (and scripts can press it).
      const was = b.classList.contains('is-na');
      b.classList.toggle('is-na', na);
      if (na) b.title = 'Needs 2+ streams';
      else if (was) b.title = 'Focus the active slot — dims the others (F)';
    } catch (e) {}
  }
  try {
    const __chromeNa = updateSlotChrome;
    updateSlotChrome = function() { const r = __chromeNa.apply(this, arguments); focusNa(); tgPaintSoon(); return r; };
    focusNa();
  } catch (e) {}
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      menuAudit: () => menuAudit(),
      menuGroups: () => {
        try {
          const out = [];
          document.querySelectorAll('#moreMenu .menu-section').forEach(sec => {
            const g = sec.querySelector('.menu-group-label');
            out.push({
              group: g ? g.textContent.trim() : '(unlabeled)',
              buttons: Array.from(sec.querySelectorAll('button[id]')).map(b => b.id)
            });
          });
          out.push({
            group: '(root-level buttons)',
            buttons: Array.from(document.querySelectorAll('#moreMenu > button[id]')).map(b => b.id)
          });
          return out;
        } catch (e) { return []; }
      }
    });
  } catch (e) {}
  // Test hooks for the QA sweeps (memory / layout probes).
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { qaLoad: (u, i) => loadUrl(u, i), qaLayout: (n) => { layoutCount = n; try { layoutAutoFit = false; } catch (e) {} applyLayout(); } }); } catch (e) {}
