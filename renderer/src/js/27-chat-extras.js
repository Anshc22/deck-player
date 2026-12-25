  // -- Emotes (Twitch Helix + 7TV + Kick CDN + YouTube emoji) + badges --
  // All key-free except Twitch Helix (needs Client-ID + connected account);
  // everything degrades to 7TV / Kick-CDN / plain text when unavailable.
  const EMOTE_KEY = 'deck_emotes_v1';
  let __emoteData = null, emoteSaveTimer = 0, emoteDirty = false;
  function emoteCacheEnsure() {
    if (__emoteData) return __emoteData;
    try { __emoteData = JSON.parse(localStorage.getItem(EMOTE_KEY) || '{}') || {}; } catch (e) { __emoteData = {}; }
    return __emoteData;
  }
  const emoteCache = new Proxy({}, {
    get(_t, p) { return emoteCacheEnsure()[p]; },
    set(_t, p, v) { emoteCacheEnsure()[p] = v; return true; },
    deleteProperty(_t, p) { return delete emoteCacheEnsure()[p]; },
    has(_t, p) { return p in emoteCacheEnsure(); },
    ownKeys() { return Reflect.ownKeys(emoteCacheEnsure()); },
    getOwnPropertyDescriptor(_t, p) { return Object.getOwnPropertyDescriptor(emoteCacheEnsure(), p); }
  });
  function saveEmoteCacheNow() {
    clearTimeout(emoteSaveTimer); emoteSaveTimer = 0;
    if (!__emoteData || !emoteDirty) return;
    emoteDirty = false;
    try {
      const ks = Object.keys(__emoteData);
      if (ks.length > 120) ks.slice(0, ks.length - 120).forEach(k => delete __emoteData[k]);
      localStorage.setItem(EMOTE_KEY, JSON.stringify(__emoteData));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:12', e); }
  }
  function saveEmoteCache() {
    emoteDirty = true;
    clearTimeout(emoteSaveTimer);
    emoteSaveTimer = setTimeout(saveEmoteCacheNow, 1500);
  }
  window.addEventListener('pagehide', saveEmoteCacheNow);
  function emoteFresh(e, ttl) {
    // Older builds persisted failed requests as empty sets with a week-long
    // TTL. Only a confirmed successful response may cache an empty set.
    return e && (!e.map || Object.keys(e.map).length || e.emptyOk) && (Date.now() - (e.ts || 0) < (ttl || 86400000));
  }
  const emoteLoads = new Map();
  let deckEmoteRevision = 0;
  async function emoteLoadMap(key, ttl, load) {
    const cache = emoteCacheEnsure();
    const hit = cache[key];
    if (emoteFresh(hit, ttl)) return hit.map || {};
    if (emoteLoads.has(key)) return emoteLoads.get(key);
    const pending = (async () => {
      try {
        const map = await load();
        if (map) {
          if (JSON.stringify(map) !== JSON.stringify(hit && hit.map)) deckEmoteRevision++;
          cache[key] = { map, ts: Date.now(), emptyOk: true }; saveEmoteCache(); return map;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:32', e); }
      return (hit && hit.map) || {};
    })();
    emoteLoads.set(key, pending);
    try { return await pending; } finally { emoteLoads.delete(key); }
  }
  async function emoteJson(url) {
    if (!window.deck || !window.deck.fetchJson) return null;
    const r = await window.deck.fetchJson(url);
    return r && r.ok ? r.data : null;
  }
  async function twitchHelix(path) {
    if (!window.deck || !window.deck.fetchJson || !twitchClientId()) return null;
    try {
      const r = await window.deck.fetchJson('https://api.twitch.tv/helix/' + path);
      if (r && r.ok && r.data) return r.data;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:48', e); }
    return null;
  }
  async function twitchUserId(login) {
    const key = 'twid:' + String(login || '').toLowerCase();
    const hit = emoteCache[key];
    if (emoteFresh(hit, 7 * 86400000) && hit.id) return hit.id;
    try {
      const r = await twitchGql('query { user(login: "' + String(login).toLowerCase().replace(/"/g, '') + '") { id } }', {}, undefined);
      const id = twitchGqlData(r) && twitchGqlData(r).user && twitchGqlData(r).user.id;
      if (id) { emoteCache[key] = { id, ts: Date.now() }; saveEmoteCache(); return id; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:59', e); }
    return null;
  }
  async function ensureTwitchGlobalEmotes() {
    return emoteLoadMap('tw-global', 7 * 86400000, async () => {
      const d = await twitchHelix('chat/emotes/global');
      if (!d || !Array.isArray(d.data)) return null;
      const map = {};
      d.data.forEach(e => { if (e.name && e.id) map[e.name] = 'https://static-cdn.jtvnw.net/emoticons/v2/' + e.id + '/default/dark/1.0'; });
      return map;
    });
  }
  async function ensureTwitchChannelEmotes(login) {
    login = String(login || '').toLowerCase();
    if (!login) return {};
    return emoteLoadMap('tw-ch:' + login, 86400000, async () => {
      const uid = await twitchUserId(login);
      if (!uid) return null;
      const d = await twitchHelix('chat/emotes?broadcaster_id=' + encodeURIComponent(uid));
      if (!d || !Array.isArray(d.data)) return null;
      const map = {};
      d.data.forEach(e => { if (e.name && e.id) map[e.name] = 'https://static-cdn.jtvnw.net/emoticons/v2/' + e.id + '/default/dark/1.0'; });
      return map;
    });
  }
  function sevenUrl(em) {
    try {
      const host = em && em.data && em.data.host && em.data.host.url;
      const files = em && em.data && em.data.host && em.data.host.files;
      if (!host || !files || !files.length) return null;
      const f = files.find(x => x.format === 'WEBP') || files.find(x => x.format === 'AVIF') || files[0];
      return (host.startsWith('//') ? 'https:' + host : host) + '/' + (f.name || '1x.webp');
    } catch (e) { return null; }
  }
  async function fetchSevenSet(setId) {
    if (!setId) return null;
    try {
      const data = await emoteJson('https://7tv.io/v3/emote-sets/' + encodeURIComponent(setId));
      if (!data || !Array.isArray(data.emotes)) return null;
      const map = {};
      data.emotes.forEach(e => {
        const u = sevenUrl(e);
        if (e && e.name && u) map[e.name] = u;
      });
      return map;
    } catch (e) { return null; }
  }
  async function ensureSevenGlobal() {
    return emoteLoadMap('7tv-global', 7 * 86400000, () => fetchSevenSet('global'));
  }
  async function ensureSevenChannel(platform, numId) {
    const key = '7tv-' + platform + ':' + numId;
    if (!numId) return {};
    return emoteLoadMap(key, 86400000, async () => {
      const data = await emoteJson('https://7tv.io/v3/users/' + platform + '/' + encodeURIComponent(numId));
      if (!data) return null;
      return data.emote_set && data.emote_set.id ? fetchSevenSet(data.emote_set.id) : {};
    });
  }
  async function ensureBttvGlobal() {
    return emoteLoadMap('bttv-global', 7 * 86400000, async () => {
      const data = await emoteJson('https://api.betterttv.net/3/cached/emotes/global');
      if (!Array.isArray(data)) return null;
      const map = {};
      data.forEach(e => {
          if (e && e.code && e.id) map[e.code] = 'https://cdn.betterttv.net/emote/' + e.id + '/2x';
      });
      return map;
    });
  }
  async function ensureBttvChannel(broadcasterId) {
    const key = 'bttv-twitch:' + (broadcasterId || '');
    if (!broadcasterId) return {};
    return emoteLoadMap(key, 86400000, async () => {
      const d = await emoteJson('https://api.betterttv.net/3/cached/users/twitch/' + encodeURIComponent(broadcasterId));
      if (!d || !Array.isArray(d.channelEmotes) || !Array.isArray(d.sharedEmotes)) return null;
      const map = {};
      d.channelEmotes.concat(d.sharedEmotes).forEach(e => {
          if (e && e.code && e.id) map[e.code] = 'https://cdn.betterttv.net/emote/' + e.id + '/2x';
      });
      return map;
    });
  }
  function ffzSetsToMap(data) {
    const map = {};
    try {
      const sets = (data && data.sets) || {};
      Object.keys(sets).forEach(k => {
        ((sets[k] && sets[k].emoticons) || []).forEach(e => {
          const u = e && e.urls && (e.urls['2'] || e.urls['2x'] || e.urls['1'] || e.urls['1x']);
          if (e && e.name && u) map[e.name] = (String(u).indexOf('//') === 0 ? 'https:' + u : u);
        });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:152', e); }
    return map;
  }
  async function ensureDggEmotes() {
    const hit = emoteCache['dgg'];
    if (emoteFresh(hit, 86400000)) return (hit && hit.map) || {};
    let map = (hit && hit.map) || {};
    try {
      let text = '';
      if (window.deck && window.deck.fetchText) {
        const r = await window.deck.fetchText('https://cdn.destiny.gg/emotes/emotes.json');
        text = (r && r.text) || '';
      } else {
        const r = await fetch('https://cdn.destiny.gg/emotes/emotes.json', { headers: { Accept: 'application/json' } });
        text = await r.text();
      }
      const arr = JSON.parse(text || '[]');
      const fresh = {};
      (Array.isArray(arr) ? arr : []).forEach(e => {
        try {
          const code = String((e && e.prefix) || '').trim();
          const img = e && e.image && e.image[0] && e.image[0].url;
          if (code && img) fresh[code] = String(img);
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:175', err); }
      });
      if (Object.keys(fresh).length) map = fresh;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:178', e); }
    emoteCache['dgg'] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function ensureFfzGlobal() {
    return emoteLoadMap('ffz-global', 7 * 86400000, async () => {
      const data = await emoteJson('https://api.frankerfacez.com/v1/set/global');
      return data && data.sets ? ffzSetsToMap(data) : null;
    });
  }
  async function ensureFfzChannel(broadcasterId) {
    const key = 'ffz-twitch:' + (broadcasterId || '');
    if (!broadcasterId) return {};
    return emoteLoadMap(key, 86400000, async () => {
      const data = await emoteJson('https://api.frankerfacez.com/v1/room/id/' + encodeURIComponent(broadcasterId));
      return data && data.sets ? ffzSetsToMap(data) : null;
    });
  }
  async function ensureTwitchBadgeSets(broadcasterId) {    const key = 'tw-badge:' + (broadcasterId || 'global');
    const hit = emoteCache[key];
    if (emoteFresh(hit, 7 * 86400000)) return hit.map || {};
    const map = {};
    const put = (d) => ((d && d.data) || []).forEach(s => {
      ((s && s.versions) || []).forEach(v => {
        if (s.set_id && v.id && v.image_url_1x) {
          map[s.set_id + ':' + v.id] = v.image_url_2x || v.image_url_1x;
        }
      });
    });
    put(await twitchHelix('chat/badges/global'));
    if (broadcasterId) put(await twitchHelix('chat/badges?broadcaster_id=' + encodeURIComponent(broadcasterId)));
    emoteCache[key] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function twitchVodOwner(vid) {
    try {
      const d = await twitchHelix('videos?id=' + encodeURIComponent(vid));
      const v = d && d.data && d.data[0];
      if (v && v.user_id) return { login: v.user_login || null, id: v.user_id };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:217', e); }
    try {
      const r = await twitchGql('query { video(id: "' + String(vid).replace(/"/g, '') + '") { owner { login } } }', {}, undefined);
      const o = twitchGqlData(r) && twitchGqlData(r).video && twitchGqlData(r).video.owner;
      if (o && o.login) {
        const id = await twitchUserId(o.login);
        return { login: o.login, id };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:225', e); }
    return { login: null, id: null };
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function deckFmtDur(d) {
    try {
      if (d == null || d === '') return '';
      if (typeof d === 'number' && isFinite(d)) { var ss = Math.round(d); var hh = Math.floor(ss / 3600), mm = Math.floor((ss % 3600) / 60); ss = ss % 60; return (hh ? hh + 'h' : '') + (mm ? mm + 'm' : '') + (ss + 's'); }
      return String(d);
    } catch (e) { return String(d == null ? '' : d); }
  }
  function deckFmtDate(t) {
    try {
      if (!t) return '';
      var d = new Date(t);
      if (isNaN(d)) return String(t).slice(0, 10);
      return deckDate(d);
    } catch (e) { return ''; }
  }
  // Tooltips must stay readable: long URLs are shortened (full value is still
  // copyable via right-click → Copy URL).
  function deckShortUrl(u) {
    const s = String(u || '');
    if (s.length <= 64) return s;
    const head = s.slice(0, 46);
    const tail = s.slice(-12);
    return head + '…' + tail;
  }
  function deckSlotEmotes(i) {
    const map = {};
    try {
      const g7 = emoteCache['7tv-global'];
      if (g7 && g7.map) Object.assign(map, g7.map);
      const gb = emoteCache['bttv-global'];
      if (gb && gb.map) Object.assign(map, gb.map);
      const gf = emoteCache['ffz-global'];
      if (gf && gf.map) Object.assign(map, gf.map);
      const gt = emoteCache['tw-global'];
      if (gt && gt.map) Object.assign(map, gt.map);
      const s = slots[i];
      const kind = s && s.parsed && s.parsed.kind;
      if (kind === 'twitch' && s.parsed.channel) {
        const c = emoteCache['tw-ch:' + s.parsed.channel.toLowerCase()];
        if (c && c.map) Object.assign(map, c.map);
        const s7 = emoteCache['7tv-twitch:' + (s._twId || '')];
        if (s7 && s7.map) Object.assign(map, s7.map);
        const sb = emoteCache['bttv-twitch:' + (s._twId || '')];
        if (sb && sb.map) Object.assign(map, sb.map);
        const sf = emoteCache['ffz-twitch:' + (s._twId || '')];
        if (sf && sf.map) Object.assign(map, sf.map);
      } else if (kind === 'twitch-vod' && s._twLogin) {
        const c = emoteCache['tw-ch:' + String(s._twLogin).toLowerCase()];
        if (c && c.map) Object.assign(map, c.map);
        const s7 = emoteCache['7tv-twitch:' + (s._twId || '')];
        if (s7 && s7.map) Object.assign(map, s7.map);
        const sb = emoteCache['bttv-twitch:' + (s._twId || '')];
        if (sb && sb.map) Object.assign(map, sb.map);
        const sf = emoteCache['ffz-twitch:' + (s._twId || '')];
        if (sf && sf.map) Object.assign(map, sf.map);
      } else if (kind === 'kick' || kind === 'kick-vod') {
        const slug = String((s.parsed && s.parsed.channel) || (s.parsed && s.parsed.video && kickChatMeta[s.parsed.video] && kickChatMeta[s.parsed.video].channelSlug) || '').toLowerCase();
        if (slug) {
          const kc = emoteCache['kick-ch:' + slug];
          if (kc && kc.map) Object.assign(map, kc.map);
        }
        const chId = s._kickId || null;
        if (chId) {
          const s7 = emoteCache['7tv-kick:' + chId];
          if (s7 && s7.map) Object.assign(map, s7.map);
        }
      }
      // DGG emotes (KYSNOW and friends): destiny.gg pages, destiny's
      // Twitch/Kick rooms, and any slot actually reading DGG.
      try {
        const ch = String((s && s.parsed && s.parsed.channel) || '').toLowerCase();
        const dggFed = kind === 'destiny' || ((kind === 'twitch' || kind === 'kick') && ch === 'destiny') ||
          (typeof deckDggApplies === 'function' && deckDggApplies(s));
        if (dggFed) {
          const d = emoteCache['dgg'];
          if (d && d.map && Object.keys(d.map).length) Object.assign(map, d.map);
          else {
            try {
              ensureDggEmotes().then(() => {
                try { if (typeof deckLcRenderSoon === 'function') deckLcRenderSoon(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:305', e); }
                try { if (typeof renderMergedChat === 'function') renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:306', e); }
              }).catch(() => {});
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:308', e); }
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:311', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:312', e); }
    return map;
  }
  function deckEmotify(text, map) {
    const safe = escHtml(text);
    if (!map) return deckLinkify(safe);
    return safe.split(/(\s+)/).map(tok => {
      if (/^\s+$/.test(tok)) return tok;
      // Strings only: "constructor" / "toString" in a message resolve to
      // Object.prototype functions, not emotes.
      let u = map[tok];
      if (typeof u !== 'string' && tok.length > 2 && tok.charAt(0) === ':' && tok.charAt(tok.length - 1) === ':') {
        u = map[tok.slice(1, -1)];
      }
      if (typeof u === 'string' && u) return '<img class="vem" src="' + escHtml(u) + '" alt="' + escHtml(tok) + '" title="' + escHtml(tok) + '" loading="lazy">';
      return deckLinkify(tok);
    }).join('');
  }
  // Chat URLs become real links (open in system browser). Input is already
  // HTML-escaped here, so decode entities back for the href.
  function deckLinkify(tok) {
    if (!tok || tok.indexOf('http') < 0) return tok;
    return tok.replace(/https?:\/\/[^\s<>"']+/g, (u) => {
      let url = u, trail = '';
      const m = url.match(/[.,;:!?]+$/);
      if (m) { trail = m[0]; url = url.slice(0, -trail.length); }
      if (url.endsWith(')') && (url.split('(').length <= url.split(')').length)) { url = url.slice(0, -1); trail = ')' + trail; }
      if (url.length < 9) return u;
      const raw = url.replace(/&amp;/g, '&');
      if (!/^https?:\/\//i.test(raw)) return u;
      return '<a class="chat-link" href="' + escHtml(raw) + '" target="_blank" rel="noopener" data-url="' + escHtml(raw) + '">' + url + '</a>' + trail;
    });
  }
  function kickInlineEmotes(text) {
    const parts = [];
    let last = 0;
    // Kick emits both [emote:ID:NAME] and [emote:IDNAME] (the second form is
    // what saved/replayed chat often contains). Support both, plus an ID-only
    // token, so every chat surface can show the picture instead of the token.
    const re = /\[emote:(\d+)(?::([^\]]+)|([A-Za-z_][^\]]*))?\]/g;
    let m;
    while ((m = re.exec(text))) {
      const name = m[2] || m[3] || m[1];
      parts.push(text.slice(last, m.index));
      parts.push('KICKEMOTE' + m[1] + ':' + name + '');
      last = m.index + m[0].length;
    }
    parts.push(text.slice(last));
    return parts.join('');
  }
  // Role badges as icons (not text): subscriber/mod/VIP/etc. render as a
  // small SVG glyph with the full name kept in the tooltip. Unknown badge
  // kinds get a generic dot glyph — never a text pill.
  const DECK_BADGE_ICONS = {
    verified: { c: '#8a93a1', t: 'Verified', d: 'M8 1a7 7 0 100 14A7 7 0 008 1zm3.4 5.1l-4.2 4.7-1.9-1.9-1 1 2.9 2.9 5.2-5.7z' },
    owner: { c: '#e91916', t: 'Channel owner', d: 'M8 8a3 3 0 100-6 3 3 0 000 6zM2 15c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5z' },
    creator: { c: '#e91916', t: 'Channel owner', d: 'M8 8a3 3 0 100-6 3 3 0 000 6zM2 15c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5z' },    subscriber: { c: '#a970ff', t: 'Subscriber', d: 'M8 1.5l2.1 4.6 5 .5-3.8 3.4 1 4.9L8 12.4l-4.3 2.5 1-4.9L.9 6.6l5-.5z' },
    sub: { c: '#a970ff', t: 'Subscriber', d: 'M8 1.5l2.1 4.6 5 .5-3.8 3.4 1 4.9L8 12.4l-4.3 2.5 1-4.9L.9 6.6l5-.5z' },
    member: { c: '#2ba640', t: 'Member', d: 'M8 1.5l2.1 4.6 5 .5-3.8 3.4 1 4.9L8 12.4l-4.3 2.5 1-4.9L.9 6.6l5-.5z' },
    moderator: { c: '#34d17b', t: 'Moderator', d: 'M8 1l6 2.2v4.6c0 3.9-2.5 6.3-6 7-3.5-.7-6-3.1-6-7V3.2z' },
    mod: { c: '#34d17b', t: 'Moderator', d: 'M8 1l6 2.2v4.6c0 3.9-2.5 6.3-6 7-3.5-.7-6-3.1-6-7V3.2z' },
    vip: { c: '#e0059b', t: 'VIP', d: 'M8 1.5L13 6 8 14.5 3 6z' },
    broadcaster: { c: '#e91916', t: 'Broadcaster', d: 'M2.5 12.5L1.5 5l3.8 2.6L8 3l2.7 4.6L14.5 5l-1 7.5zM2.5 13.5h11V15h-11z' },
    streamer: { c: '#e91916', t: 'Broadcaster', d: 'M2.5 12.5L1.5 5l3.8 2.6L8 3l2.7 4.6L14.5 5l-1 7.5zM2.5 13.5h11V15h-11z' },
    partner: { c: '#9147ff', t: 'Partner', d: 'M8 1a7 7 0 100 14A7 7 0 008 1zm3.4 5.1l-4.2 4.7-1.9-1.9-1 1 2.9 2.9 5.2-5.7z' },
    staff: { c: '#8a93a3', t: 'Staff', d: 'M14.5 2.5a4.6 4.6 0 00-6.1 6.1L2 15l1 1 6.4-6.4a4.6 4.6 0 006.1-6.1l-2.9 2.9-1.6-.7-.7-1.6z' },
    admin: { c: '#8a93a3', t: 'Staff', d: 'M14.5 2.5a4.6 4.6 0 00-6.1 6.1L2 15l1 1 6.4-6.4a4.6 4.6 0 006.1-6.1l-2.9 2.9-1.6-.7-.7-1.6z' },
    founder: { c: '#ff9f1c', t: 'Founder', d: 'M6.5 1h3l-.7 4.2a3.4 3.4 0 11-1.6 0zM8 8.2a2.3 2.3 0 100 4.6 2.3 2.3 0 000-4.6z' },
    turbo: { c: '#29b6f6', t: 'Turbo', d: 'M9.5 1L3.5 9H7l-1 6 6-8.5H8.5z' },
    prime: { c: '#29b6f6', t: 'Prime', d: 'M9.5 1L3.5 9H7l-1 6 6-8.5H8.5z' },
    premium: { c: '#29b6f6', t: 'Prime', d: 'M9.5 1L3.5 9H7l-1 6 6-8.5H8.5z' },
    bits: { c: '#7b5cff', t: 'Cheer', d: 'M8 1l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM4 13.5h8v1.5H4z' },
    bit: { c: '#7b5cff', t: 'Cheer', d: 'M8 1l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM4 13.5h8v1.5H4z' },
    cheer: { c: '#7b5cff', t: 'Cheer', d: 'M8 1l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM4 13.5h8v1.5H4z' },
    cheerer: { c: '#7b5cff', t: 'Cheer', d: 'M8 1l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM4 13.5h8v1.5H4z' },
    anonymouscheerer: { c: '#7b5cff', t: 'Cheer', d: 'M8 1l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM4 13.5h8v1.5H4z' },
    subgiftleader: { c: '#4da3ff', t: 'Gift', d: 'M2.5 6h11v8h-11zM1.5 3.5h13V6h-13zM7 3.5h2V14H7zM8 1.5c.8 0 2 .8 2 1.7H6c0-.9 1.2-1.7 2-1.7z' },
    subgifter: { c: '#4da3ff', t: 'Gift', d: 'M2.5 6h11v8h-11zM1.5 3.5h13V6h-13zM7 3.5h2V14H7zM8 1.5c.8 0 2 .8 2 1.7H6c0-.9 1.2-1.7 2-1.7z' },
    gift: { c: '#4da3ff', t: 'Gift', d: 'M2.5 6h11v8h-11zM1.5 3.5h13V6h-13zM7 3.5h2V14H7zM8 1.5c.8 0 2 .8 2 1.7H6c0-.9 1.2-1.7 2-1.7z' },
    hype: { c: '#ff6b1a', t: 'Hype', d: 'M8.5 1S13 4.5 13 8.5a4.5 4.5 0 01-9 0c0-1.6.8-2.9 1.6-4 .3 1.1 1 1.9 1 1.9S7 4 8.5 1z' },
    hypetrain: { c: '#ff6b1a', t: 'Hype', d: 'M8.5 1S13 4.5 13 8.5a4.5 4.5 0 01-9 0c0-1.6.8-2.9 1.6-4 .3 1.1 1 1.9 1 1.9S7 4 8.5 1z' },
    artist: { c: '#b388ff', t: 'Artist', d: 'M8 1.5S13 7 13 10.5a5 5 0 01-10 0C3 7 8 1.5 8 1.5z' }
  };
  function deckBadgeIcon(name) {
    try {
      const k = String(name || '').toLowerCase().replace(/[^a-z]/g, '');
      const e = DECK_BADGE_ICONS[k];
      if (!e) return null;
      return '<span class="vbd-ico" style="color:' + e.c + '" title="' + escHtml(e.t) + '"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="' + e.d + '"/></svg></span>';
    } catch (err) { return null; }
  }
  // Generic dot glyph for badge kinds with no icon: visible + hoverable,
  // never a text label.
  function deckBadgeIconGeneric(name) {
    try {
      const t = String(name || 'badge').slice(0, 24);
      return '<span class="vbd-ico vbd-unknown" title="' + escHtml(t) + '"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/></svg></span>';
    } catch (err) { return ''; }
  }
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      badgeIcon: (name) => deckBadgeIcon(name),
      richMsg: (m, i) => { try { return deckRichMsg(m, typeof i === 'number' ? i : activeSlot); } catch (e) { return ''; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:410', e); }
  function deckRichMsg(m, slotIdx) {
    try {
      const map = deckSlotEmotes(slotIdx);
      let badges = '';
      const list = (m && m.badges) || [];
      let bmap = {};
      try {
        const bk = 'tw-badge:' + ((slots[slotIdx] && slots[slotIdx]._twId) || 'global');
        bmap = ((emoteCache[bk] || {}).map) || {};
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:420', e); }
      list.forEach(b => {
        if (b.img) badges += '<img class="vbd" alt="" src="' + escHtml(b.img) + '" title="' + escHtml(b.name || 'badge') + '" loading="lazy">';
        else if (b.pill) badges += (deckBadgeIcon(b.pill) || deckBadgeIcon(b.name) || deckBadgeIconGeneric(b.name || b.pill));
        else if (b.set) {
          const u = bmap[b.set + ':' + b.ver] || bmap[b.set + ':1'];
          if (u) badges += '<img class="vbd" alt="" src="' + escHtml(u) + '" title="' + escHtml(b.set) + '" loading="lazy">';
          else {
            const nice = { broadcaster: 'STREAMER', moderator: 'MOD', vip: 'VIP', subscriber: 'SUB', partner: 'PARTNER', staff: 'STAFF', premium: 'PRIME', turbo: 'TURBO', bits: 'CHEER', 'anonymous-cheerer': 'CHEER', founder: 'FOUNDER', 'sub-gifter': 'GIFT', 'sub-gift-leader': 'GIFT', HypeTrain: 'HYPE', 'hype-train': 'HYPE', artist: 'ARTIST' }[b.set] || String(b.set).toUpperCase().slice(0, 10);
            badges += deckBadgeIcon(b.set) || deckBadgeIcon(nice) || deckBadgeIconGeneric(b.set + (b.ver && b.ver !== '1' ? ' ' + b.ver : ''));
          }
        }
      });
      let body = String((m && (m._twText || m.text)) || '');
      body = kickInlineEmotes(body);
      body = deckEmotify(body, map);
      body = body.replace(/KICKEMOTE(\d+):([^]+)/g, function(mm, id, name) {
        return '<img class="vem" src="https://files.kick.com/emotes/' + encodeURIComponent(id) + '/fullsize" alt=":' + escHtml(name) + ':" title=":' + escHtml(name) + ':" loading="lazy">';
      });
      body = body.replace(/\{emoji:([^}]+)\}/g, function(mm, nm) {
        const u = map && map[':' + nm + ':'];
        if (u) return '<img class="vem" src="' + escHtml(u) + '" alt="' + escHtml(nm) + '" loading="lazy">';
        return escHtml(nm);
      });
      let replyHtml = '';
      try {
        if (m && m.reply && m.reply.id) {
          replyHtml = '<div class="vc-reply" data-mid="' + escHtml(m.reply.id) + '" title="Jump to parent message">↩ <b>' +
            escHtml(m.reply.user || '?') + '</b> ' + escHtml(String(m.reply.body || '').slice(0, 90)) + '</div>';
        }
      } catch (e) { replyHtml = ''; }
      const safeCol = (m && typeof m.color === 'string' && /^#[0-9a-f]{3,8}$|^hsl\(\d{1,3},\s*\d{1,3}%,\s*\d{1,3}%\)$/i.test(m.color.trim())) ? m.color.trim() : 'inherit';
      return '<span class="vc-t">' + escHtml(fmtTime(m.t)) + '</span>' + badges +
        '<span class="vc-u" style="color:' + escHtml(safeCol) + '">' + escHtml((m && m.user) || '???') + '</span>' +
        replyHtml +
        '<span class="vc-m">: ' + body + '</span>';
    } catch (e) {
      return '<span class="vc-t">' + escHtml(fmtTime(m.t)) + '</span><span class="vc-m">' + escHtml(((m && m.user) || '?') + ': ' + ((m && m.text) || '')) + '</span>';
    }
  }
  // Chat links: open Deck's link action dialog beside the link (with Open in new slot,
  // Read website in Deck / Play, Media queue/library, Open in browser, Copy link).
  function deckHandleChatLinkEvent(e) {
    try {
      const t = e.target;
      const a = t && t.closest ? t.closest('a.chat-link') : null;
      if (!a) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const u = a.getAttribute('data-url') || a.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(u)) return;
      if (typeof deckLinkMenuOpen === 'function') {
        try { if (typeof chatLinkPreview !== 'undefined' && chatLinkPreview && chatLinkPreview.hide) chatLinkPreview.hide(); } catch (_e) { deckDebugCatch('27-chat-extras', _e); }
        deckLinkMenuOpen({
          anchorRect: a.getBoundingClientRect(),
          url: u,
          label: (a.textContent || u).trim(),
          source: 'chat'
        });
      } else if (window.deck && window.deck.openExternal) {
        window.deck.openExternal(u);
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:468', err); }
  }
  document.addEventListener('click', deckHandleChatLinkEvent, true);
  document.addEventListener('contextmenu', deckHandleChatLinkEvent, true);
  // The shared controller handles comment links and detached Deck panels too.
  const chatLinkPreview = window.DeckChatLinkPreviews.install({
    load: url => window.deck.linkPreview(url),
    open: url => window.deck.openExternal(url)
  });
  function deckNoteChatRerender() { chatLinkPreview.refresh(); }
  async function ensureSlotChatAssets(i) {
    const s = slots[i];
    if (!s || !s.parsed) return false;
    const kind = s.parsed.kind;
    let changed = false;
    try {
      await Promise.allSettled([ensureSevenGlobal(), ensureBttvGlobal(), ensureFfzGlobal()]);
      if (kind === 'twitch' || kind === 'twitch-vod') {
        let login = kind === 'twitch' ? s.parsed.channel : (s._twLogin || null);
        if (kind === 'twitch-vod' && !login && s.parsed.video) {
          const o = await twitchVodOwner(s.parsed.video);
          if (o.login) { s._twLogin = login = o.login; }
          if (o.id) { s._twId = o.id; changed = true; }
        }
        if (kind === 'twitch' && !s._twId && login) {
          const id = await twitchUserId(login);
          if (id) { s._twId = id; changed = true; }
        }
        if (twitchClientId()) {
          await Promise.allSettled([ensureTwitchGlobalEmotes(), login ? ensureTwitchChannelEmotes(login) : null, ensureTwitchBadgeSets(s._twId || null)]);
          changed = true;
        }
        if (s._twId) {
          const results = await Promise.allSettled([ensureSevenChannel('twitch', s._twId), ensureBttvChannel(s._twId), ensureFfzChannel(s._twId)]);
          if (results.some(r => r.status === 'fulfilled' && Object.keys(r.value).length)) changed = true;
        } else if (login) {
          const id = await twitchUserId(login);
          if (id) { s._twId = id; changed = true; }
        }
      } else if (kind === 'kick' || kind === 'kick-vod') {
        let chId = s._kickId || null;
        const slug = String((kind === 'kick' ? s.parsed.channel : (s.parsed.channel || (s.parsed.video && kickChatMeta[s.parsed.video] && kickChatMeta[s.parsed.video].channelSlug))) || '').toLowerCase();
        if ((!chId || !emoteCache['kick-ch:' + slug]) && slug && window.deck && window.deck.fetchJson) {
          try {
            const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug));
            const uid = r && r.data && (r.data.user_id || (r.data.user && r.data.user.id));
            if (uid) { s._kickId = chId = String(uid); changed = true; }
            const rawEmotes = (r && r.data && (r.data.emotes || (r.data.chatroom && r.data.chatroom.emotes))) || [];
            if (Array.isArray(rawEmotes) && rawEmotes.length) {
              const kmap = {};
              rawEmotes.forEach(em => {
                if (em && em.id && em.name) kmap[String(em.name)] = 'https://files.kick.com/emotes/' + encodeURIComponent(String(em.id)) + '/fullsize';
              });
              if (Object.keys(kmap).length) {
                emoteCache['kick-ch:' + slug] = { map: kmap, ts: Date.now() };
                saveEmoteCache();
                changed = true;
              }
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:609', e); }
        }
        if (!chId && kind === 'kick-vod' && s.parsed.video && kickChatMeta[s.parsed.video] && kickChatMeta[s.parsed.video].channelId) {
          s._kickId = chId = String(kickChatMeta[s.parsed.video].channelId);
        }
        if (chId) {
          const m7 = await ensureSevenChannel('kick', chId);
          if (Object.keys(m7).length) changed = true;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:620', e); }
    return changed;
  }
  // ——— Saved chat logs: emotes ———
  // A log line has no slot, so the sets live chat used are found again by
  // platform + channel name. The line also carries what a name lookup cannot
  // find: e = { word: Twitch emote id | image URL } (native Twitch emotes of
  // any channel, YouTube custom emoji).
  function deckLogEmoteMap(plat, chan) {
    const map = {};
    const put = (k) => { const e = emoteCache[k]; if (e && e.map) Object.assign(map, e.map); };
    const c = String(chan || '').toLowerCase();
    ['7tv-global', 'bttv-global', 'ffz-global', 'tw-global'].forEach(put);
    if (!plat || plat === 'twitch') {
      put('tw-ch:' + c);
      const id = emoteCache['twid:' + c] && emoteCache['twid:' + c].id;
      if (id) ['7tv-twitch:', 'bttv-twitch:', 'ffz-twitch:'].forEach(p => put(p + id));
    } else if (plat === 'kick') {
      const id = emoteCache['kickid:' + c] && emoteCache['kickid:' + c].id;
      if (id) put('7tv-kick:' + id);
    }
    if (plat === 'dgg' || c === 'destiny') put('dgg');
    return map;
  }
  async function deckLogKickId(slug) {
    const key = 'kickid:' + slug, hit = emoteCache[key];
    if (emoteFresh(hit, 7 * 86400000) && hit.id) return hit.id;
    try {
      const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug));
      const id = r && r.data && (r.data.user_id || (r.data.user && r.data.user.id));
      if (id) { emoteCache[key] = { id: String(id), ts: Date.now() }; saveEmoteCache(); return String(id); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:logkick', e); }
    return null;
  }
  // Fetch (or reuse cached) sets for the channels on screen; true when new
  // emotes arrived and the rows should be painted again. A failed lookup
  // (offline, unknown channel) is not retried on every search keystroke.
  const deckLogEmoteTried = new Map();
  const deckLogTry = (k) => { const at = deckLogEmoteTried.get(k); if (at && Date.now() - at < 600000) return false; deckLogEmoteTried.set(k, Date.now()); return true; };
  async function deckLogEmotesLoad(pairs) {
    const before = deckEmoteRevision + '|' + Object.keys(emoteCache).length;
    try {
      const jobs = [];
      if (deckLogTry('global')) {
        jobs.push(ensureSevenGlobal(), ensureBttvGlobal(), ensureFfzGlobal());
        if (twitchClientId()) jobs.push(ensureTwitchGlobalEmotes());
      }
      const seen = new Set();
      (pairs || []).slice(0, 12).forEach(([plat, chan]) => {
        const c = String(chan || '').toLowerCase().trim();
        if (!c || !/^[a-z0-9_.-]{2,40}$/.test(c) || seen.has(plat + '|' + c)) return;
        seen.add(plat + '|' + c);
        if (!deckLogTry(plat + '|' + c)) return;
        if (!plat || plat === 'twitch') {
          jobs.push((async () => {
            const id = await twitchUserId(c);
            await Promise.allSettled([twitchClientId() ? ensureTwitchChannelEmotes(c) : null, id ? ensureSevenChannel('twitch', id) : null, id ? ensureBttvChannel(id) : null, id ? ensureFfzChannel(id) : null]);
          })());
        } else if (plat === 'kick') {
          jobs.push(deckLogKickId(c).then(id => (id ? ensureSevenChannel('kick', id) : null)));
        }
        if (plat === 'dgg' || c === 'destiny') jobs.push(ensureDggEmotes());
      });
      await Promise.allSettled(jobs);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:logload', e); }
    return before !== deckEmoteRevision + '|' + Object.keys(emoteCache).length;
  }
  function deckLogMsgHtml(x, map) {
    let m = map || {};
    if (x && x.e && typeof x.e === 'object') {
      m = Object.create(m);
      Object.keys(x.e).slice(0, 40).forEach((k) => {
        const v = String(x.e[k] || '');
        if (/^[A-Za-z0-9_]{1,80}$/.test(v)) m[k] = 'https://static-cdn.jtvnw.net/emoticons/v2/' + encodeURIComponent(v) + '/default/dark/1.0';
        else if (/^https:\/\/[^\s"'<>]{1,400}$/.test(v)) m[k] = v;
      });
    }
    let body = kickInlineEmotes(String((x && x.m) || ''));
    body = deckEmotify(body, m);
    return body.replace(/KICKEMOTE(\d+):([^]+)/g, (mm, id, name) => '<img class="vem" src="https://files.kick.com/emotes/' + encodeURIComponent(id) + '/fullsize" alt=":' + escHtml(name) + ':" title=":' + escHtml(name) + ':" loading="lazy">');
  }
  // ——— Chat filters: bots / emote-spam / new chatters / mute / highlight ———
  const DECK_BOT_NAMES = ['nightbot', 'streamelements', 'streamlabs', 'moobot', 'nightbot', 'fossabot', 'streamlabauthority', 'wizebot', 'phantombot', 'deepbot', 'coebot', 'stay_hydrated_bot', 'tangia', 'tanglabot', 'soundalerts', 'streamholics', 'own3d', 'commanderroot', 'pretzelrocks', 'songrequest', 'supibot'];
  function deckChatFilters() {
    try {
      const g = id => { const el = document.getElementById(id); return el; };
      const words = id => String((g(id) && g(id).value) || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      return {
        noBots: !!(g('cfBots') && g('cfBots').checked),
        noSpam: !!(g('cfEmote') && g('cfEmote').checked),
        hideNew: !!(g('cfNew') && g('cfNew').checked),
        mute: words('cfMute'),
        hi: words('cfHi')
      };
    } catch (e) { return { noBots: false, noSpam: false, hideNew: false, mute: [], hi: [] }; }
  }
  const deckChatterSeen = {}; // lowername -> first-seen epoch ms
  function deckNoteChatter(user) {
    try {
      const u = String(user || '').toLowerCase();
      if (!u || u === '???') return;
      if (!deckChatterSeen[u]) deckChatterSeen[u] = Date.now();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:644', e); }
  }
  function deckMsgIsBot(m) {
    try {
      const u = String(m.user || '').toLowerCase();
      if (DECK_BOT_NAMES.indexOf(u) >= 0) return true;
      if (/bot$/.test(u) && u.length > 3) return true;
      const badges = m.badges || [];
      for (const b of badges) {
        const s = String((b && (b.set || b.name)) || '').toLowerCase();
        if (s === 'broadcaster') return false;
        if (/^(moderator|vip|subscriber|partner|staff|founder|premium|turbo|bits)/.test(s)) return false;
      }
      if (/[\[{]emote:/.test(String(m.text || ''))) return false;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:658', e); }
    return false;
  }
  function deckMsgIsEmoteSpam(m, slotIdx) {
    try {
      const t = String(m.text || '').trim();
      if (!t) return false;
      const parts = t.split(/\s+/);
      if (parts.length > 6) return false;
      let map = null;
      try { map = (typeof deckSlotEmotes === 'function') ? deckSlotEmotes(slotIdx) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:668', e); }
      let emotes = 0, other = 0;
      parts.forEach(tok => {
        let isE = false;
        if (m._tw && Object.values(m._tw).includes(tok)) isE = true;
        else if (/^\[emote:\d+(?::[^\]]+|[A-Za-z_][^\]]*)\]$/.test(tok)) isE = true;
        else if (/^\{emoji:[^}]+\}$/.test(tok)) isE = true;
        else if (map && (map[tok] || (tok.length > 2 && tok[0] === ':' && tok[tok.length - 1] === ':' && map[tok.slice(1, -1)]))) isE = true;
        else if (/^(:\w+:|<:.+?:\d+>)$/.test(tok)) isE = true;
        if (isE) emotes++; else other++;
      });
      return emotes > 0 && other === 0;
    } catch (e) { return false; }
  }
  function deckMsgFiltered(m, slotIdx, f) {
    // Returns 'hide' | 'show'. Highlights + notifications handled at render.
    try {
      f = f || deckChatFilters();
      const u = String(m.user || '');
      deckNoteChatter(u);
      const low = (u + ' ' + (m.text || '')).toLowerCase();
      for (const w of f.mute) { if (w && low.indexOf(w) >= 0) return 'hide'; }
      if (f.noBots && deckMsgIsBot(m)) return 'hide';
      if (f.noSpam && deckMsgIsEmoteSpam(m, slotIdx)) return 'hide';
      if (f.hideNew) {
        const seen = deckChatterSeen[u.toLowerCase()] || 0;
        if (seen && (Date.now() - seen) < 60000) return 'hide';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:696', e); }
    return 'show';
  }
  function deckMsgHighlight(m, f) {
    try {
      f = f || deckChatFilters();
      if (!f.hi.length) return null;
      const low = ((m.user || '') + ' ' + (m.text || '')).toLowerCase();
      for (const w of f.hi) { if (w && low.indexOf(w) >= 0) return w; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:705', e); }
    return null;
  }
  let deckHiNotified = {};
  function deckMaybeNotifyHighlight(m, slotIdx, word) {
    try {
      if (!word) return;
      // Session floor for words: VOD replays and YouTube comments are old
      // content — only live chat arriving while the app is open notifies.
      try {
        if (m && m.comment) return;
        if (m && !m.arrived) return;
        const boot = (function() { try { if (typeof deckSessionBootTs === 'number') return deckSessionBootTs; if (window.__deckBootTs) return window.__deckBootTs; } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:717', e); } return 0; })();
        const skew = (function() { try { if (typeof deckSessionBootSkew === 'number') return deckSessionBootSkew; } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:718', e); } return 5 * 60 * 1000; })();
        if (m && m.arrived && boot && m.arrived < boot - skew) return;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:720', e); }
      const key = word + '|' + (m.id || (m.user + ':' + String(m.text || '').slice(0, 40)));
      if (deckHiNotified[key]) return;
      deckHiNotified[key] = Date.now();
      try {
        const ks = Object.keys(deckHiNotified);
        if (ks.length > 200) ks.slice(0, ks.length - 200).forEach(k => delete deckHiNotified[k]);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:727', e); }
      if (typeof deckNotify === 'function') {
        deckNotify({ title: 'Chat highlight (' + word + ')', body: (m.user || '?') + ': ' + String(m.text || '').slice(0, 140), url: null,
          slot: slotIdx, channelUrl: slots[slotIdx] && slots[slotIdx].url });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:732', e); }
  }
  // Follow by default. Reading older messages is an explicit user action,
  // scoped to the scroller, and lasts only while the pointer stays in chat.
  const DECK_CHAT_SCROLLERS = '#vodMerged, .kchat-list, .vod-chat-list';
  const deckChatScrollState = new WeakMap();
  const deckChatObservedScrollers = new Set();
  let deckChatPointerInside = false, deckChatLastScroller = null;
  let deckChatFollowFrame = 0, deckChatResizeObserver = null;
  function deckChatScrollInfo(sc) {
    let st = deckChatScrollState.get(sc);
    if (!st) {
      st = { paused: false, unread: 0, top: sc.scrollTop, inputUntil: 0, dragging: false };
      deckChatScrollState.set(sc, st);
      deckChatObservedScrollers.add(sc);
      if (deckChatResizeObserver) deckChatResizeObserver.observe(sc);
    }
    return st;
  }
  function deckChatIsReading(sc) {
    return !!(sc && sc.isConnected && deckChatScrollInfo(sc).paused);
  }
  function deckChatNewMsgPill(sc, delta) {
    if (!sc || !sc.isConnected) return;
    const st = deckChatScrollInfo(sc);
    if (!st.paused) {
      st.unread = 0;
      const old = sc.querySelector(':scope > .dk-chat-new-pill');
      if (old) old.remove();
      return;
    }
    st.unread = Math.min(999, (st.unread || 0) + (Number(delta) || 0));
    let pill = sc.querySelector(':scope > .dk-chat-new-pill');
    if (!pill) {
      pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'dk-chat-new-pill';
      pill.setAttribute('data-keep-action-label', '');
      pill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        deckChatResume(sc);
      });
      sc.appendChild(pill);
    }
    pill.textContent = st.unread > 0
      ? ((st.unread > 99 ? '99+' : String(st.unread)) + ' new message' + (st.unread === 1 ? '' : 's') + ' ↓')
      : 'Jump to latest ↓';
  }
  function deckChatPinLatest(sc) {
    if (!sc || !sc.isConnected || deckChatIsReading(sc)) return;
    if (!sc.clientHeight) return;
    const target = sc.scrollHeight;
    if (target - sc.scrollTop - sc.clientHeight <= 1) return;
    const st = deckChatScrollInfo(sc);
    sc.scrollTop = target;
    st.top = sc.scrollTop;
  }
  function deckChatScheduleFollow() {
    if (deckChatFollowFrame) return;
    if (typeof stage !== 'undefined' && stage && stage.classList.contains('chat-hidden')) return;
    if (typeof chatPanel !== 'undefined' && chatPanel && (chatPanel.hidden || chatPanel.style.display === 'none' || chatPanel.classList.contains('du-chat-empty'))) return;
    if (typeof chatBody !== 'undefined' && chatBody && !chatBody.childElementCount) return;
    deckChatFollowFrame = requestAnimationFrame(() => {
      deckChatFollowFrame = 0;
      if (typeof stage !== 'undefined' && stage && stage.classList.contains('chat-hidden')) return;
      if (typeof chatPanel !== 'undefined' && chatPanel && (chatPanel.hidden || chatPanel.style.display === 'none' || chatPanel.classList.contains('du-chat-empty'))) return;
      for (const sc of deckChatObservedScrollers) if (!sc.isConnected) {
        if (deckChatResizeObserver) deckChatResizeObserver.unobserve(sc);
        deckChatObservedScrollers.delete(sc);
      }
      document.querySelectorAll('#chatBody :is(' + DECK_CHAT_SCROLLERS + ')').forEach(deckChatPinLatest);
    });
  }
  function deckChatRenderViews() {
    for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k);
    renderMergedChat();
    document.querySelectorAll('#chatBody .kchat').forEach(kcRender);
    deckChatScheduleFollow();
  }
  function deckChatResume(sc) {
    if (sc) {
      const st = deckChatScrollInfo(sc);
      st.paused = false; st.unread = 0; st.inputUntil = 0; st.dragging = false;
      sc.querySelectorAll('.vod-chat-paused, .dk-chat-new-pill').forEach(el => el.remove());
    }
    deckChatRenderViews();
    deckChatPinLatest(sc);
  }
  function deckChatRateBuckets() {
    // Messages per minute over the last 30 min across loaded replays.
    const out = new Array(30).fill(0);
    try {
      const nowMin = Math.floor(Date.now() / 60000);
      for (let k = 0; k < MAX_SLOTS; k++) {
        const s = slots[k];
        if (!s || !vodReplayable(s)) continue;
        const st = vodChatState[k];
        if (!st || !st.msgs) continue;
        const pos = vodChatPos(k);
        st.msgs.forEach(m => {
          const t = +m.t || 0;
          if (pos != null && t > pos + 1) return;
          const ageMin = Math.max(0, Math.min(29, Math.floor(((pos != null ? pos : t) - t) / 60)));
          out[29 - ageMin]++;
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:754', e); }
    return out;
  }
  function deckChatRatePaint() {
    try {
      const g = document.getElementById('chatRateGraph');
      if (!g) return;
      const b = deckChatRateBuckets();
      const max = Math.max.apply(null, [1].concat(b));
      const h = b.map(n => '<span style="height:' + Math.max(8, Math.round(n / max * 100)) + '%"' + (n >= max * 0.7 && n > 1 ? ' title="' + n + '/min (spike)"' : '') + '></span>').join('');
      if (g._h !== h) { g._h = h; g.innerHTML = h; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:765', e); }
  }
  deckEvery(10000, () => { try { deckChatRatePaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:767', e); } });
  // ——— Per-chat translate toggle (auto-translate non-English via Google) ———
  function deckTranslateOn() {
    try { return localStorage.getItem('deck_chat_translate') === '1'; } catch (e) { return false; }
  }
  async function deckTranslateText(text, slotIdx) {
    const key = 'tr:' + String(text || '').slice(0, 200);
    try {
      deckTranslateText._c = deckTranslateText._c || new Map();
      if (deckTranslateText._c.has(key)) return deckTranslateText._c.get(key);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:777', e); }
    let out = null;
    try {
      if (!/[^\x00-\x7F]/.test(String(text || ''))) { out = null; }
      else if (deckTrProvider() === 'ai' && deckTrAiReady()) {
        try { out = await deckTranslateViaAI(text); } catch (e) { out = null; }
        if (!out) out = await deckTranslateGoogle(text);
      }
      else {
        out = await deckTranslateGoogle(text);
      }
    } catch (e) { out = null; }
    try {
      deckTranslateText._c.set(key, out);
      if (deckTranslateText._c.size > 300) deckTranslateText._c.delete(deckTranslateText._c.keys().next().value);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:792', e); }
    try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:793', e); }
    try { for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:794', e); }
    return out;
  }
  // ——— Chat translation provider: Google's free endpoint or your AI ———
  // Setting lives in Settings ▸ AI ("Chat translation provider"). AI needs a
  // key + model; without them (or when it errors) chat falls back to Google.
  function deckTrProvider() {
    try { return localStorage.getItem('deck_translate_provider') === 'ai' ? 'ai' : 'google'; } catch (e) { return 'google'; }
  }
  const DECK_TR_LANGS = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ru: 'Russian', hi: 'Hindi', ja: 'Japanese', ko: 'Korean', 'zh-CN': 'Chinese (Simplified)', ar: 'Arabic', tr: 'Turkish', nl: 'Dutch' };
  function deckTrLang() {
    try {
      const v = localStorage.getItem('deck_translate_lang') || 'en';
      return DECK_TR_LANGS[v] ? v : 'en';
    } catch (e) { return 'en'; }
  }
  function deckTrLangName() { try { return DECK_TR_LANGS[deckTrLang()] || 'English'; } catch (e) { return 'English'; } }
  function deckTrAiReady() {
    try { return (typeof aiKey === 'function' ? !!aiKey() : false) && (typeof aiModelConfigured === 'function' ? aiModelConfigured() : false); } catch (e) { return false; }
  }
  async function deckTranslateViaAI(text) {
    const lang = deckTrLangName();
    const sys = 'Translate the following chat message into ' + lang + '. Reply with ONLY the translation, no quotes, no explanation.';
    const out = await aiChat([{ role: 'system', content: sys }, { role: 'user', content: String(text || '').slice(0, 500) }], 300);
    let t = String(out || '').trim();
    t = t.replace(/^["'«»„“”\s]+|["'«»„“”\s]+$/g, '').trim();
    return t || null;
  }
  async function deckTranslateGoogle(text) {
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + encodeURIComponent(deckTrLang()) + '&dt=t&q=' + encodeURIComponent(String(text).slice(0, 500));
    let res = null;
    if (window.deck && window.deck.fetchText) res = await window.deck.fetchText(url);
    else {
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      res = { ok: r.ok, text: await r.text() };
    }
    if (res && res.ok !== false && res.text) {
      const j = JSON.parse(res.text);
      if (j && j[0]) return j[0].map(seg => seg[0] || '').join('');
    }
    return null;
  }
  // Delegation survives rebuilt tabs and merged/stack/grid view changes.
  try {
    const cb = document.getElementById('chatBody');
    if (cb && !cb.dataset.hoverWired) {
      cb.dataset.hoverWired = '1';
      const targetScroller = target => target && target.closest ? target.closest(DECK_CHAT_SCROLLERS) : null;
      const pointer = e => {
        deckChatPointerInside = true;
        const sc = targetScroller(e.target);
        if (sc) { deckChatLastScroller = sc; deckChatScrollInfo(sc); }
      };
      cb.addEventListener('mouseenter', pointer);
      cb.addEventListener('mouseover', pointer);
      cb.addEventListener('mousemove', pointer);
      const leave = () => {
        deckChatPointerInside = false;
        for (const sc of deckChatObservedScrollers) {
          const st = deckChatScrollInfo(sc);
          st.dragging = false;
        }
      };
      cb.addEventListener('mouseleave', leave);
      window.addEventListener('blur', leave);
      document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
      const upward = (sc, st) => {
        if (sc.scrollTop > 0 && sc.scrollHeight - sc.clientHeight > 2) {
          st.paused = true;
          deckChatNewMsgPill(sc, 0);
        }
      };
      cb.addEventListener('wheel', e => {
        pointer(e);
        const sc = targetScroller(e.target);
        if (!sc || !e.deltaY) return;
        const st = deckChatScrollInfo(sc);
        st.inputUntil = performance.now() + 400;
        if (e.deltaY < 0) upward(sc, st);
      }, { passive: true });
      cb.addEventListener('pointerdown', e => {
        pointer(e);
        const sc = targetScroller(e.target);
        if (sc) { const st = deckChatScrollInfo(sc); st.dragging = true; st.inputUntil = performance.now() + 400; }
      });
      window.addEventListener('pointerup', () => {
        for (const sc of deckChatObservedScrollers) {
          const st = deckChatScrollInfo(sc);
          if (st.dragging) { st.dragging = false; st.inputUntil = performance.now() + 400; }
        }
      });
      cb.addEventListener('keydown', e => {
        if (!deckChatPointerInside || e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
        const sc = targetScroller(e.target) || (deckChatLastScroller && deckChatLastScroller.isConnected ? deckChatLastScroller : null);
        if (!sc) return;
        const st = deckChatScrollInfo(sc);
        if (['ArrowUp', 'PageUp', 'Home', 'ArrowDown', 'PageDown', 'End', ' '].includes(e.key)) st.inputUntil = performance.now() + 400;
        if (['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.key === ' ' && e.shiftKey)) upward(sc, st);
      });
      cb.addEventListener('scroll', e => {
        const sc = e.target;
        if (!sc.matches || !sc.matches(DECK_CHAT_SCROLLERS)) return;
        const st = deckChatScrollInfo(sc), top = sc.scrollTop;
        const gap = sc.scrollHeight - top - sc.clientHeight;
        if (deckChatPointerInside && (st.dragging || st.inputUntil > performance.now()) && top < st.top - 1 && gap > 2) {
          st.paused = true;
          deckChatNewMsgPill(sc, 0);
        }
        st.top = top;
        if (st.paused && gap <= 2) deckChatResume(sc);
        else if (!deckChatIsReading(sc)) deckChatScheduleFollow();
      }, true);
      // Content-visibility estimates, late images and pane resizing can change
      // scroll height after a message render. Re-pin after those layouts too.
      deckChatResizeObserver = new ResizeObserver(deckChatScheduleFollow);
      new MutationObserver(deckChatScheduleFollow).observe(cb, { childList: true, subtree: true });
      cb.addEventListener('load', deckChatScheduleFollow, true);
      cb.addEventListener('toggle', deckChatScheduleFollow, true);
      cb.addEventListener('contentvisibilityautostatechange', deckChatScheduleFollow, true);
      const onFsScroll = (entering) => {
        try {
          if (window.deck && window.deck.chatFsScroll) window.deck.chatFsScroll(entering ? 'enter' : 'exit').catch(() => {});
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:fs-scroll', err); }
        if (!entering) {
          deckChatScheduleFollow();
          setTimeout(deckChatScheduleFollow, 160);
          setTimeout(deckChatScheduleFollow, 480);
        }
      };
      document.addEventListener('fullscreenchange', () => onFsScroll(!!document.fullscreenElement));
      try { if (window.deck && window.deck.onWinFs) window.deck.onWinFs((d) => onFsScroll(!!(d && d.on))); } catch (err) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:winfs-scroll', err); }
      deckChatScheduleFollow();
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:858', e); }
  // Per-chat translate toggle lives next to the search box.
  try {
    const cs2 = document.getElementById('chatSearch');
    if (cs2 && cs2.parentElement && !document.getElementById('chatTranslateTgl')) {
      const lab = document.createElement('label');
      lab.id = 'chatTranslateTgl';
      lab.title = 'Auto-translate non-English replay messages to English';
      lab.className = 'chat-tr-chip';
      const cbx = document.createElement('input');
      cbx.type = 'checkbox';
      try { cbx.checked = deckTranslateOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:869', e); }
      cbx.addEventListener('change', () => {
        try { localStorage.setItem('deck_chat_translate', cbx.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:871', e); }
        lab.classList.toggle('on', cbx.checked);
        try { for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:873', e); }
        try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:874', e); }
      });
      lab.appendChild(cbx);
      cbx.setAttribute('aria-label', 'Translate chat replay to English');
      // deckIcon's table initializes in a later part: a bare call here throws
      // a TDZ ReferenceError at boot and the toggle never appears. The label
      // text carries the meaning; the icon is decorative.
      let globe = '';
      try { globe = deckIcon('globe'); } catch (e) { globe = ''; }
      lab.insertAdjacentHTML('beforeend', globe + '<span>Translate</span>');
      lab.classList.toggle('on', cbx.checked);
      cs2.parentElement.insertBefore(lab, cs2.nextSibling);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:887', e); }
  // Slow-mode badge for Kick channels (chatroom API), refreshed with badges.
  async function deckKickSlowTick() {
    try {
      const tabs = document.getElementById('chatTabs');
      if (!tabs) return;
      let badge = document.getElementById('kickSlowBadge');
      const parts = [];
      for (let k = 0; k < layoutCount; k++) {
        const s = slots[k];
        if (!s || !s.parsed || (s.parsed.kind !== 'kick' && s.parsed.kind !== 'kick-vod')) continue;
        const slug = s.parsed.kind === 'kick' ? s.parsed.channel : (s.parsed.channel || null);
        if (!slug || !window.deck || !window.deck.fetchJson) continue;
        try {
          const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug) + '/chatroom');
          const d = r && r.data ? (r.data.data || r.data) : null;
          const sm = d && d.slow_mode;
          if (sm && sm.enabled) parts.push('S' + (k + 1) + ' 🐢' + (sm.message_interval ? sm.message_interval + 's' : ''));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:905', e); }
      }
      if (parts.length && !badge) {
        badge = document.createElement('span');
        badge.id = 'kickSlowBadge';
        badge.className = 'chat-search-count';
        badge.title = 'Slow mode is on in this Kick chat';
        tabs.appendChild(badge);
      }
      if (badge) {
        if (parts.length) { badge.textContent = parts.join(' · '); badge.style.display = ''; }
        else badge.remove();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:918', e); }
  }
  setInterval(() => { try { deckKickSlowTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:920', e); } }, 30000);
  setTimeout(() => { try { deckKickSlowTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:921', e); } }, 8000);
  // Unified search: counts matches across every loaded slot's replay and
  // reports per-slot hits; Enter jumps the chat view to the first hit.
  function deckChatAllMatches(q) {
    const out = [];
    try {
      q = String(q || '').trim().toLowerCase();
      if (!q) return out;
      for (let k = 0; k < MAX_SLOTS; k++) {
        const s = slots[k];
        if (!s || !vodReplayable(s)) continue;
        const st = vodChatState[k];
        if (!st || !st.msgs || !st.msgs.length) continue;
        let n = 0;
        try {
          n = st.msgs.filter(m => ((m.user || '') + ' ' + (m.text || '')).toLowerCase().indexOf(q) >= 0).length;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:937', e); }
        if (n > 0) out.push({ slot: k, n });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:940', e); }
    return out;
  }
  function deckChatSearchQ() {
    try { return (document.getElementById('chatSearch').value || '').trim().toLowerCase(); }
    catch (e) { return ''; }
  }
  function deckRowMatches(m, q) {
    if (!q) return true;
    return ((m.user || '') + ' ' + (m.text || '')).toLowerCase().indexOf(q) >= 0;
  }
  function buildMergedChat(slotList) {
    const box = document.createElement('div');
    box.className = 'vod-merged';
    box.id = 'vodMerged';
    box.dataset.slots = slotList.join(',');
    deckEnsureVodChatTicker();
    renderMergedChat();
    return box;
  }
  function renderMergedChat() {
    const box = document.getElementById('vodMerged');
    if (!box || !document.contains(box)) return;
    const follow = !deckChatIsReading(box);
    const slotList = String(box.dataset.slots || '').split(',').map(x => parseInt(x, 10)).filter(x => !isNaN(x));
    const q = deckChatSearchQ();
    box.innerHTML = '';
    slotList.forEach(i => {
      const s = slots[i];
      if (!s) return;
      const head = document.createElement('div');
      head.className = 'vm-slot';
      const dot = '<span class="dot" style="background:' + kindColor(s.kind) + ';width:6px;height:6px;border-radius:50%;display:inline-block"></span>';
      head.innerHTML = dot + '<span></span>';
      head.insertAdjacentHTML('afterbegin', deckAvatarTag(s.url, 14));
      head.querySelector('span:last-child').textContent = 'S' + (i + 1) + ' ' + (s.label || s.kind || '');
      box.appendChild(head);
      if (vodReplayable(s)) {
        const st = vodChatState[i];
        const pos = vodChatPos(i);
        const cf = deckChatFilters();
        const rows = st ? st.msgs.filter(m => (pos == null || m.t <= pos + 1) && deckRowMatches(m, q) && deckMsgFiltered(m, i, cf) === 'show').slice(-40) : [];
        if (!rows.length) {
          const d = document.createElement('div');
          d.className = 'vod-chat-empty';
          d.textContent = st ? (q ? 'No replay messages match.' : 'No chat messages at this point yet.') : 'Loading replay...';
          box.appendChild(d);
        }
        rows.forEach(m => {
          const wrap = document.createElement('div');
          wrap.className = 'vm-row';
          const tag = document.createElement('span');
          tag.className = 'vm-tag';
          tag.textContent = 'S' + (i + 1);
          tag.style.borderColor = kindColor(s.kind);
          const row = document.createElement('div');
          row.className = 'vc-row';
          row.style.flex = '1';
          const mhl = deckMsgHighlight(m, cf);
          if (mhl) {
            try { row.classList.add('vc-hl'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:1005', e); }
            deckMaybeNotifyHighlight(m, i, mhl);
          }
          try { row.innerHTML = deckRichMsg(m, i); }
          catch (e) { row.textContent = fmtTime(m.t) + ' ' + (m.user || '?') + ': ' + (m.text || ''); }
          wrap.appendChild(tag);
          wrap.appendChild(row);
          box.appendChild(wrap);
        });
      } else {
        const blk = document.createElement('div');
        blk.className = 'vm-live';
        const f = buildChatIframe(s.parsed);
        if (f) blk.appendChild(f);
        else blk.innerHTML = '<div class="vod-chat-empty">Live chat unavailable for VODs — replay appears above when history exists.</div>';
        box.appendChild(blk);
      }
    });
    try { if (follow) deckChatPinLatest(box); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:1023', e); }
    try { deckNoteChatRerender(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:1024', e); }
  }
  try {
    const cs = document.getElementById('chatSearch');
    if (cs && !cs.dataset.wired) {
      cs.dataset.wired = '1';
      cs.placeholder = 'Search chats…';
      cs.title = 'Searches every loaded slot\u2019s replay; Enter jumps the chat view to the first hit';
      // Space must type, not toggle playback, while searching.
      cs.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); deckChatSearchJump(); }
      });
      cs.addEventListener('input', () => {
        try {
          if (document.getElementById('vodMerged')) renderMergedChat();
          else {
            for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k);
          }
          deckChatSearchSummary();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:1044', e); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('27-chat-extras:1047', e); }
  function deckCompactViewers(n) {
    try {
      n = Math.floor(+n);
      if (n >= 1000000000) return (n / 1000000000).toFixed(1).replace(/\.0$/, '') + 'B';
      if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
      if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
      return String(n);
    } catch (e) { return String(n); }
  }
