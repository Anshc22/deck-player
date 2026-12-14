'use strict';
const U = require('./torrent-utils');
const S = require('./torrent-sources');
const cheerio = require('cheerio');
function create({ config, secret, fetcher = (...args) => fetch(...args), webCookies = async () => [] }) {
  let sid = '', loginPromise = null, identity = '';
  let helperCookie = '', helperIdentity = '';
  const helperDownloads = new Map();
  function reset() { sid = ''; identity = ''; }
  async function login() {
    const c = config(); const key = c.qbitUrl + '|' + c.username;
    if (identity !== key) reset();
    if (identity === key) return;
    if (loginPromise) return loginPromise;
    loginPromise = (async () => {
      const url = U.localURL(c.qbitUrl), password = secret('password');
      const r = await fetcher(url + '/api/v2/auth/login', { method: 'POST', headers: { Origin: url, Referer: url + '/', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ username: c.username || 'admin', password }), signal: AbortSignal.timeout(12000), redirect: 'error' });
      // qBittorrent explains refusals in the body ("Your IP address has been
      // banned after too many failed authentication attempts."); surface that
      // instead of the generic blocked/failed message.
      const text = await S.read(r, 10000).catch(async () => { try { return await r.text(); } catch (_) { return ''; } });
      if (text.trim() !== 'Ok.') {
        const reason = text.trim();
        throw new Error(/banned after too many failed/i.test(reason) ? reason + ' Wait for the ban to expire, or restart qBittorrent, then retry.' : 'qBittorrent login failed. Check your Web UI username and password in Connections.');
      }
      sid = /(?:^|[,;]\s*)SID=([^; ,]+)/i.exec(r.headers.get('set-cookie') || '')?.[1] || '';
      // Explicitly configured localhost authentication bypass also returns Ok.
      identity = key;
    })().finally(() => { loginPromise = null; });
    return loginPromise;
  }
  async function qbit(route, params, post = false, retry = true) {
    await login(); const c = config(); const url = U.localURL(c.qbitUrl);
    const options = { headers: { Origin: url, Referer: url + '/', ...(sid ? { Cookie: 'SID=' + sid } : {}) }, signal: AbortSignal.timeout(15000), redirect: 'error' };
    let suffix = '';
    if (post) {
      options.method = 'POST';
      if (params instanceof FormData) options.body = params;
      else { options.headers['Content-Type'] = 'application/x-www-form-urlencoded'; options.body = new URLSearchParams(params || {}); }
    } else if (params) suffix = '?' + new URLSearchParams(params);
    const r = await fetcher(url + '/api/v2/' + route + suffix, options);
    if (r.status === 403 && retry) { reset(); return qbit(route, params, post, false); }
    if (r.status === 415 && route === 'torrents/add') {
      await r.body?.cancel().catch(() => {});
      const error = new Error('qBittorrent rejected invalid torrent data (HTTP 415). Try the Magnet button or the magnet on its Details page.');
      error.status = 415; throw error;
    }
    const body = await S.read(r);
    if (r.headers.get('content-type')?.includes('json')) return JSON.parse(body);
    return body;
  }
  async function jackettResponse(response, key) {
    let text = '';
    try {
      // Failed Torznab requests often include useful XML/JSON error details.
      // Read only a small bounded body instead of discarding it at the status check.
      text = await S.read(response.ok ? response : { ok: true, headers: response.headers, body: response.body }, response.ok ? undefined : 64 * 1024);
    } catch (e) { if (response.ok) throw e; await response.body?.cancel().catch(() => {}); }
    const xml = cheerio.load(text, { xmlMode: true });
    let reason = xml('error').first().attr('description') || xml('error').first().text();
    if (!reason && /^\s*\{/.test(text)) {
      try {
        const data = JSON.parse(text), error = data.error ?? data.Error;
        reason = typeof error === 'string' ? error : error?.message || error?.Message;
        if (!reason && (!response.ok || data.result === 'error')) reason = data.message || data.Message || data.description;
      } catch (_) {}
    }
    if (typeof reason !== 'string') reason = '';
    if (key) reason = reason.split(key).join('[hidden]');
    if (!response.ok) {
      const fallback = response.status === 401 || response.status === 403 ? 'Check the Jackett address and API key in Connections.' : 'Open helper settings and test this source for more details.';
      throw new Error(U.errorText('Jackett HTTP ' + response.status + ' — ' + (reason || fallback)));
    }
    if (reason) throw new Error(U.errorText(reason));
    return text;
  }
  async function jackett(route, params = {}, post = false) {
    const c = config(); const url = U.localURL(c.jackettUrl);
    const key = secret('jackettKey'); if (!key) throw new Error('Connect the search helper in Connections.');
    const p = new URLSearchParams(post ? { apikey: key } : { ...params, apikey: key });
    const options = { headers: { Accept: 'application/json', Origin: url, Referer: url + '/' }, signal: AbortSignal.timeout(22000), redirect: 'error' };
    if (!route.includes('/results/')) {
      if (helperIdentity !== url) { helperCookie = ''; helperIdentity = url; }
      const cookies = await webCookies(url);
      if (cookies.some(c => c.name === 'Jackett')) helperCookie = cookies.map(c => c.name + '=' + c.value).join('; ');
      if (!helperCookie) {
        const jar = new Map(); let target = url + '/UI/Login';
        for (let n = 0; n < 8; n++) {
          const login = await fetcher(target, { headers: { ...(jar.size ? { Cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') } : {}) }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
          for (const raw of login.headers.getSetCookie?.() || [login.headers.get('set-cookie') || '']) { const match = /^([^=;\s]+)=([^;]*)/.exec(raw); if (match) jar.set(match[1], match[2]); }
          const redirect = login.headers.get('location');
          if (!redirect || login.status < 300 || login.status >= 400) break;
          const next = new URL(redirect, target); if (next.origin !== url) throw new Error('The search helper redirected outside its local address.'); target = next.href;
        }
        if (!jar.has('Jackett')) throw new Error('Sign in to the search helper using Open helper settings in Connections, then retry.');
        helperCookie = [...jar].map(([k, v]) => k + '=' + v).join('; ');
      }
      options.headers.Cookie = helperCookie;
    }
    if (post) { options.method = 'POST'; options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(params); }
    const r = await fetcher(url + '/' + route + '?' + p, options);
    const text = await jackettResponse(r, key);
    return r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  }
  async function catalog(configured = false) {
    const text = await jackett('api/v2.0/indexers/all/results/torznab/api', { t: 'indexers', configured: String(configured) });
    const $ = cheerio.load(String(text), { xmlMode: true }); const out = [];
    $('indexer').each((_i, node) => {
      const e = $(node); const id = e.attr('id');
      if (!id || !/^[a-z\d_-]+$/i.test(id)) return;
      out.push({ id: 'jackett:' + id, name: e.find('title').first().text() || id, type: e.attr('type') || e.find('type').text(), configured: e.attr('configured') === 'true' || configured, url: U.publicURL(e.find('link').first().text()), kind: 'jackett' });
    });
    return out;
  }
  async function jackettSearch(source, query, signal) {
    const c = config(); const url = U.localURL(c.jackettUrl); const key = secret('jackettKey');
    const params = new URLSearchParams({ apikey: key, t: 'search', q: query, limit: '100' });
    const r = await fetcher(url + '/api/v2.0/indexers/' + source.id.slice(8) + '/results/torznab/api?' + params, { signal, redirect: 'error' });
    const body = await jackettResponse(r, key);
    // Jackett proxies torrent files through its own authenticated /dl/ route.
    // Keep that address and API key in the main process, never in UI results.
    return S.parseRSS(body, { ...source, mapDownload: value => {
      try {
        const dl = new URL(value), base = new URL(url);
        if (U.localURL(dl.origin) !== base.origin || !dl.pathname.startsWith('/dl/' + source.id.slice(8) + '/')) return value;
        const opaque = 'https://deck-torrent.invalid/' + require('crypto').createHash('sha256').update(dl.href).digest('hex') + '.torrent';
        helperDownloads.set(opaque, { url: dl.href, origin: base.origin });
        if (helperDownloads.size > 4000) helperDownloads.delete(helperDownloads.keys().next().value);
        return opaque;
      } catch (_) { return value; }
    } });
  }
  function hasDownload(value) { return helperDownloads.has(value); }
  async function fetchDownload(value, signal) {
    const item = helperDownloads.get(value);
    if (!item || item.origin !== U.localURL(config().jackettUrl)) throw new Error('This helper download expired. Search again.');
    let target = item.url;
    const scope = new URL(item.url).pathname.split('/').slice(0, 3).join('/') + '/';
    for (let n = 0; n < 6; n++) {
      const r = await fetcher(target, { signal, redirect: 'manual' });
      if (r.status < 300 || r.status >= 400) return r;
      const location = r.headers.get('location'); await r.body?.cancel().catch(() => {});
      if (!location) throw new Error('The helper returned a redirect without a download address.');
      const mag = U.magnet(location); if (mag) return { magnet: mag.url };
      let next; try { next = new URL(location, target); } catch (_) {}
      if (next && next.origin === item.origin && !next.username && !next.password && next.pathname.startsWith(scope)) { target = next.href; continue; }
      const publicTarget = U.publicURL(location, target);
      if (!publicTarget) throw new Error('The helper redirected to an unsupported download address.');
      return S.fetchPublic(fetcher, publicTarget, { signal, allowMagnet: true });
    }
    throw new Error('The helper redirected too many times.');
  }
  return { qbit, jackett, catalog, jackettSearch, reset, hasDownload, fetchDownload };
}
module.exports = { create };
