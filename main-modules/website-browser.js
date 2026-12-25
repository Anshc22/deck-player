'use strict';
// Website guests keep their existing persistent cookie jar, but use browser
// navigation/input rules rather than the Spotify/player restrictions.
const PARTITION = 'persist:web';
const httpUrl = value => { try { const u = new URL(String(value || '')); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch (_) { return ''; } };
const normalizeHost = value => {
  try {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const u = /^https?:\/\//i.test(raw) ? new URL(raw) : new URL('https://' + raw);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch (_) { return ''; }
};
const AD_DOMAINS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adnxs.com',
  'rubiconproject.com', 'pubmatic.com', 'criteo.com', 'criteo.net', 'taboola.com',
  'outbrain.com', 'amazon-adsystem.com', 'moatads.com', 'teads.tv', 'spotxchange.com',
  'springserve.com', 'adsystem.com', 'adsrvr.org', 'casalemedia.com', 'openx.net',
  'advertising.com', 'media.net', 'revcontent.com', 'mgid.com', 'popads.net', 'adroll.com'
];
const TRACKER_DOMAINS = [
  'google-analytics.com', 'googletagmanager.com', 'scorecardresearch.com', 'hotjar.com',
  'mixpanel.com', 'segment.io', 'segment.com', 'connect.facebook.net', 'bat.bing.com',
  'clarity.ms', 'newrelic.com', 'nr-data.net', 'quantserve.com', 'fullstory.com',
  'amplitude.com', 'heap.io', 'heapanalytics.com', 'omtrdc.net', 'demdex.net',
  'chartbeat.com', 'chartbeat.net', 'mouseflow.com', 'crazyegg.com', 'sentry.io'
];
const AD_PATH_RE = /(\/pagead\/|\/ads?\/preroll|\/vast\.xml|[?&]ad_type=|\/adserver\/)/i;
const TRACKER_PATH_RE = /(\/analytics\.js|\/gtag\/js|\/fbevents\.js|\/pixel\.(?:gif|png|js)|\/collect\?v=)/i;
function hostMatchesDomain(host, domain) {
  return host === domain || host.endsWith('.' + domain);
}
function classifyAdTracker(reqUrl, pageUrl) {
  try {
    const u = new URL(String(reqUrl || ''));
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pageHost = normalizeHost(pageUrl);
    const sameParty = !!(pageHost && (host === pageHost || host.endsWith('.' + pageHost) || pageHost.endsWith('.' + host)));
    for (const d of AD_DOMAINS) {
      if (hostMatchesDomain(host, d) && !sameParty) return { category: 'ad', domain: d, host, rule: 'domain:' + d };
    }
    for (const d of TRACKER_DOMAINS) {
      if (hostMatchesDomain(host, d) && !sameParty) return { category: 'tracker', domain: d, host, rule: 'domain:' + d };
    }
    const pathAndQuery = u.pathname + u.search;
    if (AD_PATH_RE.test(pathAndQuery)) return { category: 'ad', domain: host, host, rule: 'path:ad' };
    if (TRACKER_PATH_RE.test(pathAndQuery) && !sameParty) return { category: 'tracker', domain: host, host, rule: 'path:tracker' };
  } catch (_) {}
  return null;
}
function create({app,session,ipcMain,BrowserWindow,Menu,clipboard,shell,webContents,dialog,nativeImage}) {
  const attached = new WeakSet(), children = new WeakMap(), guestPartitions = new WeakMap(), popupOwners = new WeakMap();
  const isWebsitePartition = p => p === PARTITION || /^deck-web-priv-[a-z0-9_-]+$/i.test(String(p || ''));
  const isGuest = wc => {
    try {
      if (!wc || wc.isDestroyed()) return false;
      if (wc.session === session.fromPartition(PARTITION)) return true;
      return isWebsitePartition(guestPartitions.get(wc));
    } catch (_) { return false; }
  };
  const owner = wc => { try { return wc.hostWebContents || popupOwners.get(wc) || null; } catch (_) { return null; } };
  const send = (wc, action, extra) => { try { const host = owner(wc); if (host && !host.isDestroyed()) host.send('website-event', Object.assign({guestId:wc.id,action},extra)); } catch (_) {} };
  const load = (wc, url) => { const u = httpUrl(url); if (u && !wc.isDestroyed()) wc.loadURL(u).catch(() => {}); };
  function popupOptions(wc) {
    const path = require('node:path');
    const parent = BrowserWindow.fromWebContents(owner(wc) || wc);
    const part = guestPartitions.get(wc) || PARTITION;
    return {width:1000,height:760,parent:parent || undefined,autoHideMenuBar:true,
      webPreferences:{partition:part,preload:path.join(__dirname,'..','preload-website.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}};
  }
  function watchChild(wc, child) {
    let windows = children.get(wc); if (!windows) { windows = new Set(); children.set(wc,windows); }
    windows.add(child); child.once('closed',() => windows.delete(child));
    const part = guestPartitions.get(wc) || PARTITION;
    guestPartitions.set(child.webContents, part);
    const host = owner(wc);
    if (host) popupOwners.set(child.webContents, host);
    attach(child.webContents);
    child.webContents.on('before-input-event', (event, input) => { beforeInput(event, input, child.webContents); });
    child.webContents.on('will-navigate',(event,url) => { if (!httpUrl(url) && url !== 'about:blank') event.preventDefault(); });
  }
  const cursorPoint = wc => {
    try {
      const { screen } = require('electron');
      const host = owner(wc) || wc;
      const win = BrowserWindow.fromWebContents(host);
      if (!win || win.isDestroyed()) return null;
      const p = screen.getCursorScreenPoint();
      const b = win.getContentBounds();
      if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return null;
      const z = (typeof host.getZoomFactor === 'function' ? host.getZoomFactor() : 1) || 1;
      return { x: Math.round((p.x - b.x) / z), y: Math.round((p.y - b.y) / z), absolute: true };
    } catch (_) { return null; }
  };
  function context(wc,p) {
    const link=httpUrl(p.linkURL);
    const videoTarget = (!link && !p.isEditable && p.mediaType === 'video') ? (httpUrl(p.srcURL) || httpUrl(wc.getURL())) : '';
    if ((link || videoTarget) && !p.isEditable && owner(wc)) {
      const pt = cursorPoint(wc);
      send(wc, 'link-ctx', {
        url: link || videoTarget,
        linkText: String(p.linkText || (videoTarget ? wc.getTitle() : '') || '').slice(0, 200),
        x: pt ? pt.x : p.x,
        y: pt ? pt.y : p.y,
        px: p.x,
        py: p.y,
        absolute: !!pt,
        mediaType: String(p.mediaType || ''),
        srcURL: httpUrl(p.srcURL)
      });
      return;
    }
    const items=[], add=(label,click,enabled=true) => items.push({label,click,enabled});
    if (p.isEditable) {
      (p.dictionarySuggestions || []).slice(0,5).forEach(word => add(word,() => wc.replaceMisspelling(word)));
      if ((p.dictionarySuggestions || []).length) items.push({type:'separator'});
      for (const [label,role,flag] of [['Undo','undo','canUndo'],['Redo','redo','canRedo'],['Cut','cut','canCut'],['Copy','copy','canCopy'],['Paste','paste','canPaste'],['Select all','selectAll','canSelectAll']]) items.push({label,role,enabled:!!p.editFlags?.[flag]});
    } else if (p.selectionText) add('Copy selected text',() => clipboard.writeText(p.selectionText));
    if (link) {
      add('Open link here',() => load(wc,link));
      add('Open in empty slot',() => send(wc,'empty-slot',{url:link}));
      add('Open in new slot',() => send(wc,'new-slot',{url:link}));
      add('Add link to Media queue',() => send(wc,'queue',{url:link}));
      add('Add link to Media library',() => send(wc,'library',{url:link}));
      add('Favorite link',() => send(wc,'favorite',{url:link}));
      add('Copy link',() => clipboard.writeText(link));
      add('Open link in browser',() => shell.openExternal(link).catch(() => {}));
    }
    if (p.mediaType === 'image') {
      add('Copy image',() => wc.copyImageAt(p.x,p.y));
      if (httpUrl(p.srcURL)) add('Save image…',() => wc.downloadURL(p.srcURL));
    }
    if (items.length) items.push({type:'separator'});
    const history=wc.navigationHistory || wc;
    add('Back',() => history.goBack(),history.canGoBack());
    add('Forward',() => history.goForward(),history.canGoForward());
    add('Reload',() => wc.reload());
    add('Find in page',() => send(wc,'find'));
    add('Screenshot and annotate…',() => send(wc,'capture'));
    add('Open page in browser',() => {const u=httpUrl(wc.getURL());if(u)shell.openExternal(u).catch(() => {});});
    Menu.buildFromTemplate(items).popup({window:BrowserWindow.fromWebContents(owner(wc) || wc) || undefined});
  }
  function attach(wc) {
    if (!isGuest(wc)) return false;
    wc.setWindowOpenHandler(details => {
      const u=httpUrl(details.url);
      // A real sign-in/script popup needs its opener and shared session.
      // Ordinary target=_blank links open in an empty/new slot (consistent with middle-click).
      if ((details.disposition === 'new-window' || /(?:^|,)(?:width|height|popup)=/i.test(details.features || '') || details.postBody) && (u || details.url === 'about:blank')) return {action:'allow',overrideBrowserWindowOptions:popupOptions(wc)};
      if (u) {
        if (owner(wc)) send(wc, 'empty-slot', { url: u });
        else load(wc, u);
      }
      return {action:'deny'};
    });
    if (attached.has(wc)) return true;
    attached.add(wc);
    wc.on('context-menu',(_event,p) => { try { context(wc,p); } catch (_) {} });
    wc.on('focus',() => send(wc,'focus'));
    wc.on('did-create-window',child => watchChild(wc,child));
    wc.once('destroyed',() => { try { shield.guestSlots.delete(wc.id); } catch (_) {} for (const child of children.get(wc) || []) { try { if (!child.isDestroyed()) child.close(); } catch (_) {} } });
    return true;
  }
  function beforeInput(event,input,wc) {
    if (!isGuest(wc)) return false;
    const host = owner(wc);
    const hasOwner = !!host;
    if (input.type !== 'keyDown') return true; // Shift and selection keys stay in the website.
    const key=String(input.key || '').toLowerCase(),ctrl=input.control || input.meta;
    // Forward explicit Deck escape hatches directly to the host renderer so they
    // never depend on deckEmbedFocus or trigger OS window accelerators (Ctrl+W/F11).
    if (hasOwner && ctrl && !input.alt && key === 'w') {
      event.preventDefault();
      send(wc, 'close-slot');
      return true;
    }
    if (hasOwner && !ctrl && !input.alt && key === 'f11') {
      event.preventDefault();
      send(wc, 'fullscreen-slot');
      return true;
    }
    if (hasOwner && (
      (ctrl && !input.alt && (key === 'k' || key === '/' || input.code === 'Slash')) ||
      (input.alt && !ctrl && /^[1-9]$/.test(key))
    )) {
      event.preventDefault();
      try {
        host.send('embed-key', { key: input.key, code: input.code || '', ctrl: !!input.control, meta: !!input.meta, alt: !!input.alt, shift: !!input.shift });
      } catch (_) {}
      return true;
    }
    const history=wc.navigationHistory || wc;
    let action=null;
    if (hasOwner && ctrl && !input.alt && key === 'l') action=() => send(wc,'address');
    else if (hasOwner && ctrl && !input.alt && key === 'f') action=() => send(wc,'find');
    else if (hasOwner && ctrl && !input.alt && key === 'd') action=() => send(wc,'favorite');
    else if ((ctrl && !input.alt && key === 'r') || key === 'f5') action=() => input.shift?wc.reloadIgnoringCache():wc.reload();
    else if(ctrl && !input.alt && key==='p')action=()=>wc.print({silent:false,printBackground:true});
    else if (input.alt && !ctrl && ['arrowleft','arrowright','left','right'].includes(key)) action=() => { if (key.endsWith('left') && history.canGoBack()) history.goBack(); else if (key.endsWith('right') && history.canGoForward()) history.goForward(); };
    else if (ctrl && !input.alt && ['+','=','-','0'].includes(key)) action=() => { const factor=key === '0' ? 1 : Math.max(0.5,Math.min(3,wc.getZoomFactor()+(key === '-' ? -0.1 : 0.1))); wc.setZoomFactor(factor);if (hasOwner) send(wc,'zoom',{factor}); };
    if (action) { event.preventDefault();action(); }
    return true;
  }
  ipcMain.handle('website-command',async(event,p) => {
    const wc=p && webContents.fromId(Number(p.guestId));
    if (!isGuest(wc) || owner(wc) !== event.sender) return {ok:false,error:'Website is no longer open.'};
    try {
      if (p.action === 'zoom') { const factor=Math.max(0.5,Math.min(3,Number(p.factor) || 1));wc.setZoomFactor(factor);send(wc,'zoom',{factor}); }
      else if(p.action==='capture'){return {ok:true,image:(await wc.capturePage()).toDataURL()};}
      else if(p.action==='capture-element'){
        let cancelNav = null;
        const navAbort = new Promise(resolve => {
          cancelNav = () => resolve(null);
          wc.once('did-navigate', cancelNav);
          wc.once('destroyed', cancelNav);
        });
        const pickPromise = wc.executeJavaScript(`new Promise(resolve=>{
          const box=document.createElement('div');box.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #1a73e8;background:#1a73e822';document.documentElement.append(box);
          const done=value=>{clearTimeout(timer);box.remove();document.removeEventListener('pointermove',move,true);document.removeEventListener('click',pick,true);document.removeEventListener('keydown',key,true);window.removeEventListener('pagehide',abort);resolve(value);};
          const abort=()=>done(null);
          const bounds=e=>{const r=e.target.getBoundingClientRect();return {x:Math.max(0,r.x),y:Math.max(0,r.y),width:Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.x)),height:Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.y))};};
          const move=e=>{const r=bounds(e);Object.assign(box.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});};
          const pick=e=>{e.preventDefault();e.stopImmediatePropagation();done(bounds(e));};const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();done(null);}};const timer=setTimeout(()=>done(null),20000);
          document.addEventListener('pointermove',move,true);document.addEventListener('click',pick,true);document.addEventListener('keydown',key,true);window.addEventListener('pagehide',abort);
        })`).catch(() => null);
        const rect = await Promise.race([pickPromise, navAbort]);
        try { if (cancelNav && !wc.isDestroyed()) { wc.removeListener('did-navigate', cancelNav); wc.removeListener('destroyed', cancelNav); } } catch (_) {}
        if(!rect||wc.isDestroyed())return {ok:false,cancelled:true};
        const zoom=wc.getZoomFactor() || 1;
        for(const key of ['x','y','width','height'])rect[key]=Math.round((Number(rect[key])||0)*zoom);
        if(rect.width<1||rect.height<1||rect.x<0||rect.y<0||rect.width>20000||rect.height>20000)return {ok:false};
        return {ok:true,image:(await wc.capturePage(rect)).toDataURL()};
      }
      else if(p.action==='copy-image'){
        const x=Math.round(Number(p.x)||0), y=Math.round(Number(p.y)||0);
        wc.copyImageAt(x,y);
      }
      else if(p.action==='save-image'){
        const u=httpUrl(p.url);
        if(!u)return {ok:false,error:'Invalid image address.'};
        wc.downloadURL(u);
      }
      else if(p.action==='save-capture'){
        if(typeof p.image!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.image)||p.image.length>40000000)return {ok:false,error:'Invalid screenshot.'};
        const image=nativeImage.createFromDataURL(p.image);if(image.isEmpty())return {ok:false,error:'Empty screenshot.'};
        const result=await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender),{title:'Save screenshot',defaultPath:'Deck-screenshot.png',filters:[{name:'PNG image',extensions:['png']}]});
        if(result.canceled)return {ok:false,cancelled:true};
        await require('node:fs/promises').writeFile(result.filePath,image.toPNG());return {ok:true};
      }
      else if(p.action==='print'){wc.print({silent:false,printBackground:true});}
      else if(p.action==='save-page'){
        const path = require('node:path');
        const dlDir = app && typeof app.getPath === 'function' ? app.getPath('downloads') : '';
        const base = (String(wc.getTitle() || 'page').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'page').slice(0, 80) + '.html';
        const res = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), { title: 'Save page', defaultPath: dlDir ? path.join(dlDir, base) : base, filters: [{ name: 'Webpage (HTML)', extensions: ['html', 'htm'] }] });
        if (res.canceled || !res.filePath) return { ok: false, cancelled: true };
        await wc.savePage(res.filePath, 'HTMLComplete');
        return { ok: true, filePath: res.filePath };
      }
      else if(p.action==='clear-site-data'){
        const u = httpUrl(wc.getURL());
        if (!u) return { ok: false, error: 'No site loaded.' };
        const origin = new URL(u).origin;
        await wc.session.clearStorageData({ origin });
        wc.reloadIgnoringCache();
        return { ok: true, origin };
      }
      else if(p.action==='view-source'){
        const u = httpUrl(wc.getURL());
        if (!u) return { ok: false, error: 'No page loaded.' };
        const win = new BrowserWindow(popupOptions(wc));
        watchChild(wc, win);
        win.setTitle('Source — ' + u);
        win.loadURL('view-source:' + u).catch(() => {});
        return { ok: true };
      }
      else if(p.action==='devtools'){wc.openDevTools({mode:'detach'});}
      else if(p.action==='reload-clean'){wc.reloadIgnoringCache();}
      else if (p.action === 'verify') {
        const url=httpUrl(wc.getURL()); if (!url) return {ok:false};
        const win=new BrowserWindow(popupOptions(wc));watchChild(wc,win);
        win.setTitle('Website verification');win.loadURL(url).catch(() => {});
        win.once('closed',() => { if (!wc.isDestroyed() && wc.getURL() === url) wc.reload(); });
      } else return {ok:false,error:'Unknown website command.'};
      return {ok:true};
    } catch (_) { return {ok:false,error:'Website is no longer ready.'}; }
  });
  // ——— Per-site ad & tracker blocking (separate from stream-ad muting) ———
  const shield = {
    enabled: true,
    slotEnabled: {},          // slotIndex -> boolean
    guestSlots: new Map(),    // webContentsId -> slotIndex
    allowlist: new Set(),     // normalized hostnames
    stats: new Map(),         // slotIndex -> { blockedCount, adsBlocked, trackersBlocked, allowedByList, recent: [] }
    breakage: []              // recent breakage reports
  };
  const slotStat = (slot) => {
    const k = Number.isInteger(slot) ? slot : -1;
    let st = shield.stats.get(k);
    if (!st) { st = { blockedCount: 0, adsBlocked: 0, trackersBlocked: 0, allowedByList: 0, recent: [] }; shield.stats.set(k, st); }
    return st;
  };
  function evaluateShieldRequest({ url, pageUrl, slot, resourceType }) {
    const hit = classifyAdTracker(url, pageUrl);
    const pageHost = normalizeHost(pageUrl);
    if (!hit) return { blocked: false, reason: 'clean', pageHost };
    const slotOn = (Number.isInteger(slot) && Object.prototype.hasOwnProperty.call(shield.slotEnabled, slot))
      ? !!shield.slotEnabled[slot]
      : !!shield.enabled;
    if (!slotOn) return { blocked: false, reason: 'slot-disabled', pageHost, match: hit };
    if (pageHost && (shield.allowlist.has(pageHost) || [...shield.allowlist].some(d => hostMatchesDomain(pageHost, d)))) {
      if (Number.isInteger(slot) && slot >= 0) { const st = slotStat(slot); st.allowedByList++; }
      return { blocked: false, reason: 'allowlisted', pageHost, match: hit };
    }
    if (!Number.isInteger(slot) || slot < 0) {
      return { blocked: true, reason: hit.rule, pageHost, match: hit };
    }
    const st = slotStat(slot);
    st.blockedCount++;
    if (hit.category === 'ad') st.adsBlocked++; else st.trackersBlocked++;
    st.recent.unshift({ url: String(url || '').slice(0, 260), domain: hit.domain, host: hit.host, category: hit.category, rule: hit.rule, type: resourceType || 'other', pageHost, ts: Date.now() });
    if (st.recent.length > 80) st.recent.length = 80;
    return { blocked: true, reason: hit.rule, pageHost, match: hit, stats: { blockedCount: st.blockedCount, adsBlocked: st.adsBlocked, trackersBlocked: st.trackersBlocked } };
  }
  function installSessionDownloads(ses) {
    try {
      if (!ses || ses.__deckDownloadsInstalled) return;
      ses.__deckDownloadsInstalled = true;
      ses.on('will-download', (_event, item, wc) => {
        try {
          const filename = String(item.getFilename() || 'download').replace(/[\\/:*?"<>|]+/g, '_') || 'download';
          const path = require('node:path');
          const dlDir = app && typeof app.getPath === 'function' ? app.getPath('downloads') : '';
          const defaultPath = dlDir ? path.join(dlDir, filename) : filename;
          // Configure Electron's native Save dialog synchronously inside will-download
          // instead of racing a second async dialog.showSaveDialog() against Chromium's prompt.
          if (typeof item.setSaveDialogOptions === 'function') {
            item.setSaveDialogOptions({ title: 'Save file', defaultPath });
          } else {
            item.setSavePath(defaultPath);
          }
          if (wc && !wc.isDestroyed()) send(wc, 'download', { state: 'started', filename });
          item.once('done', (_e, state) => {
            const saved = state === 'completed' ? item.getSavePath() : '';
            if (wc && !wc.isDestroyed()) send(wc, 'download', { state, filename: saved ? path.basename(saved) : filename, savePath: saved });
          });
        } catch (_) {}
      });
    } catch (_) {}
  }
  function installWebRequestShield(targetSes) {
    try {
      const ses = targetSes || session.fromPartition(PARTITION);
      installSessionDownloads(ses);
      if (!ses || !ses.webRequest || ses.__deckShieldInstalled) return;
      ses.__deckShieldInstalled = true;
      const syncFrames = require('./sync-frames');
      syncFrames.addBeforeRequestHook(ses, (details) => {
        try {
          if (details.resourceType === 'mainFrame') return null;
          const wcId = details.webContentsId;
          const wc = wcId ? webContents.fromId(wcId) : null;
          const slot = shield.guestSlots.has(wcId) ? shield.guestSlots.get(wcId) : -1;
          const pageUrl = (wc && !wc.isDestroyed() ? wc.getURL() : '') || details.referrer || '';
          const res = evaluateShieldRequest({ url: details.url, pageUrl, slot, resourceType: details.resourceType });
          if (res.blocked) {
            if (wc && !wc.isDestroyed()) send(wc, 'shield-blocked', { slot, stats: res.stats, item: { domain: res.match.domain, category: res.match.category, pageHost: res.pageHost } });
            return { cancel: true };
          }
        } catch (_) {}
        return null;
      });
    } catch (_) {}
  }
  if (app && typeof app.whenReady === 'function') app.whenReady().then(installWebRequestShield).catch(() => {});
  else installWebRequestShield();
  ipcMain.handle('website-adblock', (event, p = {}) => {
    try {
      const snd = event && event.sender;
      if (!snd || isGuest(snd) || (typeof snd.getType === 'function' && snd.getType() === 'webview')) {
        return { ok: false, error: 'Unauthorized sender.' };
      }
      const act = String(p.action || 'status');
      if (act === 'bind-guest' && Number.isInteger(Number(p.guestId)) && Number.isInteger(Number(p.slot))) {
        shield.guestSlots.set(Number(p.guestId), Number(p.slot));
      } else if (act === 'set-global') {
        shield.enabled = p.enabled !== false;
      } else if (act === 'set-slot' && Number.isInteger(Number(p.slot))) {
        shield.slotEnabled[Number(p.slot)] = p.enabled !== false;
      } else if (act === 'allowlist-add') {
        const h = normalizeHost(p.host || p.url);
        if (h) shield.allowlist.add(h);
      } else if (act === 'allowlist-remove') {
        const h = normalizeHost(p.host || p.url);
        if (h) shield.allowlist.delete(h);
      } else if (act === 'allowlist-set' && Array.isArray(p.hosts)) {
        shield.allowlist.clear();
        p.hosts.map(normalizeHost).filter(Boolean).forEach(h => shield.allowlist.add(h));
      } else if (act === 'clear-stats') {
        if (Number.isInteger(Number(p.slot))) shield.stats.delete(Number(p.slot));
        else shield.stats.clear();
      } else if (act === 'test-request') {
        const res = evaluateShieldRequest({ url: p.url, pageUrl: p.pageUrl, slot: Number.isInteger(Number(p.slot)) ? Number(p.slot) : 0, resourceType: p.resourceType || 'script' });
        return { ok: true, result: res };
      } else if (act === 'report-breakage') {
        const slot = Number.isInteger(Number(p.slot)) ? Number(p.slot) : 0;
        const host = normalizeHost(p.host || p.url);
        const st = slotStat(slot);
        const domains = Array.from(new Set(st.recent.filter(r => !host || r.pageHost === host).map(r => r.domain))).slice(0, 20);
        const entry = {
          id: 'brk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          ts: Date.now(),
          slot,
          url: String(p.url || '').slice(0, 300),
          host,
          symptom: String(p.symptom || 'layout-or-media').slice(0, 80),
          note: String(p.note || '').slice(0, 300),
          blockedCount: st.blockedCount,
          blockedDomains: domains,
          autoAllowlisted: !!p.autoAllowlist
        };
        if (p.autoAllowlist && host) shield.allowlist.add(host);
        shield.breakage.unshift(entry);
        if (shield.breakage.length > 50) shield.breakage.length = 50;
        return { ok: true, report: entry, allowlist: Array.from(shield.allowlist) };
      }
      const slot = Number.isInteger(Number(p.slot)) ? Number(p.slot) : 0;
      const st = slotStat(slot);
      return {
        ok: true,
        enabled: shield.enabled,
        slotEnabled: Object.assign({}, shield.slotEnabled),
        allowlist: Array.from(shield.allowlist),
        stats: { blockedCount: st.blockedCount, adsBlocked: st.adsBlocked, trackersBlocked: st.trackersBlocked, allowedByList: st.allowedByList, recent: st.recent.slice(0, 40) },
        breakage: shield.breakage.slice(0, 25)
      };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err).slice(0, 160) };
    }
  });

  app.on('web-contents-created',(_event,wc) => {
    wc.on('will-attach-webview',(_event,prefs,params) => {
      if (!isWebsitePartition(params.partition)) return;
      prefs.preload=require('node:path').join(__dirname,'../preload-website.js');
      prefs.nodeIntegration=false;prefs.contextIsolation=true;prefs.sandbox=true;
      try { installWebRequestShield(session.fromPartition(params.partition)); } catch (_) {}
    });
    wc.on('did-attach-webview',(_event,guest) => {
      try {
        const part = guest && guest.session === session.fromPartition(PARTITION) ? PARTITION : (guest && guest.getWebPreferences?.().partition) || '';
        if (isWebsitePartition(part)) {
          guestPartitions.set(guest, part);
          installWebRequestShield(guest.session);
          attach(guest);
        }
      } catch (_) {}
    });
    try { attach(wc); } catch (_) {}
  });
  return {isGuest,attach,beforeInput,evaluateShieldRequest,isWebsitePartition};
}
module.exports={create,PARTITION,httpUrl,normalizeHost,classifyAdTracker};
