// Follow / unfollow (Twitch, Kick) and subscribe / unsubscribe (YouTube)
// through the sites themselves. Twitch removed its follow API (2021) and Kick
// has none, so Deck opens the channel page in a hidden window that shares the
// app's session (the same sign-in the chat panes use), reads the button state
// and clicks it. "Sign in" opens the site's login page in a normal window of
// that same session.
// Fast path: the sites' own web APIs, authorized by that same session's
// cookies (Twitch auth-token -> gql.twitch.tv; Kick session_token ->
// kick.com/api/v2; YouTube SAPISID -> youtubei/v1, as youtube.com does). Status comes back in well under a second; a write the API
// refuses (Twitch integrity checks, Kick bot checks) falls back to the page.
'use strict';
const crypto = require('crypto');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function pageUrl(platform, channel) {
  const c = String(channel || '').trim();
  if (platform === 'twitch') return 'https://www.twitch.tv/' + encodeURIComponent(c.toLowerCase());
  if (platform === 'kick') return 'https://kick.com/' + encodeURIComponent(c.toLowerCase());
  if (platform === 'youtube') {
    if (/^UC[A-Za-z0-9_-]{22}$/.test(c)) return 'https://www.youtube.com/channel/' + c;
    return 'https://www.youtube.com/' + (c.startsWith('@') ? c : '@' + c);
  }
  return null;
}
const LOGIN_URL = {
  twitch: 'https://www.twitch.tv/login',
  kick: 'https://kick.com/?login=1',
  youtube: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F'
};

// In-page probes. Each returns { found, following, loggedIn } or clicks.
const STATE_JS = {
  twitch: `(() => {
    const q = (s) => document.querySelector(s);
    const loggedIn = !!q('[data-a-target="user-menu-toggle"]');
    const loggedOut = !!q('[data-a-target="login-button"]');
    const unf = q('[data-a-target="unfollow-button"]');
    const fol = q('[data-a-target="follow-button"]');
    return { found: !!(unf || fol), following: !!unf, loggedIn: loggedIn && !loggedOut, ready: loggedIn || loggedOut };
  })()`,
  kick: `(() => {
    const btns = [...document.querySelectorAll('button')].filter(b => b.offsetParent);
    const txt = (b) => (b.innerText || b.textContent || '').trim().toLowerCase();
    const fol = btns.find(b => txt(b) === 'follow');
    const unf = btns.find(b => /^(unfollow|following)$/.test(txt(b)));
    const login = btns.some(b => /^(log in|login|sign up)$/.test(txt(b)));
    const user = !!document.querySelector('[data-testid*="user-menu"], [data-testid*="avatar"], img[alt*="avatar" i]');
    return { found: !!(fol || unf), following: !!unf, loggedIn: !login && (user || !!unf || !!fol), ready: !!(fol || unf || login) };
  })()`,
  // The channel header's button first: other subscribe buttons on the
  // page (featured channels) belong to other channels.
  youtube: `(() => {
    const b = document.querySelector('yt-page-header-renderer yt-subscribe-button-view-model button, #page-header yt-subscribe-button-view-model button, #channel-header #subscribe-button button') || document.querySelector('#subscribe-button button, ytd-subscribe-button-renderer button, yt-subscribe-button-view-model button');
    const signIn = !!document.querySelector('ytd-masthead a[href*="accounts.google.com"], ytd-button-renderer a[href*="ServiceLogin"]');
    const label = b ? ((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || '')).toLowerCase() : '';
    const following = /unsubscribe|subscribed/.test(label);
    return { found: !!b, following, loggedIn: !signIn, ready: !!b || signIn };
  })()`
};
const CLICK_JS = {
  twitch: (follow) => `(() => {
    const b = document.querySelector('[data-a-target="${follow ? 'follow-button' : 'unfollow-button'}"]');
    if (!b) return false; b.click(); return true;
  })()`,
  twitchConfirm: `(() => { const b = document.querySelector('[data-a-target="modal-unfollow-button"]'); if (b) { b.click(); return true; } return false; })()`,
  kick: (follow) => `(() => {
    const btns = [...document.querySelectorAll('button')].filter(b => b.offsetParent);
    const txt = (b) => (b.innerText || b.textContent || '').trim().toLowerCase();
    const b = follow ? btns.find(x => txt(x) === 'follow') : btns.find(x => /^(unfollow|following)$/.test(txt(x)));
    if (!b) return false; b.click(); return true;
  })()`,
  kickConfirm: `(() => {
    const btns = [...document.querySelectorAll('[role="dialog"] button, dialog button')];
    const b = btns.find(x => /^(unfollow|confirm|yes)$/i.test((x.innerText || '').trim()));
    if (b) { b.click(); return true; } return false;
  })()`,
  youtube: (follow) => `(() => {
    const b = document.querySelector('yt-page-header-renderer yt-subscribe-button-view-model button, #page-header yt-subscribe-button-view-model button, #channel-header #subscribe-button button') || document.querySelector('#subscribe-button button, ytd-subscribe-button-renderer button, yt-subscribe-button-view-model button');
    if (!b) return false; b.click(); return true;
  })()`,
  youtubeConfirm: `(() => {
    const item = [...document.querySelectorAll('tp-yt-paper-item, ytd-menu-service-item-renderer, yt-list-item-view-model')].find(x => /unsubscribe/i.test(x.innerText || ''));
    if (item) { item.click(); return 'menu'; }
    const c = [...document.querySelectorAll('yt-confirm-dialog-renderer button, #confirm-button button, button')].find(x => /^unsubscribe$/i.test((x.innerText || '').trim()));
    if (c) { c.click(); return 'confirm'; }
    return false;
  })()`
};

