  // ═══ Auto-quality ladder follows the bandwidth pool ═══
  // The pool used to slam a background slot straight to 480p. Now each slot
  // walks down a ladder (720 → 480 → 360) one rung per degrade request and
  // climbs back the same way on recovery, so a brief squeeze costs one step
  // instead of the full drop. Manual per-slot quality still wins: the ladder
  // never goes below, and recovers to, the slot's chosen level.
  const DECK_LADDER = [1080, 720, 480, 360];
  function deckLadderOn() {
    try { return localStorage.getItem('deck_auto_ladder') !== '0'; } catch (e) { return true; }
  }
  function deckLadderStart(i) {
    try {
      const s = slots[i];
      if (!s) return 1;
      const q = parseInt(s.quality, 10);
      if (isFinite(q)) {
        const at = DECK_LADDER.indexOf(q);
        return at >= 0 ? Math.min(at + 1, DECK_LADDER.length - 1) : 1;
      }
      return 1;
    } catch (e) { return 1; }
  }
  function deckLadderApply(i, rung) {
    const s = slots[i];
    if (!s || !s.parsed) return false;
    const k = s.parsed.kind;
    const nominal = DECK_LADDER[Math.max(0, Math.min(DECK_LADDER.length - 1, rung))];
    const lvl=typeof qualityRecoveryCap==='function'?qualityRecoveryCap(i,nominal):nominal;
    try {
      if (k === 'kick-vod' || k === 'kick' || k === 'twitch-vod' || (k && k.startsWith('local'))) {
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (m && m._deckHls && deckApplyKickQuality(m, lvl)) return lvl;
        return false;
      }
      if (k === 'youtube' || k === 'youtube-channel') {
        const f = screens[i] && screens[i].querySelector('iframe');
        if (f && f.contentWindow) {
          const q = { 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium' }[lvl] || 'large';
          f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: [q] }), '*');
          return lvl;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:42', e); }
    return false;
  }
  function deckLadderTop(i) {
    try {
      const s = slots[i];
      const q = s && parseInt(s.quality, 10);
      if (isFinite(q)) return q;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:50', e); }
    return 'auto';
  }
  try {
    const __degradeL = deckDegradeSlot;
    deckDegradeSlot = function(i, reason) {
      try {
        if (!deckLadderOn()) return __degradeL.apply(this, arguments);
        // A slot on the per-slot 1080›720›480 ladder steps through its own
        // rungs; the _qCap guard below stopped it after the first step.
        if (typeof qlOn === 'function' && qlOn(i)) return __degradeL.apply(this, arguments);
        const s = slots[i];
        if (!s || !s.parsed || s._qCap) return false;
        const rung = (s._ladder != null) ? Math.min(s._ladder + 1, DECK_LADDER.length - 1) : deckLadderStart(i);
        const lvl = deckLadderApply(i, rung);
        if (lvl === false) return __degradeL.apply(this, arguments);
        s._qCap = reason || 'pool'; s._qCapAt = Date.now(); s._ladder = rung;
        try { deckQBadge(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:67', e); }
        return true;
      } catch (e) { return false; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:71', e); }
  try {
    const __undegradeL = deckUndegradeSlot;
    deckUndegradeSlot = function(i) {
      try {
        const s = slots[i];
        if (!s) return;
        if (typeof qlOn === 'function' && qlOn(i)) return __undegradeL.apply(this, arguments);
        if(s._qCap&&typeof qualityRecoveryAllowed==='function'&&!qualityRecoveryAllowed(i))return;
        if (deckLadderOn() && s._ladder != null && s._ladder > 0) {
          s._ladder--;
          const lvl = deckLadderApply(i, s._ladder);
          if (lvl !== false) {
            try {
              const top = deckLadderTop(i);
              if (s._ladder === 0) {
                s._ladder = null;
                s._qCap=null;deckQBadge(i,false);return;
              }
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:89', err); }
            try { deckQBadge(i, true); } catch (err) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:90', err); }
            return;
          }
        }
        try { if (s) s._ladder = null; } catch (err) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:94', err); }
        return __undegradeL.apply(this, arguments);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:96', e); }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:98', e); }
  try {
    const __qbadgeL = deckQBadge;
    deckQBadge = function(i, on) {
      try {
        if (on && deckLadderOn()) {
          const s = slots[i];
          const el = document.getElementById('health' + i);
          if (el && s && s._ladder != null) {
            el.textContent = 'Q↓' + DECK_LADDER[s._ladder];
            el.className = 'health show warn';
            el.title = 'Quality capped at ' + DECK_LADDER[s._ladder] + 'p (' + (s._qCap === 'stutter' ? 'stutter guard' : 'bandwidth pool') + ') — recovers a step at a time';
            if (typeof deckQBadgeAutoHide === 'function') deckQBadgeAutoHide(i, el);
            return;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:113', e); }
      return __qbadgeL.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:116', e); }
  try {
    deckPaletteExtra.push({ label: 'Auto-quality ladder: on / off (stepwise pool caps)', run: () => { try { const on = !deckLadderOn(); localStorage.setItem('deck_auto_ladder', on ? '1' : '0'); errorLine.textContent = 'Auto-quality ladder ' + (on ? 'on — pool caps step 720→480→360.' : 'off — pool caps straight to 480p.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:118', e); } }, hay: 'auto quality ladder bandwidth pool stepwise' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:119', e); }
  try {
    Object.assign(window.__deck25, {
      ladderOn: () => deckLadderOn(),
      ladderSet: (on) => { try { localStorage.setItem('deck_auto_ladder', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:123', e); } return deckLadderOn(); },
      ladderOf: (i) => { try { const s = slots[i]; return s && s._ladder != null ? DECK_LADDER[s._ladder] : null; } catch (e) { return null; } },
      ladderDegrade: (i, reason) => { try { return deckDegradeSlot(i, reason || 'pool'); } catch (e) { return false; } },
      ladderUndegrade: (i) => { try { deckUndegradeSlot(i); return true; } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('135-auto-ladder:128', e); }
