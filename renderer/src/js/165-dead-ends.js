  // ═══ No dead ends: "do X first" messages come with the button that does X ═══
  // Every status message reaches the user as a toast (100-toasts mirrors
  // #errorLine). When one names a missing step — a key, a sign-in, a setting,
  // a mode that is off — the toast carries a button that takes that step:
  // opens Settings at the exact field (expanded, scrolled, highlighted),
  // starts the sign-in, or turns the mode on. One table covers every feature,
  // including errors that come back from the main process.
  function deckSettingsTo(id, click) {
    const go = () => {
      const el = document.getElementById(id);
      if (!el) return false;
      try {
        // Expand a collapsed section that hides the target.
        let row = el;
        while (row.parentElement && !row.parentElement.querySelector(':scope > .settings-section')) row = row.parentElement;
        let sec = row.previousElementSibling;
        while (sec && !sec.classList.contains('settings-section')) sec = sec.previousElementSibling;
        if (sec && sec.classList.contains('collapsed')) sec.click();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:19', e); }
      try { el.scrollIntoView({ block: 'center', behavior: (window.__deckMotion && window.__deckMotion.off()) ? 'auto' : 'smooth' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:20', e); }
      el.classList.add('dk-flash');
      setTimeout(() => { try { el.classList.remove('dk-flash'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:22', e); } }, 1800);
      if (click) setTimeout(() => { try { el.click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:23', e); } }, 350);
      else setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:24', e); } }, 350);
      return true;
    };
    const modal = document.getElementById('settingsModal');
    if (modal && modal.classList.contains('open')) return go();
    try { document.getElementById('settingsBtn').click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:29', e); }
    setTimeout(go, 260);
    return true;
  }
  function deckDeadPasteLink() {
    const inp = document.getElementById('urlInput');
    if (!inp) return;
    try { inp.focus(); inp.select(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:36', e); }
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then((t) => {
          t = String(t || '').trim();
          if (/^https?:\/\/\S+$/i.test(t) && !inp.value.trim()) { inp.value = t; inp.select(); }
        }).catch(() => {});
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:44', e); }
  }
  const deckClick = (id) => () => { try { document.getElementById(id).click(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:46', e); } };
  function deckFavActiveChannel(platforms) {
    try {
      const s = slots[activeSlot];
      const p = s && s.parsed;
      if (!p || platforms.indexOf(p.kind) < 0 || !p.channel) return null;
      return { label: 'Favorite ' + p.channel, run: () => { try { toggleFavorite({ url: s.url, label: s.label || p.channel, kind: p.kind }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:52', e); } } };
    } catch (e) { return null; }
  }
  // [pattern, label | (text) => action|null, run]
  const DEAD_ENDS = [
    [/AI needs (a|your own) (API )?key|Add your API key first|needs an API key \+ model|AI naming needs a key|Pick a model first/i, 'Open AI settings', () => deckSettingsTo('aiKey')],
    [/OpenSubtitles (needs an API key|rejected that API key)|OpenSubtitles API key first|Add your API key above, then Search/i, 'Add OpenSubtitles key', () => deckSettingsTo('setSubsKey')],
    [/YouTube API key|add an API key in Settings|set an API key or retry/i, 'Add YouTube API key', () => deckSettingsTo('setYoutube')],
    [/YouTube OAuth Client-ID|YouTube (?:OAuth )?client ID/i, 'Add YouTube Client-ID', () => deckSettingsTo('setYtClientId')],
    [/Twitch Client-ID|(?:^|\b)Twitch[^.]*Client-ID/i, 'Add Twitch Client-ID', () => deckSettingsTo('setTwitch')],
    [/Connect Twitch|reconnect Twitch|No pending Twitch device login|Device code expired/i, 'Connect Twitch', () => deckSettingsTo('btnTwitchConnect', true)],
    [/Connect YouTube first/i, 'Connect YouTube', () => deckSettingsTo('btnYtConnect', true)],
    [/Spotify Client-ID|Spotify app.s Client ID/i, 'Open Spotify settings', () => deckSettingsTo('btnSpConnect')],
    [/Connect Spotify first|Spotify session expired|connect in Settings for live controls/i, 'Connect Spotify', () => deckSettingsTo('btnSpConnect', true)],
    [/Kick Client[- ]ID|Kick app.s Client ID|Kick Client secret/i, 'Add Kick Client ID', () => deckSettingsTo('setKickClientId')],
    [/Connect Kick|reconnect Kick|Kick session expired/i, 'Connect Kick', () => deckSettingsTo('btnKickConnect', true)],
    [/Updates aren.t set up/i, 'Set update repo', () => deckSettingsTo('setUpdateRepo')],
    [/re-enter it in Settings/i, 'Open Settings', deckClick('settingsBtn')],
    [/Clip buffer is off|Turn on Clip buffer first/i, 'Turn on clip buffer', deckClick('clipBufferBtn')],
    [/Start a recording first|press B while recording first/i, 'Start recording', deckClick('recordSlotBtn')],
    [/Attach subtitles first/i, 'Subtitles & audio', () => { try { subOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:70', e); } }],
    [/No transcript — open Transcript/i, 'Open transcript', () => { try { transcriptOpen(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:71', e); } }],
    [/Play a local file first/i, 'Open a file', deckClick('openFileBtn')],
    [/Select favorites first/i, 'Select favorites', () => { try { batchToggleMode(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:73', e); } }],
    [/Favorite a Twitch or Kick channel first|Favorite a Twitch channel first|Favorite a Kick channel first/i,
      (t) => deckFavActiveChannel(/Twitch or Kick/i.test(t) ? ['twitch', 'kick'] : /Kick/.test(t) ? ['kick'] : ['twitch']), null],
    [/(Slot|Active slot) is empty|Load a (video|stream)[^.]* first|Nothing to add — load a slot first|the active slot is empty|Paste or type a [^.]*link first|Enter a URL first|Clipboard is empty/i,
      'Paste a link', deckDeadPasteLink]
  ];
  // { label, run } for a status text, or null.
  function deckDeadEndAction(text) {
    const t = String(text || '');
    for (const [re, label, run] of DEAD_ENDS) {
      if (!re.test(t)) continue;
      if (typeof label === 'function') { const a = label(t); if (a) return a; continue; }
      return { label, run };
    }
    return null;
  }
  try {
    Object.assign(window.__deck25, {
      deadEndAction: (t) => { const a = deckDeadEndAction(t); return a ? a.label : null; },
      settingsTo: (id, click) => deckSettingsTo(id, click)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('165-dead-ends:94', e); }
