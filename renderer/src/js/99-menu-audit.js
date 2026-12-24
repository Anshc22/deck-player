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
  // Curated menu: the actions worth one click, in task order. Everything
  // else (palette mirrors, settings-ish knobs, duplicates) lives in the
  // "More commands" section, which only shows while searching the menu —
  // still pinnable, still in Ctrl+K, just not in the way.
  const MENU_PLAN = [
    ['Playback', ['syncToggle', 'syncSeekBtn', 'resumeAllBtn', 'sleepBtn', 'audioOnlyToggle', 'mixerToggle', 'nowPlayingBtn', 'dvrBtn', 'videoMarkerAddBtn', 'videoMarkersBtn', 'songIdBtn', 'lfPrivBtn', 'shareTsBtn']],
    ['Library', ['queueToggleBtn', 'playQueueOpenBtn', 'tvLibraryBtn', 'playlistsBtn', 'wlAddBtn', 'relatedBtn', 'smartFillBlockBtn', 'historyBtn', 'historySearchBtn', 'tgBtn', 'hlBtn', 'ytPlImportBtn', 'lfOffBtn', 'msBtn', 'tnBtn', 'trSearchBtn']],
    ['Chat & live', ['xFeedToggle', 'chatAllToggle', 'detachChatBtn', 'dggBtn', 'mnBtn', 'ewBtn', 'lgBtn', 'hlHiBtn', 'evBtn', 'smartLiveBtn', 'queueLiveBtn']],
    ['View & windows', ['fullscreenSlotBtn', 'theaterBtn', 'slotTheaterBtn', 'miniToggle', 'pinToggle', 'switchDisplayBtn', 'gridResetBtn', 'gridHandlesBtn', 'wdBtn', 'wallBtn', 'controlBtn']],
    ['Discover', ['vodBrowserBtn', 'torrentBrowserBtn', 'homeFeedBtn', 'catBtn', 'podBtn', 'lyrBtn', 'cbBtn', 'cdBtn', 'kcBtn', 'esBtn', 'dggBsBtn', 'podMemBtn']],
    ['AI', ['localTranscriptsBtn', 'aiMenuRecap', 'aiMenuChapters', 'aiMenuTranscript', 'aiMenuSearch']],
    ['Recording & capture', ['recordSlotBtn', 'recAudioBtn', 'mtRecBtn', 'recSchedBtn', 'recMarkerBtn', 'recMarkersBtn', 'clipBufferBtn', 'clipSaveBtn', 'screenshotBtn', 'comBtn', 'lfDlBtn']],
    ['Picture-in-picture', ['pipBtn', 'pipChatBtn', 'pipAllBtn', 'pipFollowBtn', 'pipCloseBtn']],
    ['Spotify', ['spRemoteToggle', 'spotifyLoginBtn', 'spotifyLogoutBtn']],
    ['Tools & app', ['prfBtn', 'obsBtn', 'storeBtn', 'memoryBtn', 'netHealthBtn', 'netPill', 'adHistBtn', 'lfContBtn', 'pfTqBtn', 'shortcutsBtn', 'commandsBtn', 'pfDiagBtn', 'pfDiagDlBtn', 'updateBtn', 'safeBtn']]
  ];
  const MENU_COLLAPSED_DEFAULT = new Set(['Recording & capture', 'Picture-in-picture', 'Spotify', 'Tools & app']);
  // Search-only: setup lives in Settings (AI, replay buffer, reset), the live
  // wall duplicates "Open all live favorites", window snaps live in
  // Settings ▸ Hotkeys & windows.
  const MENU_DEMOTE = ['aiMenuSetup', 'recBufBtn', 'cfgResetBtn', 'wallBtn2', 'snapLeftBtn', 'snapRightBtn', 'snapCenterBtn', 'rememberWindowBtn'];
  // Older section names (regex fallback, boot organizer) fold into the plan's.
  const MENU_RENAME = { 'View & slots': 'View & windows', 'Windows': 'View & windows', 'Notes': 'Library', 'Sources & events': 'Library', 'Automation': 'Tools & app', 'App & help': 'Tools & app', 'Tools & more': 'Tools & app' };
  const MENU_EXTRA = 'More commands';
  const MENU_PLAN_SEC = {};
  const MENU_PLAN_RANK = {};
  MENU_PLAN.forEach(([sec, ids]) => ids.forEach((id, k) => { MENU_PLAN_SEC[id] = sec; MENU_PLAN_RANK[id] = k; }));
  // The search-only section (palette mirrors + demoted actions).
  function deckMenuExtraSec() {
    const menu = document.getElementById('moreMenu');
    if (!menu) return null;
    let sec = document.getElementById('moreExtra');
    if (sec) return sec;
    sec = document.createElement('div');
    sec.className = 'menu-section menu-sec-extra';
    sec.id = 'moreExtra';
    const g = document.createElement('div');
    g.className = 'menu-group-label';
    g.textContent = MENU_EXTRA;
    sec.appendChild(g);
    menu.appendChild(sec);
    return sec;
  }
  function menuAudit() {
    try {
      const menu = document.getElementById('moreMenu');
      if (!menu) return false;
      // Ensure an id on every button (id-less ones are invisible to Ctrl+K).
      let anon = 0;
      menu.querySelectorAll('button:not([id])').forEach(b => {
        b.id = 'menuAuto' + (++anon) + Date.now().toString(36);
      });
      const secLabelText = (g) => {
        if (!g) return '';
        if (g.dataset.secName) return g.dataset.secName;
        const clone = g.cloneNode(true);
        clone.querySelectorAll('.menu-sec-cnt').forEach(el => el.remove());
        const txt = clone.textContent.trim();
        if (txt) g.dataset.secName = txt;
        return txt;
      };
      // Index existing labeled sections (inside columns or root).
      const sections = {};
      menu.querySelectorAll('.menu-section').forEach(sec => {
        const g = sec.querySelector('.menu-group-label');
        const name = secLabelText(g);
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
        g.dataset.secName = name;
        g.textContent = name;
        sec.appendChild(g);
        (cols.length ? cols[cols.length - 1] : menu).appendChild(sec);
        sections[name] = sec;
        return sec;
      };
      const catOf = (b) => {
        if (MENU_PLAN_SEC[b.id]) return MENU_PLAN_SEC[b.id];
        const hay = ((b.id || '') + ' ' + (b.textContent || '') + ' ' + (b.title || '')).toLowerCase();
        for (const [re, name] of MENU_CATS) if (re.test(hay)) return MENU_RENAME[name] || name;
        return 'Tools & app';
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:128', e); }
      });
      adopted.forEach(lab => { try { lab.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:130', e); } });
      // Curated placement: planned ids go to their section, demoted ones to
      // the search-only section, and anything filed under a retired section
      // name is re-filed.
      const extra = deckMenuExtraSec();
      menu.querySelectorAll('button[id]').forEach(b => {
        try {
          if (b.id === 'moreBtn' || b.closest('#moreExtra') && !MENU_PLAN_SEC[b.id]) return;
          if (MENU_DEMOTE.indexOf(b.id) >= 0) { if (extra && b.parentElement !== extra) extra.appendChild(b); return; }
          const cur = b.parentElement && b.parentElement.classList.contains('menu-section') ? b.parentElement : null;
          const g = cur && cur.querySelector('.menu-group-label');
          const curName = secLabelText(g);
          const want = MENU_PLAN_SEC[b.id] || (MENU_RENAME[curName] ? catOf(b) : '');
          if (want && want !== curName) ensureSec(want).appendChild(b);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:144', e); }
      });
      if (extra && extra.parentElement !== menu) menu.appendChild(extra);
      else if (extra && extra !== menu.lastElementChild) menu.appendChild(extra);
      // Drop emptied sections (labeled ones too: retired names leave shells).
      menu.querySelectorAll('.menu-section').forEach(sec => {
        try {
          if (sec === extra) return;
          if (!sec.querySelector('button')) sec.remove();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:153', e); }
      });
      // Planned actions keep the plan's order (related items side by side);
      // when A–Z sort is enabled, every action within each section sorts A–Z.
      const labelOf = (el) => {
        if (el && el.id === 'netPill') return 'Measure speed now';
        return String((el && el.textContent) || '').replace(/^[^A-Za-z0-9]+/, '').trim() || String((el && el.textContent) || '').trim();
      };
      const az = (a, b) => labelOf(a).localeCompare(labelOf(b), undefined, { sensitivity: 'base' });
      const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      menu.querySelectorAll('.menu-section').forEach(sec => {
        try {
          const btns = Array.from(sec.querySelectorAll(':scope > button'));
          if (sortAz) {
            btns.sort(az);
          } else {
            btns.sort((a, b) => {
              const ra = a.id in MENU_PLAN_RANK ? MENU_PLAN_RANK[a.id] : 999;
              const rb = b.id in MENU_PLAN_RANK ? MENU_PLAN_RANK[b.id] : 999;
              return ra - rb || az(a, b);
            });
          }
          btns.forEach(b => {
            sec.appendChild(b);
            if (!b.title) {
              const t = labelOf(b);
              if (t) b.title = t;
            }
          });
          // Collapsible sub-categories so secondary tools don't overwhelm first-time users.
          const g = sec.querySelector(':scope > .menu-group-label');
          const visCount = btns.filter(b => !b.hidden && b.style.display !== 'none' && b.getAttribute('aria-hidden') !== 'true').length;
          btns.forEach(b => { if (!b.title && b.textContent && b.textContent.trim()) b.title = b.textContent.trim(); });
          if (g && sec !== extra && !g.dataset.dkCollapseWired) {
            g.dataset.dkCollapseWired = '1';
            const secName = secLabelText(g);
            if (MENU_COLLAPSED_DEFAULT.has(secName) && !sec.dataset.dkUserExpanded) {
              sec.classList.add('menu-sec-collapsed');
            }
            g.setAttribute('role', 'button');
            g.setAttribute('tabindex', '0');
            g.setAttribute('aria-expanded', sec.classList.contains('menu-sec-collapsed') ? 'false' : 'true');
            let cnt = g.querySelector('.menu-sec-cnt');
            if (!cnt) {
              cnt = document.createElement('span');
              cnt.className = 'menu-sec-cnt';
              g.appendChild(cnt);
            }
            cnt.textContent = String(visCount);
            const toggle = (ev) => {
              ev.preventDefault(); ev.stopPropagation();
              const nextCollapsed = !sec.classList.contains('menu-sec-collapsed');
              sec.classList.toggle('menu-sec-collapsed', nextCollapsed);
              sec.dataset.dkUserExpanded = nextCollapsed ? '' : '1';
              g.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
            };
            g.addEventListener('click', toggle);
            g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') toggle(ev); });
          } else if (g) {
            const cnt = g.querySelector('.menu-sec-cnt');
            if (cnt) cnt.textContent = String(visCount);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:167', e); }
      });
      // Expand all collapsed sub-categories while searching the More menu.
      const ms = document.getElementById('moreSearch');
      if (ms && !ms.dataset.dkCollapseSearchWired) {
        ms.dataset.dkCollapseSearchWired = '1';
        ms.addEventListener('input', () => {
          menu.classList.toggle('menu-searching', !!String(ms.value || '').trim());
        });
      }
      try { menuBalance(menu); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:169', e); }
      try { if (typeof deckApplyIconsSoon === 'function') deckApplyIconsSoon(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:170', e); }
      try { deckInstallModalHelp(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:modalHelp', e); }
      return true;
    } catch (e) { return false; }
  }
  // ——— Universal "?" hover description icon in every modal/dialog header ———
  const DECK_MODAL_HELP_MAP = {
    settingsModal: 'Configure playback, audio, chat, appearance, accounts, AI, shortcuts, and backups.',
    vodModal: 'Browse and filter past broadcasts (VODs) across Twitch, Kick, and YouTube channels.',
    historyModal: 'View your watch history, search past streams/videos, and jump back to where you left off.',
    playlistsModal: 'Create, organize, import, and play custom playlists of streams, videos, and local files.',
    memoryModal: 'Inspect Deck memory usage, active slots, caches, and free resources.',
    netHealthModal: 'Monitor network speed history, latency, and connection stability over time.',
    storeModal: 'Manage Deck storage, cached thumbnails, recordings, and offline files.',
    hdrModal: 'Pin, unpin, reorder, and group quick-action buttons in the top header bar.',
    playQueueModal: 'Manual play-next queue for videos and local files that automatically hand off when a slot ends.',
    shortcutsModal: 'View and customize keyboard shortcuts across Deck.',
    cheatModal: 'Quick reference of all active keyboard shortcuts.',
    markersModal: 'Manage saved timestamp bookmarks across your videos and streams.',
    clipsModal: 'Browse, preview, and open popular clips from Twitch and Kick.'
  };
  function deckModalHelpDescribe(modal, titleText) {
    const id = (modal && modal.id) || (modal && modal.parentElement && modal.parentElement.id) || '';
    if (id && DECK_MODAL_HELP_MAP[id]) return DECK_MODAL_HELP_MAP[id];
    const t = String(titleText || '').trim();
    const low = t.toLowerCase();
    if (/library health/.test(low)) return 'Scans saved links, favorites, and history for deleted, private, or duplicate items.';
    if (/settings/.test(low)) return DECK_MODAL_HELP_MAP.settingsModal;
    if (/vod/.test(low)) return DECK_MODAL_HELP_MAP.vodModal;
    if (/history|stats/.test(low)) return DECK_MODAL_HELP_MAP.historyModal;
    if (/playlist/.test(low)) return DECK_MODAL_HELP_MAP.playlistsModal;
    if (/queue/.test(low)) return DECK_MODAL_HELP_MAP.playQueueModal;
    if (/network/.test(low)) return DECK_MODAL_HELP_MAP.netHealthModal;
    if (/memory|resource/.test(low)) return DECK_MODAL_HELP_MAP.memoryModal;
    if (/storage/.test(low)) return DECK_MODAL_HELP_MAP.storeModal;
    if (/shortcut|cheat/.test(low)) return DECK_MODAL_HELP_MAP.shortcutsModal;
    if (/header|customize/.test(low)) return DECK_MODAL_HELP_MAP.hdrModal;
    if (/marker/.test(low)) return DECK_MODAL_HELP_MAP.markersModal;
    if (/clip/.test(low)) return DECK_MODAL_HELP_MAP.clipsModal;
    if (/podcast/.test(low)) return 'Browse, follow, and play podcasts and audiobooks with saved progress.';
    if (/esports/.test(low)) return 'View live and upcoming esports matches and jump directly into their streams.';
    if (/transcript|caption/.test(low)) return 'View, search, sync, or generate transcripts and captions for the active video.';
    if (/chapter/.test(low)) return 'Browse or generate clickable timestamp chapters for the active video.';
    const hint = modal && modal.querySelector('.sub, .hint, .modal-sub, p');
    const hintTxt = hint ? String(hint.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (hintTxt && hintTxt.length >= 16 && hintTxt.length <= 180) return hintTxt;
    return t ? ('Manage options and actions for ' + t + '.') : 'Shows details and controls for this dialog.';
  }
  function deckDecorateModalHeaders(root) {
    try {
      const scope = root && root.querySelectorAll ? root : document;
      const attach = (container, heading, insideHeading) => {
        if (!container || !heading || container.querySelector('.dk-modal-help')) return;
        const titleTxt = String(heading.textContent || '').replace(/\s+/g, ' ').trim();
        if (!titleTxt) return;
        const modal = container.closest('.modal, .sub-modal, dialog, .modal-backdrop') || container.parentElement;
        const desc = deckModalHelpDescribe(modal, titleTxt);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dk-modal-help';
        btn.textContent = '?';
        btn.title = desc;
        btn.setAttribute('data-tip', desc);
        btn.setAttribute('aria-label', 'About ' + titleTxt + ': ' + desc);
        btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
        if (insideHeading) heading.appendChild(btn);
        else heading.insertAdjacentElement('afterend', btn);
      };
      scope.querySelectorAll('.modal-head, .sub-modal > header, .modal > header, dialog > header, .pq-head').forEach((hdr) => {
        const heading = hdr.querySelector('h1, h2, h3, h4, .modal-title, .pq-title, strong');
        attach(hdr, heading, false);
      });
      scope.querySelectorAll('.modal > h2, .modal > h3, .sub-modal > h2, .sub-modal > h3, dialog > h2').forEach((h) => {
        attach(h, h, true);
      });
    } catch (_e) { deckDebugCatch('99-menu-audit', _e); }
  }
  let deckModalHelpInstalled = false;
  function deckInstallModalHelp() {
    if (deckModalHelpInstalled) return;
    deckModalHelpInstalled = true;
    deckDecorateModalHeaders(document);
    try {
      // Decorate only the dialog that changed, never the whole document: a plain
      // body-wide observer re-scanned every modal head on each chat row / thumbnail
      // / queue insert (top UI-thread cost while video plays).
      let raf = 0;
      const pending = new Set();
      const MODAL_SEL = '.modal, .sub-modal, dialog, .modal-backdrop';
      const HEAD_SEL = '.pq-head, .modal-head, .sub-modal > header, .modal > header, dialog > header';
      const modalOf = (el) => (el && el.closest ? el.closest(MODAL_SEL) : null);
      const queueKnown = (el) => {
        if (!el || el.nodeType !== 1) return false;
        const inside = modalOf(el);
        if (inside) { pending.add(inside); return true; }
        if (el.matches && el.matches(MODAL_SEL)) { pending.add(el); return true; }
        if (el.closest && el.closest(HEAD_SEL)) { const head = el.closest(HEAD_SEL); pending.add(modalOf(head) || head.parentElement || head); return true; }
        return false;
      };
      const queueAdded = (el) => {
        if (queueKnown(el)) return;
        if (!el || el.nodeType !== 1 || !el.querySelector) return;
        const hit = el.querySelector(MODAL_SEL + ', ' + HEAD_SEL);
        if (hit) pending.add(modalOf(hit) || hit.parentElement || hit);
      };
      const SKIP_LIST_SEL = '.vb-grid, .vb-pager, .vb-picks, .vb-live, .vb-results, #queueList, #favChips, #chips, .dk-home';
      new MutationObserver((muts) => {
        for (const m of muts) {
          const t = m.target && (m.target.nodeType === 1 ? m.target : m.target.parentElement);
          if (t && t.closest && t.closest(SKIP_LIST_SEL)) continue;
          if (t) queueKnown(t);
          for (const n of m.addedNodes || []) queueAdded(n);
        }
        if (!pending.size || raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const roots = Array.from(pending);
          pending.clear();
          for (const r of roots) if (r.isConnected) deckDecorateModalHeaders(r);
        });
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    } catch (_e) { deckDebugCatch('99-menu-audit', _e); }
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
    const inCols = (k) => k.classList && k.classList.contains('menu-section') && !k.classList.contains('menu-sec-extra');
    cols.forEach(c => Array.from(c.children).forEach(k => { if (inCols(k)) secs.push(k); }));
    Array.from(menu.children).forEach(k => { if (inCols(k)) secs.push(k); });
    // Most used first; Tools & app last.
    const ORDER = MENU_PLAN.map(p => p[0]);
    const rank = (sec) => { const g = sec.querySelector('.menu-group-label'); const n = g ? (g.dataset.secName || g.textContent.trim()) : ''; const k = ORDER.indexOf(n); return k < 0 ? ORDER.length - 1.5 : k; };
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
        mk('aiMenuRecap', 'AI recap', 'Summarize the active video with seekable moments', () => { try { aiRecap(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:224', e); } }),
        mk('aiMenuTranscript', 'Active transcript…', 'Fetch or paste the active slot transcript, search within', () => { try { transcriptOpen(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:225', e); } }),
        mk('aiMenuChapters', 'AI chapters…', 'Generate fresh topic chapters, replacing earlier AI chapters', () => { try { aiChapters(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:226', e); } }),
        mk('aiMenuSearch', 'AI smart search…', 'Describe what to watch; AI ranks your library', () => { try { aiSmartSearch(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:227', e); } }),
        mk('aiMenuSetup', 'AI setup…', 'Key, endpoint, model (Settings → AI)', () => { try { aiOpenSettings(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:228', e); } })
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
  setTimeout(() => { try { menuAiButtons(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:253', e); } try { menuAudit(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:253', e); } }, 2500);
  document.addEventListener('click', (e) => {
    try {
      if (e.target && e.target.closest && e.target.closest('#moreBtn')) {
        setTimeout(() => { try { menuAudit(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:257', err); } }, 60);
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:259', err); }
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
    playQueueOpenBtn: { on: () => { try { return !!(window.DeckPlayQueue && window.DeckPlayQueue.isOpen()); } catch (e) { return null; } } },
    gridHandlesBtn: { on: () => { try { return !!DECK_GRID.handles; } catch (e) { return null; } } }
  };
  // Menu items that only act (or ask the system), never open a dialog: no "…".
  const NO_DOTS = { lfDlBtn: 'Download active slot for offline', pfDiagBtn: 'Diagnostics: copy bundle', dvrBtn: 'DVR: pause / resume live' };
  let tgBusy = false;
  function tgSetLabel(b, label) {
    if (!label) return;
    const ic = b.querySelector(':scope > .dk-ic');
    const pin = b.querySelector(':scope > .menu-pin');
    const cur = Array.from(b.childNodes).filter(n => n !== ic && n !== pin).map(n => n.textContent).join('').trim();
    if (cur === label) return;
    b.textContent = label;
    if (ic) b.insertBefore(ic, b.firstChild);
    if (pin) b.appendChild(pin);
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:311', e); }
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:330', e); }

  // ——— More menu: items that cannot act right now are disabled, with why ———
  // Evaluated each time the menu opens; switched back on when it closes, so
  // the buttons stay scriptable (palette, tests) outside the menu.
  function naYouTube() {
    try { const s = slots[activeSlot]; return s && s.parsed && s.parsed.kind === 'youtube' && s.parsed.id ? '' : 'Needs a YouTube video in the active slot'; } catch (e) { return ''; }
  }
  function naTranscriptMedia() {
    try { if ((typeof plVideo === 'function' && plVideo(activeSlot)) || (typeof deckLocalReal === 'function' && deckLocalReal(slots[activeSlot]?.url))) return ''; } catch (_e) { deckDebugCatch('99-menu-audit', _e); }
    return naYouTube() ? 'Needs a YouTube video or a local audio/video file in the active slot' : '';
  }
  const MENU_NEEDS = {
    aiMenuRecap: naTranscriptMedia, aiMenuTranscript: naTranscriptMedia, aiMenuChapters: naTranscriptMedia,
    gridResetBtn: () => (layoutCount < 2 ? 'Needs 2+ streams in the grid' : ''),
    gridHandlesBtn: () => (layoutCount < 2 ? 'Needs 2+ streams in the grid' : ''),
    clipSaveBtn: () => { try { return deckClip.on ? '' : 'Turn on Clip buffer first (Alt+Shift+B)'; } catch (e) { return ''; } },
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:369', e); }
  // Header Focus: dimmed with the reason while there is nothing to focus
  // between (a click still explains it, as before).
  function focusNa() {
    try {
      const b = document.getElementById('focusToggle');
      if (!b) return;
      const n = loadedSlotCount();
      const gridN = typeof layoutCount === 'number' ? layoutCount : 0;
      const na = !focusMode && (n < 1 || gridN < 2);
      // Dimmed, not disabled: a click still says why (and scripts can press it).
      const was = b.classList.contains('is-na');
      b.classList.toggle('is-na', na);
      if (na) b.title = n < 1 ? 'Load a stream first' : 'Needs 2+ slots in the grid';
      else if (was) b.title = 'Focus the active slot — dims the others (Alt+D)';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:383', e); }
  }
  try {
    const __chromeNa = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; const r = __chromeNa.apply(this, arguments); focusNa(); tgPaintSoon(); return r; };
    focusNa();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:389', e); }
  window.addEventListener('deck-actions-sort-changed', () => {
    try { menuAudit(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:sort-changed', e); }
  });
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      menuAudit: () => menuAudit(),
      actionsSortAz: (v) => (v === undefined ? (typeof deckActionsSortAz === 'function' && deckActionsSortAz()) : (typeof deckActionsSortAzSet === 'function' ? deckActionsSortAzSet(!!v) : false)),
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:411', e); }
  // Test hooks for the QA sweeps (memory / layout probes).
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { qaLoad: (u, i) => loadUrl(u, i), qaLayout: (n) => { layoutCount = n; try { layoutAutoFit = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:413', e); } applyLayout(); } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-menu-audit:413', e); }
