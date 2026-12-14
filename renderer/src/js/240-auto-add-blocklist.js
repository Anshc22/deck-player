  // ═══ Auto-add block list ═══
  // Removing a queue item records it in deck_smartfill_removed_v1 so binge,
  // feed top-ups and upload watchers cannot put it back. Until now that list
  // had no UI: the only way out was adding the video by hand. This is the
  // view / allow / clear surface behind More ▸ Auto-add block list.
  function sabKeys() {
    try { return Array.from(deckSmartFillRemovedItems() || []); } catch (e) { return []; }
  }
  function sabKeyUrl(key) {
    const k = String(key || '');
    const yt = /^yt:([A-Za-z0-9_-]{6,})$/.exec(k);
    if (yt) return 'https://www.youtube.com/watch?v=' + yt[1];
    const twv = /^twv:(\d+)$/.exec(k);
    if (twv) return 'https://www.twitch.tv/videos/' + twv[1];
    const tw = /^tw:([a-z0-9_]+)$/.exec(k);
    if (tw) return 'https://www.twitch.tv/' + tw[1];
    const kk = /^kk:([a-z0-9_]+)$/.exec(k);
    if (kk) return 'https://kick.com/' + kk[1];
    return '';
  }
  function sabName(key) {
    let name = '';
    const url = sabKeyUrl(key) || key;
    try { if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(url, url); } catch (e) { name = ''; }
    if (!name || name === url) {
      try { const info = (typeof deckVinfoGet === 'function') ? deckVinfoGet(url) : null; if (info && info.title) name = info.title; } catch (e) { /* no cached title */ }
    }
    if (!name || name === url) {
      try { const info = (typeof deckWatchInfo === 'function') ? deckWatchInfo(url) : null; if (info && info.title) name = info.title; } catch (e) { /* no cached title */ }
    }
    return String(name || key);
  }
  function sabRow(key) {
    const row = document.createElement('div');
    row.className = 'sab-row';
    const label = document.createElement('div');
    label.className = 'sab-name';
    const b = document.createElement('b');
    b.textContent = sabName(key).slice(0, 140);
    const small = document.createElement('small');
    small.textContent = String(key).slice(0, 180);
    label.append(b, small);
    const allow = document.createElement('button');
    allow.type = 'button';
    allow.className = 'sab-allow';
    allow.textContent = 'Allow';
    allow.setAttribute('aria-label', 'Allow ' + sabName(key) + ' in automatic adds again');
    allow.addEventListener('click', () => {
      try {
        if (typeof deckSmartFillAllowKeys === 'function') deckSmartFillAllowKeys([key]);
        else if (typeof deckSmartFillAllowItems === 'function') deckSmartFillAllowItems([key]);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('240-auto-add-blocklist:allow', e); }
      try { errorLine.textContent = 'Allowed “' + sabName(key).slice(0, 60) + '” in automatic adds again.'; } catch (e) { /* status is optional */ }
      sabPaint();
    });
    row.append(label, allow);
    return row;
  }
  let sabBody = null;
  function sabPaint() {
    if (!sabBody) return;
    const keys = sabKeys();
    sabBody.innerHTML = '';
    const clearBtn = document.getElementById('sabClear');
    if (clearBtn) clearBtn.disabled = keys.length === 0;
    const summary = document.createElement('p');
    summary.className = 'sab-summary';
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    summary.textContent = keys.length
      ? keys.length + (keys.length === 1 ? ' video is' : ' videos are') + ' kept out of automatic adds. Allowing one lets binge, feed top-ups and upload watchers offer it again.'
      : 'Nothing is blocked. Videos you remove with the queue × are listed here.';
    sabBody.appendChild(summary);
    if (!keys.length) return;
    const list = document.createElement('div');
    list.className = 'sab-list';
    keys.slice().reverse().forEach(k => list.appendChild(sabRow(k)));
    sabBody.appendChild(list);
  }
  function sabOpen() {
    if (typeof msModal !== 'function') {
      try { errorLine.textContent = 'Restart Deck to manage the auto-add block list.'; } catch (e) { /* nothing to say */ }
      return null;
    }
    const bd = msModal('sabModal',
      '<div class="sub-head"><div><h2>Auto-add block list</h2>' +
      '<div class="sub-file">Videos you removed from Media library on purpose — kept out of binge, feed top-ups and new-upload auto-add</div></div>' +
      '<button type="button" class="sub-x" id="sabX" title="Close">×</button></div>' +
      '<div class="sab-body"></div>' +
      '<div class="actions"><button type="button" id="sabClear">Allow all</button>' +
      '<button type="button" class="primary" id="sabDone">Done</button></div>', 'ms-modal sub-modal');
    sabBody = bd.querySelector('.sab-body');
    sabPaint();
    bd.querySelector('#sabX').addEventListener('click', () => bd.remove());
    bd.querySelector('#sabDone').addEventListener('click', () => bd.remove());
    const clear = bd.querySelector('#sabClear');
    clear.disabled = sabKeys().length === 0;
    clear.addEventListener('click', () => {
      try {
        if (typeof deckSmartFillAllowKeys === 'function') deckSmartFillAllowKeys(sabKeys());
        else if (typeof deckSmartFillAllowItems === 'function') deckSmartFillAllowItems(sabKeys());
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('240-auto-add-blocklist:clear', e); }
      try { errorLine.textContent = 'Auto-add block list cleared.'; } catch (e) { /* status is optional */ }
      clear.disabled = true;
      sabPaint();
    });
    return bd;
  }
  try {
    const btn = document.getElementById('smartFillBlockBtn');
    if (btn) btn.addEventListener('click', () => { try { sabOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('240-auto-add-blocklist:open', e); } });
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      sabOpen: () => { const bd = sabOpen(); return !!bd; },
      sabList: () => sabKeys(),
      sabAllow: (u) => { try { if (typeof deckSmartFillAllowKeys === 'function') deckSmartFillAllowKeys([u]); else deckSmartFillAllowItems([u]); sabPaint(); return true; } catch (e) { return false; } },
      sabClear: () => { try { if (typeof deckSmartFillAllowKeys === 'function') deckSmartFillAllowKeys(sabKeys()); else deckSmartFillAllowItems(sabKeys()); sabPaint(); return true; } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('240-auto-add-blocklist:boot', e); }
