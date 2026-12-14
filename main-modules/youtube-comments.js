// YouTube comments (read-only) for videos and VODs.
//   • With a YouTube API key (Settings): the Data API — commentThreads /
//     comments (1 quota unit a page), exact counts and dates.
//   • Without one (or when the API refuses): YouTube's own site endpoint —
//     the watch page gives the first comments token, /youtubei/v1/next pages
//     through Top or Newest, and replies.
// Result: { ok, source, total, sort, comments: [...], next, error }
//   comment: { id, author, authorId, avatar, text, likes, when, published,
//              replies, repliesToken, isCreator, verified, pinned, hearted }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const RATE_LIMITED = 'YouTube is rate-limiting this network right now — try again in a few minutes.';
const pageCache = new Map();   // videoId -> { key, context, token, at }

function extractJson(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('{', at);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch (_) { return null; } } }
  }
  return null;
}
function walk(o, fn) { if (!o || typeof o !== 'object') return; fn(o); for (const k in o) walk(o[k], fn); }
function num(s) {
  if (s == null) return null;
  const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return 0;
  return Math.round(parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1));
}

// ——— Data API ———
async function apiGet(key, path) {
  const res = await fetch('https://www.googleapis.com/youtube/v3/' + path + '&key=' + encodeURIComponent(key), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = j && j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason;
    const e = new Error(reason === 'commentsDisabled' ? 'Comments are turned off for this video.' : ((j && j.error && j.error.message) || ('HTTP ' + res.status)));
    e.disabled = reason === 'commentsDisabled';
    throw e;
  }
  return j;
}
function apiComment(sn, extra) {
  return Object.assign({
    id: sn.id || '', author: sn.authorDisplayName || '', authorId: (sn.authorChannelId && sn.authorChannelId.value) || '',
    avatar: sn.authorProfileImageUrl || '', text: sn.textOriginal || sn.textDisplay || '', likes: sn.likeCount || 0,
    published: sn.publishedAt || null, when: null, replies: 0, repliesToken: null, isCreator: false, verified: false, pinned: false, hearted: false
  }, extra || {});
}
async function viaApi(key, p) {
  if (p.parentId) {
    const j = await apiGet(key, 'comments?part=snippet&maxResults=50&textFormat=plainText&parentId=' + encodeURIComponent(p.parentId) + (p.pageToken ? '&pageToken=' + encodeURIComponent(p.pageToken) : ''));
    return { ok: true, source: 'api', comments: (j.items || []).map(it => apiComment(Object.assign({ id: it.id }, it.snippet))), next: j.nextPageToken ? { pageToken: j.nextPageToken, parentId: p.parentId } : null };
  }
  const order = p.sort === 'new' ? 'time' : 'relevance';
  const j = await apiGet(key, 'commentThreads?part=snippet&maxResults=40&textFormat=plainText&order=' + order + '&videoId=' + encodeURIComponent(p.videoId) + (p.pageToken ? '&pageToken=' + encodeURIComponent(p.pageToken) : ''));
  let total = null, channelId = null;
  if (!p.pageToken) {
    try {
      const v = await apiGet(key, 'videos?part=statistics,snippet&id=' + encodeURIComponent(p.videoId));
      const it = v.items && v.items[0];
      if (it) { total = it.statistics && it.statistics.commentCount != null ? +it.statistics.commentCount : null; channelId = it.snippet && it.snippet.channelId; }
    } catch (_) {}
  }
  const comments = (j.items || []).map((it) => {
    const top = it.snippet.topLevelComment;
    return apiComment(Object.assign({ id: top.id }, top.snippet), { replies: it.snippet.totalReplyCount || 0, repliesToken: it.snippet.totalReplyCount ? { parentId: top.id } : null });
  });
  if (channelId) comments.forEach(c => { c.isCreator = c.authorId === channelId; });
  return { ok: true, source: 'api', total, sort: p.sort === 'new' ? 'new' : 'top', comments, next: j.nextPageToken ? { pageToken: j.nextPageToken, sort: p.sort } : null };
}

