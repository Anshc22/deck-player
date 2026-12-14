  // ═══ Polish batch: channel names, live titles, queue v2, previews, layout ═══

  // ——— Channel display names (never a URL) ———
  // Labels saved from a pasted link ("twitch.tv/hutch", "youtube.com/@Eido",
  // "Twitch · hutch") are shown as the channel's own display name. Twitch /
  // Kick names come from their public APIs once and are cached; YouTube
  // channels use the name Deck already learned (channel previews, titles),
  // else the Proper-Cased handle.
  const DCN_KEY = 'deck_chan_names_v1';
  let deckChanNames = {};
  try { deckChanNames = JSON.parse(localStorage.getItem(DCN_KEY) || '{}') || {}; } catch (e) { deckChanNames = {}; }
  let dcnSaveT = 0, dcnPaintT = 0, dcnPaintFirst = 0;
  function deckChanNameSet(key, name) {
    try {
      name = String(name || '').trim().slice(0, 60);
      if (!key || !name || deckChanNames[key] === name) return;
      deckChanNames[key] = name;
      try { if (typeof deckChanLabelCache !== 'undefined' && deckChanLabelCache) deckChanLabelCache[key] = name; } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:18', e); }
      clearTimeout(dcnSaveT);
      dcnSaveT = setTimeout(() => { try { localStorage.setItem(DCN_KEY, JSON.stringify(deckChanNames)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:20', e); } }, 800);
      // Names arrive one fetch at a time (about a second apart), and each
      // repaint rebuilds every favorite and queue row: paint once the burst
      // settles, and at least every 5 s while it lasts — not once per name.
      clearTimeout(dcnPaintT);
      const now = Date.now();
      if (!dcnPaintFirst) dcnPaintFirst = now;
      dcnPaintT = setTimeout(() => { dcnPaintFirst = 0; deckNamesRepaint(); }, Math.max(0, Math.min(1500, dcnPaintFirst + 5000 - now)));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:23', e); }
  }
  function deckChanKey(url) {
    try {
      const p = parseUrl(url || '');
      if (!p) return '';
      if (p.kind === 'twitch' && p.channel) return 'twitch:' + String(p.channel).toLowerCase();
      if (p.kind === 'kick' && p.channel) return 'kick:' + String(p.channel).toLowerCase();
      if (p.kind === 'youtube-channel') return 'yt:' + String(p.channelId || p.handle || p.legacy || '').toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:32', e); }
    return '';
  }
  // "twitch.tv/hutch", "https://kick.com/x", "youtube.com/@x", "Twitch · hutch"
  function deckUrlish(t) {
    const s = String(t || '').trim();
    if (!s) return false;
    if (/^(https?:\/\/)?(www\.|m\.)?(twitch\.tv|kick\.com|youtube\.com|youtu\.be|rumble\.com|trovo\.live)\//i.test(s)) return true;
    if (/^(Twitch|Kick|YouTube)\s*·\s*\S+$/i.test(s)) return true;
    return false;
  }
  function deckChanDisplay(url) {
    try {
      const k = deckChanKey(url);
      if (k && deckChanNames[k]) return deckChanNames[k];
      let n = '';
      try { if (typeof deckChanNameFor === 'function') n = deckChanNameFor(url) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:48', e); }
      if (n && !deckUrlish(n)) return n;
      const p = parseUrl(url || '') || {};
      const raw = p.channel || p.handle || '';
      if (raw) return typeof deckProperCase === 'function' ? deckProperCase(raw) : raw;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:53', e); }
    return '';
  }
  try {
    const __dflNames = deckFriendlyLabel;
    deckFriendlyLabel = function(url, label) {
      try {
        const p = parseUrl(url || '');
        if (p && DECK_CHANNEL_KINDS[p.kind]) {
          const lab = String(label || '').trim();
          const login = String(p.channel || p.handle || '').toLowerCase();
          if (!lab || deckUrlish(lab) || (login && lab.toLowerCase() === login)) {
            const n = deckChanDisplay(url);
            if (n) return n;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:69', e); }
      const r = __dflNames.apply(this, arguments);
      try {
        if (deckUrlish(r)) { const n = deckChanDisplay(url); if (n) return n; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:73', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:76', e); }
  // Stored labels: fix them once so every surface (chips, tooltips, palette,
  // menus, exports) reads the name, not the link.
  function deckFixStoredLabels() {
    const fix = (arr) => {
      let n = 0;
      (arr || []).forEach((it) => {
        try {
          if (!it || !it.url || !it.label || !deckUrlish(it.label)) return;
          const p = parseUrl(it.url);
          if (!p || !DECK_CHANNEL_KINDS[p.kind]) return;
          const nm = deckChanDisplay(it.url);
          if (nm && nm !== it.label) { it.label = nm; n++; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:89', e); }
      });
      return n;
    };
    try { if (fix(favorites)) { saveFavorites(); try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:93', e); } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:93', e); }
    try { if (fix(recent)) { saveRecent(); try { if (typeof renderChips === 'function') renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:94', e); } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:94', e); }
    try { if (fix(ytQueue)) { saveQueue(); try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:95', e); } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:95', e); }
  }
  function deckNamesRepaint() {
    try { deckFixStoredLabels(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:98', e); }
    try { renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:99', e); }
    try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:100', e); }
  }
  // Fetch missing Twitch / Kick display names (one at a time, once each).
  async function deckChanNamesFill() {
    if (!window.deck) return;
    const urls = [];
    const seen = {};
    const add = (u) => { const k = deckChanKey(u); if (k && !deckChanNames[k] && !seen[k] && /^(twitch|kick):/.test(k)) { seen[k] = 1; urls.push([k, u]); } };
    try { (favorites || []).forEach(f => f && add(f.url)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:108', e); }
    try { (ytQueue || []).forEach(q => q && add(q.url)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:109', e); }
    try { (recent || []).forEach(r => r && add(r.url)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:110', e); }
    for (const [k, u] of urls.slice(0, 40)) {
      try {
        const p = parseUrl(u) || {};
        if (k.indexOf('twitch:') === 0 && window.deck.twitchPublic) {
          const r = await window.deck.twitchPublic({ op: 'user', login: String(p.channel).toLowerCase() });
          if (r && r.ok && r.name) deckChanNameSet(k, r.name);
        } else if (k.indexOf('kick:') === 0 && window.deck.fetchJson) {
          const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel));
          const un = r && r.data && r.data.user && r.data.user.username;
          if (un) deckChanNameSet(k, un);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:122', e); }
    }
  }
  setTimeout(() => { try { deckFixStoredLabels(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:125', e); } deckChanNamesFill().catch(() => {}); }, 3500);

  // ——— Live stream titles ———
  // 53's live poll records the current stream title (Twitch / Kick from their
  // APIs, YouTube from the live video's title). Kept apart from liveMeta,
  // which several pollers overwrite without a title.
  const deckLiveTitles = {};
  let dltPaintT = 0;
  function deckLiveTitleChanged(url, title) {
    try {
      if (title) deckLiveTitles[url] = String(title);
      clearTimeout(dltPaintT);
      dltPaintT = setTimeout(() => { try { deckQueueV2(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:137', e); } }, 300);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:138', e); }
  }
  try { deckLiveTitleChanged = deckHookable('liveTitle', deckLiveTitleChanged); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:140', e); }   // hooks: 01a
  function deckLiveTitle(url) {
    try {
      // Only an explicit offline drops the title (slot loads flip the status briefly).
      if (liveStatus[url] === 'off') return '';
      return deckLiveTitles[url] || ((liveMeta[url] || {}).title) || (ytLiveVideo[url] && titleCache[ytLiveVideo[url]]) || '';
    } catch (e) { return ''; }
  }
  // A live channel's current picture: Twitch's rolling preview, YouTube's
  // live video thumbnail. (Kick has no stable public preview URL.)
  function deckLiveThumb(url) {
    try {
      const p = parseUrl(url || '');
      if (!p) return '';
      const bust = Math.floor(Date.now() / 300000);
      if (p.kind === 'twitch' && p.channel) return 'https://static-cdn.jtvnw.net/previews-ttv/live_user_' + encodeURIComponent(String(p.channel).toLowerCase()) + '-320x180.jpg?t=' + bust;
      if (p.kind === 'youtube-channel') { const v = ytLiveVideo[url]; if (v) return 'https://i.ytimg.com/vi/' + v + '/mqdefault_live.jpg?t=' + bust; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:157', e); }
    return '';
  }
  // What a muted preview of a live channel should load.
  function deckLivePreviewUrl(url) {
    try {
      const p = parseUrl(url || '');
      if (p && p.kind === 'youtube-channel' && ytLiveVideo[url]) return 'https://www.youtube.com/watch?v=' + ytLiveVideo[url];
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:165', e); }
    return url;
  }

  // ——— Media queue v2 ———
  // Two-line rows: a 16:9 picture (video thumbnail, live preview, or the
  // channel avatar) with the position and a LIVE pill on it; the real title
  // (the channel name for channel links) on up to two lines; broadcast,
  // viewers and progress underneath; actions appear on hover. Built from the
  // elements the other parts already wired (checkbox, ▶ ⧉ × ⊘, viewers,
  // meta), so their behavior is untouched.
  function deckQueueRowTitle(item) {
    try {
      const p = parseUrl(item.url || '') || {};
      if (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube-channel') return deckQueueLabel(item);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:180', e); }
    let t = '';
    try { t = deckLiveTitle(item.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:182', e); }
    if (t) return t;
    try {
      const p = parseUrl(item.url || '') || {};
      if (DECK_CHANNEL_KINDS[p.kind]) return deckFriendlyLabel(item.url, item.label);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:187', e); }
    try { if (typeof fullTitle === 'function') { const f = fullTitle(item); if (f && !deckUrlish(f) && !/^https?:\/\//i.test(f)) return f; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:188', e); }
    try { return deckFriendlyLabel(item.url, item.label); } catch (e) { return String(item.label || ''); }
  }
  function deckQueueRowChannel(item) {
    try {
      const p = parseUrl(item.url || '') || {};
      if (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube-channel') return deckLiveTitle(item.url) || (liveStatus[item.url] === 'off' ? 'Offline' : '');
      if (DECK_CHANNEL_KINDS[p.kind]) return deckLiveTitle(item.url) ? deckChanDisplay(item.url) : (liveStatus[item.url] === 'off' ? 'Offline' : '');
      const vi = (typeof deckVinfoGet === 'function' && deckVinfoGet(item.url)) || {};
      if (vi.channel) return vi.channel;
      if (typeof deckChanNameFor === 'function') return deckChanNameFor(item.url) || '';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:199', e); }
    return '';
  }
  function deckQueueV2() {
    try {
      if (typeof queueList === 'undefined' || !queueList) return;
      const rows = deckQueueRows();
      rows.forEach((row, idx) => {
        try {
          const item = ytQueue[idx];
          if (!item) return;
          const live = liveStatus[item.url] === 'on';
          const title = deckQueueRowTitle(item);
          const cn = deckQueueRowChannel(item);
          const picture=(live?deckLiveThumb(item.url):'')||deckTipThumb(item.url)||'';
          // Unchanged rows are skipped: same item, position, live state, title,
          // channel and thumbnail, and no decorator has dropped a new element
          // straight onto the row since the last pass.
          const sig = idx + '' + item.url + '' + live + '' + title + '' + cn + '' + picture;
          if (row._q2sig === sig && row.classList.contains('q2') && !row.querySelector(':scope > :is(.q-sel, img.q-thumb, .dk-avp, .q-label, .q-viewers, .q-meta, .watched-badge, button)')) return;
          row._q2sig = sig;
          row.classList.add('q2');
          row.classList.toggle('q2-is-live', live);
          // Picture
          let media = row.querySelector(':scope > .q2-media');
          if (!media) {
            media = document.createElement('div');
            media.className = 'q2-media';
            row.insertBefore(media, row.firstChild);
          }
          const sel = row.querySelector(':scope > .q-sel');
          if (sel) media.appendChild(sel);
          const thumb = row.querySelector(':scope > img.q-thumb');
          const avp = row.querySelector(':scope > .dk-avp');
          let pic = media.querySelector('img.q2-pic');
          if (thumb) { thumb.classList.add('q2-pic'); media.insertBefore(thumb, media.firstChild); pic = thumb; }
          else if (picture) {
            if (!pic) { pic = document.createElement('img'); pic.className = 'q2-pic'; pic.alt = ''; pic.loading = 'lazy'; media.insertBefore(pic, media.firstChild); pic.onerror = () => { try { pic.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:234', e); } }; }
            if (pic.getAttribute('src') !== picture) pic.src = picture;
          }
          if (avp) { avp.classList.add('q2-av'); media.appendChild(avp); }
          media.classList.toggle('q2-has-pic', !!media.querySelector('img.q2-pic'));
          let num = media.querySelector('.q2-idx');
          if (!num) { num = document.createElement('span'); num.className = 'q2-idx'; media.appendChild(num); }
          num.textContent = String(idx + 1);
          let pill = media.querySelector('.q2-live');
          if (live && !pill) { pill = document.createElement('span'); pill.className = 'q2-live'; pill.textContent = 'LIVE'; media.appendChild(pill); }
          else if (!live && pill) pill.remove();
          // Text
          let body = row.querySelector(':scope > .q2-body');
          if (!body) { body = document.createElement('div'); body.className = 'q2-body'; media.insertAdjacentElement('afterend', body); }
          const lab = row.querySelector('.q-label');
          if (lab && lab.parentElement !== body) body.insertBefore(lab, body.firstChild);
          const tt = lab && lab.querySelector('.q-title');
          if (tt && tt.textContent !== title) tt.textContent = title;
          let sub = body.querySelector(':scope > .q2-sub');
          if (!sub) { sub = document.createElement('div'); sub.className = 'q2-sub'; body.appendChild(sub); }
          let ch = sub.querySelector('.q2-chan');
          if (!ch) { ch = document.createElement('span'); ch.className = 'q2-chan'; sub.insertBefore(ch, sub.firstChild); }
          if (ch.textContent !== cn) ch.textContent = cn;
          ch.hidden = !cn;
          const vv = row.querySelector(':scope > .q-viewers');
          if (vv) sub.appendChild(vv);
          const meta = row.querySelector(':scope > .q-meta');
          if (meta) sub.appendChild(meta);
          // Legacy/late decorators append progress to the row itself. Keep
          // it with the metadata so old grid placement cannot add empty tracks.
          const watched = row.querySelector(':scope > .watched-badge');
          if (watched) sub.appendChild(watched);
          // Actions
          let acts = row.querySelector(':scope > .q2-acts');
          if (!acts) { acts = document.createElement('div'); acts.className = 'q2-acts'; row.appendChild(acts); }
          row.querySelectorAll(':scope > button').forEach((b) => acts.appendChild(b));
          // Tooltip: the full title + channel, never the URL.
          const tip = title + (cn && cn !== title ? '\n' + cn : '');
          if (lab) lab.title = tip + '\nClick: play in the active slot · drag onto a slot';
          row.title = tip;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:276', e); }
      });
      // Header count.
      try {
        const head = document.querySelector('#queuePanel > .q-head:not(.q-tools)');
        if (head) {
          let c = head.querySelector('.q-count');
          if (!c) { c = document.createElement('em'); c.className = 'q-count'; const first = head.querySelector(':scope > span'); if (first) first.insertAdjacentElement('afterend', c); else head.insertBefore(c, head.firstChild); }
          const n = (ytQueue || []).length;
          const nl = (ytQueue || []).filter(q => q && liveStatus[q.url] === 'on').length;
          c.textContent = n ? String(n) + (nl ? ' · ' + nl + ' live' : '') : '';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:288', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:289', e); }
  }
  try {

    deckHook('renderQueue', '157-polish-batch-__rqV2', function(next, args) { const __rqV2 = function() { return next(Array.from(arguments)); }; return (function() { const r = __rqV2.apply(this, arguments); try { deckQueueV2(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:293', e); } return r; }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:294', e); }
  try {
    if (typeof deckQueuePaintViewers === 'function') {
      const __qpvV2 = deckQueuePaintViewers;
      deckQueuePaintViewers = function() { const r = __qpvV2.apply(this, arguments); try { deckQueueV2(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:298', e); } return r; };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:300', e); }
  // Live state flips (badge poll) and late titles: repaint the queue rows.
  deckEvery(20000, () => { try { deckQueueV2(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:302', e); } });
  window.addEventListener('deck-media-info',event=>{const urls=new Set((event.detail?.urls||[]).map(deckVinfoKey));if(deckQueueRows().some(row=>urls.has(deckVinfoKey(row._qurl))))deckQueueV2();});
  if (typeof deckBootDone !== 'undefined' && deckBootDone) { try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:303', e); } }

  // ——— Muted previews in every hover preview panel ———
  // The hover card (videos, channels, queue / Up Next rows) plays the video
  // in its picture, muted, for a few seconds — the same engine the grids use.
  let tipPrevAt = 0, tipPrevUrl = '';
  function deckTipPreviewArm(tipEl, el) {
    try {
      if (!tipEl || !el || typeof deckHoverPreviewImg !== 'function') return;
      let img = null, url = '', item = null;
      const lr = tipEl.querySelector('.mt-liverow[data-drag-url]');
      if (lr && lr.querySelector('img')) { img = lr.querySelector('img'); url = lr.getAttribute('data-drag-url'); item = { live: true }; }
      if (!img) {
        const th = tipEl.querySelector('img.mt-thumb');
        if (th) { img = th; url = el.getAttribute('data-tip-url') || ''; }
      }
      if (!img) {
        const th = tipEl.querySelector('img.tip-thumb');
        if (th) {
          img = th;
          url = el.getAttribute('data-tip-url') || el.dataset.url || el._qurl || '';
          if (!url) { const host = el.closest && el.closest('[data-url]'); if (host) url = host.getAttribute('data-url'); }
        }
      }
      if (!img || !url) return;
      let p = null;
      try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:329', e); }
      if (!p) return;
      if (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube-channel') {
        try { if (liveStatus[url] !== 'on' && !(item && item.live)) return; } catch (e) { return; }
        url = deckLivePreviewUrl(url);
        try { p = parseUrl(url) || p; } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:334', e); }
        item = { live: true };
      } else if (p.kind === 'youtube') item = Object.assign({ watching: true }, item || {});
      // A repaint of the same card resumes at once instead of re-waiting.
      const again = tipPrevUrl === url && performance.now() - tipPrevAt < 3000;
      tipPrevUrl = url; tipPrevAt = performance.now();
      deckHoverPreviewImg(img, url, item, again ? 0 : 450);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:341', e); }
  }

  // ——— Home layout: drag panels into any order, resize every column / section ———
  // Stage row: Queue, Up next and Chat each carry a grip (⠿) in their header —
  // drag it left / right past the other panels or the video area to move it.
  // Queue and Up next get a width handle on the side facing the video (chat
  // already has one; the stage height handle sits under the slots).
  // Library: every section title has a grip to move it up / down, and a
  // handle under it to set its height (double-click: back to auto).
  // Layout → Reset arrangement (palette) puts everything back.
  const LAY_KEY = 'deck_layout_v2';
  const LAY_PANELS = ['queuePanel', 'relatedPanel', 'players', 'chatPanel'];
  const LAY_W = [['queuePanel', '--deck-queue-w', 300], ['relatedPanel', '--deck-rel-w', 280]];
  function layGet() { try { return JSON.parse(localStorage.getItem(LAY_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function laySet(patch) { const v = Object.assign(layGet(), patch); try { localStorage.setItem(LAY_KEY, JSON.stringify(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:356', e); } return v; }
  function layOrder() {
    const o = layGet().order;
    return Array.isArray(o) && o.length === LAY_PANELS.length && LAY_PANELS.every(id => o.indexOf(id) >= 0) ? o : null;
  }
  // Keep the heading, favorites inspector and a small content viewport usable.
  // The rest scrolls inside a sized section, regardless of its item count.
  let layReelSizeFrame = 0;
  const layReelObserved = new Set();
  const layReelResize = new ResizeObserver(() => layReelSizeSoon());
  function layReelSizeSoon() {
    if (!layReelSizeFrame) layReelSizeFrame = requestAnimationFrame(layReelSize);
  }
  function layReelSize() {
    layReelSizeFrame = 0;
    const observed = new Set(), plans = [];
    document.querySelectorAll('#libraryBody > .reel').forEach(reel => {
      const head = reel.querySelector(':scope > .reel-label');
      if (head) observed.add(head);
      const inspector = reel.querySelector(':scope > .fav-inspector');
      if (inspector) observed.add(inspector);
      if (!reel.getClientRects().length || reel.classList.contains('reel-collapsed')) return;
      const chrome = [head,inspector].filter(el => el?.getClientRects().length).reduce((sum,el) => {
        const style = getComputedStyle(el);
        return sum + el.getBoundingClientRect().height + (parseFloat(style.marginTop)||0) + (parseFloat(style.marginBottom)||0);
      },0);
      const min = Math.ceil(Math.max(88,chrome + 64));
      plans.push({reel, value:min + 'px'});
    });
    layReelObserved.forEach(el => { if (!observed.has(el)) { layReelResize.unobserve(el); layReelObserved.delete(el); } });
    observed.forEach(el => { if (!layReelObserved.has(el)) { layReelObserved.add(el); layReelResize.observe(el); } });
    plans.forEach(({reel,value}) => { if (reel.style.getPropertyValue('--lay-min-h') !== value) reel.style.setProperty('--lay-min-h',value); });
    // Batch all reel height reads after style writes to prevent interleaved forced layouts.
    const ariaReads = [];
    for (const {reel} of plans) {
      const handle = reel.querySelector(':scope > .lay-vrz');
      if (handle) ariaReads.push({ reel, handle, height: Math.round(reel.getBoundingClientRect().height), min: parseFloat(reel.style.getPropertyValue('--lay-min-h')) || 88 });
    }
    for (const { reel, handle, height, min } of ariaReads) {
      deckAttr(handle,'aria-valuemin',min);deckAttr(handle,'aria-valuemax',Math.max(1200,height,min));
      deckAttr(handle,'aria-valuenow',height);deckAttr(handle,'aria-valuetext',reel.classList.contains('lay-h') ? height+' pixels' : 'Automatic height');
    }
  }
  function layReelAria(reel) {
    const handle = reel.querySelector(':scope > .lay-vrz'); if (!handle) return;
    const height = Math.round(reel.getBoundingClientRect().height), min = parseFloat(reel.style.getPropertyValue('--lay-min-h'))||88;
    deckAttr(handle,'aria-valuemin',min);deckAttr(handle,'aria-valuemax',Math.max(1200,height,min));
    deckAttr(handle,'aria-valuenow',height);deckAttr(handle,'aria-valuetext',reel.classList.contains('lay-h') ? height+' pixels' : 'Automatic height');
  }
  function layApply() {
    try {
      const stage = document.getElementById('stage');
      if (!stage) return;
      const L = layGet();
      LAY_W.forEach(([id, v, def]) => { const w = L.w && L.w[id]; document.documentElement.style.setProperty(v, (w || def) + 'px'); });
      const ord = layOrder();
      const all = LAY_PANELS.concat(['resizer', 'qResizer', 'relResizer']);
      if (!ord) {
        stage.classList.remove('deck-custom-order');
        all.forEach(id => { const el = document.getElementById(id); if (el) el.style.order = ''; });
      } else {
        stage.classList.add('deck-custom-order');
        stage.classList.remove('snap-chat-left');
        ord.forEach((id, k) => { const el = document.getElementById(id); if (el) el.style.order = String(k * 10); });
      }
      // Each width handle sits on its panel's side facing the video.
      const o = ord || LAY_PANELS;
      const pk = o.indexOf('players');
      const place = (rzId, panelId) => {
        const rz = document.getElementById(rzId);
        if (!rz) return;
        const k = o.indexOf(panelId);
        if (ord) rz.style.order = String(k * 10 + (k < pk ? 5 : -5));
      };
      place('qResizer', 'queuePanel'); place('relResizer', 'relatedPanel'); place('resizer', 'chatPanel');
      // Library sections.
      const body = document.getElementById('libraryBody');
      if (body) {
        const lo = Array.isArray(L.lib) ? L.lib : [];
        Array.from(body.querySelectorAll(':scope > .reel[id]')).forEach((r) => {
          const k = lo.indexOf(r.id);
          r.style.order = k >= 0 ? String(k) : '';
          const h = L.h && L.h[r.id];
          r.classList.toggle('lay-h', !!h);
          r.style.setProperty('--lay-h', h ? h + 'px' : '');
        });
        body.classList.toggle('lay-lib-order', lo.length > 0);
        layReelSizeSoon();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:400', e); }
  }
  function layGrip(title) {
    const g = document.createElement('span');
    g.className = 'lay-grip';
    g.title = title;
    g.setAttribute('aria-hidden', 'true');
    g.textContent = '⠿';
    return g;
  }
  // Generic pointer drag: onMove(dx, dy, e), onEnd(e).
  function layDrag(el, onStart, onMove, onEnd) {
    window.DeckDragControls.bind(el, { start: e => {
      const ctx = onStart ? onStart(e) : null;
      document.body.classList.add('lay-dragging');
      return ctx;
    }, move: (ctx,ev,dx,dy) => onMove(dx,dy,ev,ctx), end: (ctx,ev) => {
      document.body.classList.remove('lay-dragging');
      onEnd?.(ev,ctx);
    } });
  }
  function layWire() {
    try {
      const stage = document.getElementById('stage');
      if (!stage || stage._layWired) return;
      stage._layWired = true;
      // Width handles for Queue / Up next.
      LAY_W.forEach(([id, v, def]) => {
        const panel = document.getElementById(id);
        if (!panel) return;
        const rzId = id === 'queuePanel' ? 'qResizer' : 'relResizer';
        if (document.getElementById(rzId)) return;
        const rz = document.createElement('div');
        rz.id = rzId;
        rz.className = 'resizer lay-rz';
        rz.title = 'Drag to resize · double-click to reset';
        panel.insertAdjacentElement('afterend', rz);
        layDrag(rz, () => {
          const r = panel.getBoundingClientRect();
          const pel = document.getElementById('players');
          const pr = pel ? pel.getBoundingClientRect() : { left: window.innerWidth / 2 };
          return { w: r.width, dir: r.left < pr.left ? 1 : -1, max: deckPanelMaxW(r.width) };
        }, (dx, dy, e, c) => {
          const w = Math.round(Math.max(160, Math.min(c.max, c.w + c.dir * dx)));
          document.documentElement.style.setProperty(v, w + 'px');
          c.cur = w;
        }, (e, c) => {
          if (c && c.cur) { const L = layGet(); laySet({ w: Object.assign({}, L.w, { [id]: c.cur }) }); }
        });
        rz.addEventListener('dblclick', () => { const L = layGet(); const w = Object.assign({}, L.w); delete w[id]; laySet({ w }); layApply(); });
      });
      // Panel grips.
      const heads = [['queuePanel', '#queuePanel > .q-head:not(.q-tools)'], ['relatedPanel', '#relatedPanel > .q-head'], ['chatPanel', '#chatPanel > .chat-header']];
      heads.forEach(([id, sel]) => {
        const head = document.querySelector(sel);
        if (!head || head.querySelector(':scope > .lay-grip')) return;
        const g = layGrip('Drag to move this panel left or right');
        head.insertBefore(g, head.firstChild);
        let marker = null;
        layDrag(g, () => {
          const panel = document.getElementById(id);
          panel.classList.add('lay-moving');
          marker = document.createElement('div');
          marker.className = 'lay-drop-marker';
          document.body.appendChild(marker);
          return { panel };
        }, (dx, dy, e, c) => {
          // Insertion point among the other visible panels (by their centers).
          const others = (layOrder() || LAY_PANELS).filter(x => x !== id).map(x => document.getElementById(x)).filter(el => el && el.offsetParent !== null);
          const sorted = others.map(el => ({ el, r: el.getBoundingClientRect() })).sort((a, b) => a.r.left - b.r.left);
          let at = sorted.length;
          for (let k = 0; k < sorted.length; k++) if (e.clientX < sorted[k].r.left + sorted[k].r.width / 2) { at = k; break; }
          c.at = at; c.sorted = sorted;
          const sr = stage.getBoundingClientRect();
          const xLine = at < sorted.length ? sorted[at].r.left - 7 : (sorted.length ? sorted[sorted.length - 1].r.right + 5 : sr.left);
          marker.style.cssText = 'left:' + Math.round(xLine) + 'px;top:' + Math.round(sr.top) + 'px;height:' + Math.round(sr.height) + 'px';
        }, (e, c) => {
          try { marker && marker.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:487', err); }
          try { c.panel.classList.remove('lay-moving'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:488', err); }
          if (!c || c.at == null) return;
          // Visible order → full order (hidden panels keep their relative spot).
          const vis = c.sorted.map(s => s.el.id);
          vis.splice(c.at, 0, id);
          const base = (layOrder() || LAY_PANELS).filter(x => vis.indexOf(x) < 0);
          const full = vis.concat(base.filter(x => x !== id));
          laySet({ order: full });
          // Chat beside the video on the left means chat-left for the rest of Deck.
          try { localStorage.setItem('deck_chat_snap', full.indexOf('chatPanel') < full.indexOf('players') ? 'left' : 'right'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:497', err); }
          layApply();
          errorLine.textContent = 'Layout saved — drag a ⠿ grip again to move it, or Ctrl+K → Reset layout arrangement.';
        });
      });
      layWireLibrary();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:503', e); }
  }
  function layWireLibrary() {
    try {
      const body = document.getElementById('libraryBody');
      if (!body) return;
      body.querySelectorAll(':scope > .reel[id]').forEach((reel) => {
        const lab = reel.querySelector(':scope > .reel-label');
        if (!lab || lab.querySelector(':scope > .lay-grip')) return;
        const g = layGrip('Drag to move this section up or down');
        lab.insertBefore(g, lab.firstChild);
        let marker = null;
        layDrag(g, () => {
          reel.classList.add('lay-moving');
          marker = document.createElement('div');
          marker.className = 'lay-drop-marker lay-h-marker';
          document.body.appendChild(marker);
          return {};
        }, (dx, dy, e, c) => {
          const others = Array.from(body.querySelectorAll(':scope > .reel[id]')).filter(r => r !== reel && r.offsetParent !== null).map(el => ({ el, r: el.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top);
          let at = others.length;
          for (let k = 0; k < others.length; k++) if (e.clientY < others[k].r.top + others[k].r.height / 2) { at = k; break; }
          c.at = at; c.others = others;
          const br = body.getBoundingClientRect();
          const yLine = at < others.length ? others[at].r.top - 4 : (others.length ? others[others.length - 1].r.bottom + 2 : br.top);
          marker.style.cssText = 'left:' + Math.round(br.left) + 'px;top:' + Math.round(yLine) + 'px;width:' + Math.round(br.width) + 'px';
        }, (e, c) => {
          try { marker && marker.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:530', err); }
          reel.classList.remove('lay-moving');
          if (!c || c.at == null) return;
          const ids = c.others.map(o => o.el.id);
          ids.splice(c.at, 0, reel.id);
          // Hidden sections keep a spot at the end.
          Array.from(body.querySelectorAll(':scope > .reel[id]')).forEach(r => { if (ids.indexOf(r.id) < 0) ids.push(r.id); });
          laySet({ lib: ids });
          layApply();
        });
        // Height handle under the section.
        if (!reel.querySelector(':scope > .lay-vrz')) {
          const h = document.createElement('div');
          h.className = 'lay-vrz';
          const name = lab.querySelector('.reel-title')?.textContent.trim() || 'library';
          h.title = 'Drag to resize this section · ↑ / ↓ to adjust · Home or double-click: fit content';
          h.tabIndex = 0;h.setAttribute('role','separator');h.setAttribute('aria-orientation','horizontal');h.setAttribute('aria-controls',reel.id);h.setAttribute('aria-label','Resize '+name+' section');
          h.innerHTML = '<span class="lay-resize-hit" aria-hidden="true"><span>↕</span><span>Resize</span></span>';
          reel.appendChild(h);
          const setHeight = (height,max=1200) => {
            const min = parseFloat(reel.style.getPropertyValue('--lay-min-h')) || 88;
            const v = Math.round(Math.max(min, Math.min(Math.max(max,min),height)));
            reel.classList.add('lay-h');
            reel.style.setProperty('--lay-h', v + 'px');
            layReelAria(reel);return v;
          };
          const saveHeight = height => { const L=layGet();laySet({h:Object.assign({},L.h,{[reel.id]:height})}); };
          const resetHeight = () => { const hh=Object.assign({},layGet().h);delete hh[reel.id];laySet({h:hh});reel.scrollTop=0;layApply(); };
          layDrag(h, () => { h.classList.add('dragging');return { h: reel.getBoundingClientRect().height }; }, (dx, dy, e, c) => {
            c.cur = setHeight(c.h+dy,Math.max(1200,c.h));
          }, (e, c) => {
            h.classList.remove('dragging');if (c && c.cur) saveHeight(c.cur);
          });
          h.addEventListener('dblclick',resetHeight);
          h.addEventListener('keydown',e => {
            if(!['ArrowUp','ArrowDown','PageUp','PageDown','Home'].includes(e.key))return;
            e.preventDefault();e.stopPropagation();if(e.key==='Home'){resetHeight();return;}
            const height=reel.getBoundingClientRect().height,step=e.key.startsWith('Page')?80:e.shiftKey?64:16;
            saveHeight(setHeight(height+(/Up$/.test(e.key)?-step:step),Math.max(1200,height)));
          });
        }
      });
      layReelSizeSoon();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:557', e); }
  }
  function layReset() {
    try { localStorage.removeItem(LAY_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:560', e); }
    layApply();
    errorLine.textContent = 'Layout arrangement reset.';
    return true;
  }
  // The Settings chat-position choice wins over a dragged arrangement.
  try {
    if (typeof applyChatSnap === 'function') {
      const __acsLay = applyChatSnap;
      applyChatSnap = function(mode) {
        const r = __acsLay.apply(this, arguments);
        try {
          const o = layOrder();
          if (o) {
            const rest = o.filter(x => x !== 'chatPanel');
            const pk = rest.indexOf('players');
            rest.splice(mode === 'left' ? pk : pk + 1, 0, 'chatPanel');
            laySet({ order: rest });
            layApply();
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:580', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:584', e); }
  setTimeout(() => { layWire(); layApply(); }, 1200);
  setTimeout(() => { layWireLibrary(); layApply(); }, 6000);
  try { new MutationObserver(() => { clearTimeout(layWire._t); layWire._t = setTimeout(() => { layWireLibrary(); layApply(); }, 400); }).observe(document.getElementById('libraryBody') || document.body, { childList: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:587', e); }
  try {
    deckPaletteExtra.push({ label: 'Reset layout arrangement (panel order, widths, section heights)', run: () => layReset(), hay: 'layout reset arrangement panel order width height drag move resize' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:590', e); }

  try {
    Object.assign(window.__deck25, {
      layout: () => layGet(),
      layoutSet: (p) => { laySet(p); layApply(); return layGet(); },
      layoutReset: () => layReset(),
      chanDisplay: (u) => deckChanDisplay(u),
      liveTitle: (u) => deckLiveTitle(u),
      queueV2: () => { deckQueueV2(); return document.querySelectorAll('#queueList .queue-item.q2').length; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('157-polish-batch:601', e); }
