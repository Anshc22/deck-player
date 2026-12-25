  // ═══ Settings: section sidebar + one row layout ═══
  // The settings list is long; a sidebar names every section, jumps to it
  // (expanding it if collapsed) and follows the scroll. Stacked "label above
  // a full-width control" pairs become the same label-left / control-right
  // rows as everything else.
  (function() {
    const bd = document.getElementById('settingsModal');
    const modal = bd && bd.querySelector(':scope > .modal');
    if (!bd || !modal || bd.querySelector('.set-shell')) return;
    function rowify() {
      Array.from(modal.children).forEach((lab) => {
        try {
          if (lab.tagName !== 'LABEL' || !lab.htmlFor) return;
          const c = lab.nextElementSibling;
          if (!c || c.id !== lab.htmlFor) return;
          const t = String(c.type || '').toLowerCase();
          const ok = c.tagName === 'SELECT' || (c.tagName === 'INPUT' && /^(text|number|password|search|url|time|color|range)$/.test(t));
          if (!ok) return;
          const row = document.createElement('div');
          row.className = 'row set-row' + (c.tagName === 'INPUT' && /^(text|password|url|search)$/.test(t) ? ' set-row-wide' : '');
          if (lab.style.display === 'none' && c.style.display === 'none') row.style.display = 'none';
          lab.parentNode.insertBefore(row, lab);
          row.appendChild(lab);
          row.appendChild(c);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:25', e); }
      });
    }
    const shell = document.createElement('div');
    shell.className = 'set-shell';
    const nav = document.createElement('nav');
    nav.className = 'set-nav';
    nav.setAttribute('aria-label', 'Settings sections');
    bd.insertBefore(shell, modal);
    shell.appendChild(nav);
    shell.appendChild(modal);
    function sections() { return Array.from(modal.querySelectorAll(':scope > .settings-section')); }
    // Sections added or renamed by the audit get an icon too.
    try { Object.assign(DECK_SECTION_ICONS, { 'ads': 'volume', 'subtitles': 'captions', 'streams': 'wifi', 'accounts': 'login', 'keyboard': 'keyboard', 'chat': 'chat', 'audio': 'headphones', 'cloud sync': 'sync' }); deckApplyIcons(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:38', e); }
    // Long one-sentence labels: a short name plus a dim hint line under it.
    // Splits at a trailing "(…)", else at " — " or ": ".
    function splitLabels() {
      modal.querySelectorAll('.row > label').forEach((lab) => {
        try {
          if (lab.querySelector('.set-hint, input, select, button')) return;
          const txt = (lab.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt.length <= 48) return;
          // Every candidate split; the one leaving the shortest name wins.
          const cands = [];
          const m = txt.match(/^(.{3,}?)\s*\(([^()]+)\)$/);
          if (m) cands.push([m[1], m[2]]);
          [' — ', ': '].forEach((sep) => { const at = txt.indexOf(sep); if (at >= 3) cands.push([txt.slice(0, at), txt.slice(at + sep.length)]); });
          if (!cands.length) return;
          cands.sort((x, y) => x[0].length - y[0].length);
          const head = cands[0][0], tail = cands[0][1];
          if (!tail) return;
          const sm = document.createElement('small');
          sm.className = 'set-hint';
          sm.textContent = tail.charAt(0).toUpperCase() + tail.slice(1);
          lab.textContent = head + ' ';
          lab.appendChild(sm);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:61', e); }
      });
    }
    // Rows that only matter while another setting is on (data-dep="<id>").
    function depOn(id) {
      const p = document.getElementById(id);
      if (!p) return true;
      if (p.type === 'checkbox') return !!p.checked;
      return ['off', '', '0'].indexOf(String(p.value)) < 0;
    }
    function applyDeps() {
      modal.querySelectorAll('[data-dep]').forEach((el) => {
        try {
          const on = depOn(el.getAttribute('data-dep'));
          const wantOff = !on;
          if (el.classList.contains('set-dep-off') !== wantOff) el.classList.toggle('set-dep-off', wantOff);
          if (on) { if (el.hasAttribute('inert')) el.removeAttribute('inert'); }
          else { if (!el.hasAttribute('inert')) el.setAttribute('inert', ''); }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:77', e); }
      });
    }
    modal.addEventListener('change', (e) => { try { if (e.target && e.target.id && modal.querySelector('[data-dep="' + e.target.id + '"]')) applyDeps(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:80', err); } });
    bd.classList.add('settings-pages');
    let pinned = sections()[0] || null;
    let raf = 0;
    const sectionSelect = document.createElement('select');
    sectionSelect.className = 'set-section-select';
    sectionSelect.setAttribute('aria-label', 'Settings section');
    sectionSelect.addEventListener('change', () => {
      const btns = [...nav.querySelectorAll('.set-nav-item')];
      const hit = btns[Number(sectionSelect.value)];
      if (hit && hit._sec) go(hit._sec);
    });
    const nameOf = sec => (sec.textContent || '').replace(/\s+/g, ' ').replace(/\s*\(.*\)\s*$/, '').trim();
    let rowOrderSeq = 0;
    function rowLabelOf(row) {
      const lab = row.querySelector('label');
      if (lab) {
        const clone = lab.cloneNode(true);
        clone.querySelectorAll('.set-hint, small, input, select, button').forEach(n => n.remove());
        const t = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) return t;
      }
      return (row.textContent || '').replace(/\s+/g, ' ').trim();
    }
    function sortSectionRows() {
      const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      const kids = Array.from(modal.children);
      let i = 0;
      const flushGroup = (group, anchor) => {
        if (group.length < 2) return;
        const desired = group.slice().sort((a, b) => sortAz
          ? rowLabelOf(a).localeCompare(rowLabelOf(b), undefined, { sensitivity: 'base' })
          : (+a.dataset.setOrigOrder - +b.dataset.setOrigOrder));
        if (!desired.every((el, idx) => el === group[idx])) {
          let prev = anchor;
          desired.forEach((el) => {
            if (prev.nextSibling !== el) modal.insertBefore(el, prev.nextSibling);
            prev = el;
          });
        }
      };
      while (i < kids.length) {
        if (!kids[i].classList.contains('settings-section')) { i++; continue; }
        let j = i + 1;
        while (j < kids.length && !kids[j].classList.contains('settings-section') && !kids[j].classList.contains('actions') && kids[j].id !== 'settingsNoMatch') j++;
        // Sort only within contiguous sortable .row runs inside each .set-sub
        // sub-group so sub-headings (Performance, Integrated browser, etc.)
        // never lose their rows and end up empty.
        let group = [];
        let anchor = kids[i];
        for (let k = i + 1; k < j; k++) {
          const el = kids[k];
          const isSortableRow = el.classList.contains('row') && !el.classList.contains('set-info') && !el.hasAttribute('data-dep');
          if (isSortableRow) {
            if (!group.length) anchor = el.previousElementSibling || kids[i];
            if (!el.dataset.setOrigOrder) el.dataset.setOrigOrder = String(++rowOrderSeq);
            group.push(el);
          } else {
            flushGroup(group, anchor);
            group = [];
          }
        }
        flushGroup(group, anchor);
        i = j;
      }
    }
    let cachedNavBtns = [];
    const SET_NAV_GROUPS = [
      ['Core', ['General', 'Appearance', 'Layout & behavior', 'Keyboard shortcuts', 'Animations']],
      ['Playback & Media', ['Playback', 'Audio', 'Video filters', 'Library', 'Live & channels', 'Screenshots & recordings']],
      ['Community & Feeds', ['Chat', 'Accounts', 'Integrations', 'Ads']],
      ['AI & Automation', ['AI', 'Automation', 'Notifications']],
      ['Data & System', ['Cloud sync', 'Backups', 'Date & time', 'Reliability', 'Updates & diagnostics']]
    ];
    function buildNav() {
      const raw = sections();
      const sortAz = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
      let orderedEntries = [];
      if (sortAz) {
        orderedEntries = raw.slice()
          .sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' }))
          .map(sec => ({ sec, group: '' }));
      } else {
        const byName = new Map(raw.map(sec => [nameOf(sec).toLowerCase(), sec]));
        const used = new Set();
        SET_NAV_GROUPS.forEach(([groupName, names]) => {
          names.forEach(n => {
            const sec = byName.get(n.toLowerCase());
            if (sec && !used.has(sec)) { used.add(sec); orderedEntries.push({ sec, group: groupName }); }
          });
        });
        raw.forEach(sec => {
          if (!used.has(sec)) orderedEntries.push({ sec, group: 'Data & System' });
        });
      }
      const all = orderedEntries.map(e => e.sec);
      if (!pinned || !all.includes(pinned)) pinned = all[0] || null;
      const existing = cachedNavBtns.length ? cachedNavBtns : Array.from(nav.querySelectorAll('.set-nav-item'));
      const sig = (sortAz ? 'az:' : 'grp:') + all.map(nameOf).join('|');
      if (nav._navSig === sig && existing.length === all.length &&
          all.every((sec, i) => existing[i]._sec === sec)) { cachedNavBtns = existing; spy(); return; }
      nav._navSig = sig;
      const navFrag = document.createDocumentFragment();
      const optFrag = document.createDocumentFragment();
      const title = document.createElement('div'); title.className = 'set-nav-title'; title.textContent = 'Settings';
      navFrag.append(title, sectionSelect);
      const nextBtns = [];
      let lastGroup = '';
      orderedEntries.forEach(({ sec, group }, index) => {
        if (group && group !== lastGroup) {
          const gh = document.createElement('div');
          gh.className = 'set-nav-group';
          gh.textContent = group;
          navFrag.append(gh);
          lastGroup = group;
        }
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'set-nav-item';
        const ic = sec.querySelector('.dk-ic');
        const label = nameOf(sec);
        b.innerHTML = (ic ? ic.outerHTML : deckIcon('gear')) + '<span></span>';
        b.querySelector('span').textContent = label; b.title = label; b._sec = sec;
        b.addEventListener('click', () => go(sec));
        b.addEventListener('keydown', event => {
          const keys = ['ArrowUp', 'ArrowDown', 'Home', 'End']; if (!keys.includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          const buttons = cachedNavBtns.length ? cachedNavBtns : [...nav.querySelectorAll('.set-nav-item')];
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
          buttons[next].focus(); go(buttons[next]._sec);
        });
        const option = document.createElement('option'); option.value = String(index); option.textContent = label; optFrag.append(option);
        navFrag.append(b);
        nextBtns.push(b);
      });
      cachedNavBtns = nextBtns;
      sectionSelect.replaceChildren(optFrag);
      nav.replaceChildren(navFrag);
      spy();
    }
    let goScrollRaf = 0;
    function go(sec) {
      if (!sec || sec.parentElement !== modal || !sec.classList.contains('settings-section')) return;
      pinned = sec;
      const inp = document.getElementById('settingsSearch');
      if (inp && inp.value) { inp.value = ''; deckFilterSettings(); }
      spy();
      if (modal.scrollTop !== 0) modal.scrollTop = 0;
      const hit = cachedNavBtns.find(button => button._sec === sec);
      if (hit) {
        cancelAnimationFrame(goScrollRaf);
        goScrollRaf = requestAnimationFrame(() => { goScrollRaf = 0; try { hit.scrollIntoView({ block: 'nearest' }); } catch (_) {} });
      }
    }
    function spy() {
      raf = 0;
      const query = (document.getElementById('settingsSearch')?.value || '').trim();
      let owner = null;
      const kids = modal.children;
      for (let i = 0; i < kids.length; i++) {
        const child = kids[i];
        const isSec = child.classList.contains('settings-section');
        if (isSec) owner = child;
        const utility = child.tagName === 'H2' || child.classList.contains('settings-search-wrap') || child.classList.contains('actions') || child.id === 'settingsNoMatch';
        const wantHide = !utility && owner !== pinned && !query;
        if (child.classList.contains('set-page-hidden') !== wantHide) child.classList.toggle('set-page-hidden', wantHide);
        if (isSec) {
          if (child.classList.contains('collapsed')) child.classList.remove('collapsed');
          if (child.hasAttribute('title')) child.removeAttribute('title');
        }
      }
      const wantSearch = !!query;
      if (bd.classList.contains('settings-searching') !== wantSearch) bd.classList.toggle('settings-searching', wantSearch);
      const navBtns = cachedNavBtns.length ? cachedNavBtns : [...nav.querySelectorAll('.set-nav-item')];
      let selIdx = -1;
      for (let i = 0; i < navBtns.length; i++) {
        const button = navBtns[i];
        const isPinned = button._sec === pinned;
        if (isPinned) selIdx = i;
        const on = isPinned && !query;
        if (button.classList.contains('on') !== on) button.classList.toggle('on', on);
        if (on) { if (button.getAttribute('aria-current') !== 'page') button.setAttribute('aria-current', 'page'); }
        else if (button.hasAttribute('aria-current')) button.removeAttribute('aria-current');
      }
      if (selIdx >= 0 && sectionSelect.value !== String(selIdx)) sectionSelect.value = String(selIdx);
    }
    window.deckSettingsSelect = go;
    // Keep the original fields as siblings: save, reset, search and links all
    // retain their existing node identities and handlers.
    const sectionFilter = deckFilterSettings;
    deckFilterSettings = function() { const result = sectionFilter.apply(this, arguments); spy(); return result; };
    modal.addEventListener('input', event => { if (event.target.id === 'settingsSearch') { spy(); modal.scrollTop = 0; } });
    new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; buildNav(); }); }).observe(modal, { childList: true });
    deckFilterSettings();
    // Utility actions are icon-only; the title/aria-label keeps the meaning
    // available to hover and screen readers. Text-heavy primary actions stay.
    const SETTINGS_ICON_BUTTONS = {
      aiGetKey: { icon: 'link', label: 'Get a key', text: true },
      aiImportCli: { icon: 'download', label: 'Import from CLI', text: true },
      aiKeyShow: { icon: 'eye', label: 'Show', text: true },
      aiKeyClear: { icon: 'trash', label: 'Remove', text: true },
      aiModelsRefresh: { icon: 'refresh', label: 'Refresh', text: true },
      aiTest: { icon: 'check', label: 'Test', text: true },
      notificationTestBtn: { icon: 'bell', label: 'Test notifications', text: true },
      settingsResetAll: { icon: 'undo', label: 'Reset all settings', text: true },
      cheatBtn: { icon: 'keyboard', label: 'Keyboard cheat sheet' },
      shortcutsReset: { icon: 'undo', label: 'Reset all shortcuts' },
      dateTimeReset: { icon: 'undo', label: 'Restore date/time defaults' }
    };
    function iconizeSettingsButtons() {
      try {
        if (typeof deckIcon !== 'function') return;
        Object.keys(SETTINGS_ICON_BUTTONS).forEach((id) => {
          const b = document.getElementById(id);
          if (!b || b.dataset.iconOnly) return;
          const cfg = SETTINGS_ICON_BUTTONS[id];
          const label = cfg.label || b.textContent.trim() || b.title || id;
          b.title = label;
          b.setAttribute('aria-label', label);
          b.innerHTML = deckIcon(cfg.icon);
          if (cfg.text) {
            b.dataset.iconOnly = 'text';
            b.classList.add('has-ic');
            b.appendChild(document.createTextNode(' ' + label));
          } else {
            b.dataset.iconOnly = '1';
            b.classList.add('icon-btn');
          }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:iconize', e); }
    }
    let lastShellSig = '';
    const shellSig = () => {
      try {
        const az = typeof deckActionsSortAz === 'function' ? (deckActionsSortAz() ? '1' : '0') : '0';
        return modal.children.length + ':' + az;
      } catch (_) { return ''; }
    };
    const refreshShell = (force) => {
      const sig = shellSig();
      if (!force && sig && sig === lastShellSig) { applyDeps(); return; }
      rowify();
      splitLabels();
      sortSectionRows();
      buildNav();
      applyDeps();
      iconizeSettingsButtons();
      lastShellSig = shellSig();
    };
    // Run once after all later parts have appended their Settings sections (Date & time, etc.).
    setTimeout(() => refreshShell(true), 0);
    window.addEventListener('deck-actions-sort-changed', () => {
      try { sortSectionRows(); buildNav(); spy(); lastShellSig = shellSig(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:sort-changed', e); }
    });
    try {
      const sb = document.getElementById('settingsBtn');
      // Rows / icons other features add later are picked up on open when the DOM changed.
      // Every open starts at the top (a deep link scrolls after this).
      let openRefreshRaf = 0;
      if (sb) sb.addEventListener('click', () => {
        try { if (modal.scrollTop !== 0) modal.scrollTop = 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:132', e); }
        cancelAnimationFrame(openRefreshRaf);
        openRefreshRaf = requestAnimationFrame(() => { openRefreshRaf = 0; refreshShell(false); });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:136', e); }
    // While filtering, a shortcut group heading shows only with a visible row.
    function scGroupsFilter() {
      try {
        const q = ((document.getElementById('settingsSearch') || {}).value || '').trim();
        document.querySelectorAll('#shortcutList .sc-group').forEach((h) => {
          let el = h.nextElementSibling, any = false;
          while (el && !el.classList.contains('sc-group')) { if (el.style.display !== 'none') { any = true; break; } el = el.nextElementSibling; }
          h.style.display = !q || any ? '' : 'none';
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:146', e); }
    }
    try {
      const __filterShell = deckFilterSettings;
      deckFilterSettings = function() { const r = __filterShell.apply(this, arguments); scGroupsFilter(); return r; };
      const si = document.getElementById('settingsSearch');
      if (si) si.addEventListener('input', scGroupsFilter);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:153', e); }
    try { window.__deck25 = Object.assign({}, window.__deck25, { setDeps: () => { applyDeps(); return Array.from(modal.querySelectorAll('.set-dep-off')).length; } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:154', e); }
    try { const si = document.getElementById('settingsSearch'); if (si) si.addEventListener('input', spy); } catch (e) { if (typeof deckWarn === 'function') deckWarn('102-settings-shell:155', e); }
  })();
