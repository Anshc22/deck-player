  // ═══ Local player: VLC-level playback for files on disk ═══
  //   • Every local file is probed (ffprobe). Sound Chromium can't decode
  //     (AC-3 / E-AC-3 / DTS / TrueHD…) plays straight away through a live
  //     ffmpeg stream while a fixed copy is made in the background (video
  //     copied, only the sound re-encoded); playback then moves to the copy
  //     at the same second. Xvid / MPEG-2 video and AVI / TS containers are
  //     converted before they play. The next episode is prepared ahead.
  //   • Embedded text subtitles load by themselves (preferred language, or
  //     what you picked last time in that folder); sidecar .srt too.
  //   • Audio tracks with names / languages / codecs, remembered per folder.
  //   • VLC keys while a local file is in the active slot: Space, ← / →
  //     (Shift = 3 s, Ctrl = 1 min), ↑ / ↓ volume up to 200 %, F / double-click
  //     fullscreen, wheel = volume, N / Shift+N next / previous file,
  //     V / Shift+B cycle subtitle / audio track, G / H subtitle delay, A aspect,
  //     C crop, Z zoom, E next frame, + / - / = speed, Ctrl+T jump to time,
  //     Ctrl+I media information. Click the time to show time left.
  //   • Chapters from MKV / MP4, a playback menu (⚙) with speed, aspect,
  //     crop, picture adjustments, audio delay, loop and media info.
  const PLC_KEY = 'deck_localplayer_v1';
  const PL_DEF = { vlcKeys: true, autoNext: true, subSize: 'm', subBg: true, loop: 'off', audioPref: {}, subPref: {} };
  function plCfg() { try { return Object.assign({}, PL_DEF, JSON.parse(localStorage.getItem(PLC_KEY) || '{}') || {}); } catch (e) { return Object.assign({}, PL_DEF); } }
  function plSave(patch) { try { const c = Object.assign(plCfg(), patch || {}); localStorage.setItem(PLC_KEY, JSON.stringify(c)); return c; } catch (e) { return plCfg(); } }
  const plDir = (f) => String(f || '').replace(/[\\/][^\\/]*$/, '');
  const plBase = (f) => String(f || '').split(/[\\/]/).pop();
  function plSlotOf(v) { for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && v && screens[k].contains(v)) return k; return -1; }
  function plVideo(i) { try { const v = screens[i] && screens[i].querySelector('.nv-main'); return v && v._plFile ? v : null; } catch (e) { return null; } }
  function plActive() { const v = plVideo(activeSlot); return v ? { i: activeSlot, v, wrap: v.closest('.nv-wrap') } : null; }
  function plLangName(code) {
    const c = String(code || '').trim().toLowerCase();
    if (!c || c === 'und' || c === 'zxx' || c === 'mis') return '';
    try { const n = new Intl.DisplayNames(['en'], { type: 'language' }).of(c); if (n && n !== 'root' && n.toLowerCase() !== c) return n; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:31', e); }
    return c.toUpperCase();
  }
  function plLangMatch(a, b) {
    const n = (x) => { const s = String(x || '').toLowerCase(); try { return new Intl.Locale(s).language; } catch (e) { return s.slice(0, 2); } };
    if (!a || !b) return false;
    const A = n(a), B = n(b);
    if (A === B) return true;
    try { return plLangName(a) === plLangName(b) && !!plLangName(a); } catch (e) { return false; }
  }
  // "Show.S01E01.en.srt" / "2_English.srt" → 'en'
  function plLangFromName(name) {
    const s = String(name || '').toLowerCase();
    const m = s.match(/[._ -]([a-z]{2,3})(?:[._ -](?:sdh|hi|forced|cc))?\.[a-z0-9]+$/);
    if (m && plLangName(m[1]) && m[1] !== 'srt') return m[1];
    const w = s.match(/(english|spanish|french|german|italian|portuguese|russian|japanese|korean|chinese|hindi|arabic|turkish|polish|dutch|swedish)/);
    if (w) return { english: 'en', spanish: 'es', french: 'fr', german: 'de', italian: 'it', portuguese: 'pt', russian: 'ru', japanese: 'ja', korean: 'ko', chinese: 'zh', hindi: 'hi', arabic: 'ar', turkish: 'tr', polish: 'pl', dutch: 'nl', swedish: 'sv' }[w[1]];
    return '';
  }
  function plSubLabel(x) {
    const ln = plLangName(x.lang);
    const t = String(x.title || '').trim();
    let lab = ln || (t ? '' : 'Track ' + (x.n + 1));
    if (t && t.toLowerCase() !== ln.toLowerCase()) lab += (lab ? ' · ' : '') + t;
    if (x.forced && !/forced/i.test(lab)) lab += ' (forced)';
    return lab;
  }
  function plAudioLabel(a) {
    const ln = plLangName(a.lang);
    const t = String(a.title || '').trim();
    let lab = ln || (t ? '' : 'Track ' + (a.n + 1));
    if (t && t.toLowerCase() !== ln.toLowerCase()) lab += (lab ? ' · ' : '') + t;
    return lab;
  }

  // ——— on-screen messages (VLC OSD) ———
  function plOsd(target, text) {
    try {
      const wrap = target && target.closest ? target.closest('.nv-wrap') : null;
      if (!wrap) return;
      let o = wrap.querySelector('.pl-osd');
      if (!o) { o = document.createElement('div'); o.className = 'pl-osd'; wrap.appendChild(o); }
      o.textContent = text;
      o.classList.add('show');
      clearTimeout(o._t);
      o._t = setTimeout(() => o.classList.remove('show'), 1300);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:77', e); }
  }

  // ——— conversion status chip ———
  function plEngFps(x) {
    const e = x && x.engine ? ' · ' + x.engine : '';
    const f = x && x.fps > 0 ? ' · ' + Math.round(x.fps) + ' fps' : '';
    return e + f;
  }
  function plChip(v, state, pct, why, eta, extra) {
    const wrap = v.closest('.nv-wrap');
    if (!wrap) return;
    let c = wrap.querySelector('.pl-fix');
    if (state === 'hide') { if (c) c.remove(); return; }
    if (!c) {
      c = document.createElement('div');
      c.className = 'pl-fix';
      c.innerHTML = '<span class="pl-fix-dot"></span><span class="pl-fix-t"></span><span class="pl-fix-bar"><i></i></span>';
      wrap.appendChild(c);
    }
    c.classList.toggle('done', state === 'done');
    c.classList.toggle('err', state === 'error');
    const t = c.querySelector('.pl-fix-t');
    const etaTxt = eta && eta > 3 ? ' · about ' + (eta >= 90 ? Math.round(eta / 60) + ' min' : eta + ' s') + ' left' : '';
    if (state === 'done') t.textContent = v._plBlocked ? 'Ready' : 'Full sound quality, seeking is instant now';
    else if (state === 'error') t.textContent = 'Could not convert: ' + String(why || '').slice(0, 90);
    else if (v._plProg) t.textContent = 'Playing while converting · ' + (pct || 0) + '% ready — seeking past the converted point pauses' + plEngFps(extra);
    else if (v._plBlocked) t.textContent = 'Converting ' + (why || 'this file') + ' so it can play… ' + (pct || 0) + '%' + etaTxt + plEngFps(extra);
    else t.textContent = 'Playing ' + (why || 'the sound') + ' through ffmpeg · preparing a smooth copy ' + (pct || 0) + '%' + etaTxt + plEngFps(extra);
    c.title = 'Chromium can\'t decode ' + (why || 'part of this file') + ' (VLC ships its own decoders). Deck converts only that part with ffmpeg and keeps the copy for next time.';
    c.querySelector('.pl-fix-bar i').style.width = (state === 'done' ? 100 : (pct || 0)) + '%';
    if (state === 'done') setTimeout(() => { try { c.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:108', e); } }, 4000);
  }
  function plWait(v, on, text) {
    const wrap = v.closest('.nv-wrap');
    if (!wrap) return;
    let o = wrap.querySelector('.pl-wait');
    if (!on) { if (o) o.remove(); return; }
    if (!o) { o = document.createElement('div'); o.className = 'pl-wait'; o.innerHTML = '<div class="pl-wait-in"><div class="pl-spin"></div><b></b><span></span></div>'; wrap.appendChild(o); }
    o.querySelector('b').textContent = text || 'Converting…';
    o.querySelector('span').textContent = 'Picture and sound will start here. The converted copy is kept, so this happens once per file.';
  }

  // ——— play while converting: progressive prefix + seek clamp ———
  // Start the picture on the still-growing file as soon as it has a playable
  // prefix (main gates the URL on 256 KiB): ~2% converted, or 5 s in so a
  // slow-starting hardware job still starts promptly.
  function plProgShouldStart(d, t0) { return !!(d && d.prog) && (((d.pct || 0) >= 2) || (Date.now() - (t0 || 0) > 5000)); }
  // Encodes run roughly linearly, so pct of the original length is converted.
  function plProgMax(v) {
    const dur = (v._deckInfo && v._deckInfo.duration) || 0;
    return dur * ((v._plProgPct || 0) / 100);
  }
  function plProgClampAttach(v) {
    if (v._plClamp) return;
    v._plClamp = true;
    v.addEventListener('seeking', () => {
      try {
        if (!v._plProg || v._plFixed) return;
        const max = plProgMax(v) - 2;
        if (max > 1 && v.currentTime > max) {
          v.currentTime = Math.max(0, max);
          plOsd(v, 'Not converted that far yet — ' + Math.round(v._plProgPct || 0) + '% ready');
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:141', e); }
    });
  }

  // ——— loading a local file ———
  function deckLocalMediaSource(url) {
    // The UI retains its original origin when the HTTP server moves ports.
    // Its protocol handler forwards this path to the current backend. Loading
    // the backend's absolute address taints local media for WebAudio/canvas.
    try { const u = new URL(url); if (u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.pathname.startsWith('/__media/')) return u.pathname + u.search; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:150', e); }
    return url;
  }
  function plSetSrc(v, pv, url, keep) {
    const had = !!v.currentSrc;
    const t = keep ? (v._deckResumePending ? v._deckResumeTarget : v.currentTime) : 0, rate = v.playbackRate, wasPaused = keep ? v.paused : false;
    const source = deckLocalMediaSource(url);
    v.src = source;
    if (pv) { pv._pvSrc = source; if (pv.getAttribute('src')) pv.src = source; }
    if (keep && had) {
      v.addEventListener('loadedmetadata', () => {
        try { v.currentTime = Math.max(0, Math.min(t, Number.isFinite(v.duration) && v.duration > 0 ? Math.max(0,v.duration - 2) : t)); v.playbackRate = rate; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:161', e); }
        if (!wasPaused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      }, { once: true });
      if (wasPaused) return;
    }
    const p = v.play(); if (p && p.catch) p.catch(() => {});
  }
  async function deckPlayableLoad(v, pv, parsed, reg, wrap) {
    const file = parsed.file;
    v._plFile = file;
    const prepared = v._plPrepared;
    if (prepared && prepared.file === file && v.readyState >= 2 && window.DeckPlaybackTools.compatible(prepared.info)) {
      delete v._plPrepared;
      v._deckInfo = prepared.info;
      v._plTrack = plAudioPrefFor(prepared.info, file);
      // Preserve the decoded source instead of assigning src and restarting.
      if (pv) { const s = v.currentSrc || v.src; pv._pvSrc = s; if (pv.getAttribute('src')) pv.src = s; }
      plApplyAudioTrack(v);
      plAfterLoad(v, prepared.info);
      const play = v.play(); if (play && play.catch) play.catch(() => {});
      return;
    }
    let info = null;
    try { info = window.deck && window.deck.mediaProbe ? await window.deck.mediaProbe(file) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:172', e); }
    if (!v.isConnected) return;
    if (!info || !info.ok) {
      if (info && info.error === 'no-ffmpeg') v._plNoFfmpeg = true;
      plSetSrc(v, pv, reg.url);
      plAfterLoad(v, null);
      return;
    }
    v._deckInfo = info;
    const plan = info.plan || {};
    // A remembered audio track that the original can't play → use the copy / bridge.
    const pref = plAudioPrefFor(info, file);
    v._plTrack = pref;
    v.addEventListener('loadedmetadata', () => { try { plApplyAudioTrack(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:185', e); } }, { once: true });
    if (!plan.need) { plSetSrc(v, pv, reg.url); plAfterLoad(v, info); return; }
    if (info.ready) { v._plFixed = true; plSetSrc(v, pv, info.ready); plAfterLoad(v, info); return; }
    v._plBlocked = !!(plan.video || plan.container || info.audioOnly && plan.firstAudioBad);
    v._plProg = false; v._plProgPct = 0; v._plT0 = Date.now();
    plProgClampAttach(v);
    let r = null;
    try { r = await window.deck.playableStart({ target: file, prio: 0 }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:191', e); }
    if (!v.isConnected || v._plFile !== file) return;
    if (r && r.state === 'done' && r.url) {
      v._plFixed = true;
      v._plBlocked = false;
      v._plPendingSrc = false;
      plSetSrc(v, pv, r.url);
      plAfterLoad(v, info);
      return;
    }
    if (r && r.prog) {
      v._plProg = true;
      v._plProgPct = r.pct || 0;
      v._plPendingSrc = false;
      plBridgeStop(v);
      plWait(v, false);
      plSetSrc(v, pv, r.prog, false);
      plChip(v, r.state || 'running', r.pct || 0, plan.why, r.eta);
      plAfterLoad(v, info);
      return;
    }
    if (v._plBlocked) {
      plWait(v, true, 'Converting ' + (plan.why || 'this file') + '…');
      plChip(v, 'running', 0, plan.why);
      v._plPendingSrc = true;
    } else {
      plSetSrc(v, pv, reg.url);
      const a = info.audio[pref] || info.audio[0];
      if (a && !a.ok) plBridge(v, pref);
      plChip(v, 'running', 0, a && !a.ok ? (a.name + (a.layout ? ' ' + a.layout : '')) : plan.why);
    }
    plAfterLoad(v, info);
  }
  // ——— background pre-conversion for queued / library local files ———
  // Starts low-priority (prio: 1) ffmpeg playable conversion as soon as local
  // files are added to Media queue or Media library, so unsupported codecs
  // (E-AC-3, AC-3, DTS, TrueHD, AVI/TS…) are already converted before the user
  // loads them into a stream slot.
  const PL_BG_JOBS = new Map();
  const PL_BG_PENDING = [];
  const PL_BG_MAX_INFLIGHT = 6;
  const PL_BG_ACTIVE_STATES = new Set(['deferred', 'probing', 'queued', 'running']);
  function plBgSet(key, val) {
    if (PL_BG_JOBS.size >= 500 && !PL_BG_JOBS.has(key)) {
      for (const [k, v] of PL_BG_JOBS) {
        if (!v || !PL_BG_ACTIVE_STATES.has(v.state)) { PL_BG_JOBS.delete(k); break; }
      }
    }
    PL_BG_JOBS.set(key, val);
  }
  function plBgInflightCount() {
    let n = 0;
    for (const v of PL_BG_JOBS.values()) {
      if (v && (v.state === 'probing' || v.state === 'queued' || v.state === 'running')) n++;
    }
    return n;
  }
  function plBgPump() {
    if (!window.deck || !window.deck.playableStart) return;
    if (typeof pfOn === 'function' && !pfOn('deck_pl_prefetch', true)) return;
    while (PL_BG_PENDING.length && plBgInflightCount() < PL_BG_MAX_INFLIGHT) {
      const key = PL_BG_PENDING.shift();
      const entry = PL_BG_JOBS.get(key);
      if (!entry || entry.state !== 'deferred') continue;
      entry.state = 'probing';
      Promise.resolve(window.deck.playableStart({ target: entry.target, prio: 1 })).then((r) => {
        const cur = PL_BG_JOBS.get(key);
        if (!cur) return;
        if (!r || !r.ok) {
          cur.state = 'error';
          cur.error = (r && r.error) || 'failed';
          plBgPump();
          return;
        }
        if (r.state === 'deferred') {
          cur.state = 'deferred';
          if (!PL_BG_PENDING.includes(key)) PL_BG_PENDING.unshift(key);
          return;
        }
        cur.state = r.state || cur.state;
        if (r.state === 'done') { cur.pct = 100; cur.url = r.url || null; plBgPump(); }
        else if (r.state === 'not-needed') { plBgPump(); }
        else if (typeof r.pct === 'number') cur.pct = r.pct;
      }).catch(() => {
        const cur = PL_BG_JOBS.get(key);
        if (cur && cur.state === 'probing') PL_BG_JOBS.delete(key);
        plBgPump();
      });
    }
  }
  function plBgKey(target) {
    try {
      const s = String(target || '').trim();
      if (!s) return '';
      if (/^file:\/\//i.test(s) && typeof fileUrlToPath === 'function') return fileUrlToPath(s).replace(/\\/g, '/').toLowerCase();
      return s.replace(/\\/g, '/').toLowerCase();
    } catch (_) { return String(target || '').toLowerCase(); }
  }
  function plIsLocalTarget(u) {
    try {
      const s = String(u || '').trim();
      if (!s) return false;
      if (typeof deckLocalReal === 'function' && deckLocalReal(s)) return true;
      if (/^(?:https?:\/\/127\.0\.0\.1:\d+)?\/__media\//i.test(s)) return true;
      return false;
    } catch (_) { return false; }
  }
  function deckPreconvertLocal(targetOrList) {
    try {
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return 0;
      if (!window.deck || !window.deck.playableStart) return 0;
      if (typeof pfOn === 'function' && !pfOn('deck_pl_prefetch', true)) return 0;
      const list = Array.isArray(targetOrList) ? targetOrList : [targetOrList];
      let started = 0;
      for (const raw of list) {
        const u = String(raw || '').trim();
        if (!plIsLocalTarget(u)) continue;
        const key = plBgKey(u);
        if (!key) continue;
        const prev = PL_BG_JOBS.get(key);
        if (prev && (prev.state === 'deferred' || prev.state === 'probing' || prev.state === 'queued' || prev.state === 'running' || prev.state === 'done' || prev.state === 'not-needed')) continue;
        const entry = { key, target: u, state: 'deferred', pct: 0, eta: null, url: null, at: Date.now() };
        plBgSet(key, entry);
        PL_BG_PENDING.push(key);
        started++;
      }
      if (started) plBgPump();
      return started;
    } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('107-local-player:preconvert', e);
      return 0;
    }
  }

  // Conversion progress from main (one listener for every player).
  try {
    if (window.deck && window.deck.onPlayableProgress) window.deck.onPlayableProgress((d) => {
      let matchedSlot = false;
      try {
        const key = plBgKey(d && d.file);
        if (key) {
          const cur = PL_BG_JOBS.get(key) || { key, target: d.file, state: d.state, pct: 0, eta: null, url: null, at: Date.now() };
          cur.state = d.state || cur.state;
          cur.pct = d.state === 'done' ? 100 : (typeof d.pct === 'number' ? d.pct : cur.pct);
          cur.eta = d.eta != null ? d.eta : null;
          if (d.url) cur.url = d.url;
          if (d.error) cur.error = d.error;
          plBgSet(key, cur);
          if (d.state === 'done' || d.state === 'error' || d.state === 'cancelled') plBgPump();
        }
      } catch (_e) { deckDebugCatch('107-local-player', _e); }
      document.querySelectorAll('.nv-main').forEach((v) => {
        if (!v._plFile || !(window.DeckMediaIdentity?.sameFile(v._plFile,d.file) ?? v._plFile===d.file)) return;
        matchedSlot = true;
        const why = v._deckInfo && v._deckInfo.plan ? v._deckInfo.plan.why : '';
        // A deinterlaced copy only replaces the picture when it was asked for (and vice versa).
        if (!!d.deint !== !!v._plDeint) return;
        if (d.state === 'done' && d.url) {
          if (v._plFixed) return;
          if (!!d.video !== !!(v._plForceVideo || (v._deckInfo && v._deckInfo.plan && v._deckInfo.plan.video))) return;
          v._plFixed = true;
          v._plProg = false;
          plBridgeStop(v);
          plWait(v, false);
          const pv = v.closest('.nv-wrap') && v.closest('.nv-wrap').querySelector('.nv-hidden-pv');
          // keep=true when the picture already runs (progressive prefix or
          // live-sound bridge): the swap lands at the current second.
          plSetSrc(v, pv, d.url, !v._plPendingSrc);
          v._plPendingSrc = false;
          v.addEventListener('loadedmetadata', () => { try { plApplyAudioTrack(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:224', e); } }, { once: true });
          plChip(v, 'done', 100, why);
        } else if (d.state === 'cancelled') {
          plChip(v, 'hide');
        } else if (d.state === 'error') {
          v._plProg = false;
          plChip(v, 'error', 0, d.error === 'no-ffmpeg' ? 'ffmpeg is not installed' : d.error);
          if (v._plPendingSrc) plWait(v, true, 'This file could not be converted');
          else plOsd(v, 'Conversion failed — ' + String(d.error || '').slice(0, 80));
        } else {
          const extra = { fps: d.fps, engine: d.engine };
          if (v._plProg) v._plProgPct = d.pct || 0;
          plChip(v, d.state, d.pct, why, d.eta, extra);
          if (v._plPendingSrc) {
            v._plProgPct = d.pct || 0;
            if (plProgShouldStart(d, v._plT0)) {
              // Play the converted prefix now; the done handler above swaps
              // to the finished copy at the same second. The prefix carries
              // real audio, so the live-sound bridge is no longer needed.
              v._plProg = true;
              v._plPendingSrc = false;
              plBridgeStop(v);
              plWait(v, false);
              const pv = v.closest('.nv-wrap') && v.closest('.nv-wrap').querySelector('.nv-hidden-pv');
              plSetSrc(v, pv, d.prog, false);
              plOsd(v, 'Playing while converting — seeking past the converted point pauses');
              plChip(v, d.state, d.pct, why, d.eta, extra);
            } else plWait(v, true, 'Converting ' + (why || 'this file') + '… ' + (d.pct || 0) + '%');
          }
        }
      });
      if (!matchedSlot && d && d.file && d.state === 'done') {
        try { errorLine.textContent = 'Prepared in background for instant playback: ' + plBase(d.file); } catch (_e) { deckDebugCatch('107-local-player', _e); }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:256', e); }
  // Video that turns out undecodable anyway (e.g. HEVC without a hardware
  // decoder): convert the picture too.
  function plVideoFallback(v) {
    if (!v._plFile || v._plForceVideo || !window.deck || !window.deck.playableStart) return false;
    v._plForceVideo = true; v._plFixed = false; v._plBlocked = true; v._plPendingSrc = true;
    v._plProg = false; v._plProgPct = 0; v._plT0 = Date.now();
    plBridgeStop(v);
    plWait(v, true, 'Converting the picture so it can play…');
    plChip(v, 'running', 0, 'the video');
    window.deck.playableStart({ target: v._plFile, prio: 0, forceVideo: true });
    return true;
  }
  function plAfterLoad(v, info) {
    const i = plSlotOf(v);
    // Loading a source resets playbackRate to defaultPlaybackRate, which
    // dropped a remembered per-file speed. Start at the slot's speed.
    if (i >= 0 && slots[i]) {
      const rate = slotSpeed(i);
      try { v.defaultPlaybackRate = rate; if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:275', e); }
    }
    v.addEventListener('error', () => {
      const code = v.error && v.error.code;
      if ((code === 3 || code === 4) && !v._plFixed && v._deckInfo && v._deckInfo.video) plVideoFallback(v);
    });
    // Picture missing while sound plays (codec decoded as audio-only).
    v.addEventListener('loadeddata', () => {
      setTimeout(() => {
        try { if (v._deckInfo && v._deckInfo.video && !v.videoWidth && !v._plFixed && v.isConnected) plVideoFallback(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:284', e); }
      }, 1500);
    }, { once: true });
    let savedAi = null;
    try { savedAi = typeof aiLocalSavedChapters === 'function' ? aiLocalSavedChapters(i) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:saved-ai-chapters', e); }
    if (savedAi && savedAi.length) {
      try { dmSetChapters(v, savedAi); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:288', e); }
      try { if (typeof deckAiChapterStrip === 'function') deckAiChapterStrip(i, savedAi); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:saved-ai-strip', e); }
    } else if (info && info.chapters && info.chapters.length > 1) {
      try { dmSetChapters(v, info.chapters.map(c => ({ t: c.t, title: c.title || ('Chapter ' + (info.chapters.indexOf(c) + 1)) }))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:288', e); }
    }
    try { plSubStyleApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:290', e); }
    if (i >= 0) setTimeout(() => { plAutoSubs(i, v); }, 50);
    // Skip Intro / Skip Credits: remembered ranges paint at once; a file the
    // show has never been analyzed for is read from its subtitles once.
    if (i >= 0) { try { if (typeof skipMarkersAttach === 'function') skipMarkersAttach(i, v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:skip-markers', e); } }
    // Settings ▸ AI ▸ auto chapters applies to local files too.
    if (i >= 0) setTimeout(() => { try { if (typeof deckLocalAutoChapters === 'function') deckLocalAutoChapters(i, v).catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:auto-chapters', e); } }, 2500);
    setTimeout(() => plPrefetchNext(v), 4000);
    try { plBarExtras(v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:293', e); }
  }

  // ——— sound while the copy is made: a synced <audio> on the same mixer ———
  function plBridgeStop(v) {
    const b = v._plBridge;
    if (!b) return;
    v._plBridge = null;
    try { clearInterval(b.timer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:301', e); }
    try { b.off(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:302', e); }
    try { b.a.pause(); b.a.removeAttribute('src'); b.a.load(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:303', e); }
    try { if (b.node) b.node.disconnect(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:304', e); }
  }
  function plBridge(v, n) {
    plBridgeStop(v);
    const info = v._deckInfo;
    if (!info || !info.token) return;
    const a = document.createElement('audio');
    a.preload = 'auto';
    const b = { a, n, base: 0, node: null, timer: 0 };
    v._plBridge = b;
    const restart = () => {
      b.base = v.currentTime || 0;
      a.src = '/__aud/' + info.token + '/s.aac?t=' + b.base.toFixed(3) + '&a=' + n + '&r=' + Date.now();
      a.playbackRate = v.playbackRate || 1;
      if (!v.paused) { const p = a.play(); if (p && p.catch) p.catch(() => {}); }
    };
    let seekT = 0;
    const on = {
      play: () => { if (!a.src || a.ended || Math.abs(b.base + a.currentTime - v.currentTime) > 1.5) restart(); else { const p = a.play(); if (p && p.catch) p.catch(() => {}); } },
      pause: () => { try { a.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:323', e); } },
      seeking: () => { clearTimeout(seekT); seekT = setTimeout(restart, 120); },
      ratechange: () => { try { a.playbackRate = v.playbackRate || 1; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:325', e); } },
      volumechange: () => plBridgeVol(v)
    };
    Object.keys(on).forEach(k => v.addEventListener(k, on[k]));
    b.off = () => Object.keys(on).forEach(k => v.removeEventListener(k, on[k]));
    // Keep lips in sync: nudge inside what's already buffered, restart if far off.
    b.timer = setInterval(() => {
      try {
        if (!v.isConnected) { plBridgeStop(v); return; }
        if (v.paused || a.paused || a.readyState < 2) return;
        const drift = v.currentTime - (b.base + a.currentTime);
        if (Math.abs(drift) < 0.06) return;
        const want = a.currentTime + drift;
        const br = a.buffered;
        let inBuf = false;
        for (let k = 0; k < br.length; k++) if (want >= br.start(k) && want <= br.end(k) - 0.05) inBuf = true;
        if (inBuf && Math.abs(drift) < 4) a.currentTime = want;
        else if (Math.abs(drift) > 0.4) restart();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:343', e); }
    }, 400);
    plBridgeWire(v, 0);
    restart();
  }
  // Route the bridge through the slot's audio graph (volume, EQ, delay,
  // meters) once it exists; until then mirror the element volume.
  function plBridgeWire(v, tries) {
    const b = v._plBridge;
    if (!b || b.node) return;
    const i = plSlotOf(v);
    const nodes = i >= 0 ? deckAudioNodes[i] : null;
    if (nodes && nodes.delay && deckAC) {
      try { b.node = deckAC.createMediaElementSource(b.a); b.node.connect(nodes.delay); b.a.volume = 1; return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:356', e); }
    }
    plBridgeVol(v);
    if (tries < 20) setTimeout(() => plBridgeWire(v, tries + 1), 300);
  }
  function plBridgeVol(v) {
    const b = v._plBridge;
    if (!b || b.node) return;
    try { const i = plSlotOf(v); b.a.volume = (i >= 0 && effectiveMuted(i)) || v.muted ? 0 : Math.min(1, v.volume); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:364', e); }
  }

  // ——— audio tracks ———
  function plAudioPrefFor(info, file) {
    try {
      const pref = plCfg().audioPref[plDir(file)];
      if (pref && info.audio.length > 1) {
        const hit = info.audio.find(a => (pref.lang && plLangMatch(a.lang, pref.lang) && (!pref.title || a.title === pref.title))) || info.audio.find(a => pref.lang && plLangMatch(a.lang, pref.lang));
        if (hit) return hit.n;
      }
      const def = info.audio.find(a => a.def);
      return def ? def.n : 0;
    } catch (e) { return 0; }
  }
  // Which native audioTracks index plays track n (the original drops tracks
  // Chromium can't decode; the converted copy keeps them all, in order).
  function plNativeIndex(v, n) {
    const info = v._deckInfo;
    if (v._plFixed || !info) return n;
    if (!info.audio[n] || !info.audio[n].ok) return -1;
    return info.audio.filter(a => a.ok && a.n < n).length;
  }
  function plApplyAudioTrack(v) {
    const n = v._plTrack || 0;
    const k = plNativeIndex(v, n);
    if (k < 0) {
      try { for (let j = 0; v.audioTracks && j < v.audioTracks.length; j++) v.audioTracks[j].enabled = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:391', e); }
      if (!v._plBridge || v._plBridge.n !== n) plBridge(v, n);
      return;
    }
    plBridgeStop(v);
    try { if (v.audioTracks && v.audioTracks.length > k) for (let j = 0; j < v.audioTracks.length; j++) v.audioTracks[j].enabled = (j === k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:396', e); }
  }
  function plAudioSet(v, n) {
    const info = v._deckInfo;
    if (!info || !info.audio[n]) return false;
    v._plTrack = n;
    plApplyAudioTrack(v);
    const a = info.audio[n];
    try {
      const ap = Object.assign({}, plCfg().audioPref);
      ap[plDir(v._plFile)] = { lang: a.lang, title: a.title };
      const ks = Object.keys(ap); if (ks.length > 200) delete ap[ks[0]];
      plSave({ audioPref: ap });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:409', e); }
    if (!a.ok && !v._plFixed && window.deck && window.deck.playableStart) { try { window.deck.playableStart({ target: v._plFile, prio: 0 }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:410', e); } }
    plOsd(v, 'Audio: ' + (plAudioLabel(a) || 'track ' + (n + 1)) + ' · ' + a.name + (a.layout ? ' ' + a.layout : ''));
    return true;
  }
  try {
    const __subAudTracks = subAudioTracks;
    subAudioTracks = function(i) {
      const v = plVideo(i);
      if (v && v._deckInfo && v._deckInfo.audio && v._deckInfo.audio.length) {
        return v._deckInfo.audio.map(a => ({ i: a.n, label: plAudioLabel(a), sub: a.name + (a.layout ? ' ' + a.layout : ''), lang: a.lang, on: (v._plTrack || 0) === a.n, tag: a.ok || v._plFixed ? '' : 'converted', warn: false }));
      }
      return __subAudTracks.apply(this, arguments);
    };
    const __subAudSet = subAudioSet;
    subAudioSet = function(i, idx) {
      const v = plVideo(i);
      if (v && v._deckInfo && v._deckInfo.audio && v._deckInfo.audio.length) return plAudioSet(v, idx);
      return __subAudSet.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:429', e); }

  // ——— subtitles: embedded tracks load on their own ———
  async function plLoadEmbedded(i, n, show) {
    const v = plVideo(i);
    if (!v || !window.deck || !window.deck.subsEmbeddedAll) return false;
    v._plSubsLoading = true;
    let r = null;
    try { r = await window.deck.subsEmbeddedAll(v._plFile); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:437', e); }
    v._plSubsLoading = false;
    if (!r || !r.ok) {
      errorLine.textContent = r && r.error === 'no-ffmpeg' ? 'ffmpeg is not installed — install it (ffmpeg.org) and restart Deck to read subtitles inside files.' : 'Could not read the subtitles inside this file' + (r && r.error ? ': ' + String(r.error).slice(0, 80) : '.');
      return false;
    }
    let ok = false;
    const have = new Set(subTracks(i).map(t => t.key));
    r.tracks.forEach((t) => {
      if (!t.text || !t.body) return;
      const key = 'emb:' + t.n;
      const want = n != null && t.n === n && show;
      if (have.has(key)) { if (want) { const x = subTracks(i).find(y => y.key === key); if (x) { subSetTrack(i, x.i); ok = true; } } return; }
      if (subAttachText(i, t.body, plSubLabel(t), plLangName(t.lang) ? t.lang : 'und', false, { key, kind: 'embedded', show: want, quiet: !want })) { if (want) ok = true; else if (n == null) ok = true; }
    });
    try { if (v._subPaint) v._subPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:452', e); }
    return ok;
  }
  // Pick what shows by default: what you chose last time in this folder,
  // else a forced / default-flagged track in your language, else any track
  // in your language (Settings ▸ Playback ▸ Subtitles language), else the first one.
  function plSubChoice(v, tracks) {
    const c = plCfg();
    const pref = c.subPref[plDir(v._plFile)];
    if (pref === 'off') return null;
    const lang = (pref && pref.lang) || (subCfg().lang || 'en');
    const text = tracks.filter(t => t.text);
    if (!text.length) return null;
    if (pref && pref.title) { const h = text.find(t => t.title === pref.title && plLangMatch(t.lang, pref.lang)); if (h) return h; }
    const inLang = text.filter(t => plLangMatch(t.lang, lang));
    const full = inLang.filter(t => !t.forced);
    return full.find(t => t.def) || full.find(t => !/sdh|hearing|cc\b/i.test(t.title)) || full[0] || inLang[0] || text.find(t => t.def || t.forced) || text[0];
  }
  async function plAutoSubs(i, v) {
    if (!v.isConnected || v._plSubsAuto) return;
    v._plSubsAuto = true;
    if (subCfg().auto === false) return;
    const info = v._deckInfo;
    const cpref = plCfg().subPref[plDir(v._plFile)];
    // Sidecar files first: a matching .srt you saved wins.
    let side = false;
    try { side = await subAuto(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:478', e); }
    if (cpref === 'off') { subSetTrack(i, -1); }
    // Turning subtitles off is remembered for the whole folder; say so, or
    // every later file there just seems to have lost its subtitles.
    const offNote = () => plOsd(v, 'Subtitles are off for this folder (your last choice) · V or CC turns them on');
    if (!info || !info.subs || !info.subs.some(s => s.text)) { if (cpref === 'off' && side) offNote(); return; }
    const pick = plSubChoice(v, info.subs.map(s => Object.assign({}, s)));
    const showEmb = !side && !!pick && cpref !== 'off';
    await plLoadEmbedded(i, pick ? pick.n : null, showEmb);
    if (showEmb && pick) plOsd(v, 'Subtitles: ' + plSubLabel(pick));
    else if (cpref === 'off' && (side || pick)) offNote();
  }
  function plSubRemember(v, t) {
    if (!v || !v._plFile) return;
    try {
      const sp = Object.assign({}, plCfg().subPref);
      if (t === 'off') sp[plDir(v._plFile)] = 'off';
      else if (t) {
        const info = v._deckInfo;
        const emb = t.key && /^emb:/.test(t.key) && info ? info.subs.find(s => 'emb:' + s.n === t.key) : null;
        sp[plDir(v._plFile)] = { lang: (emb && emb.lang) || t.lang || '', title: (emb && emb.title) || '' };
      }
      plSave({ subPref: sp });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:501', e); }
  }
  function plCycleSub(i) {
    const v = plVideo(i);
    const ts = subTracks(i);
    if (!ts.length) { subOpen(); return; }
    const cur = ts.findIndex(t => t.showing);
    const next = cur + 1 >= ts.length ? -1 : cur + 1;
    subSetTrack(i, next >= 0 ? ts[next].i : -1);
    plSubRemember(v, next >= 0 ? ts[next] : 'off');
    plOsd(v, next >= 0 ? 'Subtitles: ' + ts[next].label : 'Subtitles off');
  }
  // Delay: shift cues non-destructively from original timestamps (G / H / Shift+G, like VLC), persisted per file.
  const PL_SUB_DELAY_KEY = 'deck_sub_delay_v1';
  function plSubDelayKey(v) {
    try {
      const f = v && (v._plFile || (typeof activeSlot === 'number' && slots[activeSlot] && slots[activeSlot].url) || v.currentSrc || '');
      return String(f || '').replace(/[?#].*$/, '').toLowerCase();
    } catch (_) { return ''; }
  }
  function plSubDelayReadSaved(v) {
    const k = plSubDelayKey(v);
    if (!k) return 0;
    try {
      const map = JSON.parse(localStorage.getItem(PL_SUB_DELAY_KEY) || '{}') || {};
      const val = Number(map[k]);
      return Number.isFinite(val) ? Math.round(val * 1000) / 1000 : 0;
    } catch (_) { return 0; }
  }
  function plSubDelaySave(v, sec) {
    const k = plSubDelayKey(v);
    if (!k) return;
    try {
      const map = JSON.parse(localStorage.getItem(PL_SUB_DELAY_KEY) || '{}') || {};
      if (!sec) delete map[k];
      else map[k] = sec;
      const keys = Object.keys(map);
      if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(x => delete map[x]);
      localStorage.setItem(PL_SUB_DELAY_KEY, JSON.stringify(map));
    } catch (_) {}
  }
  function plSubDelayVideo(i) {
    const idx = i == null ? activeSlot : i;
    const pl = plVideo(idx);
    if (pl) return pl;
    try {
      const v = screens[idx] && screens[idx].querySelector('video.nv-main, video');
      const u = slots[idx] && slots[idx].url || '';
      if (v && (v._plFile || /^file:/i.test(u) || /\/lan\/stream\//i.test(u) || v.querySelector('track') || (v.textTracks && v.textTracks.length))) return v;
    } catch (_) {}
    return null;
  }
  function plSubDelayGet(v) {
    if (!v) return 0;
    if (v._plSubDelay == null) v._plSubDelay = plSubDelayReadSaved(v);
    return v._plSubDelay || 0;
  }
  function plShiftTrack(tt, totalDelay) {
    try {
      if (!tt || !tt.cues || !tt.cues.length) return false;
      for (let k = 0; k < tt.cues.length; k++) {
        const c = tt.cues[k];
        if (c._plOrigStart == null) c._plOrigStart = c.startTime;
        if (c._plOrigEnd == null) c._plOrigEnd = c.endTime;
        c.startTime = Math.max(0, c._plOrigStart + totalDelay);
        c.endTime = Math.max(c.startTime + 0.05, c._plOrigEnd + totalDelay);
      }
      return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:516', e); return false; }
  }
  function plSubApplyTrackDelay(v, el) {
    if (!v || !el || !el.track) return;
    const target = plSubDelayGet(v);
    if (el._plShift === target) return;
    if (plShiftTrack(el.track, target)) el._plShift = target;
  }
  function plSubTrackAdded(v, el) {
    if (!el || el._plDelayHooked) return;
    el._plDelayHooked = true;
    el._plShift = 0;
    const apply = () => {
      plSubApplyTrackDelay(v, el);
      try { plCueLines(el.track); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:523', e); }
    };
    el.addEventListener('load', apply);
    try {
      if (el.track) el.track.addEventListener('cuechange', () => plSubApplyTrackDelay(v, el));
    } catch (_) {}
    if (el.readyState === 2) apply();
  }
  function plSubDelayApplyAll(v) {
    if (!v) return;
    const target = plSubDelayGet(v);
    const seen = new Set();
    v.querySelectorAll('track').forEach((el) => {
      if (el.track) seen.add(el.track);
      if (el.readyState === 2 || (el.track && el.track.cues && el.track.cues.length)) plSubApplyTrackDelay(v, el);
    });
    try {
      if (v.textTracks) {
        for (let k = 0; k < v.textTracks.length; k++) {
          const tt = v.textTracks[k];
          if (tt && !seen.has(tt) && tt.cues && tt.cues.length) plShiftTrack(tt, target);
        }
      }
    } catch (_) {}
    try { if (typeof v._subPaint === 'function') v._subPaint(); } catch (_) {}
  }
  function plSubDelaySet(v, nextSec) {
    if (!v) return 0;
    const clamped = Math.max(-3600, Math.min(3600, Math.round((Number(nextSec) || 0) * 1000) / 1000));
    v._plSubDelay = Object.is(clamped, -0) ? 0 : clamped;
    plSubDelaySave(v, v._plSubDelay);
    plSubDelayApplyAll(v);
    const ms = Math.round(v._plSubDelay * 1000);
    plOsd(v, ms === 0 ? 'Subtitle delay reset (0 ms)' : ('Subtitle delay ' + (ms > 0 ? '+' : '') + ms + ' ms'));
    return v._plSubDelay;
  }
  function plSubDelay(v, delta) {
    if (!v) return 0;
    return plSubDelaySet(v, plSubDelayGet(v) + (Number(delta) || 0));
  }
  function plSubDelayReset(v) {
    return plSubDelaySet(v, 0);
  }
  function plCueLines(tt) {
    const up = plCfg().subUp || 0;
    if (!up) return;
    try { for (let k = 0; tt.cues && k < tt.cues.length; k++) { tt.cues[k].snapToLines = true; tt.cues[k].line = -1 - up; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:539', e); }
  }
  function plSubStyleApply() {
    const c = plCfg();
    let st = document.getElementById('plCueStyle');
    if (!st) { st = document.createElement('style'); st.id = 'plCueStyle'; document.head.appendChild(st); }
    const size = { s: '75%', m: '100%', l: '130%', xl: '165%' }[c.subSize] || '100%';
    st.textContent = '.nv-main::cue{font-size:' + size + ';' + (c.subBg === false ? 'background:transparent;text-shadow:0 0 3px #000,0 0 3px #000,0 1px 2px #000;' : 'background:rgba(0,0,0,.62);') + 'font-family:system-ui,"Segoe UI",sans-serif;line-height:1.25}';
  }
  function plSubStyle(patch) { plSave(patch); plSubStyleApply(); }

  // ——— next / previous file, auto-next, loop, prepare the next one ———
  async function plSiblings(v) {
    if (v._plSibs) return v._plSibs;
    try { const r = await window.deck.mediaSiblings(v._plFile); if (r && r.ok) { v._plSibs = r; return r; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:553', e); }
    return null;
  }
  function plQueueNeighbour(dir) {
    try {
      const k = ytQueueIndex + dir;
      if (ytQueue && ytQueue.length && ytQueueIndex >= 0 && k >= 0 && k < ytQueue.length) return k;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:560', e); }
    return -1;
  }
  async function plPeekTarget(v, dir) {
    if (!v) return null;
    try {
      if (window.DeckPlayQueue) {
        if (dir > 0 && typeof window.DeckPlayQueue.peekNext === 'function') {
          const nxt = window.DeckPlayQueue.peekNext();
          if (nxt && nxt.item && nxt.item.url) {
            return { url: nxt.item.url, label: nxt.item.label || plBase(nxt.item.url), source: 'queue' };
          }
        }
        if (dir < 0 && typeof window.DeckPlayQueue.getState === 'function') {
          const st = window.DeckPlayQueue.getState();
          if (st && Array.isArray(st.items) && st.index > 0 && st.items[st.index - 1]) {
            const it = st.items[st.index - 1];
            if (it.url) return { url: it.url, label: it.label || plBase(it.url), source: 'queue' };
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:peek-queue', e); }
    const sib = await plSiblings(v);
    if (!sib || sib.index < 0 || !Array.isArray(sib.files)) return null;
    let k = sib.index + dir;
    const loop = plCfg().loop === 'folder';
    if (k >= sib.files.length) { if (!loop) return null; k = 0; }
    if (k < 0) { if (!loop) return null; k = sib.files.length - 1; }
    const f = sib.files[k];
    if (!f) return null;
    const url = typeof pathToFileUrl === 'function' ? pathToFileUrl(f) : f;
    return { url, label: plBase(f), file: f, source: 'folder' };
  }
  function plResolveStepThumb(url) {
    if (!url) return '';
    const isReal = (s) => !!(s && /^(?:https?:|data:image\/(?!svg\+xml))/i.test(s));
    try {
      if (typeof deckLocalReal === 'function' && deckLocalReal(url)) {
        const cached = typeof deckLocalThumb === 'function' ? deckLocalThumb(url) : '';
        if (isReal(cached)) return cached;
      }
    } catch (_) {}
    try {
      const tip = typeof deckTipThumb === 'function' ? deckTipThumb(url) : '';
      if (isReal(tip)) return tip;
    } catch (_) {}
    try {
      const vi = typeof deckVinfoGet === 'function' ? deckVinfoGet(url) : null;
      if (vi && isReal(vi.thumb)) return vi.thumb;
    } catch (_) {}
    return '';
  }
  function plWireStepPreview(v, wrap, btn, dir) {
    if (!wrap || !btn) return;
    // Suppress plain text DeckTooltips ("Next file (N)" / "Previous file (Shift+N)")
    // so only the rich screenshot + filename preview card renders on hover.
    btn.removeAttribute('title');
    btn.setAttribute('data-orig-title', '');
    btn.setAttribute('data-tip', '');
    btn.setAttribute('aria-label', dir < 0 ? 'Previous file (Shift+N)' : 'Next file (N)');
    let tip = wrap.querySelector('.pl-step-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'pl-step-tip';
      tip.hidden = true;
      tip.innerHTML = '<div class="pl-step-th" hidden><img loading="lazy"></div><div class="pl-step-name"></div><div class="pl-step-sub"></div>';
      wrap.appendChild(tip);
    }
    const hide = () => {
      tip.hidden = true;
      tip.dataset.forDir = '';
      tip.dataset.forUrl = '';
    };
    const position = () => {
      const wr = wrap.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      const tw = tip.offsetWidth || 224;
      const center = (br.left - wr.left) + br.width / 2;
      const left = Math.max(8, Math.min(Math.max(8, wr.width - tw - 8), Math.round(center - tw / 2)));
      tip.style.left = left + 'px';
    };
    const show = async () => {
      const reqId = (tip._reqId = (tip._reqId || 0) + 1);
      const target = await plPeekTarget(v, dir);
      if (tip._reqId !== reqId || !btn.isConnected || (!btn.matches(':hover') && document.activeElement !== btn)) return;
      const thWrap = tip.querySelector('.pl-step-th');
      const img = thWrap.querySelector('img');
      const nameEl = tip.querySelector('.pl-step-name');
      const subEl = tip.querySelector('.pl-step-sub');
      if (!target) {
        thWrap.hidden = true;
        img.removeAttribute('src');
        nameEl.textContent = dir < 0 ? 'First file in folder' : 'Last file in folder';
        subEl.textContent = dir < 0 ? 'Previous · Shift+N' : 'Next · N';
        tip.dataset.forDir = String(dir);
        tip.dataset.forUrl = '';
        tip.hidden = false;
        position();
        return;
      }
      const label = target.label || plBase(target.url);
      btn.setAttribute('aria-label', (dir < 0 ? 'Previous: ' : 'Next: ') + label);
      nameEl.textContent = label;
      subEl.textContent = (dir < 0 ? 'Previous' : 'Next') + (target.source === 'queue' ? ' in Media queue' : '') + ' · ' + (dir < 0 ? 'Shift+N' : 'N');
      tip.dataset.forDir = String(dir);
      tip.dataset.forUrl = target.url;
      const src = plResolveStepThumb(target.url);
      if (src) {
        img.src = src;
        thWrap.hidden = false;
      } else {
        img.removeAttribute('src');
        thWrap.hidden = true;
      }
      tip.hidden = false;
      position();
      if (!src && window.deck && typeof window.deck.localThumb === 'function' && (typeof deckLocalReal !== 'function' || deckLocalReal(target.url))) {
        try {
          const r = await window.deck.localThumb(target.url);
          const data = r && r.ok && (r.data || r.dataUrl);
          if (data && tip._reqId === reqId && !tip.hidden && tip.dataset.forUrl === target.url) {
            if (typeof lmThumbPut === 'function') lmThumbPut(target.url, data);
            img.src = data;
            thWrap.hidden = false;
            position();
          }
        } catch (_) {}
      }
    };
    btn.addEventListener('pointerenter', () => { show(); });
    btn.addEventListener('pointerleave', hide);
    btn.addEventListener('focus', () => { show(); });
    btn.addEventListener('blur', hide);
    btn.addEventListener('click', hide);
    // Pre-warm neighbor metadata & screenshot thumbnail so hover is instant.
    setTimeout(() => {
      if (!v.isConnected) return;
      plPeekTarget(v, dir).then((t) => {
        if (!t || !t.url) return;
        btn.setAttribute('aria-label', (dir < 0 ? 'Previous: ' : 'Next: ') + (t.label || plBase(t.url)));
        if (typeof deckLocalThumb === 'function' && (typeof deckLocalReal !== 'function' || deckLocalReal(t.url))) {
          try { deckLocalThumb(t.url); } catch (_) {}
        }
      }).catch(() => {});
    }, 350);
  }
  async function plStep(i, dir, auto) {
    const v = plVideo(i);
    if (!v) return false;
    if (!auto && window.DeckPlayQueue) {
      if (dir > 0 && window.DeckPlayQueue.hasNext && window.DeckPlayQueue.hasNext()) { window.DeckPlayQueue.playNext(i); return true; }
      if (dir < 0 && window.DeckPlayQueue.playPrev && window.DeckPlayQueue.playPrev(i)) return true;
    }
    const sib = await plSiblings(v);
    if (!sib || sib.index < 0) return false;
    let k = sib.index + dir;
    const loop = plCfg().loop === 'folder';
    if (k >= sib.files.length) { if (!loop) { if (!auto) plOsd(v, 'Last file in this folder'); return false; } k = 0; }
    if (k < 0) { if (!auto) plOsd(v, 'First file in this folder'); return false; }
    const f = sib.files[k];
    try { deckOpenLocalPaths([f], i, { replace: true }); } catch (e) { return false; }
    return true;
  }
  async function plPrefetchNext(v) {
    if (!v.isConnected || !window.deck || !window.deck.playableStart) return;
    if (!pfOn('deck_pl_prefetch', true)) return;   // Memory panel ▸ Turn parts off
    let next = null;
    try {
      const nxt = window.DeckPlayQueue && typeof window.DeckPlayQueue.peekNext === 'function' ? window.DeckPlayQueue.peekNext() : null;
      const u = nxt && nxt.item && nxt.item.url;
      if (typeof u === 'string' && deckLocalReal(u)) next = u;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:585', e); }
    if (!next) { const sib = await plSiblings(v); if (sib && sib.index >= 0 && sib.files[sib.index + 1]) next = sib.files[sib.index + 1]; }
    if (!next) return;
    try { deckPreconvertLocal(next); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:588', e); }
  }
  function plOnEnded(v) {
    const i = plSlotOf(v);
    if (i < 0) return;
    const url = slots[i] && slots[i].url;
    const readyFolder = typeof PL !== 'undefined' && PL.rec && PL.rec.folder && PL.rec.ready && PL.rec.owner === slots[i];
    setTimeout(() => {
      try {
        if (!slots[i] || slots[i].url !== url) return;          // the queue already moved on
        if (typeof apTimers !== 'undefined' && apTimers[i]) return;
        if (window.DeckPlayQueue && window.DeckPlayQueue.autoplayOn && window.DeckPlayQueue.autoplayOn() && window.DeckPlayQueue.hasNext && window.DeckPlayQueue.hasNext()) return;
        if (plCfg().autoNext === false && plCfg().loop !== 'folder') return;
        plStep(i, 1, true).then((ok) => { if (ok) errorLine.textContent = 'Playing the next file in the folder.'; });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:606', e); }
    }, readyFolder ? 0 : 600);
  }

  // ——— picture: aspect, crop, zoom, adjustments ———
  const PL_ASPECTS = ['default', '16:9', '4:3', '21:9', '2.35:1', '1:1', '5:4', '16:10', 'fill'];
  const PL_CROPS = ['none', '16:9', '4:3', '21:9', '2.35:1', '1:1'];
  const plRatio = (s) => { const m = /^([\d.]+):([\d.]+)$/.exec(s || ''); return m ? +m[1] / +m[2] : null; };
  function plFit(W, H, ar) { return W / H > ar ? { w: H * ar, h: H } : { w: W, h: W / ar }; }
  function plGeom(v) {
    const g = v._plGeom || {};
    const wrap = v.closest('.nv-wrap');
    if (!wrap || !v.videoWidth) return;
    const W = v.clientWidth || wrap.clientWidth, H = v.clientHeight || wrap.clientHeight;
    if (!W || !H) return;
    const ar0 = v.videoWidth / v.videoHeight;
    const d0 = plFit(W, H, ar0);
    let sx = 1, sy = 1;
    if (g.aspect === 'fill') { sx = W / d0.w; sy = H / d0.h; }
    else if (plRatio(g.aspect)) { const d1 = plFit(W, H, plRatio(g.aspect)); sx = d1.w / d0.w; sy = d1.h / d0.h; }
    const arNow = ar0 * sx / sy;
    if (plRatio(g.crop)) {
      const r = plRatio(g.crop), dShown = { w: d0.w * sx, h: d0.h * sy };
      const d = plFit(W, H, r);
      const k = r > arNow ? d.w / dShown.w : d.h / dShown.h;
      sx *= k; sy *= k;
    }
    const z = g.zoom || 1;
    sx *= z; sy *= z;
    const tf = (sx !== 1 || sy !== 1) ? 'scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')' : '';
    v.style.transform = tf;
    v.classList.toggle('pl-geom', !!tf);
    const f = g.adj || {};
    const filt = [f.b != null && f.b !== 100 ? 'brightness(' + f.b + '%)' : '', f.c != null && f.c !== 100 ? 'contrast(' + f.c + '%)' : '', f.s != null && f.s !== 100 ? 'saturate(' + f.s + '%)' : '', f.h ? 'hue-rotate(' + f.h + 'deg)' : '', f.g != null && f.g !== 100 ? 'brightness(' + f.g + '%) contrast(' + (200 - f.g) + '%)' : ''].filter(Boolean).join(' ');
    v.style.filter = filt;
  }
  function plGeomSet(v, patch, osd) {
    v._plGeom = Object.assign({}, v._plGeom || {}, patch);
    plGeom(v);
    if (osd) plOsd(v, osd);
  }
  try { window.addEventListener('resize', () => document.querySelectorAll('.nv-main.pl-geom').forEach(plGeom)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:647', e); }
  function plCycle(list, cur) { const k = list.indexOf(cur || list[0]); return list[(k + 1) % list.length]; }

  // ——— volume up to 200 % (VLC's boost) ———
  function plVol(i, delta) {
    const st = deckSlotAudio(i);
    const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
    const base0 = sl ? parseInt(sl.value, 10) : ((slots[i] && typeof slots[i].volume === 'number') ? slots[i].volume : 100);
    const cur = base0 * (base0 >= 100 && st.boost > 1 ? st.boost : 1);
    const next = Math.max(0, Math.min(200, Math.round((cur + delta) / 5) * 5));
    const base = Math.min(100, next), boost = next > 100 ? next / 100 : 1;
    try { deckSaveSlotAudio(i, { boost }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:658', e); }
    try { if (slots[i] && slots[i].muted && delta > 0) toggleMute(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:659', e); }
    if (sl && parseInt(sl.value, 10) !== base) { sl.value = base; sl.dispatchEvent(new Event('input', { bubbles: true })); }
    try { deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:661', e); }
    const v = plVideo(i);
    if (v) plOsd(v, 'Volume ' + next + '%');
  }
  try {
    const __applyPl = deckApplySlotAudio;
    deckApplySlotAudio = function(i) {
      const r = __applyPl.apply(this, arguments);
      try {
        const st = deckPlaybackSlotAudio(i), nodes = deckAudioNodes[i];
        if (nodes && st.boost && st.boost > 1 && !effectiveMuted(i)) {
          let vol = Math.max(0, Math.min(100, (typeof st.vol === 'number') ? st.vol : 100)) / 100;
          try { vol = vol * deckFocusScale(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:673', e); }
          try { vol = vol * deckMasterVol(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:674', e); }
          nodes.gain.gain.setTargetAtTime(vol * vol * st.boost * st.boost, deckAC.currentTime, 0.03);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:677', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:680', e); }

  // ——— speed, jump to time, media info ———
  // The slot owns a local file's speed: per-file memory (50) saves it and the
  // file opens at that speed next time. defaultPlaybackRate keeps it across
  // source reloads (audio-track switch, codec fallback).
  function deckLocalSpeedRemember(v, r) {
    try {
      v.defaultPlaybackRate = r;
      const i = plSlotOf(v);
      if (i >= 0 && slots[i]) { slots[i].speed = r; imemCapture(i, true); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:691', e); }
  }
  function plSpeed(v, to) {
    const r = Math.max(0.25, Math.min(4, Math.round(to * 100) / 100));
    v.playbackRate = r;
    deckLocalSpeedRemember(v, r);
    plOsd(v, 'Speed ' + r + '×');
    const b = v.closest('.nv-wrap') && v.closest('.nv-wrap').querySelector('.pl-speed');
    if (b) b.textContent = r + '×';
  }
  // Local-player speed keys as rebindable shortcuts (Settings ▸ Keyboard
  // shortcuts): defaults match the old hardcoded + / - / = keys.
  try {
    const plWhen = () => typeof plActive === 'function' && !!plActive() && plCfg().vlcKeys !== false;
    const plSubWhen = () => plCfg().vlcKeys !== false && !!plSubDelayVideo(activeSlot);
    [
      { id: 'local-speed-up', label: 'Local player: speed up (+0.1)', def: 'shift+=', when: plWhen },
      { id: 'local-speed-down', label: 'Local player: speed down (-0.1)', def: '-', when: plWhen },
      { id: 'local-speed-reset', label: 'Local player: reset speed to 1x', def: '=', when: plWhen },
      { id: 'local-next-file', label: 'Local player: next file in folder', def: 'n', when: plWhen },
      { id: 'local-prev-file', label: 'Local player: previous file in folder', def: '', when: plWhen },
      { id: 'local-captions-cycle', label: 'Local player: cycle subtitle track', def: 'v', when: plWhen },
      { id: 'local-audio-cycle', label: 'Local player: cycle audio track (Shift+B)', def: 'shift+b', when: plWhen },
      { id: 'local-sub-delay-down', label: 'Local player: subtitle delay -0.05s', def: 'g', when: plSubWhen },
      { id: 'local-sub-delay-up', label: 'Local player: subtitle delay +0.05s', def: 'h', when: plSubWhen },
      { id: 'local-sub-delay-reset', label: 'Local player: reset subtitle delay (0s)', def: 'shift+g', when: plSubWhen },
      { id: 'local-aspect-cycle', label: 'Local player: cycle aspect ratio', def: 'a', when: plWhen },
      { id: 'local-crop-cycle', label: 'Local player: cycle crop (Shift+C)', def: 'shift+c', when: plWhen },
      { id: 'local-zoom-cycle', label: 'Local player: cycle zoom', def: 'z', when: plWhen },
      { id: 'local-frame-step', label: 'Local player: step one frame', def: 'e', when: plWhen }
    ].forEach(d => { if (typeof DECK_SC !== 'undefined' && DECK_SC.defs && !DECK_SC.defs.some(x => x.id === d.id)) DECK_SC.defs.push(d); });
    if (typeof deckRebuildShortcutIndex === 'function') deckRebuildShortcutIndex();
    try { deckRenderShortcutList(); } catch (_) {}
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:speed-defs', e); }
  function plParseTime(s) {
    const p = String(s || '').trim().split(':').map(x => parseFloat(x));
    if (!p.length || p.some(x => !isFinite(x))) return null;
    return p.reduce((acc, x) => acc * 60 + x, 0);
  }
  function plJump(v) {
    const bd = msModal('plJump', '<h2>Go to time</h2><form id="plJumpF" class="pl-jump"><input id="plJumpT" aria-label="Playback time" placeholder="h:mm:ss" autocomplete="off"><button class="primary" type="submit">Go</button></form>', 'ms-modal pl-jump-modal');
    const inp = bd.querySelector('#plJumpT');
    inp.value = fmtTime(v.currentTime || 0);
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    bd.querySelector('#plJumpF').addEventListener('submit', (e) => {
      e.preventDefault();
      const t = plParseTime(inp.value);
      if (t != null) { try { v.currentTime = Math.max(0, Math.min((v.duration || t) - 0.5, t)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('107-local-player:714', err); } plOsd(v, fmtTime(t)); }
      bd.remove();
    });
  }
  function plBytes(n) { if (!n) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let k = 0; while (n >= 1024 && k < 4) { n /= 1024; k++; } return n.toFixed(k > 1 ? 2 : 0) + ' ' + u[k]; }
  function plInfo(v) {
    const info = v._deckInfo;
    const esc = (s) => escHtml(String(s == null ? '' : s));
    const row = (k, val) => val ? '<div class="pl-i-r"><span>' + esc(k) + '</span><b>' + esc(val) + '</b></div>' : '';
    let h = '<div class="sub-head"><div><h2>Media information</h2><div class="sub-file"></div></div><button type="button" class="sub-x" id="plInfoX">×</button></div>';
    if (!info) h += '<div class="sub-empty">' + (v._plNoFfmpeg ? 'Install ffmpeg (ffmpeg.org) and restart Deck to read codec details.' : 'No details for this file.') + '</div>';
    else {
      const vi = info.video;
      h += '<section class="sub-sec"><div class="sub-sec-t">File</div>' + row('Path', info.file) + row('Size', plBytes(info.size)) + row('Length', fmtTime(info.duration)) + row('Container', info.formatLong || info.format) + row('Overall bitrate', info.bitrate ? Math.round(info.bitrate / 1000) + ' kb/s' : '') + row('Title', info.title) + '</section>';
      if (vi) h += '<section class="sub-sec"><div class="sub-sec-t">Video</div>' + row('Codec', vi.name + (vi.profile ? ' · ' + vi.profile : '')) + row('Resolution', vi.w + ' × ' + vi.h) + row('Frame rate', vi.fps ? vi.fps + ' fps' : '') + row('Color', [vi.bitDepth ? vi.bitDepth + '-bit' : '', vi.hdr, vi.pix].filter(Boolean).join(' · ')) + row('Shown as', v.videoWidth ? v.videoWidth + ' × ' + v.videoHeight + (v._plFixed ? ' (converted copy)' : '') : (v._plPendingSrc ? 'converting…' : '')) + row('Plays in Deck', vi.ok ? 'Directly' : 'After converting to H.264') + '</section>';
      if (info.audio.length) h += '<section class="sub-sec"><div class="sub-sec-t">Audio</div>' + info.audio.map(a => row('Track ' + (a.n + 1) + ((v._plTrack || 0) === a.n ? ' (playing)' : ''), [plAudioLabel(a), a.name, a.layout, a.rate ? (a.rate / 1000) + ' kHz' : '', a.bitrate ? Math.round(a.bitrate / 1000) + ' kb/s' : '', a.ok ? '' : 'converted to AAC for Deck'].filter(Boolean).join(' · '))).join('') + '</section>';
      if (info.subs.length) h += '<section class="sub-sec"><div class="sub-sec-t">Subtitles</div>' + info.subs.map(x => row('Track ' + (x.n + 1), [plSubLabel(x), x.name, x.def ? 'default' : '', x.text ? '' : 'picture-based'].filter(Boolean).join(' · '))).join('') + '</section>';
      if (info.chapters.length) h += '<section class="sub-sec"><div class="sub-sec-t">Chapters</div>' + info.chapters.slice(0, 60).map((c, k) => row(fmtTime(c.t), c.title || 'Chapter ' + (k + 1))).join('') + '</section>';
    }
    h += '<div class="actions"><button type="button" class="primary" id="plInfoOk">Close</button></div>';
    const bd = msModal('plInfo', h, 'ms-modal sub-modal pl-info');
    bd.querySelector('.sub-file').textContent = plBase(v._plFile);
    bd.querySelector('#plInfoOk').addEventListener('click', () => bd.remove());
    bd.querySelector('#plInfoX').addEventListener('click', () => bd.remove());
    return bd;
  }

  // ——— playback menu (⚙), prev / next, speed, time left ———
  function plMenu(v, anchor) {
    document.querySelectorAll('.pl-menu').forEach(old => { try { if (typeof old._plCleanup === 'function') old._plCleanup(); } catch (_) {} old.remove(); });
    const g = v._plGeom || {}, adj = g.adj || {};
    const i = plSlotOf(v);
    const st = i >= 0 ? deckSlotAudio(i) : {};
    const c = plCfg();
    const m = document.createElement('div');
    m.className = 'pl-menu';
    const names = { speed: 'Playback speed', aspect: 'Aspect ratio', crop: 'Crop', zoom: 'Zoom', loop: 'Loop playback', b: 'Brightness', c: 'Contrast', s: 'Saturation' };
    const sel = (id, opts, cur) => '<select aria-label="' + names[id] + '" data-k="' + id + '">' + opts.map(o => '<option value="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
    const rng = (k, min, max, val, unit) => '<input type="range" aria-label="' + names[k] + '" data-adj="' + k + '" min="' + min + '" max="' + max + '" value="' + val + '"><em>' + val + unit + '</em>';
    m.innerHTML =
      '<div class="pl-m-r"><span>Speed</span>' + sel('speed', [[0.25, '0.25×'], [0.5, '0.5×'], [0.75, '0.75×'], [1, 'Normal'], [1.25, '1.25×'], [1.5, '1.5×'], [1.75, '1.75×'], [2, '2×'], [3, '3×'], [4, '4×']], v.playbackRate) + '</div>' +
      '<div class="pl-m-r"><span>Aspect ratio</span>' + sel('aspect', PL_ASPECTS.map(a => [a, a === 'default' ? 'Default' : a === 'fill' ? 'Stretch to fill' : a]), g.aspect || 'default') + '</div>' +
      '<div class="pl-m-r"><span>Crop</span>' + sel('crop', PL_CROPS.map(a => [a, a === 'none' ? 'None' : a]), g.crop || 'none') + '</div>' +
      '<div class="pl-m-r"><span>Zoom</span>' + sel('zoom', [[1, '100%'], [1.1, '110%'], [1.25, '125%'], [1.5, '150%'], [2, '200%']], g.zoom || 1) + '</div>' +
      '<div class="pl-m-r"><span>Brightness</span>' + rng('b', 30, 200, adj.b == null ? 100 : adj.b, '%') + '</div>' +
      '<div class="pl-m-r"><span>Contrast</span>' + rng('c', 30, 200, adj.c == null ? 100 : adj.c, '%') + '</div>' +
      '<div class="pl-m-r"><span>Saturation</span>' + rng('s', 0, 250, adj.s == null ? 100 : adj.s, '%') + '</div>' +
      '<div class="pl-m-r"><span>Audio delay</span><span class="pl-m-step"><button type="button" title="Decrease audio delay by 50 milliseconds" data-ad="-50">−</button><b>' + (st.delayMs || 0) + ' ms</b><button type="button" title="Increase audio delay by 50 milliseconds" data-ad="50">+</button></span></div>' +
      '<div class="pl-m-r"><span>Subtitle delay</span><span class="pl-m-step"><button type="button" title="Show subtitles 0.1 seconds earlier" data-sd="-0.1">−</button><b>' + plSubDelayGet(v).toFixed(1) + ' s</b><button type="button" title="Show subtitles 0.1 seconds later" data-sd="0.1">+</button></span></div>' +
      '<div class="pl-m-r"><span>Loop</span>' + sel('loop', [['off', 'Off'], ['one', 'This file'], ['folder', 'Whole folder']], v.loop ? 'one' : c.loop === 'folder' ? 'folder' : 'off') + '</div>' +
      '<label class="pl-m-r"><span>Play the next file in the folder</span><input type="checkbox" data-k="autoNext"' + (c.autoNext !== false ? ' checked' : '') + '></label>' +
      '<div class="pl-m-btns"><button type="button" data-a="subs">Subtitles &amp; audio…</button><button type="button" data-a="info">Media info</button><button type="button" data-a="jump">Go to time…</button><button type="button" data-a="reset">Reset picture</button></div>' +
      '<div class="pl-m-keys">Keys: Space · ← → seek · ↑ ↓ volume · F fullscreen · N next · V subtitles · Shift+B audio · B marker · G / H sub delay · A aspect · Shift+C crop · Ctrl+I info</div>';
    const wrap = v.closest('.nv-wrap');
    wrap.appendChild(m);
    if(typeof deckControlsGroup==='function'){
      deckControlsGroup(m,'deckPlaybackPicture','Picture adjustments',[...m.querySelectorAll('.pl-m-r')].filter(row=>row.querySelector('[data-k=crop],[data-k=zoom],[data-adj]')).concat(m.querySelector('[data-a=reset]')));
      deckControlsGroup(m,'deckPlaybackBehavior','More playback controls',[...m.querySelectorAll(':scope > .pl-m-r')].filter(row=>row.querySelector('[data-k=loop],[data-k=autoNext],[data-sd]')).concat([...m.querySelectorAll('[data-a=info],[data-a=jump],.pl-m-keys')]));
    }
    const close = (e) => { if (!m.isConnected || (!m.contains(e.target) && e.target !== anchor)) { cleanup(); m.remove(); } };
    const cleanup = () => { document.removeEventListener('mousedown', close, true); };
    m._plCleanup = cleanup;
    setTimeout(() => { if (m.isConnected) document.addEventListener('mousedown', close, true); }, 0);
    m.addEventListener('click', (e) => e.stopPropagation());
    m.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (k === 'speed') plSpeed(v, +e.target.value);
      else if (k === 'aspect') plGeomSet(v, { aspect: e.target.value }, 'Aspect ' + e.target.value);
      else if (k === 'crop') plGeomSet(v, { crop: e.target.value }, 'Crop ' + e.target.value);
      else if (k === 'zoom') plGeomSet(v, { zoom: +e.target.value }, 'Zoom ' + Math.round(e.target.value * 100) + '%');
      else if (k === 'loop') { v.loop = e.target.value === 'one'; plSave({ loop: e.target.value === 'folder' ? 'folder' : 'off' }); plOsd(v, 'Loop: ' + e.target.selectedOptions[0].textContent); }
      else if (k === 'autoNext') plSave({ autoNext: e.target.checked });
    });
    m.addEventListener('input', (e) => {
      const k = e.target.dataset.adj;
      if (!k) return;
      const a = Object.assign({}, (v._plGeom && v._plGeom.adj) || {});
      a[k] = +e.target.value;
      e.target.nextElementSibling.textContent = e.target.value + '%';
      plGeomSet(v, { adj: a });
    });
    m.querySelectorAll('[data-ad]').forEach(b => b.addEventListener('click', () => {
      if (i < 0) return;
      const s = deckSlotAudio(i);
      const ms = Math.max(0, Math.min(500, (s.delayMs || 0) + (+b.dataset.ad)));
      try { deckSetSlotDelay(i, ms); } catch (e) { s.delayMs = ms; deckApplySlotAudio(i); }
      b.parentElement.querySelector('b').textContent = ms + ' ms';
      plOsd(v, 'Audio delay ' + ms + ' ms');
    }));
    m.querySelectorAll('[data-sd]').forEach(b => b.addEventListener('click', () => { plSubDelay(v, +b.dataset.sd); b.parentElement.querySelector('b').textContent = plSubDelayGet(v).toFixed(1) + ' s'; }));
    m.querySelector('.pl-m-btns').addEventListener('click', (e) => {
      const a = e.target.closest('button') && e.target.closest('button').dataset.a;
      if (!a) return;
      cleanup();
      m.remove();
      if (a === 'subs') { subOpen(i); }
      else if (a === 'info') plInfo(v);
      else if (a === 'jump') plJump(v);
      else if (a === 'reset') plGeomSet(v, { aspect: 'default', crop: 'none', zoom: 1, adj: {} }, 'Picture reset');
    });
    return m;
  }
  function plBarExtras(v) {
    const wrap = v.closest('.nv-wrap');
    const bar = wrap && wrap.querySelector('.nv-bar');
    if (!bar || bar.querySelector('.pl-gear')) return;
    const mk = (cls, html, title, fn, before) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.innerHTML = html; b.title = title;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
      bar.insertBefore(b, before || null);
      return b;
    };
    // ⏮ [−10] ▶ [+10] ⏭ — file stepping goes outside the ±10 s skip buttons.
    const play = bar.querySelector(':scope > button:not(.nv-skip)') || bar.firstElementChild;
    const first = bar.querySelector(':scope > .nv-skip-back') || play;
    const last = bar.querySelector(':scope > .nv-skip-fwd') || play;
    const prevBtn = mk('pl-prev', '⏮', '', () => { const i = plSlotOf(v); if (i >= 0) plStep(i, -1); }, first);
    const nextBtn = mk('pl-next', '⏭', '', () => { const i = plSlotOf(v); if (i >= 0) plStep(i, 1); }, last.nextSibling);
    plWireStepPreview(v, wrap, prevBtn, -1);
    plWireStepPreview(v, wrap, nextBtn, 1);
    const full = bar.querySelector('button[title="Fullscreen"]');
    mk('pl-speed', (v.playbackRate || 1) + '×', 'Speed (+ / - / =)', () => {
      const L = [0.5, 0.75, 1, 1.25, 1.5, 2];
      const k = L.indexOf(v.playbackRate);
      plSpeed(v, L[(k + 1) % L.length] || 1);
    }, full);
    mk('pl-gear', '⚙', 'Playback: speed, aspect, crop, picture, delays, loop, media info', (b) => plMenu(v, b), full);
    v.addEventListener('ratechange', () => { const b = bar.querySelector('.pl-speed'); if (b) b.textContent = (Math.round(v.playbackRate * 100) / 100) + '×'; });
    // Time left on click (like VLC).
    const te = bar.querySelector('.nv-time');
    if (te) {
      te.title = 'Click: time left';
      te.style.cursor = 'pointer';
      te.addEventListener('click', (e) => { e.stopPropagation(); v._plLeft = !v._plLeft; paintLeft(); });
      const paintLeft = () => { if (v._plLeft && v.duration && isFinite(v.duration)) te.textContent = '-' + fmtTime(Math.max(0, v.duration - v.currentTime)) + ' / ' + fmtTime(v.duration); };
      v.addEventListener('timeupdate', paintLeft);
    }
    v.addEventListener('ended', () => plOnEnded(v));
    v.addEventListener('loadedmetadata', () => plGeom(v));
    // Wheel = volume, double-click = fullscreen, click = pause (VLC / MPC).
    wrap.addEventListener('wheel', (e) => {
      if (e.shiftKey || e.ctrlKey || e.altKey || plCfg().vlcKeys === false) return;
      if (e.target.closest('.nv-bar, .pl-menu')) return;
      const i = plSlotOf(v);
      if (i < 0) return;
      e.preventDefault();
      plVol(i, e.deltaY < 0 ? 5 : -5);
    }, { passive: false });
    let clickT = 0;
    v.addEventListener('click', (e) => {
      if (plCfg().vlcKeys === false) return;
      const i = plSlotOf(v);
      if (i < 0) return;
      clearTimeout(clickT);
      clickT = setTimeout(() => { if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } else v.pause(); }, 230);
    });
    v.addEventListener('dblclick', (e) => {
      clearTimeout(clickT);
      e.stopPropagation();
      plFullscreen(v);
    });
  }
  function plFullscreen(v) {
    const wrap = v.closest('.nv-wrap');
    const target = wrap ? (wrap.closest('.screen-frame') || wrap) : null;
    try {
      // Same stacked-level reason as the nv-bar button: exit fully.
      if (document.fullscreenElement) {
        window.__deckFsExitedAt = Date.now();
        if (typeof deckExitFullscreen === 'function') deckExitFullscreen(); else document.exitFullscreen();
      } else if (target && target.requestFullscreen) {
        window.__deckFsAt = Date.now();
        target.requestFullscreen();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:873', e); }
  }

  // ——— VLC keys (only while a local file is in the active slot) ———
  function plFrame(v) {
    const fps = (v._deckInfo && v._deckInfo.video && v._deckInfo.video.fps) || 24;
    if (!v.paused) v.pause();
    try { v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 1 / fps); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:880', e); }
    plOsd(v, 'Next frame');
  }
  function plKey(e) {
    if (plCfg().vlcKeys === false) return false;
    const t = e.target, tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return false;
    // A focused timeline is a slider: its Arrow/Home/End keys move the
    // timeline instead of triggering the player's 10 s VLC jumps.
    if (t && t.closest && t.closest('.nv-progress') && /^(Arrow|Page|Home|End)/.test(e.key)) return false;
    if (document.querySelector('.modal-backdrop.open, .palette-backdrop.open, .sp-menu')) return false;
    if (t?.closest('button, summary, [role=button]') && (e.key === ' ' || e.key === 'Enter')) return false;
    const A = plActive();
    if (!A) return false;
    const { i, v } = A;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, sh = e.shiftKey, alt = e.altKey;
    const seek = (d) => { try { const target = Math.max(0, Math.min((v.duration || 1e9) - 0.2, v.currentTime + d)); if (typeof ptSeek === 'function') ptSeek(i, target, { label: 'Keyboard jump' }); else v.currentTime = target; } catch (err) { if (typeof deckWarn === 'function') deckWarn('107-local-player:893', err); } plOsd(v, (d > 0 ? '+' : '−') + fmtTime(Math.abs(d)) + '  ·  ' + fmtTime(v.currentTime)); };
    if (alt) return false;
    if (k === 'ArrowRight' && !ctrl) { seek(sh ? 3 : 10); return true; }
    if (k === 'ArrowLeft' && !ctrl) { seek(sh ? -3 : -10); return true; }
    if (k === 'ArrowRight' && ctrl && sh) { seek(60); return true; }
    if (k === 'ArrowLeft' && ctrl && sh) { seek(-60); return true; }
    if (k === 'ArrowUp' && !sh) { plVol(i, 5); return true; }
    if (k === 'ArrowDown' && !sh) { plVol(i, -5); return true; }
    if (ctrl && (k === 't' || k === 'T')) { plJump(v); return true; }
    if (ctrl && (k === 'i' || k === 'I')) { plInfo(v); return true; }
    if (ctrl) return false;
    switch (k) {
      case ' ': if (v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); plOsd(v, 'Play'); } else { v.pause(); plOsd(v, 'Pause'); } return true;
      case 'f': case 'F': if (sh || e.repeat || (window.__deckFsAt && Date.now() - window.__deckFsAt < 250)) return false; plFullscreen(v); return true;
      // Next/prev file, caption/audio cycling, subtitle delay, aspect, crop,
      // zoom and frame-step keys are rebindable DECK_SC actions (local-*),
      // handled by the capture layer before this handler runs. Only 'c'
      // stays here for the PL_IDS captions-toggle alias path.
      case 'c': plCycleSub(i); return true;
      // Speed keys (+ / - / =) are rebindable DECK_SC actions (local-speed-*),
      // handled by the capture layer before this handler runs.
      default: return false;
    }
  }
  // Registered on window in the capture phase; runs before the remappable
  // shortcut layer only for keys VLC owns, so Deck's own keys still work
  // everywhere else (YouTube / Twitch slots are untouched).
  window.addEventListener('keydown', (e) => {
    try { if (plKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); } } catch (err) { if (typeof deckWarn === 'function') deckWarn('107-local-player:932', err); }
  }, true);
  // Deck's remappable layer sees Space / F / C / N first (installed at boot):
  // with a local file active those act like VLC instead.
  try {
    const __runPl = deckRunAction;
    const PL_IDS = { 'play-pause': ' ', 'fullscreen': 'f', 'captions-toggle': 'c' };
    deckRunAction = function(id) {
      try {
        if ((id === 'local-sub-delay-down' || id === 'local-sub-delay-up' || id === 'local-sub-delay-reset') && plCfg().vlcKeys !== false) {
          const sv = plSubDelayVideo(activeSlot);
          if (sv) {
            if (id === 'local-sub-delay-down') plSubDelay(sv, -0.05);
            else if (id === 'local-sub-delay-up') plSubDelay(sv, 0.05);
            else if (id === 'local-sub-delay-reset') plSubDelayReset(sv);
            return true;
          }
        }
        if ((id === 'local-speed-up' || id === 'local-speed-down' || id === 'local-speed-reset' || id === 'local-next-file' || id === 'local-prev-file' || id === 'local-captions-cycle' || id === 'local-audio-cycle' || id === 'local-aspect-cycle' || id === 'local-crop-cycle' || id === 'local-zoom-cycle' || id === 'local-frame-step') && plCfg().vlcKeys !== false && plActive()) {
          const pa = plActive(), v = pa.v, i = pa.i;
          if (id === 'local-speed-up') plSpeed(v, (v.playbackRate || 1) + 0.1);
          else if (id === 'local-speed-down') plSpeed(v, (v.playbackRate || 1) - 0.1);
          else if (id === 'local-speed-reset') plSpeed(v, 1);
          else if (id === 'local-next-file') plStep(i, 1);
          else if (id === 'local-prev-file') plStep(i, -1);
          else if (id === 'local-captions-cycle') plCycleSub(i);
          else if (id === 'local-audio-cycle') { const at = subAudioTracks(i); if (at.length < 2) plOsd(v, 'Only one audio track'); else subAudioSet(i, at[(at.findIndex(x => x.on) + 1) % at.length].i); }
          else if (id === 'local-aspect-cycle') { const n = plCycle(PL_ASPECTS, (v._plGeom || {}).aspect); plGeomSet(v, { aspect: n }, 'Aspect ratio: ' + (n === 'default' ? 'Default' : n)); }
          else if (id === 'local-crop-cycle') { const n = plCycle(PL_CROPS, (v._plGeom || {}).crop); plGeomSet(v, { crop: n }, 'Crop: ' + (n === 'none' ? 'None' : n)); }
          else if (id === 'local-zoom-cycle') { const L = [1, 1.25, 1.5, 2]; const n = L[(L.indexOf((v._plGeom || {}).zoom || 1) + 1) % L.length]; plGeomSet(v, { zoom: n }, 'Zoom ' + Math.round(n * 100) + '%'); }
          else if (id === 'local-frame-step') plFrame(v);
          return true;
        }
        if (id === 'fullscreen' && plCfg().vlcKeys !== false && document.fullscreenElement) {
          window.__deckFsExitedAt = Date.now();
          try { if (typeof deckExitFullscreen === 'function') deckExitFullscreen(); else document.exitFullscreen(); } catch (err) { try { document.exitFullscreen(); } catch (_) { if (typeof deckWarn === 'function') deckWarn('107-local-player:945', _); } }
          return true;
        }
        if (id === 'fullscreen' && window.__deckFsAt && Date.now() - window.__deckFsAt < 250) return true;
        if (PL_IDS[id] && plCfg().vlcKeys !== false && plActive() && plKey({ key: PL_IDS[id], target: document.body })) return true;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:949', e); }
      return __runPl.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:952', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Media information (local file)', run: () => { const A = plActive(); if (A) plInfo(A.v); else errorLine.textContent = 'Play a local file first.'; }, hay: 'codec info vlc media information ffprobe' },
      { label: 'Go to time… (local file)', run: () => { const A = plActive(); if (A) plJump(A.v); else errorLine.textContent = 'Go to time works on local files — slot ' + (activeSlot + 1) + ' is not one.'; }, hay: 'jump seek time ctrl+t' },
      { label: 'Next file in folder', run: () => plStep(activeSlot, 1), hay: 'next episode folder' },
      { label: 'Previous file in folder', run: () => plStep(activeSlot, -1), hay: 'previous episode folder' },
      { label: 'Clear converted copies (free disk space)', run: async () => { try { const r = await window.deck.playableCache('clear'); errorLine.textContent = 'Converted copies cleared (' + r.files + ' kept while in use).'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:959', e); } }, hay: 'cache disk ac3 dts converted' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:961', e); }
  try { plSubStyleApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:962', e); }
  try { if (window.deck && window.deck.onOpenLocalFiles) window.deck.onOpenLocalFiles((d) => { if (d && d.paths && d.paths.length) deckOpenLocalPaths(d.paths, activeSlot); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:963', e); }
  try {
    Object.assign(window.__deck25, {
      plInfo: (i) => { const v = plVideo(i == null ? activeSlot : i); return v ? { file: v._plFile, info: v._deckInfo || null, fixed: !!v._plFixed, bridge: !!v._plBridge, track: v._plTrack || 0, pending: !!v._plPendingSrc, src: v.currentSrc, decoded: v.webkitAudioDecodedByteCount || 0, bridgeT: v._plBridge ? v._plBridge.base + v._plBridge.a.currentTime : null, bridgeDecoded: v._plBridge ? v._plBridge.a.webkitAudioDecodedByteCount : null, t: v.currentTime, w: v.videoWidth, delay: v._plSubDelay || 0, transform: v.style.transform, filter: v.style.filter } : null; },
      plKey: (key, mods) => { const e = new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, mods || {})); document.body.dispatchEvent(e); return e.defaultPrevented; },
      plCfg: () => plCfg(), plCfgSet: (o) => plSave(o),
      plAudioSet: (i, n) => { const v = plVideo(i); return v ? plAudioSet(v, n) : false; },
      plStep: (i, d) => plStep(i, d),
      plStepDbg: async (i) => { const v = plVideo(i); if (!v) return 'no video'; const sib = await plSiblings(v); return { q: plQueueNeighbour(1), qlen: ytQueue.length, qi: ytQueueIndex, sib: sib && sib.index, n: sib && sib.files.length, file: v._plFile }; },
      plMenu: (i) => { const v = plVideo(i == null ? activeSlot : i); return !!(v && plMenu(v, null)); },
      plInfoOpen: (i) => { const v = plVideo(i == null ? activeSlot : i); return !!(v && plInfo(v)); },
      plVolState: (i) => { const st = deckSlotAudio(i); return { vol: st.vol, boost: st.boost || 1 }; },
      preconvertLocal: (u) => deckPreconvertLocal(u),
      playableBgJobs: () => Array.from(PL_BG_JOBS.values()).map(j => Object.assign({}, j))
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('107-local-player:976', e); }
