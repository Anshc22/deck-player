'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const U = require('./torrent-utils');
const S = require('./torrent-sources');
const A = require('./torrent-add');
const Q = require('./torrent-quality');
const DEFAULT_CATEGORIES = { movies: 'Movies', tv: 'TV', anime: 'Anime', music: 'Music', software: 'Software', books: 'Books', other: 'Deck' };
// Match a preview file selection against the client's file list. Same
// infohash ⇒ same order: match by index; otherwise fall back to basename
// matching. Returns { skip: [id...] } or null when unmappable.
function matchSelection(files, { selected, names, total }) {
  const selSet = new Set(selected), ids = files.map((f, i) => String(f.index ?? i));
  if ((names.length === files.length && names.length) || (total && files.length === total)) {
    return { skip: ids.filter((_, i) => !selSet.has(i)) };
  }
  if (names.length) {
    const base = s => String(s || '').replace(/\\/g, '/').split('/').pop().toLowerCase();
    const pools = new Map();
    files.forEach((f, i) => { const key = base(f.name); if (!pools.has(key)) pools.set(key, []); pools.get(key).push(ids[i]); });
    const keep = new Set(); let matched = 0;
    names.forEach((name, pi) => { const pool = pools.get(base(name)), id = pool && pool.shift(); if (id !== undefined && selSet.has(pi)) { keep.add(id); matched++; } });
    if (matched === selSet.size && matched) return { skip: ids.filter(id => !keep.has(id)) };
  }
  return null;
}
function create({ electron, places, origin, getMain, trackChild, icon, rootDir, onWindow, trayTip: setTray, desktopNotify }) {
  const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, session, clipboard, net } = electron;
  const settingsFile = () => path.join(app.getPath('userData'), 'deck-torrent-settings.json');
  let settings = null, win = null, siteWindow = null, helperWin = null, sourceCatalog = [], availableCatalog = [], version = 5;
  // Shared theme hub state (pushed by main on every Settings theme change).
  // The Torrent Browser has only a dark/light palette, so it follows the
  // RESOLVED light flag; chrome-level windows (site/verify, helper) follow the
  // background only. Null until the first broadcast → dark default.
  let pushedTheme = null;
  const themeBg = () => (pushedTheme && pushedTheme.palette && pushedTheme.palette.bg) || ((pushedTheme && pushedTheme.light) ? '#f4f2ec' : '#12151a');
  function pushTheme(t) {
    // The palette (resolved theme colours, validated by main) lets the window
    // match the exact Settings theme rather than a generic dark/light pair.
    pushedTheme = (t && typeof t === 'object') ? { theme: String(t.theme || 'default').slice(0, 60), light: !!t.light, ...(t.palette && typeof t.palette === 'object' ? { palette: { ...t.palette } } : {}) } : null;
    try { if (win && !win.isDestroyed()) { win.webContents.send('torrent-update', { theme: pushedTheme }); win.setBackgroundColor(themeBg()); } } catch (_) {}
    try { if (siteWindow && !siteWindow.isDestroyed()) siteWindow.setBackgroundColor(themeBg()); } catch (_) {}
    try { if (helperWin && !helperWin.isDestroyed()) helperWin.setBackgroundColor(themeBg()); } catch (_) {}
  }
  const secrets = {}, jobs = new Map(), records = new Map(), cache = new Map(), pendingAdds = new Map();
  const history = require('./torrent-history').create({ file: () => path.join(app.getPath('userData'), 'deck-torrent-history.json'), onError: message => notify({ message }) });
  const fileHistory = require('./torrent-file-history').create({ file: () => path.join(app.getPath('userData'), 'deck-torrent-file-history.json'), onError: message => notify({ message }) });
  const fileReads = new Map(), fileMonitorState = new Map(); let fileMonitorBusy = false, fileMonitorStopped = false;
  async function trackedFiles(hash, torrent, backend=frozenClient(), connection=planScope()) {
    const key = U.hashOf(hash); if (!key) throw new Error('Invalid torrent');
    const cacheKey=connection+'|'+key;if (fileReads.has(cacheKey)) return fileReads.get(cacheKey);
    const read = (async () => {
      const info = torrent || (await backend.qbit('torrents/info', { hashes: key })).find(t => [t.hash, t.infohash_v1, t.infohash_v2].map(U.hashOf).includes(key));
      const files = await backend.qbit('torrents/files', { hash: key });
      if (!fileMonitorStopped) fileHistory.observe(key, files, { checking: /^checking/i.test(info?.state || '') });
      return fileHistory.decorate(key, files);
    })();
    fileReads.set(cacheKey, read);
    try { return await read; } finally { if (fileReads.get(cacheKey) === read) fileReads.delete(cacheKey); }
  }
  async function monitorFileHistory(list) {
    if (fileMonitorBusy || fileMonitorStopped) return;
    const live = new Set(list.map(t => U.hashOf(t.hash)));
    for (const h of fileMonitorState.keys()) if (!live.has(h)) fileMonitorState.delete(h);
    const queue = list.filter(t => {
      if (/metaDL$/i.test(t.state) || (!isDeckTorrent(t) && !fileHistory.has(t.hash))) return false;
      const previous = fileMonitorState.get(U.hashOf(t.hash));
      return !(previous?.complete && Number(t.progress) >= 1 && previous.added === t.added_on) && (!previous || Date.now() - previous.at >= 10000);
    });
    if (!queue.length) return;
    fileMonitorBusy = true;
    const sharedBackend = frozenClient();
    const sharedScope = planScope();
    const worker = async () => {
      while (queue.length && !fileMonitorStopped && config().qbitConnected) {
        const t = queue.shift();
        try { await trackedFiles(t.hash, t, sharedBackend, sharedScope); fileMonitorState.set(U.hashOf(t.hash), { at: Date.now(), added: t.added_on, complete: Number(t.progress) >= 1 }); } catch (_) {}
      }
    };
    try { await Promise.all(Array.from({ length: Math.min(2, queue.length) }, worker)); } finally { fileMonitorBusy = false; }
  }
  const library = require('./torrent-library').create({ file: () => path.join(app.getPath('userData'), 'deck-torrent-library.json'), onError: message => notify({ message }) });
  let secretsLoaded = false;
  // safeStorage throws before the app is ready, and create() runs during
  // startup, so decrypting here used to drop the saved credentials and mark
  // the connection lost. Load them at the first use once the app is ready.
  function loadSecrets() {
    if (secretsLoaded || !app.isReady()) return;
    secretsLoaded = true;
    for (const key of ['password', 'jackettKey']) {
      try { secrets[key] = settings[key] ? safeStorage.decryptString(Buffer.from(settings[key], 'base64')) : ''; } catch (_) { secrets[key] = ''; settings[key === 'password' ? 'qbitConnected' : 'jackettConnected'] = false; }
    }
  }
  function config() {
    if (settings) { loadSecrets(); return settings; }
    const defaults = { qbitUrl: 'http://127.0.0.1:8080', username: 'admin', jackettUrl: 'http://127.0.0.1:9117', savePath: '', enabled: S.BUILTIN.filter(s => s.enabled).map(s => s.id), qbitConnected: false, jackettConnected: false, autoCategory: false, categoryMap: { ...DEFAULT_CATEGORIES }, autoTags: true, pauseWhilePlaying: false, notifySearch: true };
    try { settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile())) }; } catch (_) { settings = defaults; }
    settings.categoryMap = { ...DEFAULT_CATEGORIES, ...(settings.categoryMap && typeof settings.categoryMap === 'object' ? settings.categoryMap : {}) };
    loadSecrets();
    if (!Array.isArray(settings.enabled)) settings.enabled = defaults.enabled;
    version = Number(settings.qbitMajor) || 5;
    return settings;
  }
  function save() { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(config(), null, 2)); }
  function secret(key) { config(); return secrets[key] || ''; }
  async function setConfig(p) {
    const c = config(); const next = { ...c };
    if ('qbitUrl' in p) next.qbitUrl = U.localURL(p.qbitUrl);
    if ('jackettUrl' in p) next.jackettUrl = U.localURL(p.jackettUrl);
    if ('username' in p) next.username = String(p.username).slice(0, 100);
    if ('savePath' in p) next.savePath = String(p.savePath || '').slice(0, 1000);
    if ('enabled' in p) { if (!Array.isArray(p.enabled) || p.enabled.length > 1000) throw new Error('Invalid source selection'); next.enabled = [...new Set(p.enabled.filter(s => /^[a-z\d:_-]{1,100}$/i.test(s)))]; }
    for (const key of ['password', 'jackettKey']) if (Object.prototype.hasOwnProperty.call(p, key)) {
      const value = String(p[key] || ''); if (value.length > 2000) throw new Error('Credential is too long');
      if (value && !safeStorage.isEncryptionAvailable()) throw new Error('Windows credential encryption is unavailable. Your password was not saved.');
      next[key] = value ? safeStorage.encryptString(value).toString('base64') : '';
    }
    if (p.helperManaged !== undefined) next.helperManaged = !!p.helperManaged;
    for (const key of ['autoCategory', 'autoTags', 'pauseWhilePlaying', 'notifySearch']) if (key in p) next[key] = !!p[key];
    if ('watchReconnect' in p) next.watchReconnect = p.watchReconnect !== false;
    if ('categoryMap' in p) {
      if (!p.categoryMap || typeof p.categoryMap !== 'object') throw new Error('Invalid category mapping');
      next.categoryMap = { ...DEFAULT_CATEGORIES };
      for (const type of Object.keys(DEFAULT_CATEGORIES)) if (type in p.categoryMap) next.categoryMap[type] = category(p.categoryMap[type]) || DEFAULT_CATEGORIES[type];
    }
    if (next.qbitUrl !== c.qbitUrl || next.username !== c.username || 'password' in p) { next.qbitConnected = false; client.reset(); }
    if (next.jackettUrl !== c.jackettUrl || 'jackettKey' in p) next.jackettConnected = false;
    settings = next;
    for (const key of ['password', 'jackettKey']) if (Object.prototype.hasOwnProperty.call(p, key)) secrets[key] = String(p[key] || '');
    save(); if ('pauseWhilePlaying' in p) automation.schedule(); return publicConfig();
  }
  // Bounded recursive size so one huge folder can't stall the UI.
  function dirSize(root) {
    let total = 0, seen = 0;
    const walk = (dir, depth) => {
      if (depth > 4 || seen > 2000) return;
      let names = [];
      try { names = fs.readdirSync(dir).slice(0, 500); } catch (_) { return; }
      for (const n of names) {
        if (seen++ > 2000) return;
        try { const st = fs.statSync(path.join(dir, n)); if (st.isDirectory()) walk(path.join(dir, n), depth + 1); else total += st.size; } catch (_) {}
      }
    };
    walk(root, 0); return total;
  }
  // qBittorrent category names: printable, no leading/trailing slashes, no "..".
  function category(value) {
    const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    return name && !/[\x00-\x1f\\]|^\/|\/$|\.\./.test(name) ? name : '';
  }
  function tagName(value) { return String(value || '').replace(/[,\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); }
  // A torrent belongs to Deck when Deck added it: the Deck tag, or the original Deck category.
  const isDeckTorrent = t => t.category === 'Deck' || String(t.tags || '').split(',').some(tag => tag.trim() === 'Deck');
  const client = require('./torrent-client').create({ config, secret, webCookies: url => session.fromPartition('persist:deck-search-helper').cookies.get({ url }) });
  function publicConfig() { const c = config(); return { qbitUrl: c.qbitUrl, username: c.username, jackettUrl: c.jackettUrl, savePath: c.savePath, enabled: c.enabled, qbitConnected: c.qbitConnected, jackettConnected: c.jackettConnected, hasPassword: !!secret('password'), hasJackettKey: !!secret('jackettKey'), helperManaged: !!c.helperManaged, autoCategory: !!c.autoCategory, categoryMap: { ...c.categoryMap }, autoTags: !!c.autoTags, pauseWhilePlaying: !!c.pauseWhilePlaying, notifySearch: c.notifySearch !== false, watchReconnect: c.watchReconnect !== false, theme: pushedTheme }; }
  function notify(data) { try { if (win && !win.isDestroyed()) win.webContents.send('torrent-update', data); } catch (_) {} }
  const helper = require('./torrent-helper').create({ root: () => app.getPath('userData'), setConnection: setConfig, notify: state => notify({ helper: state }) });
  const health = require('./torrent-health').create({ file: () => path.join(app.getPath('userData'), 'deck-torrent-source-health.json') });
  // Desktop toast for events that finish while the Torrent Browser is closed or in the background.
  async function toast(title, body, onClick) {
    try {
      const openNotice = () => { try { onClick ? onClick() : open(); } catch (_) {} };
      if (desktopNotify) return await desktopNotify({ title, body: String(body || '').slice(0, 240), icon: icon() }, openNotice);
      if (!electron.Notification || !electron.Notification.isSupported()) return;
      const n = new electron.Notification({ title, body: String(body || '').slice(0, 240), icon: icon() });
      n.on('click', openNotice);
      n.show();
    } catch (_) {}
  }
  const windowActive = () => !!(win && !win.isDestroyed() && win.isVisible() && win.isFocused());
  async function isDeckPlaying() {
    const main = getMain(); if (!main || main.isDestroyed()) return false;
    try { if (await main.webContents.executeJavaScript('!!(window.__deck25 && window.__deck25.anyPlaying && window.__deck25.anyPlaying())', true)) return true; } catch (_) {}
    try {
      // Embedded players that report no position still make sound.
      return main.webContents.isCurrentlyAudible() || electron.webContents.getAllWebContents().some(wc => !wc.isDestroyed() && wc.hostWebContents === main.webContents && wc.isCurrentlyAudible());
    } catch (_) { return false; }
  }
  const automation = require('./torrent-automation').create({
    file: () => path.join(app.getPath('userData'), 'deck-torrent-automation.json'), client, config,
    isConnected: () => !!config().qbitConnected, isDeckTorrent, isPlaying: isDeckPlaying, version: () => version,
    send: (cmd, focus) => { const main = getMain(); if (!main || main.isDestroyed()) return; main.webContents.send('deck-remote-cmd', cmd); if (focus) { if (main.isMinimized()) main.restore(); main.show(); main.focus(); } },
    notify: data => { notify(data); if (data.message && !windowActive() && !data.refresh) toast('Deck Torrents', data.message, () => { const main = getMain(); if (main && !main.isDestroyed()) { main.show(); main.focus(); } }); },
    onComplete: ({ hash }) => warmThumbs(hash),
  });
  const DW=require('./download-workflows'),DD=require('./download-duplicates'),duplicateIndex=DD.create();
  const planFile=()=>path.join(app.getPath('userData'),'deck-download-watch-plans.json');
  const planScope=()=>crypto.createHash('sha256').update(config().qbitUrl+'|'+config().username).digest('hex');
  function planReadAll(){try{return JSON.parse(fs.readFileSync(planFile(),'utf8'));}catch(error){if(error.code!=='ENOENT')throw Error('Watch plans could not be read. Restore the profile backup before editing.');return {scopes:{}};}}
  function frozenClient(){const settings={...config()},password=secret('password');return require('./torrent-client').create({config:()=>settings,secret:()=>password});}
  const priorities=DW.create({client,scope:planScope,getClient:frozenClient,read:(connection=planScope())=>planReadAll().scopes?.[connection]||{plans:{}},save:async(state,connection=planScope())=>{const all=planReadAll();all.scopes||={};all.scopes[connection]=state;fs.writeFileSync(planFile()+'.tmp',JSON.stringify(all),{encoding:'utf8',flush:true});fs.renameSync(planFile()+'.tmp',planFile());}});
  const stream = require('./torrent-stream').create({ client, locate: resolveFile,priorities,scope:planScope,getClient:frozenClient });

  // Background thumbnail warming: when a Deck torrent completes, proactively
  // render a few content previews into the shared thumbnail cache so Downloads
  // rows and the Files view open instantly.
  async function warmThumbs(hash) {
    try {
      const items = await client.qbit('torrents/info', { hashes: hash });
      const t = items[0]; if (!t) return;
      const base = path.resolve(t.save_path || '');
      const files = await client.qbit('torrents/files', { hash });
      const LM = require('./local-media');
      let videos = 0, images = 0;
      for (const [i, f] of files.entries()) {
        if (videos >= 2 && images >= 3) break;
        const index = f.index ?? i, name = String(f.name || '');
        if (Number(f.priority) === 0 || !(f.progress >= 1) || /(?:^|[/\\])\.\.(?:[/\\]|$)|^(?:[/\\]|[a-z]:)/i.test(name)) continue;
        const full = path.resolve(base, name);
        if (!isInsideRoot(base, full) || !fs.existsSync(full)) continue;
        const isVideo = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp)$/i.test(full);
        const isImage = /\.(png|jpe?g|gif|webp|bmp)$/i.test(full) && fs.statSync(full).size <= 12 * 1024 * 1024;
        if (isVideo && videos < 2) { videos++; LM.probeDurationCached(full).then(() => LM.makeFrame(full, path.join(app.getPath('userData'), 'torrent-thumbnails'), electron.nativeImage, 0, 0)).catch(() => {}); }
        else if (isImage && images < 3) { images++; try { LM.makeThumb(full, path.join(app.getPath('userData'), 'torrent-thumbnails'), electron.nativeImage); } catch (_) {} }
      }
    } catch (_) {}
  }
  // qBittorrent reconnect watcher: after a live session drops, retry with
  // backoff and say when the client is back (or restarted).
  let watchTimer = null, watchDelay = 5000, lossAt = 0, lastVersion = '';
  function scheduleWatch() { if (!watchTimer && !fileMonitorStopped) { watchTimer = setTimeout(watchTick, watchDelay); watchTimer.unref?.(); } }
  function noteLoss() { if (config().qbitConnected || config().watchReconnect === false) return; if (!lossAt) lossAt = Date.now(); scheduleWatch(); }
  async function watchTick() {
    watchTimer = null;
    if (fileMonitorStopped || config().qbitConnected || !lossAt || config().watchReconnect === false) return;
    try {
      const r = await connect('qbit'); lossAt = 0; watchDelay = 5000;
      const restarted = lastVersion && r.version !== lastVersion; lastVersion = r.version;
      notify({ message: restarted ? 'qBittorrent restarted and reconnected.' : 'qBittorrent reconnected.', refresh: true });
      toast('Deck Torrents', restarted ? 'qBittorrent restarted and reconnected.' : 'qBittorrent reconnected.');
    } catch (_) { watchDelay = Math.min(watchDelay * 2, 60000); scheduleWatch(); }
  }
  // Tray tooltip mirrors live torrent throughput while downloads are active.
  let trayActive = false, trayBusy = false, trayFailCount = 0;
  const trayTimer = setInterval(() => {
    if (fileMonitorStopped || trayBusy) return;
    if (!config().qbitConnected) { if (trayActive) { trayActive = false; try { setTray('Deck'); } catch (_) {} } return; }
    trayBusy = true;
    client.qbit('torrents/info').then(list => {
      trayFailCount = 0;
      history.observe(list); monitorFileHistory(list).catch(() => {});
      if (!setTray) return;
      const dl = list.reduce((a, t) => a + (t.dlspeed || 0), 0), up = list.reduce((a, t) => a + (t.upspeed || 0), 0);
      const fmt = n => { let p = 0; while (n >= 1024 && p < 4) { n /= 1024; p++; } return (p ? n.toFixed(1) : Math.round(n)) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][p] + '/s'; };
      if (dl > 0 || up > 0) { trayActive = true; try { setTray('Deck Torrents · ↓ ' + fmt(dl) + ' ↑ ' + fmt(up)); } catch (_) {} }
      else if (trayActive) { trayActive = false; try { setTray('Deck'); } catch (_) {} }
    }).catch((err) => {
      trayFailCount++;
      if ((err && (err.status === 401 || err.status === 403)) || trayFailCount >= 3) {
        if (trayActive) { trayActive = false; try { setTray('Deck'); } catch (_) {} }
        config().qbitConnected = false; save(); client.reset();
        noteLoss();
      }
    }).finally(() => { trayBusy = false; });
  }, 10000);
  trayTimer.unref?.();
  let sitesReady = false;
  const siteSession = () => {
    const ses = session.fromPartition('persist:deck-torrent-sites');
    if (!sitesReady) {
      sitesReady = true;
      ses.setUserAgent(ses.getUserAgent().replace(/\s(?:Electron|Deck|deck-player)\/[^\s]+/g, ''));
      ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
      ses.setPermissionCheckHandler(() => false);
      ses.on('will-download', (event, item, contents) => {
        event.preventDefault();
        if (!siteWindow || siteWindow.isDestroyed() || contents !== siteWindow.webContents) return;
        const url = item.getURL(), name = item.getFilename();
        if (!/\.torrent$/i.test(name) && item.getMimeType() !== 'application/x-bittorrent') { notify({ message: 'Only torrent files can be added from a site window.' }); return; }
        reviewSiteDownload(url, name);
      });
    }
    return ses;
  };
  const siteFetch = (url, options = {}) => {
    const ses = siteSession(), opts = { ...options, headers: { ...options.headers, 'User-Agent': ses.getUserAgent() } };
    return options.redirect === 'manual' ? require('./torrent-network').fetchSession(net, ses, url, opts) : ses.fetch(url, opts);
  };
  function qbitPath() {
    const candidates = [path.join(process.env.ProgramFiles || '', 'qBittorrent', 'qbittorrent.exe'), path.join(process.env['ProgramFiles(x86)'] || '', 'qBittorrent', 'qbittorrent.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'qBittorrent', 'qbittorrent.exe')];
    return candidates.find(p => fs.existsSync(p)) || '';
  }
  async function connect(which) {
    if (which === 'qbit') {
      try { const v = await client.qbit('app/version'); version = parseInt(String(v).replace(/^v/, ''), 10) || 5; lastVersion = String(v); config().qbitMajor = version; config().qbitConnected = true; save(); return { ok: true, version: String(v) }; }
      catch (e) { config().qbitConnected = false; save(); throw new Error('Could not connect to qBittorrent. Enable Web UI in Tools → Options → Web UI, then check the address and login. ' + U.errorText(e)); }
    }
    const sources = await client.catalog(false); availableCatalog = sources; config().jackettConnected = true; save();
    return { ok: true, sources: sources.length, publicSources: sources.filter(s => s.type === 'public').length };
  }
  async function sources(refresh = false) {
    if (config().helperManaged && secret('jackettKey') && helper.status().state !== 'ready' && refresh) { try { await helper.start(); await connect('jackett'); } catch (e) { notify({ message: U.errorText(e) }); } }
    const out = S.BUILTIN.map(s => ({ id: s.id, name: s.name, url: s.url, about: s.about, kind: 'builtin', type: 'public' }));
    if (config().qbitConnected) {
      try { const p = await client.qbit('search/plugins'); if (Array.isArray(p)) for (const x of p) if (x.enabled) out.push({ id: 'qbit:' + x.name, name: x.fullName || x.name, url: U.publicURL(x.url), kind: 'qbit', type: 'public' }); }
      catch (e) { notify({ message: 'qBittorrent search plugins are unavailable. Direct sources still work.' }); }
    }
    let helperOffline = null;
    if (config().jackettConnected) {
      try {
        const configured = await client.catalog(true); out.push(...configured);
        if (refresh || !availableCatalog.length) availableCatalog = await client.catalog(false);
        saveCatalog(configured, availableCatalog);
      } catch (e) {
        // Keep the helper's sources visible (and their selections intact) from the last good catalog.
        const saved = loadCatalog();
        if (saved) { out.push(...saved.configured.map(s => ({ ...s, offline: true }))); if (!availableCatalog.length) availableCatalog = saved.available; helperOffline = saved.at; }
        notify({ message: saved ? 'The search helper is offline. Showing its sources saved ' + new Date(saved.at).toLocaleString() + '; direct sources still work.' : 'The search helper is disconnected. Direct sources still work.' });
      }
    }
    sourceCatalog = out;
    return { ok: true, helperOffline, sources: out.map(s => ({ ...s, enabled: config().enabled.includes(s.id) })), catalog: availableCatalog.map(s => ({ ...s, enabled: config().enabled.includes(s.id) })) };
  }
  const catalogFile = () => path.join(app.getPath('userData'), 'deck-torrent-catalog.json');
  function saveCatalog(configured, available) {
    try { fs.writeFileSync(catalogFile() + '.tmp', JSON.stringify({ version: 1, at: Date.now(), configured, available })); fs.renameSync(catalogFile() + '.tmp', catalogFile()); } catch (_) {}
  }
  function loadCatalog() {
    try {
      const data = JSON.parse(fs.readFileSync(catalogFile(), 'utf8')), valid = s => s && /^jackett:[a-z\d_-]+$/i.test(s.id) && typeof s.name === 'string';
      const clean = list => (Array.isArray(list) ? list : []).filter(valid).slice(0, 2000).map(s => ({ id: s.id, name: s.name.slice(0, 120), type: String(s.type || '').slice(0, 20), configured: !!s.configured, url: U.publicURL(s.url), kind: 'jackett' }));
      return Number.isFinite(data.at) ? { at: data.at, configured: clean(data.configured), available: clean(data.available) } : null;
    } catch (_) { return null; }
  }
  function remember(result) { result.seen = Date.now(); records.set(result.id, result); if (records.size > 6000) records.delete(records.keys().next().value); return result; }
  function publish(job, items) {
    if (job.cancelled) return;
    for (const item of items) {
      const key = item.hash || item.download || item.detail;
      const old = job.items.get(key);
      if (old) {
        if (!old.sources.includes(item.source)) old.sources.push(item.source);
        if (!old.sourceIds.includes(item.sourceId)) old.sourceIds.push(item.sourceId);
        old.images = require('./torrent-images').urls([...(old.images || []), ...(item.images || [])]);
        if (!old.magnet && item.magnet) { old.magnet = item.magnet; old.download = item.download; }
        if ((item.seeds ?? -1) > (old.seeds ?? -1)) { old.seeds = item.seeds; old.leeches = item.leeches; }
      }
      else if (job.items.size < 2000) { const row = { ...item, sources: [item.source], sourceIds: [item.sourceId] }; job.items.set(key, row); remember(row); }
    }
  }
  async function qbitSearch(job, providers) {
    let id = null;
    try {
      const response = await client.qbit('search/start', { pattern: job.query, plugins: providers.map(s => s.id.slice(5)).join('|'), category: 'all' }, true); id = response.id;
      if (id === undefined) throw new Error('qBittorrent did not start the search. Check its Python/search plugin setup.');
      for (let i = 0; i < 90 && !job.cancelled; i++) {
        const data = await client.qbit('search/results', { id: String(id), limit: '1500' });
        const site = value => { try { return new URL(U.publicURL(value)).hostname; } catch (_) { return ''; } };
        const rows = (data.results || []).map(x => { const s = providers.find(p => site(p.url) && site(p.url) === site(x.siteUrl)) || { id: 'qbit:other', name: site(x.siteUrl) || 'qBittorrent', url: U.publicURL(x.siteUrl) }; return U.result({ title: x.fileName, download: x.fileUrl, detail: x.descrLink, size: x.fileSize, seeds: x.nbSeeders, leeches: x.nbLeechers }, s); }).filter(Boolean);
        publish(job, rows); if (data.status !== 'Running') break;
        await new Promise(r => setTimeout(r, 650));
      }
      for (const p of providers) { job.statuses[p.id] = { state: job.cancelled ? 'cancelled' : 'done' }; if (!job.cancelled) health.record(p.id, { ok: true, ms: Date.now() - job.created }); }
    } catch (e) { for (const p of providers) { job.statuses[p.id] = { state: 'error', error: U.errorText(e) }; health.record(p.id, { ok: false, ms: Date.now() - job.created, error: U.errorText(e) }); } }
    finally { if (id !== null && id !== undefined) { try { await client.qbit('search/stop', { id: String(id) }, true); } catch (_) {} try { await client.qbit('search/delete', { id: String(id) }, true); } catch (_) {} } }
  }
  async function searchStart(p) {
    const query = String(p.query || '').trim().slice(0, 200); if (query.length < 2) throw new Error('Enter at least two characters to search.');
    for (const job of jobs.values()) if (job.running) { job.cancelled = true; job.controller.abort(); }
    if (!sourceCatalog.length) await sources();
    const selected = Array.isArray(p.sources) ? p.sources : config().enabled;
    const providers = sourceCatalog.filter(s => selected.includes(s.id)); if (!providers.length) throw new Error('Choose at least one source.');
    const id = crypto.randomUUID(), job = { id, query, running: true, cancelled: false, items: new Map(), statuses: {}, controller: new AbortController(), created: Date.now() };
    providers.forEach(s => { job.statuses[s.id] = { state: 'waiting' }; }); jobs.set(id, job);
    if (jobs.size > 8) jobs.delete(jobs.keys().next().value);
    const qbit = providers.filter(s => s.kind === 'qbit'), queue = providers.filter(s => s.kind !== 'qbit');
    const worker = async () => {
      while (queue.length && !job.cancelled) {
        const s = queue.shift(); job.statuses[s.id] = { state: 'searching' };
        try {
          const key = s.id + '|' + query.toLowerCase(); let items = cache.get(key);
          if (!items || Date.now() - items.time > 120000) {
            const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(22000)]), started = Date.now();
            try {
              const rows = s.kind === 'jackett' ? await client.jackettSearch(s, query, signal) : await S.search(S.BUILTIN.find(x => x.id === s.id), query, siteFetch, signal);
              items = { time: Date.now(), rows }; cache.set(key, items); if (cache.size > 120) cache.delete(cache.keys().next().value);
              health.record(s.id, { ok: true, ms: Date.now() - started, count: rows.length });
            } catch (e) { if (!job.cancelled) health.record(s.id, { ok: false, ms: Date.now() - started, error: U.errorText(e) }); throw e; }
          }
          publish(job, items.rows); job.statuses[s.id] = { state: 'done', count: items.rows.length };
        } catch (e) { job.statuses[s.id] = { state: job.cancelled ? 'cancelled' : 'error', error: U.errorText(e), verify: s.kind === 'builtin' && (S.BUILTIN.find(x => x.id === s.id)?.mode === 'html' || /blocked|verif/i.test(e.message)) }; }
      }
    };
    lastJob = id;
    Promise.allSettled([...Array.from({ length: Math.min(5, queue.length) }, worker), ...(qbit.length ? [qbitSearch(job, qbit)] : [])]).then(() => {
      job.running = false; job.finished = Date.now();
      for (const key of Object.keys(job.statuses)) if (job.statuses[key].state === 'waiting') job.statuses[key].state = 'cancelled';
      if (!job.cancelled && job.items.size) cacheResults(job);
      notify({ search: id });
      // Searches keep running when the window closes; say when they finish.
      if (!job.cancelled && config().notifySearch !== false && !windowActive()) {
        const failed = Object.values(job.statuses).filter(st => st.state === 'error').length;
        toast('Torrent search finished', job.items.size + ' results for “' + query + '”' + (failed ? ' · ' + failed + ' source' + (failed === 1 ? '' : 's') + ' unavailable' : '') + '. Click to view.');
      }
    });
    return { ok: true, id };
  }
  let lastJob = null;
  // Offline-first: the last finished searches survive restarts so results stay
  // browsable with a disconnected banner when sources can't be reached.
  const resultsCacheFile = () => path.join(app.getPath('userData'), 'deck-torrent-results-cache.json');
  function cacheResults(job) {
    try {
      const keep = [...job.items.values()].slice(0, 200);
      const saved = loadCachedSearches().filter(c => c.query !== job.query);
      saved.unshift({ query: job.query, at: Date.now(), results: keep });
      fs.writeFileSync(resultsCacheFile() + '.tmp', JSON.stringify({ version: 1, searches: saved.slice(0, 5) }));
      fs.renameSync(resultsCacheFile() + '.tmp', resultsCacheFile());
    } catch (_) {}
  }
  function loadCachedSearches() {
    try {
      const data = JSON.parse(fs.readFileSync(resultsCacheFile(), 'utf8'));
      return (Array.isArray(data.searches) ? data.searches : []).filter(c => c && typeof c.query === 'string' && Array.isArray(c.results)).slice(0, 5);
    } catch (_) { return []; }
  }
  // The newest search (≤ 30 min old) so a reopened window can show its results.
  function lastSearch() {
    const job = lastJob && jobs.get(lastJob);
    if (!job || Date.now() - (job.finished || job.created) > 30 * 60000) return { ok: true };
    return { ok: true, id: job.id, query: job.query, running: job.running, finished: job.finished || null };
  }
  function searchPoll(id) { const job = jobs.get(String(id)); if (!job) throw new Error('This search expired. Search again.'); return { ok: true, id: job.id, running: job.running, cancelled: job.cancelled, results: [...job.items.values()], statuses: job.statuses }; }
  function getRecord(id) { const row = records.get(String(id)); if (!row) throw new Error('This result expired. Search again.'); return row; }
  function setMagnet(row, mag) {
    row.magnet = mag.url; row.hash = mag.hash;
    notify({ resultResolved: { id: row.id, hash: row.hash, magnet: row.magnet } });
  }
  async function resolve(id, { force = false, magnetOnly = false } = {}) {
    const row = getRecord(id); if (!force && (row.magnet || !magnetOnly && row.downloadResolved)) return row;
    if (!force && !magnetOnly && /\.torrent(?:$|\?)/i.test(row.download || '')) return row;
    if (row.detail) {
      const response = await S.fetchPublic(siteFetch, row.detail, { signal: AbortSignal.timeout(15000), credentials: 'include' });
      const text = await S.read(response), base = response.finalURL || response.url || row.detail;
      updateImages(row, text, base);
      const $ = require('cheerio').load(text), magnets = new Map();
      $('a[href]').each((_i, e) => { const m = U.magnet($(e).attr('href')); if (m) magnets.set(m.hash, m); });
      const m = magnets.get(row.hash) || (magnets.size === 1 ? magnets.values().next().value : null);
      if (m) { setMagnet(row, m); return row; }
      if (magnets.size > 1) throw new Error('This details page contains several different magnets. Choose the torrent’s Magnet button in Details.');
      const link = $('a[href]').filter((_i, e) => /\.torrent(?:$|\?)|\/download\//i.test($(e).attr('href') || '')).first().attr('href');
      const url = U.publicURL(link, base); if (url && !client.hasDownload(row.download)) row.download = url;
    }
    if (!row.download) throw new Error('A download link was not available. Open Details to inspect this result.');
    return row;
  }
  const identifying = new Map();
  async function identify(id) {
    const row = getRecord(id); if (row.hash) return { ok: true, id: row.id, hash: row.hash };
    if (identifying.has(row.id)) return identifying.get(row.id);
    const task = (async () => {
      await resolve(row.id, { magnetOnly: true });
      if (!row.hash && row.download) {
        const signal = AbortSignal.timeout(15000), response = client.hasDownload(row.download) ? await client.fetchDownload(row.download, signal) : await S.fetchPublic(siteFetch, row.download, { signal, credentials: 'include', allowMagnet: true });
        const mag = U.magnet(response.magnet);
        if (mag) setMagnet(row, mag);
        else { row.hash = A.metadata(await S.readBytes(response, A.MAX_BYTES)).hash; notify({ resultResolved: { id: row.id, hash: row.hash } }); }
      }
      return { ok: true, id: row.id, hash: row.hash };
    })().finally(() => identifying.delete(row.id)); identifying.set(row.id, task); return task;
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Add-then-apply for per-file choices: the torrent is added paused so skipped
  // files never start, priorities apply once qBittorrent reports its file list,
  // then the torrent resumes when the user asked to start (a paused choice
  // stays paused). Magnets have no file list until peers deliver metadata, so
  // the wait polls torrents/files with a ~3 min bound; on timeout the torrent
  // resumes anyway and the miss is reported — never left stuck paused.
  // Best-effort .torrent bytes for a selection add: submitting the file gives
  // instant metadata, so priorities land before anything downloads. Tries the
  // row's own .torrent, the public itorrents cache (v1 hashes), then a helper
  // download. Always hash-checks: wrong bytes are worse than a magnet.
  async function fetchSelectionBytes(row, hash) {
    const h = String(hash || '').toLowerCase();
    const candidates = [];
    if (row && /\.torrent(?:$|\?)/i.test(String(row.download || '')) && !U.magnet(row.download)) candidates.push({ url: row.download, helper: client.hasDownload(row.download) });
    if (/^[a-f\d]{40}$/.test(h)) candidates.push({ url: 'https://itorrents.net/torrent/' + h.toUpperCase() + '.torrent', helper: false });
    if (row && row.download && client.hasDownload(row.download)) candidates.push({ url: row.download, helper: true });
    for (const c of candidates) {
      try {
        const signal = AbortSignal.timeout(20000);
        const response = c.helper ? await client.fetchDownload(c.url, signal) : await S.fetchPublic(siteFetch, c.url, { signal, credentials: 'include', allowMagnet: true });
        if (U.magnet(response.magnet)) continue;
        const bytes = await S.readBytes(response, A.MAX_BYTES);
        const meta = A.metadata(bytes);
        if (!meta.hashes.map(x => String(x).toLowerCase()).includes(h)) continue;
        return { data: bytes, meta };
      } catch (_) {}
    }
    return null;
  }
  async function applyFileSelection(hash, sel, wantStart) {
    const selectedCount = sel.selected.length, totalCount = sel.total || sel.names.length || selectedCount;
    const readFiles = async () => { try { const f = await client.qbit('torrents/files', { hash }); return Array.isArray(f) ? f : []; } catch (_) { return []; } };
    // .torrent adds report files at once; magnets usually within seconds. Never block the
    // Add dialog longer than this: a slow magnet hands off to the background applier.
    let files = await readFiles();
    for (const until = Date.now() + 8000; !files.length && Date.now() < until;) { await sleep(800); files = await readFiles(); }
    const key = String(hash).toLowerCase();
    if (!files.length) {
      pendingSelections.set(key, { selected: sel.selected, names: sel.names, total: sel.total, wantStart, until: Date.now() + 30 * 60000 });
      return { selected: selectedCount, total: totalCount, applied: false, pending: true, paused: true };
    }
    const result = await applySelectionNow(hash, files, sel, wantStart);
    if (!result.applied) notify({ message: result.message });
    return { selected: selectedCount, total: totalCount, ...result };
  }
  // Skips unchecked files, verifies the priorities stuck, then starts (or keeps stopped).
  // A selection that will not hold leaves the torrent stopped instead of downloading everything.
  async function applySelectionNow(hash, files, sel, wantStart) {
    const matched = matchSelection(files, sel);
    const stop = async () => { try { await client.qbit('torrents/' + (version >= 5 ? 'stop' : 'pause'), { hashes: hash }, true); } catch (_) {} };
    if (!matched) { await stop(); return { applied: false, pending: false, paused: true, message: 'The torrent’s files did not match your selection, so it was stopped instead of downloading everything. Choose files in Downloads → Files.' }; }
    let stuck = !matched.skip.length;
    for (let attempt = 0; attempt < 3 && !stuck; attempt++) {
      try {
        await client.qbit('torrents/filePrio', { hash, id: matched.skip.join('|'), priority: '0' }, true);
        const check = await client.qbit('torrents/files', { hash });
        stuck = matched.skip.every(id => { const f = (check || []).find((x, i) => String(x.index ?? i) === String(id)); return f ? Number(f.priority) === 0 : false; });
      } catch (_) { stuck = false; }
    }
    if (!stuck) { await stop(); return { applied: false, pending: false, paused: true, message: 'qBittorrent would not keep the file priorities, so the torrent was stopped instead of downloading everything.' }; }
    if (wantStart) { try { await client.qbit('torrents/' + (version >= 5 ? 'start' : 'resume'), { hashes: hash }, true); } catch (_) {} } else await stop();
    return { applied: true, pending: false, paused: !wantStart };
  }
  // Background applier for magnet selections still waiting on metadata. With
  // stopCondition=MetadataReceived qBittorrent stops the torrent once the file list
  // arrives, so nothing unwanted downloads before this applies the choice.
  const pendingSelections = new Map(); let applyingSelections = false;
  const selectionTimer = setInterval(async () => {
    if (fileMonitorStopped || applyingSelections || !pendingSelections.size || !config().qbitConnected) return;
    applyingSelections = true;
    try {
      for (const [hash, sel] of [...pendingSelections.entries()]) {
        if (Date.now() > sel.until) { pendingSelections.delete(hash); notify({ message: 'No peers sent this magnet’s file list within 30 minutes, so your file choice was not applied. Choose files in Downloads → Files once it arrives.' }); continue; }
        try {
          const files = await client.qbit('torrents/files', { hash });
          if (!Array.isArray(files) || !files.length) continue;
          pendingSelections.delete(hash);
          const r = await applySelectionNow(hash, files, sel, sel.wantStart);
          const total = sel.total || sel.names.length || sel.selected.length;
          notify({ message: r.applied ? 'File list arrived. ' + (sel.wantStart ? 'Downloading ' : 'Ready to download ') + sel.selected.length + ' of ' + total + ' files.' : r.message, refresh: true });
        } catch (_) {}
      }
    } finally { applyingSelections = false; }
  }, 3000);
  selectionTimer.unref?.();
  let addTail = Promise.resolve();
  const recentAdds = new Map();
  async function addedHashes() {
    if (!config().qbitConnected) { noteLoss(); return { ok: true, hashes: [], currentHashes: [], completed: [], removed: {}, history: history.snapshot(), disconnected: true }; }
    const list = await client.qbit('torrents/info');
    history.observe(list);
    library.reconcile(list.map(t => t.hash));
    for (const t of list) library.upsert([t.hash], { seen: true, status: t.state, savePath: t.save_path || '', size: Number.isFinite(t.size) ? t.size : undefined, name: t.name });
    const currentHashes = [...new Set(list.flatMap(t => [t.hash, t.infohash_v1, t.infohash_v2].map(U.hashOf).filter(Boolean)))];
    const hashes = new Set(currentHashes);
    for (const [hash, time] of recentAdds) { if (Date.now() - time < 30000) hashes.add(hash); else recentAdds.delete(hash); }
    // Completed: client reports progress>=1. Removed: library entries with removedAt.
    const completed = [...new Set(list.filter(t => Number(t.progress) >= 1).flatMap(t => [t.hash, t.infohash_v1, t.infohash_v2].map(U.hashOf).filter(Boolean)))];
    const removed = {};
    try { for (const e of library.list()) if (e.removedAt) removed[String(e.hash).toLowerCase()] = e.removedAt; } catch (_) {}
    return { ok: true, hashes: [...hashes], currentHashes, completed, removed, history: history.snapshot() };
  }
  async function add(p) {
    if (p.magnet && !U.magnet(p.magnet)) throw new Error('Invalid magnet link. Paste a complete magnet link.');
    const key = p.id || U.magnet(p.magnet)?.hash || p.file || p.drop; if (!key) throw new Error('Choose a torrent or paste a magnet link.');
    if (pendingAdds.has(key)) return pendingAdds.get(key);
    const go = addTail.then(async () => {
      if (!config().qbitConnected) throw new Error('Connect qBittorrent in Connections first.');
      let row = p.id ? await resolve(p.id, { magnetOnly: !!p.preferMagnet }) : null, data, meta;
      let mag = U.magnet(row?.magnet || p.magnet);
      const recover = async error => {
        if (/unsupported.*(?:address|redirect)|too many redirects/i.test(error.message)) throw error;
        if (!row?.detail || row.downloadResolved && row.magnet) throw error;
        const previous = mag?.url;
        try { await resolve(row.id, { force: true, magnetOnly: true }); } catch (_) { throw error; }
        const found = U.magnet(row.magnet); if (!found || found.url === previous) throw error;
        mag = found; data = null; meta = null;
      };
      if (p.file) {
        // Only paths returned by the native picker are accepted.
        if (!picked.has(p.file)) throw new Error('Choose the torrent file with Add torrent file.');
        if (!fs.statSync(p.file).isFile() || fs.statSync(p.file).size > A.MAX_BYTES) throw new Error('Torrent file is too large or unavailable.');
        data = fs.readFileSync(p.file);
      } else if (p.drop) {
        const dropped = drops.get(String(p.drop)); if (!dropped) throw new Error('The dropped torrent file expired. Drop it again.');
        data = dropped.data;
      } else if (!mag && row?.download) {
        try {
          const signal = AbortSignal.timeout(15000);
          const response = client.hasDownload(row.download) ? await client.fetchDownload(row.download, signal) : await S.fetchPublic(siteFetch, row.download, { signal, credentials: 'include', allowMagnet: true });
          mag = U.magnet(response.magnet);
          if (mag) setMagnet(row, mag); else { data = await S.readBytes(response, A.MAX_BYTES); meta = A.metadata(data); }
        } catch (error) { await recover(error); }
      }
      if (!mag) meta = meta || A.metadata(data);
      if (p.preferMagnet && !mag) {
        throw new Error('This source offers a torrent file instead of a magnet link. Use Download.');
      }
      if (row && !mag) { row.hash = meta.hash; notify({ resultResolved: { id: row.id, hash: row.hash } }); }
      const duplicate = async () => {
        const hashes = mag ? [mag.hash] : meta.hashes, old = await addedHashes();
        if (hashes.some(hash => old.hashes.includes(hash))) return { ok: true, duplicate: true, hash: hashes[0], title: row?.title || '' };
        // Dedupe across time: known from history but no longer in the client.
        if (!p.force) {
          const snap = history.snapshot();
          const known = hashes.map(h => [h, snap[h]]).find(([, h]) => h && (h.lastAdded || h.firstSeen));
          if (known) {
            const lib = library.get(known[0]);
            return { ok: true, duplicate: true, fromHistory: true, hash: known[0], title: row?.title || '', lastAdded: known[1].lastAdded || null, firstSeen: known[1].firstSeen || null, removedAt: lib?.removedAt || null };
          }
        }
        return null;
      };
      const old = await duplicate(); if (old) return old;
      // Per-file download choice from the preview dialog: selected file indices
      // plus the preview's full name list (basename fallback) and file total.
      // Empty or select-everything choices download the whole torrent as usual.
      const fileSel = (() => {
        if (!Array.isArray(p.fileChoices) || !p.fileChoices.length) return null;
        const selected = [];
        for (const f of p.fileChoices) {
          const n = Number(f && typeof f === 'object' ? f.index : f);
          if (Number.isInteger(n) && n >= 0 && n < 100000 && !selected.includes(n)) selected.push(n);
          if (selected.length >= 5000) break;
        }
        const names = Array.isArray(p.fileNames) ? p.fileNames.slice(0, 5000).map(s => String(s || '').slice(0, 1000)) : [];
        const total = Number.isInteger(p.fileTotal) && p.fileTotal > 0 && p.fileTotal <= 100000 ? p.fileTotal : null;
        if (!selected.length || total !== null && selected.length >= total) return null;
        return { selected, names, total };
      })();
      const wantStart = p.start !== false;
      // Partial file choice: prefer submitting the .torrent itself so metadata
      // (and the file list) is instant. Falls back to the magnet below.
      if (fileSel && mag && !data) {
        try {
          const got = await fetchSelectionBytes(row, mag.hash);
          if (got) { data = got.data; meta = got.meta; mag = null; }
        } catch (_) {}
      }
      const plan = planFor(row, meta?.name || mag && new URL(mag.url).searchParams.get('dn') || '');
      const cat = 'category' in p ? category(p.category) || 'Deck' : plan.category;
      const tags = [...new Set(['Deck', ...(Array.isArray(p.tags) ? p.tags : 'tags' in p ? String(p.tags || '').split(',') : plan.tags)].map(tagName).filter(Boolean))].slice(0, 12);
      const rename = String(p.rename || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 255);
      try { await client.qbit('torrents/createCategory', { category: cat, savePath: '' }, true); } catch (_) {}
      const submit = async () => {
        const form = new FormData();
        if (mag) form.append('urls', mag.url); else form.append('torrents', new Blob([data], { type: 'application/x-bittorrent' }), 'download.torrent');
        // File choices: a .torrent is added stopped (its file list is known now); a magnet
        // runs only until metadata arrives, then qBittorrent stops it before any data.
        const addStopped = fileSel ? !mag : p.start === false;
        form.append('category', cat); form.append('tags', tags.join(',')); form.append('stopped', String(addStopped)); form.append('paused', String(addStopped));
        if (fileSel && mag) form.append('stopCondition', 'MetadataReceived');
        if (rename) form.append('rename', rename);
        const savePath = String(p.savePath || config().savePath || ''); if (savePath) form.append('savepath', savePath);
        const response = await client.qbit('torrents/add', form, true);
        if (String(response).trim() !== 'Ok.') throw new Error('qBittorrent rejected the torrent.');
      };
      try { await submit(); }
      catch (error) { if (error.status !== 415) throw error; await recover(error); const existing = await duplicate(); if (existing) return existing; await submit(); }
      if (p.file) picked.delete(p.file);
      if (p.drop) drops.delete(String(p.drop));
      const hashes = mag ? [mag.hash] : meta.hashes; for (const hash of hashes) recentAdds.set(hash, Date.now());
      history.added(hashes);
      library.upsert(hashes, { added: true, name: rename || plan.name || '', size: row?.size ?? meta?.total ?? null, source: row?.source || '', sourceId: row?.sourceId || '', savePath: String(p.savePath || config().savePath || '') });
      // qBittorrent reports v2-only torrents by their truncated v1-style hash.
      if (p.onComplete === 'play' || p.onComplete === 'queue') automation.setAction(hashes[0].slice(0, 40), p.onComplete, rename || row?.title || meta?.name || '');
      const selection = fileSel ? await applyFileSelection(hashes[0].slice(0, 40), fileSel, wantStart) : null;
      const endedPaused = selection ? !!selection.paused : p.start === false;
      return { ok: true, hash: hashes[0], title: row?.title || '', stopped: endedPaused, category: cat, tags, ...(selection ? { selection } : {}) };
    }).finally(() => pendingAdds.delete(key)); addTail = go.catch(() => {}); pendingAdds.set(key, go); return go;
  }
  const picked = new Set();
  // Suggested category, tags and name for the Add dialog (and defaults for add()).
  function planFor(row, fallbackName = '') {
    const c = config(), title = row?.title || fallbackName || '';
    const type = row?.type || Q.contentType(title), quality = row ? { resolution: row.resolution, tags: row.tags || [] } : Q.quality(title);
    const cat = c.autoCategory ? category(c.categoryMap[type]) || 'Deck' : 'Deck';
    const tags = c.autoTags ? [row?.source, quality.resolution, ...quality.tags.filter(t => ['REMUX', 'WEB-DL', 'WEBRip', 'BluRay', 'HDTV', 'x265', 'x264', 'AV1', 'HDR', 'FLAC', 'MP3'].includes(t))].filter(Boolean) : [];
    return { type, category: cat, tags, name: title };
  }
  async function addPlan(p) {
    const row = p.id ? getRecord(p.id) : null;
    const dropped = p.drop ? drops.get(String(p.drop)) : null;
    const mag = !row && p.magnet ? U.magnet(String(p.magnet).split(/\s+/)[0]) : null;
    const name = dropped?.meta.name || (mag && new URL(mag.url).searchParams.get('dn')) || '';
    const plan = planFor(row, name);
    let categories = [];
    if (config().qbitConnected) { try { categories = Object.keys(await client.qbit('torrents/categories') || {}); } catch (_) {} }
    return { ok: true, ...plan, size: row?.size ?? dropped?.meta.total ?? null, categories: [...new Set(['Deck', ...Object.values(config().categoryMap), ...categories])].filter(Boolean).sort((a, b) => a.localeCompare(b)), warnings: row?.warnings || [] };
  }
  // Dropped .torrent files: validated in main, referenced by an opaque token.
  const drops = new Map();
  function dropTorrent(p) {
    const bytes = Buffer.from(p.data instanceof Uint8Array ? p.data : []);
    if (!bytes.length || bytes.length > A.MAX_BYTES) throw new Error('Drop a .torrent file up to 10 MB.');
    const meta = A.metadata(bytes), token = crypto.randomUUID();
    drops.set(token, { data: bytes, meta }); if (drops.size > 20) drops.delete(drops.keys().next().value);
    return { ok: true, token, name: meta.name, hash: meta.hash, count: meta.count, total: meta.total };
  }
  // File list before adding: from the result's .torrent, or a public torrent cache by infohash.
  const previews = new Map();
  async function previewFiles(p) {
    const row = p.id ? getRecord(p.id) : null, dropped = p.drop ? drops.get(String(p.drop)) : null;
    if (!row && !dropped) throw new Error('Choose a result to preview.');
    let meta = dropped?.meta || (row?.hash && previews.get(row.hash)) || null, origin = dropped ? 'file' : 'cache';
    const tried = [];
    const attempt = async (url, helperDl) => {
      const signal = AbortSignal.timeout(15000);
      const response = helperDl ? await client.fetchDownload(url, signal) : await S.fetchPublic(siteFetch, url, { signal, credentials: 'include', allowMagnet: true });
      const mag = U.magnet(response.magnet); if (mag) { setMagnet(row, mag); return null; }
      return A.metadata(await S.readBytes(response, A.MAX_BYTES));
    };
    if (!meta && row) {
      const direct = row.download && !U.magnet(row.download) ? row.download : '';
      if (direct) { try { meta = await attempt(direct, client.hasDownload(direct)); origin = 'torrent'; } catch (e) { tried.push(U.errorText(e)); } }
      if (!meta && row.hash && row.hash.length === 40) {
        try { meta = await attempt('https://itorrents.net/torrent/' + row.hash.toUpperCase() + '.torrent', false); origin = 'torrent cache'; } catch (e) { tried.push(U.errorText(e)); }
      }
      if (meta && row.hash && !meta.hashes.includes(row.hash)) { tried.push('The fetched file belongs to a different torrent.'); meta = null; }
      if (meta) { previews.set(meta.hash, meta); if (previews.size > 200) previews.delete(previews.keys().next().value); if (!row.hash) { row.hash = meta.hash; notify({ resultResolved: { id: row.id, hash: row.hash } }); } }
    }
    if (!meta) return { ok: true, unavailable: true, fileCount: row?.fileCount ?? null, reason: 'The file list isn’t published for this result before adding. ' + (row?.fileCount ? 'The source lists ' + row.fileCount + ' files.' : 'Magnet-only sources share it after you add the torrent.'), tried: tried.slice(0, 3) };
    const type = row?.type || Q.contentType(meta.name);
    const hashes = meta.hashes || [meta.hash], recorded = new Map();
    for (const hash of hashes) for (const entry of fileHistory.snapshot(hash)) {
      if (!recorded.has(entry.index) || (entry.downloadedAt || 0) > (recorded.get(entry.index).downloadedAt || 0)) recorded.set(entry.index, entry);
    }
    const files = meta.files.slice(0, 2000).map((f, i) => {
      const entry = recorded.get(i);
      return entry && entry.size === f.size && (entry.complete || entry.downloadedAt) ? { ...f, downloaded: true, downloadedAt: entry.downloadedAt } : f;
    });
    return { ok: true, name: meta.name, hashes, origin, count: meta.count, total: meta.total, files, truncated: meta.files.length < meta.count || meta.files.length > 2000, warnings: [...(row?.warnings || []), ...Q.fileWarnings(meta.files, type)] };
  }
  // Free space where the torrent will be saved (custom folder or qBittorrent's default).
  async function freeSpace(p) {
    let target = String(p.path || config().savePath || '');
    if (!target && config().qbitConnected) { try { target = String(await client.qbit('app/defaultSavePath') || '').trim(); } catch (_) {} }
    if (!target || !path.isAbsolute(target)) return { ok: true, unknown: true };
    let probe = path.resolve(target);
    while (!fs.existsSync(probe)) { const up = path.dirname(probe); if (up === probe) return { ok: true, unknown: true, path: target }; probe = up; }
    try { const st = fs.statfsSync(probe); return { ok: true, path: target, free: Number(st.bavail) * Number(st.bsize) }; }
    catch (_) { return { ok: true, unknown: true, path: target }; }
  }
  async function resolveFile(hash, index, backend=frozenClient()) {
    if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(hash)) throw new Error('Invalid torrent');
    const list = await backend.qbit('torrents/info', { hashes: hash }); const torrent = list[0]; if (!torrent) throw new Error('Torrent was removed. Refresh downloads.');
    const files = await backend.qbit('torrents/files', { hash }); const file = files.find((f, i) => (f.index ?? i) === Number(index));
    if (!file) throw new Error('File no longer exists');
    const base = path.resolve(torrent.save_path), full = path.resolve(base, file.name);
    if (!isInsideRoot(base, full) || !fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error('The downloaded file is not available at its saved location.');
    if (!isInsideRoot(fs.realpathSync(base), fs.realpathSync(full))) throw new Error('The file points outside its download folder.');
    return { full, file, files };
  }
  async function downloadFile(hash, index, action) {
    if (!['play', 'queue', 'reveal'].includes(action)) throw new Error('Unknown file action');
    const { full, file } = await resolveFile(hash, index);
    if (action === 'reveal') { shell.showItemInFolder(full); return { ok: true }; }
    if (!(file.progress >= 1)) throw new Error('Wait for this file to finish downloading before playing.');
    if (!/\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|mp3|m4a|aac|flac|ogg|opus|wav|wma)$/i.test(full)) throw new Error('This is not a supported media file.');
    const main = getMain(); if (!main || main.isDestroyed()) throw new Error('The main Deck window is unavailable.');
    const url=require('url').pathToFileURL(full).href;main.webContents.send('deck-torrent-media',{url,identity:'file:deck-torrent/'+hash.toLowerCase()+'/'+Number(index),queue:action==='queue'});
    main.webContents.send('deck-remote-cmd', { type: action === 'queue' ? 'queue-add' : 'load', url, title: file.name }); main.show(); main.focus();
    return { ok: true };
  }
  let siteContext = null;
  const imageClient = require('./torrent-images').create({ fetcher: siteFetch, nativeImage: electron.nativeImage });
  function updateImages(row, html, base) {
    if (!row) return;
    const images = require('./torrent-images');
    row.images = images.sameSite(base, row.detail || base) ? images.merge(row.images, html, base) : images.urls(row.images);
    notify({ resultImages: { id: row.id, images: row.images } });
  }
  function reviewSiteDownload(value, filename = '') {
    const mag = U.magnet(value), url = mag?.url || U.publicURL(value);
    if (!url || !siteContext) return false;
    const original = siteContext.row;
    const row = U.result({ title: filename || original?.title || 'Torrent from ' + siteContext.source.name, magnet: mag?.url, download: mag ? '' : url, detail: original?.detail || siteContext.url }, siteContext.source);
    if (!row) return false;
    row.downloadResolved = true; remember(row);
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    notify({ reviewAdd: { id: row.id, title: row.title } }); return true;
  }
  function verify(sourceId, detail) {
    const row = detail ? getRecord(detail) : null;
    const source = sourceCatalog.find(s => s.id === sourceId) || S.BUILTIN.find(s => s.id === sourceId);
    const url = row?.detail || source?.url; if (!U.publicURL(url)) throw new Error('No website is available for this source.');
    if (siteWindow && !siteWindow.isDestroyed()) siteWindow.close();
    siteSession();
    siteWindow = new BrowserWindow({ width: 1000, height: 760, title: 'Deck — ' + (source?.name || 'Torrent details'), autoHideMenuBar: true, backgroundColor: themeBg(), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:deck-torrent-sites' } });
    const current = siteWindow;
    siteContext = { row, source: source || { id: row.sourceId, name: row.source, url }, url };
    trackChild(current);
    const navigate = (e, value) => {
      if (U.magnet(value)) { e.preventDefault(); reviewSiteDownload(value); }
      else if (!U.publicURL(value)) e.preventDefault();
    };
    current.webContents.on('will-navigate', navigate);
    current.webContents.on('will-redirect', navigate);
    current.webContents.on('did-finish-load', async () => {
      if (!row || current.isDestroyed()) return;
      try {
        const html = await current.webContents.executeJavaScript('document.documentElement.outerHTML.slice(0, 2000000)');
        if (!current.isDestroyed()) updateImages(row, html, current.webContents.getURL());
      } catch (_) {}
    });
    current.webContents.setWindowOpenHandler(({ url: target }) => {
      if (U.magnet(target)) reviewSiteDownload(target);
      else if (U.publicURL(target) && (/torrent|download/i.test(new URL(target).pathname) || new URL(target).hostname === new URL(current.webContents.getURL() || url).hostname)) current.loadURL(target).catch(e => notify({ message: U.errorText(e) }));
      return { action: 'deny' };
    });
    current.loadURL(url).catch(e => { if (!current.isDestroyed() && !/ERR_ABORTED/.test(e.message)) notify({ message: U.errorText(e) }); });
    current.on('closed', () => { if (siteWindow === current) { siteWindow = null; siteContext = null; } notify({ message: 'Site window closed. Retry the source when verification is complete.' }); });
    return { ok: true };
  }
  function open() {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return { ok: true, reused: true }; }
    const saved = places.fit(places.get('panel:torrents'));
    win = new BrowserWindow({ width: 1160, height: 800, minWidth: 580, minHeight: 460, ...(saved || {}), title: 'Deck — Torrent Browser', backgroundColor: themeBg(), autoHideMenuBar: true, icon: icon(), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: path.join(rootDir, 'preload-torrents.js') } });
    const current = win; trackChild(win); places.track('panel:torrents', win, { kind: 'panel', payload: { panel: 'torrents' } });
    onWindow?.(current);
    current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    current.webContents.on('will-navigate', (e, url) => { if (url !== origin + '/torrent/index.html') e.preventDefault(); });
    current.loadURL(origin + '/torrent/index.html');
    // Running searches continue in the background; a toast reports when they finish.
    current.on('closed', () => { if (win === current) { win = null; onWindow?.(null); } });
    return { ok: true };
  }
  function handle(name, fn) {
    ipcMain.handle('torrent-' + name, async (e, p = {}) => {
      if (!win || win.isDestroyed() || e.sender !== win.webContents || e.senderFrame?.url !== origin + '/torrent/index.html') return { ok: false, error: 'Open Torrent Browser to use this action.' };
      try { return await fn(p); } catch (error) { return { ok: false, error: U.errorText(error) }; }
    });
  }
  handle('config', () => ({ ok: true, config: publicConfig(), qbitInstalled: !!qbitPath(), helper: helper.status() }));
  handle('save', async p => ({ ok: true, config: await setConfig(p) }));
  handle('connect', p => connect(p.which));
  handle('sources', p => sources(!!p.refresh));
  handle('search', searchStart); handle('poll', p => searchPoll(p.id));
  handle('cancel', p => { const j = jobs.get(p.id); if (j) { j.cancelled = true; j.controller.abort(); } return { ok: true }; });
  handle('resolve', async p => ({ ok: true, result: await resolve(p.id) }));
  handle('identify', p => identify(p.id));
  handle('image', async p => {
    const row = getRecord(p.id), index = Number(p.index);
    if (!Number.isInteger(index) || !row.images?.[index]) throw new Error('No preview is available.');
    if (p.url !== undefined && p.url !== row.images[index]) throw new Error('This preview changed. Refresh the row.');
    return { ok: true, data: await imageClient.load(row.images[index], p.full === true) };
  });
  handle('copy', async p => { const row = await resolve(p.id, { magnetOnly: true }); if (!row.magnet) throw new Error('This source offers a torrent file instead of a magnet link. Use Download.'); await clipboard.writeText(row.magnet); return { ok: true }; });
  handle('add', add);
  handle('add-batch', p => {
    const items = p.magnets !== undefined ? A.magnets(p.magnets).map(magnet => ({ magnet })) : p.items;
    return A.batch(items, add, { savePath: p.savePath, start: p.start });
  });
  handle('added', addedHashes);
  handle('add-plan', addPlan);
  handle('drop', dropTorrent);
  handle('preview', previewFiles);
  handle('free-space', freeSpace);
  handle('health', () => ({ ok: true, health: health.snapshot() }));
  handle('health-clear', () => { health.clear(); return { ok: true }; });
  handle('library', () => ({ ok: true, library: library.list() }));
  function isInsideRoot(rootDir, candidate) {
    const r = path.resolve(String(rootDir || '')), c = path.resolve(String(candidate || ''));
    const rn = process.platform === 'win32' ? r.toLowerCase() : r;
    const cn = process.platform === 'win32' ? c.toLowerCase() : c;
    const prefix = rn.endsWith(path.sep) ? rn : rn + path.sep;
    return cn !== rn && cn.startsWith(prefix);
  }
  handle('storage-delete', async p => {
    const target = path.resolve(String(p.path || ''));
    let base = String(config().savePath || '');
    try { if (!base && config().qbitConnected) base = String(await client.qbit('app/defaultSavePath') || '').trim(); } catch (_) {}
    if (!base || !path.isAbsolute(base) || (process.platform === 'win32' ? target.toLowerCase() === path.resolve(base).toLowerCase() : target === path.resolve(base))) throw new Error('Choose a stored file or folder to delete.');
    if (!isInsideRoot(base, target)) throw new Error('Only files inside the save location can be deleted here.');
    // Never delete anything a live torrent or a remembered torrent points at,
    // unless it was explicitly listed as an orphan or a stored location.
    const current = await (async () => { try { return await client.qbit('torrents/info'); } catch (_) { return []; } })();
    const claimed = new Set();
    for (const t of current) { try { claimed.add(path.join(path.resolve(t.save_path), String(t.name)).toLowerCase()); } catch (_) {} }
    for (const e of library.list()) {
      if (e.savePath && e.name) { try { claimed.add(path.join(path.resolve(e.savePath), e.name).toLowerCase()); } catch (_) {} }
      else if (e.savePath) { try { claimed.add(path.resolve(e.savePath).toLowerCase()); } catch (_) {} }
    }
    const orphanHit = (() => { try {
      if (!fs.existsSync(base)) return false;
      for (const name of fs.readdirSync(base).slice(0, 500)) { if (path.join(base, name).toLowerCase() === target.toLowerCase()) return !claimed.has(target.toLowerCase()); }
    } catch (_) {} return false; })();
    if (!claimed.has(target.toLowerCase()) && !orphanHit) throw new Error('This path is not a known stored file. Refresh Storage and try again.');
    if (claimed.has(target.toLowerCase()) && !p.confirmed) throw new Error('This file belongs to a known torrent. Confirm the deletion.');
    let lst;
    try { lst = fs.lstatSync(target); } catch (_) { throw new Error('This file or folder no longer exists.'); }
    if (lst.isSymbolicLink()) throw new Error('Symbolic links cannot be deleted here.');
    if (!isInsideRoot(fs.realpathSync(base), fs.realpathSync(target))) throw new Error('Only files inside the save location can be deleted here.');
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true };
  });
  handle('storage', async () => {
    const entries = library.list();
    let live = new Map();
    if (config().qbitConnected) {
      try { for (const t of await client.qbit('torrents/info')) live.set(String(t.hash).toLowerCase(), t); } catch (_) {}
    }
    const usage = entries.map(e => {
      const t = live.get(e.hash);
      let onDisk = null, loc = '';
      try {
        // Content lives at <save path>/<torrent name> whether or not the
        // torrent is still in qBittorrent. Measuring the parent folder counted
        // one shared folder against every removed entry.
        const rawRoot = t ? (t.save_path || e.savePath || '') : (e.savePath || '');
        const itemName = String(t ? (t.name || '') : (e.name || ''));
        const unsafeName = /(?:^|[/\\])\.\.(?:[/\\]|$)|^(?:[/\\]|[a-z]:)/i.test(itemName);
        if (rawRoot && itemName && !unsafeName) {
          const rootDir = path.resolve(rawRoot);
          const cand = path.resolve(rootDir, itemName);
          if (isInsideRoot(rootDir, cand)) loc = cand;
        } else if (!t && !e.name && rawRoot) {
          loc = path.resolve(rawRoot);
        }
        if (loc && fs.existsSync(loc)) {
          const st = fs.lstatSync(loc);
          if (!st.isSymbolicLink() && (!itemName || isInsideRoot(fs.realpathSync(path.resolve(rawRoot)), fs.realpathSync(loc)))) {
            onDisk = st.isDirectory() ? dirSize(loc) : st.size;
          }
        }
      } catch (_) {}
      return { hash: e.hash, name: e.name || t?.name || '', expected: t?.size ?? e.size ?? null, onDisk, live: !!t, state: t?.state || (e.removedAt ? 'removed' : 'unknown'), savePath: t?.save_path || e.savePath || '', location: loc && (t || e.name) ? loc : '', firstAdded: e.firstAdded, lastAdded: e.lastAdded, removedAt: e.removedAt };
    });
    // Orphaned folders: top-level entries in the default save folder that no
    // live torrent and no library record points at.
    let orphans = [], defaultPath = String(config().savePath || '');
    try {
      if (!defaultPath && config().qbitConnected) defaultPath = String(await client.qbit('app/defaultSavePath') || '').trim();
      if (defaultPath && path.isAbsolute(defaultPath) && fs.existsSync(defaultPath)) {
        const known = new Set();
        for (const t of live.values()) { known.add(String(t.save_path || '').toLowerCase()); try { known.add(path.join(path.resolve(t.save_path), String(t.name)).toLowerCase()); } catch (_) {} }
        // Library records store the parent save path; the content folder
        // <savePath>/<name> must count as known too or every library entry
        // looks like an orphan while qBittorrent is disconnected.
        for (const e of entries) if (e.savePath) {
          known.add(path.resolve(e.savePath).toLowerCase());
          if (e.name) try { known.add(path.join(path.resolve(e.savePath), String(e.name)).toLowerCase()); } catch (_) {}
        }
        for (const name of fs.readdirSync(defaultPath).slice(0, 500)) {
          if (name.startsWith('.')) continue;
          const full = path.join(defaultPath, name);
          let st = null;
          try { st = fs.statSync(full); } catch (_) { continue; }
          if (!known.has(full.toLowerCase()) && ![...live.values()].some(t => full.toLowerCase().startsWith(String(t.save_path || '').toLowerCase() + path.sep) && String(t.name).toLowerCase() === name.toLowerCase())) {
            let size = null;
            try { size = st.isDirectory() ? dirSize(full) : st.size; } catch (_) {}
            orphans.push({ name, path: full, size, dir: st.isDirectory() });
          }
        }
      }
    } catch (_) {}
    return { ok: true, usage, orphans: orphans.slice(0, 200), defaultPath };
  });
  handle('last-search', lastSearch);
  handle('cached-searches', () => ({ ok: true, searches: loadCachedSearches() }));
  handle('remember', p => {
    let n = 0;
    for (const row of Array.isArray(p.results) ? p.results.slice(0, 500) : []) {
      if (row && typeof row.id === 'string' && typeof row.title === 'string' && (row.hash || row.download || row.detail)) { remember(row); n++; }
    }
    return { ok: true, remembered: n };
  });
  handle('helper-check', async p => ({ ok: true, ...await helper.check(!!p.force) }));
  handle('helper-upgrade', async () => { const r = await helper.upgrade(); await connect('jackett').catch(() => {}); return { ok: true, ...r }; });
  handle('pick', async p => {
    const response = await dialog.showOpenDialog(win, p.folder ? { title: 'Choose download folder', properties: ['openDirectory'] } : { title: 'Add torrent file', properties: ['openFile'], filters: [{ name: 'Torrent files', extensions: ['torrent'] }] });
    const file = response.filePaths[0]; if (response.canceled || !file) return { ok: true, cancelled: true };
    if (!p.folder) { if (fs.statSync(file).size > 10 * 1024 * 1024) throw new Error('Torrent file is too large.'); picked.add(file); if (picked.size > 32) picked.delete(picked.values().next().value); }
    return { ok: true, path: file };
  });
  handle('downloads', async p => {
    if (!config().qbitConnected) { noteLoss(); return { ok: true, torrents: [], disconnected: true }; }
    try {
      const images = new Map([...records.values()].filter(r => r.hash && r.images?.length).map(r => [r.hash, r]));
      const all = await client.qbit('torrents/info');
      history.observe(all);
      const list = p.all ? all : all.filter(isDeckTorrent), actions = automation.actions();
      return { ok: true, torrents: list.map(t => { const r = images.get(t.hash), whenDone = actions[String(t.hash).toLowerCase()]?.action || ''; return r ? { ...t, whenDone, previewId: r.id, images: r.images } : { ...t, whenDone }; }) };
    }
    catch (error) { config().qbitConnected = false; client.reset(); noteLoss(); return { ok: true, disconnected: true, error: 'qBittorrent is unavailable. Open it and reconnect. ' + U.errorText(error) }; }
  });
  handle('files', async p => {
    const context=priorities.context();
    if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(p.hash)) throw new Error('Invalid torrent');
    const files = await trackedFiles(p.hash,undefined,context.client,context.scope);
    const [torrent]=await context.client.qbit('torrents/info',{hashes:p.hash});const base=path.resolve(torrent?.save_path||'');
    if(planScope()!==context.scope)throw Error('Download client changed. Reopen the file list.');
    const described=files.map(file=>{const full=path.resolve(base,String(file.name||'')),safe=isInsideRoot(base,full);let exists=false;try{exists=safe&&fs.statSync(full).isFile();}catch(_){}return {...file,readiness:require('./torrent-readiness').describe(file,{exists,state:torrent?.state||''})};});
    return { ok: true, connection:context.scope, files:described, history: fileHistory.snapshot(p.hash).filter(f => f.complete || f.downloadedAt) };
  });
  const PREVIEW_MEDIA = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp|png|jpe?g|gif|webp|bmp|tiff?|avif|heic)$/i;
  const PREVIEW_VIDEO = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp)$/i;
  const PREVIEW_SAFE = /(?:^|[/\\])\.\.(?:[/\\]|$)|^(?:[/\\]|[a-z]:)/i;
  handle('download-previews', async p => {
    if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(p.hash)) throw new Error('Invalid torrent');
    const items = await client.qbit('torrents/info', { hashes: p.hash });
    const torrent = items[0];
    if (!torrent) throw new Error('Torrent was removed. Refresh downloads.');
    const base = path.resolve(torrent.save_path || '');
    const files = await client.qbit('torrents/files', { hash: p.hash });
    const LM = require('./local-media');
    const out = [];
    for (const [i, f] of files.entries()) {
      if (out.length >= 20) break;
      const index = f.index ?? i, name = String(f.name || '');
      if (!Number.isInteger(index) || index < 0 || Number(f.priority) === 0 || f.progress < 1 || PREVIEW_SAFE.test(name) || !PREVIEW_MEDIA.test(name)) continue;
      const kind = PREVIEW_VIDEO.test(name) ? 'video' : 'image';
      let frames = 1;
      if (kind === 'video') {
        try {
          const full = path.resolve(base, name);
          if (isInsideRoot(base, full) && fs.existsSync(full)) {
            const dur = await LM.probeDurationCached(full);
            if (dur) frames = 20;
          }
        } catch (_) {}
      }
      out.push({ index, name, kind, frames });
    }
    return { ok: true, files: out };
  });
  handle('control', async p => {
    const hashes = Array.isArray(p.hashes) ? [...new Set(p.hashes)] : [p.hash];
    if (!hashes.length || hashes.length > 500 || hashes.some(hash => typeof hash !== 'string' || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(hash))) throw new Error('Invalid torrent selection');
    if (hashes.length > 1 && !['pause', 'resume', 'remove', 'recheck', 'increasePrio', 'decreasePrio', 'topPrio', 'bottomPrio'].includes(p.action)) throw new Error('This action applies to one torrent at a time.');
    if (p.action === 'folder' || p.action === 'copy-magnet') {
      const items = await client.qbit('torrents/info', { hashes: hashes[0] }); const torrent = items[0];
      if (!torrent) throw new Error('Torrent was removed. Refresh downloads.');
      if (p.action === 'copy-magnet') { const magnet = U.magnet(torrent.magnet_uri || 'magnet:?xt=urn:btih:' + hashes[0]); if (!magnet) throw new Error('No magnet link is available for this torrent.'); await clipboard.writeText(magnet.url); }
      else { const folder = String(torrent.save_path || ''); if (!path.isAbsolute(folder) || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error('The download folder is unavailable.'); const error = await shell.openPath(folder); if (error) throw new Error('Could not open the download folder. ' + error); }
      return { ok: true };
    }
    if (p.action === 'when-done') {
      if (!['', 'play', 'queue'].includes(p.value)) throw new Error('Choose what happens when the download finishes.');
      automation.setAction(hashes[0], p.value, String(p.title || '')); return { ok: true };
    }
    if (p.action === 'rename-file') {
      const files = await client.qbit('torrents/files', { hash: hashes[0] });
      const file = files.find((f, i) => (f.index ?? i) === Number(p.index));
      if (!file || !String(file.name || '')) throw new Error('File no longer exists');
      if (/[/\\]/.test(String(p.name || ''))) throw new Error('Enter a file name without folders.');
      const name = String(p.name || '').replace(/[\x00-\x1f<>:"|?*]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 255);
      if (!name || /^\.+$/.test(name) || name.includes('..')) throw new Error('Enter a valid file name.');
      const oldPath = String(file.name).replace(/\\/g, '/');
      if (oldPath.includes('../') || oldPath.startsWith('/') || /^[a-z]:/i.test(oldPath)) throw new Error('Invalid file selection');
      const dir = oldPath.includes('/') ? oldPath.slice(0, oldPath.lastIndexOf('/') + 1) : '';
      if (dir + name === oldPath) return { ok: true, unchanged: true };
      await client.qbit('torrents/renameFile', { hash: hashes[0], oldPath, newPath: dir + name }, true);
      return { ok: true };
    }
    if (p.action === 'delete-file') {
      const files = await client.qbit('torrents/files', { hash: hashes[0] });
      const file = files.find((f, i) => (f.index ?? i) === Number(p.index));
      if (!file || !String(file.name || '')) throw new Error('File no longer exists');
      // Skip first so the client stops touching the file, then wipe its bytes.
      // Older clients list files without an index: their id is the position.
      await client.qbit('torrents/filePrio', { hash: hashes[0], id: String(file.index ?? files.indexOf(file)), priority: '0' }, true);
      let freed = 0;
      try {
        const { full } = await resolveFile(hashes[0], Number(p.index));
        freed = fs.statSync(full).size;
        fs.unlinkSync(full);
      } catch (e) { if (!/not available|no longer exists/i.test(e.message)) throw e; }
      return { ok: true, freed };
    }
    const routes = { pause: version >= 5 ? 'stop' : 'pause', resume: version >= 5 ? 'start' : 'resume', remove: 'delete', recheck: 'recheck', reannounce: 'reannounce', force: 'setForceStart', limit: 'setDownloadLimit', uplimit: 'setUploadLimit', files: 'filePrio', increasePrio: 'increasePrio', decreasePrio: 'decreasePrio', topPrio: 'topPrio', bottomPrio: 'bottomPrio' };
    const route = routes[p.action]; if (!route) throw new Error('Unknown download action');
    const params = p.action === 'files' ? { hash: hashes[0], id: String(p.ids || ''), priority: String(p.priority) } : { hashes: hashes.join('|') };
    if (p.action === 'remove') { if (p.deleteFiles !== undefined && typeof p.deleteFiles !== 'boolean') throw new Error('Choose whether downloaded files should be deleted.'); params.deleteFiles = String(p.deleteFiles === true); }
    if (p.action === 'force') { if (typeof p.value !== 'boolean') throw new Error('Invalid force start option'); params.value = String(p.value); }
    if (p.action === 'limit' || p.action === 'uplimit') { if (!Number.isSafeInteger(p.limit) || p.limit < 0) throw new Error('Enter a non-negative whole-number speed limit.'); params.limit = String(p.limit); }
    if (p.action === 'resume') automation.userResumed(hashes);
    if (p.action === 'files' && (!/^(\d+)(\|\d+)*$/.test(params.id) || ![0, 1, 6, 7].includes(Number(p.priority)))) throw new Error('Invalid file selection');
    await client.qbit('torrents/' + route, params, true); if (p.action === 'remove') recentAdds.clear(); return { ok: true };
  });
  handle('file-action', p => downloadFile(p.hash, p.index, p.action));
  // What each Deck slot holds, for the slot picker. Falls back to a plain 1–9 list.
  async function deckSlots() {
    const main = getMain(), fallback = { max: 9, layout: 1, active: 0, slots: Array.from({ length: 9 }, () => ({ label: '', busy: false, playing: false })), unknown: true };
    if (!main || main.isDestroyed()) return fallback;
    try {
      const info = await main.webContents.executeJavaScript('(window.__deck25 && window.__deck25.slotsInfo) ? window.__deck25.slotsInfo() : null', true);
      if (!info || !Number.isInteger(info.max) || info.max < 1 || info.max > 32 || !Array.isArray(info.slots)) return fallback;
      const clamp = n => Number.isInteger(n) && n >= 0 && n < info.max ? n : 0;
      return { max: info.max, layout: Math.max(1, Math.min(info.max, Number(info.layout) || 1)), active: clamp(info.active), slots: info.slots.slice(0, info.max).map(s => ({ label: String(s?.label || '').slice(0, 120), busy: !!s?.busy, playing: !!s?.playing })) };
    } catch (_) { return fallback; }
  }
  handle('deck-slots', async () => ({ ok: true, ...await deckSlots() }));
  handle('play-slot', async p => {
    const slot = Number(p.slot), max = (await deckSlots()).max;
    if (!Number.isInteger(slot) || slot < 0 || slot >= max) throw new Error('Choose a slot between 1 and ' + max + '.');
    let url = '', title = '';
    if (p.hash !== undefined) {
      if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(p.hash)) throw new Error('Invalid torrent');
      if (p.index === undefined) {
        // First finished media file in the torrent.
        const items = await client.qbit('torrents/info', { hashes: p.hash });
        const t = items[0]; if (!t) throw new Error('Torrent was removed. Refresh downloads.');
        const files = await client.qbit('torrents/files', { hash: p.hash });
        const base = path.resolve(t.save_path || '');
        let realBase = '';
        try { realBase = fs.realpathSync(base); } catch (_) {}
        const hit = files.map((f, i) => ({ ...f, index: f.index ?? i, name: String(f.name || '') }))
          .filter(f => /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|mp3|m4a|aac|flac|ogg|opus|wav|wma)$/i.test(f.name) && !(f.progress < 1) && !/(?:^|[/\\])\.\.(?:[/\\]|$)|^(?:[/\\]|[a-z]:)/i.test(f.name))
          .map(f => ({ ...f, full: path.resolve(base, f.name) }))
          .filter(f => {
            if (!isInsideRoot(base, f.full) || !fs.existsSync(f.full) || !realBase) return false;
            try { return isInsideRoot(realBase, fs.realpathSync(f.full)); } catch (_) { return false; }
          })[0];
        if (!hit) throw new Error('No finished media file to play yet.');
        url = require('url').pathToFileURL(hit.full).href; title = path.basename(hit.name);
      } else {
        const { full, file } = await resolveFile(p.hash, p.index);
        if (!(file.progress >= 1)) throw new Error('Wait for this file to finish downloading before playing.');
        url = require('url').pathToFileURL(full).href; title = path.basename(file.name);
      }
    } else {
      url = String(p.url || ''); title = String(p.title || '').slice(0, 300);
      if (!url || url.length > 4000 || !stream.identity(url)) throw new Error('This address cannot be played in Deck.');
    }
    const main = getMain(); if (!main || main.isDestroyed()) throw new Error('The main Deck window is unavailable.');
    const item=stream.identity(url);if(item)await stream.use(main.webContents.id+':'+slot,url);if(item)main.webContents.send('deck-torrent-media',{url,identity:'file:deck-torrent/'+item.hash+'/'+item.index,slot});
    main.webContents.send('deck-remote-cmd', { type: 'load', url, title, slot });
    main.show(); main.focus();
    return { ok: true, slot: slot + 1 };
  });
  handle('play-direct', async p => {
    const slot = Number(p.slot), max = (await deckSlots()).max;
    if (!Number.isInteger(slot) || slot < 0 || slot >= max) throw new Error('Choose a slot between 1 and ' + max + '.');
    const url = String(p.url || '');
    let u; try { u = new URL(url); } catch (_) { throw new Error('Invalid file address.'); }
    if (u.protocol !== 'https:' || !(u.hostname === 'archive.org' || u.hostname.endsWith('.archive.org')) || url.length > 4000) throw new Error('Only https Internet Archive file links can play directly.');
    const title = String(p.title || '').slice(0, 300);
    const main = getMain(); if (!main || main.isDestroyed()) throw new Error('The main Deck window is unavailable.');
    main.webContents.send('deck-remote-cmd', { type: 'load', url, title, slot });
    main.show(); main.focus();
    return { ok: true, slot: slot + 1 };
  });
  handle('download-file', async p => {
    const { isPublicHostResolved } = require('./fetch-public');
    const isArchiveHttps = (parsed) => parsed && parsed.protocol === 'https:' && (parsed.hostname === 'archive.org' || parsed.hostname.endsWith('.archive.org'));
    const url = String(p.url || '');
    let u; try { u = new URL(url); } catch (_) { throw new Error('Invalid file address.'); }
    if (!isArchiveHttps(u) || url.length > 4000) throw new Error('Only https Internet Archive file links can download directly.');
    if (!(await isPublicHostResolved(u.hostname))) throw new Error('Download blocked: host resolved to a private address.');
    const name = String(p.name || decodeURIComponent(u.pathname.split('/').pop() || 'file')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180).replace(/[. ]+$/, '') || 'file';
    const saved = await dialog.showSaveDialog(win, { title: 'Save Archive file', defaultPath: name });
    if (saved.canceled || !saved.filePath) return { ok: true, cancelled: true };
    const sig = AbortSignal.timeout ? AbortSignal.timeout(600000) : undefined;
    let curUrl = u.href;
    let res = null;
    for (let hop = 0; hop <= 6; hop++) {
      let hopU;
      try { hopU = new URL(curUrl); } catch (_) { throw new Error('Invalid redirect address.'); }
      if (!isArchiveHttps(hopU) || hopU.href.length > 4000 || !(await isPublicHostResolved(hopU.hostname))) {
        throw new Error('Download blocked: redirect left https Internet Archive or resolved to a private host.');
      }
      const r = await siteFetch(hopU.href, { redirect: 'manual', signal: sig });
      if (!r) throw new Error('Download failed.');
      const loc = r.headers?.get?.('location');
      if ([301, 302, 303, 307, 308].includes(r.status) && loc) {
        try { await r.body?.cancel?.(); } catch (_) {}
        if (hop === 6) throw new Error('Download redirected too many times.');
        curUrl = new URL(loc, hopU.href).href;
        continue;
      }
      res = r;
      break;
    }
    if (!res) throw new Error('Download failed.');
    if (res.ok === false && res.status) {
      try { await res.body?.cancel?.(); } catch (_) {}
      throw new Error('Download failed (HTTP ' + res.status + ').');
    }
    let freeBytes = null;
    try { const st = fs.statfsSync(path.dirname(saved.filePath) || '.'); freeBytes = BigInt(st.bavail) * BigInt(st.bsize); } catch (_) {}
    const declared = Number(res.headers?.get?.('content-length') || 0);
    if (freeBytes !== null && declared > 0 && BigInt(declared) > freeBytes) {
      try { await res.body?.cancel?.(); } catch (_) {}
      throw new Error('Not enough free disk space for this file (needs ' + (Math.round(declared / 10737418) / 100) + ' GB).');
    }
    const out = fs.createWriteStream(saved.filePath);
    let outErr = null;
    let reader = null;
    const outClosed = new Promise(resolve => {
      if (out.closed) resolve();
      else out.once('close', resolve);
    });
    const done = new Promise((resolve, reject) => {
      out.once('finish', resolve);
      out.once('error', err => { outErr = err; reject(err); });
    });
    done.catch(() => {});
    const waitDrain = () => new Promise((resolve, reject) => {
      if (outErr) { reject(outErr); return; }
      if (out.destroyed || out.closed) { reject(new Error('Write stream closed unexpectedly.')); return; }
      const cleanup = () => {
        out.removeListener('drain', onDrain);
        out.removeListener('error', onErr);
        out.removeListener('close', onClose);
      };
      const onDrain = () => { cleanup(); resolve(); };
      const onErr = (err) => { cleanup(); reject(err); };
      const onClose = () => { cleanup(); reject(outErr || new Error('Write stream closed unexpectedly.')); };
      out.once('drain', onDrain);
      out.once('error', onErr);
      out.once('close', onClose);
    });
    try {
      if (res.body && typeof res.body.getReader === 'function') {
        reader = res.body.getReader();
        let written = 0;
        for (;;) {
          if (outErr) throw outErr;
          const { done: end, value } = await reader.read();
          if (end) break;
          if (outErr) throw outErr;
          written += value.byteLength;
          if (freeBytes !== null && BigInt(written) > freeBytes) throw new Error('Download stopped: disk full.');
          if (!out.write(Buffer.from(value))) await waitDrain();
        }
        out.end();
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        if (freeBytes !== null && BigInt(buf.length) > freeBytes) throw new Error('Download stopped: disk full.');
        out.end(buf);
      }
      await done;
    } catch (e) {
      try { if (reader) await reader.cancel(); else await res.body?.cancel?.(); } catch (_) {}
      try { out.destroy(); } catch (_) {}
      try { await outClosed; } catch (_) {}
      try { await fs.promises.unlink(saved.filePath); } catch (_) {}
      throw e;
    }
    return { ok: true, path: saved.filePath };
  });
  handle('stream-start', async p => {
    const context=priorities.context();if(p.connection&&p.connection!==context.scope)throw Error('Download client changed. Reopen the file list for the current connection.');
    if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(p.hash)) throw new Error('Invalid torrent');
    if (!/\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp)$/i.test(String(p.name || ''))) throw new Error('Streaming supports video files.');
    const { full, file, files } = await resolveFile(p.hash, p.index,context.client);
    if(Number(file.priority)===0&&file.progress<1)throw Error('This file is excluded. Select it for downloading before starting a stream.');
    const expected = Number.isFinite(file.size) ? file.size : -1;
    // Piece states cover the whole torrent: the file's bytes start after
    // every file before it (torrent order).
    let offset = 0;
    for (const f of files.slice(0, Math.max(0, files.indexOf(file)))) offset += Number(f.size) || 0;
    const firstPiece = Array.isArray(file.piece_range) && Number.isSafeInteger(file.piece_range[0]) ? file.piece_range[0] : null;
    return stream.start(p.hash, p.index, full, expected, { offset, firstPiece },context);
  });
  handle('stream-stop', p => stream.stop(p.hash, p.index,p.url));
  handle('watch-plan',async p=>{const connection=planScope();if(p.connection&&p.connection!==connection)throw Error('Download client changed. Close and reopen the watch plan for the current connection.');const hash=U.hashOf(p.hash);if(!hash)throw Error('Invalid torrent');if(p.indices!==undefined)await priorities.plan(hash,p.indices);const rows=await priorities.preview(hash);if(planScope()!==connection)throw Error('Download client changed. Reopen the watch plan.');return {ok:true,connection,indices:priorities.state().plans?.[hash]||[],priorities:rows};});
  const duplicateRoots=new Set();
  handle('duplicate-folder',async()=>{const result=await dialog.showOpenDialog(win,{title:'Compare local media with downloads',properties:['openDirectory']});if(result.canceled)return {ok:true,cancelled:true};const root=fs.realpathSync(result.filePaths[0]);duplicateRoots.add(root);return {ok:true,path:root};});
  handle('duplicates',async p=>{
    if(p.verify)return duplicateIndex.verify(p.verify);
    const first=await DD.inventory(frozenClient(),'Configured qBittorrent'),rows=first.rows;let truncated=first.truncated;
    if(p.otherUrl){const settings={qbitUrl:U.localURL(p.otherUrl),username:String(p.username||'admin')},password=String(p.password||'');if(settings.qbitUrl===config().qbitUrl)throw Error('Choose a different client address to compare.');const other=require('./torrent-client').create({config:()=>settings,secret:()=>password});const extra=await DD.inventory(other,'Other qBittorrent');rows.push(...extra.rows);truncated||=extra.truncated;}
    if(p.folder){const root=fs.realpathSync(p.folder);if(!duplicateRoots.has(root))throw Error('Choose the comparison folder using the folder picker.');const extra=DD.local(root);rows.push(...extra.rows);truncated||=extra.truncated;}
    return {ok:true,groups:duplicateIndex.scan(rows),files:rows.length,truncated,coverage:'Configured qBittorrent, optional second qBittorrent client, and explicitly chosen local folder. Names and sizes are candidates only.'};
  });

  async function fileImage(p) {
    const { full, file } = await resolveFile(p.hash, p.index);
    const frame = Number.isInteger(p.frame) ? p.frame : 0;
    const frames = Number.isInteger(p.frames) ? p.frames : 1;
    const set = Number.isInteger(p.set) ? p.set : 0;
    if (frame < 0 || frames < 1 || frames > 20 || frame >= frames || set < 0 || set > 99) throw new Error('Invalid preview frame');
    if (!(file.progress >= 1)) throw new Error('Preview becomes available when this file finishes downloading.');
    if (!/\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp|png|jpe?g|gif|webp|bmp|tiff?|avif|heic)$/i.test(full)) throw new Error('No content preview is available for this file type.');
    const isVideo = /\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|ogv|3gp)$/i.test(full);
    if (!isVideo && frame > 0) throw new Error('This file has a single preview.');
    const LM = require('./local-media');
    if (isVideo && (frames > 1 || set > 0)) {
      const dur = await LM.probeDurationCached(full);
      if (dur) {
        const at = LM.frameTimes(dur, frames, set)[frame];
        const result = await LM.makeFrame(full, path.join(app.getPath('userData'), 'torrent-thumbnails'), electron.nativeImage, at, set);
        if (result.ok) return { ...result, title: path.basename(file.name) + ' · frame ' + (frame + 1) + ' of ' + frames };
      } else if (frame > 0) return { ok: true, unavailable: true };
    }
    if (p.full === true && /\.(png|jpe?g|gif|webp|bmp)$/i.test(full) && fs.statSync(full).size <= 12 * 1024 * 1024) {
      const image = electron.nativeImage.createFromBuffer(fs.readFileSync(full)), size = image.getSize();
      if (!image.isEmpty() && size.width * size.height <= 24000000) return { ok: true, data: image.toDataURL(), title: path.basename(file.name) };
    }
    const result = await require('./local-media').makeThumb(full, path.join(app.getPath('userData'), 'torrent-thumbnails'), electron.nativeImage);
    return result.ok ? { ...result, title: path.basename(file.name) } : { ok: true, unavailable: true };
  }
  handle('file-thumbnail', fileImage);
  async function photo(p) {
    if (p.hash) return fileImage({ ...p, full: true });
    const row = getRecord(p.id), index = Number(p.index);
    if (!Number.isInteger(index) || !row.images?.[index] || p.url !== undefined && row.images[index] !== p.url) throw new Error('This preview changed. Refresh the row.');
    return { ok: true, title: row.title, data: await imageClient.load(row.images[index], true) };
  }
  handle('save-photo', async p => {
    const result = await photo(p); if (!result.data) throw new Error('No image is available to save.');
    const name = String(result.title || 'Screenshot').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120).replace(/[. ]+$/, '') || 'Screenshot';
    const saved = await dialog.showSaveDialog(win, { title: 'Save image copy', defaultPath: name + '.png', filters: [{ name: 'PNG image', extensions: ['png'] }] });
    if (saved.canceled || !saved.filePath) return { ok: true, cancelled: true };
    fs.writeFileSync(saved.filePath, electron.nativeImage.createFromDataURL(result.data).toPNG()); return { ok: true };
  });
  handle('copy-photo', async p => { const result = await photo(p); if (!result.data) throw new Error('No image is available to copy.'); clipboard.writeImage(electron.nativeImage.createFromDataURL(result.data)); return { ok: true }; });
  handle('verify', p => verify(p.source, p.id));
  handle('open-qbit', () => { const exe = qbitPath(); if (!exe) throw new Error('qBittorrent was not found. Install it, then retry.'); const child = cp.spawn(exe, [], { detached: true, windowsHide: true, stdio: 'ignore' }); child.on('error', () => {}); child.unref(); return { ok: true }; });
  handle('helper', async () => { await helper.setup(); const r = await connect('jackett'); return { ...r, config: publicConfig() }; });
  handle('configure-source', async p => {
    const source = availableCatalog.find(s => s.id === p.id); if (!source || source.type !== 'public') throw new Error('Add this source in your search helper if it requires an account.');
    const route = 'api/v2.0/indexers/' + p.id.slice(8) + '/config'; const form = await client.jackett(route);
    const response = await client.jackett(route, Array.isArray(form) ? form : [], true);
    if (response?.result === 'error' || response?.error) throw new Error(response.error || 'The source could not be added.');
    if (!config().enabled.includes(p.id)) config().enabled.push(p.id); save(); return { ok: true };
  });
  handle('helper-window', () => {
    const url = U.localURL(config().jackettUrl);
    if (helperWin && !helperWin.isDestroyed()) { helperWin.show(); helperWin.focus(); return { ok: true, reused: true }; }
    const browser = new BrowserWindow({ width: 1050, height: 760, title: 'Deck — Search helper settings', autoHideMenuBar: true, backgroundColor: themeBg(), webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:deck-search-helper' } });
    helperWin = browser;
    browser.on('closed', () => { if (helperWin === browser) helperWin = null; });
    trackChild(browser); browser.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    browser.webContents.on('will-navigate', (e, value) => { try { if (new URL(value).origin !== url) e.preventDefault(); } catch (_) { e.preventDefault(); } });
    browser.loadURL(url + '/UI/Dashboard'); return { ok: true };
  });
  function closeAll() {
    for (const w of [siteWindow, helperWin, win]) {
      try { if (w && !w.isDestroyed()) w.close(); } catch (_) {}
    }
    siteWindow = null;
    helperWin = null;
    win = null;
  }
  app.once('will-quit', () => { fileMonitorStopped = true; clearTimeout(watchTimer); watchTimer = null; clearInterval(trayTimer); clearInterval(selectionTimer); closeAll(); helper.stop(); automation.stop(); stream.close().catch(()=>{}); for (const j of jobs.values()) j.controller.abort(); });
  // Completion actions and auto-pause run whether or not the window is open.
  automation.schedule();
  // Credentials can only be decrypted once the app is ready.
  app.whenReady().then(() => { config(); }).catch(() => {});
  return { open, close: closeAll, closeAll, sources, searchStart, searchPoll, config: publicConfig, pushTheme, streamCoverage: url => stream.coverage(url),streamUse:(owner,url)=>stream.use(owner,url),streamRelease:prefix=>stream.releasePrefix(prefix),prepareQuit:()=>stream.releaseAll() };
}
module.exports = { create, matchSelection };
