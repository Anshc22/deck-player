// Esports results (key-free via Liquipedia's public Cargo API) + spoiler-safe payload.
// IPC: esports-results { game, limit, mock } ->
//   { ok, game, matches: [{ id, game, event, teamA, teamB, scoreA, scoreB,
//     live, over, ts, url }], via }
// mock: 'sample' returns deterministic offline data (tests + offline use).
// The renderer hides scores until revealed (spoiler mode); the payload always
// carries them so reveal needs no second fetch.
'use strict';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
// Liquipedia wiki per game key.
const WIKIS = {
  cs2: 'counterstrike',
  cs: 'counterstrike',
  lol: 'leagueoflegends',
  league: 'leagueoflegends',
  dota2: 'dota2',
  dota: 'dota2',
  valorant: 'valorant',
  rocketleague: 'rocketleague',
  rl: 'rocketleague',
  overwatch: 'overwatch',
  ow: 'overwatch'
};
const GAMES = Object.keys(WIKIS);

async function fetchJson(url, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 12000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(to); }
}

function num(x, dflt) {
  const n = parseInt(String(x == null ? '' : x), 10);
  return isFinite(n) ? n : dflt;
}
// Liquipedia Cargo Matches row -> normalized match. Field names vary slightly
// per wiki, so read several aliases.
function normRow(g, r) {
  const s = (v) => String(v == null ? '' : v).trim();
  const teamA = s(r.Team1 || r.team1 || r.Opponent1 || r.opponent1);
  const teamB = s(r.Team2 || r.team2 || r.Opponent2 || r.opponent2);
  if (!teamA && !teamB) return null;
  const scoreA = num(r.Team1Score ?? r.Score1 ?? r.team1score, null);
  const scoreB = num(r.Team2Score ?? r.Score2 ?? r.team2score, null);
  const winner = num(r.Winner ?? r.winner, 0);
  const ts = Date.parse(s(r.DateTime_UTC || r.DateTime || r.date || r.Date)) || null;
  const over = /finished|completed/i.test(s(r.Status || r.Finished)) ||
    (winner > 0) || (scoreA != null && scoreB != null && ts != null && ts < Date.now() - 30 * 60000);
  const live = !over && ts != null && Math.abs(Date.now() - ts) < 4 * 3600000;
  const id = s(r.MatchId || r.id || (teamA + '-vs-' + teamB + '-' + (ts || ''))).slice(0, 120) || (g + '-' + ts);
  return {
    id, game: g,
    event: s(r.Tournament || r.League || r.Event || r.tournament).slice(0, 80),
    teamA: teamA.slice(0, 40) || 'TBD', teamB: teamB.slice(0, 40) || 'TBD',
    scoreA, scoreB, live, over, ts,
    url: 'https://liquipedia.net/' + (WIKIS[g] || g) + '/Special:Matches'
  };
}

