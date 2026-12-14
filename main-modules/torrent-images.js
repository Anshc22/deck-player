'use strict';
const cheerio = require('cheerio');
const U = require('./torrent-utils');
const H = require('./torrent-image-hosts');
const ART = /(?:^|[\s/_-])(?:cover|poster|artwork|screenshots?|screen[-_]?shots?|gallery|scene[-_]?thumb|preview[-_]?image)(?:[\s/_.-]|\d|$)/i;
const CONTROL = /(?:^|[\s_.-])(?:dl|download(?:torrent|button)?|dltorrent|search(?:torrent)?|main[-_]?menu|menu|navigation|navbar|nav|button|btn|icons?|arrow|uparrow|downarrow|down|up|prev|next|comments?|magnet|bookmarks?|rss|rating|verified|verify|check(?:mark)?|tick|stars?|seeders?|leechers?|peers?|health|sprite|csprite|avatar|badge|banner|logo|tracker|advert|pixel|loading)(?:[\s_.-]|\d|$)/i;
const tokens = value => String(value || '').replace(/([a-z])([A-Z])/g, '$1 $2');
function assetControl(value) {
  try {
    const url = new URL(value), pathname = decodeURIComponent(url.pathname), filename = pathname.split('/').pop();
    const lime = /(?:^|\.)limetorrents\.[a-z.]+$/i.test(url.hostname);
    return /^track(?:_|$)/i.test(url.searchParams.get('kind') || '') || /\/(?:icons?|logos?|buttons?|badges?|banners?|sprites?|avatars?|ads?|adverts?|trackers?|tracking|pixels?|beacons?)\//i.test(pathname) || /\.(?:ico|svg)$/i.test(filename) || !ART.test(pathname) && (CONTROL.test(tokens(filename)) || lime && /\/(?:images|img|css|templates)\//i.test(pathname));
  } catch (_) { return true; }
}
function urls(values, base) {
  return [...new Set((Array.isArray(values) ? values : [values]).map(value => U.publicURL(value, base)).filter(value => {
    if (!value) return false;
    if (assetControl(value)) return false;
    const u = new URL(value);
    return ![...u.searchParams.keys()].some(key => /^(?:api_?key|password|sid|token|auth)$/i.test(key));
  }))].slice(0, 6);
}
function collect(html, base, details = false) {
  const $ = cheerio.load(html); const images = [], rejected = new Set();
  $('a[href]').each((_i, e) => {
    const link = $(e), page = U.publicURL(link.attr('href'), base);
    if (H.isPage(page) && !link.closest('nav, header, footer, .advert, .ads, .toolbar, .menu').length) images.push(page);
  });
  if (details) $('meta[property="og:image"], meta[name="twitter:image"]').each((_i, e) => images.push($(e).attr('content')));
  $('img').each((_i, e) => {
    const img = $(e), src = img.attr('data-src') || img.attr('data-original') || img.attr('data-lazy-src') || img.attr('src');
    if (!src) return;
    const reject = () => { for (const value of [src, img.attr('src'), img.attr('data-src'), img.attr('data-original'), img.attr('data-lazy-src')]) { const url = U.publicURL(value, base); if (url) rejected.add(url); } };
    const markers = [img.attr('class'), img.attr('id'), img.attr('alt'), src].join(' '), artwork = ART.test(markers) || img.closest('.screenshots, .screenshot, .gallery, .poster, .cover, .artwork, [data-gallery]').length > 0;
    // Global navigation, ads and action widgets are never torrent artwork.
    if (img.closest('nav, header, footer, button, media-subnav, [role="navigation"], [role="button"], [role="search"], .menu, .main-menu, .navigation, .navbar, .toolbar, .icon-links, .information-menu, .collection-list, .collection-item, .related-items, .recommendations, .social-links, .sharee, #sharer, .download-buttons, .download-links, .csprite_dltorrent, .advert, .advertisement, .ads, #menu').length || img.closest('aside').length && !artwork) { reject(); return; }
    if (!artwork && CONTROL.test(tokens([img.attr('class'), img.attr('id')].join(' ')))) { reject(); return; }
    const action = img.closest('a'), labels = [img.attr('alt'), img.attr('title'), action.attr('title'), action.text()];
    const href = action.attr('href') || '', path = U.publicURL(href, base);
    const actionPath = path && new URL(path).pathname, fragment = path && new URL(path).hash;
    if (/(?:^|[-_/#])(?:comments?|reviews?|bookmarks?|download|magnet|vote|report)(?:[-_/]|$)/i.test(fragment || '')) { reject(); return; }
    if (labels.some(label => /^(?:click (?:here )?to )?(?:download(?: torrent| anonymously| now)?|magnet(?: download)?|comments?|add to bookmarks|rss|search|main menu|verified(?: torrent)?|vote|report|login|sign in)$/i.test((label || '').trim())) || /^magnet:/i.test(href) || !artwork && (/\/(?:downloads?|dl|comments?|search|bookmarks?|login|register|signup|rss|votes?|rating|report)(?:[/._-]|$)/i.test(actionPath || '') || /\.torrent$/i.test(actionPath || '') || CONTROL.test(tokens([action.attr('class'), action.attr('id')].join(' '))))) { reject(); return; }
    if ((img.attr('width') && Number(img.attr('width')) < 64) || (img.attr('height') && Number(img.attr('height')) < 48)) { reject(); return; }
    images.push(H.isPage(path) ? path : src);
  });
  const accepted = urls(images.map(value => U.publicURL(value, base)).filter(url => !rejected.has(url)));
  return { images: accepted, rejected };
}
function extract(html, base, details = false) { return collect(html, base, details).images; }
function merge(existing, html, base) {
  const { images, rejected } = collect(html, base, true);
  return urls([...(existing || []).filter(url => !rejected.has(url)), ...images]);
}
function sameSite(value, expected) {
  try {
    if (!U.publicURL(value) || !U.publicURL(expected)) return false;
    const hostname = url => new URL(url).hostname.toLowerCase().replace(/^www\d*\./, '');
    const a = hostname(value), b = hostname(expected);
    return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
  } catch (_) { return false; }
}
// Image hosts sit behind Cloudflare-style edge caches: an HTTP 5xx (520 unknown
// error, 521/522/524 included) means the origin stumbled, not that the URL is
// bad. Retry ONCE after a short pause, then report a friendly host error the
// photo viewer recognizes. 4xx fails fast — retrying a rejected request only
// hammers the host. Hotlink protection answers 403, not 520, so no Referer
// spoofing is applied here.
const IMAGE_HOST_ERROR = 'Screenshot unavailable — the image host returned an error.';
const RETRY_DELAY_MS = 800;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// readBytes/read report failures as `Error('HTTP <status>')`; pull the status back out.
function httpStatus(error) {
  const m = /^HTTP (\d{3})$/.exec(String((error && error.message) || ''));
  return m ? Number(m[1]) : 0;
}
function create({ fetcher, nativeImage }) {
  const cache = new Map(), pending = new Map();
  async function load(url, full = false) {
    if (!urls([url]).length) throw new Error('No preview is available.');
    const key = (full ? 'full:' : 'thumb:') + url;
    if (cache.has(key)) return cache.get(key);
    if (pending.has(key)) return pending.get(key);
    const task = (async () => {
      const S = require('./torrent-sources');
      const options = { signal: AbortSignal.timeout(15000), credentials: 'include' };
      const max = (full ? 12 : 4) * 1024 * 1024;
      async function fetchTextOnce(target) {
        const response = await S.fetchPublic(fetcher, target, options);
        return { response, text: await S.read(response, 2 * 1024 * 1024) };
      }
      async function fetchBytesOnce(target) {
        const response = await S.fetchPublic(fetcher, target, options);
        return { response, bytes: await S.readBytes(response, max) };
      }
      // One step with exactly one retry on HTTP 5xx; a persistent 5xx becomes
      // the friendly host error, everything else rethrows untouched.
      async function step(once) {
        try { return await once(); }
        catch (error) {
          const status = httpStatus(error);
          if (status < 500 || status > 599) throw error;
          await sleep(RETRY_DELAY_MS);
          try { return await once(); }
          catch (retryError) {
            if (httpStatus(retryError) >= 500) throw new Error(IMAGE_HOST_ERROR);
            throw retryError;
          }
        }
      }
      let response, bytes;
      if (H.isPage(url)) {
        const page = await step(() => fetchTextOnce(url));
        response = page.response;
        const base = response.finalURL || response.url || url;
        if (!sameSite(base, url) || !H.isPage(base)) throw new Error('The image host redirected to another website.');
        const images = H.candidates(page.text, base, full);
        if (!images.length) throw new Error('The image host has no readable screenshot.');
        const shot = await step(() => fetchBytesOnce(images[0]));
        response = shot.response; bytes = shot.bytes;
        if (!sameSite(response.finalURL || response.url || images[0], base)) throw new Error('The screenshot redirected to another website.');
      } else {
        const direct = await step(() => fetchBytesOnce(url));
        response = direct.response; bytes = direct.bytes;
      }
      const magic = bytes.subarray(0, 12);
      if (!(magic.subarray(0, 3).equals(Buffer.from([255, 216, 255])) || magic.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || /^GIF8[79]a/.test(magic.toString('ascii')) || magic.toString('ascii', 0, 4) === 'RIFF' && magic.toString('ascii', 8, 12) === 'WEBP')) throw new Error('This preview is not a supported image.');
      const image = nativeImage.createFromBuffer(bytes), { width, height } = image.getSize();
      if (image.isEmpty() || width * height > 24000000) throw new Error('This preview is too large or unreadable.');
      if (width < 64 || height < 48) throw new Error('This picture is a small site icon, not a torrent preview.');
      const factor = full ? 1 : Math.min(1, 480 / width, 280 / height);
      const data = image.resize({ width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) }).toDataURL();
      cache.set(key, data); const group = [...cache.keys()].filter(k => k.startsWith(full ? 'full:' : 'thumb:')); if (group.length > (full ? 6 : 100)) cache.delete(group[0]); return data;
    })().finally(() => pending.delete(key));
    pending.set(key, task); return task;
  }
  return { load };
}
module.exports = { urls, extract, merge, sameSite, create, IMAGE_HOST_ERROR };
