  // ═══ Settings rows for feature parts ═══
  // deckSettingsToggle({ id, key, def, section, label, hint, onChange }) adds a
  // checkbox row under a Settings section header; deckSettingsSelect(...) adds
  // a dropdown ({ options: [[value, label], …] }). Each reads its localStorage
  // key when Settings opens and writes it on Save, so a part needs no save
  // code of its own. onChange(newValue) runs after a Save that changed it.
  const DECK_SET_ROWS = [];
  function deckSettingsNumberValue(o,value){const step=Number(o.step)>0?Number(o.step):1,n=Number.isFinite(Number(value))?Number(value):o.def;return Math.max(o.min,Math.min(o.max,o.min+Math.round((n-o.min)/step)*step));}
  function deckSettingsRowEl(o, inner) {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.deckRow = o.id;
    row.innerHTML = '<label for="' + escHtml(o.id) + '"></label>' + inner;
    const lab = row.querySelector('label');
    lab.textContent = o.label;
    if (o.hint) { const h = document.createElement('small'); h.className = 'set-hint'; h.textContent = o.hint; lab.appendChild(document.createTextNode(' ')); lab.appendChild(h); }
    return row;
  }
  function deckSettingsPlace(o, row) {
    try {
      if (document.getElementById(o.id)) return;
      // Optional anchor: sit directly under an existing row (a settings page
      // can own sub-blocks that a plain "end of section" insert would skip).
      if (o.after) {
        const anchor = document.getElementById(o.after);
        const anchorRow = anchor && anchor.closest ? anchor.closest('.row') : null;
        if (anchorRow && anchorRow.parentElement) { anchorRow.insertAdjacentElement('afterend', row); return; }
      }
      const heads = Array.from(document.querySelectorAll('.settings-section'));
      const want = String(o.section || '').trim().toLowerCase();
      const head = heads.find(h => h.textContent.trim().toLowerCase() === want);
      if (!head) { const last = heads[heads.length - 1]; if (last && last.parentElement) last.parentElement.appendChild(row); return; }
      // After the section's last row: just before the next header.
      let n = head.nextElementSibling, at = null;
      while (n && !n.classList.contains('settings-section')) { at = n; n = n.nextElementSibling; }
      (at || head).insertAdjacentElement('afterend', row);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:29', e); }
  }
  function deckSettingsGet(o) {
    try {
      const v = localStorage.getItem(o.key);
      if (o.kind === 'number') return deckSettingsNumberValue(o,v==null?o.def:v);
      if (o.kind === 'select') return v == null || !o.options.some(x => x[0] === v) ? o.def : v;
      return v == null ? !!o.def : v === '1';
    } catch (e) { return o.kind === 'select' ? o.def : !!o.def; }
  }
  function deckSettingsToggle(o) {
    o = Object.assign({ kind: 'toggle' }, o);
    DECK_SET_ROWS.push(o);
    deckSettingsPlace(o, deckSettingsRowEl(o, '<input type="checkbox" id="' + o.id + '">'));
    deckSettingsSync(o);
  }
  function deckSettingsSelect(o) {
    o = Object.assign({ kind: 'select' }, o);
    DECK_SET_ROWS.push(o);
    const sel = '<select id="' + o.id + '">' + o.options.map(x => '<option value="' + escHtml(x[0]) + '">' + escHtml(x[1]) + '</option>').join('') + '</select>';
    deckSettingsPlace(o, deckSettingsRowEl(o, sel));
    deckSettingsSync(o);
  }
  function deckSettingsNumber(o) {
    o = Object.assign({ kind: 'number', min: 0, max: 100, step: 1 }, o);
    DECK_SET_ROWS.push(o);
    deckSettingsPlace(o, deckSettingsRowEl(o, '<input type="number" id="' + o.id + '" min="' + o.min + '" max="' + o.max + '" step="' + o.step + '">'));
    deckSettingsSync(o);
  }
  function deckSettingsSync(o) {
    try {
      const el = document.getElementById(o.id);
      if (!el) return;
      if (o.kind === 'select' || o.kind === 'number') el.value = deckSettingsGet(o); else el.checked = deckSettingsGet(o);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:56', e); }
  }
  function deckSettingsSaveRows() {
    DECK_SET_ROWS.forEach((o) => {
      try {
        const el = document.getElementById(o.id);
        if (!el) return;
        const before = deckSettingsGet(o);
        const now = o.kind === 'number' ? (el.value.trim() && Number.isFinite(+el.value) ? deckSettingsNumberValue(o,el.value) : before) : o.kind === 'select' ? el.value : !!el.checked;
        localStorage.setItem(o.key, o.kind === 'select' || o.kind === 'number' ? String(now) : (now ? '1' : '0'));
        if (before !== now && typeof o.onChange === 'function') { try { o.onChange(now); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:66', e); } }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:67', e); }
    });
  }
  try {
    document.addEventListener('click', (e) => {
      try {
        if (e.target.closest && e.target.closest('#settingsBtn')) setTimeout(() => DECK_SET_ROWS.forEach(deckSettingsSync), 120);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:75', err); }
    }, true);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:77', e); }
  deckSettingsOnCommit(document, deckSettingsSaveRows, true);
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { settingsRows: () => DECK_SET_ROWS.map(o => ({ id: o.id, key: o.key, value: deckSettingsGet(o), placed: !!document.getElementById(o.id) })), settingsRowsSave: () => { deckSettingsSaveRows(); return true; } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('01b-settings-toggles:78', e); }
