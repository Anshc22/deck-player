  // -- Emotes (Twitch Helix + 7TV + Kick CDN + YouTube emoji) + badges --
  // All key-free except Twitch Helix (needs Client-ID + connected account);
  // everything degrades to 7TV / Kick-CDN / plain text when unavailable.
  const EMOTE_KEY = 'deck_emotes_v1';
  let emoteCache = {};
  try { emoteCache = JSON.parse(localStorage.getItem(EMOTE_KEY) || '{}') || {}; } catch (e) { emoteCache = {}; }
  function saveEmoteCache() {
    try {
      const ks = Object.keys(emoteCache);
      if (ks.length > 120) ks.slice(0, ks.length - 120).forEach(k => delete emoteCache[k]);
      localStorage.setItem(EMOTE_KEY, JSON.stringify(emoteCache));
    } catch (e) {}
  }
  function emoteFresh(e, ttl) { return e && (Date.now() - (e.ts || 0) < (ttl || 86400000)); }
  async function twitchHelix(path) {
    if (!window.deck || !window.deck.fetchJson || !twitchClientId()) return null;
    try {
      const r = await window.deck.fetchJson('https://api.twitch.tv/helix/' + path);
      if (r && r.ok && r.data) return r.data;
    } catch (e) {}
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
    } catch (e) {}
    return null;
  }
  async function ensureTwitchGlobalEmotes() {
    const hit = emoteCache['tw-global'];
    if (emoteFresh(hit, 7 * 86400000)) return hit.map || {};
    const d = await twitchHelix('chat/emotes/global');
    const map = {};
    ((d && d.data) || []).forEach(e => { if (e.name && e.id) map[e.name] = 'https://static-cdn.jtvnw.net/emoticons/v2/' + e.id + '/default/dark/1.0'; });
    emoteCache['tw-global'] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function ensureTwitchChannelEmotes(login) {
    login = String(login || '').toLowerCase();
    if (!login) return {};
    const key = 'tw-ch:' + login;
    const hit = emoteCache[key];
    if (emoteFresh(hit, 86400000)) return hit.map || {};
    const uid = await twitchUserId(login);
    if (!uid) return {};
    const d = await twitchHelix('chat/emotes?broadcaster_id=' + encodeURIComponent(uid));
    const map = {};
    ((d && d.data) || []).forEach(e => { if (e.name && e.id) map[e.name] = 'https://static-cdn.jtvnw.net/emoticons/v2/' + e.id + '/default/dark/1.0'; });
    emoteCache[key] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  function sevenUrl(em) {
    try {
      const host = em && em.data && em.data.host && em.data.host.url;
      const files = em && em.data && em.data.host && em.data.host.files;
      if (!host || !files || !files.length) return null;
      const f = files.find(x => x.format === 'WEBP') || files.find(x => x.format === 'AVIF') || files[0];
      return 'https:' + host + '/' + (f.name || '1x.webp');
    } catch (e) { return null; }
  }
  async function fetchSevenSet(setId) {
    if (!window.deck || !window.deck.fetchJson || !setId) return {};
    try {
      const r = await window.deck.fetchJson('https://7tv.io/v3/emote-sets/' + encodeURIComponent(setId));
      const map = {};
      ((r && r.data && r.data.emotes) || []).forEach(e => {
        const u = sevenUrl(e);
        if (e && e.name && u) map[e.name] = u;
      });
      return map;
    } catch (e) { return {}; }
  }
  async function ensureSevenGlobal() {
    const hit = emoteCache['7tv-global'];
    if (emoteFresh(hit, 7 * 86400000)) return hit.map || {};
    let map = {};
    try {
      if (window.deck && window.deck.fetchJson) {
        const r = await window.deck.fetchJson('https://7tv.io/v3/emote-sets/global');
        ((r && r.data && r.data.emotes) || []).forEach(e => {
          const u = sevenUrl(e);
          if (e && e.name && u) map[e.name] = u;
        });
      }
    } catch (e) {}
    emoteCache['7tv-global'] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function ensureSevenChannel(platform, numId) {
    const key = '7tv-' + platform + ':' + numId;
    const hit = emoteCache[key];
    if (emoteFresh(hit, 86400000)) return hit.map || {};
    let map = {};
    try {
      if (window.deck && window.deck.fetchJson && numId) {
        const r = await window.deck.fetchJson('https://7tv.io/v3/users/' + platform + '/' + encodeURIComponent(numId));
        const setId = r && r.data && r.data.emote_set && r.data.emote_set.id;
        if (setId) map = await fetchSevenSet(setId);
      }
    } catch (e) {}
    emoteCache[key] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function ensureBttvGlobal() {
    const hit = emoteCache['bttv-global'];
    if (emoteFresh(hit, 7 * 86400000)) return hit.map || {};
    let map = {};
    try {
      if (window.deck && window.deck.fetchJson) {
        const r = await window.deck.fetchJson('https://api.betterttv.net/3/cached/emotes/global');
        ((r && r.data) || []).forEach(e => {
          if (e && e.code && e.id) map[e.code] = 'https://cdn.betterttv.net/emote/' + e.id + '/2x';
        });
      }
    } catch (e) {}
    emoteCache['bttv-global'] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function ensureBttvChannel(broadcasterId) {
    const key = 'bttv-twitch:' + (broadcasterId || '');
    const hit = emoteCache[key];
    if (emoteFresh(hit, 86400000)) return hit.map || {};
    let map = {};
    try {
      if (window.deck && window.deck.fetchJson && broadcasterId) {
        const r = await window.deck.fetchJson('https://api.betterttv.net/3/cached/users/twitch/' + encodeURIComponent(broadcasterId));
        const d = r && r.data;
        ((d && d.channelEmotes) || []).concat((d && d.sharedEmotes) || []).forEach(e => {
          if (e && e.code && e.id) map[e.code] = 'https://cdn.betterttv.net/emote/' + e.id + '/2x';
        });
      }
    } catch (e) {}
    emoteCache[key] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  function ffzSetsToMap(data) {
    const map = {};
    try {
      const sets = (data && data.sets) || {};
      Object.keys(sets).forEach(k => {
        ((sets[k] && sets[k].emoticons) || []).forEach(e => {
          const u = e && e.urls && (e.urls['2x'] || e.urls['1x']);
          if (e && e.name && u) map[e.name] = (String(u).indexOf('//') === 0 ? 'https:' + u : u);
        });
      });
    } catch (e) {}
    return map;
  }
  async function ensureFfzGlobal() {
    const hit = emoteCache['ffz-global'];
    if (emoteFresh(hit, 7 * 86400000)) return hit.map || {};
    let map = {};
    try {
      if (window.deck && window.deck.fetchJson) {
        const r = await window.deck.fetchJson('https://api.frankerfacez.com/v1/set/global');
        map = ffzSetsToMap(r && r.data);
      }
    } catch (e) {}
    emoteCache['ffz-global'] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
  }
  async function ensureFfzChannel(broadcasterId) {
    const key = 'ffz-twitch:' + (broadcasterId || '');
    const hit = emoteCache[key];
    if (emoteFresh(hit, 86400000)) return hit.map || {};
    let map = {};
    try {
      if (window.deck && window.deck.fetchJson && broadcasterId) {
        const r = await window.deck.fetchJson('https://api.frankerfacez.com/v1/room/id/' + encodeURIComponent(broadcasterId));
        map = ffzSetsToMap(r && r.data);
      }
    } catch (e) {}
    emoteCache[key] = { map, ts: Date.now() }; saveEmoteCache();
    return map;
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
    } catch (e) {}
    try {
      const r = await twitchGql('query { video(id: "' + String(vid).replace(/"/g, '') + '") { owner { login } } }', {}, undefined);
      const o = twitchGqlData(r) && twitchGqlData(r).video && twitchGqlData(r).video.owner;
      if (o && o.login) {
        const id = await twitchUserId(o.login);
        return { login: o.login, id };
      }
    } catch (e) {}
    return { login: null, id: null };
  }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
      return d.toLocaleDateString();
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
        const chId = s._kickId || null;
        if (chId) {
          const s7 = emoteCache['7tv-kick:' + chId];
          if (s7 && s7.map) Object.assign(map, s7.map);
        }
      }
    } catch (e) {}
    return map;
  }
  function deckEmotify(text, map) {
    const safe = escHtml(text);
    if (!map) return deckLinkify(safe);
    return safe.split(/(\s+)/).map(tok => {
      if (/^\s+$/.test(tok)) return tok;
      let u = map[tok];
      if (!u && tok.length > 2 && tok.charAt(0) === ':' && tok.charAt(tok.length - 1) === ':') {
        u = map[tok.slice(1, -1)];
      }
      if (u) return '<img class="vem" src="' + escHtml(u) + '" alt="' + escHtml(tok) + '" title="' + escHtml(tok) + '" loading="lazy">';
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
    const re = /\[emote:(\d+):([^\]]+)\]/g;
    let m;
    while ((m = re.exec(text))) {
      parts.push(text.slice(last, m.index));
      parts.push('KICKEMOTE' + m[1] + ':' + m[2] + '');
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
  } catch (e) {}
  function deckRichMsg(m, slotIdx) {
    try {
      const map = deckSlotEmotes(slotIdx);
      let badges = '';
      const list = (m && m.badges) || [];
      let bmap = {};
      try {
        const bk = 'tw-badge:' + ((slots[slotIdx] && slots[slotIdx]._twId) || 'global');
        bmap = ((emoteCache[bk] || {}).map) || {};
      } catch (e) {}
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
      let body = String((m && m.text) || '');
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
      return '<span class="vc-t">' + escHtml(fmtTime(m.t)) + '</span>' + badges +
        '<span class="vc-u" style="color:' + escHtml((m && m.color) || 'inherit') + '">' + escHtml((m && m.user) || '???') + '</span>' +
        '<span class="vc-m">: ' + body + '</span>';
    } catch (e) {
      return '<span class="vc-t">' + escHtml(fmtTime(m.t)) + '</span><span class="vc-m">' + escHtml(((m && m.user) || '?') + ': ' + ((m && m.text) || '')) + '</span>';
    }
  }
  // Chat links: open in the system browser (never navigate Deck itself).
  document.addEventListener('click', (e) => {
    try {
      const t = e.target;
      const a = t && t.closest ? t.closest('a.chat-link') : null;
      if (!a) return;
      e.preventDefault();
      const u = a.getAttribute('data-url') || a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(u) && window.deck && window.deck.openExternal) window.deck.openExternal(u);
    } catch (err) {}
  }, true);
  // Hover page preview for chat links (debounced, cached).
  const linkPrevCache = new Map();
  let linkPrevTimer = null, linkPrevHideTimer = null;
  function linkPrevEl() {
    let el = document.getElementById('linkPreview');
    if (!el) {
      el = document.createElement('div');
      el.className = 'link-preview';
      el.id = 'linkPreview';
      el.style.display = 'none';
      document.body.appendChild(el);
      el.addEventListener('mouseenter', () => { try { clearTimeout(linkPrevHideTimer); } catch (e) {} });
      el.addEventListener('mouseleave', deckHideLinkPreview);
    }
    return el;
  }
  function deckHideLinkPreview() {
    try { clearTimeout(linkPrevHideTimer); } catch (e) {}
    linkPrevHideTimer = setTimeout(() => {
      try { const el = document.getElementById('linkPreview'); if (el) el.style.display = 'none'; } catch (e) {}
    }, 150);
  }
  async function deckShowLinkPreview(anchor, url) {
    const el = linkPrevEl();
    let host = '';
    try { host = new URL(url).hostname; } catch (e) {}
    el.innerHTML = '<div class="lp-host">' + escHtml(host || url) + '</div><div class="lp-loading">Loading preview…</div>';
    el.style.display = 'block';
    try {
      const r = anchor.getBoundingClientRect();
      const w = 300, h = el.offsetHeight || 120;
      let left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    } catch (e) {}
    try {
      let prev = linkPrevCache.get(url);
      if (!prev && window.deck && window.deck.linkPreview) {
        prev = await window.deck.linkPreview(url);
        if (prev) {
          linkPrevCache.set(url, prev);
          if (linkPrevCache.size > 60) linkPrevCache.delete(linkPrevCache.keys().next().value);
        }
      }
      // Stale guard: only fill if this URL is still the hovered one.
      if (linkPrevFor !== url) return;
      let favicon = '';
      try {
        if (host) favicon = '<img class="lp-favicon" loading="lazy" alt="" src="https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=64" onerror="this.remove()">';
      } catch (e) {}
      if (prev && prev.ok) {
        el.innerHTML = '<div class="lp-host">' + favicon + '<span>' + escHtml(host || url) + '</span></div>' +
          (prev.img && /^https?:\/\//i.test(prev.img) ? '<img class="lp-img" src="' + escHtml(prev.img) + '" loading="lazy" alt="">' : '') +
          (prev.title ? '<div class="lp-title">' + escHtml(prev.title) + '</div>' : '') +
          (prev.desc ? '<div class="lp-desc">' + escHtml(prev.desc) + '</div>' : '') +
          ((!prev.title && !prev.desc && !prev.img) ? '<div class="lp-error">' + (prev.nonHtml ? 'Linked file (no page preview).' : 'No preview available.') + '</div>' : '');
      } else {
        el.innerHTML = '<div class="lp-host">' + escHtml(host || url) + '</div><div class="lp-error">No preview available.</div>';
      }
    } catch (e) {
      try { el.innerHTML = '<div class="lp-host">' + escHtml(host || url) + '</div><div class="lp-error">No preview available.</div>'; } catch (err) {}
    }
  }
  let linkPrevFor = null;
  // Chat re-renders replace row elements: keep the preview only while its
  // link still exists, so it never sticks around showing a stale page.
  function deckNoteChatRerender() {
    try {
      if (!linkPrevFor) return;
      const pe = document.getElementById('linkPreview');
      if (!pe || pe.style.display === 'none') return;
      const sel = 'a.chat-link[data-url="' + String(linkPrevFor).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]';
      if (!document.querySelector(sel)) { linkPrevFor = null; pe.style.display = 'none'; }
    } catch (e) {}
  }
  document.addEventListener('mouseover', (e) => {
    try {
      const t = e.target;
      const a = t && t.closest ? t.closest('a.chat-link') : null;
      if (!a) return;
      const url = a.getAttribute('data-url') || '';
      if (!url) return;
      try { clearTimeout(linkPrevHideTimer); clearTimeout(linkPrevTimer); } catch (err) {}
      linkPrevFor = url;
      linkPrevTimer = setTimeout(() => { try { deckShowLinkPreview(a, url); } catch (err) {} }, 350);
    } catch (err) {}
  });
  document.addEventListener('mouseout', (e) => {
    try {
      const t = e.target;
      const a = t && t.closest ? t.closest('a.chat-link') : null;
      if (!a) return;
      try { clearTimeout(linkPrevTimer); } catch (err) {}
      if (linkPrevFor === (a.getAttribute('data-url') || '')) {
        linkPrevFor = null;
        deckHideLinkPreview();
      }
    } catch (err) {}
  });
  async function ensureSlotChatAssets(i) {
    const s = slots[i];
    if (!s || !s.parsed) return false;
    const kind = s.parsed.kind;
    let changed = false;
    try {
      await ensureSevenGlobal();
      await ensureBttvGlobal();
      await ensureFfzGlobal();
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
          await ensureTwitchGlobalEmotes();
          if (login) await ensureTwitchChannelEmotes(login);
          await ensureTwitchBadgeSets(s._twId || null);
          changed = true;
        }
        if (s._twId) {
          const m7 = await ensureSevenChannel('twitch', s._twId);
          if (Object.keys(m7).length) changed = true;
          try {
            const mb = await ensureBttvChannel(s._twId);
            if (Object.keys(mb).length) changed = true;
            const mf = await ensureFfzChannel(s._twId);
            if (Object.keys(mf).length) changed = true;
          } catch (e) {}
        } else if (login) {
          const id = await twitchUserId(login);
          if (id) { s._twId = id; changed = true; }
        }
      } else if (kind === 'kick' || kind === 'kick-vod') {
        let chId = s._kickId || null;
        if (!chId) {
          const slug = kind === 'kick' ? s.parsed.channel : (s.parsed.channel || null);
          if (slug && window.deck && window.deck.fetchJson) {
            try {
              const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug));
              const uid = r && r.data && (r.data.user_id || (r.data.user && r.data.user.id));
              if (uid) { s._kickId = chId = String(uid); changed = true; }
            } catch (e) {}
          }
          if (!chId && kind === 'kick-vod' && s.parsed.video && kickChatMeta[s.parsed.video] && kickChatMeta[s.parsed.video].channelId) {
            s._kickId = chId = String(kickChatMeta[s.parsed.video].channelId);
          }
        }
        if (chId) {
          const m7 = await ensureSevenChannel('kick', chId);
          if (Object.keys(m7).length) changed = true;
        }
      }
    } catch (e) {}
    return changed;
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
    } catch (e) {}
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
    } catch (e) {}
    return false;
  }
  function deckMsgIsEmoteSpam(m, slotIdx) {
    try {
      const t = String(m.text || '').trim();
      if (!t) return false;
      const parts = t.split(/\s+/);
      if (parts.length > 6) return false;
      let map = null;
      try { map = (typeof deckSlotEmotes === 'function') ? deckSlotEmotes(slotIdx) : null; } catch (e) {}
      let emotes = 0, other = 0;
      parts.forEach(tok => {
        let isE = false;
        if (/^\[emote:\d+:[^\]]+\]$/.test(tok)) isE = true;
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
    } catch (e) {}
    return 'show';
  }
  function deckMsgHighlight(m, f) {
    try {
      f = f || deckChatFilters();
      if (!f.hi.length) return null;
      const low = ((m.user || '') + ' ' + (m.text || '')).toLowerCase();
      for (const w of f.hi) { if (w && low.indexOf(w) >= 0) return w; }
    } catch (e) {}
    return null;
  }
  let deckHiNotified = {};
  function deckMaybeNotifyHighlight(m, slotIdx, word) {
    try {
      if (!word) return;
      const key = word + '|' + (m.id || (m.user + ':' + String(m.text || '').slice(0, 40)));
      if (deckHiNotified[key]) return;
      deckHiNotified[key] = Date.now();
      try {
        const ks = Object.keys(deckHiNotified);
        if (ks.length > 200) ks.slice(0, ks.length - 200).forEach(k => delete deckHiNotified[k]);
      } catch (e) {}
      if (typeof deckNotify === 'function') {
        deckNotify({ title: 'Chat highlight (' + word + ')', body: (m.user || '?') + ': ' + String(m.text || '').slice(0, 140), url: null });
      }
    } catch (e) {}
  }
  // ——— Chat overflow: hover-pause, slow-mode badge, rate graph ———
  let deckChatHoverPause = false;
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
    } catch (e) {}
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
    } catch (e) {}
  }
  setInterval(() => { try { deckChatRatePaint(); } catch (e) {} }, 10000);
  // ——— Per-chat translate toggle (auto-translate non-English via Google) ———
  function deckTranslateOn() {
    try { return localStorage.getItem('deck_chat_translate') === '1'; } catch (e) { return false; }
  }
  async function deckTranslateText(text, slotIdx) {
    const key = 'tr:' + String(text || '').slice(0, 200);
    try {
      deckTranslateText._c = deckTranslateText._c || new Map();
      if (deckTranslateText._c.has(key)) return deckTranslateText._c.get(key);
    } catch (e) {}
    let out = null;
    try {
      if (!/[^\x00-\x7F]/.test(String(text || ''))) { out = null; }
      else {
        const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=' + encodeURIComponent(String(text).slice(0, 500));
        let res = null;
        if (window.deck && window.deck.fetchText) res = await window.deck.fetchText(url);
        else {
          const r = await fetch(url, { headers: { Accept: 'application/json' } });
          res = { ok: r.ok, text: await r.text() };
        }
        if (res && res.ok !== false && res.text) {
          const j = JSON.parse(res.text);
          if (j && j[0]) out = j[0].map(seg => seg[0] || '').join('');
        }
      }
    } catch (e) { out = null; }
    try {
      deckTranslateText._c.set(key, out);
      if (deckTranslateText._c.size > 300) deckTranslateText._c.delete(deckTranslateText._c.keys().next().value);
    } catch (e) {}
    try { renderMergedChat(); } catch (e) {}
    try { for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k); } catch (e) {}
    return out;
  }
  // Hover-pause + slow-mode badge wiring for replay panels (event
  // delegation survives the 4s re-renders).
  try {
    const cb = document.getElementById('chatBody');
    if (cb && !cb.dataset.hoverWired) {
      cb.dataset.hoverWired = '1';
      cb.addEventListener('mouseover', (e) => {
        try {
          const p = e.target && e.target.closest ? e.target.closest('.vod-chat-list, #vodMerged') : null;
          if (p && !deckChatHoverPause) { deckChatHoverPause = true; }
        } catch (err) {}
      });
      cb.addEventListener('mouseleave', () => {
        try {
          if (deckChatHoverPause) {
            deckChatHoverPause = false;
            try { for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k); } catch (e) {}
            try { renderMergedChat(); } catch (e) {}
          }
        } catch (err) {}
      });
    }
  } catch (e) {}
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
      try { cbx.checked = deckTranslateOn(); } catch (e) {}
      cbx.addEventListener('change', () => {
        try { localStorage.setItem('deck_chat_translate', cbx.checked ? '1' : '0'); } catch (e) {}
        lab.classList.toggle('on', cbx.checked);
        try { for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k); } catch (e) {}
        try { renderMergedChat(); } catch (e) {}
      });
      lab.appendChild(cbx);
      cbx.setAttribute('aria-label', 'Translate chat replay to English');
      lab.insertAdjacentHTML('beforeend', deckIcon('globe') + '<span>Translate</span>');
      lab.classList.toggle('on', cbx.checked);
      cs2.parentElement.insertBefore(lab, cs2.nextSibling);
    }
  } catch (e) {}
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
        } catch (e) {}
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
    } catch (e) {}
  }
  setInterval(() => { try { deckKickSlowTick(); } catch (e) {} }, 30000);
  setTimeout(() => { try { deckKickSlowTick(); } catch (e) {} }, 8000);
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
        } catch (e) {}
        if (n > 0) out.push({ slot: k, n });
      }
    } catch (e) {}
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
    // Follow live rows only when already near the bottom.
    let follow = true;
    try {
      const sc = document.getElementById('chatBody');
      follow = sc ? (sc.scrollHeight - sc.scrollTop - sc.clientHeight) < 120 : true;
    } catch (e) {}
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
            try { row.classList.add('vc-hl'); } catch (e) {}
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
    try { if (follow) { const sc = document.getElementById('chatBody'); if (sc) sc.scrollTop = sc.scrollHeight; } } catch (e) {}
    try { deckNoteChatRerender(); } catch (e) {}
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
        } catch (e) {}
      });
    }
  } catch (e) {}
  function deckCompactViewers(n) {
    try {
      n = Math.floor(+n);
      if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
      if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
      return String(n);
    } catch (e) { return String(n); }
  }
