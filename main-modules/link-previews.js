// Public chat-link previews. Parse remote data, never execute remote markup.
'use strict';
const cheerio = require('cheerio');
const dns = require('node:dns').promises;
const net = require('node:net');
const MAX_BYTES = 1500000;
const MAX_TEXT = 12000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
const text = (v, max = MAX_TEXT) => typeof v === 'string' ? v.replace(/\r/g, '').replace(/[\t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '';
const { pinnedFetch, isPublicHostString } = require('./fetch-public');
function publicHost(host) { return isPublicHostString(host); }
function safeUrl(value, base) {
  try {
    if (typeof value !== 'string' || value.length > 8192) return null;
    const u = new URL(value, base);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !publicHost(u.hostname)) return null;
    return u.href;
  } catch (_) { return null; }
}
function plain(html) {
  const $ = cheerio.load(String(html || '').slice(0, MAX_BYTES));
  $('script,style,iframe,template,noscript').remove();
  $('br').replaceWith('\n'); $('p,div,blockquote,li').append('\n');
  return text($.root().text());
}
function mediaList(items, base) {
  const seen = new Set();
  return (items || []).filter(Boolean).map(m => ({ type: m.type === 'video' ? 'video' : 'image', url: safeUrl(m.url, base), poster: safeUrl(m.poster, base), alt: text(m.alt, 500) })).filter(m => m.url && !seen.has(m.url) && seen.add(m.url)).slice(0, 8);
}
function complete(d, url) {
  const media = mediaList(d.media || (d.img ? [{ url: d.img }] : []), url);
  const rawTitle = text(d.title, 500), desc = text(d.desc);
  const title = /^(Instagram|X|Twitter|Post on X|Facebook|TikTok|Reddit|Bluesky|Threads)$/i.test(rawTitle) ? '' : rawTitle;
  return { ok: !!(title || desc || media.length), url, title: title || null, desc: desc || null, author: text(d.author, 200) || null,
    avatar: safeUrl(d.avatar, url), site: text(d.site, 100) || new URL(url).hostname, media, img: media.find(m => m.type === 'image')?.url || media[0]?.poster || null,
    published: text(d.published, 100) || null, quote: d.quote ? { author: text(d.quote.author, 200), text: text(d.quote.text, 3000) } : null };
}
function fromHtml(html, url) {
  const $ = cheerio.load(html);
  const meta = new Map();
  $('meta').each((_i, e) => { const k = String($(e).attr('property') || $(e).attr('name') || '').toLowerCase(); const v = $(e).attr('content'); if (k && v) { if (!meta.has(k)) meta.set(k, []); meta.get(k).push(v); } });
  const get = (...keys) => keys.map(k => meta.get(k)?.[0]).find(Boolean) || '';
  const d = { title: get('og:title', 'twitter:title') || $('title').first().text(), desc: get('og:description', 'twitter:description', 'description'),
    author: get('author', 'article:author'), site: get('og:site_name'), published: get('article:published_time'), media: [] };
  for (const img of [...(meta.get('og:image:secure_url') || []), ...(meta.get('og:image') || []), ...(meta.get('twitter:image') || []), ...(meta.get('twitter:image:src') || [])]) d.media.push({ url: img, alt: get('og:image:alt', 'twitter:image:alt') });
  const video = get('og:video:secure_url', 'og:video', 'twitter:player:stream');
  if (video && (/video\/(mp4|webm)/i.test(get('og:video:type', 'twitter:player:stream:content_type')) || /\.(mp4|webm)([?#]|$)/i.test(video))) d.media.unshift({ type: 'video', url: video, poster: d.media[0]?.url });
  // JSON-LD supplies captions/article bodies on sites with generic OG cards.
  const objects = [];
  const visit = (v, depth = 0) => { if (!v || typeof v !== 'object' || depth > 8 || objects.length > 300) return; if (Array.isArray(v)) return v.forEach(x => visit(x, depth + 1)); objects.push(v); for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'subjectOf']) visit(v[k], depth + 1); };
  $('script[type="application/ld+json"]').slice(0, 15).each((_i, e) => { try { visit(JSON.parse($(e).text())); } catch (_) {} });
  const content = objects.find(o => /(?:Article|Posting|VideoObject|ImageObject|Photograph|Review|Recipe|Product|PodcastEpisode)/i.test([].concat(o['@type'] || []).join(' ')));
  if (content) {
    d.title = content.headline || content.name || d.title;
    d.desc = content.articleBody || content.text || content.caption || content.description || d.desc;
    if (typeof d.desc === 'string' && /<\/?(?:p|br|div|a|span)\b/i.test(d.desc)) d.desc = plain(d.desc);
    const a = [].concat(content.author || [])[0]; d.author = (typeof a === 'string' ? a : a?.name) || d.author;
    d.published = content.datePublished || d.published;
    const pictures = [].concat(content.image || content.thumbnailUrl || []);
    for (const image of pictures) d.media.push({ url: typeof image === 'string' ? image : image?.url || image?.contentUrl });
    if (/VideoObject/.test(String(content['@type'])) && content.contentUrl) d.media.unshift({ type: 'video', url: content.contentUrl, poster: pictures[0]?.url || pictures[0] });
  }
  // Public Instagram embeds and Telegram posts contain readable post markup.
  if (/(^|\.)instagram\.com$/.test(new URL(url).hostname)) {
    const caption = $('.Caption, .CaptionText').first();
    if (caption.length) d.desc = plain(caption.html());
    const photo = $('.EmbeddedMediaImage').first();
    if (photo.attr('src')) d.media.unshift({ url: photo.attr('src'), alt: photo.attr('alt') });
    d.author = $('.UsernameText').first().text() || d.author;
  }
  if (new URL(url).hostname === 't.me') {
    const id = new URL(url).pathname.match(/(?:\/s)?\/([^/]+\/\d+)/)?.[1];
    const post = $('.tgme_widget_message').filter((_i, e) => $(e).attr('data-post') === id).first();
    if (post.length) {
      d.desc = plain(post.find('.tgme_widget_message_text').html());
      d.author = post.find('.tgme_widget_message_author').text();
      post.find('.tgme_widget_message_photo_wrap').each((_i, e) => { const m = ($(e).attr('style') || '').match(/url\(['"]?(.*?)['"]?\)/); if (m) d.media.push({ url: m[1] }); });
    }
  }
  const out = complete(d, url);
  out.oembed = safeUrl($('link[type="application/json+oembed"]').first().attr('href'), url);
  return out;
}
function fromOembed(j, url) {
  if (!j || typeof j !== 'object') return complete({}, url);
  const $ = cheerio.load(String(j.html || '').slice(0, MAX_BYTES));
  $('script,style,iframe').remove();
  const body = $('blockquote p').first().html() || $('blockquote section').first().html();
  return complete({ title: j.title, desc: body ? plain(body) : '', author: j.author_name, site: j.provider_name,
    media: [{ url: j.type === 'photo' ? j.url : j.thumbnail_url }], avatar: j.author_thumbnail_url }, url);
}
function fromX(j, url, fx = false) {
  const t = fx ? j?.tweet : j;
  if (!t || t.__typename === 'TweetTombstone' || (fx && j.code !== 200)) return complete({}, url);
  const a = t.author || t.user || {};
  const media = [...(t.photos || []).map(p => ({ url: p.url, alt: p.alt_text }))];
  for (const m of t.media?.all || [...(t.media?.photos || []), ...(t.media?.videos || [])]) media.push({ type: m.type, url: m.url, poster: m.thumbnail_url, alt: m.altText || m.alt_text });
  if (t.video) {
    const v = (t.video.variants || []).filter(v => /mp4/i.test(v.type || v.content_type || '')).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    if (v) media.unshift({ type: 'video', url: v.src || v.url, poster: t.video.poster });
    else if (t.video.poster) media.push({ url: t.video.poster });
  }
  // An avatar/name alone is not a post. Empty/tombstone API results must fall through.
  if (!text(t.text || t.full_text) && !media.length) return complete({}, url);
  return complete({ title: '', desc: t.text || t.full_text, author: (a.name || a.screen_name || '') + (a.screen_name ? ' (@' + a.screen_name + ')' : ''), avatar: a.avatar_url || a.profile_image_url_https,
    site: 'X', published: t.created_at, media, quote: t.quote || t.quoted_tweet ? { author: (t.quote || t.quoted_tweet).author?.name || (t.quote || t.quoted_tweet).user?.name, text: (t.quote || t.quoted_tweet).text } : null }, url);
}
function useful(d, url) {
  if (!d?.ok) return false;
  if (/^(?:just a moment|access denied|attention required|robot check|are you a human|security check)/i.test(d.title || '')) return false;
  const host = new URL(url).hostname.replace(/^(www|m|mobile)\./, '');
  const social = /^(x\.com|twitter\.com|instagram\.com|facebook\.com|threads\.(net|com)|tiktok\.com|reddit\.com|bsky\.app)$/.test(host);
  const generic = /^(?:Instagram|X|Twitter|Post on X|Facebook|TikTok|Reddit|Bluesky|Threads|Log in(?:.*)?|Login(?:.*)?|Just a moment.*|Access denied.*|Error.*)$/i.test(d.title || '');
  const boilerplate = /^(?:log in|sign up|join (?:instagram|facebook|reddit)|create an account|see instagram photos|watch .* videos|something went wrong)/i.test(d.desc || '');
  if (social && generic && (!d.desc || boilerplate)) return false;
  return !!(d.title && !generic || d.desc && !boilerplate || d.media?.length && (!social || d.author));
}
function merge(a, b) {
  if (!a) return b;
  return { ...a, title: a.title || b.title, desc: a.desc || b.desc, author: a.author || b.author, avatar: a.avatar || b.avatar,
    media: a.media?.length ? a.media : b.media, img: a.img || b.img, site: a.site || b.site, ok: a.ok || b.ok };
}
function withSignal(work, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Timed out'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
function create({ fetchFn, lookup = (...args) => dns.lookup(...args), now = Date.now, userAgent = UA, requestMs = 3500, totalMs = 14000 } = {}) {
  const doFetch = fetchFn || ((url, o) => pinnedFetch(url, Object.assign({}, o, { lookup })));
  const cache = new Map(), inflight = new Map(), hosts = new Map();
  let active = 0;
  async function checkUrl(value) {
    const url = safeUrl(value); if (!url) throw new Error('Not a public HTTP link');
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    let hit = hosts.get(host);
    if (!hit || hit.until <= now()) {
      const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
      if (!addresses.length || addresses.some(a => !publicHost(a.address))) throw new Error('Not a public host');
      hit = { until: now() + 60000 }; hosts.set(host, hit);
      if (hosts.size > 200) hosts.delete(hosts.keys().next().value);
    }
    return url;
  }
  async function request(url, signal) {
    const local = AbortSignal.any([signal, AbortSignal.timeout(requestMs)]);
    for (let hops = 0; hops < 5; hops++) {
      url = await withSignal(checkUrl(url), local);
      const r = await doFetch(url, { redirect: 'manual', signal: local, credentials: 'omit', headers: { 'User-Agent': userAgent, Accept: 'text/html,application/json;q=0.9,*/*;q=0.5', 'Accept-Language': 'en-US,en;q=0.9' } });
      if ([301, 302, 303, 307, 308].includes(r.status)) { await r.body?.cancel(); const next = safeUrl(r.headers.get('location'), url); if (!next) throw new Error('Invalid redirect'); url = next; continue; }
      if (!r.ok) { await r.body?.cancel(); throw new Error('HTTP ' + r.status); }
      const type = r.headers.get('content-type') || '';
      if (/^(image|video)\//i.test(type)) { await r.body?.cancel(); return { url, type, body: '' }; }
      if (type && !/html|json|text|xml/i.test(type)) { await r.body?.cancel(); return { url, type, body: '' }; }
      if (Number(r.headers.get('content-length')) > MAX_BYTES) { await r.body?.cancel(); throw new Error('Page too large'); }
      const reader = r.body?.getReader(); const chunks = []; let size = 0;
      if (reader) {
        try { while (true) { const { done, value } = await withSignal(reader.read(), local); if (done) break; size += value.byteLength; if (size > MAX_BYTES) throw new Error('Page too large'); chunks.push(Buffer.from(value)); } }
        finally { reader.cancel().catch(() => {}); }
      }
      return { url, type, body: Buffer.concat(chunks).toString('utf8') };
    }
    throw new Error('Too many redirects');
  }
  async function resolve(url, signal, allowRedirect = true) {
    const json = async u => JSON.parse((await request(u, signal)).body);
    const attempt = async fn => { try { return await fn(); } catch (_) { return null; } };
    const u = new URL(url), host = u.hostname.replace(/^(www|m|mobile|old|new)\./, '');
    let best = null;
    const xm = /^(x|twitter|fxtwitter|vxtwitter)\.com$/.test(host) && u.pathname.match(/\/(?:status|statuses)\/(\d{1,25})(?:\/|$)/);
    if (xm) {
      const id = xm[1], token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
      const synd = await attempt(async () => fromX(await json('https://cdn.syndication.twimg.com/tweet-result?id=' + id + '&lang=en&token=' + token), url));
      if (synd?.ok) return synd;
      const fx = await attempt(async () => fromX(await json('https://api.fxtwitter.com/status/' + id), url, true));
      if (fx?.ok) return fx;
      best = await attempt(async () => fromOembed(await json('https://publish.twitter.com/oembed?omit_script=true&url=' + encodeURIComponent('https://x.com/i/status/' + id)), url));
      if (useful(best, url)) return best;
    }
    const bm = host === 'bsky.app' && u.pathname.match(/^\/profile\/([^/]+)\/post\/([^/]+)/);
    if (bm) {
      const post = await attempt(async () => {
        const actor = decodeURIComponent(bm[1]);
        const did = actor.startsWith('did:') ? actor : (await json('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=' + encodeURIComponent(actor))).did;
        if (!did) return null;
        const uri = 'at://' + did + '/app.bsky.feed.post/' + bm[2];
        const p = (await json('https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=' + encodeURIComponent(uri))).posts?.[0];
        if (!p?.record) return null;
        if (p.author?.labels?.some(l => l.val === '!no-unauthenticated')) return { ok: false, restricted: true, url, error: 'This author requires sign-in. Open the post to view it.' };
        const embed = p.embed?.media || p.embed || {};
        return complete({ desc: p.record.text, author: (p.author.displayName || p.author.handle) + ' (@' + p.author.handle + ')', avatar: p.author.avatar, published: p.record.createdAt, site: 'Bluesky', media: (embed.images || []).map(i => ({ url: i.fullsize || i.thumb, alt: i.alt })).concat(embed.thumbnail ? [{ url: embed.thumbnail }] : []), quote: p.embed?.record?.value ? { author: p.embed.record.author?.displayName, text: p.embed.record.value.text } : null }, url);
      });
      if (post?.ok || post?.restricted) return post;
    }
    if (host === 'reddit.com' && /\/comments\//.test(u.pathname)) {
      const post = await attempt(async () => {
        const data = await json(u.origin + u.pathname.replace(/\/$/, '') + '.json?raw_json=1&limit=1');
        const p = data?.[0]?.data?.children?.[0]?.data; if (!p || p.removed_by_category) return null;
        const commentId = u.pathname.match(/\/comments\/[^/]+\/[^/]+\/([^/]+)/)?.[1];
        const comment = commentId && data[1]?.data?.children?.find(c => c.data?.id === commentId)?.data;
        if (commentId && !comment) return null;
        const media = (p.preview?.images || []).map(i => ({ url: i.source?.url }));
        for (const item of p.gallery_data?.items || []) { const m = p.media_metadata?.[item.media_id]; if (m?.s?.u) media.push({ url: m.s.u }); }
        const vid = p.secure_media?.reddit_video; if (vid?.fallback_url) media.unshift({ type: 'video', url: vid.fallback_url, poster: media[0]?.url });
        return complete({ title: p.title, desc: comment ? comment.body : p.selftext, author: 'u/' + (comment?.author || p.author), site: 'Reddit · r/' + p.subreddit, media: comment ? [] : media }, url);
      });
      if (post?.ok) return post;
    }
    const endpoints = {
      'tiktok.com': 'https://www.tiktok.com/oembed', 'youtube.com': 'https://www.youtube.com/oembed', 'youtu.be': 'https://www.youtube.com/oembed',
      'vimeo.com': 'https://vimeo.com/api/oembed.json', 'soundcloud.com': 'https://soundcloud.com/oembed', 'open.spotify.com': 'https://open.spotify.com/oembed',
      'dailymotion.com': 'https://www.dailymotion.com/services/oembed', 'flickr.com': 'https://www.flickr.com/services/oembed', 'tumblr.com': 'https://www.tumblr.com/oembed/1.0'
    };
    const endpoint = endpoints[host];
    if (endpoint) { best = await attempt(async () => fromOembed(await json(endpoint + '?format=json&url=' + encodeURIComponent(url)), url)); if (useful(best, url)) return best; }
    const page = await attempt(() => request(url, signal));
    if (page) {
      if (/^(image|video)\//.test(page.type)) return complete({ media: [{ type: page.type.startsWith('video/') ? 'video' : 'image', url: page.url }] }, url);
      const parsed = fromHtml(page.body, page.url); best = merge(parsed, best || {});
      // Dispatch by the final URL too: t.co, redd.it and share links often redirect.
      if (allowRedirect && page.url !== url && /(^|\.)(x\.com|twitter\.com|bsky\.app|reddit\.com|tiktok\.com|instagram\.com)$/.test(new URL(page.url).hostname)) {
        const redirected = await attempt(() => resolve(page.url, signal, false));
        if (redirected?.ok) return { ...redirected, url };
      }
      if (parsed.oembed) { const embedded = await attempt(async () => fromOembed(await json(parsed.oembed), url)); if (embedded?.ok) best = merge(embedded, best); }
    }
    if (host === 'instagram.com' && /^\/(p|reel|reels|tv)\/[^/]+/.test(u.pathname) && !useful(best, url)) {
      const path = u.pathname.match(/^\/(p|reel|reels|tv)\/([^/]+)/);
      const embed = await attempt(async () => { const p = await request('https://www.instagram.com/' + path[1] + '/' + path[2] + '/embed/captioned/', signal); return fromHtml(p.body, p.url); });
      if (embed?.ok) best = merge(embed, best || {});
    }
    if (host === 't.me' && !u.pathname.startsWith('/s/')) {
      const embed = await attempt(async () => { const p = await request('https://t.me/s' + u.pathname, signal); return fromHtml(p.body, p.url); });
      if (embed?.ok) best = merge(embed, best || {});
    }
    if (useful(best, url)) { const { oembed, ...result } = best; return { ...result, url }; }
    return { ok: false, url, unavailable: true, error: 'This site did not provide a public preview. Open the post to view it.' };
  }
  async function preview(value) {
    const url = safeUrl(value); if (!url) return { ok: false, error: 'Not a public HTTP link.' };
    const key = new URL(url); key.hash = ''; const cacheKey = key.href;
    const hit = cache.get(cacheKey); if (hit && hit.until > now()) return hit.value;
    if (inflight.has(cacheKey)) return inflight.get(cacheKey);
    if (active >= 6) return { ok: false, url, error: 'Preview is busy. Try again shortly.' };
    const work = (async () => {
      active++;
      try {
        const signal = AbortSignal.timeout(totalMs);
        const value = await withSignal(resolve(url, signal), signal);
        // Validate media DNS as well as page URLs before handing sources to Chromium.
        value.media = (await Promise.all((value.media || []).map(async m => { try { await withSignal(checkUrl(m.url), signal); if (m.poster) await withSignal(checkUrl(m.poster), signal); return m; } catch (_) { return null; } }))).filter(Boolean);
        if (value.avatar) { try { await withSignal(checkUrl(value.avatar), signal); } catch (_) { value.avatar = null; } }
        value.img = value.media.find(m => m.type === 'image')?.url || value.media[0]?.poster || null;
        if (value.ok && !value.title && !value.desc && !value.media.length) { value.ok = false; value.error = 'This site did not provide a public preview. Open the post to view it.'; }
        cache.set(cacheKey, { value, until: now() + (value.ok ? 300000 : 15000) });
        if (cache.size > 120) cache.delete(cache.keys().next().value);
        return value;
      } catch (_) {
        const value = { ok: false, url, error: 'Preview could not be loaded. Open the post to view it.' };
        cache.set(cacheKey, { value, until: now() + 15000 });
        if (cache.size > 120) cache.delete(cache.keys().next().value);
        return value;
      }
      finally { active--; inflight.delete(cacheKey); }
    })();
    inflight.set(cacheKey, work); return work;
  }
  return { preview };
}
module.exports = { create, fromHtml, fromOembed, fromX, safeUrl, publicHost };