// ——— YouTube site endpoint ———
async function watchData(videoId) {
  const hit = pageCache.get(videoId);
  if (hit && Date.now() - hit.at < 20 * 60 * 1000) return hit;
  const res = await fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=en', { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }, signal: AbortSignal.timeout(15000) });
  const html = await res.text();
  if (/\/sorry\//.test(res.url || '') || res.status === 429 || /our systems have detected unusual traffic/i.test(html)) throw new Error(RATE_LIMITED);
  const key = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || null;
  const context = extractJson(html, '"INNERTUBE_CONTEXT"');
  const data = extractJson(html, 'var ytInitialData') || extractJson(html, 'window["ytInitialData"]') || {};
  let token = null;
  walk(data, (o) => {
    if (token || !o.itemSectionRenderer || o.itemSectionRenderer.sectionIdentifier !== 'comment-item-section') return;
    walk(o.itemSectionRenderer, (x) => { if (!token && x.continuationCommand && x.continuationCommand.token) token = x.continuationCommand.token; });
  });
  let disabled = false;
  if (!token) walk(data, (o) => { if (o.messageRenderer && /comments are turned off/i.test(JSON.stringify(o.messageRenderer))) disabled = true; });
  const out = { key, context, token, disabled, at: Date.now() };
  if (pageCache.has(videoId)) pageCache.delete(videoId);
  else if (pageCache.size >= 40) pageCache.delete(pageCache.keys().next().value);
  pageCache.set(videoId, out);
  return out;
}
async function next(w, token) {
  const res = await fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false' + (w.key ? '&key=' + encodeURIComponent(w.key) : ''), {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    body: JSON.stringify({ context: w.context, continuation: token }),
    signal: AbortSignal.timeout(15000)
  });
  if (res.status === 429) throw new Error(RATE_LIMITED);
  const j = await res.json().catch(() => null);
  if (!j) throw new Error('YouTube did not answer.');
  return j;
}
function parseSite(j) {
  const ents = {};
  (((j.frameworkUpdates || {}).entityBatchUpdate || {}).mutations || []).forEach((m) => {
    const p = m.payload || {};
    if (p.commentEntityPayload) ents[m.entityKey] = p.commentEntityPayload;
    if (p.engagementToolbarStateEntityPayload) ents['tb:' + m.entityKey] = p.engagementToolbarStateEntityPayload;
  });
  let header = null, nextToken = null;
  const comments = [];
  const fromEntity = (vm, repliesR) => {
    const e = ents[vm.commentKey];
    if (!e) return null;
    const pr = e.properties || {}, au = e.author || {}, tb = e.toolbar || {};
    const tbs = ents['tb:' + vm.toolbarStateKey] || {};
    let repliesToken = null;
    if (repliesR) walk(repliesR, (x) => { if (!repliesToken && x.continuationCommand && x.continuationCommand.token) repliesToken = x.continuationCommand.token; });
    return {
      id: pr.commentId || vm.commentId || '', author: au.displayName || '', authorId: au.channelId || '', avatar: au.avatarThumbnailUrl || '',
      text: (pr.content && pr.content.content) || '', likes: num(tb.likeCountNotliked || tb.likeCountA11y), when: pr.publishedTime || '', published: null,
      replies: num(tb.replyCount) || 0, repliesToken: repliesToken ? { token: repliesToken } : null,
      isCreator: !!au.isCreator, verified: !!au.isVerified, pinned: !!vm.pinnedText, hearted: tbs.heartState === 'TOOLBAR_HEART_STATE_HEARTED'
    };
  };
  const fromOld = (cr, repliesR) => {
    let repliesToken = null;
    if (repliesR) walk(repliesR, (x) => { if (!repliesToken && x.continuationCommand && x.continuationCommand.token) repliesToken = x.continuationCommand.token; });
    return {
      id: cr.commentId, author: (cr.authorText && cr.authorText.simpleText) || '', authorId: (cr.authorEndpoint && cr.authorEndpoint.browseEndpoint && cr.authorEndpoint.browseEndpoint.browseId) || '',
      avatar: (cr.authorThumbnail && cr.authorThumbnail.thumbnails && cr.authorThumbnail.thumbnails.slice(-1)[0].url) || '',
      text: ((cr.contentText && cr.contentText.runs) || []).map(r => r.text).join(''), likes: num(cr.voteCount && cr.voteCount.simpleText),
      when: ((cr.publishedTimeText && cr.publishedTimeText.runs) || [{}])[0].text || '', published: null, replies: cr.replyCount || 0,
      repliesToken: repliesToken ? { token: repliesToken } : null, isCreator: !!cr.authorIsChannelOwner, verified: false, pinned: !!cr.pinnedCommentBadge, hearted: false
    };
  };
  (j.onResponseReceivedEndpoints || []).forEach((ep) => {
    const c = ep.reloadContinuationItemsCommand || ep.appendContinuationItemsAction;
    ((c && c.continuationItems) || []).forEach((it) => {
      if (it.commentsHeaderRenderer) { header = it.commentsHeaderRenderer; return; }
      if (it.commentThreadRenderer) {
        const t = it.commentThreadRenderer;
        const c1 = t.commentViewModel && t.commentViewModel.commentViewModel ? fromEntity(t.commentViewModel.commentViewModel, t.replies) : (t.comment && t.comment.commentRenderer ? fromOld(t.comment.commentRenderer, t.replies) : null);
        if (c1) comments.push(c1);
        return;
      }
      if (it.commentViewModel) { const c2 = fromEntity(it.commentViewModel); if (c2) comments.push(c2); return; }   // replies
      if (it.commentRenderer) { comments.push(fromOld(it.commentRenderer)); return; }
      if (it.continuationItemRenderer) {
        walk(it.continuationItemRenderer, (x) => { if (!nextToken && x.continuationCommand && x.continuationCommand.token) nextToken = x.continuationCommand.token; });
      }
    });
  });
  let total = null, newToken = null;
  if (header) {
    total = num(((header.countText && header.countText.runs) || []).map(r => r.text).join('') || (header.commentsCount && header.commentsCount.simpleText));
    const items = header.sortMenu && header.sortMenu.sortFilterSubMenuRenderer && header.sortMenu.sortFilterSubMenuRenderer.subMenuItems;
    (items || []).forEach((m) => { if (/new/i.test(m.title || '')) newToken = m.serviceEndpoint && m.serviceEndpoint.continuationCommand && m.serviceEndpoint.continuationCommand.token; });
  }
  return { comments, nextToken, total, newToken };
}
async function viaSite(p) {
  const w = await watchData(p.videoId);
  if (!w.token) return { ok: false, error: w.disabled ? 'Comments are turned off for this video.' : 'No comments section for this video (live streams and some VODs have none).', disabled: w.disabled };
  if (p.token) {
    const r = parseSite(await next(w, p.token));
    return { ok: true, source: 'site', comments: r.comments, next: r.nextToken ? { token: r.nextToken, sort: p.sort } : null };
  }
  let r = parseSite(await next(w, w.token));
  const total = r.total;
  if (p.sort === 'new' && r.newToken) r = parseSite(await next(w, r.newToken));
  return { ok: true, source: 'site', total, sort: p.sort === 'new' ? 'new' : 'top', comments: r.comments, next: r.nextToken ? { token: r.nextToken, sort: p.sort } : null };
}

function register(ipcMain, getSettings) {
  // p: { videoId, sort: 'top'|'new', next?: {pageToken|token, parentId?}, replies?: {parentId|token} }
  ipcMain.handle('yt-comments', async (_e, p) => {
    try {
      p = p || {};
      const vid = String(p.videoId || '');
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return { ok: false, error: 'bad video id' };
      const cont = p.next || p.replies || null;
      const key = String((getSettings() || {}).youtubeApiKey || '').trim();
      const wantApi = key && (!cont || cont.pageToken || cont.parentId);
      if (wantApi) {
        try {
          return await viaApi(key, { videoId: vid, sort: p.sort, pageToken: cont && cont.pageToken, parentId: cont && cont.parentId });
        } catch (e) {
          if (e.disabled) return { ok: false, error: e.message, disabled: true };
          if (cont) return { ok: false, error: String(e.message || e).slice(0, 160) };
          // API key refused / out of quota: fall back to the site for a fresh list.
        }
      }
      return await viaSite({ videoId: vid, sort: p.sort, token: cont && cont.token });
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
    }
  });
}

module.exports = { register, parseSite };
