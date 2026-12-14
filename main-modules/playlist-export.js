'use strict';
// Create once and report partial progress. Never retry an insert after an unknown response.
async function exportYoutube({ title, videoIds }, { token, request }) {
  title = String(title || '').trim().slice(0,150);
  if (!title || !Array.isArray(videoIds) || !videoIds.length || videoIds.length > 500 || videoIds.some(id => !/^[\w-]{11}$/.test(id))) return { ok:false, error:'A title and 1–500 YouTube video IDs are required.' };
  if (!token) return { ok:false, error:'Connect YouTube in Settings before exporting.' };
  let id, added=0;
  try {
    const playlist=await request('playlists?part=snippet,status', { snippet:{ title }, status:{ privacyStatus:'private' } },token);
    if (!playlist?.id || !/^[\w-]+$/.test(playlist.id)) throw Error('YouTube returned no playlist ID.');
    id=playlist.id;
    for (const videoId of [...new Set(videoIds)]) {
      await request('playlistItems?part=snippet',{snippet:{playlistId:id,resourceId:{kind:'youtube#video',videoId}}},token);
      added++;
    }
    return { ok:true, added, url:'https://www.youtube.com/playlist?list='+id };
  } catch(e) {
    const error=String(e.message||e).slice(0,300);
    return id ? {ok:true,added,partial:true,error:'Export stopped: '+error,url:'https://www.youtube.com/playlist?list='+id} : {ok:false,error};
  }
}
function extractBalancedJson(str, startIdx) {
  let depth = 0, inStr = false, esc = false;
  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return str.slice(startIdx, i + 1);
    }
  }
  return '';
}

function extractWatchLaterFromHtml(html) {
  const text = String(html || '');
  const needAuthMsg = 'Sign in to YouTube in Deck to import Watch Later (Google disabled Watch Later in the YouTube Data API).';
  if (!text) return { ok: false, needAuth: true, error: needAuthMsg };
  const looksLoggedOutHtml = /accounts\.google\.com\/(?:v3\/signin|ServiceLogin|InteractiveLogin)/i.test(text) ||
    /<title>\s*Sign in\b/i.test(text);
  const m = /(?:var\s+ytInitialData|window\[["']ytInitialData["']\]|ytInitialData)\s*=\s*\{/.exec(text);
  if (!m) {
    return looksLoggedOutHtml
      ? { ok: false, needAuth: true, error: needAuthMsg }
      : { ok: false, error: 'Could not read YouTube Watch Later page.' };
  }
  const braceIdx = m.index + m[0].length - 1;
  const rawJson = extractBalancedJson(text, braceIdx);
  if (!rawJson) return { ok: false, error: 'Could not parse YouTube Watch Later data.' };
  let data;
  try { data = JSON.parse(rawJson); } catch (_) { return { ok: false, error: 'Invalid YouTube Watch Later data.' }; }

  let loggedOut = looksLoggedOutHtml ||
    !!(data && data.responseContext && data.responseContext.mainAppWebResponseContext && data.responseContext.mainAppWebResponseContext.loggedOut);
  try {
    const stp = data && data.responseContext && data.responseContext.serviceTrackingParams;
    if (Array.isArray(stp)) {
      for (const grp of stp) {
        for (const p of (grp && grp.params) || []) {
          if (p && p.key === 'LOGGED_IN' && String(p.value) === '0') loggedOut = true;
          if (p && p.key === 'LOGGED_IN' && String(p.value) === '1') loggedOut = false;
        }
      }
    }
  } catch (_) {}

  const items = [];
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const el of node) walk(el);
      return;
    }
    const r = node.playlistVideoRenderer;
    if (r && typeof r === 'object') {
      const id = String(r.videoId || '');
      if (/^[\w-]{11}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        let label = '';
        if (r.title && Array.isArray(r.title.runs)) label = r.title.runs.map(x => (x && x.text) || '').join('').trim();
        else if (r.title && typeof r.title.simpleText === 'string') label = r.title.simpleText.trim();
        items.push({ url: 'https://www.youtube.com/watch?v=' + id, label: label || id });
      }
      return;
    }
    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') walk(v);
    }
  };
  walk(data);

  if (!items.length && loggedOut) return { ok: false, needAuth: true, error: needAuthMsg };
  return { ok: true, items, truncated: false, limit: 2000 };
}

async function importYoutube(listId, opts = {}) {
  const { token, requestGet, fetchWatchLater } = opts || {};
  if (!/^(WL|[\w-]{8,})$/.test(String(listId || ''))) return { ok: false, error: 'Invalid YouTube playlist ID' };
  if (String(listId) === 'WL') {
    if (typeof fetchWatchLater !== 'function') {
      return { ok: false, needAuth: true, error: 'YouTube removed Watch Later from its API; sign into YouTube inside Deck to import Watch Later.' };
    }
    try {
      return await fetchWatchLater();
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 300) };
    }
  }
  if (!token) return { ok: false, error: 'Connect YouTube in Settings to read private playlists.', needAuth: true };
  const items = [], seen = new Set(), pages = new Set();
  let pageToken = '';
  try {
    do {
      if (pages.has(pageToken)) break;
      pages.add(pageToken);
      const data = await requestGet('playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=' + encodeURIComponent(listId) + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), token);
      for (const x of data.items || []) {
        const id = x.contentDetails?.videoId || x.snippet?.resourceId?.videoId;
        if (!/^[\w-]{11}$/.test(id) || seen.has(id)) continue;
        seen.add(id);
        items.push({ url: 'https://www.youtube.com/watch?v=' + id, label: x.snippet?.title || id });
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken && pages.size < 40);
    return { ok: true, items, truncated: !!pageToken, limit: 2000 };
  } catch (e) {
    return items.length ? { ok: true, items, partial: true, error: String(e.message || e).slice(0, 300) } : { ok: false, error: String(e.message || e).slice(0, 300) };
  }
}
module.exports = { exportYoutube, importYoutube, extractWatchLaterFromHtml };
