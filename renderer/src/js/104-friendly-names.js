  // ═══ Human names everywhere: no raw ids / URLs in labels ═══
  // Slot labels could end up as "LIVE · UC7V-fwaqu…" (a channel id) or
  // "YouTube · jfKfPfyJRdk" (a video id) — and every place that shows the
  // label (slot popup, menus, slot picker, chat tabs) showed the id. Those
  // labels are replaced with the video title / channel name, or a plain
  // "YouTube channel" until the name is known.
  // Clean scene/release local media filenames into readable titles (e.g.
  // "The Killing 2011 Season 1 Complete 720p Bluray x264 [i_c]" -> "The Killing · Season 1").
  function deckCleanLocalTitle(raw) {
    let s = String(raw || '').trim();
    if (!s || /^https?:\/\//i.test(s)) return s;
    const looksRelease = /\b(?:bluray|blu-ray|bdrip|brrip|webrip|web-dl|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|ac3|dts|ddp?\d(?:\.\d)?|10bit|repack|proper|s\d{1,2}\s*e\d{1,3}|season\s*\d{1,2}\s+complete)\b|\.(?:mkv|mp4|avi|mov|m4v|webm|ts)$/i.test(s);
    if (!looksRelease) return s;
    s = s.replace(/\.(?:mkv|mp4|avi|mov|m4v|webm|ts)$/i, '');
    s = s.replace(/\[[^\]]*\]/g, ' ').replace(/\((?:19|20)\d{2}\)/g, ' ');
    let epTag = '';
    const epM = s.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i);
    const seaM = !epM && s.match(/\bSeason\s*(\d{1,2})\b/i);
    if (epM) epTag = 'S' + epM[1].padStart(2, '0') + 'E' + epM[2].padStart(2, '0');
    else if (seaM) epTag = 'Season ' + Number(seaM[1]);
    let head = s;
    if (epM) head = s.slice(0, epM.index);
    else if (seaM) head = s.slice(0, seaM.index);
    else head = s.replace(/\b(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|bluray|blu-ray|bdrip|brrip|webrip|web-dl|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|complete|repack|proper).*$/i, '');
    head = head.replace(/[._]+/g, ' ').replace(/\b(?:19|20)\d{2}\b\s*$/g, '').replace(/[-–—:·•|\s]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!head) return String(raw || '').trim();
    return epTag ? (head + ' · ' + epTag) : head;
  }
  function deckRawName(l, kind) {
    let r = String(l || '').trim();
    for (let k = 0; k < 3; k++) r = r.replace(/^(LIVE|YouTube|Twitch|Kick|Upcoming)\s*·\s*/i, '').trim();
    if (!r) return true;
    if (/^(https?:\/\/|www\.|youtu\.?be)/i.test(r)) return true;
    if (/^UC[A-Za-z0-9_-]{16,}$/.test(r)) return true;               // YouTube channel id
    if (/^\d{6,}$/.test(r)) return true;                              // numeric VOD / clip id
    const yt = !kind || /^youtube/.test(kind) || /^YouTube\b/i.test(String(l || ''));
    if (yt && /^[A-Za-z0-9_-]{11}$/.test(r) && (/[\d_-]/.test(r) || /[a-z][A-Z]/.test(r))) return true;   // video id
    return false;
  }
  // A slot's own parse knows more than its URL (a live channel slot plays a
  // watch?v= URL but keeps the channel id / handle).
  function deckSlotParsed(url) {
    try { const s = slots.find(x => x && x.url === url && x.parsed); return s ? s.parsed : null; } catch (e) { return null; }
  }
  const DECK_PLACEHOLDER_CHAN_RE = /^(?:from your library|same channel|channel you watch|youtube|twitch|kick|unknown)$/i;
  function deckChanNameFor(url, parsed) {
    try {
      const p = parsed || deckSlotParsed(url) || parseUrl(url) || {};
      const vi = deckVinfoGet(url) || {};
      const viv = p.id ? (deckVinfoGet('https://www.youtube.com/watch?v=' + p.id) || {}) : {};
      const ck = 'ch:' + (p.channelId || p.handle || p.legacy || '');
      const cands = [vi.channel, viv.channel, titleCache[ck], p.handle ? '@' + p.handle : '', (p.kind === 'twitch' || p.kind === 'kick') ? p.channel : ''];
      return cands.find(x => x && !DECK_PLACEHOLDER_CHAN_RE.test(String(x).trim()) && !deckRawName(x, p.kind)) || '';
    } catch (e) { return ''; }
  }
  function deckNameFor(url, label, parsed) {
    try {
      const p = parsed || deckSlotParsed(url) || parseUrl(url) || {};
      if (label && !deckRawName(label, p.kind)) return label;
      const live = /^LIVE\b/.test(String(label || '')) || !!p._isLive;
      const vi = deckVinfoGet(url) || {};
      const viv = p.id ? (deckVinfoGet('https://www.youtube.com/watch?v=' + p.id) || {}) : {};
      const title = [vi.title, viv.title, p.id ? titleCache[p.id] : ''].find(x => x && !deckRawName(x, p.kind)) || '';
      let name = title || deckChanNameFor(url, p);
      if (!name) {
        try { name = deckFriendlyLabel(url, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:43', e); }
        if (!name || deckRawName(name, p.kind)) name = p.kind === 'youtube-channel' ? 'YouTube channel' : 'video';
      }
      return (live && !/^LIVE\b/.test(name) ? 'LIVE · ' : '') + name;
    } catch (e) { return label || ''; }
  }
  try {
    const __bareFn = isBareIdLabel;
    isBareIdLabel = function(item) {
      if (__bareFn.apply(this, arguments)) return true;
      try { const p = parseUrl((item && item.url) || '') || {}; return !!(item && item.label) && deckRawName(item.label, p.kind); } catch (e) { return false; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:55', e); }
  function deckFixSlotLabels() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.url || !s.parsed) continue;
        // Channel slots: learn the channel's name once (cached) so menus can
        // say "Browse Lofi Girl's videos" instead of an id.
        try {
          const p = s.parsed, ck = 'ch:' + (p.channelId || p.handle || p.legacy || '');
          if (p.kind === 'youtube-channel' && ck !== 'ch:' && !titleCache[ck] && !titleInflight[ck]) fetchYtChannelName(p).catch(() => {});
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:66', e); }
        if (s.label && !deckRawName(s.label, s.parsed.kind)) continue;
        const n = deckNameFor(s.url, s.label || '', s.parsed);
        if (n && n !== s.label) s.label = n;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:71', e); }
  }
  try {
    const __uscNames = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; deckFixSlotLabels(); return __uscNames.apply(this, arguments); };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:76', e); }
  setTimeout(() => { try { deckFixSlotLabels(); updateSlotChrome(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:77', e); } }, 0);
  try {
    if (window.__deck25) window.__deck25.qaNames = () => slots.slice(0, layoutCount).map((s) => s && s.parsed ? {
      label: s.label, chan: deckChanNameFor(s.url, s.parsed), ck: titleCache['ch:' + (s.parsed.channelId || s.parsed.handle || s.parsed.legacy || '')] || null, inflight: !!titleInflight['ch:' + (s.parsed.channelId || s.parsed.handle || s.parsed.legacy || '')], kind: s.parsed.kind
    } : null);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('104-friendly-names:82', e); }
