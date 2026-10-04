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
      try { if (typeof deckApplyIconsSoon === 'function') deckApplyIconsSoon(); } catch (e) {}
      return true;
    } catch (e) { return false; }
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
