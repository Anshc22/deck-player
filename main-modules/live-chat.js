// YouTube live chat, read-only, without an API key (for the merged "All
// chats" view). First call reads the popout chat page (first messages, API
// key, client context, continuation); later calls poll get_live_chat with the
// continuation. Twitch (IRC) and Kick (Pusher) are read in the renderer.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function extractJson(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('{', at);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, i + 1)); } catch (_) { return null; } } }
  }
  return null;
}

function runsToText(runs, emojis) {
  return (runs || []).map((x) => {
    if (x.text) return x.text;
    const e = x.emoji;
    if (!e) return '';
    if (e.isCustomEmoji) {
      const th = e.image && e.image.thumbnails;
      const url = th && th.length ? th[th.length - 1].url : '';
      if (url) { emojis.push({ url, alt: (e.shortcuts && e.shortcuts[0]) || '' }); return '⁣YE' + (emojis.length - 1) + '⁣'; }
      return (e.shortcuts && e.shortcuts[0]) || '';
    }
    return e.emojiId || (e.shortcuts && e.shortcuts[0]) || '';
  }).join('');
}

function parseActions(actions) {
  const out = [];
  (actions || []).forEach((a) => {
    const add = a && a.addChatItemAction;
    const item = add && add.item;
    if (!item) return;
    const r = item.liveChatTextMessageRenderer || item.liveChatPaidMessageRenderer || item.liveChatMembershipItemRenderer;
    if (!r) return;
    const emojis = [];
    let text = runsToText(r.message && r.message.runs, emojis);
    if (!text && r.headerSubtext) text = runsToText(r.headerSubtext.runs, emojis);
    const badges = ((r.authorBadges || []).map(b => b && b.liveChatAuthorBadgeRenderer).filter(Boolean)).map((b) => {
      const th = b.customThumbnail && b.customThumbnail.thumbnails;
      if (th && th[0]) return { img: th[th.length - 1].url, name: b.tooltip || 'badge' };
      return { pill: String(b.tooltip || (b.icon && b.icon.iconType) || 'badge').slice(0, 12).toUpperCase(), name: b.tooltip || 'badge' };
    });
    out.push({
      id: r.id || String(r.timestampUsec || Date.now()),
      ts: Math.round(Number(r.timestampUsec || 0) / 1000) || Date.now(),
      user: (r.authorName && r.authorName.simpleText) || '',
      authorId: r.authorExternalChannelId || '',
      text: String(text).slice(0, 500),
      badges,
      paid: r.purchaseAmountText ? r.purchaseAmountText.simpleText : null,
      emojis
    });
  });
  return out;
}

function parseDeletions(actions) {
  const deletedIds = [];
  const deletedAuthors = [];
  (actions || []).forEach((a) => {
    if (!a || typeof a !== 'object') return;
    const del = a.markChatItemAsDeletedAction || a.removeChatItemAction;
    if (del && del.targetItemId) deletedIds.push(String(del.targetItemId));
    const byAuthor = a.markChatItemsByAuthorAsDeletedAction || a.removeChatItemByAuthorAction;
    if (byAuthor && byAuthor.externalChannelId) deletedAuthors.push(String(byAuthor.externalChannelId));
  });
  return { deletedIds, deletedAuthors };
}

function nextOf(conts) {
  const c = conts && conts[0];
  if (!c) return { continuation: null, timeoutMs: 5000 };
  const d = c.invalidationContinuationData || c.timedContinuationData || c.reloadContinuationData || {};
  return { continuation: d.continuation || null, timeoutMs: Math.max(1500, Math.min(10000, Number(d.timeoutMs) || 4000)) };
}

async function firstPage(videoId) {
  const res = await fetch('https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(videoId), {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
    signal: AbortSignal.timeout(15000)
  });
  const html = await res.text();
  if (/\/sorry\//.test(res.url || '') || /unusual traffic/i.test(html)) return { ok: false, error: 'YouTube is rate-limiting this network — try again later.' };
  const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || null;
  const context = extractJson(html, '"INNERTUBE_CONTEXT"');
  const data = extractJson(html, 'window["ytInitialData"]') || extractJson(html, 'var ytInitialData') || extractJson(html, 'ytInitialData = ') || {};
  const lcr = data.contents && data.contents.liveChatRenderer;
  if (!lcr) return { ok: false, error: 'This video has no live chat right now.' };
  const nx = nextOf(lcr.continuations);
  const dels = parseDeletions(lcr.actions);
  return { ok: true, msgs: parseActions(lcr.actions), deletedIds: dels.deletedIds, deletedAuthors: dels.deletedAuthors, continuation: nx.continuation, timeoutMs: nx.timeoutMs, apiKey, context };
}

async function nextPage(p) {
  const res = await fetch('https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=' + encodeURIComponent(p.apiKey) + '&prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    body: JSON.stringify({ context: p.context, continuation: p.continuation }),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => null);
  const lcc = json && json.continuationContents && json.continuationContents.liveChatContinuation;
  if (!lcc) return { ok: false, error: 'Live chat ended or is unavailable.' };
  const nx = nextOf(lcc.continuations);
  const dels = parseDeletions(lcc.actions);
  return { ok: true, msgs: parseActions(lcc.actions), deletedIds: dels.deletedIds, deletedAuthors: dels.deletedAuthors, continuation: nx.continuation, timeoutMs: nx.timeoutMs, apiKey: p.apiKey, context: p.context };
}

function register(ipcMain) {
  ipcMain.handle('yt-live-chat', async (_e, p) => {
    try {
      p = p || {};
      const vid = String(p.videoId || '');
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return { ok: false, error: 'bad video id' };
      if (p.continuation && p.apiKey && p.context) return await nextPage(p);
      return await firstPage(vid);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
  });
}

module.exports = { register, parseActions, parseDeletions };
