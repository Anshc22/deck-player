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
  async function srCaptureSample(i, seconds) {
    const media = (typeof pbMedia === 'function' ? pbMedia(i) : null) || screens[i]?.querySelector('video.nv-main,video');
    if (!media || typeof media.captureStream !== 'function' || !window.deck || !window.deck.saveRecording) return null;
    const stream = media.captureStream();
    const allTracks = stream ? stream.getTracks() : [];
    const tracks = stream ? stream.getAudioTracks() : [];
    // Immediately stop video tracks so captureStream does not encode video frames for audio-only song ID.
    if (stream && typeof stream.getVideoTracks === 'function') {
      stream.getVideoTracks().forEach(t => { try { t.stop(); } catch (_) {} });
    }
    if (!tracks.length) {
      allTracks.forEach(t => { try { t.stop(); } catch (_) {} });
      return null;
    }
    try {
      const mime = (window.MediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) ? 'audio/webm;codecs=opus' : '';
      const rec = mime ? new MediaRecorder(new MediaStream(tracks), { mimeType: mime }) : new MediaRecorder(new MediaStream(tracks));
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise(res => { rec.onstop = res; rec.onerror = res; });
      rec.start(1000);
      await new Promise(res => setTimeout(res, Math.max(3000, (seconds || 12) * 1000)));
      if (rec.state !== 'inactive') rec.stop();
      await stopped;
      if (!chunks.length) return null;
      const blob = new Blob(chunks, { type: mime || 'audio/webm' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let off = 0; off < bytes.length; off += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(off, off + 0x8000));
      }
      const b64 = btoa(bin);
      const res = await window.deck.saveRecording({ data: b64, name: 'identify-song-slot' + (i + 1), ext: '.webm', temp: true });
      return res && res.ok ? res.file : null;
    } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:capture', e);
      return null;
    } finally {
      allTracks.forEach(t => { try { t.stop(); } catch (_) {} });
      tracks.forEach(t => { try { t.stop(); } catch (_) {} });
    }
  }
  function srCueText(obj) {
    const parts = [];
    const walk = (x, depth) => {
      if (!x || depth > 5) return;
      if (typeof x === 'string') { if (x.length > 3) parts.push(x); return; }
      if (Array.isArray(x)) { for (const v of x) walk(v, depth + 1); return; }
      if (typeof x === 'object') {
        if (typeof x.text === 'string') parts.push(x.text);
        for (const k of ['cues', 'segments', 'transcript', 'result', 'job']) if (x[k]) walk(x[k], depth + 1);
      }
    };
    walk(obj, 0);
    return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
  }
  async function deckIdentifySong(i) {
    if (typeof i !== 'number') i = activeSlot;
    const owner = slots[i];
    if (!owner || !owner.url) { srStatus('Identify song: slot ' + (i + 1) + ' is empty.'); return { ok: false, error: 'empty slot' }; }
    srStatus('Identifying the song in slot ' + (i + 1) + '…');
    const finish = (title, sections, result) => { srModal(title, sections, result && result.artist ? [
      { label: 'Add to Watch Later', run: () => {
        try {
          const wlLabel = result.via === 'ai-context'
            ? result.artist + ' — ' + result.title + ' (from ' + String(owner.label || 'video').slice(0, 40) + ')'
            : result.artist + ' — ' + result.title;
          deckWLAdd(owner.url, wlLabel, owner.kind || '');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:wl', e); }
      } },
      { label: 'Copy artist — title', run: async (bd) => { try { await navigator.clipboard.writeText(result.artist + ' — ' + result.title); } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:copy', e); } bd.remove(); } }
    ] : null); return result; };
    let info = {};
    try { info = deckVinfoGet(owner.url) || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:vinfo', e); }
    const rawTitle = String(info.title || owner.label || '').trim();
    const parts = rawTitle.split(/\s+[–—-]\s+/).map(x => x.trim()).filter(Boolean);
    const plausibleArtist = parts.length >= 2 && parts[0].length <= 60 && !/^(ep\.?\s*\d*|episode|part\s*\d+|chapter|vlog|live|stream|full|how to|why|top\s*\d+|review|react)/i.test(parts[0]);
    let artist = plausibleArtist ? parts[0] : '', title = plausibleArtist ? parts.slice(1).join(' – ') : rawTitle;
    title = title.replace(/\s*\((official|audio|lyric|music)\s*video\)\s*$/i, '').trim();
    if (artist && title && typeof lyrFetch === 'function') {
      try {
        const lyr = await lyrFetch(artist, title);
        if (lyr && lyr.ok) return finish('Song identified', [{ text: lyr.artist + ' — ' + lyr.title }, { h: 'How', text: 'Matched the slot title against LRCLIB lyrics.' }], { ok: true, artist: lyr.artist, title: lyr.title, via: 'metadata+lyrics' });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:lyr', e); }
    }
    const aiOn = (() => { try { return typeof deckAiReady === 'function' && deckAiReady() && typeof deckAiAllOn === 'function' && deckAiAllOn() && typeof aiChat === 'function'; } catch (e) { return false; } })();
    if (aiOn) {
      try {
        const chat = srChatMsgs(i).slice(-40).map(m => m.user + ': ' + m.text).join('\n').slice(0, 3000);
        const call = aiChat([
          { role: 'system', content: 'Identify the song most likely playing. Reply with JSON only: {"artist":"","title":"","confidence":0-100}. Use the title/channel/chat evidence; if unsure, low confidence.' },
          { role: 'user', content: 'Title: ' + rawTitle + '\nChannel: ' + String(info.channel || '') + '\nChat:\n' + chat }
        ], 300, { feature: 'Identify song' });
        const ans = (typeof deckAiTimeout === 'function') ? await deckAiTimeout(call, 30000) : await call;
        const j = (typeof deckAiJson === 'function') ? deckAiJson(ans) : null;
        if (j && j.artist && j.title) {
          let verified = '';
          if (typeof lyrFetch === 'function') { try { const lyr = await lyrFetch(j.artist, j.title); if (lyr && lyr.ok) verified = ' LRCLIB lyrics found for this pair.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:lyr2', e); } }
          return finish('Song identified (AI guess)', [{ text: j.artist + ' — ' + j.title }, { h: 'Confidence', text: (j.confidence != null ? j.confidence + '% from title/channel/chat evidence.' : 'Unscored AI guess.') + verified }], { ok: true, artist: String(j.artist), title: String(j.title), via: 'ai-context' });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:ai-song', e); }
    }
    const sample = await srCaptureSample(i, 12);
    let transcribeNote = '';
    try {
      if (sample && window.deck && window.deck.transcription) {
        try {
          const started = await window.deck.transcription({ action: 'start', target: sample, engine: 'offline', config: {} });
          if (!started || started.ok === false) {
            transcribeNote = 'Offline audio transcription unavailable' + (started && started.error ? ': ' + String(started.error) : '.');
          } else {
            const jobId = started.id || (started.job && started.job.id);
            if (jobId) {
              for (let k = 0; k < 20; k++) {
                await new Promise(res => setTimeout(res, 2000));
                const read = await window.deck.transcription({ action: 'read', id: jobId });
                const txt = srCueText(read);
                const phase = String((read && (read.phase || (read.job && read.job.phase))) || '');
                if (/error|fail/i.test(phase)) {
                  const err = (read && (read.error || (read.job && read.job.error))) || 'transcription failed';
                  transcribeNote = 'Offline audio transcription failed: ' + String(err);
                  break;
                }
                if (txt.length > 40 && /done|complete|ready|finished/i.test(phase)) {
                  return finish('Lyrics heard — song still needs a match', [{ text: 'Sample transcribed from slot audio. Lyrics heard:\n' + txt }, { h: 'Next step', text: 'Search these lyrics on the web, or open the title in a browser.' }], { ok: false, error: 'lyrics-only' });
                }
                if (/done|complete|ready|finished/i.test(phase)) break;
              }
            }
          }
        } catch (e) {
          if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:transcribe', e);
          transcribeNote = 'Offline audio transcription failed: ' + String((e && e.message) || e);
        }
      }
    } finally {
      if (sample && window.deck && window.deck.saveRecording) {
        window.deck.saveRecording({ removeTemp: sample }).catch(() => {});
      }
    }
    const media = (typeof pbMedia === 'function' ? pbMedia(i) : null) || screens[i]?.querySelector('video.nv-main,video');
    const embedNote = media ? 'Native player.' : 'Embedded player: its audio cannot be captured directly (cross-origin). Open the VOD/native version, or a local file, for audio sampling.';
    return finish('Could not identify the song yet', [{ text: 'Tried: slot title “' + rawTitle + '”' + (artist ? ' (parsed artist “' + artist + '”)' : '') + (typeof lyrFetch === 'function' ? ' against LRCLIB' : '') + (aiOn ? ', AI context guess' : ', AI not configured') + '.' }, { h: 'Audio', text: embedNote + (sample ? '\nCaptured 12s temporary audio sample.' : '') + (transcribeNote ? '\n' + transcribeNote : '') }], { ok: false, error: 'unidentified' });
  }
  try {
    deckPaletteExtra.push(
      { label: 'Recap active slot (chat + comments)', run: () => { deckSlotRecap(activeSlot); }, hay: 'recap summary chat comments active slot ai' },
      { label: 'Identify song playing in active slot', run: () => { deckIdentifySong(activeSlot); }, hay: 'identify song shazam music playing what song' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:palette', e); }
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { slotRecap: deckSlotRecap, identifySong: deckIdentifySong }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('288-slot-recap-song:export', e); }