function unesc(s) {
  return String(s == null ? '' : s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/gi, "'").trim();
}
function absLp(src) {
  try {const u=new URL(unesc(src),'https://liquipedia.net');return src&&/^https?:$/.test(u.protocol)?u.href:null;} catch(_){return null;}
}
// One side of a match header -> { name, logo }. Variant logos come as
// lightmode/darkmode pairs: prefer the dark-background one (Deck is dark).
function normSide(seg) {
  const nm = seg.match(/<span class="name"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/);
  const name = unesc(nm ? nm[1] : '').slice(0, 40);
  let logo = null;
  const candidates=[...seg.matchAll(/<span\b[^>]*class=["'][^"']*\bteam-template-image-icon\b[^"']*["'][^>]*>\s*(?:<a[^>]*>\s*)?<img\b[^>]*>/gi)].map(m=>m[0]).sort((a,b)=>Number(/team-template-darkmode/.test(b))-Number(/team-template-darkmode/.test(a)));
  for(const tag of candidates){
    const image=tag.match(/<img\b[^>]*>/i)?.[0]||'',attrs={};
    for(const m of image.matchAll(/\s([\w-]+)\s*=\s*(["'])(.*?)\2/g))attrs[m[1].toLowerCase()]=m[3];
    for(const src of [attrs['data-src'],attrs['data-lazy-src'],(attrs['data-srcset']||attrs.srcset||'').split(',')[0].trim().split(/\s+/)[0],attrs.src]){logo=absLp(src);if(logo)break;}
    if(logo)break;
  }
  return { name, logo };
}
// One Liquipedia:Matches block -> normalized match. The page mixes upcoming
// (soonest first) and recent results; team logos ride along for row icons.
function normBlock(g, wiki, chunk) {
  const s = (v) => String(v == null ? '' : v).trim();
  const tm = chunk.match(/data-timestamp="(\d+)"/);
  const ts = tm ? (+tm[1]) * 1000 : null;
  // Split the two opponents around the scoreholder so logos pair with names.
  const parts = chunk.split('match-info-header-scoreholder');
  const left = normSide(parts[0] || '');
  const right = normSide(parts.slice(1).join('match-info-header-scoreholder') || '');
  const teamA = left.name || 'TBD';
  const teamB = right.name || 'TBD';
  if (teamA === 'TBD' && teamB === 'TBD') return null;
  // Winner side for form streaks. NOTE: the score spans also carry a
  // -winner class, so match it only inside the opponent div's own tag.
  const segWin = (seg) => /match-info-header-opponent[^>]*match-info-header-winner/.test(seg);
  const leftSeg = parts[0] || '', rightSeg = parts.slice(1).join('match-info-header-scoreholder') || '';
  const winnerA = segWin(leftSeg) && !segWin(rightSeg) ? true : (segWin(rightSeg) && !segWin(leftSeg) ? false : null);
  const winnerB = winnerA == null ? null : !winnerA;
  const scores = [];
  const sm = /<span class="match-info-header-scoreholder-score[^"]*">([^<]*)<\/span>/g;
  let sc;
  while ((sc = sm.exec(chunk)) && scores.length < 2) {
    const v = parseInt(s(sc[1]), 10);
    scores.push(isFinite(v) ? v : null);
  }
  const scoreA = scores.length ? scores[0] : null;
  const scoreB = scores.length > 1 ? scores[1] : null;
  const fm = chunk.match(/match-info-header-scoreholder-lower">\(([^)]+)\)/);
  const evm = chunk.match(/match-info-tournament-name">\s*<a[^>]*>(?:<span>)?([^<]+)/);
  const decided = /match-info-header-winner/.test(chunk);
  const over = decided || (scoreA != null && scoreB != null && ts != null && ts < Date.now() - 30 * 60000);
  const live = !over && ts != null && Math.abs(Date.now() - ts) < 4 * 3600000;
  const id = (teamA + '-vs-' + teamB + '-' + (ts || '')).slice(0, 120) || (g + '-' + ts);
  return {
    id, game: g,
    event: unesc(evm ? evm[1] : '').slice(0, 80),
    format: unesc(fm ? fm[1] : '').slice(0, 12) || null,
    teamA, teamB, logoA: left.logo, logoB: right.logo,
    scoreA, scoreB, winnerA, winnerB, live, over, ts,
    url: 'https://liquipedia.net/' + wiki + '/Special:Matches'
  };
}

// One fetch per game every few minutes: the Matches pages are heavy
// (~300 KB) and Liquipedia rate-limits (429) hammering clients. A failed
// refresh falls back to the last good payload, marked stale.
const ES_CACHE = new Map();
const ES_TTL = 5 * 60 * 1000;
function esCached(game) {
  const hit = ES_CACHE.get(game);
  return hit && (Date.now() - hit.at < ES_TTL) ? hit.data : null;
}
async function liveResults(game, limit) {
  const n = Math.max(1, Math.min(200, limit | 0 || 20));
  const cached = esCached(game);
  if (cached) return Object.assign({}, cached, { matches: cached.matches.slice(0, n), stale: false });
  try {
    const fresh = await liveResultsFresh(game);
    ES_CACHE.set(game, { at: Date.now(), data: fresh });
    return Object.assign({}, fresh, { matches: fresh.matches.slice(0, n) });
  } catch (e) {
    const hit = ES_CACHE.get(game);
    if (hit && hit.data && hit.data.matches && hit.data.matches.length) {
      return Object.assign({}, hit.data, { matches: hit.data.matches.slice(0, n), stale: true });
    }
    const msg = String((e && e.message) || e);
    if (/429/.test(msg)) throw new Error('Liquipedia is rate-limiting requests — wait a minute, then Refresh');
    throw e;
  }
}

async function liveResultsFresh(game) {
  const wiki = WIKIS[game] || WIKIS.cs2;
  // Cargo (cargoquery action) was retired by Liquipedia; the per-wiki
  // Liquipedia:Matches page renders the same upcoming + recent matches as
  // plain HTML via core api.php?action=parse (no key, no Cargo).
  const url = 'https://liquipedia.net/' + wiki + '/api.php?action=parse&page=' +
    encodeURIComponent('Liquipedia:Matches') + '&format=json&prop=text';
  const j = await fetchJson(url);
  const html = (((j || {}).parse || {}).text || {})['*'] || '';
  if (!html) throw new Error('no matches readable');
  const out = [];
  html.split('<div class="match-info">').slice(1).forEach((chunk) => {
    try { const m = normBlock(game, wiki, chunk); if (m) out.push(m); } catch (_) {}
  });
  if (!out.length) throw new Error('no matches readable');
  // Newest first (as the old DateTime-DESC query): upcoming next + just played.
  out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return { ok: true, game, matches: out.slice(0, 50), via: 'liquipedia-matches:' + wiki };
}

function sampleData(game) {
  const now = Date.now();
  const mk = (k, a, b, sa, sb, minsAgo, ev) => ({
    id: 'sample-' + game + '-' + k, game,
    event: ev || 'Sample Cup', teamA: a, teamB: b, logoA: null, logoB: null,
    scoreA: sa, scoreB: sb,
    winnerA: (sa != null && sb != null) ? sa > sb : null,
    winnerB: (sa != null && sb != null) ? sb > sa : null,
    live: minsAgo < 0, over: minsAgo > 0,
    ts: now - Math.abs(minsAgo) * 60000,
    url: 'https://liquipedia.net/' + (WIKIS[game] || game)
  });
  return { ok: true, game, matches: [
    mk(1, 'Team Radiant', 'Team Dire', 2, 1, 180, 'Sample Major'),
    mk(2, 'Underdogs', 'Favorites', 1, 1, -15, 'Sample Major'),
    mk(3, 'Rising Stars', 'Veterans', null, null, 240, 'Sample Qualifier')
  ], via: 'sample' };
}

function register(ipcMain) {
  ipcMain.handle('esports-results', async (_e, p) => {
    try {
      p = p || {};
      const game = String(p.game || 'cs2').toLowerCase();
      if(game==='all'){
        const games=['cs2','lol','dota2','valorant','rocketleague','overwatch'],responses=[];
        // Bound simultaneous requests and retain working games if one fails.
        for(let i=0;i<games.length;i+=2)responses.push(...await Promise.all(games.slice(i,i+2).map(async g=>{try{return p.mock==='sample'?sampleData(g):await liveResults(g,p.limit);}catch(e){return {ok:false,game:g,error:String(e.message||e)};}})));
        const good=responses.filter(r=>r.ok),failed=responses.filter(r=>!r.ok);
        if(!good.length)return {ok:false,error:failed.map(r=>r.game+': '+r.error).join('; ').slice(0,500)};
        return {ok:true,game:'all',matches:good.flatMap(r=>r.matches.map(m=>({...m,id:m.game+':'+m.id}))).sort((a,b)=>(b.ts||0)-(a.ts||0)),stale:good.some(r=>r.stale),partial:failed.map(r=>r.game),via:'Liquipedia · all supported games'};
      }
      if (p.mock === 'sample') return sampleData(WIKIS[game] ? game : 'cs2');
      if (!WIKIS[game]) return { ok: false, error: 'unknown game (cs2, lol, dota2, valorant, rocketleague, overwatch)' };
      return await liveResults(game, p.limit);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
  });
}

module.exports = { register, GAMES, normRow, normBlock, liveResults, sampleData };
