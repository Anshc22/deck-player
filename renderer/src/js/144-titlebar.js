  // ═══ Custom titlebar (frameless main window) ═══
  // The main window runs frameless; this draws the top bar in-app so it
  // matches the Deck theme instead of the OS chrome. Secondary windows
  // (panels, PiP, wall, chat) keep their native frames and never get this.
  // Buttons talk to main over IPC; maximize glyph syncs via deck-winstate.
  // Panels get the same in-app titlebar as the main window. Other secondary
  // windows (PiP, wall, control deck) keep their native frames.
  function deckTbIsMain() {
    let isPanel = false;
    try {
      const q = new URLSearchParams(location.search || '');
      isPanel = q.get('deckwindow') === 'panel';
      if (!isPanel && (q.get('deckwindow') || q.get('pip'))) return false;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:10', e); }
    if (!isPanel) {
      try { if (document.body && document.body.classList.contains('panelwin')) isPanel = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:12', e); }
    }
    return !!(window.deck && window.deck.winMin);
  }
  function deckTbSync(max) {
    try {
      const b = document.getElementById('tbMax');
      if (!b) return;
      b.innerHTML = deckIcon(max ? 'windowRestore' : 'windowMax');
      b.title = max ? 'Restore' : 'Maximize';
      b.setAttribute('aria-label', b.title);
      document.body.classList.toggle('tb-maxed', !!max);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:22', e); }
  }
  function deckTbBuild() {
    try {
      if (!deckTbIsMain()) return null;
      if (document.getElementById('deckTitlebar')) return document.getElementById('deckTitlebar');
      const bar = document.createElement('div');
      bar.id = 'deckTitlebar';
      bar.innerHTML =
        '<div class="tb-brand"><span class="tally-light" id="tbTally"></span><span class="tb-name">Deck</span></div>' +
        '<div class="tb-drag"></div>' +
        '<div class="tb-btns">' +
        '<button type="button" id="tbMin" title="Minimize" aria-label="Minimize" data-no-action-icon>' + deckIcon('windowMin') + '</button>' +
        '<button type="button" id="tbMax" title="Maximize" aria-label="Maximize" data-no-action-icon>' + deckIcon('windowMax') + '</button>' +
        '<button type="button" id="tbClose" title="Close" aria-label="Close" data-no-action-icon>' + deckIcon('x') + '</button>' +
        '</div>';
      // Panels keep their shell hidden for VOD/history/playlists, so the
      // titlebar must live at body level; the main window puts it inside .deck.
      const isPanel = (() => { try { return new URLSearchParams(location.search).get('deckwindow') === 'panel'; } catch (e) { return false; } })() || (document.body && document.body.classList.contains('panelwin'));
      try {
        if (isPanel) {
          document.body.insertBefore(bar, document.body.firstChild);
          document.body.classList.add('has-panel-titlebar');
        } else {
          const deck = document.querySelector('.deck');
          if (deck) deck.insertBefore(bar, deck.firstChild);
          else document.body.insertBefore(bar, document.body.firstChild);
          // One top row: the app header (brand, status, pins, More) lives in
          // the titlebar's drag area instead of a second bar underneath it.
          const header = deck && deck.querySelector(':scope > header');
          document.documentElement.classList.add('has-titlebar');
          if (header) {
            bar.insertBefore(header, bar.querySelector('.tb-btns'));
            bar.classList.add('tb-merged');
            document.documentElement.classList.add('tb-merged');
          }
        }
      } catch (err) {
        try { document.body.insertBefore(bar, document.body.firstChild); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:46', e2); }
      }
      const stop = (e) => { try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:48', err); } };
      bar.querySelector('#tbMin').addEventListener('click', (e) => { stop(e); try { window.deck.winMin(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:49', err); } });
      bar.querySelector('#tbMax').addEventListener('click', (e) => { stop(e); try { window.deck.winMaxToggle().then(r => deckTbSync(r && r.maximized)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:50', err); } });
      bar.querySelector('#tbClose').addEventListener('click', (e) => { stop(e); try { window.deck.winClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:51', err); } });
      bar.addEventListener('dblclick', (e) => {
        try {
          if (e.target && e.target.closest && e.target.closest('.tb-btns, button, input, select, textarea, a, [role="button"], [role="menu"], .more-menu, #pinnedBar, .status-readout')) return;
          window.deck.winMaxToggle().then(r => deckTbSync(r && r.maximized));
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:56', err); }
      });
      try {
        if (window.deck.onWinState) window.deck.onWinState((d) => {
          try {
            if (d && typeof d.maximized === 'boolean') deckTbSync(d.maximized);
            document.body.classList.toggle('winfs', !!(d && d.fullscreen));
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:63', err); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:65', e); }
      try {
        if (window.deck.onWinFs) window.deck.onWinFs((d) => {
          try { document.body.classList.toggle('winfs', !!(d && d.on)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:68', err); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:70', e); }
      // Initial glyph (window may restore maximized).
      try { window.deck.winIsMax().then(r => deckTbSync(r && r.maximized)).catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:72', e); }
      return bar;
    } catch (e) { return null; }
  }
  try {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { try { deckTbBuild(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:77', e); } });
    else deckTbBuild();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:79', e); }
  try {
    Object.assign(window.__deck25, {
      titlebar: () => !!document.getElementById('deckTitlebar'),
      titlebarMax: () => { try { return document.body.classList.contains('tb-maxed'); } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('144-titlebar:85', e); }
