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
        modal.scrollTo({ top: Math.max(0, sec.offsetTop - stickyH() - 6), behavior: 'smooth' });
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
    buildNav();
    try {
      const sb = document.getElementById('settingsBtn');
      // Rows / icons other features add later are picked up on every open.
      if (sb) sb.addEventListener('click', () => setTimeout(() => { rowify(); buildNav(); }, 200));
    } catch (e) {}
    try { const si = document.getElementById('settingsSearch'); if (si) si.addEventListener('input', () => { if (!raf) raf = requestAnimationFrame(spy); }); } catch (e) {}
  })();
