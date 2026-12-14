  // ═══ Bundled player update check (hls.js / dash.js) ═══
  // The native players ship vendored copies (renderer/vendor). This checks
  // the latest npm releases through the main process, reports weekly (and on
  // demand), and links the exact replacement files: refreshing vendor +
  // rebuild picks the update up. Never swaps files at runtime.
  const PV = { busy: false, last: null };
  function pvGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function pvPut(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:8', e); } }
  // Background checks cache results; version details open only on request.
  async function pvCheck(mock, quiet) {
    if (PV.busy) return PV.last;
    PV.busy = true;
    const say = (t) => { if (!quiet) errorLine.textContent = t; };
    say('Checking player versions…');
    try {
      if (!window.deck || !window.deck.playerVersions) { say('Player version check needs the app bridge.'); return null; }
      const r = await window.deck.playerVersions(mock ? { mock } : null);
      PV.last = r;
      try { if (r && r.ok) pvPut('deck_player_versions_v1', JSON.stringify({ ts: Date.now(), r })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:19', e); }
      if (!r) say('Player version check failed.');
      else if (!r.ok) say('Player versions: local hls.js ' + ((r.hls && r.hls.local) || '?') + ' / dash.js ' + ((r.dash && r.dash.local) || '?') + ' — latest unreadable (' + (r.error || 'offline?') + ').');
      else if (r.updatedAny) say('Players updated automatically (hls.js ' + r.hls.local + ', dash.js ' + r.dash.local + ').');
      else if (r.update) say('Player update available — opening details.');
      else say('Players up to date (hls.js ' + r.hls.local + ', dash.js ' + r.dash.local + ').');
      if (r && r.ok && (r.update || r.updatedAny) && !quiet) pvShow(r);
      return r;
    } catch (e) { say('Player version check failed.'); return null; }
    finally { PV.busy = false; }
  }
  function pvShow(r) {
    const row = (name, f) => {
      const up = f.latest && f.local && f.latest !== f.local;
      const status = f.updated
        ? 'Updated automatically ' + escHtml(f.prev || '?') + ' → <em>' + escHtml(f.local) + '</em> (active on next stream / reload)'
        : up
          ? escHtml(f.local || '?') + ' → <em>' + escHtml(f.latest) + '</em> (auto-update failed; retry below)'
          : escHtml(f.local || '?') + ' (latest' + (f.source === 'auto-updated' ? ', auto-updated' : '') + ')';
      return '<div class="nch-row" style="display:block;"><b>' + escHtml(name) + ' · ' + status + '</b>' +
        '<div class="lp-m">' + escHtml(f.file || '') + (up && f.cdn ? ' · <a href="#" data-cdn="' + escHtml(f.cdn) + '">manual link</a>' : '') + '</div></div>';
    };
    const bd = msModal('pvModal', '<h2>Video player versions</h2>' +
      '<p class="hint">hls.js and dash.js auto-update weekly in the background — no manual downloads or rebuilds needed.</p>' +
      row('hls.js', r.hls || {}) + row('dash.js', r.dash || {}) +
      '<div class="actions"><button type="button" id="pvRecheck">Check &amp; update now</button><button type="button" class="primary" id="pvClose">Done</button></div>', 'ms-modal');
    bd.querySelector('#pvClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:39', e); } });
    bd.querySelector('#pvRecheck').addEventListener('click', async () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:40', e); } await pvCheck(); });
    bd.addEventListener('click', (e) => {
      const a = e.target.closest('[data-cdn]');
      if (!a) return;
      e.preventDefault();
      try {
        const u = a.dataset.cdn;
        if (navigator.clipboard) navigator.clipboard.writeText(u);
        errorLine.textContent = 'Download link copied — save it over renderer/vendor and rebuild.';
        if (window.deck && window.deck.openExternal) window.deck.openExternal(u).catch(() => {});
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('126-player-update:50', err); }
    });
    return bd;
  }
  function pvAuto() {
    try {
      if (pvGet('deck_player_autocheck', '1') !== '1') return;
      const last = JSON.parse(pvGet('deck_player_versions_v1', '{}') || '{}');
      if (last && last.ts && Date.now() - last.ts < 7 * 24 * 3600 * 1000) return;
      pvCheck(null, true).catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:60', e); }
  }
  setTimeout(pvAuto, 45000);
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Check bundled player versions (hls.js / dash.js)…', run: () => pvCheck(), hay: 'player hls dash version update check bundled vendor' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:68', e); }
  })();
  (function() {
    try {
      const syncPv = () => { try { const el = document.getElementById('setPlayerAuto'); if (el) el.checked = pvGet('deck_player_autocheck', '1') === '1'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:72', e); } };
      const savePv = () => { try { const el = document.getElementById('setPlayerAuto'); if (el) pvPut('deck_player_autocheck', el.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:73', e); } };
      const b = document.getElementById('settingsBtn'); if (b) b.addEventListener('click', () => setTimeout(syncPv, 80));
      const s = document.getElementById('settingsSave'); if (s) deckSettingsOnCommit(s, savePv);
      document.addEventListener('click', (e) => { if (e.target && e.target.id === 'playerCheckBtn') { try { pvCheck(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('126-player-update:76', err); } } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:77', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      playerCheck: (mock, quiet) => pvCheck(mock, quiet),
      playerLast: () => PV.last,
      playerAuto: (v) => { if (v !== undefined) pvPut('deck_player_autocheck', v ? '1' : '0'); return pvGet('deck_player_autocheck', '1') === '1'; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('126-player-update:85', e); }
