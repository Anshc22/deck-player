'use strict';
// Isolated guest world. No Electron/Node API is exposed to website scripts.
const {ipcRenderer}=require('electron');
let timer=null,restoreTimer=null,userMoved=false;
function extractChannel(){
  try {
    const h=location.hostname.replace(/^www\./,'').toLowerCase();
    const pick=(sels)=>{for(const s of sels){const el=document.querySelector(s);const t=el?(el.getAttribute('content')||el.textContent||'').replace(/\s+/g,' ').trim():'';if(t&&t.length<=120)return t;}return '';};
    if(/(?:^|\.)youtube\.com$/.test(h)){
      return pick([
        'ytd-watch-metadata ytd-channel-name #text a',
        'ytd-watch-metadata ytd-channel-name #text',
        '#upload-info ytd-channel-name a',
        'yt-page-header-view-model h1 span',
        '#channel-header-container ytd-channel-name #text',
        '#channel-name #text',
        'link[itemprop="name"]'
      ]);
    }
    if(/(?:^|\.)twitch\.tv$/.test(h)){
      return pick(['h1.tw-title','[data-a-target="user-channel-header-item"] h1','a[data-a-target="stream-title"]']);
    }
    if(/(?:^|\.)kick\.com$/.test(h)){
      return pick(['#channel-username','[data-testid="channel-username"]','h1']);
    }
    return pick(['meta[name="author"]','meta[property="article:author"]']);
  } catch (_) { return ''; }
}
const FORM_OK_TYPES = new Set(['text','search','textarea','select-one','select-multiple','checkbox','radio','']);
const FORM_SENSITIVE_RE = /(cc-|credit|card|cvv|cvc|expir|passport|ssn|social|bank|iban|pin|tel|phone|email|address|postal|pass(?:word|code|phrase)?|pwd|otp|totp|mfa|2fa|one-time|token|secret|api[-_]?key|recovery|auth[-_]?code|verify[-_]?code)/i;
const seenPasswordEls = new WeakSet();
function markPasswordEl(el){
  try {
    if(!el || el.nodeType !== 1) return;
    const t = String(el.type || (el.getAttribute && el.getAttribute('type')) || '').toLowerCase();
    if(t === 'password') seenPasswordEls.add(el);
  } catch (_) {}
}
function scanPasswordEls(root){
  try {
    if(!root || !root.querySelectorAll) return;
    if(root.nodeType === 1) markPasswordEl(root);
    root.querySelectorAll('input[type="password"]').forEach(el => seenPasswordEls.add(el));
  } catch (_) {}
}
function formFieldOk(el){
  if(!el || seenPasswordEls.has(el)) return false;
  const t = String(el.type || 'text').toLowerCase();
  if(t === 'password'){ seenPasswordEls.add(el); return false; }
  if(!FORM_OK_TYPES.has(t)) return false;
  const ds = el.dataset ? Object.entries(el.dataset).map(([k, v]) => k + ' ' + v).join(' ') : '';
  const meta = [
    el.autocomplete,
    el.name,
    el.id,
    el.placeholder,
    el.getAttribute && el.getAttribute('autocomplete'),
    el.getAttribute && el.getAttribute('aria-label'),
    ds
  ].filter(Boolean).join(' ');
  return !FORM_SENSITIVE_RE.test(meta);
}
function formEls(){
  return Array.from(document.querySelectorAll('input,textarea,select')).filter(formFieldOk);
}
function collectForms(){
  try {
    const out=[];
    const els=formEls();
    for(let idx=0;idx<els.length&&out.length<40;idx++){
      const el=els[idx];
      if(el.type==='checkbox'||el.type==='radio'){ if(el.checked) out.push({idx,chk:true}); }
      else if(el.type==='select-multiple'){
        const vals=Array.from(el.selectedOptions||[]).map(o=>String(o.value).slice(0,500));
        if(vals.length) out.push({idx,vals});
      }
      else if(el.value) out.push({idx,val:String(el.value).slice(0,2000)});
    }
    return out;
  } catch (_) { return []; }
}
function state(restored=false){
  try {
    const title=String(document.title || '').slice(0,300);
    const marker=document.querySelector('#challenge-running,#challenge-stage,#cf-challenge-running,.cf-turnstile,iframe[src*="challenges.cloudflare.com"]');
    const headings=Array.from(document.querySelectorAll('h1,h2,[role="heading"]')).slice(0,5).map(el=>el.textContent.trim());
    const challenge=!!marker || /just a moment|verify you are human|verification failed|checking your browser|attention required/i.test(title) || headings.some(text=>/^(verify you are human|verification failed|checking your browser|just a moment|attention required)\b/i.test(text));
    const channel=challenge ? '' : extractChannel();
    ipcRenderer.sendToHost('deck-website-state',{url:location.href,title,channel,x:Math.max(0,scrollX),y:Math.max(0,scrollY),forms:collectForms(),challenge,restored});
  } catch (_) {}
}
let scrollTimer=null;
function sendScrollOnly(){
  try {
    const sx=Math.max(0,scrollX), sy=Math.max(0,scrollY);
    ipcRenderer.sendToHost('deck-website-state',{url:location.href,x:sx,y:sy,scrollX:sx,scrollY:sy,scrollOnly:true});
  } catch (_) {}
}
function scheduleScrollOnly(){clearTimeout(scrollTimer);scrollTimer=setTimeout(sendScrollOnly,250);}
function schedule(){clearTimeout(timer);timer=setTimeout(state,120);}
window.addEventListener('scroll',scheduleScrollOnly,{passive:true});
document.addEventListener('focusin',(e)=>{markPasswordEl(e.target);},{capture:true,passive:true});
document.addEventListener('input',(e)=>{markPasswordEl(e.target);schedule();},{capture:true,passive:true});
document.addEventListener('change',(e)=>{markPasswordEl(e.target);schedule();},{capture:true,passive:true});
window.addEventListener('popstate',()=>{schedule();setTimeout(state,700);},{passive:true});
window.addEventListener('hashchange',schedule,{passive:true});
window.addEventListener('yt-navigate-finish',()=>{schedule();setTimeout(state,600);setTimeout(state,1800);},{passive:true});
window.addEventListener('beforeunload',() => state());
window.addEventListener('DOMContentLoaded',() => {
  scanPasswordEls(document);
  try {
    if(document.documentElement){
      new MutationObserver((muts) => {
        for(const m of muts){
          if(m.type==='attributes'&&m.attributeName==='type'){
            if(String(m.oldValue||'').toLowerCase()==='password') seenPasswordEls.add(m.target);
            markPasswordEl(m.target);
          } else if(m.type==='childList'){
            for(const n of m.addedNodes) if(n && n.nodeType===1) scanPasswordEls(n);
          }
        }
      }).observe(document.documentElement,{attributes:true,attributeFilter:['type'],attributeOldValue:true,childList:true,subtree:true});
    }
  } catch (_) {}
  state();setTimeout(state,1400);setTimeout(state,4000);
  const title=document.querySelector('title');
  if(title)new MutationObserver(schedule).observe(title,{childList:true,subtree:true});
});
for(const event of ['wheel','pointerdown','keydown'])window.addEventListener(event,() => {userMoved=true;clearTimeout(restoreTimer);},{capture:true,passive:true});
document.addEventListener('auxclick', (e) => {
  try {
    if (e.button !== 1) return;
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    const href = new URL(a.href, location.href).href;
    if (!/^https?:/i.test(href)) return;
    e.preventDefault();
    e.stopPropagation();
    ipcRenderer.sendToHost('deck-website-auxclick', { url: href });
  } catch (_) {}
}, true);
// Extract video/channel URL, title & channel info from YouTube/Twitch/Kick cards
// (reused by both contextmenu and dragstart so thumbnail right-clicks and drags
// always carry the real video/channel URL and metadata instead of an image URL).
function extractLinkCardMeta(target) {
  try {
    let a = target && target.closest ? target.closest('a[href]') : null;
    const host = location.hostname.replace(/^www\./, '').toLowerCase();
    // If dragging a thumbnail/container inside a media card whose <img> is a
    // sibling of the video link, locate the card's primary link.
    if (!a && target && target.closest) {
      if (/(?:^|\.)youtube\.com$/.test(host)) {
        const card = target.closest('ytd-rich-item-renderer,ytd-video-renderer,ytd-compact-video-renderer,ytd-grid-video-renderer,ytd-playlist-video-renderer,ytd-reel-item-renderer,ytm-shorts-lockup-view-model,yt-lockup-view-model,ytd-channel-renderer');
        if (card) a = card.querySelector('a#thumbnail[href],a#video-title-link[href],a#video-title[href],h3 a[href],a[href*="/watch?"],a[href*="/shorts/"],a[href*="/@"],a[href*="/channel/"]');
      } else if (/(?:^|\.)twitch\.tv$/.test(host)) {
        const card = target.closest('article,[data-a-target^="card-"],[data-target="directory-first-item"],.tw-tower > div');
        if (card) a = card.querySelector('a[data-a-target="preview-card-image-link"][href],a[data-a-target="preview-card-title-link"][href],a[href*="/videos/"],a[href*="/clip/"],a[href^="/"]');
      } else if (/(?:^|\.)kick\.com$/.test(host)) {
        const card = target.closest('article,[class*="card"],[class*="video"],[class*="clip"]');
        if (card) a = card.querySelector('a[href*="/videos/"],a[href*="/clips/"],a[href^="/"]');
      }
    }
    if (!a) return null;
    const href = new URL(a.href, location.href).href;
    if (!/^https?:/i.test(href)) return null;
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    let title = clean(a.getAttribute('title') || a.getAttribute('aria-label') || a.textContent);
    let channel = '';
    let channelUrl = '';
    if (/(?:^|\.)youtube\.com$/.test(host)) {
      const card = a.closest('ytd-rich-item-renderer,ytd-video-renderer,ytd-compact-video-renderer,ytd-grid-video-renderer,ytd-playlist-video-renderer,ytd-reel-item-renderer,ytm-shorts-lockup-view-model,yt-lockup-view-model,ytd-channel-renderer');
      if (card) {
        const tEl = card.querySelector('#video-title,a#video-title-link,h3 a,.yt-lockup-metadata-view-model-wiz__title,[class*="lockup-metadata"] h3 a');
        const tTxt = tEl ? clean(tEl.getAttribute('title') || tEl.textContent) : '';
        if (tTxt) title = tTxt;
        const cEl = card.querySelector('ytd-channel-name #text a,ytd-channel-name #text,a[href*="/@"],a[href*="/channel/"]');
        if (cEl) {
          channel = clean(cEl.textContent);
          const ca = cEl.closest ? cEl.closest('a[href]') : null;
          if (ca && ca.href) try { channelUrl = new URL(ca.href, location.href).href; } catch (_) {}
        }
      }
      if (!channel && /^\/(?:@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)/i.test(location.pathname)) {
        channel = extractChannel();
        channelUrl = location.origin + '/' + location.pathname.split('/').filter(Boolean).slice(0, location.pathname.startsWith('/@') ? 1 : 2).join('/');
      }
    } else if (/(?:^|\.)twitch\.tv$/.test(host)) {
      const card = a.closest('article,[data-a-target^="card-"],[data-target="directory-first-item"],.tw-tower > div');
      if (card) {
        const tEl = card.querySelector('[data-a-target="preview-card-title-link"],h3,a[title]');
        const tTxt = tEl ? clean(tEl.getAttribute('title') || tEl.textContent) : '';
        if (tTxt) title = tTxt;
        const cEl = card.querySelector('[data-a-target="preview-card-channel-link"],a[data-a-target*="channel"]');
        if (cEl) {
          channel = clean(cEl.textContent);
          if (cEl.href) try { channelUrl = new URL(cEl.href, location.href).href; } catch (_) {}
        }
      }
      if (!channel) {
        const seg = location.pathname.split('/').filter(Boolean)[0] || '';
        if (seg && !/^(directory|videos|clips|search|settings|subscriptions|inventory|drops|wallet|downloads|jobs|turbo|p)$/i.test(seg)) {
          channel = seg;
          channelUrl = 'https://www.twitch.tv/' + seg;
        }
      }
    } else if (/(?:^|\.)kick\.com$/.test(host)) {
      const RESERVED = /^(browse|categories|category|following|video|videos|clips|search|settings|dashboard|transactions|subscriptions|about|terms|privacy|community-guidelines|dmca)$/i;
      const card = a.closest('article,[class*="card"],[class*="video"],[class*="clip"]') || a.parentElement?.parentElement;
      if (card) {
        const tEl = card.querySelector('a[title],h3,h4,[class*="title"]');
        const tTxt = tEl ? clean(tEl.getAttribute('title') || tEl.textContent) : '';
        if (tTxt) title = tTxt;
        const links = card.querySelectorAll('a[href]');
        for (const l of links) {
          try {
            const u = new URL(l.href, location.href);
            const segs = u.pathname.split('/').filter(Boolean);
            if (segs.length === 1 && !RESERVED.test(segs[0])) {
              channel = clean(l.textContent) || segs[0];
              channelUrl = 'https://kick.com/' + segs[0];
              break;
            }
          } catch (_) {}
        }
      }
      if (!channel) {
        const seg = location.pathname.split('/').filter(Boolean)[0] || '';
        if (seg && !RESERVED.test(seg)) {
          channel = seg;
          channelUrl = 'https://kick.com/' + seg;
        }
      }
    }
    return { url: href, title, channel, channelUrl, ts: Date.now() };
  } catch (_) { return null; }
}
let lastCtxVideo = null;
function findVideoAtPoint(target, x, y) {
  try {
    if (target && target.closest && target.closest('input,textarea,select,[contenteditable="true"],a[href]')) return null;
    if (target && target.tagName === 'VIDEO') return target;
    if (target && target.closest) {
      const direct = target.closest('video');
      if (direct) return direct;
    }
    if (typeof document.elementsFromPoint === 'function' && Number.isFinite(x) && Number.isFinite(y)) {
      const stack = document.elementsFromPoint(x, y);
      for (const el of stack) {
        if (!el || el.nodeType !== 1) continue;
        if (el.tagName === 'VIDEO') return el;
        // Player overlays (YouTube .html5-video-player, Twitch .video-player, Kick, Vimeo, etc.)
        if (el.matches && el.matches('.html5-video-player,[data-a-target="video-player"],#video-player,.video-js,.plyr,.jwplayer,[class*="video-player"]')) {
          const v = el.querySelector('video');
          if (v) {
            const r = v.getBoundingClientRect();
            if (r.width > 40 && r.height > 40 && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return v;
          }
        }
      }
    }
    // Fallback: check if pointer falls inside any visible <video> bounding box
    const vids = document.querySelectorAll('video');
    for (const v of vids) {
      const r = v.getBoundingClientRect();
      if (r.width > 40 && r.height > 40 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return v;
    }
  } catch (_) {}
  return null;
}
function extractVideoMeta(video) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const host = location.hostname.replace(/^www\./, '').toLowerCase();
  const pageUrl = /^https?:/i.test(location.href) ? location.href : '';
  const rawSrc = String((video && (video.currentSrc || video.src)) || '').trim();
  const srcUrl = /^https?:/i.test(rawSrc) ? rawSrc : '';
  let title = '';
  let channel = '';
  let channelUrl = '';
  try {
    if (/(?:^|\.)youtube\.com$/.test(host)) {
      const tEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string, ytd-watch-metadata h1, #title h1, ytd-reel-video-renderer[is-active] h2');
      title = clean(tEl ? tEl.textContent : document.title.replace(/\s*-\s*YouTube\s*$/i, ''));
      channel = extractChannel();
      const cLink = document.querySelector('ytd-watch-metadata ytd-channel-name a[href], #upload-info ytd-channel-name a[href]');
      if (cLink && cLink.href) try { channelUrl = new URL(cLink.href, location.href).href; } catch (_) {}
    } else if (/(?:^|\.)twitch\.tv$/.test(host)) {
      const tEl = document.querySelector('[data-a-target="stream-title"], h2[data-a-target="stream-title"], h1');
      title = clean(tEl ? tEl.textContent : document.title.replace(/\s*-\s*Twitch\s*$/i, ''));
      channel = extractChannel();
    } else if (/(?:^|\.)kick\.com$/.test(host)) {
      const tEl = document.querySelector('[data-testid="stream-title"], h1');
      title = clean(tEl ? tEl.textContent : document.title.replace(/\s*\|\s*Kick\s*$/i, ''));
      channel = extractChannel();
    } else {
      title = clean(document.title || '');
      channel = extractChannel();
    }
  } catch (_) {}
  const isKnownPlatform = /(?:^|\.)(youtube\.com|youtu\.be|twitch\.tv|kick\.com|rumble\.com|vimeo\.com|dailymotion\.com)$/i.test(host);
  const url = isKnownPlatform ? pageUrl : (pageUrl || srcUrl);
  return {
    url,
    pageUrl,
    srcUrl,
    title: title || clean(document.title),
    channel,
    channelUrl,
    currentTime: Math.max(0, Math.floor((video && Number(video.currentTime)) || 0)),
    loop: !!(video && video.loop),
    paused: !!(video && video.paused),
    muted: !!(video && video.muted),
    ts: Date.now()
  };
}
document.addEventListener('contextmenu', (e) => {
  const meta = extractLinkCardMeta(e.target);
  if (meta) {
    ipcRenderer.sendToHost('deck-website-ctx-meta', meta);
    return;
  }
  // Hold Shift+Right-click to bypass and show the site's native player menu (e.g. YouTube Stats for nerds).
  if (e.shiftKey) return;
  const video = findVideoAtPoint(e.target, e.clientX, e.clientY);
  if (!video) return;
  const vmeta = extractVideoMeta(video);
  if (!vmeta || !vmeta.url) return;
  lastCtxVideo = video;
  e.preventDefault();
  e.stopImmediatePropagation();
  ipcRenderer.sendToHost('deck-website-video-ctx', Object.assign(vmeta, { clientX: e.clientX, clientY: e.clientY }));
}, true);
ipcRenderer.on('deck-website-video-act', (_event, p) => {
  try {
    const v = (lastCtxVideo && lastCtxVideo.isConnected) ? lastCtxVideo : document.querySelector('video');
    if (!v || !p) return;
    if (p.action === 'play-pause') { if (v.paused) v.play().catch(() => {}); else v.pause(); }
    else if (p.action === 'loop') { v.loop = !v.loop; }
    else if (p.action === 'mute') { v.muted = !v.muted; }
    else if (p.action === 'pip') {
      if (document.pictureInPictureElement === v) document.exitPictureInPicture().catch(() => {});
      else if (typeof v.requestPictureInPicture === 'function') v.requestPictureInPicture().catch(() => {});
    }
  } catch (_) {}
});
// Cross-webview drag-and-drop: dragging any YouTube/Twitch/Kick video, VOD,
// clip, channel, or link out of the integrated browser arms Deck's drop
// catchers on stream slots, Media Library, Media Queue, and empty grid space.
let deckDragActive = false;
document.addEventListener('dragstart', (e) => {
  try {
    const meta = extractLinkCardMeta(e.target);
    if (!meta || !meta.url) return;
    if (e.dataTransfer) {
      try { e.dataTransfer.setData('text/uri-list', meta.url); } catch (_) {}
      try { e.dataTransfer.setData('text/plain', meta.url); } catch (_) {}
      try { e.dataTransfer.effectAllowed = 'copyLink'; } catch (_) {}
    }
    deckDragActive = true;
    ipcRenderer.sendToHost('deck-website-drag', { active: true, ...meta });
  } catch (_) {}
}, true);
document.addEventListener('dragend', () => {
  if (!deckDragActive) return;
  deckDragActive = false;
  try { ipcRenderer.sendToHost('deck-website-drag', { active: false }); } catch (_) {}
}, true);
ipcRenderer.on('deck-website-restore',(_event,p) => {
  if(!p)return;
  if(Array.isArray(p.forms)&&p.forms.length){
    try {
      const els=formEls();
      for(const f of p.forms){
        const el=els[f.idx];
        if(!el)continue;
        if(f.chk!==undefined) el.checked=!!f.chk;
        else if(el.type==='select-multiple'&&Array.isArray(f.vals)){
          const set=new Set(f.vals);
          Array.from(el.options||[]).forEach(o=>{ o.selected=set.has(o.value); });
        }
        else if(typeof f.val==='string'&&(el.tagName==='SELECT'||!el.value)) el.value=f.val;
      }
    } catch (_) {}
  }
  if(!Number.isFinite(p.x) || !Number.isFinite(p.y))return;
  let attempts=0;const x=Math.max(0,Math.min(1e7,p.x)),y=Math.max(0,Math.min(1e7,p.y));
  const restore=() => {if(userMoved)return;window.scrollTo(x,y);state(true);if(scrollY+2<y&&++attempts<12)restoreTimer=setTimeout(restore,150);};
  restore();
});
// Non-editable 'F' key forwards slot-fullscreen toggle to Deck without stealing typing.
window.addEventListener('keydown', (e) => {
  try {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (String(e.key || '').toLowerCase() !== 'f') return;
    const t = e.target;
    const tag = t && t.tagName ? t.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    e.preventDefault();
    ipcRenderer.sendToHost('deck-website-key', { key: 'f' });
  } catch (_) {}
}, false);
// Slot volume scaling for HTML5 media inside website slots (ID 15).
let deckGuestVol = 1;
let deckVolObs = null;
let deckVolTimer = 0;
function applyGuestVolume() {
  try {
    const v = Math.max(0, Math.min(1, Number(deckGuestVol)));
    document.querySelectorAll('video,audio').forEach((m) => {
      try { if (Math.abs(m.volume - v) > 0.005) m.volume = v; } catch (_) {}
    });
  } catch (_) {}
}
function scheduleGuestVolume() {
  if (deckVolTimer) return;
  deckVolTimer = setTimeout(() => { deckVolTimer = 0; applyGuestVolume(); }, 150);
}
ipcRenderer.on('deck-website-volume', (_event, p) => {
  const v = Number(p && p.volume);
  if (!Number.isFinite(v)) return;
  deckGuestVol = Math.max(0, Math.min(1, v));
  applyGuestVolume();
  if (deckGuestVol >= 0.995) {
    if (deckVolObs) { try { deckVolObs.disconnect(); } catch (_) {} deckVolObs = null; }
    if (deckVolTimer) { clearTimeout(deckVolTimer); deckVolTimer = 0; }
    return;
  }
  if (!deckVolObs && document.documentElement) {
    try {
      deckVolObs = new MutationObserver(() => scheduleGuestVolume());
      deckVolObs.observe(document.documentElement, { childList: true, subtree: true });
    } catch (_) {}
  }
});

// Integrated browser <video> progress reporting + auto-resume sync with Deck.
(function initDeckWebsiteVideoProgress() {
  let lastSentKey = '';
  let lastSentT = -1;
  let lastSentAt = 0;
  let resumePending = null;
  let resumeAttempts = 0;
  let resumeTimerId = 0;

  function pickPrimaryVideo() {
    try {
      // Skip YouTube preroll/midroll ads so ad timestamps never overwrite real video progress.
      const ytPlayer = document.getElementById('movie_player');
      if (ytPlayer && ytPlayer.classList && ytPlayer.classList.contains('ad-showing')) return null;
      const vids = Array.from(document.querySelectorAll('video')).filter((v) => {
        if (!v || !v.isConnected) return false;
        const dur = Number(v.duration);
        if (!Number.isFinite(dur) || dur < 15) return false;
        const r = v.getBoundingClientRect();
        return r.width >= 160 && r.height >= 90;
      });
      if (!vids.length) return null;
      vids.sort((a, b) => {
        const ap = a.paused ? 0 : 1, bp = b.paused ? 0 : 1;
        if (ap !== bp) return bp - ap;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        return (rb.width * rb.height) - (ra.width * ra.height);
      });
      return vids[0];
    } catch (_) { return null; }
  }

  function reportProgress(force) {
    try {
      const v = pickPrimaryVideo();
      if (!v) return;
      const t = Math.floor(Number(v.currentTime) || 0);
      const dur = Math.floor(Number(v.duration) || 0);
      if (dur < 15 || t < 2) return;
      const now = Date.now();
      const url = String(location.href || '');
      const key = url + '|' + dur;
      if (!force && key === lastSentKey && (Math.abs(t - lastSentT) < 2 || (now - lastSentAt) < 2800)) return;
      lastSentKey = key;
      lastSentT = t;
      lastSentAt = now;
      ipcRenderer.sendToHost('deck-website-video-progress', {
        url,
        t,
        dur,
        paused: !!v.paused,
        title: String(document.title || '').slice(0, 300)
      });
    } catch (_) {}
  }

  function tryApplyResume() {
    if (!resumePending) return;
    clearTimeout(resumeTimerId);
    resumeTimerId = 0;
    const curUrl = String(location.href || '');
    if (resumePending.url && curUrl !== resumePending.url) {
      resumePending = null;
      return;
    }
    const v = pickPrimaryVideo();
    if (v && v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 15) {
      const target = Math.min(resumePending.t, Math.max(0, v.duration - 2));
      // Only seek if the player is still near the beginning so we don't fight manual seeks or YouTube's own resume.
      if (target >= 5 && v.currentTime < 15 && Math.abs(v.currentTime - target) > 4) {
        try { v.currentTime = target; } catch (_) {}
      }
      resumePending = null;
      return;
    }
    if (++resumeAttempts < 24) {
      resumeTimerId = setTimeout(tryApplyResume, 350);
    } else {
      resumePending = null;
    }
  }

  ipcRenderer.on('deck-website-video-resume', (_event, p) => {
    if (!p || !Number.isFinite(Number(p.t)) || Number(p.t) < 5) return;
    resumePending = { url: String(p.url || location.href || ''), t: Math.floor(Number(p.t)) };
    resumeAttempts = 0;
    tryApplyResume();
  });

  setInterval(() => {
    const v = pickPrimaryVideo();
    if (v && !v.paused) reportProgress(false);
  }, 3000);

  document.addEventListener('pause', (e) => { if (e.target && e.target.tagName === 'VIDEO') reportProgress(true); }, true);
  document.addEventListener('seeked', (e) => { if (e.target && e.target.tagName === 'VIDEO') reportProgress(true); }, true);
  document.addEventListener('ended', (e) => { if (e.target && e.target.tagName === 'VIDEO') reportProgress(true); }, true);
  window.addEventListener('beforeunload', () => reportProgress(true));
  window.addEventListener('yt-navigate-start', () => reportProgress(true));
})();