const TW_GQL_CLIENT = 'kimne78kx3ncx6brgo4mv6wki5h1ko';   // twitch.tv's own web client
const SLUG_RE = /^[A-Za-z0-9_-]{1,40}$/;
const YT_CH_RE = /^(UC[\w-]{22}|@?[\w.-]{3,100}|video:[\w-]{6,})$/;

function makeApi(sessFor) {
  async function cookie(sess, url, name) {
    try { const c = await sess.cookies.get({ url, name }); return (c && c[0] && c[0].value) || ''; } catch (_) { return ''; }
  }
  async function getJson(sess, url, init) {
    const res = await sess.fetch(url, Object.assign({ credentials: 'include', signal: AbortSignal.timeout(10000) }, init || {}));
    let body = null;
    try { body = await res.json(); } catch (_) {}
    return { status: res.status, ok: res.ok, body };
  }
  // ——— Twitch ———
  async function twGql(sess, query, variables) {
    const tok = await cookie(sess, 'https://www.twitch.tv', 'auth-token');
    if (!tok) return { needLogin: true };
    const r = await getJson(sess, 'https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: { 'Client-Id': TW_GQL_CLIENT, Authorization: 'OAuth ' + tok, 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ query, variables })
    });
    if (r.status === 401) return { needLogin: true };
    return { r };
  }
  async function twStatus(sess, channel) {
    const q = await twGql(sess, 'query($l:String!){currentUser{id login} user(login:$l){id login displayName self{follower{followedAt}}}}', { l: channel.toLowerCase() });
    if (q.needLogin) return { ok: false, needLogin: true };
    const d = q.r.body && q.r.body.data;
    if (!d) return null;
    if (!d.currentUser) return { ok: false, needLogin: true };
    if (!d.user) return { ok: false, error: 'No Twitch channel named ' + channel + '.' };
    const f = d.user.self && d.user.self.follower;
    return { ok: true, following: !!(f && f.followedAt), since: (f && f.followedAt) || null, name: d.user.displayName || d.user.login, id: d.user.id, self: d.currentUser.login };
  }
  async function twSet(sess, st, follow) {
    const m = follow
      ? 'mutation($id:ID!){followUser(input:{targetID:$id,disableNotifications:false}){follow{followedAt} error{code}}}'
      : 'mutation($id:ID!){unfollowUser(input:{targetID:$id}){follow{followedAt}}}';
    const q = await twGql(sess, m, { id: st.id });
    const b = q.r && q.r.body;
    if (!b || (b.errors && b.errors.length)) return false;
    const e = b.data && b.data.followUser && b.data.followUser.error;
    return !e;
  }
  // ——— Kick ———
  async function kickHeaders(sess) {
    const tok = decodeURIComponent(await cookie(sess, 'https://kick.com', 'session_token'));
    const xsrf = decodeURIComponent(await cookie(sess, 'https://kick.com', 'XSRF-TOKEN'));
    const h = { Accept: 'application/json', 'User-Agent': UA, Referer: 'https://kick.com/', Origin: 'https://kick.com' };
    // Some app sign-ins use an HttpOnly session cookie rather than exposing
    // session_token. session.fetch sends that cookie jar with the request.
    if (tok) h.Authorization = 'Bearer ' + tok;
    if (xsrf) h['X-XSRF-TOKEN'] = xsrf;
    return h;
  }
  async function kickStatus(sess, channel) {
    const h = await kickHeaders(sess);
    const r = await getJson(sess, 'https://kick.com/api/v2/channels/' + encodeURIComponent(channel.toLowerCase()) + '/me', { headers: h });
    if (r.status === 401) return { ok: false, needLogin: true };
    if (r.status === 404) return { ok: false, error: 'No Kick channel named ' + channel + '.' };
    const body = r.body && (r.body.data || r.body);
    if (!r.ok || !body || typeof body.is_following !== 'boolean') return null;
    return { ok: true, following: body.is_following, subscribed:body.is_subscribed===true||body.subscription===true, since: body.following_since || null, name: channel };
  }
  async function kickFollowed(sess) {
    const h = await kickHeaders(sess);
    const out = [], seen = new Set();
    let cursor = null;
    for (let page = 0; page < 25; page++) {
      const u = 'https://kick.com/api/v2/channels/followed' + (cursor ? '?cursor=' + encodeURIComponent(String(cursor)) : '');
      const r = await getJson(sess, u, { headers: h });
      if (r.status === 401 || r.status === 403) return { ok: false, needLogin: true, error: 'Sign in to Kick in Deck first.' };
      if (!r.ok || !r.body) {
        if (page === 0) return { ok: false, error: 'Kick returned HTTP ' + (r.status || 'network error') };
        break;
      }
      const rows = Array.isArray(r.body.channels) ? r.body.channels : (Array.isArray(r.body.data) ? r.body.data : (Array.isArray(r.body) ? r.body : []));
      for (const ch of rows) {
        const slug = String(ch?.channel_slug || ch?.slug || ch?.channel?.slug || '').trim().toLowerCase();
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        const name = String(ch?.user_username || ch?.username || ch?.name || ch?.channel?.user?.username || slug).trim();
        out.push({ slug, url: 'https://kick.com/' + slug, label: name || slug, kind: 'kick' });
      }
      const next = r.body.nextCursor ?? r.body.next_cursor ?? null;
      if (!next || next === cursor || !rows.length) break;
      cursor = next;
    }
    return { ok: true, follows: out };
  }
  async function kickSet(sess, channel, follow) {
    const h = await kickHeaders(sess);
    if (!h) return false;
    const r = await getJson(sess, 'https://kick.com/api/v2/channels/' + encodeURIComponent(channel.toLowerCase()) + '/follow', { method: follow ? 'POST' : 'DELETE', headers: h });
    return r.ok;
  }
  // ——— YouTube: youtube.com's own API (innertube), signed in by the
  // session's Google cookies (SAPISIDHASH, as the website does it) ———
  const YT = 'https://www.youtube.com';
  let ytVer = null, ytVerAt = 0;
  const ytIds = new Map();   // '@handle' / 'video:<id>' -> UC id
  function ytIdPut(k, v) {
    if (ytIds.has(k)) ytIds.delete(k);
    else if (ytIds.size >= 400) ytIds.delete(ytIds.keys().next().value);
    ytIds.set(k, v);
  }
  async function ytVersion(sess) {
    if (ytVer && Date.now() - ytVerAt < 6 * 3600 * 1000) return ytVer;
    try {
      const r = await sess.fetch(YT + '/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
      const m = /"INNERTUBE_CLIENT_VERSION":"([^"]+)"/.exec(await r.text());
      if (m) { ytVer = m[1]; ytVerAt = Date.now(); }
    } catch (_) {}
    return ytVer || '2.20261006.01.00';
  }
  async function ytCall(sess, endpoint, body) {
    const sap = (await cookie(sess, YT, 'SAPISID')) || (await cookie(sess, YT, '__Secure-3PAPISID')) || (await cookie(sess, YT, '__Secure-1PAPISID'));
    if (!sap) return { needLogin: true };
    const ver = await ytVersion(sess);
    const ts = Math.floor(Date.now() / 1000);
    const hash = crypto.createHash('sha1').update(ts + ' ' + sap + ' ' + YT).digest('hex');
    const res = await sess.fetch(YT + '/youtubei/v1/' + endpoint + '?prettyPrint=false', {
      method: 'POST', credentials: 'include', signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json', Authorization: 'SAPISIDHASH ' + ts + '_' + hash,
        'X-Origin': YT, 'X-Goog-AuthUser': '0', 'X-Youtube-Client-Name': '1', 'X-Youtube-Client-Version': ver, 'User-Agent': UA
      },
      body: JSON.stringify(Object.assign({ context: { client: { clientName: 'WEB', clientVersion: ver, hl: 'en' } } }, body))
    });
    if (res.status === 401) return { needLogin: true };
    return { status: res.status, ok: res.ok, text: await res.text() };
  }
  const ytLoggedIn = (t) => /"key"\s*:\s*"logged_in"\s*,\s*"value"\s*:\s*"1"|"loggedIn"\s*:\s*true|"loggedOut"\s*:\s*false/.test(t);
  // The subscription state of THIS channel. Channel pages (featured /
  // related channels) and watch pages (collab owners, endscreens) can carry
  // several states; the first one in the text is often another channel's,
  // which painted the bell grey for channels you are subscribed to. Each
  // subscriptionStateEntity key is a base64 protobuf that embeds the channel
  // id, and subscribeButtonRenderer carries channelId — match on those.
  function ytSubscribed(t, id) {
    const ents = [];
    const re = /"subscriptionStateEntity":\{"key":"([^"]+)"[^}]*?"subscribed":(true|false)/g;
    let m;
    while ((m = re.exec(t))) {
      let key = '';
      try { key = Buffer.from(decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1'); } catch (_) {}
      ents.push({ key, sub: m[2] === 'true' });
    }
    if (id) {
      const hit = ents.find(e => e.key.indexOf(id) >= 0);
      if (hit) return hit.sub;
      const br = /"subscribeButtonRenderer":\{/g;
      while ((m = br.exec(t))) {
        const seg = t.slice(m.index, m.index + 4000);
        const end = seg.indexOf('"subscribeButtonRenderer":{', 10);
        const blk = end > 0 ? seg.slice(0, end) : seg;
        const c = /"channelId":"(UC[\w-]{22})"/.exec(blk), s = /"subscribed":(true|false)/.exec(blk);
        if (c && s && c[1] === id) return s[1] === 'true';
      }
    }
    // No per-channel match: trust a lone state only (one channel on the page).
    const all = [...t.matchAll(/"subscribed":(true|false)/g)].map(x => x[1]);
    if (ents.length === 1 && (!id || !ents[0].key)) return ents[0].sub;
    if (!ents.length && all.length === 1) return all[0] === 'true';
    return null;
  }
  async function ytStatus(sess, channel) {
    channel = String(channel || '');
    let id = /^UC[\w-]{22}$/.test(channel) ? channel : ytIds.get(channel) || null;
    // A video: its watch data carries the channel and the state in one call.
    if (/^video:[\w-]{6,}$/.test(channel)) {
      const q = await ytCall(sess, 'next', { videoId: channel.slice(6) });
      if (q.needLogin) return { ok: false, needLogin: true };
      if (!q.ok) return null;
      if (!ytLoggedIn(q.text)) return { ok: false, needLogin: true };
      const own = /"videoOwnerRenderer":\{[\s\S]*?"browseId":"(UC[\w-]{22})"/.exec(q.text);
      const nm = /"videoOwnerRenderer":\{[\s\S]*?"title":\{"runs":\[\{"text":"([^"]+)"/.exec(q.text);
      if (!own) return null;
      const sub = ytSubscribed(q.text, own[1]);
      if (sub === null) return null;
      ytIdPut(channel, own[1]);
      return { ok: true, following: sub, id: own[1], name: nm ? nm[1] : null };
    }
    if (!id) {
      const q = await ytCall(sess, 'navigation/resolve_url', { url: YT + '/' + (channel.startsWith('@') ? channel : '@' + channel) });
      if (q.needLogin) return { ok: false, needLogin: true };
      const m = q.ok && /"browseId":"(UC[\w-]{22})"/.exec(q.text);
      if (!m) return q.ok ? { ok: false, error: 'No YouTube channel ' + channel + '.' } : null;
      id = m[1];
      ytIdPut(channel, id);
    }
    const q = await ytCall(sess, 'browse', { browseId: id });
    if (q.needLogin) return { ok: false, needLogin: true };
    if (!q.ok) return null;
    if (!ytLoggedIn(q.text)) return { ok: false, needLogin: true };
    const sub = ytSubscribed(q.text, id);
    if (sub === null) return null;
    const nm = /"channelMetadataRenderer":\{"title":"([^"]+)"/.exec(q.text);
    return { ok: true, following: sub, id, name: nm ? nm[1] : null };
  }
  async function ytSet(sess, st, follow) {
    const q = await ytCall(sess, follow ? 'subscription/subscribe' : 'subscription/unsubscribe', { channelIds: [st.id], params: follow ? 'EgIIAhgA' : 'CgIIAhgA' });
    return !!(q && q.ok && !/"error"\s*:/.test(q.text || ''));
  }
  // null = API unusable here (caller falls back to the page).
  async function status(platform, channel, partition) {
    const c = String(channel || '');
    if (platform === 'youtube' ? !YT_CH_RE.test(c) : !SLUG_RE.test(c)) return null;
    const sess = sessFor(partition);
    try {
      if (platform === 'twitch') return await twStatus(sess, c);
      if (platform === 'kick') return await kickStatus(sess, c);
      if (platform === 'youtube') return await ytStatus(sess, c);
    } catch (_) {}
    return null;
  }
  async function set(platform, channel, follow, partition, st) {
    const sess = sessFor(partition);
    try {
      const ok = platform === 'twitch' ? await twSet(sess, st, follow) : platform === 'kick' ? await kickSet(sess, channel, follow) :
        platform === 'youtube' ? await ytSet(sess, st, follow) : false;
      if (!ok) return null;
      // Trust the site's read-back, not the write's answer.
      for (let k = 0; k < 4; k++) {
        const s2 = await status(platform, channel, partition);
        if (s2 && s2.ok && s2.following === follow) return s2;
        await new Promise(r => setTimeout(r, 400));
      }
    } catch (_) {}
    return null;
  }
  async function importKickFollows(partition) {
    try { return await kickFollowed(sessFor(partition)); }
    catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  }
  return { status, set, importKickFollows };
}

function makeRunner({ BrowserWindow, session }, getMainWindow) {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  let busy = Promise.resolve();
  // Cookie containers: follow state and sign-in belong to the account in the
  // given partition (persist:deck-<platform>-<name>). 'main'/missing = the app
  // session (back-compat: embeds share the main session).
  function sessFor(partition) {
    try {
      if (partition && /^persist:deck-[a-z0-9_-]+-[a-z0-9_-]+$/.test(String(partition))) return session.fromPartition(String(partition));
    } catch (_) {}
    try { const appSession = getMainWindow?.()?.webContents?.session; if (appSession) return appSession; } catch (_) {}
    return session.defaultSession;
  }

  async function withPage(platform, channel, fn, partition) {
    const url = pageUrl(platform, channel);
    if (!url) return { ok: false, error: 'Unsupported platform.' };
    const win = new BrowserWindow({
      show: false, width: 1280, height: 900,
      webPreferences: { session: sessFor(partition), sandbox: true, contextIsolation: true, backgroundThrottling: false }
    });
    try {
      win.webContents.setAudioMuted(true);
      win.webContents.setUserAgent(UA);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      await Promise.race([win.loadURL(url).catch(() => {}), sleep(20000)]);
      const ev = (js) => win.webContents.executeJavaScript(js, true).catch(() => null);
      return await fn(ev);
    } finally {
      try { win.destroy(); } catch (_) {}
    }
  }
  async function waitState(ev, platform, ms) {
    const until = Date.now() + ms;
    let st = null;
    while (Date.now() < until) {
      st = await ev(STATE_JS[platform]);
      if (st && st.ready && (st.found || !st.loggedIn)) return st;
      await sleep(500);
    }
    return st || { found: false, following: false, loggedIn: false, ready: false };
  }

  const api = makeApi(sessFor);

  // action: 'status' | 'follow' | 'unfollow' | 'toggle'
  // partition: cookie-container partition (active container for the platform).
  // fast: answer from the API only, never load the page (background checks).
  async function run(opts = {}) {
    const { platform, channel, action, fast } = opts;
    const st = await api.status(platform, channel, opts.partition);
    if (st && st.needLogin) return { ok: false, needLogin: true, following: false, via: 'api', error: 'Sign in to ' + platform + ' in Deck first.' };
    if (st && !st.ok) return Object.assign({ via: 'api' }, st);
    if (st && action === 'status') return Object.assign({ via: 'api' }, st);
    if (st) {
      const want = action === 'toggle' ? !st.following : action === 'follow';
      if (want === st.following) return Object.assign({ via: 'api', unchanged: true }, st);
      const done = await api.set(platform, channel, want, opts.partition, st);
      if (done) return Object.assign({ via: 'api' }, done);
    }
    if (fast && action === 'status') return { ok: false, unknown: true, error: 'status unavailable' };
    if (st && st.id && platform === 'youtube') opts = Object.assign({}, opts, { channel: st.id });
    if (!pageUrl(opts.platform, opts.channel) || /^video:/.test(String(opts.channel))) return { ok: false, error: 'Could not find the channel of that video.' };
    const r = await runPage(opts);
    return Object.assign({ via: 'page' }, r);
  }
  function runPage({ platform, channel, action, partition } = {}) {
    const job = busy.then(async () => {
      try {
        return await withPage(platform, channel, async (ev) => {
          let st = await waitState(ev, platform, 20000);
          if (!st.ready) return { ok: false, error: 'The ' + platform + ' page did not load (network or bot check).' };
          if (!st.loggedIn) return { ok: false, needLogin: true, following: false, error: 'Sign in to ' + platform + ' in Deck first.' };
          if (!st.found) return { ok: false, error: 'No follow button on that channel page.' };
          if (action === 'status') return { ok: true, following: st.following };
          const want = action === 'toggle' ? !st.following : action === 'follow';
          if (want === st.following) return { ok: true, following: st.following, unchanged: true };
          await ev(CLICK_JS[platform](want));
          if (!want) {
            // Unfollow asks for confirmation on all three sites.
            for (let k = 0; k < 8; k++) {
              await sleep(500);
              const r = await ev(CLICK_JS[platform + 'Confirm']);
              if (r === true || r === 'confirm') break;
              if (r === 'menu') continue;
              const s2 = await ev(STATE_JS[platform]);
              if (s2 && !s2.following) break;
            }
          }
          for (let k = 0; k < 16; k++) {
            await sleep(500);
            st = await ev(STATE_JS[platform]);
            if (st && st.following === want) return { ok: true, following: want };
          }
          return { ok: false, following: st && st.following, error: platform + ' did not confirm the change — try again or use the website.' };
        }, partition);
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
      }
    });
    busy = job.catch(() => {});
    return job;
  }

  function login(platform, parent, partition) {
    return new Promise((resolve) => {
      const url = LOGIN_URL[platform];
      if (!url) return resolve({ ok: false, error: 'Unsupported platform.' });
      const win = new BrowserWindow({
        width: 520, height: 760, parent: parent || undefined, title: 'Sign in to ' + platform,
        webPreferences: { session: sessFor(partition), sandbox: true, contextIsolation: true }
      });
      win.setMenuBarVisibility(false);
      // Google blocks disguised browsers at sign-in: keep Electron's own UA there.
      if (platform !== 'youtube') win.webContents.setUserAgent(UA);
      win.loadURL(url).catch(() => {});
      win.on('closed', () => resolve({ ok: true }));
    });
  }
  return { run, login, importKickFollows: (partition) => api.importKickFollows(partition) };
}

let runnerRef = null;
function register(ipcMain, electron, getMainWindow) {
  const runner = makeRunner(electron, getMainWindow);
  runnerRef = runner;
  ipcMain.handle('web-follow', (_e, opts) => runner.run(opts || {}));
  ipcMain.handle('kick-import-follows', (_e, opts) => runner.importKickFollows(opts && opts.partition));
  // platform string (back-compat, main session) or { platform, partition }.
  ipcMain.handle('web-login', (_e, arg) => {
    const o = (arg && typeof arg === 'object') ? arg : { platform: arg };
    return runner.login(o.platform, getMainWindow && getMainWindow(), o.partition);
  });
}

const run = (o) => (runnerRef ? runnerRef.run(o || {}) : Promise.resolve({ ok: false, error: 'follow runner not ready' }));

module.exports = { register, pageUrl, run };
