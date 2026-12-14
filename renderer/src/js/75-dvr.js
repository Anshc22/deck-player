  // ═══ Live DVR ═══
  // Pause and rewind live streams mid-show, then catch up at >1x or jump
  // straight back to the live edge. Timeshift state lives per slot and dies
  // with the slot (released on close / load).
  //   • Native live players (<video> with an open-ended seekable buffer,
  //     e.g. native YouTube live, direct HLS): exact — pause/resume/seek
  //     on the element, behind-live read from the seekable end.
  //   • YouTube live embeds: pause/resume/rate/seek through the iframe API;
  //     behind-live tracked against the wall clock from the pause moment.
  //   • Twitch / Kick live embeds expose no player API to us: Deck cannot
  //     pause or seek them, so DVR says so instead of pretending.
  const DVR = { st: {}, catchRate: 1.25 };
  const dvrGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const dvrPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:14', e); } };
  DVR.catchRate = parseFloat(dvrGet('deck_dvr_rate', '1.25')) || 1.25;
  function dvrVideo(i) {
    try { return screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video')); } catch (e) { return null; }
  }
  function dvrYtFrame(i) {
    try { return screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]'); } catch (e) { return null; }
  }
  function dvrYtCmd(i, func, args) {
    try {
      const f = dvrYtFrame(i);
      if (f && func === 'setPlaybackRate' && slots[i] && Number.isFinite(args?.[0])) {
        slots[i].speed = args[0];
        applySlotSpeed(i);
        return true;
      }
      if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), 'https://www.youtube.com');
      return !!f;
    } catch (e) { return false; }
  }
  function dvrIsYtLive(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return false;
      const k = s.parsed.kind || '';
      if (k !== 'youtube' && k !== 'youtube-channel') return false;
      if (typeof deckYtSlotLive === 'function' && deckYtSlotLive(s)) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:36', e); }
    try { if (slots[i] && liveStatus[slots[i].url] === 'on') return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:37', e); }
    return false;
  }
  // Slot supports DVR, and how: 'native' | 'youtube' | null.
  function dvrKind(i) {
    try {
      const s = slots[i];
      if (!s || !s.url) return null;
      const v = dvrVideo(i);
      if (v && v.duration != null && !isFinite(v.duration)) return 'native';
      if (dvrYtFrame(i) && dvrIsYtLive(i)) return 'youtube';
      if (v && dvrIsYtLive(i)) return 'native';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:49', e); }
    return null;
  }
  // Pure behind-live math (tested): seconds behind the live edge at nowMs.
  function dvrBehindCalc(st, nowMs) {
    if (!st) return 0;
    if (!st.resumed) return Math.max(0, (nowMs - st.w0) / 1000);
    const b = st.resumed.behind1 - (st.resumed.rate - 1) * (nowMs - st.resumed.w1) / 1000;
    return Math.max(0, b);
  }
  function dvrSt(i) {
    const s = slots[i];
    const st = DVR.st[i];
    if (!st || !s || st.url !== s.url) { delete DVR.st[i]; return null; }
    return st;
  }
  function dvrBehind(i, nowMs) {
    const st = dvrSt(i);
    if (!st) return 0;
    // Native exact reading wins when available.
    try {
      const v = dvrVideo(i);
      if (v && v.seekable && v.seekable.length && isFinite(v.currentTime)) {
        const end = v.seekable.end(v.seekable.length - 1);
        if (isFinite(end)) return Math.max(0, end - v.currentTime);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:75', e); }
    return dvrBehindCalc(st, nowMs || Date.now());
  }
  function dvrPause(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const kind = dvrKind(i);
    if (!kind) { errorLine.textContent = 'DVR needs a live stream here (YouTube live or a native live player) — Twitch / Kick live embeds expose no pause API.'; return false; }
    if (dvrSt(i) && !dvrSt(i).resumed) { errorLine.textContent = 'Slot ' + (i + 1) + ' is already timeshifting (' + Math.round(dvrBehind(i)) + 's behind live).'; return true; }
    const now = Date.now();
    if (kind === 'native') {
      const v = dvrVideo(i);
      try { v.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:88', e); }
      DVR.st[i] = { url: s.url, kind, v0: v.currentTime || 0, w0: now, resumed: null };
    } else {
      dvrYtCmd(i, 'pauseVideo');
      let v0 = 0;
      try { v0 = (typeof s.ytTime === 'number' && isFinite(s.ytTime)) ? s.ytTime : 0; } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:93', e); }
      DVR.st[i] = { url: s.url, kind, v0, w0: now, resumed: null };
      try { s._dvrPaused = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:95', e); }
    }
    errorLine.textContent = 'Slot ' + (i + 1) + ': timeshifting — resume to play delayed, or jump straight back to live.';
    try { dvrPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:98', e); }
    return true;
  }
  function dvrResume(i, rate) {
    if (typeof i !== 'number') i = activeSlot;
    let st = dvrSt(i);
    const s = slots[i];
    if (!s) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
    const r = rate || DVR.catchRate;
    const now = Date.now();
    if (st && !st.resumed) {
      st.resumed = { w1: now, behind1: (now - st.w0) / 1000, rate: r };
    } else if (!st) {
      const kind = dvrKind(i);
      if (!kind) { errorLine.textContent = 'DVR works on live native streams — slot ' + (i + 1) + ' has none.'; return false; }
      st = DVR.st[i] = { url: s.url, kind, v0: 0, w0: now, resumed: { w1: now, behind1: 0, rate: r } };
    }
    if (st && st.kind === 'native') {
      const v = dvrVideo(i);
      try { if (v) { v.playbackRate = r; const p = v.play(); if (p && p.catch) p.catch(() => {}); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:117', e); }
    } else {
      dvrYtCmd(i, 'playVideo');
      if (r !== 1) dvrYtCmd(i, 'setPlaybackRate', [r]);
      try { s._dvrPaused = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:121', e); }
    }
    const b = Math.round(dvrBehind(i, now));
    errorLine.textContent = b > 2 ? ('Slot ' + (i + 1) + ': resuming ' + b + 's behind live at ' + r + '×.') : ('Slot ' + (i + 1) + ': resuming at the live edge.');
    try { dvrPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:125', e); }
    return true;
  }
  function dvrLive(i) {
    if (typeof i !== 'number') i = activeSlot;
    const st = dvrSt(i);
    const s = slots[i];
    if (!s) return false;
    const now = Date.now();
    if (st && st.kind === 'native') {
      const v = dvrVideo(i);
      try {
        if (v && v.seekable && v.seekable.length) v.currentTime = Math.max(0, v.seekable.end(v.seekable.length - 1) - 0.5);
        v.playbackRate = 1;
        const p = v.play(); if (p && p.catch) p.catch(() => {});
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:140', e); }
    } else if ((st && st.kind === 'youtube') || dvrYtFrame(i)) {
      const edge = st ? (st.v0 + (now - st.w0) / 1000) : null;
      if (edge != null && edge > 0) dvrYtCmd(i, 'seekTo', [edge, true]);
      else dvrYtCmd(i, 'seekTo', [1e7, true]);
      dvrYtCmd(i, 'setPlaybackRate', [1]);
      dvrYtCmd(i, 'playVideo');
      try { s._dvrPaused = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:147', e); }
    } else { errorLine.textContent = 'Nothing timeshifted in slot ' + (i + 1) + '.'; return false; }
    delete DVR.st[i];
    errorLine.textContent = 'Slot ' + (i + 1) + ': back at the live edge.';
    try { dvrPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:151', e); }
    return true;
  }
  // −Xs · LIVE pill on timeshifting slots (click = jump to live).
  function dvrPaint() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const fr = frames[i];
        if (!fr) continue;
        const b = dvrBehind(i);
        let pill = fr.querySelector('.dvr-pill');
        if (b > 5) {
          if (!pill) {
            pill = document.createElement('button');
            pill.type = 'button'; pill.className = 'dvr-pill';
            pill.title = 'Behind live — click to jump to the live edge';
            pill.addEventListener('click', (e) => { e.stopPropagation(); dvrLive(i); });
            fr.appendChild(pill);
          }
          const txt = '−' + Math.round(b) + 's · LIVE';
          if (pill.textContent !== txt) pill.textContent = txt;
        } else if (pill) pill.remove();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:174', e); }
  }
  // Native auto-arm: a live native player paused outside DVR (or resumed)
  // is picked up here; catch-up completion restores 1x.
  setInterval(() => {
    try {
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url || s.private) continue;
        const v = dvrVideo(i);
        if (!v || v.duration == null || isFinite(v.duration)) { if (DVR.st[i] && DVR.st[i].kind === 'native') delete DVR.st[i]; continue; }
        const st = DVR.st[i] && DVR.st[i].url === s.url ? DVR.st[i] : null;
        if (v.paused && !v.ended && !st) {
          DVR.st[i] = { url: s.url, kind: 'native', v0: v.currentTime || 0, w0: Date.now(), resumed: null };
        } else if (!v.paused && st && !st.resumed) {
          st.resumed = { w1: Date.now(), behind1: 0, rate: v.playbackRate || 1 };
          try {
            const end = v.seekable && v.seekable.length ? v.seekable.end(v.seekable.length - 1) : null;
            if (end != null && isFinite(end)) st.resumed.behind1 = Math.max(0, end - v.currentTime);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:193', e); }
        }
        const seekSettling = !!(v.seeking || (v._deckLastSeekAt && Date.now() - v._deckLastSeekAt < 2500) || !(v.seekable && v.seekable.length));
        if (st && st.resumed && !seekSettling && dvrBehind(i) < 2) {
          try { if (v && v.playbackRate !== 1) { v.defaultPlaybackRate = 1; v.playbackRate = 1; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:196', e); }
          delete DVR.st[i];
        }
      }
      if (DVR.disk) {
        for (const k of Object.keys(DVR.disk)) {
          const idx = Number(k);
          const dk = DVR.disk[k];
          if (!dk || !dk.active) continue;
          const curUrl = slots[idx] && slots[idx].url;
          if (!curUrl || (curUrl !== dk.liveUrl && curUrl !== dk.fileUrl)) {
            dvrDiskStop(idx, false).catch(() => {});
          }
        }
      }
      dvrPaint();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:201', e); }
  }, 2000);

  // ——— Persistent Disk Timeshift / Rolling DVR Buffer (Twitch / Kick / YouTube / HLS) ———
  DVR.disk = {}; // slotIdx -> { liveUrl, file, fileUrl, startedAt, active }
  async function dvrDiskStart(i) {
    if (typeof i !== 'number') i = activeSlot;
    const s = slots[i];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return { ok: false, error: 'empty slot' }; }
    if (!window.deck || typeof window.deck.dvrDisk !== 'function') { errorLine.textContent = 'Disk DVR bridge unavailable.'; return { ok: false, error: 'no bridge' }; }
    const liveUrl = (DVR.disk[i] && DVR.disk[i].liveUrl) || s.url;
    const r = await window.deck.dvrDisk({ action: 'start', slot: i, url: liveUrl });
    if (r && r.ok) {
      DVR.disk[i] = { liveUrl, file: r.file, fileUrl: r.fileUrl, startedAt: r.startedAt || Date.now(), active: true };
      errorLine.textContent = 'Slot ' + (i + 1) + ': rolling disk DVR buffer recording — you can rewind or clip anytime.';
      dvrPaint();
    } else {
      errorLine.textContent = 'Disk DVR failed: ' + ((r && r.error) || 'unknown');
    }
    return r;
  }
  async function dvrDiskStop(i, keep) {
    if (typeof i !== 'number') i = activeSlot;
    if (!window.deck || typeof window.deck.dvrDisk !== 'function') return { ok: false };
    const r = await window.deck.dvrDisk({ action: 'stop', slot: i, keep: !!keep });
    delete DVR.disk[i];
    dvrPaint();
    return r;
  }
  async function dvrDiskStatus(i) {
    if (typeof i !== 'number') i = activeSlot;
    if (!window.deck || typeof window.deck.dvrDisk !== 'function') return { ok: false, active: false };
    return await window.deck.dvrDisk({ action: 'status', slot: i });
  }
  async function dvrDiskRewind(i, behindSec) {
    if (typeof i !== 'number') i = activeSlot;
    const st = await dvrDiskStatus(i);
    if (!st || !st.ok || !st.fileUrl || !(st.bytes > 0)) {
      errorLine.textContent = 'Start Disk DVR on Slot ' + (i + 1) + ' first and let a few seconds buffer.';
      return false;
    }
    const curUrl = slots[i] && slots[i].url;
    if (curUrl && (!DVR.disk[i] || !DVR.disk[i].liveUrl) && !/^file:/i.test(curUrl)) {
      DVR.disk[i] = Object.assign({}, DVR.disk[i] || {}, { liveUrl: curUrl, file: st.file, fileUrl: st.fileUrl, startedAt: st.startedAt });
    }
    const targetSec = Math.max(0, (st.elapsedSec || 0) - Math.max(5, Number(behindSec) || 30));
    loadUrl(st.fileUrl, i);
    setTimeout(() => { try { deckSeekSlot(i, targetSec); } catch (_e) { deckDebugCatch('75-dvr', _e); } }, 700);
    DVR.st[i] = { url: st.fileUrl, kind: 'disk', v0: targetSec, w0: Date.now() - (Math.max(5, Number(behindSec) || 30) * 1000), resumed: { w1: Date.now(), behind1: Math.max(5, Number(behindSec) || 30), rate: 1 } };
    dvrPaint();
    return true;
  }
  async function dvrDiskClip(i, behindSec, durationSec) {
    if (typeof i !== 'number') i = activeSlot;
    const st = await dvrDiskStatus(i);
    if (!st || !st.ok || !st.file || !(st.bytes > 0)) {
      errorLine.textContent = 'No active Disk DVR buffer on Slot ' + (i + 1) + ' to clip.';
      return { ok: false, error: 'no buffer' };
    }
    const dur = Math.max(5, Math.min(600, Number(durationSec) || 30));
    const startSec = Math.max(0, (st.elapsedSec || 0) - Math.max(dur, Number(behindSec) || dur));
    errorLine.textContent = 'Exporting lossless DVR clip…';
    const r = await window.deck.dvrDisk({ action: 'clip', slot: i, startSec, durationSec: dur });
    if (r && r.ok) errorLine.textContent = 'Saved lossless DVR clip: ' + r.file;
    else errorLine.textContent = 'DVR clip failed: ' + ((r && r.error) || 'unknown');
    return r;
  }
  async function dvrDiskOpen(i) {
    if (typeof i !== 'number') i = activeSlot;
    const st = await dvrDiskStatus(i);
    const mb = st && st.bytes ? (st.bytes / (1024 * 1024)).toFixed(1) + ' MB' : '0 MB';
    const elapsed = st && st.elapsedSec ? fmtTime(st.elapsedSec) : '0:00';
    const bd = msModal('dvrDiskModal',
      '<h2>Rolling Disk DVR &amp; Retroactive Clip · Slot ' + (i + 1) + '</h2>' +
      '<p class="hint">Buffers live streams (Twitch, Kick, YouTube, HLS) to disk in MPEG-TS format so you can rewind streams that have no built-in player DVR and cut lossless .mp4 clips.</p>' +
      '<p id="dvrDiskInfo" role="status">Status: ' + (st && st.active ? ('Recording · ' + elapsed + ' buffered (' + mb + ')') : 'Idle') + '</p>' +
      '<div class="row" style="flex-wrap:wrap;gap:6px;margin:10px 0">' +
      '<button type="button" class="primary" id="dvrDiskStartBtn">' + (st && st.active ? 'Restart Disk DVR' : 'Start Rolling Disk DVR') + '</button>' +
      '<button type="button" id="dvrDiskStopBtn">Stop &amp; Clean Buffer</button>' +
      '<button type="button" id="dvrDiskRew30">Rewind −30s</button>' +
      '<button type="button" id="dvrDiskRew120">Rewind −2m</button>' +
      '<button type="button" id="dvrDiskLiveBtn">Return to Live Stream</button>' +
      '</div>' +
      '<div class="menu-group-label">Lossless Retroactive Clip</div>' +
      '<div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0">' +
      '<button type="button" id="dvrDiskClip30">Clip last 30s (.mp4)</button>' +
      '<button type="button" id="dvrDiskClip60">Clip last 60s (.mp4)</button>' +
      '</div>' +
      '<div class="actions"><button type="button" class="primary" id="dvrDiskClose">Done</button></div>', 'ms-modal');
    const refreshInfo = async () => {
      const cur = await dvrDiskStatus(i);
      const info = bd.querySelector('#dvrDiskInfo');
      if (info) info.textContent = 'Status: ' + (cur && cur.active ? ('Recording · ' + fmtTime(cur.elapsedSec || 0) + ' buffered (' + ((cur.bytes || 0) / (1024 * 1024)).toFixed(1) + ' MB)') : 'Idle');
    };
    bd.querySelector('#dvrDiskStartBtn').onclick = async () => { await dvrDiskStart(i); await refreshInfo(); };
    bd.querySelector('#dvrDiskStopBtn').onclick = async () => { await dvrDiskStop(i, false); await refreshInfo(); };
    bd.querySelector('#dvrDiskRew30').onclick = () => dvrDiskRewind(i, 30);
    bd.querySelector('#dvrDiskRew120').onclick = () => dvrDiskRewind(i, 120);
    bd.querySelector('#dvrDiskLiveBtn').onclick = () => {
      const liveUrl = DVR.disk[i] && DVR.disk[i].liveUrl;
      if (liveUrl) { delete DVR.st[i]; loadUrl(liveUrl, i); } else dvrLive(i);
    };
    bd.querySelector('#dvrDiskClip30').onclick = () => dvrDiskClip(i, 30, 30);
    bd.querySelector('#dvrDiskClip60').onclick = () => dvrDiskClip(i, 60, 60);
    bd.querySelector('#dvrDiskClose').onclick = () => bd.remove();
    return bd;
  }

  // ——— Menu, palette, shortcuts, /dvr ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#dvrBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'dvrBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'DVR: pause / resume live…'; b.addEventListener('click', () => dvrPause(activeSlot)); menu.appendChild(b);
      }
      [
        { label: 'DVR: pause live (start timeshifting)…', run: () => dvrPause(activeSlot), hay: 'dvr pause timeshift live delay' },
        { label: 'DVR: Rolling Disk Buffer & Retroactive Clip Studio…', run: () => dvrDiskOpen(activeSlot), hay: 'dvr disk buffer timeshift twitch kick live rewind lossless clip' },
        { label: 'DVR: resume behind live', run: () => dvrResume(activeSlot), hay: 'dvr resume catch up behind' },
        { label: 'DVR: jump back to the live edge', run: () => dvrLive(activeSlot), hay: 'dvr live edge jump now' },
        { label: 'DVR catch-up rate: cycle 1.25 / 1.5 / 2', run: () => {
          DVR.catchRate = DVR.catchRate >= 2 ? 1.25 : (DVR.catchRate >= 1.5 ? 2 : 1.5);
          dvrPut('deck_dvr_rate', String(DVR.catchRate));
          errorLine.textContent = 'DVR catch-up rate: ' + DVR.catchRate + '×.';
        }, hay: 'dvr rate speed catch up' }
      ].forEach(x => deckPaletteExtra.push(x));
      if (!DECK_SC.defs.some(x => x.id === 'dvr-pause')) DECK_SC.defs.push(
        { id: 'dvr-pause', label: 'DVR: pause live (timeshift)', def: '' },
        { id: 'dvr-resume', label: 'DVR: resume behind live', def: '' },
        { id: 'dvr-live', label: 'DVR: jump to live edge', def: '' });
      deckRebuildShortcutIndex();
      const __runDvr = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'dvr-pause') { dvrPause(activeSlot); return true; }
        if (id === 'dvr-resume') { dvrResume(activeSlot); return true; }
        if (id === 'dvr-live') { dvrLive(activeSlot); return true; }
        return __runDvr.apply(this, arguments);
      };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:234', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      dvrBehindCalc: (st, now) => dvrBehindCalc(st, now),
      dvrKind: (i) => dvrKind(i),
      dvrPause: (i) => dvrPause(i), dvrResume: (i, r) => dvrResume(i, r), dvrLive: (i) => dvrLive(i),
      dvrBehind: (i) => dvrBehind(i),
      dvrRate: (v) => { if (v !== undefined) { DVR.catchRate = v; dvrPut('deck_dvr_rate', String(v)); } return DVR.catchRate; },
      dvrState: (i) => { const st = dvrSt(i); return st ? { kind: st.kind, resumed: !!st.resumed } : null; },
      dvrDiskStart: (i) => dvrDiskStart(i),
      dvrDiskStop: (i, keep) => dvrDiskStop(i, keep),
      dvrDiskStatus: (i) => dvrDiskStatus(i),
      dvrDiskRewind: (i, sec) => dvrDiskRewind(i, sec),
      dvrDiskClip: (i, behind, dur) => dvrDiskClip(i, behind, dur),
      dvrDiskOpen: (i) => dvrDiskOpen(i)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('75-dvr:245', e); }
