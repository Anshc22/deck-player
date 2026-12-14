  // ═══ Multi-audio track selection (dub languages) ═══
  // Native players expose every audio track the container offers (dub
  // languages included) via subAudioTracks/subAudioSet. This adds an
  // "Audio track" row to the slot ⚙ popup for native slots, plus a palette
  // entry. YouTube/Twitch/Kick live embeds expose no track API, so the row
  // says so plainly instead of pretending.
  function deckTrackRow(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return null;
      const k = s.parsed.kind || '';
      const native = k === 'kick-vod' || k === 'twitch-vod' || k === 'x' || (k && k.indexOf('local') === 0);
      const row = document.createElement('div');
      row.className = 'slot-popup-row';
      row.setAttribute('data-atk', '1');
      const lab = document.createElement('span');
      lab.textContent = 'Audio track';
      row.appendChild(lab);
      const opts = document.createElement('span');
      opts.className = 'slot-popup-opts';
      row.appendChild(opts);
      if (!native || typeof subAudioTracks !== 'function') {
        const em = document.createElement('em');
        em.className = 'slot-popup-note';
        em.style.margin = '0';
        em.textContent = k.indexOf('youtube') === 0 ? 'YouTube picks dubs in its own ⚙ menu inside the player.' : 'Live embeds expose one mixed track only.';
        opts.appendChild(em);
        return row;
      }
      let tracks = [];
      try { tracks = subAudioTracks(i) || []; } catch (e) { tracks = []; }
      if (!tracks.length) {
        const em = document.createElement('em');
        em.className = 'slot-popup-note';
        em.style.margin = '0';
        em.textContent = 'No alternate tracks in this file.';
        opts.appendChild(em);
        return row;
      }
      tracks.forEach((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = String(t.label || ('Track ' + (t.i + 1))).slice(0, 22);
        if (t.on) b.classList.add('on');
        b.title = String(t.label || '') + (t.lang ? ' · ' + t.lang : '');
        b.addEventListener('click', (ev) => {
          try { ev.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:47', err); }
          try {
            if (typeof subAudioSet === 'function') subAudioSet(i, t.i);
            opts.querySelectorAll('button').forEach(x => x.classList.remove('on'));
            b.classList.add('on');
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:52', err); }
        });
        opts.appendChild(b);
      });
      return row;
    } catch (e) { return null; }
  }
  try {
    const __openSlotPopupAT = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __openSlotPopupAT.apply(this, arguments);
      try {
        if (slotPopupEl && slotPopupSlot === i && !slotPopupEl.querySelector('[data-atk]')) {
          const row = deckTrackRow(i);
          if (row) {
            const anchor = slotPopupEl.querySelector('.slot-popup-row');
            if (anchor) anchor.insertAdjacentElement('afterend', row);
            else slotPopupEl.appendChild(row);
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:72', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:75', e); }
  try {
    deckPaletteExtra.push({ label: 'Audio track: pick dub / language on the active slot…', run: () => { try { openSlotPopup(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:77', e); } }, hay: 'audio track dub language multi-audio alternate' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:78', e); }
  try {
    Object.assign(window.__deck25, {
      audioTracks: (i) => { try { return subAudioTracks(typeof i === 'number' ? i : activeSlot) || []; } catch (e) { return []; } },
      audioTrackSet: (i, idx) => { try { subAudioSet(i, idx); return true; } catch (e) { return false; } },
      slotPopup: (i) => { try { openSlotPopup(typeof i === 'number' ? i : activeSlot); return !!document.querySelector('.slot-popup'); } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('134-audio-tracks:85', e); }
