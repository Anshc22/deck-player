  // Mute — do NOT pause: only mute flags / postMessage mute
  document.querySelectorAll('.mute-slot').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMute(+btn.getAttribute('data-slot'));
    });
  });
  function updateSlotChrome() { if(!DeckPanelRuntime.owns('players'))return;
    try { deckSlotStatsPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:9', e); }
    try { autoFitLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:10', e); }
    try {
      for (let zi = 0; zi < MAX_SLOTS; zi++) { try { deckApplyZoom(zi); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:12', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:13', e); }
    document.querySelectorAll('.mute-slot').forEach(btn => {
      const i = +btn.getAttribute('data-slot');
      const s = slots[i];
      btn.style.visibility = s ? 'visible' : 'hidden';
      if (s) {
        const em = effectiveMuted(i);
        btn.classList.toggle('muted', em);
        btn.setAttribute('data-no-action-icon', '');
        const icoKey = em ? 'volumeMute' : 'volume';
        if (btn.dataset.muteIco !== icoKey) {
          btn.dataset.muteIco = icoKey;
          btn.innerHTML = typeof deckIcon === 'function' ? deckIcon(icoKey) : (em ? '🔇' : '🔊');
        }
        const scT = (base, id) => typeof deckShortcutTitle === 'function' ? deckShortcutTitle(base, id) : base;
        btn.title = em ? (s.muted ? scT('Unmute', 'mute-slot') : 'Audible via Solo only — click to mute fully') : scT('Mute', 'mute-slot');
      }
    });
    document.querySelectorAll('.slot-controls').forEach(bar => {
      const fr = bar.closest('.screen-frame');
      const i = fr ? +fr.getAttribute('data-slot') : -1;
      let solo = bar.querySelector('.solo-btn');
      if (!solo && i >= 0) {
        solo = document.createElement('button');
        solo.type = 'button';
        solo.className = 'solo-btn';
        solo.setAttribute('data-slot', String(i));
        solo.textContent = 'S';
        solo.addEventListener('click', (e) => {
          e.stopPropagation();
          toggleSolo(+solo.getAttribute('data-slot'));
        });
        const closeBtn = bar.querySelector('.close-slot');
        if (closeBtn) bar.insertBefore(solo, closeBtn);
        else bar.appendChild(solo);
      }
      if (solo) {
        const s = i >= 0 ? slots[i] : null;
        solo.style.visibility = s ? 'visible' : 'hidden';
        solo.classList.toggle('active', !!(s && s.solo));
        const scSolo = (base) => typeof deckShortcutTitle === 'function' ? deckShortcutTitle(base, 'solo-slot') : base;
        const title = (s && s.solo) ? scSolo('Solo on — click to release') : scSolo('Solo: hear only this slot'); if (solo.title !== title) solo.title = title;
      }
      // Slot settings popup (quality / speed / captions / up-next)
      let gear = bar.querySelector('.slot-settings-btn');
      if (!gear && i >= 0) {
        gear = document.createElement('button');
        gear.type = 'button';
        gear.className = 'slot-settings-btn';
        gear.setAttribute('data-slot', String(i));
        gear.textContent = '⚙';
        gear.addEventListener('click', (e) => {
          e.stopPropagation();
          openSlotPopup(+gear.getAttribute('data-slot'), gear);
        });
        const closeBtn = bar.querySelector('.close-slot');
        if (closeBtn) bar.insertBefore(gear, closeBtn);
        else bar.appendChild(gear);
      }
      if (gear) {
        const s = i >= 0 ? slots[i] : null;
        gear.style.visibility = s ? 'visible' : 'hidden';
        const parts = [];
        if (s && s.quality && s.quality !== 'auto') parts.push(s.quality + 'p');
        // The effective speed (live channels are always 1×), not a stale slot value.
        try { const sp = s ? slotSpeed(i) : 1; if (sp !== 1) parts.push(sp + '×'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio:gear-speed', e); }
        if (s && s.cc) parts.push('CC');
        const title=parts.length?'Slot '+(i+1)+': '+parts.join(' · ')+' — click for settings':'Slot settings: quality, speed, captions, up-next';if(gear.title!==title)gear.title=title;
      }
      // Visually group slot-bar icon clusters with subtle dividers (reuse existing nodes to avoid DOM churn)
      if (i >= 0 && slots[i]) {
        const ensureSepBefore = (key, el) => {
          let sep = bar.querySelector(':scope > .dk-sc-sep[data-sep="' + key + '"]');
          const show = !!(el && el.style.visibility !== 'hidden' && !el.hidden);
          if (!show) { if (sep) sep.hidden = true; return; }
          if (!sep) {
            sep = document.createElement('span');
            sep.className = 'dk-sc-sep';
            sep.dataset.sep = key;
            sep.setAttribute('aria-hidden', 'true');
          }
          sep.hidden = false;
          if (sep.nextElementSibling !== el) bar.insertBefore(sep, el);
        };
        const audioAnchor = bar.querySelector('.mute-slot, .mute-btn, .slot-mute, .restart-slot, .solo-btn');
        const toolsAnchor = bar.querySelector('.follow-slot-btn, .slot-follow-btn, .slot-stats-btn, .slot-settings-btn');
        ensureSepBefore('audio', audioAnchor);
        ensureSepBefore('tools', toolsAnchor && toolsAnchor !== audioAnchor ? toolsAnchor : null);
      } else {
        bar.querySelectorAll(':scope > .dk-sc-sep').forEach(el => { el.hidden = true; });
      }
    });
    // Ensure all chat header icon buttons carry hover tooltip text (#12).
    try {
      const chatPanel = document.getElementById('chatPanel');
      if (chatPanel) {
        chatPanel.querySelectorAll('button').forEach((b) => {
          const tip = b.title || b.getAttribute('aria-label') || (b.textContent || '').replace(/\s+/g, ' ').trim();
          if (tip && !b.title) b.title = tip;
          if (tip && !b.getAttribute('data-tip')) b.setAttribute('data-tip', tip);
        });
      }
    } catch (_e) { deckDebugCatch('04-audio-drag-chat-resize', _e); }
    document.querySelectorAll('.close-slot, .focus-btn').forEach(btn => {
      const i = +btn.getAttribute('data-slot');
      btn.style.visibility = slots[i] ? 'visible' : 'hidden';
    });
    for (let k = 0; k < MAX_SLOTS; k++) { try { updateSpotifySlotButtons(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:79', e); } }
    try { deckPaintSlotLabels(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:80', e); }
  }
  updateSlotChrome = deckHookable('updateSlotChrome', updateSlotChrome);
  // Editable labels + color-coded slots (persisted per URL).
  function deckSlotMetaAll() {
    try { return JSON.parse(localStorage.getItem('deck_slotmeta_v1') || '{}') || {}; } catch (e) { return {}; }
  }
  function deckSlotMetaKey(s) {
    try {
      if (!s) return null;
      if (s.url && /^https?:\/\//i.test(s.url)) return s.url;
      return null;
    } catch (e) { return null; }
  }
  function deckSlotMetaApply(slot, s) {
    try {
      const all = deckSlotMetaAll();
      const key = deckSlotMetaKey(s);
      if (!key || !all[key]) return;
      if (all[key].name) s.customLabel = String(all[key].name).slice(0, 24);
      if (all[key].color) s.color = String(all[key].color).slice(0, 16);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:100', e); }
  }
  function deckSlotMetaSave(s) {
    try {
      const key = deckSlotMetaKey(s);
      if (!key) return;
      const all = deckSlotMetaAll();
      const cur = {};
      if (s.customLabel) cur.name = s.customLabel;
      if (s.color) cur.color = s.color;
      if (cur.name || cur.color) all[key] = cur;
      else delete all[key];
      localStorage.setItem('deck_slotmeta_v1', JSON.stringify(all));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:113', e); }
  }
  function deckSlotDisplayName(i) {
    try {
      const s = slots[i];
      if (!s) return String(i + 1);
      if (s.customLabel) return s.customLabel;
      return String(i + 1);
    } catch (e) { return String(i + 1); }
  }
  function deckPaintSlotLabels() {
    try {
      const labelsToMeasure = [];
      const visCount = typeof layoutCount === 'number' ? layoutCount : MAX_SLOTS;
      const list = (typeof frames !== 'undefined' && frames && frames.length) ? frames : document.querySelectorAll('.screen-frame');
      list.forEach(fr => {
        if (!fr) return;
        const i = +(fr.getAttribute('data-slot') || -1);
        if (i < 0) return;
        const s = slots[i];
        const lab = fr._slotLabelEl || (fr._slotLabelEl = fr.querySelector('.slot-label'));
        if (lab) {
          const text=deckSlotDisplayName(i);if(lab.textContent!==text)lab.textContent=text;
          const title=s ? ((s.customLabel ? s.customLabel + '\n' : '') + (s.label || s.url || '') + '\nClick to focus · double-click to rename') : ('Slot ' + (i + 1));if(lab.title!==title)lab.title=title;
          const wantCur = s ? 'pointer' : '';
          if (lab.style.cursor !== wantCur) lab.style.cursor = wantCur;
          // Only measure visible slots whose badge text/scale/visibility changed (avoids forced layout across 15 hidden slots).
          const vis = i < visCount;
          const sig = vis ? (text + '|' + (document.documentElement.style.getPropertyValue('--font-scale') || '')) : '';
          if (vis && fr._slSig !== sig) labelsToMeasure.push({ fr, lab, sig });
          else if (!vis && fr._slSig !== '') { fr._slSig = ''; fr.style.setProperty('--slot-label-w', '0px'); }
          if (!lab.dataset.wired) {
            lab.dataset.wired = '1';
            // A click focuses the slot like the rest of its bar (it used to open
            // the rename prompt and swallow the focus); rename is a double-click.
            lab.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              const si = +(fr.getAttribute('data-slot') || -1);
              deckRenameSlot(si);
            });
          }
        }
        try {
          const wantCol = (s && s.color) ? s.color : '';
          if (fr.style.borderColor !== wantCol) fr.style.borderColor = wantCol;
          if (lab && lab.style.color !== wantCol) lab.style.color = wantCol;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:155', e); }
      });
      // Read all changed visible badge widths after updating labels, then write offsets.
      if (labelsToMeasure.length) {
        const widths = labelsToMeasure.map(({ fr, lab, sig }) => ({ fr, sig, width: lab.offsetWidth }));
        widths.forEach(({ fr, sig, width }) => {
          if (width > 0) fr._slSig = sig;
          fr.style.setProperty('--slot-label-w', width + 'px');
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:157', e); }
  }
  async function deckRenameSlot(i) {
    try {
      const s = slots[i];
      if (!s) return;
      const cur = s.customLabel || '';
      const raw = await askText('Name for slot ' + (i + 1), cur || s.label || '');
      if (raw === null) return;
      const v = String(raw).trim().slice(0, 24);
      if (v) s.customLabel = v;
      else delete s.customLabel;
      deckSlotMetaSave(s);
      deckPaintSlotLabels();
      try { renderMixer(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:171', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:172', e); }
  }
  // Screen-reader labels on slot chrome + meters (decorative canvases get
  // role=img with a label). Runs once at boot; slots re-render in place.
  try {
    document.querySelectorAll('.screen-frame').forEach(f => {
      const i = +(f.getAttribute('data-slot') || 0);
      if (!f.hasAttribute('aria-label')) f.setAttribute('aria-label', 'Stream slot ' + (i + 1));
      f.setAttribute('role', 'region');
    });
    document.querySelectorAll('.mute-slot').forEach(b => {
      const i = b.getAttribute('data-slot');
      b.setAttribute('aria-label', 'Mute slot ' + ((+i || 0) + 1));
    });
    document.querySelectorAll('.solo-btn').forEach(b => {
      const i = b.getAttribute('data-slot');
      b.setAttribute('aria-label', 'Solo slot ' + ((+i || 0) + 1));
    });
    document.querySelectorAll('.slot-meter').forEach(cv => {
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', 'Slot audio level meter');
    });
    const playersEl2 = document.getElementById('players');
    if (playersEl2 && !playersEl2.hasAttribute('aria-label')) playersEl2.setAttribute('aria-label', 'Stream slots');
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:196', e); }
  function deckSetSlotColor(i, color) {
    try {
      const s = slots[i];
      if (!s) return;
      if (color) s.color = color;
      else delete s.color;
      deckSlotMetaSave(s);
      deckPaintSlotLabels();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:205', e); }
  }
  // Universal audio engine: effective mute = flag OR (a Solo exists elsewhere).
  // Applies per guest type without restarting streams where possible.
  function effectiveMuted(i) {
    const s = slots[i];
    if (!s) return false;
    if (s.muted) return true;
    for (let k = 0; k < MAX_SLOTS; k++) {
      if (slots[k] && slots[k].solo) return !s.solo;
    }
    // Audio focus rule: solo the active slot.
    try {
      if (typeof deckAudioFocus === 'function' && deckAudioFocus() === 'solo' && i !== activeSlot) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:219', e); }
    return false;
  }
  function deckSlotAdMuted(i) {
    try {
      const s = slots[i];
      if (!s || !s._ad) return false;
      if (typeof autoPref === 'function' && autoPref('adMute', '1') !== '1') return false;
      const av = (typeof adVolLevel === 'function') ? adVolLevel() : 100;
      return av >= 100;
    } catch (_) { return false; }
  }
  function applyAudioState(i) {
    const s = slots[i];
    if (!s || !screens[i]) return;
    if (s.parsed?.kind === 'document') return;
    const userM = effectiveMuted(i);
    const m = userM || deckSlotAdMuted(i);
    if (s._appliedMuted === m && s._appliedUserMuted === userM) return;
    s._appliedMuted = m;
    s._appliedUserMuted = userM;
    const wb = screens[i].querySelector('webview');
    if (wb && typeof wb.setAudioMuted === 'function') {
      try { wb.setAudioMuted(m); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:230', err); }
      try {
        const v = (typeof s.volume === 'number' && isFinite(s.volume)) ? Math.max(0, Math.min(100, s.volume)) : 100;
        if (typeof wb.send === 'function') wb.send('deck-website-volume', { volume: m ? 0 : (v / 100) });
      } catch (_) {}
      return;
    }
    const media = screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio');
    if (media) {
      // Routed through the per-slot WebAudio graph (true gain scaling);
      // fall back to direct element mute if the graph is unavailable.
      let routed = false;
      try { routed = !!deckAttachSlotAudio(i) && !!deckApplySlotAudio(i); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:236', err); }
      if (!routed) { try { media.muted = m; } catch (_e) { deckDebugCatch('04-audio-drag-chat-resize', _e); } }
      return;
    }
    const iframe = screens[i].querySelector('iframe');
    if (!iframe) return;
    if (s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
      try {
        iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: m ? 'mute' : 'unMute', args: [] }), '*');
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:245', err); }
      return;
    }
    // Twitch Embed-API VODs mute silently through the player object.
    try {
      const twc = screens[i].querySelector('.twapi-wrap');
      if (twc && twc._twPlayer && !twc._twApiFailed) {
        try { twc._twPlayer.setMuted(m); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:252', err); }
        return;
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:255', err); }
    // Twitch/Kick/Rumble embeds: mute inside the player — never reload the stream.
    // (Rewriting iframe.src with muted= rebuffers, reconnects chat and repeats
    // pre-rolls; the in-frame mute touches only the <video> element.)
    if (s.parsed && (s.parsed.kind === 'twitch' || s.parsed.kind === 'twitch-clip' || s.parsed.kind === 'kick' || s.parsed.kind === 'rumble' || s.parsed.kind === 'rumble-channel')) {
      const fr = screens[i] && screens[i].querySelector('iframe');
      if (fr && window.deck && window.deck.setSlotMute) {
        if (s._slotMuteWant === userM) return;
        try {
          const crit = { kind: s.parsed.kind, channel: s.parsed.channel, clip: s.parsed.clip, video: s.parsed.video, id: s.parsed.id, src: fr.src };
          s._slotMuteWant = userM;
          window.deck.setSlotMute({ embed: crit, muted: userM }).then((r) => {
            try { if (s._slotMuteWant === userM && r && r.ok && r.frames === 0) muteReloadFallback(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:266', e); }
          }).catch(() => { try { if (s._slotMuteWant === userM) muteReloadFallback(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:267', e); } });
          return;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:269', e); }
      }
    }
    muteReloadFallback(i);
  }
  function muteReloadFallback(i) {
    const s = slots[i];
    if (!s || !screens[i]) return;
    const m = effectiveMuted(i) || deckSlotAdMuted(i);
    const fr = screens[i].querySelector('iframe');
    if (!fr) return;
    try {
      const u = new URL(fr.src);
      u.searchParams.set('muted', m ? 'true' : 'false');
      u.searchParams.set('autoplay', s.userPaused ? 'false' : 'true');
      fr.src = u.toString();
    } catch (e) {
      screens[i].innerHTML = '';
      screens[i].appendChild(buildIframe(s.parsed, m));
    }
  }
  function applyAudioStates() {
    for (let k = 0; k < MAX_SLOTS; k++) { try { applyAudioState(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:291', e); } }
  }
  function toggleMute(i) {
    const s = slots[i];
    if (!s) return;
    s.muted = !s.muted;
    // An explicit manual unmute releases a forced background ad-mute, so a
    // later ad-end does not re-mute over the user's decision.
    if (!s.muted) { try { delete s._bgMuted; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:299', e); } }
    applyAudioStates();
    updateSlotChrome();
  }
  function toggleSolo(i) {
    const s = slots[i];
    if (!s) return;
    s.solo = !s.solo;
    applyAudioStates();
    updateSlotChrome();
    const anySolo = slots.some(x => x && x.solo);
    if (anySolo) errorLine.textContent = 'Solo on — only highlighted slots audible (S toggles, Shift+M resets)';
  }
  function toggleMuteAll() {
    const anyAudible = slots.some((s, i) => s && !effectiveMuted(i));
    slots.forEach(s => { if (s) { s.muted = anyAudible; s.solo = false; } });
    applyAudioStates();
    updateSlotChrome();
    errorLine.textContent = anyAudible ? 'All slots muted' : 'All slots unmuted';
  }
  function bumpVolume(i, delta) {
    const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
    if (!sl) return;
    sl.value = Math.max(0, Math.min(100, parseInt(sl.value, 10) + delta));
    sl.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // Theater keeps its own element sizes (chat width, stage height), saved
  // separately from the home layout so each mode remembers its own.
  function deckTheaterSizes(save) {
    try {
      if (save) {
        localStorage.setItem('deck_chat_width_theater', String(Math.round(chatWidth)));
        localStorage.setItem('deck_stage_height_theater', stageHeight ? String(Math.round(stageHeight)) : 'auto');
      } else {
        const w = parseInt(localStorage.getItem('deck_chat_width_theater'), 10);
        if (!isNaN(w)) chatWidth = Math.min(DECK_PANEL_W_CAP, Math.max(180, w));
        const sh = localStorage.getItem('deck_stage_height_theater');
        stageHeight = (sh && sh !== 'auto') ? (parseInt(sh, 10) || null) : null;
        applyChatWidth(); applyStageHeight();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:339', e); }
  }
  function toggleTheater() {
    if (!document.body.classList.contains('theater') && typeof DECK_SLOT_THEATER !== 'undefined' && DECK_SLOT_THEATER && DECK_SLOT_THEATER.slot >= 0 && typeof deckSetSlotTheater === 'function') {
      deckSetSlotTheater(DECK_SLOT_THEATER.slot, false);
    }
    const on = document.body.classList.toggle('theater');
    const tb = document.getElementById('theaterBtn');
    if (tb) tb.classList.toggle('active', on);
    try {
      if (on) {
        // Leaving home: home sizes are already saved by the resizers.
        deckTheaterSizes(false);
      } else {
        // Leaving theater: persist theater sizes, restore home sizes.
        deckTheaterSizes(true);
        try {
          const w = parseInt(localStorage.getItem('deck_chat_width'), 10);
          if (!isNaN(w)) chatWidth = Math.min(DECK_PANEL_W_CAP, Math.max(180, w));
          const sh = localStorage.getItem('deck_stage_height');
          stageHeight = (sh && sh !== 'auto') ? (parseInt(sh, 10) || null) : null;
          applyChatWidth(); applyStageHeight();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:358', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:360', e); }
    errorLine.textContent = on ? 'Theater mode — press T or Esc to exit' : 'Theater off';
    let ex = document.getElementById('theaterExitBtn');
    if (!ex) {
      ex = document.createElement('button');
      ex.type = 'button';
      ex.id = 'theaterExitBtn';
      ex.textContent = '✕ Exit theater (T / Esc)';
      ex.addEventListener('click', () => { if (document.body.classList.contains('theater')) toggleTheater(); });
      document.body.appendChild(ex);
    }
  }

  // Drag reorder slots — allow overwriting any slot including 0
  let dragFrom = null;
  function deckClearGhosts() {
    try { document.querySelectorAll('.drop-catcher[data-ghost]').forEach(c => c.removeAttribute('data-ghost')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:376', e); }
  }
  function deckSlotShortName(i) {
    try {
      const s = slots[i];
      if (!s) return 'Empty ' + (i + 1);
      return String(s.label || s.kind || ('Slot ' + (i + 1))).slice(0, 40);
    } catch (e) { return 'Slot ' + (i + 1); }
  }
  // An accepted drop releases both pinned previews and their held focus.
  function deckCompleteSlotDrop() {
    const tip = document.getElementById('deckFloatTip');
    const focused = tip && tip.contains(document.activeElement) ? document.activeElement : null;
    document.dispatchEvent(new Event('deck-hide-tooltip'));
    if (focused) focused.blur();
    return true;
  }
  // Drag a URL onto an occupied slot: confirm before replacing what plays.
  // Queue-index drops play the entry itself (covers local files: blob URLs,
  // file paths that loadUrl could never resolve) — confirmed the same way.
  async function deckPlayQueueIndexInSlot(qi, to) {
    if (!(qi >= 0) || typeof ytQueue === 'undefined' || !ytQueue[qi]) return false;
    if (!(to >= 0) || to >= layoutCount) return false;
    const item = ytQueue[qi];
    const url = String((item && item.url) || '').trim();
    if (!url) return false;
    const cur = slots[to] && slots[to].url;
    const same = (() => { try { return cur && deckCanonUrl(cur) === deckCanonUrl(url); } catch (e) { return cur === url; } })();
    if (same) { try { setActiveSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:396', e); } return deckCompleteSlotDrop(); }
    if (cur) {
      const lbl = (u) => { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(u, u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:398', e); } return String(u).slice(0, 80); };
      let newLbl = '';
      try { newLbl = (typeof deckFriendlyLabel === 'function') ? deckFriendlyLabel(url, (item && item.label) || url) : String((item && item.label) || url); } catch (e) { newLbl = String((item && item.label) || url); }
      let choice = false;
      try { choice = await deckConfirmSlotReplace(to, url, newLbl); } catch (e) { choice = false; }
      if (!choice) { try { errorLine.textContent = 'Kept slot ' + (to + 1) + ' as it was.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:403', e); } return false; }
      if (choice && choice.action === 'new-slot') {
        const nextSlot = Number.isInteger(choice.slot) ? choice.slot : slots.findIndex(s => !s);
        if (!(nextSlot >= 0) || nextSlot >= MAX_SLOTS) return false;
        if (nextSlot >= layoutCount) { layoutCount = nextSlot + 1; try { applyLayout(); } catch (e) {} }
        to = nextSlot;
      } else if (choice && choice.action === 'slot' && Number.isInteger(choice.slot)) {
        if (choice.slot >= layoutCount) { layoutCount = choice.slot + 1; try { applyLayout(); } catch (e) {} }
        to = choice.slot;
      }
    }
    try { setActiveSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:405', e); }
    try { playQueueIndex(qi); } catch (e) { return false; }
    return deckCompleteSlotDrop();
  }
  async function deckDropUrlToSlot(url, to) {
    url = String(url || '').trim();
    if (!url || !(to >= 0) || to >= layoutCount) return false;
    // A dropped URL that matches a local queue entry (blob: URL, file path)
    // plays the entry itself instead of loadUrl, which could never resolve it.
    try {
      const list = (typeof ytQueue !== 'undefined' ? ytQueue : []);
      const lqi = list.findIndex(q => q && q.url === url);
      const lq = lqi >= 0 ? list[lqi] : null;
      if (lq && (lq.blobUrl || (lq.kind && String(lq.kind).indexOf('local') === 0))) {
        return await deckPlayQueueIndexInSlot(lqi, to);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:421', e); }
    const cur = slots[to] && slots[to].url;
    const same = (() => { try { return cur && deckCanonUrl(cur) === deckCanonUrl(url); } catch (e) { return cur === url; } })();
    if (same) { try { setActiveSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:424', e); } return deckCompleteSlotDrop(); }
    if (cur) {
      const lbl = (u) => { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(u, u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:426', e); } return String(u).slice(0, 80); };
      let choice = false;
      try { choice = await deckConfirmSlotReplace(to, url, lbl(url)); } catch (e) { choice = false; }
      if (!choice) { try { errorLine.textContent = 'Kept slot ' + (to + 1) + ' as it was.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:429', e); } return false; }
      if (choice && choice.action === 'new-slot') {
        if (typeof deckOpenInNewSlot === 'function') {
          const okNew = deckOpenInNewSlot(url, { forceNew: true });
          return okNew ? deckCompleteSlotDrop() : false;
        }
        const nextSlot = Number.isInteger(choice.slot) ? choice.slot : slots.findIndex(s => !s);
        if (!(nextSlot >= 0) || nextSlot >= MAX_SLOTS) return false;
        if (nextSlot >= layoutCount) { layoutCount = nextSlot + 1; try { applyLayout(); } catch (e) {} }
        to = nextSlot;
      } else if (choice && choice.action === 'slot' && Number.isInteger(choice.slot)) {
        if (choice.slot >= layoutCount) { layoutCount = choice.slot + 1; try { applyLayout(); } catch (e) {} }
        to = choice.slot;
      }
    }
    try { setActiveSlot(to); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:431', e); }
    try { loadUrl(url, to); } catch (e) { return false; }
    return deckCompleteSlotDrop();
  }
  frames.forEach((f) => {
    f.addEventListener('dragstart', (e) => {
      const i = +f.getAttribute('data-slot');
      if (i >= layoutCount) { e.preventDefault(); return; }
      // Allow dragging empty slots too for swap, but prefer loaded
      dragFrom = i;
      f.classList.add('dragging-slot');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'slot:' + i);
      e.dataTransfer.setData('application/x-deck-slot', String(i));
    });
    f.addEventListener('dragend', () => {
      f.classList.remove('dragging-slot');
      frames.forEach(x => x.classList.remove('drag-over'));
      deckClearGhosts();
      dragFrom = null;
    });
    f.addEventListener('dragover', (e) => {
      e.preventDefault();
      // Cursor + drop must agree with what the source allows: slot swaps
      // drag with effectAllowed='move', everything else (queue, favorites,
      // recent, links, files) with 'copy'. A hardcoded 'move' here shows
      // the 🚫 cursor over every copy-drag and Chrome rejects the drop.
      try {
        const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
        e.dataTransfer.dropEffect = types.indexOf('application/x-deck-slot') >= 0 ? 'move' : 'copy';
      } catch (err) { try { e.dataTransfer.dropEffect = 'copy'; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:461', e2); } }
      const i = +f.getAttribute('data-slot');
      if (i < layoutCount) f.classList.add('drag-over');
      // Live ghost: name both sides of the pending swap on the hovered target.
      try {
        deckClearGhosts();
        if (dragFrom != null && dragFrom !== i && i < layoutCount) {
          const c = f.querySelector('.drop-catcher');
          if (c) c.setAttribute('data-ghost', '⇄ ' + deckSlotShortName(dragFrom) + '  ↔  ' + deckSlotShortName(i));
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:471', err); }
    });
    f.addEventListener('dragleave', () => { f.classList.remove('drag-over'); deckClearGhosts(); });

    f.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      f.classList.remove('drag-over');
      deckClearGhosts();
      const to = +f.getAttribute('data-slot');
      if (to >= layoutCount) return;

      // Favorite / queue / recent / link drops play here — with a confirm
      // when the slot is already busy. Queue-index drops play the entry
      // itself (covers local files), confirmed the same way. This handler
      // owns every slot drop: a second frame drop listener below must defer
      // to it (see its defaultPrevented guard), otherwise the slot would be
      // replaced immediately while the confirm is still on screen.
      try {
        const qi = parseInt((e.dataTransfer && e.dataTransfer.getData('application/x-deck-queue-idx')) || '', 10);
        if (isFinite(qi) && typeof ytQueue !== 'undefined' && ytQueue[qi]) {
          try { await deckPlayQueueIndexInSlot(qi, to); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:492', err); }
          return;
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:495', err); }
      const favUrl = e.dataTransfer.getData('application/x-deck-fav') || '';
      const qUrl = e.dataTransfer.getData('application/x-deck-queue') || '';
      const rUrl = e.dataTransfer.getData('application/x-deck-recent') || '';
      const uriRaw = (e.dataTransfer.getData('text/uri-list') || '').split(/\r?\n/).map(s => s.trim()).find(s => s && !s.startsWith('#')) || '';
      const tUrl = e.dataTransfer.getData('text/plain') || uriRaw || '';
      // Several links dropped at once (selected text, a pasted list): play
      // the first here and queue the rest, like the URL box. Passed whole,
      // they glue into one bogus video ID.
      if (!favUrl && !qUrl && !rUrl && (tUrl.match(/https?:\/\//gi) || []).length > 1) {
        let links = [];
        try { links = deckUrlsFromText(tUrl); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:505', err); }
        if (links.length > 1) {
          let ok = false;
          try { ok = await deckDropUrlToSlot(links[0], to); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:508', err); }
          if (!ok) return;
          const restEntries = links.slice(1).map(u => ({ url: u, label: '' }));
          if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
            try { window.DeckPlayQueue.addMany(restEntries); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:511', err); }
          } else {
            const res = links.slice(1).map(u => { try { return deckQueueAddItem(u, ''); } catch (err) { return 'bad'; } });
            try { deckQueueReport(res, ''); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:511', err); }
          }
          return;
        }
        if (links.length === 1) { try { await deckDropUrlToSlot(links[0], to); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:514', err); } return; }
      }
      const dropUrl = favUrl || qUrl || rUrl ||
        (/^(https?:|file:|spotify:)/i.test(tUrl.trim()) || (() => { try { return !!parseUrl(tUrl); } catch (err) { return false; } })() ? tUrl : '');
      if (dropUrl) { try { await deckDropUrlToSlot(dropUrl, to); } catch (err) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:518', err); } return; }

      let from = dragFrom;
      const raw = e.dataTransfer.getData('application/x-deck-slot') || e.dataTransfer.getData('text/plain') || '';
      if (from == null && /^\d+$/.test(raw)) from = Number(raw);
      if (from == null && /^slot:\d+$/.test(raw)) from = Number(raw.slice(5));
      if (from == null || isNaN(from) || from === to || from >= layoutCount) return;

      if (e.altKey) deckMoveSlot(from, to);
      else deckSwapSlots(from, to);
      dragFrom = null;
    });
  });

  function renderSlot(i) {
    try { if (typeof deckAutoplayCancel === 'function') deckAutoplayCancel(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:533', e); }
    const s = slots[i];
    if (!s) { try { destroySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:535', e); } screens[i].innerHTML = emptyHtml(i); setHealth(i, null); return; }
    // A rebuilt player loses applied caps/pauses (fresh embed), so drop the
    // stale flags instead of showing a badge for a state that no longer holds.
    try { s._qCap = null; s.bwPaused = false; s._avApplied = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:538', e); }
    try { destroySlotMedia(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:539', e); }
    screens[i].innerHTML = '';
    s.parsed._startPaused = !!s.userPaused;
    if (s.parsed._resumeStart) s.ytTime = s.parsed._resumeStart;
    screens[i].appendChild(buildIframe(s.parsed, !!s.muted));
    try { if (typeof wdAttach === 'function') wdAttach(i, screens[i].querySelector('iframe, webview, video, audio')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:542', e); }
    try { deckAttachSlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:543', e); }
    try { deckChaptersRefresh(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:544', e); }
    try { deckSlotStatsRefreshAll(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:545', e); }
    setHealth(i, 'ok');
  }
  // Health indicator (heuristic: iframe load events). The healthy state has no
  // pill at all — the old green dot only peeked out from behind the stats
  // button. Only problems are worth showing. Every pill is a live status so a
  // problem that appears after the slot was loaded is announced.
  try {
    document.querySelectorAll('.health').forEach(el => {
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('aria-atomic', 'true');
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio:health-live', e); }
  function setHealth(i, state) {
    const el = document.getElementById('health' + i);
    if (!el) return;
    if (!state || state === 'ok') { el.className = 'health'; el.textContent = ''; el.title = ''; return; }
    el.className = 'health show ' + state;
    el.textContent = state === 'warn' ? '◐' : '○';
    el.title = state === 'warn' ? 'Loading…' : 'Problem';
  }
  function wireHealth(i, iframe) {
    setHealth(i, 'warn');
    try { if (typeof wdAttach === 'function') wdAttach(i, iframe); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:559', e); }
    iframe.addEventListener('load', () => setHealth(i, 'ok'));
    iframe.addEventListener('error', () => setHealth(i, 'bad'));
    setTimeout(() => {
      const el = document.getElementById('health' + i);
      if (!el || !el.classList.contains('warn')) return;
      // Never clear a bandwidth/quality badge that landed after this load.
      try {
        const s = slots[i];
        if (s && (s._qCap || s.bwPaused)) return;
        if (/^(Q↓|⏸|BW)/.test(el.textContent || '')) return;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:570', e); }
      setHealth(i, 'ok');
    }, 4000);
  }

  // Chat visibility / mode
  let chatVisible = true;
  try { const v = localStorage.getItem('deck_chat_visible'); if (v !== null) chatVisible = v === '1'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:577', e); }
  function setChatVisible(v, opts) {
    chatVisible = !!v;
    if (typeof stage !== 'undefined' && stage) stage.classList.toggle('chat-hidden', !chatVisible);
    const btn = document.getElementById('chatToggle');
    // One label; the state is the pressed look (aria-pressed / .active).
    if (btn) {
      const ic = btn.querySelector(':scope > .dk-ic');
      btn.textContent = 'Chat';
      if (ic) btn.insertBefore(ic, btn.firstChild);
      btn.classList.toggle('active', chatVisible);
      btn.setAttribute('aria-pressed', chatVisible ? 'true' : 'false');
      btn.title = chatVisible ? 'Chat is showing — click to hide it' : 'Chat is hidden — click to show it';
    }
    if (!opts || opts.persist !== false) {
      try { localStorage.setItem('deck_chat_visible', chatVisible ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:591', e); }
    }
  }
  function applyChatVisibility() { setChatVisible(chatVisible); }
  applyChatVisibility();
  if (typeof chatToggle !== 'undefined' && chatToggle) {
    chatToggle.addEventListener('click', () => {
      // Below the narrow breakpoint the rail is a drawer: toggling the stage
      // class alone left the button looking dead. Open/close the drawer and
      // make sure the panel itself is not in the persisted hidden state.
      if (document.body.classList.contains('du-window-narrow') && typeof window.__deck25?.adaptiveDrawer === 'function') {
        if (!chatVisible) setChatVisible(true);
        window.__deck25.adaptiveDrawer('chat');
        return;
      }
      const nextVis = !chatVisible;
      setChatVisible(nextVis);
      if (nextVis && typeof window.__deckChatExpand === 'function') window.__deckChatExpand();
    });
  }
  try { const m = localStorage.getItem('deck_chat_mode'); if (m === 'overlay' || m === 'side') chatMode = m; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:598', e); }
  function applyChatMode() {
    stage.classList.toggle('chat-overlay', chatMode === 'overlay');
    try {
      const el = document.getElementById('setChatMode');
      if (el) el.value = chatMode;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:604', e); }
  }
  applyChatMode();
  chatAllToggle.setAttribute('aria-haspopup', 'menu');
  chatAllToggle.title = 'Choose how several chats are arranged';
  chatAllToggle.addEventListener('click', (event) => {
    event.stopPropagation();
    const anchor = chatAllToggle._deckActionAnchor || chatAllToggle;
    if (DU.menu?.opener === anchor && DU.menu.el.classList.contains('chat-layout-menu')) { duMenuClose(); return; }
    const modes = ['tabs', 'stack', 'grid', 'merged'];
    const actions = modes.map(mode => {
      const b = document.createElement('button'); b.type = 'button';
      b.textContent = ({ tabs: 'Tabs', stack: 'Stack', grid: 'Grid', merged: 'Merged' })[mode];
      b.addEventListener('click', () => chatLayout(mode));
      return b;
    });
    duMenuOpen(anchor, actions);
    const popup = DU.menu.el;
    popup.classList.add('chat-layout-menu'); popup.setAttribute('role', 'menu'); popup.setAttribute('aria-label', 'Chat layout');
    popup.lastElementChild.remove(); // Outside click and Escape already close this submenu.
    const options = [...popup.querySelectorAll('button')];
    options.forEach((b, i) => {
      b.dataset.chatLayout = modes[i]; b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(chatStackAll === modes[i])); b.tabIndex = chatStackAll === modes[i] ? 0 : -1;
    });
    const r = anchor.getBoundingClientRect();
    popup.style.top = Math.max(8, Math.min(innerHeight - popup.offsetHeight - 8, r.bottom + 4)) + 'px';
    (options.find(b => b.tabIndex === 0) || options[0]).focus();
    popup.addEventListener('keydown', e => {
      const at = options.indexOf(document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : e.key === 'ArrowDown' ? (at + 1) % options.length : e.key === 'ArrowUp' ? (at + options.length - 1) % options.length : -1;
      if (next >= 0) { e.preventDefault(); e.stopPropagation(); options.forEach((b, i) => { b.tabIndex = i === next ? 0 : -1; }); options[next].focus(); }
    });
  });
  function applyChatViewLabel() {
    const labels = { tabs: 'Chat layout: tabs', stack: 'Chat layout: stack', grid: 'Chat layout: grid', merged: 'Chat layout: merged' };
    tgSetLabel(chatAllToggle, labels[chatStackAll] || labels.tabs);
    chatAllToggle.classList.toggle('active', chatStackAll !== 'tabs');
  }
  try {
    const v = localStorage.getItem('deck_chat_view');
    chatStackAll = (v === 'stack' || v === 'merged' || v === 'grid') ? v : (chatStackAll === true || chatStackAll === 'stack' ? 'stack' : 'tabs');
  } catch (e) { if (!chatStackAll) chatStackAll = 'tabs'; }
  applyChatViewLabel();
  try {
    const o = parseInt(localStorage.getItem('deck_chat_opacity'), 10);
    if (!isNaN(o)) { chatOpacity.value = o; document.documentElement.style.setProperty('--chat-opacity', (o/100).toFixed(2)); }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:626', e); }
  chatOpacity.addEventListener('input', () => {
    const v = parseInt(chatOpacity.value, 10);
    document.documentElement.style.setProperty('--chat-opacity', (v/100).toFixed(2));
    try { localStorage.setItem('deck_chat_opacity', String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:630', e); }
  });

  // Width + height resize
  // Side panels (chat, queue, Up next) may grow at the slots' expense: a drag
  // stops only when the video area is down to DECK_MIN_PLAYERS_W, whatever
  // the window size. Stored widths just get a sanity cap.
  const DECK_MIN_PLAYERS_W = 220, DECK_PANEL_W_CAP = 2400;
  function deckPanelMaxW(curW) {
    try {
      const p = document.getElementById('players');
      const pw = p ? p.getBoundingClientRect().width : 0;
      return Math.max(curW, Math.round(curW + pw - DECK_MIN_PLAYERS_W));
    } catch (e) { return 720; }
  }
  let chatWidth = 320;
  try { const w = parseInt(localStorage.getItem('deck_chat_width'), 10); if (!isNaN(w)) chatWidth = Math.min(DECK_PANEL_W_CAP, Math.max(180, w)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:646', e); }
  // Until a width is chosen (drag, saved, workspace) chat keeps its automatic
  // window-relative width; after that the panel follows --chat-width.
  let chatWidthUser = false;
  try { chatWidthUser = localStorage.getItem('deck_chat_width') != null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:650', e); }
  function applyChatWidth() {
    document.documentElement.style.setProperty('--chat-width', chatWidth + 'px');
    let set = chatWidthUser;
    try { set = set || localStorage.getItem('deck_chat_width') != null || localStorage.getItem('deck_chat_width_theater') != null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:654', e); }
    document.documentElement.classList.toggle('chat-w-set', !!set);
  }
  applyChatWidth();
  let resizing = false, resizeStartX = 0, resizeStartWidth = 0, resizeDir = 1, resizeMaxW = 720;
  window.DeckDragControls.bind(resizer, { start: (e) => {
    resizing = true; resizeStartX = e.clientX; resizeStartWidth = chatPanel.getBoundingClientRect().width;
    resizeMaxW = deckPanelMaxW(resizeStartWidth); chatWidthUser = true;
    // Chat may sit left of the handle (chat-left, or moved there): drag the other way.
    try { resizeDir = chatPanel.getBoundingClientRect().left < resizer.getBoundingClientRect().left ? -1 : 1; } catch (err) { resizeDir = 1; }
    resizer.classList.add('dragging'); document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none'; e.preventDefault();
    document.body.classList.add('dk-dragging');
  }, move: (_context,e) => {
    chatWidth = Math.min(resizeMaxW, Math.max(180, resizeStartWidth + resizeDir * (resizeStartX - e.clientX))); applyChatWidth();
  }, end: (_context,e) => endResizeDrags(e) });
  const DECK_MIN_STAGE_H = 120;
  let stageHeight = null;
  try { const sh = localStorage.getItem('deck_stage_height'); if (sh && sh !== 'auto') { const n = parseInt(sh,10); if (!isNaN(n)&&n>=DECK_MIN_STAGE_H) stageHeight=n; } } catch(e){ if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:670', e); }
  // A fixed stage taller than the available column overlaps the controls bar
  // and hides the video bottom (opaque inputs paint over the frame). So the
  // stored value is only a *want*: the effective height is fixed when it fits,
  // otherwise flex-auto (which always fits and self-heals on regrow).
  function maxStageHeight() {
    try {
      const wrap = document.querySelector('.stage-wrap');
      const vrz = document.getElementById('vResizer');
      if (!wrap) return 1400;
      const wrapTop = Math.max(0, Math.round(wrap.getBoundingClientRect().top));
      const viewAvail = Math.max(0, window.innerHeight - wrapTop);
      const colAvail = wrap.clientHeight > 0 ? Math.min(wrap.clientHeight, viewAvail || wrap.clientHeight) : viewAvail;
      return Math.max(0, Math.floor(colAvail - (vrz ? vrz.offsetHeight : 0) - 8));
    } catch (e) { return 1400; }
  }
  function effectiveStageHeight() {
    if (!stageHeight || stageHeight < DECK_MIN_STAGE_H) return null;
    const avail = maxStageHeight();
    if (stageHeight <= avail) return stageHeight;
    return avail >= DECK_MIN_STAGE_H ? Math.floor(avail) : null;
  }
  function applyStageHeight() {
    const eff = effectiveStageHeight();
    if (eff) {
      stage.style.height = eff + 'px'; stage.style.flex = '0 0 auto';
      stage.classList.add('has-fixed-height');
      document.documentElement.style.setProperty('--stage-height', eff + 'px');
    } else {
      stage.style.height = ''; stage.style.flex = ''; stage.classList.remove('has-fixed-height');
      document.documentElement.style.setProperty('--stage-height', 'auto');
    }
  }
  applyStageHeight();
  // Re-evaluate when the window shrinks or the column layout changes.
  // Synchronous: rAF can starve in a background/occluded window, and RO
  // notifications are already async-delivered.
  let __clamping = false;
  function queueClamp() {
    if (__clamping) return;
    __clamping = true;
    try { applyStageHeight(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:708', e); }
    __clamping = false;
  }
  window.addEventListener('resize', queueClamp);
  try {
    const __wrap = document.querySelector('.stage-wrap');
    if (__wrap && typeof ResizeObserver !== 'undefined') {
      let __lastW = 0;
      new ResizeObserver(() => {
        const w = __wrap.clientHeight || 0;
        if (Math.abs(w - __lastW) > 2) { __lastW = w; queueClamp(); }
      }).observe(__wrap);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:721', e); }
  let vResizing = false, vStartY = 0, vStartH = 0;
  window.DeckDragControls.bind(vResizer, { start: (e) => {
    vResizing = true; vStartY = e.clientY; vStartH = stage.getBoundingClientRect().height;
    vResizer.classList.add('dragging'); document.body.style.cursor = 'ns-resize'; document.body.style.userSelect = 'none';
    document.body.classList.add('dk-dragging');
    e.preventDefault(); e.stopPropagation();
  }, move: (_context,e) => {
      stageHeight = Math.max(DECK_MIN_STAGE_H, Math.min(4000, Math.round(vStartH + (e.clientY - vStartY))));
      applyStageHeight();
  }, end: (_context,e) => endResizeDrags(e) });
  function endResizeDrags(ev) {
    document.body.classList.remove('dk-dragging');
    const theater = document.body.classList.contains('theater');
    if (resizing) {
      resizing = false; resizer.classList.remove('dragging'); document.body.style.cursor = ''; document.body.style.userSelect = '';
      try { localStorage.setItem(theater ? 'deck_chat_width_theater' : 'deck_chat_width', String(Math.round(chatWidth))); } catch(e){ if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:749', e); }
    }
    if (vResizing) {
      vResizing = false; vResizer.classList.remove('dragging'); document.body.style.cursor = ''; document.body.style.userSelect = '';
      try { localStorage.setItem(theater ? 'deck_stage_height_theater' : 'deck_stage_height', stageHeight ? String(Math.round(stageHeight)) : 'auto'); } catch(e){ if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:753', e); }
    }
  }
  resizer.addEventListener('dblclick', () => { chatWidth = 320; applyChatWidth(); try { localStorage.setItem(document.body.classList.contains('theater') ? 'deck_chat_width_theater' : 'deck_chat_width','320'); } catch(e){ if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:758', e); } });
  vResizer.addEventListener('dblclick', () => { stageHeight = null; applyStageHeight(); try { localStorage.setItem(document.body.classList.contains('theater') ? 'deck_stage_height_theater' : 'deck_stage_height','auto'); } catch(e){ if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:759', e); } });


  // QA / automation seams: load a slot, read its embed src, toggle its mute,
  // read its slot-chrome pills, drop a URL onto a slot (with replace confirm).
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      loadSlot: (u, i) => { try { loadUrl(u, i); return true; } catch (e) { return false; } },
      closeSlot: (i) => { try { if (slots[i]) closeSlot(i); return !slots[i]; } catch (e) { return false; } },
      slotSrc: (i) => { try { const fr = screens[i] && screens[i].querySelector('iframe'); return fr ? fr.src : ''; } catch (e) { return ''; } },
      muteSlot: (i) => { try { toggleMute(i); return !!(slots[i] && slots[i]._appliedMuted); } catch (e) { return 'err'; } },
      dropToSlot: (u, i) => deckDropUrlToSlot(u, i),
      slotPills: (i) => { try { const fr = (typeof pbFrameEl === 'function') ? pbFrameEl(i) : null; if (!fr) return []; return Array.from(fr.querySelectorAll('.pb-pills .pb-pill')).map((el) => el.className + '|' + el.textContent); } catch (e) { return []; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('04-audio-drag-chat-resize:773', e); }
