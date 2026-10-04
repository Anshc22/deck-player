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
  //     V / B cycle subtitle / audio track, G / H subtitle delay, A aspect,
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
    try { const n = new Intl.DisplayNames(['en'], { type: 'language' }).of(c); if (n && n !== 'root' && n.toLowerCase() !== c) return n; } catch (e) {}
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
    } catch (e) {}
  }

  // ——— conversion status chip ———
  function plChip(v, state, pct, why, eta) {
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
    else if (v._plBlocked) t.textContent = 'Converting ' + (why || 'this file') + ' so it can play… ' + (pct || 0) + '%' + etaTxt;
    else t.textContent = 'Playing ' + (why || 'the sound') + ' through ffmpeg · preparing a smooth copy ' + (pct || 0) + '%' + etaTxt;
    c.title = 'Chromium can\'t decode ' + (why || 'part of this file') + ' (VLC ships its own decoders). Deck converts only that part with ffmpeg and keeps the copy for next time.';
    c.querySelector('.pl-fix-bar i').style.width = (state === 'done' ? 100 : (pct || 0)) + '%';
    if (state === 'done') setTimeout(() => { try { c.remove(); } catch (e) {} }, 4000);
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

  // ——— loading a local file ———
  function plSetSrc(v, pv, url, keep) {
    const had = !!v.currentSrc;
    const t = keep ? v.currentTime : 0, rate = v.playbackRate, wasPaused = keep ? v.paused : false;
    v.src = url;
    if (pv) pv.src = url;
    if (keep && had) {
      v.addEventListener('loadedmetadata', () => {
        try { v.currentTime = t; v.playbackRate = rate; } catch (e) {}
        if (!wasPaused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      }, { once: true });
      if (wasPaused) return;
    }
    const p = v.play(); if (p && p.catch) p.catch(() => {});
  }
  async function deckPlayableLoad(v, pv, parsed, reg, wrap) {
    const file = parsed.file;
    v._plFile = file;
    let info = null;
    try { info = window.deck && window.deck.mediaProbe ? await window.deck.mediaProbe(file) : null; } catch (e) {}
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
    v.addEventListener('loadedmetadata', () => { try { plApplyAudioTrack(v); } catch (e) {} }, { once: true });
    if (!plan.need) { plSetSrc(v, pv, reg.url); plAfterLoad(v, info); return; }
    if (info.ready) { v._plFixed = true; plSetSrc(v, pv, info.ready); plAfterLoad(v, info); return; }
    v._plBlocked = !!(plan.video || plan.container || info.audioOnly && plan.firstAudioBad);
    try { window.deck.playableStart({ target: file, prio: 0 }); } catch (e) {}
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
  // Conversion progress from main (one listener for every player).
  try {
    if (window.deck && window.deck.onPlayableProgress) window.deck.onPlayableProgress((d) => {
      document.querySelectorAll('.nv-main').forEach((v) => {
        if (!v._plFile || v._plFile !== d.file) return;
        const why = v._deckInfo && v._deckInfo.plan ? v._deckInfo.plan.why : '';
        if (d.state === 'done' && d.url) {
          if (v._plFixed) return;
          if (!!d.video !== !!(v._plForceVideo || (v._deckInfo && v._deckInfo.plan && v._deckInfo.plan.video))) return;
          v._plFixed = true;
          plBridgeStop(v);
          plWait(v, false);
          const pv = v.closest('.nv-wrap') && v.closest('.nv-wrap').querySelector('.nv-hidden-pv');
          plSetSrc(v, pv, d.url, !v._plPendingSrc);
          v._plPendingSrc = false;
          v.addEventListener('loadedmetadata', () => { try { plApplyAudioTrack(v); } catch (e) {} }, { once: true });
          plChip(v, 'done', 100, why);
        } else if (d.state === 'cancelled') {
          plChip(v, 'hide');
        } else if (d.state === 'error') {
          plChip(v, 'error', 0, d.error === 'no-ffmpeg' ? 'ffmpeg is not installed' : d.error);
          if (v._plPendingSrc) plWait(v, true, 'This file could not be converted');
        } else {
          plChip(v, d.state, d.pct, why, d.eta);
          if (v._plPendingSrc) plWait(v, true, 'Converting ' + (why || 'this file') + '… ' + (d.pct || 0) + '%');
        }
      });
    });
  } catch (e) {}
  // Video that turns out undecodable anyway (e.g. HEVC without a hardware
  // decoder): convert the picture too.
  function plVideoFallback(v) {
    if (!v._plFile || v._plForceVideo || !window.deck || !window.deck.playableStart) return false;
    v._plForceVideo = true; v._plFixed = false; v._plBlocked = true; v._plPendingSrc = true;
    plBridgeStop(v);
    plWait(v, true, 'Converting the picture so it can play…');
    plChip(v, 'running', 0, 'the video');
    window.deck.playableStart({ target: v._plFile, prio: 0, forceVideo: true });
    return true;
  }
  function plAfterLoad(v, info) {
    const i = plSlotOf(v);
    v.addEventListener('error', () => {
      const code = v.error && v.error.code;
      if ((code === 3 || code === 4) && !v._plFixed && v._deckInfo && v._deckInfo.video) plVideoFallback(v);
    });
    // Picture missing while sound plays (codec decoded as audio-only).
    v.addEventListener('loadeddata', () => {
      setTimeout(() => {
        try { if (v._deckInfo && v._deckInfo.video && !v.videoWidth && !v._plFixed && v.isConnected) plVideoFallback(v); } catch (e) {}
      }, 1500);
    }, { once: true });
    if (info && info.chapters && info.chapters.length > 1) {
      try { dmSetChapters(v, info.chapters.map(c => ({ t: c.t, title: c.title || ('Chapter ' + (info.chapters.indexOf(c) + 1)) }))); } catch (e) {}
    }
    try { plSubStyleApply(); } catch (e) {}
    if (i >= 0) setTimeout(() => { plAutoSubs(i, v); }, 50);
    setTimeout(() => plPrefetchNext(v), 4000);
    try { plBarExtras(v); } catch (e) {}
  }

  // ——— sound while the copy is made: a synced <audio> on the same mixer ———
  function plBridgeStop(v) {
    const b = v._plBridge;
    if (!b) return;
    v._plBridge = null;
    try { clearInterval(b.timer); } catch (e) {}
    try { b.off(); } catch (e) {}
    try { b.a.pause(); b.a.removeAttribute('src'); b.a.load(); } catch (e) {}
    try { if (b.node) b.node.disconnect(); } catch (e) {}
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
      pause: () => { try { a.pause(); } catch (e) {} },
      seeking: () => { clearTimeout(seekT); seekT = setTimeout(restart, 120); },
      ratechange: () => { try { a.playbackRate = v.playbackRate || 1; } catch (e) {} },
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
      } catch (e) {}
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
      try { b.node = deckAC.createMediaElementSource(b.a); b.node.connect(nodes.delay); b.a.volume = 1; return; } catch (e) {}
    }
    plBridgeVol(v);
    if (tries < 20) setTimeout(() => plBridgeWire(v, tries + 1), 300);
  }
  function plBridgeVol(v) {
    const b = v._plBridge;
    if (!b || b.node) return;
    try { const i = plSlotOf(v); b.a.volume = (i >= 0 && effectiveMuted(i)) || v.muted ? 0 : Math.min(1, v.volume); } catch (e) {}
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
      try { for (let j = 0; v.audioTracks && j < v.audioTracks.length; j++) v.audioTracks[j].enabled = false; } catch (e) {}
      if (!v._plBridge || v._plBridge.n !== n) plBridge(v, n);
      return;
    }
    plBridgeStop(v);
    try { if (v.audioTracks && v.audioTracks.length > k) for (let j = 0; j < v.audioTracks.length; j++) v.audioTracks[j].enabled = (j === k); } catch (e) {}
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
    } catch (e) {}
    if (!a.ok && !v._plFixed && window.deck && window.deck.playableStart) { try { window.deck.playableStart({ target: v._plFile, prio: 0 }); } catch (e) {} }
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
  } catch (e) {}

  // ——— subtitles: embedded tracks load on their own ———
  async function plLoadEmbedded(i, n, show) {
    const v = plVideo(i);
    if (!v || !window.deck || !window.deck.subsEmbeddedAll) return false;
    v._plSubsLoading = true;
    let r = null;
    try { r = await window.deck.subsEmbeddedAll(v._plFile); } catch (e) {}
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
    try { if (v._subPaint) v._subPaint(); } catch (e) {}
    return ok;
  }
  // Pick what shows by default: what you chose last time in this folder,
  // else a forced / default-flagged track in your language, else any track
  // in your language (Settings ▸ Subtitles language), else the first one.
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
    try { side = await subAuto(i); } catch (e) {}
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
    } catch (e) {}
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
  // Delay: shift cues in place (G / H, like VLC). New tracks pick it up.
  function plSubDelayGet(v) { return (v && v._plSubDelay) || 0; }
  function plShiftTrack(tt, d) {
    try { for (let k = 0; tt.cues && k < tt.cues.length; k++) { const c = tt.cues[k]; c.startTime = Math.max(0, c.startTime + d); c.endTime = Math.max(0.05, c.endTime + d); } } catch (e) {}
  }
  function plSubTrackAdded(v, el) {
    el._plShift = 0;
    el.addEventListener('load', () => {
      const d = (v._plSubDelay || 0) - (el._plShift || 0);
      if (d) { plShiftTrack(el.track, d); el._plShift = v._plSubDelay; }
      try { plCueLines(el.track); } catch (e) {}
    });
  }
  function plSubDelay(v, delta) {
    if (!v) return;
    v._plSubDelay = Math.round(((v._plSubDelay || 0) + delta) * 1000) / 1000;
    v.querySelectorAll('track').forEach((el) => {
      if (el.readyState !== 2) return;
      const d = v._plSubDelay - (el._plShift || 0);
      if (d) { plShiftTrack(el.track, d); el._plShift = v._plSubDelay; }
    });
    plOsd(v, 'Subtitle delay ' + (v._plSubDelay > 0 ? '+' : '') + Math.round(v._plSubDelay * 1000) + ' ms');
  }
  function plCueLines(tt) {
    const up = plCfg().subUp || 0;
    if (!up) return;
    try { for (let k = 0; tt.cues && k < tt.cues.length; k++) { tt.cues[k].snapToLines = true; tt.cues[k].line = -1 - up; } } catch (e) {}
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
    try { const r = await window.deck.mediaSiblings(v._plFile); if (r && r.ok) { v._plSibs = r; return r; } } catch (e) {}
    return null;
  }
  function plQueueNeighbour(dir) {
    try {
      const k = ytQueueIndex + dir;
      if (ytQueue && ytQueue.length && ytQueueIndex >= 0 && k >= 0 && k < ytQueue.length) return k;
    } catch (e) {}
    return -1;
  }
  async function plStep(i, dir, auto) {
    const v = plVideo(i);
    if (!v) return false;
    const qk = plQueueNeighbour(dir);
    if (qk >= 0 && !auto) { playQueueIndex(qk); return true; }
    const sib = await plSiblings(v);
    if (!sib || sib.index < 0) return false;
    let k = sib.index + dir;
    const loop = plCfg().loop === 'folder';
    if (k >= sib.files.length) { if (!loop) { if (!auto) plOsd(v, 'Last file in this folder'); return false; } k = 0; }
    if (k < 0) { if (!auto) plOsd(v, 'First file in this folder'); return false; }
    const f = sib.files[k];
    try { deckOpenLocalPaths([f], i); } catch (e) { return false; }
    return true;
  }
  async function plPrefetchNext(v) {
    if (!v.isConnected || !window.deck || !window.deck.playableStart) return;
    if (!pfOn('deck_pl_prefetch', true)) return;   // Memory panel ▸ Turn parts off
    let next = null;
    try {
      const qk = plQueueNeighbour(1);
      if (qk >= 0) { const u = ytQueue[qk] && (ytQueue[qk].url || ytQueue[qk]); if (typeof u === 'string' && deckLocalReal(u)) next = u; }
    } catch (e) {}
    if (!next) { const sib = await plSiblings(v); if (sib && sib.index >= 0 && sib.files[sib.index + 1]) next = sib.files[sib.index + 1]; }
    if (!next) return;
    try { window.deck.playableStart({ target: next, prio: 1 }); } catch (e) {}
  }
  function plOnEnded(v) {
    const i = plSlotOf(v);
    if (i < 0) return;
    const url = slots[i] && slots[i].url;
    setTimeout(() => {
      try {
        if (!slots[i] || slots[i].url !== url) return;          // the queue already moved on
        if (plCfg().autoNext === false && plCfg().loop !== 'folder') return;
        plStep(i, 1, true).then((ok) => { if (ok) errorLine.textContent = 'Playing the next file in the folder.'; });
      } catch (e) {}
    }, 600);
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
  try { window.addEventListener('resize', () => document.querySelectorAll('.nv-main.pl-geom').forEach(plGeom)); } catch (e) {}
  function plCycle(list, cur) { const k = list.indexOf(cur || list[0]); return list[(k + 1) % list.length]; }

  // ——— volume up to 200 % (VLC's boost) ———
  function plVol(i, delta) {
    const st = deckSlotAudio(i);
    const sl = document.querySelector('.vol-slider[data-slot="' + i + '"]');
    const base0 = sl ? parseInt(sl.value, 10) : ((slots[i] && typeof slots[i].volume === 'number') ? slots[i].volume : 100);
    const cur = base0 * (base0 >= 100 && st.boost > 1 ? st.boost : 1);
    const next = Math.max(0, Math.min(200, Math.round((cur + delta) / 5) * 5));
    const base = Math.min(100, next), boost = next > 100 ? next / 100 : 1;
    try { deckSaveSlotAudio(i, { boost }); } catch (e) {}
    try { if (slots[i] && slots[i].muted && delta > 0) toggleMute(i); } catch (e) {}
    if (sl && parseInt(sl.value, 10) !== base) { sl.value = base; sl.dispatchEvent(new Event('input', { bubbles: true })); }
    try { deckApplySlotAudio(i); } catch (e) {}
    const v = plVideo(i);
    if (v) plOsd(v, 'Volume ' + next + '%');
  }
  try {
    const __applyPl = deckApplySlotAudio;
    deckApplySlotAudio = function(i) {
      const r = __applyPl.apply(this, arguments);
      try {
        const st = deckSlotAudio(i), nodes = deckAudioNodes[i];
        if (nodes && st.boost && st.boost > 1 && !effectiveMuted(i)) {
          let vol = Math.max(0, Math.min(100, (typeof st.vol === 'number') ? st.vol : 100)) / 100;
          try { vol = vol * deckFocusScale(i); } catch (e) {}
          try { vol = vol * deckMasterVol(); } catch (e) {}
          nodes.gain.gain.setTargetAtTime(vol * vol * st.boost * st.boost, deckAC.currentTime, 0.03);
        }
      } catch (e) {}
      return r;
    };
  } catch (e) {}

  // ——— speed, jump to time, media info ———
  function plSpeed(v, to) {
    const r = Math.max(0.25, Math.min(4, Math.round(to * 100) / 100));
    v.playbackRate = r;
    plOsd(v, 'Speed ' + r + '×');
    const b = v.closest('.nv-wrap') && v.closest('.nv-wrap').querySelector('.pl-speed');
    if (b) b.textContent = r + '×';
  }
  function plParseTime(s) {
    const p = String(s || '').trim().split(':').map(x => parseFloat(x));
    if (!p.length || p.some(x => !isFinite(x))) return null;
    return p.reduce((acc, x) => acc * 60 + x, 0);
  }
  function plJump(v) {
    const bd = msModal('plJump', '<h2>Go to time</h2><form id="plJumpF" class="pl-jump"><input id="plJumpT" placeholder="h:mm:ss" autocomplete="off"><button class="primary" type="submit">Go</button></form>', 'ms-modal pl-jump-modal');
    const inp = bd.querySelector('#plJumpT');
    inp.value = fmtTime(v.currentTime || 0);
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    bd.querySelector('#plJumpF').addEventListener('submit', (e) => {
      e.preventDefault();
      const t = plParseTime(inp.value);
      if (t != null) { try { v.currentTime = Math.max(0, Math.min((v.duration || t) - 0.5, t)); } catch (err) {} plOsd(v, fmtTime(t)); }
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
    document.querySelectorAll('.pl-menu').forEach(m => m.remove());
    const g = v._plGeom || {}, adj = g.adj || {};
    const i = plSlotOf(v);
    const st = i >= 0 ? deckSlotAudio(i) : {};
    const c = plCfg();
    const m = document.createElement('div');
    m.className = 'pl-menu';
    const sel = (id, opts, cur) => '<select data-k="' + id + '">' + opts.map(o => '<option value="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
    const rng = (k, min, max, val, unit) => '<input type="range" data-adj="' + k + '" min="' + min + '" max="' + max + '" value="' + val + '"><em>' + val + unit + '</em>';
    m.innerHTML =
      '<div class="pl-m-r"><span>Speed</span>' + sel('speed', [[0.25, '0.25×'], [0.5, '0.5×'], [0.75, '0.75×'], [1, 'Normal'], [1.25, '1.25×'], [1.5, '1.5×'], [1.75, '1.75×'], [2, '2×'], [3, '3×'], [4, '4×']], v.playbackRate) + '</div>' +
      '<div class="pl-m-r"><span>Aspect ratio</span>' + sel('aspect', PL_ASPECTS.map(a => [a, a === 'default' ? 'Default' : a === 'fill' ? 'Stretch to fill' : a]), g.aspect || 'default') + '</div>' +
      '<div class="pl-m-r"><span>Crop</span>' + sel('crop', PL_CROPS.map(a => [a, a === 'none' ? 'None' : a]), g.crop || 'none') + '</div>' +
      '<div class="pl-m-r"><span>Zoom</span>' + sel('zoom', [[1, '100%'], [1.1, '110%'], [1.25, '125%'], [1.5, '150%'], [2, '200%']], g.zoom || 1) + '</div>' +
      '<div class="pl-m-r"><span>Brightness</span>' + rng('b', 30, 200, adj.b == null ? 100 : adj.b, '%') + '</div>' +
      '<div class="pl-m-r"><span>Contrast</span>' + rng('c', 30, 200, adj.c == null ? 100 : adj.c, '%') + '</div>' +
      '<div class="pl-m-r"><span>Saturation</span>' + rng('s', 0, 250, adj.s == null ? 100 : adj.s, '%') + '</div>' +
      '<div class="pl-m-r"><span>Audio delay</span><span class="pl-m-step"><button type="button" data-ad="-50">−</button><b>' + (st.delayMs || 0) + ' ms</b><button type="button" data-ad="50">+</button></span></div>' +
      '<div class="pl-m-r"><span>Subtitle delay</span><span class="pl-m-step"><button type="button" data-sd="-0.1">−</button><b>' + plSubDelayGet(v).toFixed(1) + ' s</b><button type="button" data-sd="0.1">+</button></span></div>' +
      '<div class="pl-m-r"><span>Loop</span>' + sel('loop', [['off', 'Off'], ['one', 'This file'], ['folder', 'Whole folder']], v.loop ? 'one' : c.loop === 'folder' ? 'folder' : 'off') + '</div>' +
      '<label class="pl-m-r"><span>Play the next file in the folder</span><input type="checkbox" data-k="autoNext"' + (c.autoNext !== false ? ' checked' : '') + '></label>' +
      '<div class="pl-m-btns"><button type="button" data-a="subs">Subtitles &amp; audio…</button><button type="button" data-a="info">Media info</button><button type="button" data-a="jump">Go to time…</button><button type="button" data-a="reset">Reset picture</button></div>' +
      '<div class="pl-m-keys">Keys: Space · ← → seek · ↑ ↓ volume · F fullscreen · N next · V / B tracks · G / H sub delay · A aspect · C crop · Ctrl+I info</div>';
    const wrap = v.closest('.nv-wrap');
    wrap.appendChild(m);
    const close = (e) => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); document.removeEventListener('mousedown', close, true); } };
    setTimeout(() => document.addEventListener('mousedown', close, true), 0);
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
      m.remove();
      if (a === 'subs') { if (i >= 0) setActiveSlot(i); subOpen(); }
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
    const play = bar.firstElementChild;
    mk('pl-prev', '⏮', 'Previous file (Shift+N)', () => { const i = plSlotOf(v); if (i >= 0) plStep(i, -1); }, play);
    mk('pl-next', '⏭', 'Next file (N)', () => { const i = plSlotOf(v); if (i >= 0) plStep(i, 1); }, play.nextSibling);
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
      if (i < 0 || i !== activeSlot) return;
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
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (wrap && wrap.requestFullscreen) wrap.requestFullscreen();
    } catch (e) {}
  }

  // ——— VLC keys (only while a local file is in the active slot) ———
  function plFrame(v) {
    const fps = (v._deckInfo && v._deckInfo.video && v._deckInfo.video.fps) || 24;
    if (!v.paused) v.pause();
    try { v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 1 / fps); } catch (e) {}
    plOsd(v, 'Next frame');
  }
  function plKey(e) {
    if (plCfg().vlcKeys === false) return false;
    const t = e.target, tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return false;
    if (document.querySelector('.modal-backdrop.open')) return false;
    const A = plActive();
    if (!A) return false;
    const { i, v } = A;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, sh = e.shiftKey, alt = e.altKey;
    const seek = (d) => { try { v.currentTime = Math.max(0, Math.min((v.duration || 1e9) - 0.2, v.currentTime + d)); } catch (err) {} plOsd(v, (d > 0 ? '+' : '−') + fmtTime(Math.abs(d)) + '  ·  ' + fmtTime(v.currentTime)); };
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
      case 'f': case 'F': if (sh) return false; plFullscreen(v); return true;
      case 'n': plStep(i, 1); return true;
      case 'N': plStep(i, -1); return true;
      case 'v': case 'V': plCycleSub(i); return true;
      case 'b': case 'B': {
        const at = subAudioTracks(i);
        if (at.length < 2) { plOsd(v, 'Only one audio track'); return true; }
        subAudioSet(i, at[(at.findIndex(x => x.on) + 1) % at.length].i); return true;
      }
      case 'g': case 'G': plSubDelay(v, -0.05); return true;
      case 'h': case 'H': plSubDelay(v, 0.05); return true;
      case 'a': case 'A': { const n = plCycle(PL_ASPECTS, (v._plGeom || {}).aspect); plGeomSet(v, { aspect: n }, 'Aspect ratio: ' + (n === 'default' ? 'Default' : n)); return true; }
      case 'c': case 'C': { const n = plCycle(PL_CROPS, (v._plGeom || {}).crop); plGeomSet(v, { crop: n }, 'Crop: ' + (n === 'none' ? 'None' : n)); return true; }
      case 'z': case 'Z': { const L = [1, 1.25, 1.5, 2]; const n = L[(L.indexOf((v._plGeom || {}).zoom || 1) + 1) % L.length]; plGeomSet(v, { zoom: n }, 'Zoom ' + Math.round(n * 100) + '%'); return true; }
      case 'e': case 'E': plFrame(v); return true;
      case '+': plSpeed(v, (v.playbackRate || 1) + 0.1); return true;
      case '-': plSpeed(v, (v.playbackRate || 1) - 0.1); return true;
      case '=': plSpeed(v, 1); return true;
      default: return false;
    }
  }
  // Registered on window in the capture phase; runs before the remappable
  // shortcut layer only for keys VLC owns, so Deck's own keys still work
  // everywhere else (YouTube / Twitch slots are untouched).
  window.addEventListener('keydown', (e) => {
    try { if (plKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); } } catch (err) {}
  }, true);
  // Deck's remappable layer sees Space / F / B / C / N first (installed at boot):
  // with a local file active those act like VLC instead.
  try {
    const __runPl = deckRunAction;
    const PL_IDS = { 'play-pause': ' ', 'focus': 'f', 'rec-marker': 'b', 'clip-save': 'c', 'time-note': 'n' };
    deckRunAction = function(id) {
      try {
        if (PL_IDS[id] && plCfg().vlcKeys !== false && plActive() && plKey({ key: PL_IDS[id], target: document.body })) return true;
      } catch (e) {}
      return __runPl.apply(this, arguments);
    };
  } catch (e) {}
  try {
    deckPaletteExtra.push(
      { label: 'Media information (local file)', run: () => { const A = plActive(); if (A) plInfo(A.v); else errorLine.textContent = 'Play a local file first.'; }, hay: 'codec info vlc media information ffprobe' },
      { label: 'Go to time… (local file)', run: () => { const A = plActive(); if (A) plJump(A.v); }, hay: 'jump seek time ctrl+t' },
      { label: 'Next file in folder', run: () => plStep(activeSlot, 1), hay: 'next episode folder' },
      { label: 'Previous file in folder', run: () => plStep(activeSlot, -1), hay: 'previous episode folder' },
      { label: 'Clear converted copies (free disk space)', run: async () => { try { const r = await window.deck.playableCache('clear'); errorLine.textContent = 'Converted copies cleared (' + r.files + ' kept while in use).'; } catch (e) {} }, hay: 'cache disk ac3 dts converted' }
    );
  } catch (e) {}
  try { plSubStyleApply(); } catch (e) {}
  try { if (window.deck && window.deck.onOpenLocalFiles) window.deck.onOpenLocalFiles((d) => { if (d && d.paths && d.paths.length) deckOpenLocalPaths(d.paths, activeSlot); }); } catch (e) {}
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
      plVolState: (i) => { const st = deckSlotAudio(i); return { vol: st.vol, boost: st.boost || 1 }; }
    });
  } catch (e) {}
