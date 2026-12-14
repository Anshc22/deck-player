'use strict';
const cheerio = require('cheerio'), U = require('./torrent-utils');
const rules = [
  { root: /(?:^|\.)fastpic\.(?:org|ru|su)$/i, path: /^\/view\/.*\.(?:jpe?g|png|gif|webp)\.html$/i },
  { root: /(?:^|\.)trafficimage\.club$/i, path: /^\/image\/[\w-]+/i },
  { root: /(?:^|\.)(?:imagebam\.com|imgbox\.com|pixhost\.to|postimg\.cc|ibb\.co)$/i, path: /^\/(?:view\/|show\/)?[a-z\d][\w/-]+/i }
];
function rule(value) {
  const safe = U.publicURL(value); if (!safe) return null;
  const url = new URL(safe); if (/\.(?:jpe?g|png|gif|webp)$/i.test(url.pathname)) return null;
  return rules.find(r => r.root.test(url.hostname) && r.path.test(url.pathname)) || null;
}
function isPage(value) { return !!rule(value); }
function candidates(html, base, full = false) {
  const r = rule(base); if (!r) return [];
  const $ = cheerio.load(html), values = [];
  if (full && /fastpic\./i.test(new URL(base).hostname)) $('img[src*="/big/"]').each((_i, e) => values.push($(e).attr('src')));
  $('img.image, img#image, img#main-image, img#main_image, img#img, #image-container img, #image-viewer-container img, #photo img').each((_i, e) => values.push($(e).attr('data-src') || $(e).attr('src')));
  $('meta[property="og:image"], meta[name="twitter:image"]').each((_i, e) => values.push($(e).attr('content')));
  return [...new Set(values.map(v => U.publicURL(v, base)).filter(v => {
    if (!v) return false; const u = new URL(v);
    return r.root.test(u.hostname) && /\.(?:jpe?g|png|gif|webp)(?:$)/i.test(u.pathname) && !/\/(?:ads?|logos?|icons?|banners?|static)\//i.test(u.pathname) && ![...u.searchParams.keys()].some(k => /^(?:api_?key|password|sid|token|auth)$/i.test(k));
  }))].slice(0, 3);
}
module.exports = { isPage, candidates };
