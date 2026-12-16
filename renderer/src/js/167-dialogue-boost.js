  // ═══ Dialogue boost: lift voices without touching Night mode or the EQ ═══
  // Mid-side: dialogue sits in the centre (equal in both ears; a 5.1
  // centre channel folds there too), effects and music spread to the sides.
  // The centre's voice band (≈ 200 Hz – 4 kHz) is lifted and the sides
  // eased back. Off is an exact pass-through. Sits after the slot's EQ and
  // compressor, before its channel matrix — so presets, Night mode and
  // L / R / Mono all keep working on top. Native players only (embeds keep
  // their audio to themselves). Per slot: Off / Light / Strong.
  const DLG_LEVELS = [
    { name: 'Off', voice: 0, side: 1 },
    { name: 'Light', voice: 0.7, side: 0.8 },
    { name: 'Strong', voice: 1.5, side: 0.55 }
  ];
  function dlgLevel(i) { const n = +(deckSlotAudio(i).dlg || 0); return n >= 0 && n < DLG_LEVELS.length ? n : 0; }
  function dlgBuild(ac) {
    const split = ac.createChannelSplitter(2);
    const g = (v) => { const n = ac.createGain(); n.gain.value = v; return n; };
    const inp = g(1);
    inp.channelCount = 2; inp.channelCountMode = 'explicit'; inp.channelInterpretation = 'speakers';   // any layout → stereo first
    const lM = g(0.5), rM = g(0.5), lS = g(0.5), rS = g(-0.5);
    const mid = g(1), side = g(1);
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 200; hp.Q.value = 0.7;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4000; lp.Q.value = 0.7;
    const pres = ac.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 2500; pres.Q.value = 0.9; pres.gain.value = 3;
    const voice = g(0), sideG = g(1), inv = g(-1);
    const merge = ac.createChannelMerger(2);
    inp.connect(split);
    split.connect(lM, 0); split.connect(rM, 1); split.connect(lS, 0); split.connect(rS, 1);
    lM.connect(mid); rM.connect(mid); lS.connect(side); rS.connect(side);
    // mid' = mid + voice·band(mid)
    const midOut = g(1);
    mid.connect(midOut);
    mid.connect(hp); hp.connect(lp); lp.connect(pres); pres.connect(voice); voice.connect(midOut);
    side.connect(sideG);
    // L = mid' + side', R = mid' − side'
    midOut.connect(merge, 0, 0); midOut.connect(merge, 0, 1);
    sideG.connect(merge, 0, 0); sideG.connect(inv); inv.connect(merge, 0, 1);
    return { inp, out: merge, voice, side: sideG, all: [inp, split, lM, rM, lS, rS, mid, side, hp, lp, pres, voice, sideG, inv, merge, midOut] };
  }
  // Splice in after EQ + compressor: the channel matrix reads nodes.matrixSrc.
  function dlgEnsure(i) {
    const nodes = deckAudioNodes[i];
    if (!nodes || nodes.dlg || !deckAC) return nodes ? nodes.dlg : null;
    try {
      const head = nodes.matrixSrc || nodes.delay;
      const d = dlgBuild(deckAC);
      try { head.disconnect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:47', e); }
      head.connect(d.inp);
      nodes.dlg = d;
      nodes.matrixSrc = d.out;
      deckWireChan(i, nodes, nodes.ch || 'stereo');
      return d;
    } catch (e) { return null; }
  }
  function dlgApply(i) {
    const nodes = deckAudioNodes[i];
    if (!nodes || !deckAC) return;
    const lv = DLG_LEVELS[dlgLevel(i)];
    if (!lv.voice && !nodes.dlg) return;   // never built, nothing to undo
    const d = dlgEnsure(i);
    if (!d) return;
    const t = deckAC.currentTime;
    d.voice.gain.setTargetAtTime(lv.voice, t, 0.05);
    d.side.gain.setTargetAtTime(lv.side, t, 0.05);
  }
  try {
    const __applyDlg = deckApplySlotAudio;
    deckApplySlotAudio = function(i) { const r = __applyDlg.apply(this, arguments); try { dlgApply(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:68', e); } return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:69', e); }
  try {
    const __teardownDlg = deckTeardownSlotAudio;
    deckTeardownSlotAudio = function(i) {
      try { const n = deckAudioNodes[i]; if (n && n.dlg) n.dlg.all.forEach((x) => { try { x.disconnect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:73', e); } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:73', e); }
      return __teardownDlg.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:76', e); }
  function deckDialogueSet(i, n) {
    if (typeof i !== 'number') i = activeSlot;
    if (!deckNativeMedia(i)) { errorLine.textContent = 'Dialogue boost needs a native player (local files, Twitch / Kick VODs).'; return false; }
    n = ((+n % DLG_LEVELS.length) + DLG_LEVELS.length) % DLG_LEVELS.length;
    deckSaveSlotAudio(i, { dlg: n });
    try { if (!deckAudioNodes[i]) deckAttachSlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:82', e); }
    try { deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:83', e); }
    try { renderMixer(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:84', e); }
    errorLine.textContent = 'Dialogue boost ' + DLG_LEVELS[n].name.toLowerCase() + ' — slot ' + (i + 1) + '.';
    return true;
  }
  const deckDialogueCycle = (i) => deckDialogueSet(typeof i === 'number' ? i : activeSlot, dlgLevel(typeof i === 'number' ? i : activeSlot) + 1);
  // Mixer row: a VOICE button beside NIGHT.
  try {
    const __renderMixerDlg = renderMixer;
    renderMixer = function() {
      const r = __renderMixerDlg.apply(this, arguments);
      try {
        document.querySelectorAll('.mix-row[data-slot]').forEach((row) => {
          const night = row.querySelector('.mix-night');
          if (!night || row.querySelector('.mix-dlg')) return;
          const i = +row.getAttribute('data-slot');
          const n = dlgLevel(i);
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'mix-dlg' + (n ? ' on' : '');
          b.textContent = n === 2 ? 'VOICE+' : 'VOICE';
          b.title = 'Dialogue boost: ' + DLG_LEVELS[n].name + ' — click for ' + DLG_LEVELS[(n + 1) % DLG_LEVELS.length].name + ' (lifts centre voices, eases the sides; native players only)';
          b.disabled = night.disabled;
          night.insertAdjacentElement('afterend', b);
          b.addEventListener('click', () => deckDialogueCycle(i));
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:109', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:112', e); }
  // Slot ⚙ popup row too.
  try {
    const __ospDlg = openSlotPopup;
    openSlotPopup = function(i) {
      const r = __ospDlg.apply(this, arguments);
      try {
        if (!deckNativeMedia(i)) return r;
        const pops = document.querySelectorAll('.slot-popup:not(.layout-popup):not(.pic-popup)');
        const pop = pops[pops.length - 1];
        if (pop && !pop.querySelector('.dlg-row')) {
          const n = dlgLevel(i);
          const row = document.createElement('div');
          row.className = 'slot-popup-row dlg-row';
          row.innerHTML = '<span>Dialogue</span><span class="slot-popup-opts">' + DLG_LEVELS.map((l, k) => '<button type="button" data-dlg="' + k + '"' + (k === n ? ' class="on"' : '') + '>' + escHtml(l.name) + '</button>').join('') + '</span>';
          const note = pop.querySelector('.slot-popup-note');
          pop.insertBefore(row, note || null);
          row.addEventListener('click', (ev) => {
            const b = ev.target.closest('button[data-dlg]');
            if (!b) return;
            ev.stopPropagation();
            deckDialogueSet(i, +b.dataset.dlg);
            row.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
          });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:137', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:140', e); }
  try {
    deckPaletteExtra.push({ label: 'Dialogue boost: Off → Light → Strong (active slot)', run: () => deckDialogueCycle(activeSlot), hay: 'dialogue boost voice clarity centre center channel speech mid side lift' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:143', e); }
  try {
    Object.assign(window.__deck25, {
      dialogueSet: (i, n) => deckDialogueSet(i, n),
      dialogueLevel: (i) => dlgLevel(i),
      dialogueNodes: (i) => { const n = deckAudioNodes[i]; return n && n.dlg ? { voice: n.dlg.voice.gain.value, side: n.dlg.side.gain.value, matrixIsDlg: n.matrixSrc === n.dlg.out } : null; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('167-dialogue-boost:150', e); }
