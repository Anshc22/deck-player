  // ═══ Settings: deep links, Enter-to-jump, match count, change history ═══
  // deck://settings/<fieldId> (or deck://settings?q=<words>) opens Settings
  // at that row: from the URL bar, /settings <id|words>, another app, or the
  // link button each row shows on hover. Every Save diffs the fields against
  // what they held when Settings opened; changed rows land in "Recent"
  // (beside the filter box) with one-click Undo. Secrets (keys, tokens,
  // passwords) are logged masked and cannot be undone from the list.
  const SETX_KEY = 'deck_set_changes_v1';
  const SETX = { snap: null, touched: {}, undoing: false };
  const setxWait = (ms) => new Promise(r => setTimeout(r, ms));
  function setxBd() { return document.getElementById('settingsModal'); }
  function setxModal() { const bd = setxBd(); return bd && (bd.querySelector('.set-shell > .modal') || bd.querySelector('.modal')); }
  function setxIsField(el) {
    return !!(el && el.id && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el.id !== 'settingsSearch' && !el.closest('#settingsThemeHover') &&
      !/^(button|submit|reset|file|hidden|image)$/i.test(el.type || ''));
  }
  function setxFields() {
    const m = setxModal();
    return m ? Array.from(m.querySelectorAll('input[id], select[id], textarea[id]')).filter(setxIsField) : [];
  }
  function setxVal(el) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? '1' : '0';
    return String(el.value == null ? '' : el.value);
  }
  // "…Key" ids are API keys; "Keywords" / "Hotkeys" are ordinary settings.
  function setxSecret(el) { return el.type === 'password' || /token|secret|passw/i.test(el.id) || /(?:^key|[a-z]Key)(?:$|[A-Z\d_])/.test(el.id); }
  // The modal's direct child holding a field (its row).
  function setxTop(el) {
    const m = setxModal();
    let x = el;
    while (x && x.parentElement && x.parentElement !== m) x = x.parentElement;
    return x && x.parentElement === m ? x : null;
  }
  function setxSection(el) {
    let x = setxTop(el);
    while (x && !(x.classList && x.classList.contains('settings-section'))) x = x.previousElementSibling;
    return x || null;
  }
  function setxSecName(sec) { return sec ? String(sec.textContent || '').replace(/[\s▸▾]+/g, ' ').replace(/\s*\(.*\)\s*$/, '').trim().slice(0, 40) : ''; }
  function setxLabel(el) {
    try {
      let lab = null;
      try { lab = document.querySelector('#settingsModal label[for="' + CSS.escape(el.id) + '"]'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:43', e); }
      lab = lab || el.closest('label');
      let s = '';
      if (lab) {
        const c = lab.cloneNode(true);
        c.querySelectorAll('.set-hint, select, input, button, textarea').forEach(x => x.remove());
        s = c.textContent || '';
      }
      if (!s.trim()) {
        const top = setxTop(el);
        const l2 = top && top.querySelector('label');
        if (l2 && l2 !== lab) { const c2 = l2.cloneNode(true); c2.querySelectorAll('.set-hint, select, input, button').forEach(x => x.remove()); s = c2.textContent || ''; }
      }
      s = String(s.trim() || el.getAttribute('aria-label') || el.title || el.placeholder || el.id).replace(/\s+/g, ' ').trim();
      return s.slice(0, 80);
    } catch (e) { return el.id; }
  }
  function setxShow(el, v) {
    if (el.type === 'checkbox' || el.type === 'radio') return v === '1' ? 'on' : 'off';
    if (el.tagName === 'SELECT') { const o = Array.from(el.options).find(x => x.value === v); return o ? o.textContent.trim() : v; }
    return v === '' ? '(empty)' : String(v).slice(0, 60);
  }
  function setxLoad() { try { const a = JSON.parse(localStorage.getItem(SETX_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function setxSave(a) { try { localStorage.setItem(SETX_KEY, JSON.stringify((a || []).slice(0, 60))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:66', e); } }
  function setxSnapshot() {
    const o = {};
    setxFields().forEach((el) => { o[el.id] = setxVal(el); });
    SETX.snap = o;
    SETX.touched = {};
  }
  // Late syncers (async settings loads) settle after the first snapshot:
  // fields nobody touched yet take their settled value as the baseline.
  function setxSettle() {
    if (!SETX.snap) return;
    setxFields().forEach((el) => { if (!Object.prototype.hasOwnProperty.call(SETX.touched, el.id)) SETX.snap[el.id] = setxVal(el); });
  }
  function setxDiff() {
    const out = [];
    if (!SETX.snap) return out;
    setxFields().forEach((el) => {
      const was = Object.prototype.hasOwnProperty.call(SETX.touched, el.id) ? SETX.touched[el.id] : SETX.snap[el.id];
      if (was == null) return;
      const now = setxVal(el);
      if (was === now) return;
      // A radio's unchecking twin is noise: log the newly chosen one only.
      if (el.type === 'radio' && now === '0') return;
      const secret = setxSecret(el);
      out.push({
        at: Date.now(), id: el.id, label: setxLabel(el), sec: setxSecName(setxSection(el)),
        from: secret ? '' : was, to: secret ? '' : now,
        fromT: secret ? '••••' : setxShow(el, was), toT: secret ? (now ? '•••• (changed)' : '(cleared)') : setxShow(el, now),
        secret: secret || undefined, undo: SETX.undoing || undefined
      });
    });
    return out;
  }
  function setxRecord() {
    try {
      const d = setxDiff();
      if (d.length) setxSave(d.concat(setxLoad()));
      setxPaintRecent();
      // Save keeps Settings open: re-baseline cleanly so repeated saves
      // don't duplicate history and Review Changes / Undo see zero pending edits.
      setxSnapshot();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:104', e); }
  }
  function setxApply(el, v) {
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = v === '1';
    else el.value = v;
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:109', e); }
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:110', e); }
  }
  function setxFlash(row) {
    try {
      row.classList.add('pal-flash');
      setTimeout(() => { try { row.classList.remove('pal-flash'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:115', e); } }, 1800);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:116', e); }
  }
  function setxClearFilter() {
    const si = document.getElementById('settingsSearch');
    if (si && si.value) { si.value = ''; try { si.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:120', e); } }
  }
  async function setxEnsureOpen() {
    const bd = setxBd();
    if (!bd) return false;
    if (!bd.classList.contains('open')) {
      try { settingsBtn.click(); } catch (e) { return false; }
      for (let k = 0; k < 20 && !bd.classList.contains('open'); k++) await setxWait(50);
      // The shell rebuilds rows / sidebar 200 ms after opening.
      await setxWait(320);
    }
    return bd.classList.contains('open');
  }
  // Open Settings at a field id, a section name, or filtered by words.
  // Returns 'row' | 'section' | 'filter' | 'open' | false.
  async function setxOpenAt(target) {
    if (!(await setxEnsureOpen())) return false;
    const m = setxModal();
    const want = String(target || '').trim();
    if (!want) return 'open';
    let el = null;
    try { el = document.getElementById(want); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:141', e); }
    if (el && !(m && m.contains(el))) el = null;
    if (!el) {
      const low = want.toLowerCase();
      const secs = Array.from(m.querySelectorAll(':scope > .settings-section'));
      const sec = secs.find(s => setxSecName(s).toLowerCase() === low) || secs.find(s => setxSecName(s).toLowerCase().indexOf(low) === 0);
      if (sec) {
        setxClearFilter();
        if (typeof window.deckSettingsSelect === 'function') window.deckSettingsSelect(sec);
        if (sec.classList.contains('collapsed')) sec.click();
        sec.scrollIntoView({ block: 'start' });
        const stale = document.activeElement;
        if (stale && stale.classList && stale.classList.contains('set-nav-item') && !stale.classList.contains('on')) {
          try { stale.blur(); } catch (e) {}
        }
        return 'section';
      }
      // Exactly one row whose label holds the words: jump to it.
      const hits = setxFields().filter(f => setxLabel(f).toLowerCase().indexOf(low) >= 0);
      const rows = [];
      hits.forEach((f) => { const r = setxTop(f); if (r && rows.indexOf(r) < 0) rows.push(r); });
      if (rows.length === 1) el = hits[0];
      else {
        const si = document.getElementById('settingsSearch');
        if (si) { si.value = want; try { si.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:161', e); } si.focus(); }
        return 'filter';
      }
    }
    setxClearFilter();
    const sec = setxSection(el);
    if (sec && typeof window.deckSettingsSelect === 'function') window.deckSettingsSelect(sec);
    if (sec && sec.classList.contains('collapsed')) sec.click();
    await setxWait(40);
    const row = setxTop(el) || el;
    try { row.scrollIntoView({ block: 'center' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:170', e); }
    setxFlash(row);
    try { el.focus({ preventScroll: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:172', e); }
    return 'row';
  }
  function setxLinkFor(id) { return 'deck://settings/' + encodeURIComponent(id); }
  function setxParseDeep(url) {
    const s = String(url || '').trim();
    const m = /^deck:\/\/settings\/?([^?#]*)(?:\?([^#]*))?/i.exec(s);
    if (!m) return null;
    let q = '';
    try { const sp = new URLSearchParams(m[2] || ''); q = sp.get('q') || sp.get('id') || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:181', e); }
    let path = '';
    try { path = decodeURIComponent(m[1] || ''); } catch (e) { path = m[1] || ''; }
    return path || q;
  }
  function setxDeep(url) {
    const t = setxParseDeep(url);
    if (t == null) return false;
    setxOpenAt(t);
    return true;
  }
  async function setxCopyLink(id) {
    const link = setxLinkFor(id);
    try { await navigator.clipboard.writeText(link); errorLine.textContent = 'Copied ' + link + ' — paste it in the URL bar (or any app) to open this setting.'; }
    catch (e) { errorLine.textContent = link; }
    return link;
  }
  // ——— Undo ———
  async function setxUndo(at) {
    const L = setxLoad();
    const c = L.find(x => x && x.at === at.at && x.id === at.id) || null;
    if (!c) return false;
    if (c.secret) { errorLine.textContent = 'Keys and tokens are not kept in the history — re-enter it in Settings.'; setxOpenAt(c.id); return false; }
    if (c.undone) { errorLine.textContent = 'Already undone.'; return false; }
    const bd = setxBd();
    const wasOpen = !!(bd && bd.classList.contains('open'));
    if (!(await setxEnsureOpen())) return false;
    const el = document.getElementById(c.id);
    if (!el || !setxModal().contains(el)) { errorLine.textContent = 'That setting no longer exists.'; if (!wasOpen && bd) bd.classList.remove('open'); return false; }
    // Opened just for this: baseline now, so the undo itself is logged.
    if (!wasOpen) setxSnapshot();
    setxApply(el, c.from);
    SETX.undoing = true;
    let saved = false;
    try { saved = await deckSaveSettings(); }
    finally { SETX.undoing = false; }
    if (!saved) return false;
    const L2 = setxLoad();
    const c2 = L2.find(x => x && x.at === c.at && x.id === c.id);
    if (c2) { c2.undone = Date.now(); setxSave(L2); }
    errorLine.textContent = 'Undid: ' + c.label + ' → ' + c.fromT + '.';
    setxPaintRecent();
    // Undone from inside Settings: come back to the row so the result shows.
    // Opened programmatically just for external Undo: close Settings again.
    if (wasOpen) { await setxWait(250); setxOpenAt(c.id); }
    else if (bd) { bd.classList.remove('open'); }
    return true;
  }
  function setxAgo(t) {
    try { if (typeof deckAgo === 'function') return deckAgo(t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:226', e); }
    const d = Math.max(0, Date.now() - t) / 1000;
    if (d < 60) return 'just now';
    if (d < 3600) return Math.round(d / 60) + ' min ago';
    if (d < 86400) return Math.round(d / 3600) + ' h ago';
    return Math.round(d / 86400) + ' d ago';
  }
  function setxRowHtml(c, k) {
    return '<div class="setx-item' + (c.undone ? ' undone' : '') + '" data-k="' + k + '"><div class="setx-m"><b></b><span class="setx-ft"></span><em></em></div>' +
      '<div class="setx-b">' + (c.undone ? '<span class="setx-tag">undone</span>' : (c.secret ? '<span class="setx-tag" title="Secrets are not kept">secret</span>' : '<button type="button" data-undo="' + k + '" title="Put the old value back and save">Undo</button>')) +
      '<button type="button" data-go="' + k + '" title="Show this setting">Show</button></div></div>';
  }
  function setxFillRows(host, list) {
    host.querySelectorAll('.setx-item').forEach((row) => {
      const c = list[+row.dataset.k];
      if (!c) return;
      row.querySelector('b').textContent = (c.sec ? c.sec + ' · ' : '') + c.label;
      row.querySelector('.setx-ft').textContent = c.fromT + ' → ' + c.toT + (c.undo ? '  (undo)' : '');
      row.querySelector('em').textContent = setxAgo(c.at);
    });
  }
  function setxWireRows(host, list, after) {
    host.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-undo]');
      const g = e.target.closest('[data-go]');
      if (u) { e.stopPropagation(); const c = list[+u.dataset.undo]; if (c) { if (after) after(); await setxUndo(c); } }
      else if (g) { e.stopPropagation(); const c = list[+g.dataset.go]; if (c) { if (after) after(); setxOpenAt(c.id); } }
    });
  }
  // "Recent" dropdown beside the filter box.
  function setxPaintRecent() {
    try {
      const btn = document.getElementById('setxRecentBtn');
      if (!btn) return;
      const L = setxLoad().filter(c => !c.undone);
      btn.querySelector('span').textContent = L.length ? 'Changes (' + Math.min(99, L.length) + ')' : 'Changes';
      btn.disabled = !setxLoad().length;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:263', e); }
  }
  function setxRecentPop() {
    const old = document.getElementById('setxPop');
    if (old) { old.remove(); return; }
    const btn = document.getElementById('setxRecentBtn');
    if (!btn) return;
    const list = setxLoad().slice(0, 12);
    const pop = document.createElement('div');
    pop.id = 'setxPop';
    pop.className = 'setx-pop';
    pop._mxAnchor = btn;
    pop.innerHTML = '<div class="setx-pop-h"><span>Recently changed</span><button type="button" id="setxAll">All changes…</button></div>' +
      (list.length ? list.map(setxRowHtml).join('') : '<div class="setx-empty">Nothing changed yet. Changes are recorded when you press Save.</div>');
    btn.parentElement.appendChild(pop);
    setxFillRows(pop, list);
    setxWireRows(pop, list, () => { try { pop.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:279', e); } });
    pop.querySelector('#setxAll').addEventListener('click', (e) => { e.stopPropagation(); pop.remove(); setxHistoryOpen(); });
    const off = (e) => { if (!pop.isConnected) { document.removeEventListener('mousedown', off, true); return; } if (!pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) { pop.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }
  function setxHistoryOpen() {
    const list = setxLoad();
    const bd = msModal('setxModal', '<div class="sub-head"><div><h2>Settings history</h2><div class="sub-file">Every saved change, newest first · Undo puts the old value back and saves</div></div><button type="button" class="sub-x" id="setxX" title="Close">×</button></div>' +
      '<div class="setx-list">' + (list.length ? list.map(setxRowHtml).join('') : '<div class="setx-empty">No changes recorded yet.</div>') + '</div>' +
      '<div class="actions"><button type="button" id="setxClear"' + (list.length ? '' : ' disabled') + '>Clear history</button><button type="button" class="primary" id="setxDone">Done</button></div>', 'ms-modal sub-modal setx-modal');
    const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:289', e); } };
    setxFillRows(bd, list);
    setxWireRows(bd.querySelector('.setx-list'), list, close);
    bd.querySelector('#setxX').addEventListener('click', close);
    bd.querySelector('#setxDone').addEventListener('click', close);
    bd.querySelector('#setxClear').addEventListener('click', () => { setxSave([]); setxPaintRecent(); close(); errorLine.textContent = 'Settings history cleared.'; });
    return bd;
  }
  async function setxUndoLast() {
    const c = setxLoad().find(x => x && !x.undone && !x.secret);
    if (!c) { errorLine.textContent = 'No setting change to undo.'; return false; }
    return setxUndo(c);
  }
  // ——— Search box: match count, Enter jumps, row link buttons ———
  function setxCount() {
    try {
      const si = document.getElementById('settingsSearch');
      const out = document.getElementById('setxCount');
      if (!si || !out) return;
      const q = si.value.trim();
      if (!q) { out.textContent = ''; out.hidden = true; return; }
      const m = setxModal();
      let n = 0;
      Array.from(m.children).forEach((el) => {
        if (el.style.display === 'none' || el.offsetParent === null) return;
        if (el.classList.contains('settings-section') || el.classList.contains('settings-search-wrap') || el.classList.contains('actions') || el.tagName === 'H2' || el.tagName === 'HR' || el.id === 'settingsNoMatch') return;
        if (el.querySelector('input, select, textarea, button') || el.matches('label')) n++;
      });
      try { n += Array.from(document.querySelectorAll('#shortcutList .shortcut-row')).filter(r => r.style.display !== 'none').length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:317', e); }
      out.textContent = n ? n + ' match' + (n === 1 ? '' : 'es') + ' · Enter' : 'no match';
      out.title = n ? 'Enter jumps to the first match' : '';
      out.hidden = false;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:321', e); }
  }
  function setxFirstMatch() {
    const m = setxModal();
    if (!m) return null;
    const rows = Array.from(m.children).filter((el) => el.style.display !== 'none' && el.offsetParent !== null &&
      !el.classList.contains('settings-section') && !el.classList.contains('settings-search-wrap') && !el.classList.contains('actions') && el.tagName !== 'H2' && el.tagName !== 'HR');
    for (const r of rows) {
      const f = Array.from(r.querySelectorAll('input:not([type=hidden]), select, textarea, button')).find(x => x.offsetParent !== null && !x.classList.contains('setx-link'));
      if (f) return { row: r, field: f };
    }
    return null;
  }
  function setxLinkButtons() {
    try {
      const m = setxModal();
      if (!m) return;
      Array.from(m.children).forEach((row) => {
        if (!row.classList || row.querySelector(':scope > .setx-link')) return;
        if (row.classList.contains('settings-section') || row.classList.contains('settings-search-wrap') || row.classList.contains('actions')) return;
        const f = Array.from(row.querySelectorAll('input[id], select[id], textarea[id]')).find(setxIsField);
        if (!f) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'setx-link';
        b.setAttribute('data-no-action-icon', '');
        b.tabIndex = -1;
        b.title = 'Copy a link to this setting (deck://settings/' + f.id + ')';
        b.setAttribute('aria-label', 'Copy link to this setting');
        b.innerHTML = deckIcon('link');
        b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setxCopyLink(f.id); });
        row.classList.add('setx-has-link');
        row.appendChild(b);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:354', e); }
  }
  (function setxInit() {
    try {
      const bd = setxBd();
      const m = setxModal();
      const wrap = m && m.querySelector('.settings-search-wrap');
      if (!bd || !m || !wrap || document.getElementById('setxRecentBtn')) return;
      const cnt = document.createElement('span');
      cnt.id = 'setxCount';
      cnt.className = 'setx-count';
      cnt.hidden = true;
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.id = 'setxRecentBtn';
      rb.className = 'setx-recent-btn';
      rb.title = 'Recently changed settings, with Undo';
      rb.innerHTML = deckIcon('history') + '<span>Changes</span>';
      rb.addEventListener('click', (e) => { e.stopPropagation(); setxRecentPop(); });
      const sbAz = document.createElement('button');
      sbAz.type = 'button';
      sbAz.id = 'settingsSortAz';
      sbAz.className = 'setx-recent-btn sc-sort-btn';
      sbAz.textContent = 'A–Z';
      const syncSetSort = () => {
        const on = typeof deckActionsSortAz === 'function' && deckActionsSortAz();
        sbAz.classList.toggle('on', on);
        sbAz.setAttribute('aria-pressed', String(on));
        sbAz.title = on ? 'Sorted A–Z (Settings, More menu & Command Palette browse — click for default order)' : 'Sort Settings, More menu & Command Palette browse lists A–Z';
      };
      syncSetSort();
      sbAz.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof deckActionsSortAzSet === 'function') deckActionsSortAzSet(!deckActionsSortAz());
        syncSetSort();
      });
      window.addEventListener('deck-actions-sort-changed', syncSetSort);
      wrap.appendChild(cnt);
      wrap.appendChild(sbAz);
      wrap.appendChild(rb);
      setxPaintRecent();
      const si = document.getElementById('settingsSearch');
      if (si) {
        si.addEventListener('input', () => setTimeout(setxCount, 0));
        si.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' || !si.value.trim()) return;
          e.preventDefault();
          const hit = setxFirstMatch();
          if (!hit) return;
          try { hit.row.scrollIntoView({ block: 'center' }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:384', err); }
          setxFlash(hit.row);
          try { hit.field.focus({ preventScroll: true }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:386', err); }
        });
      }
      // Baseline values per open; the first touch of a field wins over it.
      let wasOpen = false;
      new MutationObserver(() => {
        const open = bd.classList.contains('open');
        if (open && !wasOpen) {
          SETX.snap = null;
          setTimeout(() => { if (bd.classList.contains('open')) setxSnapshot(); }, 380);
          setTimeout(() => { if (bd.classList.contains('open')) setxSettle(); }, 1400);
          setTimeout(setxLinkButtons, 420);
          setTimeout(setxCount, 420);
          setxPaintRecent();
        }
        if (!open) { const p = document.getElementById('setxPop'); if (p) p.remove(); }
        wasOpen = open;
      }).observe(bd, { attributes: true, attributeFilter: ['class'] });
      const touch = (e) => {
        try {
          let t = e.target;
          if (t && t.tagName === 'LABEL' && t.control) t = t.control;
          else if (t && t.closest && !setxIsField(t)) { const lab = t.closest('label'); if (lab && lab.control) t = lab.control; }
          if (!setxIsField(t) || !SETX.snap) return;
          if (!Object.prototype.hasOwnProperty.call(SETX.touched, t.id)) SETX.touched[t.id] = setxVal(t);
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:411', err); }
      };
      bd.addEventListener('pointerdown', touch, true);
      bd.addEventListener('focusin', touch, true);
      bd.addEventListener('keydown', touch, true);
      // History records only completed saves, so failed writes remain retryable.
      document.addEventListener('deck-settings-saved', (e) => {
        try { if (e.target && e.target.closest && e.target.closest('#settingsSave') && bd.classList.contains('open')) setxRecord(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:418', err); }
      }, true);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:420', e); }
  })();
  // deck://settings… typed or pasted into the URL bar / sent by another app.
  try {

    deckHook('loadUrl', '158-settings-header-__loadUrlSetx', function(next, args) { const __loadUrlSetx = function() { return next(Array.from(arguments)); }; return (function(raw) {
      if (/^\s*deck:\/\/settings\b/i.test(String(raw || ''))) {
        setxDeep(String(raw));
        try { if (String(input.value || '').trim() === String(raw).trim()) input.value = ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:428', e); }
        return;
      }
      return __loadUrlSetx.apply(this, arguments);
    }).apply(this, args); }, { order: deckWrapperOrder() });
    form.addEventListener('submit', (e) => {
      const raw = String(input.value || '').trim();
      if (!/^deck:\/\/settings\b/i.test(raw)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      input.value = '';
      setxDeep(raw);
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:440', e); }
  // /settings [field-id | section | words]
  try {
    const __runCmdSetx = deckRunCommand;
    deckRunCommand = function(raw) {
      const m = /^\/(settings|set|prefs)\b\s*(.*)$/i.exec(String(raw || '').trim());
      if (m) {
        const arg = String(m[2] || '').trim();
        if (/^undo$/i.test(arg)) { setxUndoLast(); return true; }
        if (/^(history|recent)$/i.test(arg)) { setxHistoryOpen(); return true; }
        setxOpenAt(arg);
        return true;
      }
      return __runCmdSetx.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:455', e); }

  // ═══ Customizable header: order, separators, overflow ═══
  // Pinned actions (147) can be dragged to reorder, separated with dividers
  // and edited from a right-click menu or Customize header…. When the bar
  // runs out of room, the pins that don't fit fold into More instead of
  // wrapping or overlapping the header. Separators live in the same deck_pinned list as
  // { sep: 1, k, label: '|' } entries (147 resolves them to nothing).
  function hdrKey(p) { return p ? (p.sep ? p.k : (p.id || p.label)) : ''; }
  function hdrBar() { return document.getElementById('pinnedBar'); }
  const HDR_USAGE_KEY = 'deck_pin_usage_v1';
  const HDR_AUTO_KEY = 'deck_header_usage_sort';
  const HDR_USAGE_HALF_LIFE = 7 * 86400000;
  function hdrUsageMode() { const mode=localStorage.getItem(HDR_AUTO_KEY);return mode==='most'?'most':mode==='1'?'frequent':'manual'; }
  function hdrAuto() { return hdrUsageMode() !== 'manual'; }
  function hdrUsageLoad() {
    const result = Object.create(null);
    try {
      const saved = JSON.parse(localStorage.getItem(HDR_USAGE_KEY) || '{}');
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result;
      for (const [id, row] of Object.entries(saved)) {
        if (!row || !Number.isFinite(row.count) || row.count < 0 || !Number.isFinite(row.recent) || row.recent < 0 || !Number.isFinite(row.at) || row.at < 0) continue;
        result[id] = { count: Math.min(row.count, 1e9), recent: Math.min(row.recent, 1e9), at: Math.min(row.at, Date.now()) };
      }
    } catch (_e) { deckDebugCatch('158-settings-header', _e); }
    return result;
  }
  function hdrUsageScore(row, now) {
    return row ? hdrUsageMode()==='most' ? row.count : row.recent * Math.pow(0.5, (now - row.at) / HDR_USAGE_HALF_LIFE) : 0;
  }
  function hdrOrdered() {
    const pins = deckPinned();
    if (!hdrAuto()) return pins;
    const usage = hdrUsageLoad(), now = Date.now(), result = [];
    let group = [];
    const flush = () => {
      // Stable ties retain manual order. Separators keep their groups intact.
      group.sort((a, b) => hdrUsageScore(usage[deckPinResolve(b) || b.id], now) - hdrUsageScore(usage[deckPinResolve(a) || a.id], now));
      result.push(...group); group = [];
    };
    for (const p of pins) { if (p.sep) { flush(); result.push(p); } else group.push(p); }
    flush(); return result;
  }
  function hdrSaveManual(pins) {
    // Start from the displayed order when the user takes control of ordering.
    deckPinnedSave(pins);
    localStorage.setItem(HDR_AUTO_KEY, '0');
    const setting = DECK_SET_ROWS.find(o => o.id === 'setHeaderUsageSort');
    if (setting) deckSettingsSync(setting);
    hdrUsagePending = false;
    hdrCustomizePaint?.();
  }
  let hdrUsageTimer = 0, hdrUsagePending = false, hdrCustomizePaint = null;
  function hdrUsageSoon() {
    clearTimeout(hdrUsageTimer);
    if (!hdrUsagePending) return;
    hdrUsageTimer = setTimeout(() => {
      // Never move a button underneath the pointer or keyboard focus.
      if (!hdrAuto()) { hdrUsagePending = false; return; }
      if (document.getElementById('hdrModal') || document.querySelector('#pinnedBar:hover, #pinnedBar:focus-within, #moreMenu.open')) return;
      hdrUsagePending = false; hdrRender();
    }, 900);
  }
  document.addEventListener('click', e => {
    if (!hdrAuto() || e.defaultPrevented || e.target.closest?.('.menu-pin')) return;
    const src = e.target.closest?.('#moreMenu button[id]');
    if (!src || src.disabled || !deckPinIsPinned(src.id)) return;
    // Header/overflow proxies activate the original menu button, so this
    // records menu, header and palette use once, under the same action ID.
    const usage = hdrUsageLoad(), now = Date.now(), old = usage[src.id];
    usage[src.id] = { count: Math.min(1e9, (old?.count || 0) + 1),
      recent: Math.min(1e9, (old ? old.recent * Math.pow(0.5, (now - old.at) / HDR_USAGE_HALF_LIFE) : 0) + 1), at: now };
    try { localStorage.setItem(HDR_USAGE_KEY, JSON.stringify(usage)); }
    catch (error) { deckWarn('header-usage', error); return; }
    hdrUsagePending = true; hdrUsageSoon();
  }, true);
  hdrBar()?.addEventListener('mouseleave', hdrUsageSoon);
  hdrBar()?.addEventListener('focusout', hdrUsageSoon);
  document.addEventListener('click', () => { if (hdrUsagePending) hdrUsageSoon(); });
  document.addEventListener('focusout', () => { if (hdrUsagePending) hdrUsageSoon(); });
  // Pins that don't fit fold into More (one overflow control, not a second
  // » button beside it): a count on More's corner and a Pinned group at the
  // top of its menu.
  function hdrOvfBadge() {
    const more = document.getElementById('moreBtn');
    if (!more) return null;
    let n = more.querySelector(':scope > .more-ovf-n');
    if (!n) {
      n = document.createElement('span');
      n.className = 'more-ovf-n';
      n.setAttribute('aria-hidden', 'true');
      n.hidden = true;
      more.appendChild(n);
    }
    return n;
  }
  function hdrOvfSync(folded) {
    const more = document.getElementById('moreBtn');
    const menu = document.getElementById('moreMenu');
    const rows = folded.map((c) => {
      const id = c.dataset.pinFor;
      const src = document.getElementById(id);
      return src ? { id, src, label: hdrSrcLabel(id) } : null;
    }).filter(Boolean);
    const n = hdrOvfBadge();
    if (n) { const t = rows.length ? String(rows.length) : ''; if (n.textContent !== t) n.textContent = t; n.hidden = !rows.length; }
    if (more) {
      const lab = rows.length ? 'More actions (' + rows.length + ' pinned action' + (rows.length === 1 ? '' : 's') + ' folded in)' : '';
      if (lab) { if (more.getAttribute('aria-label') !== lab) more.setAttribute('aria-label', lab); }
      else if (more.hasAttribute('aria-label')) more.removeAttribute('aria-label');
    }
    if (!menu) return;
    let box = document.getElementById('moreOvfPins');
    if (!rows.length) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'moreOvfPins';
      box.className = 'menu-ovf-pins';
    }
    const search = document.getElementById('moreSearch');
    if (search && search.parentElement === menu) { if (search.nextElementSibling !== box) search.after(box); }
    else if (menu.firstElementChild !== box) menu.prepend(box);
    // Rebuild only on a real change: an open menu keeps focus and hover.
    const key = rows.map(r => [r.id, r.label, r.src.disabled ? 1 : 0, r.src.getAttribute('aria-pressed') || '', r.src.classList.contains('active') ? 1 : 0].join('')).join('');
    if (box.dataset.k === key) return;
    box.dataset.k = key;
    box.innerHTML = '<div class="menu-group-label">Pinned</div>';
    rows.forEach(({ id, src, label }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-ovf-pin has-ic';
      b.dataset.pinFor = id;
      const ic = src.querySelector(':scope > .dk-ic, :scope > .dk-plat, :scope > img.dk-site-img');
      b.innerHTML = ic ? ic.outerHTML : deckIcon('pin');
      const t = document.createElement('span');
      t.textContent = label;
      b.appendChild(t);
      if (src.title) b.title = src.title;
      b.disabled = !!src.disabled;
      b.classList.toggle('active', src.classList.contains('active'));
      if (src.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', src.getAttribute('aria-pressed'));
      if (src.hasAttribute('aria-haspopup')) b.setAttribute('aria-haspopup', src.getAttribute('aria-haspopup'));
      b.addEventListener('click', () => { try { deckPinActivate(id, b); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:524', e); } });
      box.appendChild(b);
    });
  }
  function hdrSrcLabel(id) {
    try {
      const src = document.getElementById(id);
      if (!src) return '';
      const c = src.cloneNode(true);
      c.querySelectorAll('.menu-pin, .dk-ic, svg').forEach(x => x.remove());
      return String(c.textContent || '').replace(/\s+/g, ' ').trim() || src.title || id;
    } catch (e) { return id; }
  }
  let hdrRendering = false;
  function hdrRender() {
    const bar = hdrBar();
    if (!bar) return;
    if (document.querySelector('#vodBrowser.open, #tvLibraryModal.open, #settingsModal.open, #fxModal.open')) return;
    const ordered = hdrOrdered();
    const desiredKeys = [];
    let missingMountable = false;
    for (let i = 0; i < ordered.length; i++) {
      const p = ordered[i];
      if (p.sep) { desiredKeys.push(p.k); continue; }
      const id = deckPinResolve(p);
      if (!id || !document.getElementById(id)) continue;
      if (bar.querySelector('[data-pin-for="' + CSS.escape(id) + '"]')) desiredKeys.push(hdrKey(p));
      else { missingMountable = true; break; }
    }
    if (!missingMountable && desiredKeys.length && bar.children.length === desiredKeys.length) {
      let sameOrder = true;
      for (let i = 0; i < desiredKeys.length; i++) {
        if (bar.children[i].dataset.pinKey !== desiredKeys[i]) { sameOrder = false; break; }
      }
      if (sameOrder) { hdrFitSoon(); return; }
    }
    hdrRendering = true;
    try {
      bar.querySelectorAll('.pin-sep').forEach(x => x.remove());
      ordered.forEach((p) => {
        try {
          if (p.sep) {
            const s = document.createElement('span');
            s.className = 'pin-sep';
            s.dataset.pinKey = p.k;
            s.draggable = true;
            s.title = 'Separator — drag to move, right-click to remove';
            bar.appendChild(s);
            return;
          }
          const id = deckPinResolve(p);
          if (!id) return;
          let c = bar.querySelector('[data-pin-for="' + CSS.escape(id) + '"]');
          if (!c) { deckPinClone(id); c = bar.querySelector('[data-pin-for="' + CSS.escape(id) + '"]'); }
          if (!c) return;
          if (!c.draggable) c.draggable = true;
          const k = hdrKey(p);
          if (c.dataset.pinKey !== k) c.dataset.pinKey = k;
          bar.appendChild(c);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:518', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:520', e); }
    hdrRendering = false;
    hdrFitSoon();
  }
  function hdrMove(key, beforeKey) {
    const pins = hdrOrdered();
    const original = pins.map(hdrKey).join('\u0001');
    if (key === beforeKey) return false;
    const at = pins.findIndex(p => hdrKey(p) === key);
    if (at < 0) return false;
    const it = pins.splice(at, 1)[0];
    const to = beforeKey ? pins.findIndex(p => hdrKey(p) === beforeKey) : -1;
    if (to < 0) pins.push(it); else pins.splice(to, 0, it);
    if (pins.map(hdrKey).join('\u0001') === original) return false;
    hdrSaveManual(pins);
    hdrRender();
    return true;
  }
  function hdrShift(key, d) {
    const pins = hdrOrdered();
    const at = pins.findIndex(p => hdrKey(p) === key);
    const to = at + d;
    if (at < 0 || to < 0 || to >= pins.length) return false;
    const it = pins.splice(at, 1)[0];
    pins.splice(to, 0, it);
    hdrSaveManual(pins);
    hdrRender();
    return true;
  }
  function hdrAddSep(afterKey) {
    const pins = hdrOrdered();
    const sep = { sep: 1, k: 'sep' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), label: '|' };
    const at = afterKey ? pins.findIndex(p => hdrKey(p) === afterKey) : -1;
    if (at < 0) pins.push(sep); else pins.splice(at + 1, 0, sep);
    hdrSaveManual(pins);
    hdrRender();
    return sep.k;
  }
  function hdrRemove(key) {
    const pins = deckPinned();
    const p = pins.find(x => hdrKey(x) === key);
    if (!p) return false;
    if (p.sep) { deckPinnedSave(pins.filter(x => x !== p)); hdrRender(); return true; }
    const id = deckPinResolve(p) || p.id;
    if (id && document.getElementById(id)) return deckPinSet(id, false);
    deckPinnedSave(pins.filter(x => x !== p));
    hdrRender();
    return true;
  }
  // ——— Overflow: hide pins from the end until the header fits ———
  function hdrOver() {
    const bar = hdrBar();
    const act = bar && bar.closest('.header-actions');
    const hdr = bar && bar.closest('header');
    if (!act || !hdr) return false;
    if (hdr.scrollWidth > hdr.clientWidth + 1 || act.scrollWidth > act.clientWidth + 1) return true;
    const kids = Array.from(act.children).filter(x => x.offsetParent !== null && x.id !== 'pinnedBar');
    const visPins = Array.from(bar.children).filter(x => x.offsetParent !== null);
    const all = kids.concat(visPins);
    // Overflow to the left (the actions are right-aligned) never shows in
    // scrollWidth: pins would slide under the brand unnoticed.
    const ar = act.getBoundingClientRect();
    const hr = hdr.getBoundingClientRect();
    if (ar.left < hr.left - 1 || ar.right > hr.right + 1) return true;
    const rects = all.map(x => x.getBoundingClientRect());
    let minTop = Infinity, maxTop = -Infinity;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (r.left < ar.left - 1 || r.right > ar.right + 1) return true;
      const t = Math.round(r.top);
      if (t < minTop) minTop = t;
      if (t > maxTop) maxTop = t;
    }
    return rects.length >= 2 && (maxTop - minTop > 6);
  }
  let hdrFitting = false, hdrFitPending = false, hdrLastFitW = 0, hdrLastFitKey = '';
  function hdrPinLimit() {
    const raw = typeof deckPrefGet === 'function' ? deckPrefGet('deck_header_pin_limit') : localStorage.getItem('deck_header_pin_limit');
    return raw == null || raw.trim() === '' || !Number.isFinite(+raw) ? 5 : Math.max(0, Math.min(30, Math.round(+raw)));
  }
  deckSettingsNumber({id:'setHeaderPinLimit',key:'deck_header_pin_limit',def:5,min:0,max:30,section:'Appearance',label:'Visible pinned actions',hint:'Show up to this many actions in the header. The rest stay in More. Set 0 to keep all pins in More.',onChange:()=>{hdrLastFitKey='';hdrFitSoon();}});
  deckSettingsSelect({id:'setHeaderUsageSort',key:HDR_AUTO_KEY,def:'0',section:'Appearance',label:'Sort pinned actions',options:[['0','Manual order'],['1','Frequent use'],['most','Most uses']],hint:'Frequent use favors recent activity (a 7-day half-life). Most uses ranks lifetime totals collected while enabled. Both stay within separator groups. Manual restores your saved order; dragging or reorder arrows switches to manual.',onChange:()=>{hdrUsagePending=false;hdrLastFitKey='';hdrRender();hdrCustomizePaint?.();}});
  function hdrFit(force) {
    const bar = hdrBar();
    if (!bar || hdrFitting) return;
    const hdr = bar.closest('header');
    const hdrW = hdr ? hdr.clientWidth : 0;
    // Never fold/unfold pinned buttons underneath a hovered pointer unless the header itself resized.
    if (!force && hdrLastFitW > 0 && Math.abs(hdrW - hdrLastFitW) <= 1 && bar.matches(':hover')) {
      hdrFitPending = true;
      return;
    }
    const items = Array.from(bar.querySelectorAll('[data-pin-key]')).filter(x => !x.hidden);
    const limit = hdrPinLimit();
    const fitKey = hdrW + '|' + limit + '|' + items.map(x => (x.dataset.pinKey || '') + ':' + (x.dataset.pinFor === 'netPill' ? 'n' : (x.textContent || '').length)).join(',');
    if (!force && fitKey === hdrLastFitKey) { hdrFitPending = false; return; }
    hdrFitPending = false;
    hdrLastFitW = hdrW;
    hdrLastFitKey = fitKey;
    hdrFitting = true;
    try {
      items.forEach(x => x.classList.remove('pin-ovf'));
      let count = 0;
      const eligible = items.filter(x => {
        if (x.dataset.pinFor) count++;
        const keep = count <= limit && (limit > 0);
        if (!keep) x.classList.add('pin-ovf');
        return keep;
      });
      // The count sits over More's corner; measuring with it would count
      // its few pixels past the bar's edge as crowding.
      const badge = hdrOvfBadge();
      if (badge) badge.hidden = true;
      if (items.length && hdrOver()) {
        // Measure all eligible pin widths in one pass before folding, avoiding
        // per-pin interleaved layout reads.
        const pinWidths = eligible.map(x => Math.ceil(x.getBoundingClientRect().width) + 4);
        items.forEach(x => x.classList.add('pin-ovf'));
        if (!hdrOver()) {
          const act = bar.closest('.header-actions');
          const hr = hdr ? hdr.getBoundingClientRect() : null;
          const ar = act ? act.getBoundingClientRect() : null;
          let slack = (hr && ar) ? Math.max(0, Math.floor((ar.left - hr.left) + (hr.right - ar.right))) : 0;
          // If header-actions fills available space, fall back to binary/linear probe
          // only on the small eligible set; otherwise unfold greedily by measured width.
          let unfolded = 0;
          if (slack > 0) {
            let used = 0;
            for (let k = 0; k < eligible.length; k++) {
              if (used + pinWidths[k] > slack) break;
              eligible[k].classList.remove('pin-ovf');
              used += pinWidths[k];
              unfolded++;
            }
            while (unfolded > 0 && hdrOver()) {
              eligible[--unfolded].classList.add('pin-ovf');
            }
          } else {
            for (const x of eligible) {
              x.classList.remove('pin-ovf');
              if (hdrOver()) { x.classList.add('pin-ovf'); break; }
            }
          }
          // Everything after the first folded pin folds too (order stays).
          let fold = false;
          items.forEach((x) => { if (x.classList.contains('pin-ovf')) fold = true; if (fold) x.classList.add('pin-ovf'); });
        }
        // A trailing separator before More is noise.
      }
      const vis = items.filter(x => !x.classList.contains('pin-ovf'));
      const last = vis[vis.length - 1];
      if (last && last.classList.contains('pin-sep')) last.classList.add('pin-ovf');
      hdrOvfSync(items.filter(x => x.classList.contains('pin-ovf') && x.dataset.pinFor));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:614', e); }
    hdrFitting = false;
  }
  let hdrFitRaf = 0, hdrFitTimer = 0;
  function hdrFitSoon() {
    if(DECK25_SECONDARY||deckPipModePage())return;
    if (hdrFitRaf || hdrFitTimer) return;
    hdrFitTimer = setTimeout(() => {
      hdrFitTimer = 0;
      hdrFitRaf = requestAnimationFrame(() => { hdrFitRaf = 0; hdrFit(); });
    }, typeof deckBootDone !== 'undefined' && !deckBootDone ? 120 : 32);
  }
  function hdrMenu(x, y, items) {
    try { deckCtxClose(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:623', e); }
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu hdr-ctx';
    items.forEach((it) => {
      if (it === '-') { const d = document.createElement('div'); d.className = 'ctx-sep'; m.appendChild(d); return; }
      if (!it) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ctx-item';
      b.innerHTML = (it.html || deckIcon(it.icon || 'more')) + '<span></span>';
      b.querySelector('span').textContent = it.label;
      if (it.disabled) b.disabled = true;
      b.addEventListener('click', (e) => { e.stopPropagation(); try { deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:635', err); } try { it.run(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:635', err); } });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    try { deckCtxEl = m; } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:642', e); }
    return m;
  }
  function hdrItemMenu(el, x, y) {
    const key = el.dataset.pinKey;
    const pins = hdrOrdered();
    const at = pins.findIndex(p => hdrKey(p) === key);
    const isSep = el.classList.contains('pin-sep');
    hdrMenu(x, y, [
      { label: 'Move left', icon: 'minimize', run: () => hdrShift(key, -1), disabled: at <= 0 },
      { label: 'Move right', icon: 'maximize', run: () => hdrShift(key, 1), disabled: at < 0 || at >= pins.length - 1 },
      isSep ? null : { label: 'Add separator after', icon: 'plus', run: () => hdrAddSep(key) },
      { label: isSep ? 'Remove separator' : 'Unpin from header', icon: 'x', run: () => hdrRemove(key) },
      '-',
      { label: 'Customize header…', icon: 'edit', run: () => hdrCustomize() }
    ]);
  }
  // ——— Customize header… (keyboard-friendly editor) ———
  function hdrCustomize() {
    const bd = msModal('hdrModal', '<div class="sub-head"><div><h2>Customize header</h2><div class="sub-file">Drag rows here or pins in the header to reorder. You can also use the arrow buttons or Alt + Up / Down.</div></div><button type="button" class="sub-x" id="hdrX" title="Close">×</button></div>' +
      '<div class="hint" id="hdrSortMode" role="status"></div><div class="hdr-list" id="hdrList" role="list" aria-label="Pinned action order"></div>' +
      '<div class="hdr-add"><select id="hdrPick" aria-label="Pin an action"></select><button type="button" id="hdrPinBtn">Pin</button><button type="button" id="hdrSepBtn">Add separator</button></div>' +
      '<div class="actions"><button type="button" id="hdrReset" class="danger" data-keep-action-label>Unpin everything</button><button type="button" class="primary" id="hdrDone">Done</button></div>', 'ms-modal sub-modal hdr-modal');
    const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:677', e); } };
    const paint = () => {
      const pins = hdrOrdered();
      const list = bd.querySelector('#hdrList');
      const focus = list.contains(document.activeElement) ? document.activeElement.closest('.hdr-row')?.dataset.pinKey : null;
      const top = list.scrollTop;
      bd.querySelector('#hdrSortMode').textContent = hdrAuto() ? (hdrUsageMode()==='most'?'Most uses: lifetime totals. ':'Frequent use: recent activity. ')+'Drag a row or use the arrows to switch to manual order.' : 'Manual order. Usage sorting is off (Settings → Appearance).';
      list.innerHTML = pins.length ? pins.map((p, k) => '<div class="hdr-row' + (p.sep ? ' is-sep' : '') + '" data-k="' + k + '" draggable="true" tabindex="0" role="listitem"><span class="hdr-grip" aria-hidden="true">⠿</span><span class="hdr-ic"></span><span class="hdr-name"></span>' +
        '<button type="button" data-up="' + k + '" title="Move up" aria-label="Move up"' + (k === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button type="button" data-dn="' + k + '" title="Move down" aria-label="Move down"' + (k === pins.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button type="button" data-rm="' + k + '" title="' + (p.sep ? 'Remove separator' : 'Unpin') + '">×</button></div>').join('')
        : '<div class="setx-empty">Nothing pinned. Pick an action below, or use the pin icon on any More-menu row.</div>';
      list.querySelectorAll('.hdr-row').forEach((row) => {
        const p = pins[+row.dataset.k];
        row.dataset.pinKey = hdrKey(p);
        const id = p.sep ? null : deckPinResolve(p);
        const src = id && document.getElementById(id);
        const ic = src && src.querySelector(':scope > .dk-ic, :scope > .dk-plat, :scope > img.dk-site-img');
        row.querySelector('.hdr-ic').innerHTML = p.sep ? '' : (ic ? ic.outerHTML : deckIcon('more'));
        row.querySelector('.hdr-name').textContent = p.sep ? '──── separator ────' : (id ? hdrSrcLabel(id) : (p.label || '?') + ' (not available right now)');
        row.setAttribute('aria-label', row.querySelector('.hdr-name').textContent + ', position ' + (+row.dataset.k + 1) + ' of ' + pins.length);
      });
      list.scrollTop = top;
      if (focus) list.querySelector('[data-pin-key="' + CSS.escape(focus) + '"]')?.focus({preventScroll:true});
      const sel = bd.querySelector('#hdrPick');
      const pinnedIds = pins.map(p => deckPinResolve(p)).filter(Boolean);
      const opts = [];
      document.querySelectorAll('#moreMenu button[id]').forEach((b) => {
        if (b.id === 'moreBtn' || pinnedIds.indexOf(b.id) >= 0) return;
        const t = hdrSrcLabel(b.id);
        if (t) opts.push([b.id, t]);
      });
      opts.sort((a, b) => a[1].localeCompare(b[1]));
      sel.innerHTML = '<option value="">Pin an action…</option>' + opts.map(o => '<option value="' + escHtml(o[0]) + '">' + escHtml(o[1].slice(0, 70)) + '</option>').join('');
      deckSearchSelect(sel, { min: 12, label: 'Search actions', placeholder: 'Search actions…' });
    };
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !bd.contains(b)) return;
      const pins = hdrOrdered();
      if (b.dataset.up != null) hdrShift(hdrKey(pins[+b.dataset.up]), -1);
      else if (b.dataset.dn != null) hdrShift(hdrKey(pins[+b.dataset.dn]), 1);
      else if (b.dataset.rm != null) hdrRemove(hdrKey(pins[+b.dataset.rm]));
      else if (b.id === 'hdrSepBtn') hdrAddSep();
      else if (b.id === 'hdrPinBtn') { const v = bd.querySelector('#hdrPick').value; if (!v) return; deckPinSet(v, true); }
      else if (b.id === 'hdrReset') { deckPinned().forEach((p) => { if (!p.sep) { const id = deckPinResolve(p); if (id) deckPinUnclone(id); } }); deckPinnedSave([]); deckPinPaint(); hdrRender(); }
      else if (b.id === 'hdrX' || b.id === 'hdrDone') { close(); return; }
      else return;
      paint();
    });
    const list = bd.querySelector('#hdrList');
    const drag = deckListReorder(list, {row:'.hdr-row',key:el=>el.dataset.pinKey,move:(from,to)=>{
      if (hdrMove(from,to)) paint();
      list.querySelector('[data-pin-key="' + CSS.escape(from) + '"]')?.focus({preventScroll:true});
    }});
    list.addEventListener('keydown', e => {
      if (!e.altKey || !['ArrowUp','ArrowDown'].includes(e.key)) return;
      const row = e.target.closest('.hdr-row');
      if (!row) return;
      e.preventDefault(); e.stopPropagation();
      if (hdrShift(row.dataset.pinKey, e.key === 'ArrowUp' ? -1 : 1)) paint();
    });
    hdrCustomizePaint = paint;
    const removed = new MutationObserver(() => {
      if (bd.isConnected) return;
      drag.cancel(); removed.disconnect();
      if (hdrCustomizePaint === paint) hdrCustomizePaint = null;
      hdrUsageSoon();
    });
    removed.observe(document.body,{childList:true});
    paint();
    return bd;
  }
  // ——— Wiring ———
  try {
    const __pinSetHdr = deckPinSet;
    deckPinSet = function() { const r = __pinSetHdr.apply(this, arguments); try { hdrRender(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:725', e); } return r; };
    const __pinApplyHdr = deckPinApplyAll;
    deckPinApplyAll = function() { const r = __pinApplyHdr.apply(this, arguments); try { hdrRender(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:727', e); } return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:728', e); }
  (function hdrWire() {
    try {
      const bar = hdrBar();
      if (!bar || bar.dataset.hdrWired) return;
      bar.dataset.hdrWired = '1';
      let dragKey = '';
      const clearMarks = () => bar.querySelectorAll('.pin-drop-before').forEach(x => x.classList.remove('pin-drop-before'));
      const stopDrag = () => {
        dragKey = ''; clearMarks(); bar.classList.remove('pin-drop-end');
        bar.querySelectorAll('.pin-dragging').forEach(x => x.classList.remove('pin-dragging'));
        document.removeEventListener('dragend', stopDrag, true);
      };
      const targetAt = (x) => {
        const items = Array.from(bar.querySelectorAll('[data-pin-key]')).filter(el => el.offsetParent !== null && el.dataset.pinKey !== dragKey);
        return items.find((el) => { const r = el.getBoundingClientRect(); return x < r.left + r.width / 2; }) || null;
      };
      bar.addEventListener('dragstart', (e) => {
        const el = e.target.closest && e.target.closest('[data-pin-key]');
        if (!el) return;
        dragKey = el.dataset.pinKey;
        document.addEventListener('dragend', stopDrag, true);
        try { e.dataTransfer.setData('application/x-deck-pin', dragKey); e.dataTransfer.effectAllowed = 'move'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:744', err); }
        el.classList.add('pin-dragging');
      });
      bar.addEventListener('dragover', (e) => {
        if (!dragKey) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:750', err); }
        clearMarks();
        const t = targetAt(e.clientX);
        if (t) t.classList.add('pin-drop-before');
        bar.classList.toggle('pin-drop-end', !t);
      });
      bar.addEventListener('dragleave', (e) => { if (!bar.contains(e.relatedTarget)) { clearMarks(); bar.classList.remove('pin-drop-end'); } });
      bar.addEventListener('drop', (e) => {
        if (!dragKey) return;
        e.preventDefault();
        const t = targetAt(e.clientX);
        const k = dragKey;
        const self = e.target.closest('[data-pin-key]')?.dataset.pinKey === k;
        stopDrag();
        if (self) return;
        hdrMove(k, t ? t.dataset.pinKey : null);
      });
      bar.addEventListener('dragend', stopDrag);
      bar.addEventListener('contextmenu', (e) => {
        const el = e.target.closest && e.target.closest('[data-pin-key]');
        if (!el) return;
        e.preventDefault();
        e.stopPropagation();
        hdrItemMenu(el, e.clientX, e.clientY);
      });
      bar.addEventListener('mouseleave', () => { if (hdrFitPending) { hdrFitPending = false; hdrFitSoon(); } });
      window.addEventListener('resize', hdrFitSoon);
      const hdr = bar.closest('header');
      try {
        let lastHdrW = hdr ? hdr.clientWidth : 0;
        const ro = new ResizeObserver(() => {
          const w = hdr ? hdr.clientWidth : 0;
          if (Math.abs(w - lastHdrW) <= 1) return;
          lastHdrW = w;
          if (!hdrFitting && !hdrRendering) hdrFitSoon();
        });
        if (hdr) ro.observe(hdr);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:787', e); }
      // Pin labels change ("Clip buffer: on"): refit when they do (ignore fixed-width netPill speed ticks).
      try {
        const barSig = () => Array.from(bar.children).map(el => el.dataset?.pinFor === 'netPill' ? 'netPill' : (el.textContent || '')).join('|');
        let label = barSig();
        new MutationObserver(() => {
          const next = barSig();
          if (next === label) return;
          label = next;
          if (!hdrFitting && !hdrRendering) hdrFitSoon();
        }).observe(bar, { childList: true, subtree: true, characterData: true });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:789', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:790', e); }
  })();
  // 147 applies pins at ~5 s; order + separators come right after.
  try { setTimeout(() => { try { hdrRender(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:793', e); } }, 5300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:793', e); }
  // More menu + palette entries.
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !document.getElementById('hdrCustomizeBtn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'hdrCustomizeBtn'; b.textContent = 'Customize header…';
      b.title = 'Reorder pinned actions, add separators, pin or unpin (drag pins in the header, or right-click one)';
      b.addEventListener('click', () => hdrCustomize());
      const s = (typeof deckMenuSection === 'function') ? deckMenuSection('View & slots') : null;
      (s || menu).appendChild(b);
    }
    if (menu && !document.getElementById('setxHistoryBtn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'setxHistoryBtn'; b.textContent = 'Settings history…';
      b.title = 'Every saved settings change, with Undo';
      b.addEventListener('click', () => setxHistoryOpen());
      const s = (typeof deckMenuSection === 'function') ? deckMenuSection('App & help') : null;
      (s || menu).appendChild(b);
    }
    Object.assign(DECK_MENU_ICONS, { hdrCustomizeBtn: 'slidersHdr', setxHistoryBtn: 'settingsHistory' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:814', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Settings: undo last change', run: () => setxUndoLast(), hay: 'undo revert setting preference change back' },
      { label: 'Settings history (recently changed, undo)…', run: () => setxHistoryOpen(), hay: 'settings history recent changes undo revert log' },
      { label: 'Customize header (reorder pins, separators)…', run: () => hdrCustomize(), hay: 'header toolbar top bar pins reorder separator overflow customize' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:821', e); }
  try {
    Object.assign(window.__deck25, {
      setxOpenAt: (t) => setxOpenAt(t),
      setxDeep: (u) => setxDeep(u),
      setxParse: (u) => setxParseDeep(u),
      setxHistory: () => setxLoad(),
      setxUndoLast: () => setxUndoLast(),
      setxUndo: (c) => setxUndo(c),
      setxLink: (id) => setxLinkFor(id),
      hdrRender: () => hdrRender(),
      hdrFit: () => { hdrFit(); return Array.from(document.querySelectorAll('#pinnedBar .pin-ovf')).length; },
      hdrMove: (k, b) => hdrMove(k, b),
      hdrAddSep: (k) => hdrAddSep(k),
      hdrRemove: (k) => hdrRemove(k),
      hdrCustomize: () => !!hdrCustomize()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('158-settings-header:838', e); }
