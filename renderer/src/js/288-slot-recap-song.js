  // ═══ Per-slot recap (72) + identify song (12) ═══
  // Recap: chat + top comments for the active slot, AI-summarised when an AI
  // provider is configured, deterministic extractive fallback otherwise.
  // Song ID: metadata/LRCLIB verification first, AI context second, native
  // audio sample + transcription attempt last. Embeds have no capturable
  // element audio (cross-origin), so they use the metadata/AI paths only.
  function srChatMsgs(i) {
    const out = [];
    try {
      const st = (typeof DECK_LC !== 'undefined' && DECK_LC && DECK_LC[i]) || null;
      for (const m of ((st && st.msgs) || []).slice(-160)) out.push({ user: String(m.user || '?'), text: String(m.text || '').slice(0, 300), t: m.t || 0 });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:chat', e); }
    try {
      const st = (typeof vodChatState !== 'undefined' && vodChatState && vodChatState[i]) || null;
      if (st && st.msgs && st.msgs.length) for (const m of st.msgs.slice(-160)) out.push({ user: String(m.user || '?'), text: String(m.text || '').slice(0, 300), t: m.t || 0 });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:vodchat', e); }
    return out;
  }
  async function srTopComments(i) {
    const s = slots[i];
    if (!s || !s.url || !window.deck || !window.deck.ytComments) return [];
    let vid = null;
    try { vid = (typeof ytcVid === 'function') ? ytcVid(s.url) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:ytcvid', e); }
    if (!vid) return [];
    try {
      const r = await window.deck.ytComments({ videoId: vid, sort: 'top' });
      const items = (r && (r.items || r.comments)) || (Array.isArray(r) ? r : []);
      return items.slice(0, 40).map(c => ({ author: String(c.author || '?'), text: String(c.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 300), likes: c.likes || 0 }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:comments', e); return []; }
  }
  function srModal(title, sections, actions) {
    const bd = msModal('slotRecapModal', '<h2></h2><div class="sr-body"></div><div class="actions"></div>', 'ms-modal');
    bd.querySelector('h2').textContent = title;
    const body = bd.querySelector('.sr-body');
    for (const s of sections) {
      if (s.h) { const h = document.createElement('h3'); h.textContent = s.h; body.append(h); }
      if (s.text) { const p = document.createElement('p'); p.style.whiteSpace = 'pre-wrap'; p.textContent = s.text; body.append(p); }
    }
    const box = bd.querySelector('.actions');
    if (actions) for (const a of actions) { const b = document.createElement('button'); b.type = 'button'; b.className = 'pin-btn'; b.textContent = a.label; b.addEventListener('click', () => a.run(bd)); box.append(b); }
    const close = document.createElement('button'); close.type = 'button'; close.className = 'pin-btn'; close.textContent = 'Close'; close.addEventListener('click', () => bd.remove()); box.append(close);
    return bd;
  }
  function srFallbackText(chat, comments) {
    const lines = [];
    lines.push('Chat messages read: ' + chat.length + '.');
    if (chat.length) {
      const byUser = new Map(), words = new Map();
      for (const m of chat) {
        byUser.set(m.user, (byUser.get(m.user) || 0) + 1);
        for (const w of m.text.toLowerCase().split(/[^a-z0-9']+/)) if (w.length > 3) words.set(w, (words.get(w) || 0) + 1);
      }
      const topUsers = Array.from(byUser.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
      const topWords = Array.from(words.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
      if (topUsers.length) lines.push('Most active: ' + topUsers.map(([u, n]) => u + ' (' + n + ')').join(', ') + '.');
      if (topWords.length) lines.push('Most repeated words: ' + topWords.map(([w, n]) => w + ' (' + n + ')').join(', ') + '.');
    }
    if (comments.length) {
      lines.push('');
      lines.push('Top comments:');
      for (const c of comments.slice(0, 8)) lines.push('• ' + c.author + (c.likes ? ' (' + c.likes + ' likes)' : '') + ': ' + c.text);
    }
    return lines.join('\n');
  }
  function srStatus(msg) {
    try { if (typeof deckToast === 'function') { deckToast(msg, 'info'); return; } } catch (_) {}
    if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = msg;
  }
  async function deckSlotRecap(i) {
    if (typeof i !== 'number') i = activeSlot;
    const owner = slots[i];
    if (!owner || !owner.url) { srStatus('Recap: slot ' + (i + 1) + ' is empty.'); return { ok: false, error: 'empty slot' }; }
    srStatus('Recapping slot ' + (i + 1) + ' (chat + comments)…');
    const chat = srChatMsgs(i);
    const comments = await srTopComments(i);
    const heading = 'Slot ' + (i + 1) + ' recap — ' + String(owner.label || owner.url).slice(0, 80);
    let text = null, via = 'stats';
    const aiOn = (() => { try { return typeof deckAiReady === 'function' && deckAiReady() && typeof deckAiAllOn === 'function' && deckAiAllOn() && typeof aiChat === 'function'; } catch (e) { return false; } })();
    if (aiOn && (chat.length || comments.length)) {
      try {
        const evidence = 'CHAT (latest ' + chat.length + '):\n' + chat.slice(-120).map(m => String(m.user).slice(0, 40) + ': ' + m.text).join('\n').slice(0, 12000) +
          '\n\nTOP COMMENTS:\n' + comments.slice(0, 30).map(c => c.author + ': ' + c.text).join('\n').slice(0, 6000);
        const call = aiChat([
          { role: 'system', content: 'Summarise what happened in this stream/video from the chat and comments evidence. Cover main topics, notable moments, and chat mood. Be factual; say when evidence is thin. 2-4 short paragraphs.' },
          { role: 'user', content: 'Title: ' + String(owner.label || owner.url) + '\n\n' + evidence }
        ], 900, { feature: 'Slot recap' });
        const ans = (typeof deckAiTimeout === 'function') ? await deckAiTimeout(call, 45000) : await call;
        if (ans) { text = String(ans); via = 'AI'; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:ai', e); }
    }
    if (!text) text = srFallbackText(chat, comments);
    const sections = [{ text }];
    try {
      if (typeof deckSpikeBuckets === 'function' && chat.length) {
        const b = deckSpikeBuckets(i, 60, null) || [];
        const hot = b.filter(x => x && x.n > 0).sort((a, c) => c.n - a.n).slice(0, 3);
        if (hot.length) sections.push({ h: 'Hype moments', text: hot.map(x => fmtTime(x.t) + ' — ' + x.n + ' chat messages').join('\n') });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:spikes', e); }
    srModal(heading + ' (' + via + ')', sections);
    srStatus('Slot ' + (i + 1) + ' recap ready (' + via + ', ' + chat.length + ' chat, ' + comments.length + ' comments).');
    return { ok: true, via, chat: chat.length, comments: comments.length, text };
  }
  // ——— Free acoustic song identification (Shazam fingerprinting, active or chosen slot) ———
  const SONG_ID_SAMPLE_SEC = 7;
  const SONG_ID_RATE = 16000;

  function srOccupiedSlots() {
    const out = [];
    const n = (typeof layoutCount === 'number' && layoutCount > 0) ? layoutCount : (Array.isArray(slots) ? slots.length : 0);
    for (let k = 0; k < n; k++) {
      const s = slots[k];
      if (!s || !s.url) continue;
      let label = String(s.label || '').trim();
      if (!label) {
        try { const vi = deckVinfoGet(s.url); label = String((vi && vi.title) || '').trim(); } catch (_) {}
      }
      if (!label) label = String(s.url).replace(/^https?:\/\/(www\.)?/i, '').slice(0, 60);
      out.push({ index: k, label: label.slice(0, 80), url: s.url, kind: s.kind || '' });
    }
    return out;
  }

  function srFloatToInt16Base64(chunks, totalLen, srcRate) {
    const rate = Number(srcRate) || SONG_ID_RATE;
    const flat = new Float32Array(totalLen);
    let off = 0;
    for (let c = 0; c < chunks.length; c++) {
      const f = chunks[c];
      const n = Math.min(f.length, totalLen - off);
      flat.set(n === f.length ? f : f.subarray(0, n), off);
      off += n;
    }
    let outRate = rate;
    let pcm;
    if (rate > SONG_ID_RATE) {
      const ratio = rate / SONG_ID_RATE;
      const outLen = Math.floor(totalLen / ratio);
      pcm = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const a = flat[idx] || 0;
        const b = flat[Math.min(idx + 1, totalLen - 1)] || a;
        const clamped = Math.max(-1, Math.min(1, a + (b - a) * frac));
        pcm[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      }
      outRate = SONG_ID_RATE;
    } else {
      pcm = new Int16Array(totalLen);
      for (let i = 0; i < totalLen; i++) {
        const clamped = Math.max(-1, Math.min(1, flat[i]));
        pcm[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      }
    }
    const bytes = new Uint8Array(pcm.buffer);
    let bin = '';
    for (let pos = 0; pos < bytes.length; pos += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(pos, pos + 0x8000));
    }
    return { pcmBase64: btoa(bin), sampleRate: outRate };
  }

  // Record `seconds` of mono PCM from an existing AudioNode (e.g. deckAudioNodes[i].src).
  async function srRecordNodePcm(sourceNode, ctx, seconds, onProgress, cancelState) {
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (_) {} }
    const actualRate = ctx.sampleRate || 48000;
    const targetSamples = Math.round(actualRate * seconds);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const zeroGain = ctx.createGain();
    zeroGain.gain.value = 0;
    const chunks = [];
    let collected = 0;
    let settled = false;

    return await new Promise((resolve, reject) => {
      let timer = 0;
      const cleanup = () => {
        clearTimeout(timer);
        try { proc.onaudioprocess = null; } catch (_) {}
        try { sourceNode.disconnect(proc); } catch (_) {}
        try { proc.disconnect(); } catch (_) {}
        try { zeroGain.disconnect(); } catch (_) {}
      };
      const finish = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) return reject(err);
        if (!collected) return reject(new Error('No audio samples captured'));
        resolve(srFloatToInt16Base64(chunks, collected, actualRate));
      };
      if (cancelState) {
        cancelState.abort = () => finish(new Error('Cancelled'));
      }
      proc.onaudioprocess = (ev) => {
        if (settled) return;
        if (cancelState && cancelState.cancelled) { finish(new Error('Cancelled')); return; }
        const input = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        chunks.push(copy);
        collected += copy.length;
        if (typeof onProgress === 'function') {
          try { onProgress(Math.min(1, collected / targetSamples)); } catch (_) {}
        }
        if (collected >= targetSamples) finish(null);
      };
      sourceNode.connect(proc);
      proc.connect(zeroGain);
      zeroGain.connect(ctx.destination);
      timer = setTimeout(() => finish(collected >= actualRate * 3 ? null : new Error('Timed out waiting for audio')), (seconds + 4) * 1000);
    });
  }

  // Record `seconds` of 16 kHz mono PCM from a MediaStream with live progress & cancel support.
  async function srRecordStreamPcm(stream, seconds, onProgress, cancelState) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('AudioContext unavailable');
    const ctx = new AudioCtx({ sampleRate: SONG_ID_RATE });
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (_) {} }
    const actualRate = ctx.sampleRate || SONG_ID_RATE;
    const targetSamples = Math.round(actualRate * seconds);
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const zeroGain = ctx.createGain();
    zeroGain.gain.value = 0;
    const chunks = [];
    let collected = 0;
    let settled = false;

    return await new Promise((resolve, reject) => {
      let timer = 0;
      const cleanup = () => {
        clearTimeout(timer);
        try { proc.onaudioprocess = null; } catch (_) {}
        try { src.disconnect(); } catch (_) {}
        try { proc.disconnect(); } catch (_) {}
        try { zeroGain.disconnect(); } catch (_) {}
        try { ctx.close().catch(() => {}); } catch (_) {}
      };
      const finish = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) return reject(err);
        if (!collected) return reject(new Error('No audio samples captured'));
        resolve(srFloatToInt16Base64(chunks, collected, actualRate));
      };
      if (cancelState) {
        cancelState.abort = () => finish(new Error('Cancelled'));
      }
      proc.onaudioprocess = (ev) => {
        if (settled) return;
        if (cancelState && cancelState.cancelled) { finish(new Error('Cancelled')); return; }
        const input = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(input.length);
        copy.set(input);
        chunks.push(copy);
        collected += copy.length;
        if (typeof onProgress === 'function') {
          try { onProgress(Math.min(1, collected / targetSamples)); } catch (_) {}
        }
        if (collected >= targetSamples) finish(null);
      };
      src.connect(proc);
      proc.connect(zeroGain);
      zeroGain.connect(ctx.destination);
      timer = setTimeout(() => finish(collected >= actualRate * 3 ? null : new Error('Timed out waiting for audio')), (seconds + 4) * 1000);
    });
  }

  // Temporarily mute other slots during desktop loopback capture so only `targetIdx` is heard.
  function srSoloOtherSlots(targetIdx) {
    const saved = [];
    const n = (typeof layoutCount === 'number' && layoutCount > 0) ? layoutCount : (Array.isArray(slots) ? slots.length : 0);
    for (let k = 0; k < n; k++) {
      if (k === targetIdx || !slots[k] || !slots[k].url) continue;
      const prevMuted = !!slots[k].muted;
      if (prevMuted) continue;
      saved.push(k);
      try {
        slots[k].muted = true;
        if (typeof applySlotVolume === 'function') applySlotVolume(k);
        const m = screens[k] && screens[k].querySelector('video,audio');
        if (m) m.muted = true;
      } catch (_) {}
    }
    return () => {
      for (const k of saved) {
        try {
          if (!slots[k]) continue;
          slots[k].muted = false;
          if (typeof applySlotVolume === 'function') applySlotVolume(k);
          const m = screens[k] && screens[k].querySelector('video,audio');
          if (m) m.muted = false;
        } catch (_) {}
      }
    };
  }

  async function srCaptureSlotAudio(i, seconds, onProgress, cancelState) {
    const media = (typeof pbMedia === 'function' ? pbMedia(i) : null) || screens[i]?.querySelector('video.nv-main,video,audio');
    // Shazam time-delta landmarks require 1x tempo: temporarily normalize
    // playbackRate during the 7s capture and restore the user's speed right after.
    let prevRate = null;
    if (media && typeof media.playbackRate === 'number' && Math.abs(media.playbackRate - 1) > 0.05) {
      prevRate = media.playbackRate;
      try { media.playbackRate = 1; } catch (_) { prevRate = null; }
    }
    const restoreRate = () => {
      if (prevRate != null && media) {
        try { media.playbackRate = prevRate; } catch (_) {}
        prevRate = null;
      }
    };

    try {
      // Path 0: tap Deck's Web Audio mixer node directly (100% isolated per slot,
      // works even when MediaElementAudioSourceNode is already attached to <video>).
      try {
        const nodes = (typeof deckAudioNodes !== 'undefined' && deckAudioNodes) ? deckAudioNodes[i] : null;
        const tapNode = nodes && (nodes.src || nodes.gain);
        if (tapNode && tapNode.context) {
          const rec = await srRecordNodePcm(tapNode, tapNode.context, seconds, onProgress, cancelState);
          return Object.assign(rec, { source: 'slot-audio' });
        }
      } catch (e) {
        if (cancelState && cancelState.cancelled) throw e;
        if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:node-cap', e);
      }

      // Path 1: native/HLS/local <video> or <audio> element — 100% isolated per slot.
      if (media && typeof media.captureStream === 'function') {
        let stream = null;
        try {
          stream = media.captureStream();
          if (stream && typeof stream.getVideoTracks === 'function') {
            stream.getVideoTracks().forEach(t => { try { t.stop(); } catch (_) {} });
          }
          const tracks = stream ? stream.getAudioTracks() : [];
          if (tracks.length) {
            try {
              const audioOnly = new MediaStream(tracks);
              const rec = await srRecordStreamPcm(audioOnly, seconds, onProgress, cancelState);
              return Object.assign(rec, { source: 'slot-audio' });
            } finally {
              tracks.forEach(t => { try { t.stop(); } catch (_) {} });
            }
          }
        } catch (e) {
          if (cancelState && cancelState.cancelled) throw e;
          if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:native-cap', e);
        } finally {
          if (stream) stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        }
      }

      // Path 2: cross-origin embeds (YouTube, Twitch, Spotify, websites) — system audio loopback
      // while temporarily muting other open slots so the chosen slot is isolated.
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('Audio capture is unavailable in this window.');
      }
      const restoreOthers = srSoloOtherSlots(i);
      let deskStream = null;
      try {
        deskStream = await navigator.mediaDevices.getUserMedia({
          audio: { mandatory: { chromeMediaSource: 'desktop' } },
          video: { mandatory: { chromeMediaSource: 'desktop', maxWidth: 16, maxHeight: 16, maxFrameRate: 1 } }
        });
        if (deskStream && typeof deskStream.getVideoTracks === 'function') {
          deskStream.getVideoTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        }
        const tracks = deskStream ? deskStream.getAudioTracks() : [];
        if (!tracks.length) throw new Error('No system audio track available to listen to.');
        const audioOnly = new MediaStream(tracks);
        const rec = await srRecordStreamPcm(audioOnly, seconds, onProgress, cancelState);
        return Object.assign(rec, { source: 'system-loopback' });
      } finally {
        if (deskStream) deskStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        restoreOthers();
      }
    } finally {
      restoreRate();
    }
  }

  let songIdActiveCancel = null;
  function deckIdentifySong(initialSlot, opts) {
    if (songIdActiveCancel) {
      songIdActiveCancel.cancelled = true;
      try { if (songIdActiveCancel.abort) songIdActiveCancel.abort(); } catch (_) {}
      songIdActiveCancel = null;
    }
    const existing = document.getElementById('songIdModal');
    if (existing) existing.remove();

    const occupied = srOccupiedSlots();
    const preferred = (typeof initialSlot === 'number' && slots[initialSlot] && slots[initialSlot].url)
      ? initialSlot
      : ((slots[activeSlot] && slots[activeSlot].url) ? activeSlot : (occupied[0] ? occupied[0].index : activeSlot));

    const bd = msModal('songIdModal',
      '<h2>Identify song</h2>' +
      '<div class="sid-pick">' +
        '<label for="songIdSlotSelect">Slot</label>' +
        '<select id="songIdSlotSelect" aria-label="Choose slot to identify song from"></select>' +
        '<button type="button" class="pin-btn" id="songIdGoBtn">Listen</button>' +
      '</div>' +
      '<div class="sid-stage" id="songIdStage"></div>' +
      '<div class="actions" id="songIdActions"></div>',
      'ms-modal sid-modal'
    );
    const sel = bd.querySelector('#songIdSlotSelect');
    const goBtn = bd.querySelector('#songIdGoBtn');
    const stage = bd.querySelector('#songIdStage');
    const actBox = bd.querySelector('#songIdActions');

    const closeModal = () => {
      if (songIdActiveCancel) {
        songIdActiveCancel.cancelled = true;
        try { if (songIdActiveCancel.abort) songIdActiveCancel.abort(); } catch (_) {}
        songIdActiveCancel = null;
      }
      bd.remove();
    };

    const setFooter = (extraBtns) => {
      actBox.innerHTML = '';
      if (extraBtns) {
        for (const a of extraBtns) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'pin-btn';
          b.textContent = a.label;
          b.addEventListener('click', () => a.run());
          actBox.appendChild(b);
        }
      }
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'pin-btn';
      closeBtn.textContent = 'Close';
      closeBtn.addEventListener('click', closeModal);
      actBox.appendChild(closeBtn);
    };

    if (!occupied.length) {
      sel.disabled = true;
      goBtn.disabled = true;
      const o = document.createElement('option');
      o.textContent = 'No video playing in any slot';
      sel.appendChild(o);
      stage.innerHTML = '<p class="sid-msg">Start playing a video or stream in any slot, then open <b>Identify song…</b> again.</p>';
      setFooter(null);
      return Promise.resolve({ ok: false, error: 'empty slot' });
    }

    for (const item of occupied) {
      const o = document.createElement('option');
      o.value = String(item.index);
      o.textContent = 'Slot ' + (item.index + 1) + (item.index === activeSlot ? ' (active)' : '') + ' — ' + item.label;
      if (item.index === preferred) o.selected = true;
      sel.appendChild(o);
    }

    async function runIdentify(slotIdx) {
      if (songIdActiveCancel) {
        songIdActiveCancel.cancelled = true;
        try { if (songIdActiveCancel.abort) songIdActiveCancel.abort(); } catch (_) {}
      }
      const cancelState = { cancelled: false, abort: null };
      songIdActiveCancel = cancelState;

      const owner = slots[slotIdx];
      if (!owner || !owner.url) {
        stage.innerHTML = '<p class="sid-msg">Slot ' + (slotIdx + 1) + ' is empty.</p>';
        setFooter(null);
        return { ok: false, error: 'empty slot' };
      }
      if (!window.deck || typeof window.deck.identifySong !== 'function') {
        stage.innerHTML = '<p class="sid-msg">Song identification is unavailable in this build.</p>';
        setFooter(null);
        return { ok: false, error: 'unavailable' };
      }

      goBtn.disabled = true;
      sel.disabled = true;
      stage.innerHTML =
        '<div class="sid-listen">' +
          '<div class="sid-status">Listening to Slot ' + (slotIdx + 1) + ' (' + SONG_ID_SAMPLE_SEC + 's)…</div>' +
          '<div class="sid-bar"><i id="songIdBarFill" style="width:4%"></i></div>' +
          '<div class="sid-sub">Make sure the slot is unmuted and playing.</div>' +
        '</div>';
      setFooter([{ label: 'Cancel', run: () => {
        cancelState.cancelled = true;
        try { if (cancelState.abort) cancelState.abort(); } catch (_) {}
      } }]);

      try {
        const cap = await srCaptureSlotAudio(slotIdx, SONG_ID_SAMPLE_SEC, (p) => {
          const fill = bd.querySelector('#songIdBarFill');
          if (fill) fill.style.width = Math.max(4, Math.min(96, Math.round(p * 96))) + '%';
        }, cancelState);
        if (cancelState.cancelled || !bd.isConnected) return { ok: false, error: 'cancelled' };

        const statusEl = bd.querySelector('.sid-status');
        const fillEl = bd.querySelector('#songIdBarFill');
        if (statusEl) statusEl.textContent = 'Matching audio fingerprint…';
        if (fillEl) fillEl.style.width = '100%';

        const res = await window.deck.identifySong({ pcmBase64: cap.pcmBase64, sampleRate: cap.sampleRate });
        if (cancelState.cancelled || !bd.isConnected) return { ok: false, error: 'cancelled' };

        if (!res || res.ok === false) {
          stage.innerHTML = '<p class="sid-msg">Could not identify song: ' + escHtml((res && res.error) || 'unknown error') + '</p>';
          setFooter([{ label: 'Try again', run: () => runIdentify(Number(sel.value)) }]);
          return res || { ok: false, error: 'unknown' };
        }

        if (!res.matched) {
          const mediaEl = (typeof pbMedia === 'function' ? pbMedia(slotIdx) : null) || screens[slotIdx]?.querySelector('video.nv-main,video,audio');
          const rateHint = (mediaEl && mediaEl.playbackRate && Math.abs(mediaEl.playbackRate - 1) > 0.05)
            ? ' Playback speed is ' + mediaEl.playbackRate + '× — set speed to 1× and try again.'
            : '';
          const msg = res.reason === 'silence'
            ? 'No audio was heard from Slot ' + (slotIdx + 1) + '. Make sure the video is playing and unmuted, then try again.'
            : 'No match found for this clip. Try again during a clearer part of the song (chorus or less talking).' + rateHint;
          stage.innerHTML = '<p class="sid-msg">' + escHtml(msg) + '</p>';
          setFooter([{ label: 'Listen again', run: () => runIdentify(Number(sel.value)) }]);
          return res;
        }

        const pair = (res.artist ? res.artist + ' — ' : '') + (res.title || 'Unknown song');
        const metaBits = [res.album, res.year, res.genre].filter(Boolean);
        const srcLabel = cap.source === 'slot-audio' ? 'Slot audio' : 'System audio';
        stage.innerHTML = '';
        const card = document.createElement('div');
        card.className = 'sid-card';
        if (res.cover) {
          const img = document.createElement('img');
          img.className = 'sid-cover';
          img.alt = '';
          img.src = res.cover;
          img.onerror = () => img.remove();
          card.appendChild(img);
        }
        const infoBox = document.createElement('div');
        infoBox.className = 'sid-info';
        const tEl = document.createElement('div');
        tEl.className = 'sid-title';
        tEl.textContent = res.title || 'Unknown song';
        const aEl = document.createElement('div');
        aEl.className = 'sid-artist';
        aEl.textContent = res.artist || '';
        const mEl = document.createElement('div');
        mEl.className = 'sid-meta';
        mEl.textContent = metaBits.concat([srcLabel]).join(' · ');
        infoBox.append(tEl, aEl, mEl);
        card.appendChild(infoBox);
        stage.appendChild(card);

        srStatus('Song identified: ' + pair);
        const acts = [
          { label: 'Copy', run: async () => {
            try { await navigator.clipboard.writeText(pair); srStatus('Copied: ' + pair); } catch (_) {}
          } },
          { label: 'YouTube', run: () => {
            if (typeof deckVodBrowserOpen === 'function') { closeModal(); deckVodBrowserOpen({ search: pair }); }
            else if (res.youtubeSearchUrl && window.deck && window.deck.openExternal) window.deck.openExternal(res.youtubeSearchUrl);
          } },
          { label: 'Spotify', run: () => {
            if (res.spotifySearchUrl && window.deck && window.deck.openExternal) window.deck.openExternal(res.spotifySearchUrl);
          } }
        ];
        if (res.shazamUrl) {
          acts.push({ label: 'Shazam', run: () => {
            if (window.deck && window.deck.openExternal) window.deck.openExternal(res.shazamUrl);
          } });
        }
        acts.push({ label: 'Listen again', run: () => runIdentify(Number(sel.value)) });
        setFooter(acts);
        return res;
      } catch (e) {
        if (cancelState.cancelled) {
          if (bd.isConnected) {
            stage.innerHTML = '<p class="sid-msg">Cancelled. Pick a slot above and click <b>Listen</b> to try again.</p>';
            setFooter(null);
          }
          return { ok: false, error: 'cancelled' };
        }
        if (bd.isConnected) {
          stage.innerHTML = '<p class="sid-msg">Could not capture audio: ' + escHtml(String((e && e.message) || e)) + '</p>';
          setFooter([{ label: 'Try again', run: () => runIdentify(Number(sel.value)) }]);
        }
        return { ok: false, error: String((e && e.message) || e) };
      } finally {
        if (songIdActiveCancel === cancelState) songIdActiveCancel = null;
        if (bd.isConnected) { goBtn.disabled = false; sel.disabled = false; }
      }
    }

    goBtn.addEventListener('click', () => { runIdentify(Number(sel.value)); });
    if (opts && opts.autoStart === false) {
      stage.innerHTML = '<p class="sid-msg">Choose a slot and click <b>Listen</b> to identify the song playing.</p>';
      setFooter(null);
      return Promise.resolve({ ok: true, opened: true });
    }
    return runIdentify(preferred);
  }

  try {
    const songIdBtn = document.getElementById('songIdBtn');
    if (songIdBtn) {
      songIdBtn.addEventListener('click', () => {
        try { if (typeof closeMore === 'function') closeMore(); } catch (_) {}
        deckIdentifySong(activeSlot);
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:btn', e); }

  try {
    deckPaletteExtra.push(
      { label: 'Recap active slot (chat + comments)', run: () => { deckSlotRecap(activeSlot); }, hay: 'recap summary chat comments active slot ai' },
      { label: 'Identify song… (active or chosen slot)', run: () => { deckIdentifySong(activeSlot); }, hay: 'identify song shazam music playing what song audio' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:palette', e); }
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { slotRecap: deckSlotRecap, identifySong: deckIdentifySong }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:export', e); }
