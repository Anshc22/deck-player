  // ═══ Chat follows the focused slot ═══
  // Focusing a slot (click, Alt+number, picker, pressing into its player)
  // brings its chat up too, through the same path as clicking its chat tab.
  // Stacked / grid / merged chat views already show every chat, so they're
  // left alone. Settings ▸ "Chat follows the focused slot" turns it off.
  function deckChatFollowOn() { try { return localStorage.getItem('deck_chat_follow') !== '0'; } catch (e) { return true; } }
  // Chat lock: one slot's chat stays on screen while other slots are made
  // active. Locked state persists; it clears on toggle-off, on locking a
  // different chat, on an explicit manual tab switch, or when the locked
  // slot's stream is closed.
  let deckChatLockedSlot = -1;
  try { const _raw = localStorage.getItem('deck_chat_lock_slot'); if (_raw === 'dgg') deckChatLockedSlot = 'dgg'; else { const _lk = parseInt(_raw, 10); if (Number.isInteger(_lk) && _lk >= 0) deckChatLockedSlot = _lk; } } catch (e) {}
  function deckChatSetLock(i) {
    deckChatLockedSlot = (i === 'dgg' || (Number.isInteger(i) && i >= 0)) ? i : -1;
    try { if (deckChatLockedSlot !== -1) localStorage.setItem('deck_chat_lock_slot', String(deckChatLockedSlot)); else localStorage.removeItem('deck_chat_lock_slot'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:lock-save', e); }
    return deckChatLockedSlot;
  }
  function deckChatLockSlot() {
    if (deckChatLockedSlot === -1) return -1;
    if (deckChatLockedSlot === 'dgg') {
      if (typeof dggTabWanted === 'function' && !dggTabWanted()) return -1;
      return 'dgg';
    }
    try {
      const s = slots[deckChatLockedSlot];
      if (!s || (typeof chatable === 'function' && !chatable(s))) { deckChatSetLock(-1); return -1; }
      if (typeof layoutCount === 'number' && deckChatLockedSlot >= layoutCount) return -1;
    } catch (e) {}
    return deckChatLockedSlot;
  }
  function deckChatToggleLock(i) {
    const next = deckChatLockedSlot === i ? -1 : i;
    deckChatSetLock(next);
    if (next >= 0) activeChatTab = next;
    try { refreshChats(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:lock-refresh', e); }
    return next;
  }
  function deckChatLockHtml(i) {
    const locked = deckChatLockedSlot === i;
    const nm = i === 'dgg' ? 'DGG' : 'slot ' + (i + 1);
    return '<span class="chat-lock-btn' + (locked ? ' locked' : '') + '" data-chat-lock="' + i + '" role="button" tabindex="0" aria-pressed="' + (locked ? 'true' : 'false') + '" title="' + (locked ? 'Unlock chat — keep following the active slot' : 'Lock this chat on screen') + '" aria-label="' + (locked ? 'Unlock chat for ' + nm : 'Lock chat for ' + nm) + '"><svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M7 11V7a5 5 0 0 1 10 0v4"/><rect x="4" y="11" width="16" height="10" rx="2"/></svg></span>';
  }
  function deckChatFollow(i) {
    try {
      if (!deckChatFollowOn()) return false;
      if (deckChatLockSlot() !== -1) return false;
      if (chatStackAll && chatStackAll !== 'tabs') return false;
      if (activeChatTab === i) return false;
      const tab = document.querySelector('#chatTabs .chat-tab[data-slot="' + i + '"]');
      if (!tab || tab.classList.contains('active')) return false;   // no chat for that slot
      tab.click();
      return true;
    } catch (e) { return false; }
  }
  try {
    if (chatTabs) {
      chatTabs.addEventListener('click', (e) => {
        const lk = e.target && e.target.closest ? e.target.closest('[data-chat-lock]') : null;
        if (!lk) return;
        e.stopPropagation(); e.preventDefault();
        deckChatToggleLock(lk.getAttribute('data-chat-lock') === 'dgg' ? 'dgg' : +lk.getAttribute('data-chat-lock'));
      }, true);
      chatTabs.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const lk = e.target && e.target.closest ? e.target.closest('[data-chat-lock]') : null;
        if (!lk) return;
        e.preventDefault(); e.stopPropagation();
        deckChatToggleLock(lk.getAttribute('data-chat-lock') === 'dgg' ? 'dgg' : +lk.getAttribute('data-chat-lock'));
      }, true);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:lockwire', e); }
  try {
    const __deckChatLockClose = closeSlot;
    closeSlot = function(i) {
      const r = __deckChatLockClose.apply(this, arguments);
      try { if (deckChatLockedSlot >= 0 && !slots[deckChatLockedSlot]) deckChatSetLock(-1); } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:lock-close', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:lockwrap', e); }
  try {
    deckHookAfter('setActiveSlot', '174-chat-follows-slot', () => {
      try { deckChatFollow(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:22', e); }
    }, { order: 55 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:25', e); }
  // Settings row: shown on open, stored on Save.
  try {
    const cb = () => document.getElementById('setChatFollow');
    const sb = document.getElementById('settingsBtn'), sv = document.getElementById('settingsSave');
    if (sb) sb.addEventListener('click', () => { try { if (cb()) cb().checked = deckChatFollowOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:30', e); } });
    if (sv) deckSettingsOnCommit(sv, () => { try { if (cb()) localStorage.setItem('deck_chat_follow', cb().checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:31', e); } }, true);
    if (cb()) cb().checked = deckChatFollowOn();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:33', e); }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      chatFollow: (on) => { if (typeof on === 'boolean') localStorage.setItem('deck_chat_follow', on ? '1' : '0'); return deckChatFollowOn(); },
      chatTab: () => activeChatTab,
      chatLock: (i) => (typeof i === 'number' || i === 'dgg' ? deckChatToggleLock(i) : deckChatLockSlot()),
      chatLockSet: (i) => deckChatSetLock(i),
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('174-chat-follows-slot:39', e); }
