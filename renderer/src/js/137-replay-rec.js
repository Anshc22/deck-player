  // ═══ Instant-replay buffer config + on-screen REC indicator ═══
  // The clip buffer length was askText-only; now it persists
  // (deck_clip_secs, 5–600s) with a settings-style prompt, and both the clip
  // buffer and video recordings show an on-screen badge on the slot: ● REC
  // + elapsed for recordings, ◉ + buffered seconds for the replay buffer.
  function deckClipSecsGet() {
    try {
      const v = parseInt(localStorage.getItem('deck_clip_secs') || '', 10);
      if (isFinite(v)) return Math.max(5, Math.min(600, v));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:10', e); }
    try {
      if (typeof deckClipSeconds === 'function') {
        const v2 = deckClipSeconds();
        if (isFinite(v2)) return Math.max(5, Math.min(600, v2));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:16', e); }
    return 30;
  }
  function deckClipSecsSet(s) {
    s = Math.max(5, Math.min(600, Math.round(+s || 30)));
    try { localStorage.setItem('deck_clip_secs', String(s)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:21', e); }
    try { if (typeof deckClipUi === 'function') deckClipUi(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:22', e); }
    return s;
  }
  async function deckClipSecsAsk() {
    try {
      const n = await askText('Replay buffer length (seconds, 5–600)', String(deckClipSecsGet()));
      if (n == null) return null;
      const s = deckClipSecsSet(parseInt(n, 10));
      errorLine.textContent = 'Replay buffer: last ' + s + 's kept.';
      return s;
    } catch (e) { return null; }
  }
  function deckRecBadge() {
    try {
      let anyRec = false, anyBuf = false;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const fr = frames[i];
        if (!fr) continue;
        let badge = fr.querySelector('.deck-recbadge');
        const recHere = (typeof deckRec !== 'undefined' && deckRec.active && (deckRec.slot == null || deckRec.slot === i));
        const bufHere = (typeof deckClip !== 'undefined' && deckClip.on && deckClip.slot === i);
        if (!recHere && !bufHere) { if (badge) badge.remove(); continue; }
        if (!badge) {
          badge = document.createElement('div');
          badge.className = 'deck-recbadge';
          fr.appendChild(badge);
        }
        if (recHere) {
          anyRec = true;
          const el = Math.max(0, Math.floor(((Date.now() - (deckRec.startedAt || Date.now())) / 1000)));
          badge.classList.add('on-air');
          badge.innerHTML = '<span class="recdot"></span><span>REC ' + fmtTime(el) + '</span>';
        } else if (bufHere) {
          anyBuf = true;
          let depth = 0;
          try {
            const ch = deckClip.chunks;
            if (ch && ch.length > 1) depth = Math.round((ch[ch.length - 1].t - ch[0].t) / 1000);
            else depth = deckClipSecsGet();
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:61', e); }
          badge.classList.remove('on-air');
          badge.innerHTML = '<span class="bufdot"></span><span>◉ ' + depth + 's buffered</span>';
        }
      }
      return anyRec || anyBuf;
    } catch (e) { return false; }
  }
  deckEvery(1000, () => { try { deckRecBadge(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:69', e); } });
  // Repaint the badge right after any record/buffer transition.
  try {
    if (typeof deckStartRecord === 'function') {
      const __dsr = deckStartRecord;
      deckStartRecord = function() { const r = __dsr.apply(this, arguments); try { if (r && r.then) r.then(() => setTimeout(deckRecBadge, 300)); else setTimeout(deckRecBadge, 300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:74', e); } return r; };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:76', e); }
  try {
    if (typeof deckRecStop === 'function') {
      const __drs = deckRecStop;
      deckRecStop = function() { const r = __drs.apply(this, arguments); try { setTimeout(deckRecBadge, 300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:80', e); } return r; };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:82', e); }
  try {
    if (typeof deckClipToggle === 'function') {
      const __dct = deckClipToggle;
      deckClipToggle = function() { const r = __dct.apply(this, arguments); try { if (r && r.then) r.then(() => setTimeout(deckRecBadge, 300)); else setTimeout(deckRecBadge, 300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:86', e); } return r; };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:88', e); }
  try {
    if (typeof deckClipStop === 'function') {
      const __dcs = deckClipStop;
      deckClipStop = function() { const r = __dcs.apply(this, arguments); try { setTimeout(deckRecBadge, 300); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:92', e); } return r; };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:94', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Replay buffer length… (5–600s)', run: () => deckClipSecsAsk(), hay: 'replay buffer instant replay length seconds clip' },
      { label: 'Recording: start / stop the active slot', run: () => { try { deckStartRecord(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:98', e); } }, hay: 'record video capture rec' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:100', e); }
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#recBufBtn')) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'recBufBtn'; b.setAttribute('data-dm', '1');
      b.textContent = 'Replay buffer length…'; b.addEventListener('click', () => deckClipSecsAsk()); menu.appendChild(b);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:107', e); }
  try {
    Object.assign(window.__deck25, {
      clipSecs: (v) => (v == null ? deckClipSecsGet() : deckClipSecsSet(v)),
      recBadge: () => deckRecBadge()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('137-replay-rec:113', e); }
