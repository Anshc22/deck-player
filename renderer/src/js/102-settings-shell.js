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
        } catch (e) {}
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
    try { Object.assign(DECK_SECTION_ICONS, { 'ads': 'volume', 'subtitles': 'captions', 'streams': 'wifi', 'accounts': 'login', 'keyboard': 'keyboard' }); deckApplyIcons(); } catch (e) {}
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
        } catch (e) {}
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
          el.classList.toggle('set-dep-off', !on);
          if (on) el.removeAttribute('inert'); else el.setAttribute('inert', '');
        } catch (e) {}
      });
    }
    modal.addEventListener('change', (e) => { try { if (e.target && e.target.id && modal.querySelector('[data-dep="' + e.target.id + '"]')) applyDeps(); } catch (err) {} });
    function stickyH() { const w = modal.querySelector('.settings-search-wrap'); return w ? w.offsetHeight : 0; }
    function buildNav() {
      nav.innerHTML = '<div class="set-nav-title">Settings</div>';
      sections().forEach((sec) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'set-nav-item';
        const ic = sec.querySelector('.dk-ic');
        b.innerHTML = (ic ? ic.outerHTML : '') + '<span></span>';
        b.querySelector('span').textContent = (sec.textContent || '').replace(/\s+/g, ' ').replace(/\s*\(.*\)\s*$/, '').trim();
        b.title = b.querySelector('span').textContent;
        b._sec = sec;
        b.addEventListener('click', () => go(sec));
        nav.appendChild(b);
      });
      spy();
    }
    function go(sec) {
      try {
        const inp = document.getElementById('settingsSearch');
        if (inp && inp.value) { inp.value = ''; try { deckFilterSettings(); } catch (e) {} }
        if (sec.classList.contains('collapsed')) sec.click();
        const top = Math.max(0, sec.offsetTop - stickyH() - 6);
        // Long jumps land at once: a smooth scroll across the whole list lags.
        const far = Math.abs(top - modal.scrollTop) > modal.clientHeight;
        modal.scrollTo({ top, behavior: far ? 'auto' : 'smooth' });
      } catch (e) {}
    }
    let raf = 0;
    function spy() {
      raf = 0;
      try {
        const y = modal.scrollTop + stickyH() + Math.min(160, modal.clientHeight * 0.22);
        let cur = null;
        sections().forEach((s) => { if (s.offsetParent && s.offsetTop <= y) cur = s; });
        if (!cur) cur = sections()[0];
        // Bottom of the list: the last section is the one being read.
        if (modal.scrollTop + modal.clientHeight >= modal.scrollHeight - 4) { const all = sections().filter(s => s.offsetParent); cur = all[all.length - 1] || cur; }
        nav.querySelectorAll('.set-nav-item').forEach((b) => b.classList.toggle('on', b._sec === cur));
      } catch (e) {}
    }
    modal.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(spy); }, { passive: true });
    rowify();
    splitLabels();
    buildNav();
    applyDeps();
    try {
      const sb = document.getElementById('settingsBtn');
      // Rows / icons other features add later are picked up on every open.
      // Every open starts at the top (a deep link scrolls after this).
      if (sb) sb.addEventListener('click', () => {
        try { modal.scrollTop = 0; } catch (e) {}
        setTimeout(applyDeps, 0);
        setTimeout(() => { rowify(); splitLabels(); buildNav(); applyDeps(); }, 200);
      });
    } catch (e) {}
    // While filtering, a shortcut group heading shows only with a visible row.
    function scGroupsFilter() {
      try {
        const q = ((document.getElementById('settingsSearch') || {}).value || '').trim();
        document.querySelectorAll('#shortcutList .sc-group').forEach((h) => {
          let el = h.nextElementSibling, any = false;
          while (el && !el.classList.contains('sc-group')) { if (el.style.display !== 'none') { any = true; break; } el = el.nextElementSibling; }
          h.style.display = !q || any ? '' : 'none';
        });
      } catch (e) {}
    }
    try {
      const __filterShell = deckFilterSettings;
      deckFilterSettings = function() { const r = __filterShell.apply(this, arguments); scGroupsFilter(); return r; };
      const si = document.getElementById('settingsSearch');
      if (si) si.addEventListener('input', scGroupsFilter);
    } catch (e) {}
    try { window.__deck25 = Object.assign({}, window.__deck25, { setDeps: () => { applyDeps(); return Array.from(modal.querySelectorAll('.set-dep-off')).length; } }); } catch (e) {}
    try { const si = document.getElementById('settingsSearch'); if (si) si.addEventListener('input', () => { if (!raf) raf = requestAnimationFrame(spy); }); } catch (e) {}
  })();
