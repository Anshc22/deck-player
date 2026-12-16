  // ═══ Per-slot rotate / flip · per-window always-on-top · multi-monitor memory ═══

  // ——— Rotate / flip (composes with the existing zoom + pan) ———
  function trZ(i) { return deckZoomState(i); }
  function trRotate(i, dir) {
    const z = trZ(i);
    if (!z) return false;
    z.rot = dir === 0 ? 0 : ((((z.rot | 0) + dir) % 360) + 360) % 360;
    deckApplyZoom(i);
    try { imemCapture(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:10', e); }
    pbOsd(i, '↻ ' + (z.rot | 0) + '°');
    return true;
  }
  function trFlip(i, axis) {
    const z = trZ(i);
    if (!z) return false;
    if (axis === 'h') z.fh = !z.fh; else if (axis === 'v') z.fv = !z.fv; else { z.fh = false; z.fv = false; }
    deckApplyZoom(i);
    try { imemCapture(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:19', e); }
    pbOsd(i, z.fh || z.fv ? 'flipped' : 'flip off');
    return true;
  }
  function trReset(i) {
    const z = trZ(i);
    if (!z) return;
    z.rot = 0; z.fh = false; z.fv = false;
    deckApplyZoom(i);
    try { imemCapture(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:28', e); }
  }
  // A quarter turn depends on the box size: keep it fitted through resizes and reloads.
  let trSig = {};
  setInterval(() => {
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i], z = s && s.zoom;
      if (!z || !(z.rot || z.fh || z.fv)) { delete trSig[i]; continue; }
      const el = screens[i] && screens[i].querySelector('iframe, video');
      const sig = el ? el.clientWidth + 'x' + el.clientHeight + ':' + z.rot + (z.fh ? 'h' : '') + (z.fv ? 'v' : '') + ':' + (el.style.transform ? 1 : 0) : '';
      if (sig !== trSig[i]) { trSig[i] = sig; try { deckApplyZoom(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:38', e); } }
    }
  }, 700);
  window.addEventListener('resize', () => { trSig = {}; });

  // ——— PiP / window always-on-top ———
  async function trPipTop(i, on) {
    if (!window.deck || !window.deck.windowTop) { errorLine.textContent = 'Restart Deck to pin windows.'; return null; }
    const info = await window.deck.placesInfo();
    const open = info && info.windows && info.windows.some(w => w.key === 'pip:' + i && w.open);
    if (!open) {
      await deckPipSlot(i, false);
      await new Promise(r => setTimeout(r, 700));
    }
    const r = await window.deck.windowTop('pip:' + i, typeof on === 'boolean' ? on : undefined);
    if (r && r.ok) errorLine.textContent = 'Slot ' + (i + 1) + ' PiP: ' + (r.onTop ? 'always on top (above your game)' : 'normal window') + '.';
    return r;
  }

  // ——— Slot ⚙ popup ———
  try {
    const __openSlotPopupTr = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __openSlotPopupTr.apply(this, arguments);
      try {
        const pop = slotPopupEl, s = slots[i];
        if (!pop || !s || !s.parsed || slotPopupSlot !== i) return r;
        const rowOf = (label) => [...pop.querySelectorAll('.slot-popup-row')].find(x => (x.firstElementChild && x.firstElementChild.textContent.trim()) === label);
        const mk = (label, after) => {
          const row = document.createElement('div');
          row.className = 'slot-popup-row tr-row';
          row.innerHTML = '<span></span><span class="slot-popup-opts"></span>';
          row.firstElementChild.textContent = label;
          if (after) after.insertAdjacentElement('afterend', row); else pop.appendChild(row);
          return row;
        };
        const btn = (row, text, on, tip, fn) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = text; b.title = tip;
          if (on) b.classList.add('on');
          b.addEventListener('click', (e) => { e.stopPropagation(); fn(); openSlotPopupRefresh(i); });
          row.lastElementChild.appendChild(b);
        };
        const z = trZ(i) || {};
        const pan = rowOf('Pan') || rowOf('Zoom');
        const row = mk('Rotate', pan);
        btn(row, '↺', false, 'Rotate 90° counter-clockwise (vertical video)', () => trRotate(i, -90));
        btn(row, '↻', false, 'Rotate 90° clockwise (Alt+R)', () => trRotate(i, 90));
        btn(row, ((z.rot | 0) || 0) + '°', !!(z.rot | 0), 'Reset rotation', () => trRotate(i, 0));
        btn(row, '↔', !!z.fh, 'Flip horizontally', () => trFlip(i, 'h'));
        btn(row, '↕', !!z.fv, 'Flip vertically', () => trFlip(i, 'v'));
        const win = mk('Window', row);
        btn(win, 'PiP', false, 'Open this slot in its own picture-in-picture window', () => deckPipSlot(i, false));
        btn(win, 'PiP on top', false, 'Toggle always-on-top for this slot’s PiP (opens it if needed) — keeps it above a game', () => trPipTop(i));
        const pr = pop.getBoundingClientRect();
        if (pr.bottom > innerHeight - 8) pop.style.top = Math.max(8, innerHeight - pr.height - 8) + 'px';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:94', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:97', e); }

  // ═══ Windows & displays ═══
  const WD_NAME = (k) => k === 'main' ? 'Main window' : k === 'wall' ? 'Video wall' : k === 'control' ? 'Control deck' : k === 'pip:follow' ? 'PiP (follows active slot)' : /^pip:/.test(k) ? 'PiP · slot ' + (+k.slice(4) + 1) : /^panel:/.test(k) ? 'Pop-out · ' + k.slice(6) : k;
  async function wdPaint(bd) {
    const box = bd.querySelector('#wdList');
    if (!box || !window.deck || !window.deck.placesInfo) return;
    const info = await window.deck.placesInfo();
    if (!info || !info.ok || !bd.isConnected) return;
    const disp = (n) => n == null ? '' : (n < 0 ? 'gone' : 'Display ' + (n + 1));
    const sig = JSON.stringify([info.displays,info.windows.map(w => [w.key, w.open, w.wasOpen, w.display, w.top,w.max]),info.restore]);
    if (box._sig !== sig) {
      box._sig = sig;
      const paintWd = () => {
        box.innerHTML = info.windows.length ? info.windows.map(w => '<div class="wd-row' + (w.open ? '' : ' closed') + '" data-k="' + escHtml(w.key) + '"><span class="wd-n">' + escHtml(WD_NAME(w.key)) + '</span><span class="wd-d">' + escHtml(disp(w.display)) + (w.max ? ' · maximized' : '') + '</span>' +
          (w.open ? '<label title="Keep this window above every other window (e.g. a game)"><input type="checkbox" data-top="1"' + (w.top ? ' checked' : '') + '> Always on top</label><button type="button" data-next="1" title="Choose a connected display for this window">Switch display…</button><button type="button" data-focus="1">Show</button>' + (w.key === 'main' ? '' : '<button type="button" data-close="1">Close</button>') :
            (w.key !== 'main' ? '<button type="button" data-reopen="1" title="Open it again where it was">' + (w.wasOpen ? 'Reopen (was open)' : 'Open') + '</button><button type="button" data-forget="1" title="Forget its position">×</button>' : '')) + '</div>').join('') : '<div class="ms-empty">No windows remembered yet — open a PiP, the video wall or a pop-out.</div>';
        bd.querySelector('#wdDisplays').innerHTML = info.displays.map(d => '<span class="wd-disp' + (d.primary ? ' primary' : '') + '">Display ' + (d.index + 1) + ' · ' + Number(d.w) + '×' + Number(d.h) + (d.scale !== 1 ? ' @' + Math.round(d.scale * 100) + '%' : '') + (d.primary ? ' · primary' : '') + '</span>').join('');
        const cb = bd.querySelector('#wdRestore'); if (cb && document.activeElement !== cb) cb.checked = !!info.restore;
      };
      if (typeof deckKeepScroll === 'function') deckKeepScroll(bd, paintWd);
      else paintWd();
    }
  }
  function wdOpen() {
    const bd = msModal('wdModal', '<h2>Windows &amp; displays</h2><p class="hint">Deck remembers where each window was — display, size, maximized, always-on-top — and reopens the ones that were open when you last quit, on the same monitor. If a monitor is missing, the window lands on the primary display.</p>' +
      '<div class="wd-displays" id="wdDisplays"></div><div class="ev-list" id="wdList"></div>' +
      '<div class="row"><label for="wdRestore">Reopen my PiP / wall / control / pop-out windows when Deck starts</label><input type="checkbox" id="wdRestore" checked></div>' +
      '<div class="actions"><button type="button" id="wdForgetAll" title="Forget positions of windows that are closed">Forget closed windows</button><button type="button" id="wdClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#wdClose').addEventListener('click', () => { clearInterval(bd._t); bd.remove(); });
    bd.querySelector('#wdRestore').addEventListener('change', (e) => window.deck.placesSet({ restore: e.target.checked }));
    bd.querySelector('#wdForgetAll').addEventListener('click', async () => { await window.deck.placesForget(); wdPaint(bd); });
    bd.querySelector('#wdList').addEventListener('click', async (e) => {
      const row = e.target.closest('.wd-row');
      if (!row) return;
      const k = row.dataset.k;
      if (e.target.matches('[data-top]')) await window.deck.windowTop(k, e.target.checked);
      else if (e.target.closest('[data-next]')) { await deckDisplayPicker(k); }
      else if (e.target.closest('[data-focus]')) await window.deck.windowFocus(k);
      else if (e.target.closest('[data-close]')) await window.deck.windowClose(k);
      else if (e.target.closest('[data-reopen]')) await window.deck.windowReopen(k);
      else if (e.target.closest('[data-forget]')) await window.deck.placesForget(k);
      setTimeout(() => wdPaint(bd), 500);
    });
    bd._t = setInterval(() => { if (!bd.isConnected) clearInterval(bd._t); else wdPaint(bd); }, 1500);
    wdPaint(bd);
    return bd;
  }

  // ——— Menu, palette, shortcuts ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#wdBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'wdBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Windows & displays…'; b.title = 'Where each window lives, always-on-top, reopen at start';
        b.addEventListener('click', () => wdOpen()); menu.appendChild(b);
      }
      [
        { label: 'Windows & displays: always-on-top, monitors, reopen at start…', run: () => wdOpen(), hay: 'window monitor display pip top pin restore' },
        { label: 'Rotate active slot 90° clockwise', run: () => trRotate(activeSlot, 90), hay: 'rotate vertical video turn' },
        { label: 'Rotate active slot 90° counter-clockwise', run: () => trRotate(activeSlot, -90), hay: 'rotate vertical video turn' },
        { label: 'Flip active slot horizontally', run: () => trFlip(activeSlot, 'h'), hay: 'flip mirror' },
        { label: 'Flip active slot vertically', run: () => trFlip(activeSlot, 'v'), hay: 'flip mirror' },
        { label: 'Reset rotate / flip on active slot', run: () => trReset(activeSlot), hay: 'rotate flip reset' },
        { label: 'PiP of active slot: always on top on / off', run: () => trPipTop(activeSlot), hay: 'pip pin above game floating' }
      ].forEach(x => deckPaletteExtra.push(x));
      [
        { id: 'rotate-cw', label: 'Rotate active slot 90° clockwise', def: 'alt+r' },
        { id: 'rotate-ccw', label: 'Rotate active slot 90° counter-clockwise', def: '' },
        { id: 'flip-h', label: 'Flip active slot horizontally', def: 'alt+shift+r' },
        { id: 'flip-v', label: 'Flip active slot vertically', def: '' },
        { id: 'pip-top', label: 'PiP of the active slot: always on top on / off', def: '' },
        { id: 'windows-dialog', label: 'Windows & displays', def: '' }
      ].forEach(d => { if (!DECK_SC.defs.some(x => x.id === d.id)) DECK_SC.defs.push(d); });
      deckRebuildShortcutIndex();
      const __runTr = deckRunAction;
      deckRunAction = function(id) {
        switch (id) {
          case 'rotate-cw': trRotate(activeSlot, 90); return true;
          case 'rotate-ccw': trRotate(activeSlot, -90); return true;
          case 'flip-h': trFlip(activeSlot, 'h'); return true;
          case 'flip-v': trFlip(activeSlot, 'v'); return true;
          case 'pip-top': trPipTop(activeSlot); return true;
          case 'windows-dialog': wdOpen(); return true;
        }
        return __runTr.apply(this, arguments);
      };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:181', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      rotate: (i, d) => trRotate(i, d), flip: (i, a) => trFlip(i, a),
      zoomOf: (i) => { const z = deckZoomState(i); return z ? Object.assign({}, z) : null; },
      pipTop: (i, on) => trPipTop(i, on),
      windowsOpen: () => { wdOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('57-transform-windows:190', e); }
