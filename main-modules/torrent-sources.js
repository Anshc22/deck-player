'use strict';
const cheerio = require('cheerio');
const U = require('./torrent-utils');
const slug = q => q.trim().split(/\s+/).map(encodeURIComponent).join('-');
const BUILTIN = [
  { id: 'ext', name: 'EXT.to', about: 'General', url: 'https://ext.to', mode: 'html', search: q => 'https://ext.to/search/?q=' + encodeURIComponent(q), enabled: true },
  { id: 'archive', name: 'Internet Archive', about: 'Public domain & open media', url: 'https://archive.org', mode: 'archive', enabled: true },
  { id: 'archive-direct', name: 'Internet Archive (files)', about: 'Playable & downloadable files — no torrent needed', url: 'https://archive.org', mode: 'archive-direct', enabled: true },
  { id: 'nyaa', name: 'Nyaa', about: 'Anime & Asian media', url: 'https://nyaa.si', mode: 'rss', search: q => 'https://nyaa.si/?page=rss&q=' + encodeURIComponent(q), enabled: true },
  { id: 'animetosho', name: 'Anime Tosho', about: 'Anime', url: 'https://animetosho.org', mode: 'rss', search: q => 'https://animetosho.org/feed/rss2?q=' + encodeURIComponent(q), enabled: true },
  { id: 'torrentscsv', name: 'Torrents.csv', about: 'General · open database', url: 'https://torrents-csv.com', mode: 'csv', enabled: true },
  { id: 'solidtorrents', name: 'SolidTorrents', about: 'General · currently unreachable', url: 'https://solidtorrents.to', mode: 'html', search: q => 'https://solidtorrents.to/search?q=' + encodeURIComponent(q) + '&sort=seeders&sort=desc', enabled: false },
  { id: 'limetorrents', name: 'LimeTorrents', about: 'General', url: 'https://www.limetorrents.fun', mode: 'rss', search: q => 'https://www.limetorrents.fun/searchrss/' + slug(q) + '/', enabled: true },
  { id: 'linuxtracker', name: 'LinuxTracker', about: 'Linux & BSD images', url: 'https://linuxtracker.org', mode: 'html', search: q => 'https://linuxtracker.org/index.php?page=torrents&search=' + encodeURIComponent(q) + '&sort=seeders&order=desc', enabled: false },
  { id: 'piratebay', name: 'The Pirate Bay', about: 'General', url: 'https://apibay.org', mode: 'bay', enabled: false },
  { id: 'yts', name: 'YTS', about: 'Movies', url: 'https://yts.gg', api: 'https://movies-api.accel.li', mode: 'yts', enabled: false },
  { id: 'bitsearch', name: 'BitSearch', about: 'General · DHT index', url: 'https://bitsearch.to', mode: 'html', search: q => 'https://bitsearch.to/search?q=' + encodeURIComponent(q) + '&sort=seeders', parse: parseBitSearch, enabled: false },
  { id: 'knaben', name: 'Knaben', about: 'Meta-search across many trackers', url: 'https://knaben.org', api: 'https://api.knaben.org/v1', mode: 'knaben', enabled: false },
  { id: 'torrentdownloads', name: 'TorrentDownloads', about: 'General', url: 'https://www.torrentdownloads.pro', mode: 'rss', search: q => 'https://www.torrentdownloads.pro/rss.xml?type=search&search=' + encodeURIComponent(q), enabled: false },
  { id: 'therarbg', name: 'TheRARBG', about: 'Movies, TV & general', url: 'https://therarbg.to', mode: 'html', search: q => 'https://therarbg.to/get-posts/keywords:' + encodeURIComponent(q) + ':order:-se/', enabled: false },
  { id: 'tokyotosho', name: 'Tokyo Toshokan', about: 'Anime & Japanese media', url: 'https://www.tokyotosho.info', mode: 'rss', search: q => 'https://www.tokyotosho.info/rss.php?terms=' + encodeURIComponent(q), enabled: false },
  { id: 'subsplease', name: 'SubsPlease', about: 'Anime simulcasts', url: 'https://subsplease.org', mode: 'subsplease', search: q => 'https://subsplease.org/api/?f=search&tz=UTC&s=' + encodeURIComponent(q), enabled: false },
  { id: 'nekobt', name: 'nekoBT', about: 'Anime', url: 'https://nekobt.to', mode: 'nekobt', search: q => 'https://nekobt.to/api/v1/torrents/search?query=' + encodeURIComponent(q), enabled: false },
  { id: 'dmhy', name: 'DMHY', about: 'Anime · Chinese', url: 'https://share.dmhy.org', mode: 'rss', search: q => 'https://share.dmhy.org/topics/rss/rss.xml?keyword=' + encodeURIComponent(q), enabled: false },
  { id: 'mikan', name: 'Mikan Project', about: 'Anime · Chinese', url: 'https://mikanani.me', mode: 'rss', search: q => 'https://mikanani.me/RSS/Search?searchstr=' + encodeURIComponent(q), linkHash: /\/Episode\/([a-f\d]{40})$/i, enabled: false }
];
// Torrent caches name files by infohash, e.g. itorrents.net/torrent/<HASH>.torrent.
const CACHE_HASH = /\/torrent\/([a-f\d]{40})\.torrent(?:$|\?)/i;
function parseRSS(text, source) {
  const $ = cheerio.load(text, { xmlMode: true });
  const items = [];
  $('item').each((_i, el) => {
    const row = $(el); const get = tag => row.find(tag).first().text().trim();
    const hash = get('nyaa\\:infoHash') || get('torrent\\:infoHash') || get('infoHash');
    const attrs = {}; row.find('torznab\\:attr, newznab\\:attr').each((_n, a) => { attrs[$(a).attr('name')] = $(a).attr('value'); });
    const desc = cheerio.load(get('description')); const mag = get('nyaa\\:magnet') || attrs.magneturl || desc('a[href^="magnet:"]').attr('href');
    const link = get('link'); const enclosure = row.find('enclosure').attr('url');
    // Sites without dedicated tags put "Size: 1.2 GB" / "Seeds: 4 , Leechers 1" in the description.
    const descText = desc.root().text(), stat = re => (re.exec(descText) || [])[1];
    // Some feeds use a placeholder enclosure length of 0 or 1 byte.
    const enclosureLength = Number(row.find('enclosure').attr('length')) > 1 ? row.find('enclosure').attr('length') : '';
    const size = get('nyaa\\:size') || get('torrent\\:contentLength') || attrs.size || get('size') || stat(/(?:Total\s+)?Size:\s*([\d.,]+\s*[KMGTPE]?i?B)/i) || enclosureLength;
    const linkHash = (CACHE_HASH.exec(enclosure || '') || (source.linkHash && source.linkHash.exec(link)) || [])[1];
    const download = source.mapDownload ? source.mapDownload(enclosure || link) : enclosure || link;
    const images = [attrs.poster, attrs.image, ...row.find('media\\:thumbnail, media\\:content').map((_n, e) => $(e).attr('url')).get(), ...require('./torrent-images').extract(get('description'), source.url)];
    const result = U.result({ title: get('title'), hash: hash || attrs.infohash || get('info_hash') || linkHash, magnet: mag, download, detail: get('comments') || (get('guid').startsWith('http') ? get('guid') : link), images, size, seeds: get('nyaa\\:seeders') || attrs.seeders || get('seeders') || stat(/Seed(?:s|ers):?\s*([\d,]+)/i), leeches: get('nyaa\\:leechers') || attrs.peers || get('leechers') || stat(/Leech(?:es|ers):?\s*([\d,]+)/i), date: get('pubDate'), fileCount: stat(/\b(\d{1,6})\s*file(?:\(s\)|s)?(?![a-z])/i) }, source);
    if (result) items.push(result);
  });
  return items;
}
function parseHTML(text, source) {
  const $ = cheerio.load(text);
  if (/just a moment|verify you are human|checking your browser/i.test($('title').text()) || $('#challenge-form').length) throw new Error(source.name + ' needs verification. Use Verify site, then retry.');
  const items = [], seen = new Set();
  let rows = $('table tr, .search-result, .search-result-item, .torrent-item');
  if (!rows.length) rows = $('.card:has(a[href^="magnet:"]), .result:has(a[href])');
  rows.each((_i, el) => {
    const row = $(el); const links = row.find('a[href]');
    let titleLink = links.filter((_n, a) => /torrent|\/view\/|\/torrent\/|\/[\w.-]+-\d+\/?$|\.html$/i.test($(a).attr('href') || '') && !/download|magnet|torrentcache|\.torrent/i.test($(a).attr('href') || '')).first();
    if (!titleLink.length) titleLink = row.find('.name a, .title a, h5 a, h4 a, .torrent-title a').first();
    if (!titleLink.length) titleLink = links.filter((_n, a) => ($(a).text().trim().length > 8) && !/magnet:|download|category|\/user\//.test($(a).attr('href') || '')).first();
    const title = titleLink.text().trim();
    const detail = U.publicURL(titleLink.attr('href'), source.url);
    const mag = links.filter('[href^="magnet:"]').first().attr('href');
    const dl = links.filter((_n, a) => /\.torrent(?:$|\?)|\/download\//i.test($(a).attr('href') || '')).first().attr('href');
    if (!title || seen.has(detail || mag) || (!mag && !detail && !dl)) return;
    seen.add(detail || mag);
    const cells = row.find('td');
    const rowText = cells.length ? cells.map((_n, td) => $(td).text()).get().join(' ') : row.text();
    const rowSize = row.find('.size, .torrent-size').first().text() || (rowText.match(/\b[\d.,]+\s*[KMGT]i?B\b/i) || [])[0];
    let seeds = row.find('.seeders, .seeds, .table-seed, .tdseed, .text-success').first().text().trim();
    let leeches = row.find('.leechers, .leeches, .table-leech, .tdleech, .text-danger').first().text().trim();
    if (!seeds && cells.length >= 4) { seeds = cells.eq(-2).text().trim(); leeches = cells.eq(-1).text().trim(); }
    const images = require('./torrent-images').extract($.html(el), source.url);
    const result = U.result({ title, detail, magnet: mag, download: dl, images, size: rowSize, seeds, leeches, date: htmlDate(rowText) }, source);
    if (result) items.push(result);
  });
  if (!items.length && !/no (?:torrents|results|matches)|nothing found|0 torrents|not found/i.test($('body').text())) throw new Error('The site returned no readable results. Its layout may have changed.');
  return items;
}
// Row dates keep Newest sort and age filters working for HTML sources.
// Only unambiguous calendar dates qualify; anything else stays undated.
function htmlDate(rowText) {
  const text = String(rowText || '');
  const iso = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?\b/.exec(text)?.[0];
  if (iso) return iso;
  const month = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}\b/.exec(text)?.[0]
    || /\b\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}\b/.exec(text)?.[0];
  if (month) return month;
  if (/\bToday\b/i.test(text)) return new Date().toISOString();
  if (/\bYesterday\b/i.test(text)) return new Date(Date.now() - 86400000).toISOString();
  return '';
}
// BitSearch lists cards without magnets; Details resolves the magnet on demand.
function parseBitSearch(text, source) {
  const $ = cheerio.load(text), items = [];
  if (/just a moment|verify you are human/i.test($('title').text())) throw new Error(source.name + ' needs verification. Use Verify site, then retry.');
  $('h3 a[href^="/torrent/"]').each((_i, el) => {
    const link = $(el), card = link.closest('h3').parent().parent(), stat = word => card.find('span').filter((_n, s) => $(s).text().trim().toLowerCase() === word).prev().text();
    const size = card.find('span').map((_n, s) => $(s).text().trim()).get().find(t => /^[\d.,]+\s*[KMGTP]?i?B$/i.test(t));
    const result = U.result({ title: link.text(), detail: link.attr('href'), magnet: card.find('a[href^="magnet:"]').attr('href'), size, seeds: stat('seeders'), leeches: stat('leechers') }, source);
    if (result) items.push(result);
  });
  if (!items.length && !/no (?:torrents|results)|nothing found/i.test($('body').text())) throw new Error('The site returned no readable results. Its layout may have changed.');
  return items;
}
// Archive metadata titles are sometimes stored HTML-escaped (e.g. "&#124;").
const entities = t => t.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, d, h, n) => {
  if (n) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n.toLowerCase()];
  const code = d ? Number(d) : parseInt(h, 16); return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
});
async function readBytes(response, max = 8 * 1024 * 1024) {
  if (!response.ok) {
    const err = new Error(response.status === 403 ? 'The site blocked the request. Verify the site and retry.' : response.status === 429 ? 'The site is busy. Wait a moment and retry.' : 'HTTP ' + response.status);
    err.status = response.status;
    throw err;
  }
  if (Number(response.headers.get('content-length') || 0) > max) throw new Error('Source response is too large.');
  if (!response.body) return Buffer.alloc(0);
  const chunks = []; let n = 0;
  for await (const chunk of response.body) { n += chunk.length; if (n > max) { await response.body.cancel?.().catch(() => {}); throw new Error('Source response is too large.'); } chunks.push(Buffer.from(chunk)); }
  return Buffer.concat(chunks);
}
async function read(response, max) { return (await readBytes(response, max)).toString('utf8'); }
async function fetchPublic(fetcher, url, options = {}) {
  let target = U.publicURL(url);
  if (!target) throw new Error('Invalid download address.');
  for (let n = 0; n < 6; n++) {
    const response = await fetcher(target, { ...options, redirect: 'manual' });
    // Redirects are followed by hand, so response.url may be blank or the first hop.
    if (response.status < 300 || response.status >= 400) { try { response.finalURL = target; } catch (_) {} return response; }
    const location = response.headers.get('location');
    await response.body?.cancel().catch(() => {});
    const mag = options.allowMagnet && U.magnet(location);
    if (mag) return { magnet: mag.url };
    const next = U.publicURL(location, target);
    if (!next) throw new Error('The site redirected to an unsupported address.');
    target = next;
  }
  throw new Error('The site redirected too many times.');
}
async function search(source, query, fetcher, signal) {
  const q = encodeURIComponent(query); let url = source.search?.(query), body;
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/144.0.0.0 Safari/537.36', Accept: '*/*' };
  if (source.mode === 'archive') {
    const p = new URLSearchParams({ q: 'title:(' + query.replace(/["\\():]/g, ' ') + ') AND format:"Archive BitTorrent"', output: 'json', rows: '40', page: '1' });
    ['identifier', 'title', 'mediatype', 'date'].forEach(f => p.append('fl[]', f)); url = source.url + '/advancedsearch.php?' + p;
  } else if (source.mode === 'archive-direct') {
    const p = new URLSearchParams({ q: 'title:(' + query.replace(/["\\():]/g, ' ') + ')', output: 'json', rows: '20', page: '1' });
    ['identifier', 'title', 'mediatype', 'date'].forEach(f => p.append('fl[]', f)); url = source.url + '/advancedsearch.php?' + p;
  } else if (source.mode === 'csv') url = source.url + '/service/search?q=' + q + '&size=50';
  else if (source.mode === 'bay') url = source.url + '/q.php?q=' + q;
  else if (source.mode === 'yts') url = source.api + '/api/v2/list_movies.json?query_term=' + q + '&limit=50&sort_by=seeds';
  else if (source.mode === 'knaben') { url = source.api; headers['Content-Type'] = 'application/json'; body = JSON.stringify({ search_type: '100%', search_field: 'title', query, order_by: 'seeders', order_direction: 'desc', size: 100, hide_unsafe: true, hide_xxx: true }); }
  const response = await fetcher(url, { signal, headers, credentials: 'include', ...(body ? { method: 'POST', body } : {}) });
  const text = await read(response), resolvedSource = { ...source, url: U.publicURL(response.url) || source.url };
  if (source.mode === 'rss') return parseRSS(text, resolvedSource);
  if (source.mode === 'html') return (source.parse || parseHTML)(text, resolvedSource);
  const data = JSON.parse(text); let items = [];
  if (source.mode === 'archive-direct') {
    const docs = (data.response?.docs || []).slice(0, 20);
    const encodePath = (p) => String(p || '').split('/').map(encodeURIComponent).join('/');
    const enriched = new Array(docs.length).fill(null);
    let nextIdx = 0;
    const worker = async () => {
      while (nextIdx < docs.length) {
        const idx = nextIdx++;
        const x = docs[idx];
        const id = String(x.identifier || '');
        if (!id) continue;
        let files = [];
        try {
          const mr = await fetcher(source.url + '/metadata/' + encodeURIComponent(id), { signal, headers });
          const md = JSON.parse(await read(mr));
          files = Array.isArray(md.files) ? md.files : [];
        } catch (_) { continue; }
        const pick = (re) => files.filter(f => re.test(String(f.name || ''))).sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))[0];
        const file = pick(/\.(mp4|m4v|webm|mkv|mov|avi|wmv|ogv|mpg|mpeg|3gp)$/i) || pick(/\.(mp3|m4a|ogg|flac|opus|aac|wma)$/i) || pick(/\.(pdf|epub|cbz|zip)$/i);
        const tor = files.find(f => /_archive\.torrent$/i.test(String(f.name || '')));
        if (!file && !tor) continue;
        enriched[idx] = {
          title: entities(String(x.title || id)),
          download: tor ? source.url + '/download/' + encodeURIComponent(id) + '/' + encodePath(tor.name) : '',
          detail: source.url + '/details/' + encodeURIComponent(id),
          image: source.url + '/services/img/' + encodeURIComponent(id),
          kind: x.mediatype, date: x.date || '',
          size: file ? Number(file.size) || null : null,
          directUrl: file ? source.url + '/download/' + encodeURIComponent(id) + '/' + encodePath(file.name) : '',
          directName: file ? String(file.name) : '',
          directSize: file ? Number(file.size) || null : null,
          directFormat: file ? String(file.name).split('.').pop().toLowerCase() : ''
        };
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, docs.length) }, worker));
    return enriched.filter(Boolean).map(x => U.result(x, resolvedSource)).filter(Boolean);
  }
  if (source.mode === 'archive') items = (data.response?.docs || []).map(x => ({ title: entities(String(x.title || x.identifier)), download: source.url + '/download/' + encodeURIComponent(x.identifier) + '/' + encodeURIComponent(x.identifier) + '_archive.torrent', detail: source.url + '/details/' + encodeURIComponent(x.identifier), image: source.url + '/services/img/' + encodeURIComponent(x.identifier), kind: x.mediatype, date: x.date || '' }));
  if (source.mode === 'csv') items = (data.torrents || data.results || (Array.isArray(data) ? data : [])).map(x => ({ title: x.name, hash: x.infohash, size: x.size_bytes ?? x.size, seeds: x.seeders, leeches: x.leechers, date: Number(x.created_unix) || '' }));
  if (source.mode === 'bay') items = (Array.isArray(data) ? data : []).filter(x => x.id !== '0').map(x => ({ title: x.name, hash: x.info_hash, size: Number(x.size), seeds: x.seeders, leeches: x.leechers, fileCount: x.num_files, date: Number(x.added) || '', detail: 'https://thepiratebay.org/description.php?id=' + encodeURIComponent(x.id) }));
  if (source.mode === 'yts') for (const movie of data.data?.movies || []) for (const t of movie.torrents || []) items.push({ title: (movie.title_long || movie.title) + ' ' + t.quality + ' ' + t.type, hash: t.hash, size: t.size_bytes, seeds: t.seeds, leeches: t.peers, download: t.url, detail: movie.url, image: movie.medium_cover_image || movie.small_cover_image, kind: 'movies', date: Number(t.date_uploaded_unix) || '' });
  if (source.mode === 'knaben') items = (data.hits || []).map(x => ({ title: x.title, hash: x.hash, magnet: x.magnetUrl, download: x.link, detail: x.details, size: x.bytes, seeds: x.seeders, leeches: x.peers, date: x.date, kind: x.category }));
  if (source.mode === 'subsplease') for (const show of Object.values(data && typeof data === 'object' && !Array.isArray(data) ? data : {})) for (const d of show?.downloads || []) items.push({ title: '[SubsPlease] ' + show.show + ' - ' + show.episode + ' (' + d.res + 'p)', magnet: d.magnet, size: Number(/[?&]xl=(\d+)/.exec(d.magnet || '')?.[1]) || null, detail: show.page ? source.url + '/shows/' + encodeURIComponent(show.page) + '/' : '', image: show.image_url, date: show.release_date, kind: 'anime' });
  if (source.mode === 'nekobt') items = (data.data?.results || []).filter(x => !x.deleted && !x.hidden).map(x => { const at = Number(x.uploaded_at); return { title: x.title, hash: x.infohash, magnet: x.magnet, size: Number(x.filesize), seeds: x.seeders, leeches: x.leechers, detail: source.url + '/torrents/' + encodeURIComponent(x.id), date: Number.isFinite(at) ? new Date(at < 1e12 ? at * 1000 : at).toISOString() : '', kind: 'anime' }; });
  return items.map(x => U.result(x, resolvedSource)).filter(Boolean);
}
module.exports = { BUILTIN, parseRSS, parseHTML, parseBitSearch, htmlDate, readBytes, read, fetchPublic, search };
