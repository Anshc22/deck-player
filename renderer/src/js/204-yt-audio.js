  // ═══ YouTube audio-track picker (per slot) ═══
  // YouTube's embed API exposes no audio-track control, and its watch pages
  // hand bots no track list — so Deck cannot enumerate or force a video's
  // dubs the way native players can (134 switches those for real). What it
  // can do, per slot: remember a preferred dub language for the video and
  // reload the embed with that UI language (&hl=), which is what YouTube
  // itself uses to pick the default dub when the video has one. When the
  // video has no dub in that language, the player falls back on its own —
  // the in-player ⚙ ▸ Audio track menu always has the final say.
  const YT_DUB_LANGS = [['original', 'Original (no preference)'], ['en', 'English'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-CN', 'Chinese (Simplified)'], ['ar', 'Arabic'], ['ru', 'Russian'], ['id', 'Indonesian'], ['th', 'Thai'], ['vi', 'Vietnamese'], ['tr', 'Turkish'], ['pl', 'Polish'], ['nl', 'Dutch'], ['uk', 'Ukrainian'], ['ms', 'Malay']];
  function ytAudioPrefs() {
    try { return JSON.parse(localStorage.getItem('deck_yt_audio_v1') || '{}') || {}; } catch (e) { return {}; }
  }
  function ytAudioPref(vid) {
    try { return ytAudioPrefs()[vid] || 'original'; } catch (e) { return 'original'; }
  }
  function ytAudioSet(vid, lang) {
    try {
      const m = ytAudioPrefs();
      if (!lang || lang === 'original') delete m[vid]; else m[vid] = lang;
      localStorage.setItem('deck_yt_audio_v1', JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:22', e); }
    return ytAudioPref(vid);
  }
  // Embed language for this video (buildIframe in 05 reads this).
  function deckYtAudioHl(vid) {
    try { const l = ytAudioPref(vid); return l && l !== 'original' ? l : ''; } catch (e) { return ''; }
  }
  let ytCap = null;
  function ytAudioDoLoad(url, si) {
    if (ytCap) { try { ytCap.push([url, si]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:31', e); } return; }
    try { loadUrl(url, si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:32', e); }
  }
  function deckYtAudioOpen(si) {
    try {
      if (typeof si !== 'number') si = activeSlot | 0;
      const s = slots[si];
      if (!s || !s.parsed) { try { errorLine.textContent = 'Slot ' + (si + 1) + ' is empty.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:38', e); } return false; }
      const k = s.parsed.kind || '';
      // Native players: real track switching lives in 134 — jump there.
      if (k === 'kick-vod' || k === 'twitch-vod' || k === 'x' || k.indexOf('local') === 0) {
        try { openSlotPopup(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:42', e); }
        return true;
      }
      if ((k !== 'youtube' && k !== 'youtube-channel') || !s.parsed.id) {
        try { errorLine.textContent = 'Audio tracks: YouTube videos and native players only.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:46', e); }
        return false;
      }
      const vid = s.parsed.id;
      const cur = ytAudioPref(vid);
      const bd = msModal('ytAudioModal', '<h2>Audio track · slot ' + (si + 1) + '</h2>' +
        '<p class="hint">YouTube offers no track API to embeds, so Deck remembers a dub language per video and reloads with it. The player’s own ⚙ ▸ Audio track menu always wins.</p>' +
        '<div class="ew-top"><select id="ytAudioSel" style="flex:1">' + YT_DUB_LANGS.map(([v, l]) => '<option value="' + escHtml(v) + '"' + (v === cur ? ' selected' : '') + '>' + escHtml(l) + '</option>').join('') + '</select></div>' +
        '<div class="actions"><button type="button" id="ytAudioApply" class="primary">Reload with this audio</button><button type="button" id="ytAudioClose">Close</button></div>', 'ms-modal yt-audio-modal');
      bd.querySelector('#ytAudioClose').addEventListener('click', () => bd.remove());
      bd.querySelector('#ytAudioApply').addEventListener('click', () => {
        const lang = bd.querySelector('#ytAudioSel').value;
        ytAudioSet(vid, lang);
        try { errorLine.textContent = lang === 'original' ? 'Dub preference cleared — reloading.' : 'Reloading with ' + (YT_DUB_LANGS.find(x => x[0] === lang) || [0, lang])[1] + ' audio…'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:59', e); }
        bd.remove();
        ytAudioDoLoad(s.url, si);
      });
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push({ label: 'Audio track (this slot)…', run: () => deckYtAudioOpen(), hay: 'audio track dub language multi-audio youtube per slot' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:68', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      ytAudioPref: (v) => ytAudioPref(v), ytAudioSet: (v, l) => ytAudioSet(v, l),
      ytAudioLangs: () => YT_DUB_LANGS.map(x => x.slice()),
      ytAudioHl: (v) => deckYtAudioHl(v), ytAudioOpen: (si) => deckYtAudioOpen(si),
      ytAudioTestSlot: (i, o) => { try { slots[i] = o || null; return true; } catch (e) { return false; } },
      ytAudioCapture: (on) => { if (on) ytCap = []; const out = ytCap || []; if (!on) ytCap = null; return out; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('204-yt-audio:77', e); }
