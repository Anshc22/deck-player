  // ═══ Lyrics panel + per-podcast speed/silence memory ═══
  // Lyrics (key-free LRCLIB) for whatever is playing: Spotify now-playing
  // first, else the active slot's label ("Artist — Title" split, else the
  // whole label as the title query). Per-feed speed already exists via
  // spdChanExtra (feed:/folder:/host: keys feed spdDefault); silence-skip
  // gets the same treatment here with sil*For(i) overrides the loop uses.
  const SILF_KEY = 'deck_silence_defaults_v1';
  function silFeedAll() {
    try { return JSON.parse(localStorage.getItem(SILF_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function silFeedSave(o) { try { localStorage.setItem(SILF_KEY, JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:11', e); } }
  function silFeedKey(i) {
    try { const ch = spdChan(i); return ch && ch.key ? String(ch.key) : null; } catch (e) { return null; }
  }
  function silFeedGet(i) {
    try {
      const k = silFeedKey(i);
      if (!k) return null;
      const o = silFeedAll();
      return o[k] || null;
    } catch (e) { return null; }
  }
  function silOnFor(i) {
    try { const f = silFeedGet(i); if (f && typeof f.on === 'boolean') return f.on; } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:24', e); }
    try { return silOn(); } catch (err) { return false; }
  }
  function silDbFor(i) {
    try { const f = silFeedGet(i); if (f && isFinite(f.db)) return f.db; } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:28', e); }
    try { return silDb(); } catch (err) { return -50; }
  }
  function silMsFor(i) {
    try { const f = silFeedGet(i); if (f && isFinite(f.ms)) return f.ms; } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:32', e); }
    try { return silMs(); } catch (err) { return 700; }
  }
  function silRateFor(i) {
    try { const f = silFeedGet(i); if (f && isFinite(f.rate)) return f.rate; } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:36', e); }
    try { return silRate(); } catch (err) { return 3; }
  }
  function silFeedSet(i, patch) {
    try {
      const k = silFeedKey(i);
      if (!k) { errorLine.textContent = 'No channel/feed known for this slot yet.'; return false; }
      const o = silFeedAll();
      o[k] = Object.assign({}, o[k] || {}, patch || {}, { ts: Date.now() });
      if (o[k].on == null && o[k].db == null) delete o[k];
      silFeedSave(o);
      return true;
    } catch (e) { return false; }
  }
  // ——— Lyrics ———
  const LYR_KEY = 'deck_lyrics_v1';
  function lyrCacheGet(a, t) {
    try {
      const m = JSON.parse(localStorage.getItem(LYR_KEY) || '{}') || {};
      return m[(a + '|' + t).toLowerCase()] || null;
    } catch (e) { return null; }
  }
  function lyrCachePut(a, t, entry) {
    try {
      const m = JSON.parse(localStorage.getItem(LYR_KEY) || '{}') || {};
      m[(a + '|' + t).toLowerCase()] = Object.assign({ at: Date.now() }, entry);
      const ks = Object.keys(m);
      if (ks.length > 60) ks.slice(0, ks.length - 60).forEach(k => delete m[k]);
      localStorage.setItem(LYR_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:65', e); }
  }
  async function lyrFetch(artist, title) {
    const hit = lyrCacheGet(artist, title);
    if (hit) return hit;
    const q = 'https://lrclib.net/api/get?artist_name=' + encodeURIComponent(artist || '') + '&track_name=' + encodeURIComponent(title || '');
    try {
      let txt = null;
      if (window.deck && window.deck.fetchText) {
        const r = await window.deck.fetchText(q);
        if (r && r.ok !== false && r.text) txt = r.text;
      } else {
        const r = await fetch(q, { headers: { Accept: 'application/json' } });
        if (r.ok) txt = await r.text();
      }
      if (!txt) return { ok: false, error: 'no answer' };
      const j = JSON.parse(txt);
      if (!j || (!j.plainLyrics && !j.syncedLyrics)) return { ok: false, error: 'no lyrics found' };
      const out = { ok: true, artist: j.artistName || artist, title: j.trackName || title, plain: j.plainLyrics || '', synced: j.syncedLyrics || '', dur: j.duration || 0 };
      lyrCachePut(artist, title, out);
      return out;
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 80) }; }
  }
  function lyrSplitTrackName() {
    // Returns {artist, title} from Spotify now-playing, else the active slot.
    try {
      if (typeof spTrackName === 'string' && spTrackName.indexOf('—') >= 0) {
        const parts = spTrackName.split('—');
        return { artist: parts[0].trim(), title: parts.slice(1).join('—').trim(), src: 'Spotify now playing' };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:95', e); }
    try {
      const s = slots[activeSlot];
      const lab = String((s && (s.customLabel || s.label)) || '');
      const m = lab.split(/\s+[—–-]\s+/);
      if (m.length >= 2) return { artist: m[0].trim(), title: m.slice(1).join(' ').trim(), src: 'Slot ' + (activeSlot + 1) };
      if (lab) return { artist: '', title: lab.slice(0, 80), src: 'Slot ' + (activeSlot + 1) };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:102', e); }
    return { artist: '', title: '', src: '' };
  }
  function lyrParseSynced(synced) {
    const out = [];
    String(synced || '').split('\n').forEach(l => {
      const m = l.match(/\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
      if (!m) return;
      out.push({ t: (+m[1]) * 60 + (+m[2]), text: m[3] });
    });
    return out;
  }
  async function deckLyricsOpen() {
    const q = lyrSplitTrackName();
    if (!q.title) { errorLine.textContent = 'Nothing recognizable playing — play a Spotify track or a labeled slot first.'; return false; }
    const bd = msModal('lyrModal', '<h2>Lyrics</h2><p class="hint" id="lyrSub">Looking up…</p><div class="ev-list lyr-list" id="lyrList"><div class="ms-empty">Loading…</div></div><div class="actions"><button type="button" class="primary" id="lyrClose">Done</button></div>', 'ms-modal');
    bd.querySelector('#lyrClose').addEventListener('click', () => bd.remove());
    const sub = bd.querySelector('#lyrSub'), box = bd.querySelector('#lyrList');
    sub.textContent = (q.artist ? q.artist + ' — ' : '') + q.title + (q.src ? ' · ' + q.src : '');
    const r = await lyrFetch(q.artist, q.title);
    if (!bd.isConnected) return true;
    if (!r.ok) {
      box.innerHTML = '<div class="ms-empty">No lyrics found (' + escHtml(r.error || '?') + '). Try the Spotify track title, or another song.</div>';
      return true;
    }
    const lines = r.synced ? lyrParseSynced(r.synced) : String(r.plain || '').split('\n').map(t => ({ t: null, text: t }));
    box.innerHTML = lines.filter(l => String(l.text || '').trim()).map((l, k) =>
      '<div class="tg-row lyr-line" data-k="' + k + '"' + (l.t != null ? ' data-t="' + Number(l.t) + '"' : '') + '><span class="tg-sp" style="flex:1">' + escHtml(l.text) + '</span></div>').join('') || '<div class="ms-empty">Empty lyrics.</div>';
    // Click a synced line to jump the active slot there.
    box.querySelectorAll('.lyr-line[data-t]').forEach(row => {
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => {
        try { pbSeek(activeSlot, parseFloat(row.dataset.t)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:134', e); }
      });
    });
    return true;
  }
  // Podcast memory card: speed default + silence profile for this feed.
  async function deckPodMemOpen() {
    const i = activeSlot;
    let ch = null;
    try { ch = spdChan(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:143', e); }
    if (!ch) { errorLine.textContent = 'Play a podcast / folder file first — the feed is not known yet.'; return false; }
    const cur = (() => { try { return slotSpeed(i); } catch (e) { return 1; } })();
    const f = silFeedGet(i) || {};
    const bd = msModal('podMemModal',
      '<h2>Podcast memory · ' + '</h2>' +
      '<div class="row"><label>Speed for this feed</label><select id="pmSpeed">' + [0.8, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(v => '<option value="' + v + '">' + v + '×</option>').join('') + '</select></div>' +
      '<div class="row"><label>Skip silence here</label><select id="pmSil"><option value="">Follow global</option><option value="1">On for this feed</option><option value="0">Off for this feed</option></select></div>' +
      '<div class="row"><label>Silence threshold</label><select id="pmDb"><option value="-60">−60 dB (true silence)</option><option value="-50">−50 dB</option><option value="-45">−45 dB</option><option value="-40">−40 dB (quiet talk too)</option></select></div>' +
      '<div class="row"><label>Skip speed here</label><select id="pmRate"><option value="2">2×</option><option value="3">3×</option><option value="4">4×</option></select></div>' +
      '<div class="actions"><button type="button" class="primary" id="pmSave">Save</button><button type="button" id="pmForget">Forget</button><button type="button" id="pmClose">Done</button></div>', 'ms-modal');
    try { bd.querySelector('h2').textContent = 'Podcast memory · ' + String(ch.name || '').slice(0, 40); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:154', e); }
    try {
      const o = spdAll(), cur0 = o.chan[ch.key];
      bd.querySelector('#pmSpeed').value = String((cur0 && cur0.v) || cur);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:158', e); }
    try { bd.querySelector('#pmSil').value = (f.on == null ? '' : (f.on ? '1' : '0')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:159', e); }
    try { bd.querySelector('#pmDb').value = String(f.db != null ? f.db : -50); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:160', e); }
    try { bd.querySelector('#pmRate').value = String(f.rate != null ? f.rate : 3); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:161', e); }
    bd.querySelector('#pmSave').addEventListener('click', () => {
      try {
        const v = parseFloat(bd.querySelector('#pmSpeed').value);
        if (isFinite(v)) spdSetChan(i, v);
        const sv = bd.querySelector('#pmSil').value;
        const patch = {
          on: sv === '' ? null : sv === '1',
          db: parseFloat(bd.querySelector('#pmDb').value),
          rate: parseFloat(bd.querySelector('#pmRate').value)
        };
        if (patch.on == null && !isFinite(patch.db)) { silFeedSet(i, null); }
        else silFeedSet(i, patch);
        try { pbSettingsFill(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:174', e); }
        errorLine.textContent = 'Remembered for ' + ch.name + '.';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:176', e); }
      bd.remove();
    });
    bd.querySelector('#pmForget').addEventListener('click', () => {
      try { spdSetChan(i, null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:180', e); }
      try {
        const o = silFeedAll();
        try { const k = silFeedKey(i); if (k) delete o[k]; } catch (err) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:183', err); }
        silFeedSave(o);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:185', e); }
      errorLine.textContent = 'Forgot feed memory for ' + ch.name + '.';
      bd.remove();
    });
    bd.querySelector('#pmClose').addEventListener('click', () => bd.remove());
    return true;
  }
  try {
    deckPaletteExtra.push(
      { label: 'Lyrics for the current track…', run: () => deckLyricsOpen(), hay: 'lyrics words sing along track song lrclib' },
      { label: 'Podcast memory: speed + silence for this feed…', run: () => deckPodMemOpen(), hay: 'podcast feed speed silence skip memory remember' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:197', e); }
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#lyrBtn')) {
      const b1 = document.createElement('button'); b1.type = 'button'; b1.id = 'lyrBtn'; b1.setAttribute('data-dm', '1');
      b1.textContent = 'Lyrics for the current track…'; b1.addEventListener('click', () => deckLyricsOpen()); menu.appendChild(b1);
      const b2 = document.createElement('button'); b2.type = 'button'; b2.id = 'podMemBtn'; b2.setAttribute('data-dm', '1');
      b2.textContent = 'Podcast memory…'; b2.addEventListener('click', () => deckPodMemOpen()); menu.appendChild(b2);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:206', e); }
  try {
    Object.assign(window.__deck25, {
      lyricsOpen: () => deckLyricsOpen(),
      lyricsOf: (a, t) => lyrFetch(a, t),
      podMem: () => deckPodMemOpen(),
      silFeed: (i) => silFeedGet(typeof i === 'number' ? i : activeSlot),
      silFeedSet: (i, p) => silFeedSet(typeof i === 'number' ? i : activeSlot, p)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('136-lyrics-podcast:215', e); }
