'use strict';
// In-progress streaming: play a still-downloading video through a local HTTP
// server with Range support. Ranges are validated against the client's piece
// states and clamped to bytes actually on disk, so the player stalls instead
// of reading garbage. The UI always badges this "may stutter".
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
function parseRange(header, total) {
  if(!Number.isSafeInteger(total)||total<=0)return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    return { start: Math.max(0, total - n), end: total - 1 };
  }
  const start = Number(m[1]), end = m[2] === '' ? total - 1 : Number(m[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= total || end < start) return null;
  return { start, end: Math.min(end, total - 1) };
}
// Piece states from qBittorrent: 2 means fully downloaded.
function haveRange(states, pieceSize, start, end) {
  if (!Array.isArray(states) || !Number.isSafeInteger(pieceSize) || pieceSize <= 0) return false;
  for (let p = Math.floor(start / pieceSize); p <= Math.floor(end / pieceSize); p++) if (states[p] !== 2) return false;
  return true;
}
// Contiguous validated prefix starting at `start` (may be shorter than asked).
function validPrefix(states, pieceSize, start, end) {
  if (!Array.isArray(states) || !Number.isSafeInteger(pieceSize) || pieceSize <= 0) return null;
  let last = start - 1;
  for (let p = Math.floor(start / pieceSize); ; p++) {
    if (states[p] !== 2) break;
    last = Math.min(end, (p + 1) * pieceSize - 1);
    if (last >= end) break;
  }
  return last >= start ? { start, end: last } : null;
}
// Byte offset of a file inside its torrent. The sum of the earlier files'
// sizes is exact unless hidden padding files (v2 / hybrid torrents) align
// each file to a piece boundary: then the file begins at its first piece.
function torrentOffset(item, pieceSize) {
  const offset = item.offset || 0;
  if (item.firstPiece == null || !pieceSize) return offset;
  return Math.floor(offset / pieceSize) === item.firstPiece ? offset : item.firstPiece * pieceSize;
}
const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.ts': 'video/mp2t', '.m2ts': 'video/mp2t', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg', '.ogv': 'video/ogg', '.3gp': 'video/3gpp' };
// qBittorrent file-priority params that pull the streaming file first.
// Priority 7 = maximal; the file the player reads gets it while an
// in-progress stream plays, on top of the torrent-wide sequential flags.
function prioParams(hash, index) {
  return { hash: String(hash).toLowerCase(), id: Number(index), priority: 7 };
}
// Fractions are file bytes, with boundary pieces clipped to the selected file.
function coverageRanges(pieceStates, pieceLength, offset, length) {
  if (!Array.isArray(pieceStates) || !Number.isSafeInteger(pieceLength) || pieceLength <= 0 || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0) return null;
  const ranges=[]; let downloaded=0;
  for (let i=Math.floor(offset/pieceLength); i<=Math.floor((offset+length-1)/pieceLength); i++) {
    if (pieceStates[i]!==2) continue;
    const start=Math.max(0,i*pieceLength-offset),end=Math.min(length,(i+1)*pieceLength-offset);downloaded+=end-start;
    const last=ranges[ranges.length-1];if(last&&last[1]===start/length)last[1]=end/length;else ranges.push([start/length,end/length]);
  }
  return {progress:downloaded/length,ranges};
}
function create({ client, locate, log = () => {}, priorities = null, scope=()=>'', getClient=()=>client }) {
  const tokens = new Map(), pendingReleases = new Map(), uses = new Map(), starts = new Map(); let server = null, serverReady = null, serverReject = null, port = 0, closed = false;
  const capture=()=>{const priorityContext=priorities?.context?.();return {scope:scope()||priorityContext?.scope||'',client:getClient(),priorityContext};};
  const leaseKey=(connection,hash,index)=>(connection?connection+'|':'')+hash+':'+index;
  const findToken=(hash,index,token)=>[...tokens.values()].find(item=>item.hash===hash&&item.index===Number(index)&&item.token===token);
  function cancelRelease(key) {
    clearTimeout(pendingReleases.get(key)?.timer);pendingReleases.delete(key);
  }
  function releasePriority(key) {
    if(!priorities||pendingReleases.has(key))return;
    const record={timer:null,delay:2000,tries:0};pendingReleases.set(key,record);
    const attempt=()=>priorities.release('stream:'+key).then(()=>{
      if(pendingReleases.get(key)===record)cancelRelease(key);
    },error=>{
      log(String(error?.message||error));
      if(pendingReleases.get(key)!==record)return;
      record.tries++;
      if(closed||record.tries>=5){cancelRelease(key);return;}
      record.timer=setTimeout(attempt,record.delay);record.delay=Math.min(30000,record.delay*2);record.timer.unref?.();
    });
    attempt();
  }
  async function info(hash,backend=client) {
    const list = await backend.qbit('torrents/info', { hashes: hash });
    const t = list[0]; if (!t) throw new Error('Torrent was removed. Refresh downloads.');
    return t;
  }
  async function ensureSequential(t,active=()=>true,backend=client) {
    try {
      if (active() && t.seq_dl === false) await backend.qbit('torrents/toggleSequentialDownload', { hashes: t.hash }, true);
      if (active() && t.f_l_piece_prio === false) await backend.qbit('torrents/toggleFirstLastPiecePrio', { hashes: t.hash }, true);
    } catch (_) { /* Older clients ignore these flags; streaming still works. */ }
  }
  async function pieceSize(hash,backend=client) {
    try { const p = await backend.qbit('torrents/properties', { hash }); if (Number.isSafeInteger(p.piece_size) && p.piece_size > 0) return p.piece_size; } catch (_) {}
    return 0;
  }
  async function states(hash,backend=client) {
    try { const s = await backend.qbit('torrents/pieceStates', { hash }); return Array.isArray(s) ? s : null; }
    catch (_) { return null; }
  }
  function ensureServer() {
    if (serverReady) return serverReady;
    const owned=http.createServer(onRequest);server=owned;
    const ready = new Promise((resolve, reject) => {
      serverReject=reject;owned.once('error', reject);
      owned.listen(0, '127.0.0.1', () => {
        if(closed||server!==owned){owned.close();reject(Error('Torrent streaming is closed.'));return;}
        const address=owned.address();if(!address){reject(Error('Media server did not start.'));return;}
        port=address.port;serverReject=null;
        owned.on('error', (err) => log(String(err?.message || err)));
        resolve();
      });
    });
    serverReady=ready;
    ready.catch(()=>{if(serverReady===ready){owned.close();server=null;serverReady=null;serverReject=null;port=0;}});
    return ready;
  }
  async function onRequest(req, res) {
    try {
      const host = String(req.headers.host || '').trim().toLowerCase();
      if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host)) { res.writeHead(403); res.end(); return; }
      if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
      const m = /^\/stream\/([a-f\d]{40,64})\/(\d+)(?:\/)?$/i.exec(new URL(req.url, 'http://x').pathname);
      const token = new URL(req.url, 'http://x').searchParams.get('token');
      const item=m&&findToken(m[1].toLowerCase(),m[2],token),key=item?.key;
      if (!item || item.token !== token) { res.writeHead(404); res.end(); return; }
      const active=()=>{
        if(res.destroyed||req.aborted)return false;
        if(closed||tokens.get(key)?.token!==token){res.writeHead(404);res.end();return false;}
        return true;
      };
      const retry=()=>{if(active()){res.writeHead(503,{'Retry-After':'3','Cache-Control':'no-store'});res.end();}};
      let size = 0;
      try { size = fs.statSync(item.full).size; } catch (_) { res.writeHead(404); res.end(); return; }
      const total=Number.isSafeInteger(item.expected)&&item.expected>0?item.expected:size;
      let downloaded=Math.min(size,total);
      if (!Number.isSafeInteger(total)||total<=0) { retry();return; }
      let range = parseRange(req.headers.range, total);
      if (req.headers.range && !range) { res.writeHead(416, { 'Content-Range': 'bytes */' + total }); res.end(); return; }
      range = range || { start: 0, end: total - 1 };
      // Validate against piece states; wait briefly for the start piece, else
      // shorten to the contiguous validated prefix so playback stalls cleanly.
      const [ps,pl]=await Promise.all([states(item.hash,item.context.client),pieceSize(item.hash,item.context.client)]);
      if(!active())return;
      if (ps && pl) {
        // Pieces are numbered across the whole torrent: shift file offsets by
        // where this file starts in it.
        const base = torrentOffset(item, pl), s0 = base + range.start, s1 = base + range.end;
        let valid = haveRange(ps, pl, s0, s1) ? { start: s0, end: s1 } : validPrefix(ps, pl, s0, s1);
        const deadline = Date.now() + 8000;
        while ((!valid || range.start >= downloaded) && Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 500));
          if(!active())return;
          try { size = fs.statSync(item.full).size; downloaded = Math.min(size, total); } catch (_) { res.writeHead(404); res.end(); return; }
          const fresh = await states(item.hash,item.context.client);
          if(!active())return;
          if(!fresh){retry();return;}
          valid = haveRange(fresh, pl, s0, s1) ? { start: s0, end: s1 } : validPrefix(fresh, pl, s0, s1);
        }
        try { size = fs.statSync(item.full).size; downloaded = Math.min(size, total); } catch (_) { res.writeHead(404); res.end(); return; }
        if (!valid || downloaded <= 0 || range.start >= downloaded || (!req.headers.range && downloaded < total)) { retry();return; }
        range = { start: valid.start - base, end: Math.min(valid.end - base, downloaded - 1) };
        if (range.end < range.start) { retry(); return; }
      }else{
        if(downloaded<=0||range.start>=downloaded||!req.headers.range&&downloaded<total){retry();return;}
        range.end=Math.min(range.end,downloaded-1);
        // File allocation alone does not prove bytes have downloaded. When
        // the piece API is unavailable, only a confirmed completed file is safe.
        let complete=false;
        try{if(size>=total){if(locate){const found=await locate(item.hash,item.index,item.context.client);complete=found.file.progress>=1&&path.resolve(found.full)===path.resolve(item.full);}else complete=(await info(item.hash,item.context.client)).progress>=1;}}catch(_){}
        if(!active())return;if(!complete){retry();return;}
      }
      if(!active())return;
      if(!req.headers.range&&range.end!==total-1){retry();return;}
      const type = MIME[path.extname(item.full).toLowerCase()] || 'application/octet-stream';
      res.writeHead(req.headers.range ? 206 : 200, {
        'Content-Type': type, 'Accept-Ranges': 'bytes',
        ...(req.headers.range?{'Content-Range':'bytes '+range.start+'-'+range.end+'/'+total}:{}),
        'Content-Length': String(range.end - range.start + 1),
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') { res.end(); return; }
      const reader=fs.createReadStream(item.full, { start: range.start, end: range.end });res.once('close',()=>reader.destroy());reader.on('error', () => { try { res.destroy(); } catch (_) {} }).pipe(res);
    } catch (e) { log(e.message); try { res.writeHead(500); res.end(); } catch (_) {} }
  }
  async function startRun(h,index,record) {
    const key=record.key,backend=record.context.client,active=()=>!closed&&!record.cancelled;
    const check=()=>{if(!active())throw Error(closed?'Torrent streaming is closed.':'Stream start was cancelled by Stop.');};
    check();
    const t = await info(h,backend);
    check();await ensureSequential(t,active,backend);check();
    // Range-priority: the file being watched downloads first, so playback
    // starts sooner on large multi-file torrents. Best effort — older
    // clients without filePrio keep plain sequential mode.
    try {
      if(priorities){cancelRelease(key);record.claimed=true;await priorities.claim('stream:'+key,h,index,record.context.priorityContext||record.context);}
      else{const pp = prioParams(h, index);await backend.qbit('torrents/filePrio', { hash: pp.hash, id: pp.id, priority: pp.priority }, true);}
    } catch (error) {if(priorities)throw error;}
    check();await ensureServer();check();
    const {full,expected,place}=record.target;
    const previous=tokens.get(key),token = previous?.token||crypto.randomBytes(16).toString('hex');
    const offset = Number.isSafeInteger(place.offset) && place.offset > 0 ? place.offset : 0;
    const firstPiece = Number.isSafeInteger(place.firstPiece) && place.firstPiece >= 0 ? place.firstPiece : null;
    clearTimeout(previous?.leaseTimer);
    tokens.set(key, { key,context:record.context,hash: h, index, token, full, expected, offset, firstPiece,owners:previous?.owners||new Set() });
    const entry=tokens.get(key);entry.leaseTimer=setTimeout(()=>{if(!entry.owners.size)stopKey(key);},120000);entry.leaseTimer.unref?.();
    return { ok: true, url: 'http://127.0.0.1:' + port + '/stream/' + h + '/' + Number(index) + '?token=' + token+'#deck='+path.extname(full).slice(1).toLowerCase(), sequential: t.seq_dl !== false };
  }
  function start(hash,index,full,expected,place={},supplied) {
    if(closed)return Promise.reject(Error('Torrent streaming is closed.'));
    const context=supplied||capture(),h=String(hash).toLowerCase(),id=Number(index),key=leaseKey(context.scope,h,id);
    if(!/^(?:[a-f\d]{40}|[a-f\d]{64})$/.test(h)||!Number.isSafeInteger(id)||id<0)return Promise.reject(Error('Invalid torrent stream.'));
    const previous=starts.get(key);
    if(previous&&!previous.cancelled){previous.target={full,expected,place};return previous.work;}
    if(!new Set([...tokens.keys(),...starts.keys()]).has(key)&&new Set([...tokens.keys(),...starts.keys()]).size>=32)return Promise.reject(Error('Close an unused torrent stream before starting another.'));
    const record={key,context,cancelled:false,claimed:false,target:{full,expected,place}};
    // A cancelled start drains its priority write before a replacement for the
    // same file may acquire that claim, so old cleanup cannot release new work.
    const work=(previous?.work||Promise.resolve()).catch(()=>{}).then(()=>startRun(h,id,record)).catch(async error=>{
      if(record.claimed&&!tokens.has(key))try{await priorities.release('stream:'+key);}catch(_){releasePriority(key);}
      throw error;
    });record.work=work;starts.set(key,record);
    const clear=()=>{if(starts.get(key)===record)starts.delete(key);};work.then(clear,clear);return work;
  }
  function stopKey(key) {
    const item=tokens.get(key),pending=starts.get(key);if(pending)pending.cancelled=true;if(!item?.owners.size){clearTimeout(item?.leaseTimer);tokens.delete(key);if(!pending)releasePriority(key);}return {ok:true};
  }
  function stop(hash, index, url) {
    if (hash === undefined) { for(const record of starts.values())record.cancelled=true;for(const record of uses.values())record.closed=true;for(const item of [...tokens.values()]){item.owners.clear();stopKey(item.key);}return { ok: true }; }
    if(url){const item=identity(url);return item?stopKey(item.key):{ok:true};}
    return stopKey(leaseKey(scope(),String(hash).toLowerCase(),Number(index)));
  }
  async function releaseAll(){for(const record of starts.values())record.cancelled=true;for(const record of uses.values())record.closed=true;await Promise.allSettled([...uses.values()].map(record=>record.tail));const keys=[...new Set([...tokens.keys(),...pendingReleases.keys()])];for(const item of tokens.values())clearTimeout(item.leaseTimer);for(const key of pendingReleases.keys())cancelRelease(key);tokens.clear();await Promise.allSettled(keys.map(key=>priorities?.release('stream:'+key)));}
  async function close() { closed=true;serverReject?.(Error('Torrent streaming is closed.'));serverReject=null;await releaseAll();try { server?.closeAllConnections?.(); server?.close(); } catch (_) {} server = null;serverReady=null;port=0; }
  async function coverage(url) {
    let u;try {u=new URL(url);}catch(_){return {ok:false,error:'Not an active torrent stream'};}
    if (u.protocol!=='http:' || u.hostname!=='127.0.0.1' || Number(u.port)!==port) return {ok:false,error:'Not an active torrent stream'};
    const m=/^\/stream\/([a-f\d]{40,64})\/(\d+)$/.exec(u.pathname),item=m&&findToken(m[1],m[2],u.searchParams.get('token'));
    if (!item || item.token!==u.searchParams.get('token')) return {ok:false,error:'Stream is no longer active'};
    const backend=item.context.client,[ps,pl,torrent]=await Promise.all([states(item.hash,backend),pieceSize(item.hash,backend),info(item.hash,backend).catch(()=>null)]),value=coverageRanges(ps,pl,torrentOffset(item,pl),item.expected);
    let completedUrl=null;if(value?.progress>=1||torrent?.progress>=1||!value)try{const found=await locate(item.hash,item.index,backend);if(found.file.progress>=1&&fs.statSync(found.full).size>=found.file.size)completedUrl=require('node:url').pathToFileURL(found.full).href;}catch(_){}
    if(!identity(url))return {ok:false,error:'Stream is no longer active'};
    const coverage=completedUrl?{progress:1,ranges:[[0,1]]}:value;
    return coverage ? {ok:true,...coverage,identity:'file:deck-torrent/'+item.hash+'/'+item.index,completedUrl,fileBytes:item.expected,downloadRate:Number.isFinite(torrent?.dlspeed)?torrent.dlspeed:null,peers:Number.isFinite(torrent?.num_seeds)&&Number.isFinite(torrent?.num_leechs)?torrent.num_seeds+torrent.num_leechs:null,transferState:torrent?.state||null,rateScope:'whole torrent'} : {ok:false,error:'Piece availability is unavailable from the download client'};
  }
  function identity(url){try{const u=new URL(url),m=/^\/stream\/([a-f\d]{40,64})\/(\d+)$/.exec(u.pathname),item=m&&findToken(m[1],m[2],u.searchParams.get('token'));return item&&u.protocol==='http:'&&u.hostname==='127.0.0.1'&&Number(u.port)===port?item:null;}catch(_){return null;}}
  async function useSession(owner,url,cancelled){
    const next=identity(url);
    // Acquire the replacement before releasing the playing stream. A failed
    // priority request must not revoke the current player's HTTP token.
    if(next&&!next.owners.has(owner)){
      next.owners.add(owner);cancelRelease(next.key);
      try{await priorities?.claim('stream:'+next.key,next.hash,next.index,next.context.priorityContext||next.context);}
      catch(error){next.owners.delete(owner);throw error;}
    }
    if(cancelled()){if(next){next.owners.delete(owner);stopKey(next.key);}return {ok:false,error:'Stream owner closed.'};}
    for(const item of tokens.values())if(item.key!==next?.key&&item.owners.delete(owner)&&!item.owners.size)stopKey(item.key);
    return next?{ok:true,identity:'file:deck-torrent/'+next.hash+'/'+next.index}:{ok:true};
  }
  function use(owner,url){
    let record=uses.get(owner);if(!record){record={tail:Promise.resolve(),closed:false};uses.set(owner,record);}
    const work=record.tail.catch(()=>{}).then(()=>record.closed?{ok:false,error:'Stream owner closed.'}:useSession(owner,url,()=>record.closed));record.tail=work;
    const clear=()=>{if(record.tail===work&&uses.get(owner)===record)uses.delete(owner);};work.then(clear,clear);return work;
  }
  function releasePrefix(prefix){for(const [owner,record]of uses)if(owner.startsWith(prefix))record.closed=true;for(const item of tokens.values()){let removed=false;for(const owner of [...item.owners])if(owner.startsWith(prefix)){item.owners.delete(owner);removed=true;}if(removed&&!item.owners.size)stopKey(item.key);}}
  return { start, stop, close, coverage, use, identity,releasePrefix,releaseAll };
}
module.exports = { create, parseRange, haveRange, validPrefix, torrentOffset, prioParams, coverageRanges };
