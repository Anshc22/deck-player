const { app, BrowserWindow, Menu, ipcMain, Tray, nativeImage, shell, session, globalShortcut, screen, powerSaveBlocker, webFrameMain, dialog } = require('electron');
require('./main-modules/menu-pointer').install({app,BrowserWindow});
const DECK_EDITION = app.isPackaged ? (require('./package.json').deckEdition || 'standard') : (process.env.DECK_EDITION || 'torrents');
const TORRENT_EDITION = DECK_EDITION === 'torrents';
if (TORRENT_EDITION && app.isPackaged) {
  app.setName('Deck Torrents');
  if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', require('path').join(app.getPath('appData'), 'Deck Torrents'));
}
// Handlers by channel, so windows that were open at the last quit can be
// reopened through the same code paths as a click (window-places).
// Every ipcMain.handle channel is deny-by-default for non-Deck origins.
const uiOrigin = require('./main-modules/ui-origin');
function isTrustedDeckEvent(e) {
  try {
    if (!e || !e.sender) return false;
    if (e.senderFrame && e.sender.mainFrame && e.senderFrame !== e.sender.mainFrame) return false;
    const u = (e.senderFrame && e.senderFrame.url) || (typeof e.sender.getURL === 'function' ? e.sender.getURL() : '');
    return uiOrigin.isUIURL(u);
  } catch (_) {
    return false;
  }
}
const DECK_HANDLERS = {};
{
  const __h = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (ch, fn) => {
    DECK_HANDLERS[ch] = fn;
    return __h(ch, (event, ...args) => {
      if (!isTrustedDeckEvent(event)) return { ok: false, error: 'Deck window required' };
      return fn(event, ...args);
    });
  };
}
const places = require('./main-modules/window-places').create({ app, screen, ipcMain });
const streamHeaders = require('./main-modules/stream-headers');
const mediaSources = require('./main-modules/media-sources');
const playable = require('./main-modules/playable');
const { safePublicFetch, readBoundedBuffer, isPublicHostResolved: deckIsPublicHostResolved } = require('./main-modules/link-check');
const twitchHelixShim = require('./main-modules/twitch-helix-shim');
const sharedWork = require('./main-modules/shared-work').register(ipcMain, {app,isUIURL:uiOrigin.isUIURL});
// Only public metadata/feed reads share results; playback and writes bypass it.
{ const handle=ipcMain.handle.bind(ipcMain),reads=new Set(['yt-video-info','yt-video-details','chan-preview','twitch-public','feed-fetch','mem-snapshot']);
  ipcMain.handle=(channel,fn)=>handle(channel,reads.has(channel)?(event,...args)=>{
    if(!isTrustedDeckEvent(event))return {ok:false,error:'Deck window required'};
    if(!uiOrigin.isUIURL(event.senderFrame?.url||event.sender.getURL()))return fn(event,...args);
    if(args.some(value=>value&&typeof value==='object'&&(value.force||value.refresh)))return fn(event,...args);
    return sharedWork.read(channel,args,()=>fn(event,...args),channel==='feed-fetch'?30000:channel==='mem-snapshot'?500:5000);
  }:fn);
}
const youtubeDescription = require('./main-modules/youtube-description');
require('./main-modules/youtube-storyboards').register({ipcMain,net:require('electron').net});
const youtubeTranscript = require('./main-modules/youtube-transcript');
// Mitigate disk_cache invalid size noise
// Parts the memory panel can turn off (read before the app is ready).
const memPrefs = require('./main-modules/mem-monitor').readPrefs(app);
try {
  // Disable unused Chrome services and BackForwardCache (SPA reloads never need BFCache,
  // which otherwise retains full previous documents + decoded bitmaps in Tab RAM).
  const disabledFeats = ['DiskCacheLimit', 'BackForwardCache', 'MediaRouter', 'OptimizationHints', 'Translate'];
  if (memPrefs.noSpare) disabledFeats.push('SpareRendererForSitePerProcess');
  app.commandLine.appendSwitch('disable-features', disabledFeats.join(','));
  // Let V8 shrink idle heap pages back to the OS without throttling active playback.
  const prevJsFlags = app.commandLine.getSwitchValue('js-flags') || '';
  if (!/--memory-reducer\b/.test(prevJsFlags)) {
    app.commandLine.appendSwitch('js-flags', (prevJsFlags ? prevJsFlags + ' ' : '') + '--memory-reducer');
  }
} catch (_) {}
// Taskbar grouping + Windows toast notifications
try { if (process.platform === 'win32') app.setAppUserModelId(TORRENT_EDITION ? 'app.deck.player.torrents' : 'app.deck.player'); } catch (_) {}
// Let embedded players (Spotify/Twitch/etc.) start audio on a real click
// without an extra prior gesture inside each guest.
try {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  // Disable QUIC (HTTP/3 over UDP 443) so YouTube/stream media uses TCP TLS 1.3.
  // ISP GGC cache nodes suffer 13-20 s mid-stream QUIC stalls (~1-5 Mbps) on
  // multi-MB SABR chunks that sustain 110-160 Mbps over TCP on the same host.
  app.commandLine.appendSwitch('disable-quic');
} catch (_) {}
// video.audioTracks for files with several audio tracks (track picker).
try { app.commandLine.appendSwitch('enable-blink-features', 'AudioVideoTracks'); } catch (_) {}
const path = require('path');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { URL } = require('url');

const SETTINGS_PATH = path.join(app.getPath('userData'), 'deck-settings.json');
const TOKENS_PATH = path.join(app.getPath('userData'), 'deck-oauth-tokens.json');
// Capture Electron's unmodified UA before SPOTIFY_UA overwrites app.userAgentFallback
// so Google sign-in windows (google-signin.js, yt-browser-login) can restore it.
const ELECTRON_HONEST_UA = String((app && app.userAgentFallback) || '');
// Plain Chrome UA matching the running Chromium version (keeps User-Agent in
// sync with Sec-CH-UA client hints while stripping Electron/Deck tokens and
// normalizing bare ARM64 `(Windows NT 10.0)` so YouTube SABR serves full speed).
const SPOTIFY_UA = (() => {
  const base = ELECTRON_HONEST_UA
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*(?:deck-player|Deck)\/[^\s]+/gi, '')
    .replace(/\(Windows NT 10\.0\)/, '(Windows NT 10.0; Win64; x64)')
    .replace(/\s+/g, ' ').trim();
  return /Chrome\/\d+/i.test(base) ? base : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';
})();
try { if (app) app.userAgentFallback = SPOTIFY_UA; } catch (_) {}

const DEFAULT_SETTINGS = {
  startMinimized: false,
  minimizeToTray: false,
  startOnBoot: false,
  autoResume: true,
  autoStartIfLive: false,
  restoreLayout: true,
  defaultLayout: 1,
  maxConcurrent: 4,
  autoQuality: true,
  uiScale: 1,
  highContrast: false,
  twitchClientId: '',
  twitchClientSecret: '',
  updateChannel: 'stable',
  updateRepo: '',
  aiKey: '',
  aiVaultJson: '',
  youtubeApiKey: '',
  youtubeClientId: '',
  youtubeClientSecret: '',
  notifyLive: true,
  // Two independent channels: Deck pop-ups (also the live in-app toast) and
  // native Windows notifications. Both may be on at once.
  notificationPlacement: 'app',
  notifyDeck: true,
  notifySystem: false,
  notifPosition: 'bottom-right',
  notifToastSecs: 5,
  notifPopupSecs: 10,
  chatReadOnly: false,
  libraryCollapsed: false,
  spotifyClientId: '',
  spotifyClientSecret: '',
  kickClientId: '',
  kickClientSecret: '',
  speedYoutube: 1,
  speedLocal: 1,
  defaultQualityYoutube: 'auto',
  defaultQualityTwitch: 'auto',
  defaultQualityKick: 'auto',
  seekSeconds: 10,
  seekBackSeconds: 10,
  seekFwdSeconds: 10,
  mediaSaveDir: '',
  // Ask where to save each screenshot / recording (Windows Save dialog).
  askSaveLocation: true,
  // Local automation API (REST + events) on 127.0.0.1:19235, token-gated.
  restApi: true
};

// Deck-owned notification windows can sit in any corner or centred edge.
// Native Windows toasts use the OS position and ignore this.
const NOTIF_POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left', 'bottom-center', 'top-center'];
function deckNotifPosition(value) {
  const v = String(value || '');
  return NOTIF_POSITIONS.includes(v) ? v : 'bottom-right';
}

// Built-in credentials (optional): the app OWNER pastes their developer-app
// IDs/secrets here once, rebuilds, and then every user just clicks Connect —
// no Settings entry needed. Google/Twitch/Spotify all mandate a registered
// app, so pure keyless OAuth is impossible; this is the closest it gets.
// Leave empty to require per-user Settings entry (current behaviour).
const BUILTIN_CREDENTIALS = {
  twitchClientId: '',
  twitchClientSecret: '',
  youtubeClientId: '',
  youtubeClientSecret: '',
  youtubeApiKey: '',
  spotifyClientId: '',
  spotifyClientSecret: '',
  kickClientId: '',
  kickClientSecret: ''
};
function deckCred(name) {
  try {
    const fromSettings = String((settings && settings[name]) || '').trim();
    if (fromSettings) return fromSettings;
    const built = String((BUILTIN_CREDENTIALS && BUILTIN_CREDENTIALS[name]) || '').trim();
    if (built) return built;
  } catch (_) {}
  return '';
}

const SENSITIVE_SETTINGS_KEYS = [
  'twitchClientSecret',
  'youtubeApiKey',
  'youtubeClientSecret',
  'spotifyClientSecret',
  'kickClientSecret',
  'restApiToken',
  'aiKey',
  'aiVaultJson'
];
const TOKEN_PROVIDERS = ['twitch', 'youtube', 'spotify', 'kick'];
const ENC_PREFIX = 'enc:v1:';
// isTrustedDeckEvent is defined at the top of main.js and applied to all ipcMain.handle channels.

function canUseSafeStorage() {
  try {
    const { safeStorage } = require('electron');
    return !!(app && typeof app.isReady === 'function' && app.isReady() && safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable());
  } catch (_) {
    return false;
  }
}

function encryptSecretValue(plain) {
  const s = String(plain || '');
  if (!s || s.startsWith(ENC_PREFIX) || !canUseSafeStorage()) return s;
  try {
    const { safeStorage } = require('electron');
    return ENC_PREFIX + safeStorage.encryptString(s).toString('base64');
  } catch (_) {
    return s;
  }
}

function decryptSecretValue(stored) {
  const s = String(stored || '');
  if (!s) return { value: '', encrypted: false, pending: false };
  if (!s.startsWith(ENC_PREFIX)) return { value: s, encrypted: false, pending: false };
  if (!canUseSafeStorage()) return { value: '', encrypted: true, pending: true };
  try {
    const { safeStorage } = require('electron');
    return { value: safeStorage.decryptString(Buffer.from(s.slice(ENC_PREFIX.length), 'base64')), encrypted: true, pending: false };
  } catch (_) {
    return { value: '', encrypted: true, pending: false };
  }
}

let settingsHasPendingSecrets = false;
let tokensHasPendingSecrets = false;
function loadSettings() {
  let s, stored = null, needsMigration = false;
  settingsHasPendingSecrets = false;
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      stored = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
      s = { ...DEFAULT_SETTINGS, ...stored };
    } else {
      s = { ...DEFAULT_SETTINGS };
    }
  } catch (e) {
    s = { ...DEFAULT_SETTINGS };
  }
  try {
    if (stored && typeof stored === 'object') {
      SENSITIVE_SETTINGS_KEYS.forEach((k) => {
        if (typeof stored[k] === 'string' && stored[k]) {
          const dec = decryptSecretValue(stored[k]);
          s[k] = dec.value;
          if (dec.pending) settingsHasPendingSecrets = true;
          if (!dec.encrypted && dec.value && canUseSafeStorage()) needsMigration = true;
        }
      });
    }
  } catch (_) {}
  // Older builds stored a single app/system placement. Do not silently flip
  // someone who chose Windows back to Deck just because defaults were merged.
  try {
    if (stored && typeof stored === 'object' && !('notifyDeck' in stored) && !('notifySystem' in stored)) {
      s.notifySystem = s.notificationPlacement === 'system';
      s.notifyDeck = !s.notifySystem;
    }
  } catch (e) {}
  s.notifyDeck = s.notifyDeck !== false;
  s.notifySystem = s.notifySystem === true;
  s.notifPosition = deckNotifPosition(s.notifPosition);
  // Built-in owner credentials fill blanks so users just click Connect.
  try {
    ['twitchClientId', 'twitchClientSecret', 'youtubeApiKey', 'youtubeClientId', 'youtubeClientSecret', 'spotifyClientId', 'spotifyClientSecret', 'kickClientId', 'kickClientSecret'].forEach(k => {
      if (!String(s[k] || '').trim() && BUILTIN_CREDENTIALS && String(BUILTIN_CREDENTIALS[k] || '').trim()) {
        s[k] = String(BUILTIN_CREDENTIALS[k]).trim();
      }
    });
  } catch (e) {}
  if (needsMigration && stored) {
    try { saveSettings({ ...DEFAULT_SETTINGS, ...stored, ...Object.fromEntries(SENSITIVE_SETTINGS_KEYS.filter(k => typeof stored[k] === 'string' && stored[k]).map(k => [k, s[k]])) }); } catch (_) {}
  }
  return s;
}
function saveSettings(s) {
  const toDisk = { ...s };
  let priorRaw = null;
  if (!canUseSafeStorage()) {
    try { if (fs.existsSync(SETTINGS_PATH)) priorRaw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')); } catch (_) {}
  }
  try {
    SENSITIVE_SETTINGS_KEYS.forEach((k) => {
      if (typeof toDisk[k] === 'string' && toDisk[k]) {
        toDisk[k] = encryptSecretValue(toDisk[k]);
      } else if (!toDisk[k] && priorRaw && typeof priorRaw[k] === 'string' && priorRaw[k].startsWith(ENC_PREFIX)) {
        // Never wipe an encrypted secret on disk while safeStorage is not yet ready.
        toDisk[k] = priorRaw[k];
      }
    });
  } catch (_) {}
  saveJsonAtomic(SETTINGS_PATH, toDisk);
}
function saveJsonAtomic(file, data) {
  const text = JSON.stringify(data, null, 2);
  const temporary = file + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(temporary, text, { encoding: 'utf8', flush: true });
    fs.renameSync(temporary, file);
  } catch (e) {
    try { fs.unlinkSync(temporary); } catch (_) {}
    // Keep the previous complete file when writing or renaming fails.
    // A direct-write fallback can truncate it before reporting a disk error.
    throw e;
  }
}

function loadTokens() {
  tokensHasPendingSecrets = false;
  try {
    if (fs.existsSync(TOKENS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
      if (raw && typeof raw === 'object') {
        if (typeof raw.__encrypted === 'string' && raw.__encrypted.startsWith(ENC_PREFIX)) {
          const dec = decryptSecretValue(raw.__encrypted);
          if (dec.pending) tokensHasPendingSecrets = true;
          if (dec.value) return JSON.parse(dec.value);
          return { twitch: null, youtube: null };
        }
        let needsMigration = false;
        const out = { ...raw };
        TOKEN_PROVIDERS.forEach((prov) => {
          const entry = raw[prov];
          if (entry && typeof entry === 'object') {
            const copy = { ...entry };
            ['access_token', 'refresh_token'].forEach((field) => {
              if (typeof copy[field] === 'string' && copy[field]) {
                const dec = decryptSecretValue(copy[field]);
                copy[field] = dec.value;
                if (dec.pending) tokensHasPendingSecrets = true;
                if (!dec.encrypted && dec.value && canUseSafeStorage()) needsMigration = true;
              }
            });
            out[prov] = copy;
          }
        });
        if (needsMigration) {
          try { saveTokens(out); } catch (_) {}
        }
        return out;
      }
    }
  } catch (e) {}
  return { twitch: null, youtube: null, spotify: null, kick: null };
}
// A failed write must not fail the sign-in or refresh that produced the
// tokens: they stay valid in memory for this session.
function saveTokens(t, fromCloudSync) {
  try {
    const toDisk = { ...(t || {}) };
    let priorRaw = null;
    if (!canUseSafeStorage()) {
      try { if (fs.existsSync(TOKENS_PATH)) priorRaw = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8')); } catch (_) {}
    }
    TOKEN_PROVIDERS.forEach((prov) => {
      const entry = toDisk[prov];
      if (entry && typeof entry === 'object') {
        const copy = { ...entry };
        if (!fromCloudSync && !copy.updatedAt) copy.updatedAt = Date.now();
        ['access_token', 'refresh_token'].forEach((field) => {
          if (typeof copy[field] === 'string' && copy[field]) {
            copy[field] = encryptSecretValue(copy[field]);
          } else if (!copy[field] && priorRaw && priorRaw[prov] && typeof priorRaw[prov][field] === 'string' && priorRaw[prov][field].startsWith(ENC_PREFIX)) {
            copy[field] = priorRaw[prov][field];
          }
        });
        toDisk[prov] = copy;
      }
    });
    saveJsonAtomic(TOKENS_PATH, toDisk);
    if (!fromCloudSync && typeof cloudSync !== 'undefined' && cloudSync && typeof cloudSync.notifyOAuthUpdated === 'function') {
      cloudSync.notifyOAuthUpdated().catch(() => {});
    }
  } catch (e) { console.warn('save tokens:', e && e.message); }
}

let settings = loadSettings();
let tokens = loadTokens();
try {
  app.whenReady().then(() => {
    try { session.defaultSession.setUserAgent(SPOTIFY_UA); } catch (_) {}
    try { app.on('session-created', (ses) => { try { ses.setUserAgent(SPOTIFY_UA); } catch (_) {} }); } catch (_) {}
    if (settingsHasPendingSecrets) { try { settings = { ...DEFAULT_SETTINGS, ...loadSettings() }; } catch (_) {} }
    if (tokensHasPendingSecrets) { try { tokens = loadTokens(); } catch (_) {} }
  });
} catch (_) {}
let mainWindow;
// X feed webviews (own cookie jar, link steering): main-modules/x-feed.js
const xFeed = require('./main-modules/x-feed').create({ app, ipcMain, session, getMainWindow: () => mainWindow });
const socialFeeds = require('./main-modules/social-feed').create({ app, ipcMain, session, getMainWindow: () => mainWindow });
let scrobblerRuntime = null;
let cloudSyncAuthWin = null;
const YT_AUTH_COOKIE_RE = /^(?:SAPISID|APISID|HSID|SSID|SID|SIDCC|LOGIN_INFO|__Secure-1PSID|__Secure-3PSID|__Secure-1PAPISID|__Secure-3PAPISID|__Secure-1PSIDTS|__Secure-3PSIDTS|__Secure-1PSIDCC|__Secure-3PSIDCC)$/;
const YT_SESSION_NOISE_COOKIE_RE = /^(?:VISITOR_INFO1_LIVE|VISITOR_PRIVACY_METADATA|YSC|__Secure-YNID|__Secure-ROLLOUT_TOKEN|__Secure-BUCKET|GPS)$/;
function hasYouTubeAuthCookies(cookies) {
  const ytNames = new Set((cookies || []).filter(c => c && /(?:^|\.)youtube\.com$/i.test(String(c.domain || ''))).map(c => c.name));
  const hasLogin = ytNames.has('LOGIN_INFO') || ytNames.has('SID') || ytNames.has('SAPISID');
  const hasSecure = ytNames.has('__Secure-1PSID') || ytNames.has('__Secure-3PSID') || ytNames.has('__Secure-3PAPISID');
  return hasLogin && hasSecure;
}
async function purgeBrokenYouTubeCookies(sessions, opts) {
  let removed = 0;
  const forceLoggedOut = !!(opts && opts.forceLoggedOutPurge);
  for (const ses of (sessions || [])) {
    if (!ses || !ses.cookies) continue;
    try {
      const all = await ses.cookies.get({});
      const ytGoogle = (all || []).filter(c => c && /(?:^|\.)youtube\.com$|(?:^|\.)google\.com$/i.test(String(c.domain || '')));
      if (!ytGoogle.length) continue;
      const genuinelySignedIn = hasYouTubeAuthCookies(ytGoogle);
      const hasAnyAuth = ytGoogle.some(c => YT_AUTH_COOKIE_RE.test(String(c.name || '')));
      // Purge when: (a) partial/poisoned auth cookies exist while YouTube is not genuinely signed in,
      // or (b) YouTube itself rendered LOGGED_IN===false during a playback error ("Something went wrong").
      if (genuinelySignedIn && !forceLoggedOut) continue;
      if (!hasAnyAuth && !forceLoggedOut) continue;
      let sesRemoved = 0;
      for (const c of ytGoogle) {
        const name = String(c.name || '');
        const isYtDomain = /(?:^|\.)youtube\.com$/i.test(String(c.domain || ''));
        const shouldDrop = YT_AUTH_COOKIE_RE.test(name) || (isYtDomain && YT_SESSION_NOISE_COOKIE_RE.test(name));
        if (!shouldDrop) continue;
        const cleanDomain = String(c.domain).replace(/^\./, '');
        const url = (c.secure ? 'https://' : 'http://') + cleanDomain + (c.path || '/');
        try { await ses.cookies.remove(url, name); sesRemoved++; } catch (_) {}
      }
      if (sesRemoved > 0) {
        removed += sesRemoved;
        try { await ses.cookies.flushStore(); } catch (_) {}
      }
    } catch (_) {}
  }
  return removed;
}
async function readPlatformCookies(domainRe, isSignedInFn, keepNameRe) {
  try {
    const readFrom = async (ses) => {
      const all = await ses.cookies.get({});
      const matched = (all || []).filter(c => c && domainRe.test(String(c.domain || '')));
      if (!isSignedInFn(matched)) return { signedIn: false, cookies: [] };
      const nowSec = Date.now() / 1000;
      const filtered = keepNameRe ? matched.filter(c => keepNameRe.test(String(c.name || ''))) : matched;
      const source = filtered.length ? filtered : matched;
      const cookies = source
        .filter(c => !c.expirationDate || c.expirationDate > nowSec)
        .map(c => ({
          name: String(c.name || ''),
          value: String(c.value || ''),
          domain: String(c.domain || ''),
          path: String(c.path || '/'),
          secure: !!c.secure,
          httpOnly: !!c.httpOnly,
          sameSite: c.sameSite || 'unspecified',
          // Round expirationDate to nearest day so minor TTL refreshes don't churn sync hashes.
          expirationDate: c.expirationDate ? Math.floor(c.expirationDate / 86400) * 86400 : null
        }))
        .filter(c => c.name && c.domain)
        .sort((a, b) => (a.domain + '|' + a.path + '|' + a.name).localeCompare(b.domain + '|' + b.path + '|' + b.name));
      return { signedIn: true, cookies };
    };
    const primary = await readFrom(session.defaultSession);
    if (primary.signedIn) return primary;
    try { return await readFrom(session.fromPartition('persist:web')); } catch (_) { return primary; }
  } catch (_) { return { signedIn: false, cookies: [] }; }
}
async function applyPlatformCookies(payload, providerName) {
  try {
    if (!payload || !payload.signedIn || !Array.isArray(payload.cookies) || !payload.cookies.length) return false;
    const nowSec = Date.now() / 1000;
    const targets = [session.defaultSession];
    try { targets.push(session.fromPartition('persist:web')); } catch (_) {}
    let applied = 0;
    for (const ses of targets) {
      let sesApplied = 0;
      for (const c of payload.cookies) {
        if (!c || !c.name || !c.domain) continue;
        if (c.expirationDate && c.expirationDate <= nowSec) continue;
        const cleanDomain = String(c.domain).replace(/^\./, '');
        const url = (c.secure ? 'https://' : 'http://') + cleanDomain + (c.path || '/');
        const details = {
          url,
          name: c.name,
          value: c.value || '',
          path: c.path || '/',
          secure: !!c.secure,
          httpOnly: !!c.httpOnly
        };
        if (c.sameSite && ['unspecified', 'no_restriction', 'lax', 'strict'].includes(c.sameSite)) details.sameSite = c.sameSite;
        if (String(c.domain).startsWith('.') && !c.name.startsWith('__Host-')) details.domain = c.domain;
        if (c.expirationDate) details.expirationDate = c.expirationDate;
        try { await ses.cookies.set(details); sesApplied++; } catch (_) {}
      }
      if (sesApplied > 0) {
        applied += sesApplied;
        try { await ses.cookies.flushStore(); } catch (_) {}
      }
    }
    if (applied > 0 && mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.webContents.send('deck-signin-done', { provider: providerName }); } catch (_) {}
    }
    return applied > 0;
  } catch (_) { return false; }
}
const cloudSync = require('./main-modules/supabase-sync').create({
  userDataDir: app.getPath('userData'),
  safeStorage: { canUse: canUseSafeStorage, encrypt: encryptSecretValue, decrypt: decryptSecretValue },
  getSettings: () => ({ ...DEFAULT_SETTINGS, ...loadSettings() }),
  saveSettingsPatch: (patch) => {
    try {
      settings = { ...DEFAULT_SETTINGS, ...loadSettings(), ...(patch || {}) };
      saveSettings(settings);
    } catch (_) {}
  },
  getOAuthTokens: () => ({ ...(tokens || {}) }),
  saveOAuthTokens: (next) => {
    tokens = Object.assign(tokens || {}, next || {});
    saveTokens(tokens, true);
  },
  getYtCookies: async () => readPlatformCookies(/(?:^|\.)youtube\.com$|(?:^|\.)google\.com$/i, hasYouTubeAuthCookies, /^(?:SAPISID|APISID|HSID|SSID|SID|SIDCC|LOGIN_INFO|__Secure-1PSID|__Secure-3PSID|__Secure-1PAPISID|__Secure-3PAPISID|__Secure-1PSIDTS|__Secure-3PSIDTS|__Secure-1PSIDCC|__Secure-3PSIDCC)$/),
  // Google's rotating/device-bound YouTube auth cookies (__Secure-*PSIDTS, SIDCC)
  // cannot be replayed across Windows PCs without poisoning YouTube SABR playback
  // ("ump.spsrejectfailure" / "Something went wrong"). Keep YouTube sign-in per-device
  // on Desktop; still publish valid cookies so Android companion can read them if needed.
  setYtCookies: async () => false,
  getTwitchCookies: async () => readPlatformCookies(/(?:^|\.)twitch\.tv$/i, (all) => {
    const names = new Set(all.map(c => c.name));
    return ['auth-token', 'twilight-user', 'persistent'].some(n => names.has(n));
  }, /^(?:auth-token|twilight-user|login|persistent|api_token|name|sudo)$/),
  setTwitchCookies: async (payload) => applyPlatformCookies(payload, 'twitch-browser'),
  getKickCookies: async () => readPlatformCookies(/(?:^|\.)kick\.com$/i, (all) => {
    const names = Array.from(new Set(all.map(c => String(c.name || ''))));
    return names.some(n => n === 'session_token' || n === 'kick_session' || n === 'auth_token' || n.startsWith('remember_web_'));
  }, /^(?:session_token|kick_session|auth_token|XSRF-TOKEN|remember_web_.*)$/i),
  setKickCookies: async (payload) => applyPlatformCookies(payload, 'kick-browser'),
  getScrobbleConfig: () => (scrobblerRuntime && typeof scrobblerRuntime.getConfig === 'function' ? scrobblerRuntime.getConfig() : null),
  saveScrobbleTokens: (sc) => {
    if (!scrobblerRuntime || typeof scrobblerRuntime.setConfig !== 'function' || !sc) return;
    const patch = {};
    if (sc.traktAccessToken) patch.trakt = { accessToken: sc.traktAccessToken };
    if (sc.malAccessToken) patch.mal = { accessToken: sc.malAccessToken };
    if (Object.keys(patch).length) scrobblerRuntime.setConfig(patch);
  },
  openAuthWindow: (authUrl, onClosed) => {
    try {
      if (cloudSyncAuthWin && !cloudSyncAuthWin.isDestroyed()) { try { cloudSyncAuthWin.close(); } catch (_) {} }
      const win = new BrowserWindow({
        width: 520, height: 680, title: 'Sign in to Deck Cloud Sync', autoHideMenuBar: true,
        parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
      });
      const isCloudAuthUrl = (u) => {
        try {
          const p = new URL(String(u || ''));
          if (p.protocol === 'http:' && (p.hostname === '127.0.0.1' || p.hostname === 'localhost')) return true;
          if (p.protocol !== 'https:') return false;
          const h = p.hostname.toLowerCase();
          return h.endsWith('.supabase.co') || h === 'accounts.google.com' || h.endsWith('.google.com') || h.endsWith('.gstatic.com') || h.endsWith('.googleusercontent.com');
        } catch (_) { return false; }
      };
      try {
        win.webContents.setWindowOpenHandler(({ url }) => (isCloudAuthUrl(url)
          ? { action: 'allow', overrideBrowserWindowOptions: { width: 500, height: 660, autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } } }
          : { action: 'deny' }));
        win.webContents.on('will-navigate', (ev, url) => { if (!isCloudAuthUrl(url)) ev.preventDefault(); });
      } catch (_) {}
      cloudSyncAuthWin = win;
      win.on('closed', () => { if (cloudSyncAuthWin === win) cloudSyncAuthWin = null; try { if (typeof onClosed === 'function') onClosed(); } catch (_) {} });
      win.loadURL(authUrl).catch(() => {});
      return () => { try { if (win && !win.isDestroyed()) win.close(); } catch (_) {} };
    } catch (_) { if (typeof onClosed === 'function') onClosed(); return () => {}; }
  },
  onStatusChange: (status) => {
    try {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('cloud-sync-status', status);
      }
    } catch (_) {}
  }
});
const websiteBrowser = require('./main-modules/website-browser').create({app,session,ipcMain,BrowserWindow,Menu,clipboard:require('electron').clipboard,shell,webContents:require('electron').webContents,dialog:require('electron').dialog,nativeImage});
let chatWindow = null;
let localServer;
let tray = null;
let transcriptionRuntime = null;
let transcriptionBackgroundNotice = false;
let isMini = false;
let pinOnTop = false;
let normalBounds = null;
let serverPort = 0;
let uiOriginInstalled = false;

// Deck-owned child windows (chat wall, video wall, PiP, Spotify login). The
// renderer uses this to avoid treating focus/visibility loss caused by OUR
// windows as "app went to background" (which used to pause the video).
let deckChildWindows = 0;
function deckCloseAllChildWindows() {
  try {
    if (typeof panelWindows !== 'undefined' && panelWindows) {
      Array.from(panelWindows.values()).forEach((w) => { try { if (w && !w.isDestroyed()) w.close(); } catch (_) {} });
      try { panelWindows.clear(); } catch (_) {}
    }
  } catch (_) {}
  try {
    if (typeof chapterWindow !== 'undefined' && chapterWindow && typeof chapterWindow.close === 'function') chapterWindow.close();
  } catch (_) {}
  try {
    if (typeof playQueueWindow !== 'undefined' && playQueueWindow && typeof playQueueWindow.close === 'function') playQueueWindow.close();
  } catch (_) {}
  try {
    const ww = require('./main-modules/workspace-windows');
    if (ww && typeof ww.closeAll === 'function') ww.closeAll();
  } catch (_) {}
  try {
    if (typeof torrentBrowser !== 'undefined' && torrentBrowser && typeof torrentBrowser.closeAll === 'function') torrentBrowser.closeAll();
  } catch (_) {}
  try {
    if (typeof xFeed !== 'undefined' && xFeed && typeof xFeed.closeAll === 'function') xFeed.closeAll();
  } catch (_) {}
  try {
    if (typeof socialFeeds !== 'undefined' && socialFeeds && typeof socialFeeds.closeAll === 'function') socialFeeds.closeAll();
  } catch (_) {}
  try {
    if (cloudSyncAuthWin && !cloudSyncAuthWin.isDestroyed()) cloudSyncAuthWin.close();
    cloudSyncAuthWin = null;
  } catch (_) {}
  try {
    if (typeof deckWindow !== 'undefined' && deckWindow && !deckWindow.isDestroyed()) deckWindow.close();
  } catch (_) {}
  try {
    if (typeof pipWindows !== 'undefined' && pipWindows) {
      Array.from(pipWindows.values()).forEach((w) => { try { if (w && !w.isDestroyed()) w.close(); } catch (_) {} });
      try { pipWindows.clear(); } catch (_) {}
    }
  } catch (_) {}
  try {
    if (typeof pipWindow !== 'undefined' && pipWindow && !pipWindow.isDestroyed()) pipWindow.close();
  } catch (_) {}
  try {
    if (typeof chatWindow !== 'undefined' && chatWindow && !chatWindow.isDestroyed()) chatWindow.close();
  } catch (_) {}
  try {
    if (typeof spotifyLoginWin !== 'undefined' && spotifyLoginWin && !spotifyLoginWin.isDestroyed()) spotifyLoginWin.close();
  } catch (_) {}
  // Chat popouts live in their own module (own window map).
  try {
    const cp = require('./main-modules/chat-popout');
    if (cp && typeof cp.closeAll === 'function') cp.closeAll();
  } catch (_) {}
}
function deckChildWindowChanged(delta) {
  try {
    deckChildWindows = Math.max(0, deckChildWindows + (Number(delta) || 0));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('deck-child-window', { open: deckChildWindows > 0 });
    }
  } catch (_) {}
}
function deckTrackChildWindow(win) {
  try { deckChildWindowChanged(1); } catch (_) {}
  try {
    win.on('closed', () => { try { deckChildWindowChanged(-1); } catch (_) {} });
  } catch (_) {}
  return win;
}

// OAuth pending state
const oauthPending = {
  twitch: null,
  youtube: null,
  spotify: null,
  kick: null
};

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pkcePair() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

let cachedAppIcon = null;
function loadAppIcon() {
  if (cachedAppIcon) return cachedAppIcon;
  // Best first: build/icon.ico is the multi-resolution icon the installer uses
  // (assets/icons/icon.ico is a small single-size fallback and looks blurry on
  // the taskbar / alt-tab), then the 256px PNGs.
  const candidates = [
    path.join(__dirname, 'build', 'icon.ico'),
    path.join(__dirname, 'assets', 'icons', 'icon-256.png'),
    path.join(__dirname, 'assets', 'icons', 'icon.png'),
    path.join(__dirname, 'assets', 'icons', 'icon.ico'),
    path.join(__dirname, 'assets', 'icons', 'tray-icon.png')
  ];
  for (const p of candidates) {
    try {
      // Buffer first: createFromPath can't read inside app.asar on some
      // builds, which left packaged windows/tray with no icon (generic
      // taskbar tile). readFileSync handles asar paths transparently.
      const buf = fs.readFileSync(p);
      if (buf && buf.length) {
        const img = nativeImage.createFromBuffer(buf);
        if (!img.isEmpty()) { cachedAppIcon = img; return img; }
      }
    } catch (e) {}
    try {
      if (fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) { cachedAppIcon = img; return img; }
      }
    } catch (e) {}
  }
  return nativeImage.createEmpty();
}
// Every Deck window carries the app icon. Windows only shows what a window was
// created with, so secondary windows (PiP, torrent site, browser popups) that
// never pass `icon` fall back to Electron's default atom tile in the taskbar.
let deckWindowIconImage;
function deckWindowIcon() {
  if (deckWindowIconImage === undefined) {
    try { deckWindowIconImage = loadAppIcon(); } catch (_) { deckWindowIconImage = nativeImage.createEmpty(); }
  }
  return deckWindowIconImage;
}
try {
  app.on('browser-window-created', (_evt, win) => {
    try {
      const img = deckWindowIcon();
      if (img && !img.isEmpty()) win.setIcon(img);
    } catch (_) {}
  });
} catch (_) {}

// ——— YouTube live-check helpers (module scope: used by yt-video-live AND
// yt-channel-live handlers, which live in different scopes) ———
// /channel/UC… pages can be rate-limited while @handle pages still answer.
const ytHandles = require('./main-modules/yt-handles');
const YT_CHECK_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
async function ytFetchWatchHtml(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': YT_CHECK_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Accept: 'text/html'
      }
    });
    return { html: await res.text(), finalUrl: String(res.url || url), status: res.status };
  } finally {
    clearTimeout(timer);
  }
}
// Verifies a video ID is live RIGHT NOW (not a premiere/trailer/upcoming).
// Returns { live, viewers } — viewers is CONCURRENT (liveStreamingDetails),
// never the total viewCount (which misleads on live streams).
// Concurrent viewers on a live watch page. YouTube dropped
// "concurrentViewers" (2026): the count now sits in the live view-count
// renderer ("796 watching now" / originalViewCount next to isLive:true).
function ytLiveViewersFromHtml(html) {
  try {
    let m = html.match(/"concurrentViewers"\s*:\s*"?([\d,]+)/);
    if (m) return parseInt(String(m[1]).replace(/,/g, ''), 10);
    m = html.match(/"videoViewCountRenderer"\s*:\s*\{[^{}]*?"viewCount"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([\d,]+)"\s*\}\s*,\s*\{\s*"text"\s*:\s*" watching/);
    if (m) return parseInt(m[1].replace(/,/g, ''), 10);
    m = html.match(/"isLive"\s*:\s*true\s*,\s*"originalViewCount"\s*:\s*"(\d+)"/);
    if (m) return parseInt(m[1], 10);
    m = html.match(/"text"\s*:\s*"([\d,]+)"\s*\}\s*,\s*\{\s*"text"\s*:\s*" watching now"/);
    if (m) return parseInt(m[1].replace(/,/g, ''), 10);
  } catch (_) {}
  return null;
}
function ytVerifyVideoLive(html) {
  const live = /"isLiveNow"\s*:\s*true/.test(html) &&
    (/"isLiveContent"\s*:\s*true/.test(html) || /"liveChatRenderer"|"liveChatContinuation"/.test(html));
  if (!live) return { live: false, viewers: null };
  const v = ytLiveViewersFromHtml(html);
  return { live: true, viewers: v != null && isFinite(v) ? v : null };
}

// Renderer files are revalidated (ETag) instead of re-sent: an unchanged
// response keeps its original response time, which is what lets Chromium
// reuse V8's compiled code for the 4 MB deck.js on the next launch.
const STATIC_TYPES = { '.png': 'image/png', '.ico': 'image/x-icon', '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
let minFresh = null;
function minifiedRendererFresh() {
  if (minFresh === null) {
    try {
      const minPath = path.join(__dirname, 'renderer', 'deck.min.js');
      const devPath = path.join(__dirname, 'renderer', 'deck.js');
      if (!fs.existsSync(minPath)) minFresh = false;
      else if (app.isPackaged && !fs.existsSync(devPath)) minFresh = true;
      else minFresh = fs.statSync(minPath).mtimeMs >= fs.statSync(devPath).mtimeMs;
    } catch (_) { minFresh = false; }
  }
  return minFresh;
}
const STATIC_CACHE = new Map();
const STATIC_CACHE_EXTS = new Set(['.html', '.js', '.css', '.woff2', '.svg']);
function staticHeaders(ext, st, etag) {
  const head = {
    'Content-Type': STATIC_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
    'Last-Modified': st.mtime.toUTCString()
  };
  if (ext === '.html') {
    head['X-Frame-Options'] = 'DENY';
    head['Content-Security-Policy'] = "frame-ancestors 'none'";
  }
  if (ext === '.svg') {
    head['Content-Security-Policy'] = "default-src 'none'; sandbox";
  }
  if (ext === '.woff2') head['Access-Control-Allow-Origin'] = '*';
  return head;
}
function prewarmStaticAssets() {
  const dir = path.join(__dirname, 'renderer');
  const jsRel = (app.isPackaged || process.env.DECK_SERVE_MIN === '1') && minifiedRendererFresh() ? 'deck.min.js' : 'deck.js';
  const files = [
    path.join(dir, 'index.html'),
    path.join(dir, 'shared', 'head-bundle.js'),
    path.join(dir, jsRel),
    path.join(dir, 'shared', 'action-icons.css'),
    path.join(dir, 'shared', 'data-table.css'),
    path.join(dir, 'shared', 'tooltips.css')
  ];
  for (const fp of files) {
    fs.stat(fp, (err, st) => {
      if (err || !st.isFile()) return;
      const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
      const ext = path.extname(fp).toLowerCase();
      fs.readFile(fp, (err2, data) => {
        if (!err2) STATIC_CACHE.set(fp, { mtimeMs: st.mtimeMs, size: st.size, etag, head: staticHeaders(ext, st, etag), data });
      });
    });
  }
}
function serveStatic(req, res, filePath, missing) {
  const ext = path.extname(filePath).toLowerCase();
  const cached = STATIC_CACHE.get(filePath);
  if (cached && app.isPackaged) {
    if (req.headers['if-none-match'] === cached.etag) { res.writeHead(304, cached.head); res.end(); return; }
    res.writeHead(200, cached.head);
    res.end(cached.data);
    return;
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { missing(); return; }
    const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      if (req.headers['if-none-match'] === cached.etag) { res.writeHead(304, cached.head); res.end(); return; }
      res.writeHead(200, cached.head);
      res.end(cached.data);
      return;
    }
    const head = staticHeaders(ext, st, etag);
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); res.end(); return; }
    fs.readFile(filePath, (err2, data) => {
      if (err2) { missing(); return; }
      if (STATIC_CACHE_EXTS.has(ext) && STATIC_CACHE.size < 40 && data.length <= 10 * 1024 * 1024) {
        STATIC_CACHE.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, etag, head, data });
      }
      res.writeHead(200, head);
      res.end(data);
    });
  });
}

function isLocalHostHeader(hostHeader) {
  const h = String(hostHeader || '').trim().toLowerCase();
  if (!h) return true;
  return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(h);
}
function oauthStateValid(u, pending) {
  if (!pending || !pending.state) return false;
  const got = String(u.searchParams.get('state') || '');
  if (!got || got.length !== pending.state.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(got, 'utf8'), Buffer.from(pending.state, 'utf8')); }
  catch (_) { return false; }
}
const RENDERER_ROOT = path.resolve(__dirname, 'renderer');
const STATIC_ASSET_ALLOW = new Set(['build/icon.ico', 'assets/icons/icon-256.png', 'assets/icons/icon.png', 'assets/icons/icon.ico', 'assets/icons/tray-icon.png']);
let deckPlayerVersions = null;
function resolveSafeRendererFile(relPath) {
  let clean;
  try { clean = decodeURIComponent(String(relPath || '')).replace(/^\/+/, ''); } catch (_) { return null; }
  if (!clean || clean.includes('\0')) return null;
  const norm = clean.replace(/\\/g, '/');
  if (norm.split('/').includes('..')) return null;
  if ((norm === 'vendor/hls.min.js' || norm === 'vendor/dash.all.min.js') && deckPlayerVersions && deckPlayerVersions.resolveVendorFile) {
    const override = deckPlayerVersions.resolveVendorFile(path.basename(norm));
    if (override) return override;
  }
  if (STATIC_ASSET_ALLOW.has(norm)) return path.resolve(__dirname, norm);
  const full = path.resolve(RENDERER_ROOT, norm);
  const rootPrefix = (process.platform === 'win32' ? RENDERER_ROOT.toLowerCase() : RENDERER_ROOT) + path.sep;
  const fullCmp = process.platform === 'win32' ? full.toLowerCase() : full;
  return fullCmp.startsWith(rootPrefix) ? full : null;
}

function startLocalServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        if (!isLocalHostHeader(req.headers && req.headers.host)) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Forbidden host');
          return;
        }
        const u = new URL(req.url, 'http://127.0.0.1');

        // ——— OAuth callbacks ———
        if (u.pathname === '/oauth/twitch/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.twitch;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          // Twitch uses Device Code Grant; reject unexpected/mismatched auth-code callbacks cleanly.
          if (err || !code || !pending || !pending.redirectUri || !pending.verifier || !oauthStateValid(u, pending)) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">Twitch uses device-code sign-in (or this login expired). Return to Deck and click Connect Twitch.</body></html>');
            return;
          }
          try {
            const body = new URLSearchParams({
              client_id: settings.twitchClientId,
              code,
              grant_type: 'authorization_code',
              redirect_uri: pending.redirectUri,
              code_verifier: pending.verifier
            });
            if (settings.twitchClientSecret) body.set('client_secret', settings.twitchClientSecret);
            const tokenRes = await fetch('https://id.twitch.tv/oauth2/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body
            });
            const tokenJson = await tokenRes.json().catch(() => ({}));
            if (!tokenRes.ok) throw new Error(tokenJson.message || JSON.stringify(tokenJson));
            tokens.twitch = {
              access_token: tokenJson.access_token,
              refresh_token: tokenJson.refresh_token,
              expires_at: Date.now() + (tokenJson.expires_in || 3600) * 1000,
              obtained_at: Date.now()
            };
            saveTokens(tokens);
            oauthPending.twitch = null;
            if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'twitch', connected: true });
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px"><h2>Twitch connected</h2><p>You can close this window and return to Deck.</p></body></html>');
          } catch (e) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';') + '</body></html>');
          }
          return;
        }

        if (u.pathname === '/oauth/youtube/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.youtube;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (err || !code || !pending || !oauthStateValid(u, pending)) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">YouTube auth failed, cancelled, or state mismatch. You can close this window.</body></html>');
            return;
          }
          try {
            const body = new URLSearchParams({
              client_id: settings.youtubeClientId,
              code,
              grant_type: 'authorization_code',
              redirect_uri: pending.redirectUri,
              code_verifier: pending.verifier
            });
            if (settings.youtubeClientSecret) body.set('client_secret', settings.youtubeClientSecret);
            const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body
            });
            const tokenJson = await tokenRes.json().catch(() => ({}));
            if (!tokenRes.ok) throw new Error(tokenJson.error_description || JSON.stringify(tokenJson));
            tokens.youtube = {
              access_token: tokenJson.access_token,
              refresh_token: tokenJson.refresh_token || (tokens.youtube && tokens.youtube.refresh_token),
              expires_at: Date.now() + (tokenJson.expires_in || 3600) * 1000,
              obtained_at: Date.now()
            };
            saveTokens(tokens);
            oauthPending.youtube = null;
            if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'youtube', connected: true });
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px"><h2>YouTube connected</h2><p>You can close this window and return to Deck.</p></body></html>');
          } catch (e) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';') + '</body></html>');
          }
          return;
        }

        if (u.pathname === '/oauth/spotify/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.spotify;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (err || !code || !pending || !oauthStateValid(u, pending)) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">Spotify auth failed, cancelled, or state mismatch. You can close this window.</body></html>');
            return;
          }
          try {
            const body = new URLSearchParams({
              client_id: settings.spotifyClientId,
              code,
              grant_type: 'authorization_code',
              redirect_uri: pending.redirectUri,
              code_verifier: pending.verifier
            });
            const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
            if (settings.spotifyClientSecret) {
              headers.Authorization = 'Basic ' + Buffer.from(settings.spotifyClientId + ':' + settings.spotifyClientSecret).toString('base64');
            }
            const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
              method: 'POST',
              headers,
              body
            });
            const tokenJson = await tokenRes.json().catch(() => ({}));
            if (!tokenRes.ok) throw new Error((tokenJson && (tokenJson.error_description || tokenJson.error)) || JSON.stringify(tokenJson));
            tokens.spotify = {
              access_token: tokenJson.access_token,
              refresh_token: tokenJson.refresh_token || (tokens.spotify && tokens.spotify.refresh_token),
              expires_at: Date.now() + (tokenJson.expires_in || 3600) * 1000,
              obtained_at: Date.now(),
              scope: tokenJson.scope || ''
            };
            saveTokens(tokens);
            oauthPending.spotify = null;
            if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'spotify', connected: true });
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px"><h2>Spotify connected</h2><p>You can close this window and return to Deck.</p></body></html>');
          } catch (e) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';') + '</body></html>');
          }
          return;
        }

        if (u.pathname === '/oauth/kick/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.kick;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (err || !code || !pending || !oauthStateValid(u, pending)) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">Kick auth failed, cancelled, or state mismatch. You can close this window.</body></html>');
            return;
          }
          try {
            const body = new URLSearchParams({
              client_id: deckCred('kickClientId'),
              code,
              grant_type: 'authorization_code',
              redirect_uri: pending.redirectUri,
              code_verifier: pending.verifier
            });
            const ksec = deckCred('kickClientSecret');
            if (ksec) body.set('client_secret', ksec);
            const tokenRes = await fetch('https://id.kick.com/oauth/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
              body
            });
            const tokenJson = await tokenRes.json().catch(() => ({}));
            if (!tokenRes.ok || !tokenJson.access_token) throw new Error((tokenJson && (tokenJson.error_description || tokenJson.error || tokenJson.message)) || ('HTTP ' + tokenRes.status));
            let userName = '';
            try {
              const ur = await fetch('https://api.kick.com/public/v1/users', { headers: { Authorization: 'Bearer ' + tokenJson.access_token, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
              const uj = await ur.json().catch(() => null);
              const u0 = uj && Array.isArray(uj.data) ? uj.data[0] : (uj && uj.data);
              if (u0 && (u0.name || u0.username)) userName = String(u0.name || u0.username);
            } catch (_) {}
            tokens.kick = {
              access_token: tokenJson.access_token,
              refresh_token: tokenJson.refresh_token || (tokens.kick && tokens.kick.refresh_token),
              expires_at: Date.now() + (tokenJson.expires_in || 7200) * 1000,
              obtained_at: Date.now(),
              scope: tokenJson.scope || '',
              user: userName
            };
            saveTokens(tokens);
            oauthPending.kick = null;
            if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'kick', connected: true });
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px"><h2>Kick connected</h2><p>You can close this window and return to Deck.</p></body></html>');
          } catch (e) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';') + '</body></html>');
          }
          return;
        }

        // local files / network shares streamed to the page (Range-capable)
        if (mediaSources.handleHttp(req, res, u)) return;
        if (playable.handleHttp(req, res, u)) return;

        // static files (strictly confined to renderer/ and explicit icon assets)
        let rel = u.pathname === '/' ? '/index.html' : u.pathname;
        if (rel === '/deck.js' && (app.isPackaged || process.env.DECK_SERVE_MIN === '1') && minifiedRendererFresh()) rel = '/deck.min.js';
        const safeFile = resolveSafeRendererFile(rel);
        if (!safeFile) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return; }
        serveStatic(req, res, safeFile, () => { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); });
      } catch (e) {
        try {
          if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end('Internal error');
        } catch (_) {}
      }
    });
    const tryPort = uiOrigin.PORT;
    let settled = false;
    server.once('error', (err) => {
      if (settled) return;
      if (err && err.code === 'EADDRINUSE') {
        console.warn('Port ' + tryPort + ' busy, using random port — update OAuth redirect URLs');
        server.listen(0, '127.0.0.1', () => { settled = true; resolve(server); });
      } else {
        reject(err);
      }
    });
    server.listen(tryPort, '127.0.0.1', () => { settled = true; resolve(server); });
  });
}

ipcMain.handle('yt-video-live', async (_e, videoId) => {
  try {
    const vid = String(videoId || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return { ok: false, error: 'bad video id' };
    const { html, status } = await ytFetchWatchHtml('https://www.youtube.com/watch?v=' + vid);
    const v = ytVerifyVideoLive(html);
    let channelId = null, handle = null;
    try {
      const cm = html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{10,})"/);
      if (cm) channelId = cm[1];
    } catch (_) {}
    const limited = status === 429 || /google\.com\/sorry|unusual traffic/i.test(html.slice(0, 4000));
    // Livestream content at all (live now, scheduled, or a finished stream):
    // the uploads auto-queue never takes these.
    let upcoming = /"isUpcoming"\s*:\s*true/.test(html);
    let liveContent = /"isLiveContent"\s*:\s*true/.test(html) || upcoming;
    const page = !limited && /ytInitialData|"channelId"/.test(html);
    // Watch pages rate-limited: the player API still says whether this is
    // livestream content (it omits isLive when it won't play, so only the
    // content flags are taken from it; live / page keep their meaning).
    let contentKnown = page;
    if (!page) {
      try {
        const pr = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST', signal: AbortSignal.timeout(12000),
          headers: { 'Content-Type': 'application/json', 'User-Agent': YT_CHECK_UA },
          body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20261006.01.00', hl: 'en' } }, videoId: vid })
        });
        const pj = await pr.json().catch(() => null);
        const vd = pj && pj.videoDetails;
        if (vd && vd.videoId === vid) {
          upcoming = !!vd.isUpcoming;
          liveContent = !!vd.isLiveContent || upcoming || !!vd.isLive;
          contentKnown = true;
        }
      } catch (_) {}
    }
    return { ok: true, live: v.live, upcoming, liveContent, contentKnown, viewers: v.viewers, channelId, handle, status, limited, page };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// App access token (client credentials): public, read-only Helix data for
// users who have not signed in. Kept in memory only.
let twitchAppTok = null;
async function twitchAppToken() {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const id = String(settings.twitchClientId || '').trim();
  const secret = String(settings.twitchClientSecret || '').trim();
  if (!id || !secret) return null;
  if (twitchAppTok && twitchAppTok.id === id && Date.now() < twitchAppTok.exp) return twitchAppTok.token;
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) return null;
  twitchAppTok = { id, token: json.access_token, exp: Date.now() + Math.max(60, (json.expires_in || 3600) - 300) * 1000 };
  return twitchAppTok.token;
}

const refreshInflight = { twitch: null, youtube: null, spotify: null, kick: null };
function syncTokensFromDiskIfEmpty(prov) {
  if (!tokens || !tokens[prov] || !tokens[prov].access_token) {
    const disk = loadTokens();
    if (disk && disk[prov] && disk[prov].access_token) tokens[prov] = disk[prov];
  }
}

async function refreshTwitchToken() {
  if (refreshInflight.twitch) return refreshInflight.twitch;
  syncTokensFromDiskIfEmpty('twitch');
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.twitch || !tokens.twitch.access_token) return null;
  if (tokens.twitch.expires_at && Date.now() < tokens.twitch.expires_at - 60000) {
    return tokens.twitch.access_token;
  }
  if (!tokens.twitch.refresh_token) {
    return (!tokens.twitch.expires_at || Date.now() < tokens.twitch.expires_at) ? tokens.twitch.access_token : null;
  }
  refreshInflight.twitch = (async () => {
    try {
      try {
        const pre = await cloudSync.beforeOAuthRefresh('twitch');
        if (pre && pre.updated && tokens.twitch && tokens.twitch.expires_at && Date.now() < tokens.twitch.expires_at - 60000) {
          return tokens.twitch.access_token;
        }
      } catch (_) {}
      const body = new URLSearchParams({
        client_id: String(settings.twitchClientId || '').trim(),
        grant_type: 'refresh_token',
        refresh_token: tokens.twitch.refresh_token
      });
      if (settings.twitchClientSecret) body.set('client_secret', String(settings.twitchClientSecret).trim());
      const res = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(15000)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.access_token) {
        return (tokens.twitch.expires_at && Date.now() < tokens.twitch.expires_at) ? tokens.twitch.access_token : null;
      }
      tokens.twitch.access_token = json.access_token;
      if (json.refresh_token) tokens.twitch.refresh_token = json.refresh_token;
      tokens.twitch.expires_at = Date.now() + (json.expires_in || 3600) * 1000;
      tokens.twitch.updatedAt = Date.now();
      saveTokens(tokens);
      return tokens.twitch.access_token;
    } catch (_) {
      return (tokens.twitch && tokens.twitch.expires_at && Date.now() < tokens.twitch.expires_at) ? tokens.twitch.access_token : null;
    } finally {
      refreshInflight.twitch = null;
    }
  })();
  return refreshInflight.twitch;
}

async function refreshYouTubeToken() {
  if (refreshInflight.youtube) return refreshInflight.youtube;
  syncTokensFromDiskIfEmpty('youtube');
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.youtube || !tokens.youtube.access_token) return null;
  if (tokens.youtube.expires_at && Date.now() < tokens.youtube.expires_at - 60000) {
    return tokens.youtube.access_token;
  }
  if (!tokens.youtube.refresh_token) {
    return (!tokens.youtube.expires_at || Date.now() < tokens.youtube.expires_at) ? tokens.youtube.access_token : null;
  }
  refreshInflight.youtube = (async () => {
    try {
      const body = new URLSearchParams({
        client_id: String(settings.youtubeClientId || '').trim(),
        grant_type: 'refresh_token',
        refresh_token: tokens.youtube.refresh_token
      });
      if (settings.youtubeClientSecret) body.set('client_secret', String(settings.youtubeClientSecret).trim());
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(15000)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.access_token) {
        return (tokens.youtube.expires_at && Date.now() < tokens.youtube.expires_at) ? tokens.youtube.access_token : null;
      }
      tokens.youtube.access_token = json.access_token;
      tokens.youtube.expires_at = Date.now() + (json.expires_in || 3600) * 1000;
      if (json.refresh_token) tokens.youtube.refresh_token = json.refresh_token;
      tokens.youtube.updatedAt = Date.now();
      saveTokens(tokens);
      return tokens.youtube.access_token;
    } catch (_) {
      return (tokens.youtube && tokens.youtube.expires_at && Date.now() < tokens.youtube.expires_at) ? tokens.youtube.access_token : null;
    } finally {
      refreshInflight.youtube = null;
    }
  })();
  return refreshInflight.youtube;
}

async function refreshSpotifyToken() {
  if (refreshInflight.spotify) return refreshInflight.spotify;
  syncTokensFromDiskIfEmpty('spotify');
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.spotify || !tokens.spotify.access_token) return null;
  if (tokens.spotify.expires_at && Date.now() < tokens.spotify.expires_at - 60000) {
    return tokens.spotify.access_token;
  }
  if (!tokens.spotify.refresh_token) {
    return (!tokens.spotify.expires_at || Date.now() < tokens.spotify.expires_at) ? tokens.spotify.access_token : null;
  }
  refreshInflight.spotify = (async () => {
    try {
      try {
        const pre = await cloudSync.beforeOAuthRefresh('spotify');
        if (pre && pre.updated && tokens.spotify && tokens.spotify.expires_at && Date.now() < tokens.spotify.expires_at - 60000) {
          return tokens.spotify.access_token;
        }
      } catch (_) {}
      const body = new URLSearchParams({
        client_id: String(settings.spotifyClientId || '').trim(),
        grant_type: 'refresh_token',
        refresh_token: tokens.spotify.refresh_token
      });
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
      if (settings.spotifyClientSecret) {
        headers.Authorization = 'Basic ' + Buffer.from(String(settings.spotifyClientId).trim() + ':' + String(settings.spotifyClientSecret).trim()).toString('base64');
      }
      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(15000)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.access_token) {
        return (tokens.spotify.expires_at && Date.now() < tokens.spotify.expires_at) ? tokens.spotify.access_token : null;
      }
      tokens.spotify.access_token = json.access_token;
      tokens.spotify.expires_at = Date.now() + (json.expires_in || 3600) * 1000;
      if (json.refresh_token) tokens.spotify.refresh_token = json.refresh_token;
      tokens.spotify.updatedAt = Date.now();
      saveTokens(tokens);
      return tokens.spotify.access_token;
    } catch (_) {
      return (tokens.spotify && tokens.spotify.expires_at && Date.now() < tokens.spotify.expires_at) ? tokens.spotify.access_token : null;
    } finally {
      refreshInflight.spotify = null;
    }
  })();
  return refreshInflight.spotify;
}

async function refreshKickToken() {
  if (refreshInflight.kick) return refreshInflight.kick;
  syncTokensFromDiskIfEmpty('kick');
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.kick || !tokens.kick.access_token) return null;
  if (tokens.kick.expires_at && Date.now() < tokens.kick.expires_at - 60000) {
    return tokens.kick.access_token;
  }
  if (!tokens.kick.refresh_token) {
    return (!tokens.kick.expires_at || Date.now() < tokens.kick.expires_at) ? tokens.kick.access_token : null;
  }
  refreshInflight.kick = (async () => {
    try {
      try {
        const pre = await cloudSync.beforeOAuthRefresh('kick');
        if (pre && pre.updated && tokens.kick && tokens.kick.expires_at && Date.now() < tokens.kick.expires_at - 60000) {
          return tokens.kick.access_token;
        }
      } catch (_) {}
      const body = new URLSearchParams({
        client_id: deckCred('kickClientId'),
        grant_type: 'refresh_token',
        refresh_token: tokens.kick.refresh_token
      });
      const ksec = deckCred('kickClientSecret');
      if (ksec) body.set('client_secret', ksec);
      const res = await fetch('https://id.kick.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(15000)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.access_token) {
        return (tokens.kick.expires_at && Date.now() < tokens.kick.expires_at) ? tokens.kick.access_token : null;
      }
      tokens.kick.access_token = json.access_token;
      tokens.kick.expires_at = Date.now() + (json.expires_in || 7200) * 1000;
      if (json.refresh_token) tokens.kick.refresh_token = json.refresh_token;
      tokens.kick.updatedAt = Date.now();
      saveTokens(tokens);
      return tokens.kick.access_token;
    } catch (_) {
      return (tokens.kick && tokens.kick.expires_at && Date.now() < tokens.kick.expires_at) ? tokens.kick.access_token : null;
    } finally {
      refreshInflight.kick = null;
    }
  })();
  return refreshInflight.kick;
}

function createTray() {
  const icon = loadAppIcon();
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'icons', 'tray-icon.png')) : icon);
  try { trayBaseIcon = icon.isEmpty() ? tray.getImage() : icon; } catch (_) { trayBaseIcon = icon; }
  tray.setToolTip('Deck');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Deck', click: () => places.focus('main') },
    { label: 'Mini player', click: () => { if (mainWindow) mainWindow.webContents.send('toggle-mini-from-tray'); } },
    { type: 'separator' },
    { label: 'Play / pause', click: () => { deckTrayAction('play-pause'); } },
    { label: 'Mute all', click: () => { deckTrayAction('mute-all'); } },
    { label: 'Next in queue', click: () => { deckTrayAction('queue-next'); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } }
  ]));
  tray.on('double-click', () => places.focus('main'));
  // Single click: when favorites are live, open the live list; otherwise focus.
  tray.on('click', () => {
    try {
      if (trayLiveCount > 0 && mainWindow && !mainWindow.isDestroyed()) {
        places.focus('main');
        mainWindow.webContents.send('show-live-list', { count: trayLiveCount });
      } else if (mainWindow && !mainWindow.isDestroyed()) places.focus('main');
    } catch (_) {}
  });
}
// Tray live indicator: red dot on the icon + "Deck — N live" tooltip.
let trayBaseIcon = null;
let trayLiveCount = 0;
function trayBadgedIcon() {
  const base = (trayBaseIcon && !trayBaseIcon.isEmpty()) ? trayBaseIcon : loadAppIcon();
  const img = base.resize({ width: 32, height: 32 });
  try {
    const bmp = img.toBitmap();
    const W = 32, cx = 25, cy = 7, r = 6;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) { const o = (y * W + x) * 4; bmp[o] = 0; bmp[o + 1] = 0; bmp[o + 2] = 255; bmp[o + 3] = 255; }
    }
    const out = nativeImage.createFromBitmap(bmp, { width: W, height: W });
    if (!out.isEmpty()) return out;
  } catch (_) {}
  return img;
}
function deckTrayAction(id) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-remote-cmd', { type: 'action', id });
  } catch (_) {}
}

function applyLoginItem() {
  try {
    if (!require('./main-modules/os-integrations').canRegister(app, process.execPath)) return;
    app.setLoginItemSettings({ openAtLogin: !!settings.startOnBoot, path: process.execPath });
  } catch (e) {}
}

async function createWindow() {
  localServer = await startLocalServer();
  prewarmStaticAssets();
  serverPort = localServer.address().port;
  // Only needed when the UI port was taken: intercepted responses skip the
  // HTTP cache, which stops Chromium reusing compiled deck.js between launches
  // and routes every http request in the session through a JS handler.
  if (!uiOriginInstalled && String(serverPort) !== new URL(uiOrigin.ORIGIN).port) {
    uiOrigin.install(require('electron'), () => serverPort);
    uiOriginInstalled = true;
  }
  const appIcon = loadAppIcon();

  const mainPlace = places.get('main');
  const mainFit = places.fit(mainPlace);
  const mainWasMaximized = !!(mainPlace && mainPlace.max);
  const bootThemeBg = (() => {
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'deck-theme-boot.json'), 'utf8'));
      if (saved && typeof saved.bg === 'string' && /^#[0-9a-f]{6}$/i.test(saved.bg)) return saved.bg;
    } catch (_) {}
    return '#12151a';
  })();
  mainWindow = new BrowserWindow({
    width: mainFit ? mainFit.width : 1280,
    height: mainFit ? mainFit.height : 900,
    ...(mainFit ? { x: mainFit.x, y: mainFit.y } : {}),
    minWidth: 480,
    minHeight: 320,
    backgroundColor: bootThemeBg,
    title: 'Deck',
    icon: appIcon.isEmpty() ? undefined : appIcon,
    autoHideMenuBar: true,
    // Custom in-app titlebar (renderer draws it): no OS chrome on the main
    // window. Resize borders/snap are kept (thickFrame default). Secondary
    // windows (PiP, chat, wall, panels) keep their native frames.
    frame: false,
    // Shown on ready-to-show (below): no blank frame while deck.js boots.
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      // Media deck: rAF/timer throttling when the window is occluded or in the
      // background stalls audio-only playback, the stats sampler and the health
      // watchdog. Keep the renderer at full speed; the app already tracks real
      // background state via the deck-bg-state IPC above.
      backgroundThrottling: false,
      // Cache compiled deck.js from the first run (no "seen twice" heuristic).
      v8CacheOptions: 'bypassHeatCheck',
      preload: path.join(__dirname, 'preload.js')
    }
  });

  places.track('main', mainWindow, { kind: 'main' });
  // Maximizing a hidden window shows it at once (blank); do it with the first
  // paint instead. A renderer that never reports ready still gets a window.
  let mainShown = false;
  const showMain = () => {
    if (mainShown || !mainWindow || mainWindow.isDestroyed()) return;
    mainShown = true;
    if (settings.startMinimized) return;
    try { if (mainWasMaximized && mainWindow.maximize) mainWindow.maximize(); } catch (_) {}
    places.focus('main');
  };
  mainWindow.once('ready-to-show', showMain);
  setTimeout(showMain, 8000);
  if (mainWasMaximized && settings.startMinimized && mainWindow.maximize) {
    try { mainWindow.maximize(); mainWindow.hide(); } catch (_) {}
  }
  mainWindow.loadURL(uiOrigin.ORIGIN + '/');
  // Defer OS menu/tray/login-item setup until after Chromium begins loading index.html.
  setImmediate(() => {
    try {
      const isMac = process.platform === 'darwin';
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        ...(isMac ? [{ label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] }] : []),
        { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
        { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }] },
        { label: 'Window', submenu: [{ role: 'minimize' }, { label: 'Close Window', accelerator: isMac ? 'Cmd+Shift+W' : 'Ctrl+Shift+W', click: () => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close(); } catch (_) {} } }] }
      ]));
      createTray();
      applyLoginItem();
    } catch (_) {}
  });
  // Reopen the PiPs / wall / control deck / pop-outs that were open last time.
  mainWindow.webContents.once('did-finish-load', () => { setTimeout(() => { try { places.restoreOpen(DECK_HANDLERS); } catch (_) {} }, 1500); });

  // Authoritative background state. The page's own document.hidden flips when
  // the window is merely OCCLUDED (any app opening on top of Deck, e.g. the
  // Spotify desktop app), which used to pause playback for no reason. Only a
  // real minimize/hide counts as backgrounded.
  const emitBgState = () => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const minimized = mainWindow.isMinimized();
      const visible = mainWindow.isVisible();
      mainWindow.webContents.send('deck-bg-state', {
        hidden: minimized || !visible,
        focused: mainWindow.isFocused(),
        visible,
        minimized
      });
    } catch (_) {}
  };
  ['minimize', 'restore', 'maximize', 'unmaximize', 'show', 'hide', 'focus', 'blur'].forEach((ev) => {
    try { mainWindow.on(ev, emitBgState); } catch (_) {}
  });
  // Minimize-to-tray: minimizing hides the window instead of parking it on the
  // taskbar (tray icon + menu stay: Show, Play/pause, Next, Quit).
  try {
    mainWindow.on('minimize', () => {
      try { if (settings.minimizeToTray && mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); } catch (_) {}
    });
  } catch (_) {}
  // Esc backstop: keys swallowed by a focused embed iframe never reach the
  // page, so Esc would stick in fullscreen. Main sees hardware keys first:
  // element fullscreen exits from the main frame directly, else a window
  // fullscreen yields too (renderer mirrors state via fs-state; synthetic /
  // CDP keys bypass this loop and can't test it).
  try {
    mainWindow.webContents.on('before-input-event', (_e, input) => {
      try {
        if (input && input.key === 'Escape' && !input.alt && !input.control && !input.meta && mainWindow && !mainWindow.isDestroyed()) {
          if (deckElFsOn) {
            mainWindow.webContents.executeJavaScript('try{if(document.fullscreenElement)document.exitFullscreen()}catch(e){}').catch(() => {});
          } else if (mainWindow.isFullScreen()) {
            try { mainWindow.setFullScreen(false); } catch (_) {}
          }
        }
      } catch (_) {}
    });
  } catch (_) {}
  // Window-chrome fullscreen state for the renderer (F11 path). Note: with
  // a frameless window Chromium also fires enter-full-screen for *element*
  // fullscreen, so report the real window state, not the event itself.
  try {
    mainWindow.on('enter-full-screen', () => { try { const on = mainWindow.isFullScreen(); mainWindow.webContents.send('deck-winfs', { on }); } catch (_) {} try { mainWindow.webContents.send('deck-winstate', { maximized: false, fullscreen: mainWindow.isFullScreen() }); } catch (_) {} });
    mainWindow.on('leave-full-screen', () => { try { mainWindow.webContents.send('deck-winfs', { on: false }); } catch (_) {} try { mainWindow.webContents.send('deck-winstate', { maximized: mainWindow.isMaximized(), fullscreen: false }); } catch (_) {} });
    mainWindow.on('maximize', () => { try { mainWindow.webContents.send('deck-winstate', { maximized: true, fullscreen: mainWindow.isFullScreen() }); } catch (_) {} });
    mainWindow.on('unmaximize', () => { try { mainWindow.webContents.send('deck-winstate', { maximized: false, fullscreen: mainWindow.isFullScreen() }); } catch (_) {} });
  } catch (_) {}
  try { mainWindow.webContents.on('did-finish-load', emitBgState); } catch (_) {}
  try { setTimeout(emitBgState, 800); } catch (_) {}
  // Crash guard: renderer crash -> auto-reload (layout restore runs on boot);
  // frozen renderer -> offer reload instead of a dead window.
  // Crash-loop breaker: a toxic boot state (e.g. a layout that crashes the
  // renderer on load) must not spin reload-forever — after 3 crashes inside
  // 60s, stop and tell the user instead of looping.
  const crashTimes = [];
  let crashLoopHalted = false;
  let unresponsiveDialogOpen = false;
  function crashDiagnostics() {
    try {
      const m = process.memoryUsage();
      const rssMB = Math.round((m.rss || 0) / 1048576);
      const heapMB = Math.round((m.heapUsed || 0) / 1048576);
      const wins = BrowserWindow.getAllWindows().filter(w => w && !w.isDestroyed()).length;
      let top = '';
      try {
        const metrics = typeof app.getAppMetrics === 'function' ? app.getAppMetrics() : [];
        top = metrics
          .map(p => ({ type: p.type || '?', mb: Math.round(((p.memory && p.memory.workingSetSize) || 0) / 1024) }))
          .sort((a, b) => b.mb - a.mb)
          .slice(0, 4)
          .map(p => p.type + ':' + p.mb + 'MB')
          .join(',');
      } catch (_) {}
      let url = '';
      try {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
          url = String(mainWindow.webContents.getURL() || '').replace(/[?#].*$/, '').slice(0, 120);
        }
      } catch (_) {}
      return 'rss=' + rssMB + 'MB heap=' + heapMB + 'MB wins=' + wins + (top ? ' top=[' + top + ']' : '') + (url ? ' url=' + url : '');
    } catch (_) {
      return '';
    }
  }
  try {
    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      try {
        const diag = crashDiagnostics();
        logCrash('render-process-gone reason=' + ((details && details.reason) || '?') + ' exit=' + ((details && details.exitCode) || '?') + (diag ? ' ' + diag : ''));
      } catch (_) {}
      if (details && details.reason === 'clean-exit') return;
      if (crashLoopHalted) return;
      try {
        const now = Date.now();
        crashTimes.push(now);
        while (crashTimes.length && now - crashTimes[0] > 60000) crashTimes.shift();
        if (crashTimes.length > 3) {
          crashLoopHalted = true;
          try { logCrash('crash loop detected (' + crashTimes.length + ' in 60s) — auto-reload stopped'); } catch (_) {}
          // Stop automatic reloading to avoid an infinite loop; load a single safe-mode
          // URL without auto-restoring the crashing layout and notify the user.
          try {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.loadURL(uiOrigin.ORIGIN + '/index.html?safe=1').catch(() => {});
              mainWindow.webContents.once('did-finish-load', () => {
                try { mainWindow.webContents.send('renderer-log', { lvl: 'error', message: 'Deck window crashed repeatedly — opened in safe mode with auto-reload paused.' }); } catch (_) {}
              });
            }
          } catch (_) {}
          return;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          // Reload; boot-time crash-layout restore brings the streams back.
          mainWindow.reload();
        }
      } catch (_) {}
    });
    mainWindow.on('responsive', () => {
      try { logCrash('window responsive'); } catch (_) {}
    });
    mainWindow.on('unresponsive', async () => {
      try {
        const diag = crashDiagnostics();
        logCrash('window unresponsive' + (diag ? ' ' + diag : ''));
        if (unresponsiveDialogOpen) return;
        unresponsiveDialogOpen = true;
        const { dialog } = require('electron');
        const r = await dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: 'Deck is not responding',
          message: 'The Deck window stopped responding.',
          buttons: ['Reload', 'Close Deck'],
          defaultId: 0,
          cancelId: 1
        });
        if (r.response === 0) { try { mainWindow.reload(); } catch (_) {} }
        else { try { app.isQuitting = true; app.quit(); } catch (_) {} }
      } catch (_) {}
      finally { unresponsiveDialogOpen = false; }
    });
  } catch (_) {}
  // Silent update check shortly after launch + every 30 min (packaged builds only).
  // If a newer release supersedes one the user already chose to download, fetch it automatically.
  const deckBgUpdateCheck = () => {
    try {
      const feed = deckUpdateFeed();
      if (githubUpdater && app.isPackaged && !app.isQuitting && feed) {
        githubUpdater.checkForUpdate(feed, { allowPrerelease: settings.updateChannel === 'beta' })
          .then((res) => {
            if (res && res.autoDownload && !app.isQuitting) {
              githubUpdater.downloadPendingUpdate().catch(() => {});
            }
          })
          .catch(() => {});
      }
    } catch (_) {}
  };
  setTimeout(deckBgUpdateCheck, 25000);
  setInterval(deckBgUpdateCheck, 30 * 60000).unref();

  // Spotify (and other) webviews: keep window.open / Play inside the same guest
  // Keys typed while a video/chat embed has focus never reach Deck's page.
  // Forward the few that should always work (palette + slot focus) from here.
  // Electron (unlike Chrome) does not leave HTML fullscreen on Esc, and when
  // an embed has focus the page never sees the key: exit here, wherever focus is.
  let deckHtmlFs = false;
  mainWindow.webContents.on('enter-html-full-screen', () => { deckHtmlFs = true; });
  mainWindow.webContents.on('leave-html-full-screen', () => { deckHtmlFs = false; });
  const deckEmbedKeys = function(event, input) {
    try {
      if (input && deckHtmlFs && input.type === 'keyDown' && input.key === 'Escape' && !input.control && !input.alt && !input.meta) {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.executeJavaScript('(async () => { window.__deckFsExitedAt = Date.now(); for (let k = 0; k < 3 && document.fullscreenElement; k++) { try { await document.exitFullscreen(); } catch (e) { break; } await new Promise(r => setTimeout(r, 120)); } })()', true).catch(() => {});
        }
        return;
      }
      // Deck shortcuts with Ctrl / Alt (Settings ▸ Shortcuts) also work while an
      if (websiteBrowser.beforeInput(event,input,this)) return;
      // embedded player has focus, and Alt+Space reaches Deck instead of the
      // window menu when it is bound or being recorded.
      if (input && input.type === 'keyDown') {
        const c = deckScComboOf(input);
        const mod = !!(input.alt || input.control || input.meta);
        const altSpace = !!(input.alt && input.key === ' ');
        const want = c && mod && (deckScRecording ? (deckEmbedFocus || altSpace) : (deckScCombos.has(c) && (deckEmbedFocus || altSpace)));
        if (want) {
          event.preventDefault();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('embed-key', { key: input.key, ctrl: !!input.control, meta: !!input.meta, alt: !!input.alt, shift: !!input.shift });
          }
          return;
        }
      }
      if (!deckEmbedFocus || !input) return;
      // Shift held over an embed: Deck shows its Shift+wheel speed layer.
      if (input.key === 'Shift' && (input.type === 'keyDown' || input.type === 'keyUp')) {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('embed-shift', input.type === 'keyDown');
        return;
      }
      if (input.type !== 'keyDown') return;
      const k = String(input.key || '');
      const code = String(input.code || '');
      const combo = deckScComboOf(input);
      const ctrlK = (input.control || input.meta) && !input.alt && k.toLowerCase() === 'k';
      const boundModCombo = !!(combo && deckScCombos.has(combo) && (input.control || input.meta || input.alt));
      // Intercept plain F inside a focused video player iframe (never chat or
      // website webviews) so the embed does not enter iframe-fullscreen first
      // and force an exit→re-enter upgrade flicker.
      const playerFs = deckPlayerEmbedFocus && !input.control && !input.meta && !input.alt && !input.shift && k.toLowerCase() === 'f' && deckScCombos.has('f');
      if (playerFs && input.isAutoRepeat) { event.preventDefault(); return; }
      if (!ctrlK && !boundModCombo && !playerFs) return;
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('embed-key', { key: k, code, ctrl: !!input.control, meta: !!input.meta, alt: !!input.alt, shift: !!input.shift, slot: playerFs ? deckPlayerEmbedSlot : -1 });
      }
    } catch (_) {}
  };
  mainWindow.webContents.on('before-input-event', deckEmbedKeys);
  // Intercept Element.requestFullscreen inside embedded player iframes
  // (YouTube/Twitch/Kick/Rumble/Vimeo/Dailymotion/Bilibili) so clicking the
  // player's own ⛶ button or double-clicking video toggles Deck's slot frame
  // fullscreen in one step instead of entering iframe fullscreen, exiting,
  // and re-entering.
  const buildEmbedFsHook = (topFrameUrl) => `(() => {
    try {
      if (window.__deckFsHooked || window === window.top) return;
      window.__deckFsHooked = true;
      const topUrl = ${JSON.stringify(String(topFrameUrl || ''))};
      const toggle = () => {
        try { window.top.postMessage({ __deckEmbedFs: 'toggle', topFrameUrl: topUrl }, '*'); } catch (_) {}
        return Promise.resolve();
      };
      const patch = (proto, name) => {
        if (!proto || typeof proto[name] !== 'function') return;
        try {
          Object.defineProperty(proto, name, {
            configurable: true, writable: true,
            value: function() { return toggle(); }
          });
        } catch (_) {
          try { proto[name] = function() { return toggle(); }; } catch (__) {}
        }
      };
      patch(Element.prototype, 'requestFullscreen');
      patch(Element.prototype, 'webkitRequestFullscreen');
      patch(Element.prototype, 'webkitRequestFullScreen');
      if (typeof HTMLVideoElement !== 'undefined') patch(HTMLVideoElement.prototype, 'webkitEnterFullscreen');
    } catch (_) {}
  })()`;
  mainWindow.webContents.on('did-frame-finish-load', (_ev, isMainFrame, frameProcessId, frameRoutingId) => {
    try {
      if (isMainFrame) return;
      const fr = webFrameMain.fromId(frameProcessId, frameRoutingId);
      const u = String((fr && fr.url) || '');
      if (!fr || !/^https?:\/\//i.test(u) || uiOrigin.isUIURL(u)) return;
      let topChild = fr;
      const mainFr = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null;
      while (topChild && topChild.parent && mainFr && topChild.parent !== mainFr) topChild = topChild.parent;
      fr.executeJavaScript(buildEmbedFsHook((topChild && topChild.url) || u)).catch(() => {});
    } catch (_) {}
  });
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try { guest.on('before-input-event', deckEmbedKeys); } catch (_) {}
  });
  // Right-click inside an embedded player (iframe / webview) never reaches
  // the renderer's DOM: forward the point so Deck opens its slot menu there.
  // params.x/y are relative to the guest frame, not the page, so use the
  // actual screen pointer converted to page CSS pixels instead.
  const deckFrameCtxPoint = (contents) => {
    try {
      const p = screen.getCursorScreenPoint(), b = mainWindow.getContentBounds();
      if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return null;
      const z = (contents || mainWindow.webContents).getZoomFactor() || 1;
      return { x: (p.x - b.x) / z, y: (p.y - b.y) / z, absolute: true };
    } catch (_) { return null; }
  };
  mainWindow.webContents.on('context-menu', (_e, params) => {
    try {
      if (!params || !params.frame || params.frame === mainWindow.webContents.mainFrame) return;
      const pt = deckFrameCtxPoint(mainWindow.webContents);
      const link = /^https?:\/\//i.test(String(params.linkURL || '')) ? String(params.linkURL) : '';
      const linkText = link ? String(params.linkText || '').slice(0, 200) : '';
      mainWindow.webContents.send('deck-frame-ctx', Object.assign(pt || { x: params.x, y: params.y }, link ? { link, linkText } : {}));
    } catch (_) {}
  });
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try {
      // X feed webviews send their own menu (with the link under the pointer).
      if (xFeed.isXGuest(guest) || socialFeeds.isSocialGuest(guest) || websiteBrowser.isGuest(guest)) return;
      guest.on('context-menu', (_e, params) => {
        try {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          const pt = deckFrameCtxPoint(guest);
          const link = /^https?:\/\//i.test(String(params.linkURL || '')) ? String(params.linkURL) : '';
          const linkText = link ? String(params.linkText || '').slice(0, 200) : '';
          mainWindow.webContents.send('deck-frame-ctx', Object.assign(pt || { guestId: guest.id, x: params.x, y: params.y }, link ? { link, linkText } : {}));
        } catch (_) {}
      });
    } catch (_) {}
  });
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try {
      if (websiteBrowser.attach(guest)) return;
      guest.setWindowOpenHandler(({ url }) => {
        try {
          const u = String(url || '');
          // spotify: deep links → system app optional
          if (/^spotify:/i.test(u)) {
            shell.openExternal(u).catch(() => {});
            return { action: 'deny' };
          }
          // Stay in webview for open.spotify.com navigations (Play, tracks, etc.)
          if (isSpotifyUrl(u)) {
            guest.loadURL(u);
            return { action: 'deny' };
          }
          // Other player webviews (Bilibili, Niconico, Instagram live, etc.):
          // open link-outs in Deck's integrated website browser.
          if (/^https?:\/\//i.test(u) && mainWindow && !mainWindow.isDestroyed()) {
            let refUrl = '';
            try { refUrl = String(guest.getURL() || ''); } catch (_) {}
            if (!isSpotifyUrl(refUrl)) {
              mainWindow.webContents.send('open-in-slot', { url: u, kind: 'embed-website', refUrl });
            }
          }
          return { action: 'deny' };
        } catch (_) {
          return { action: 'deny' };
        }
      });
      guest.on('will-navigate', (e, url) => {
        // The X feed steers its own navigations (main-modules/x-feed.js).
        if (xFeed.isXGuest(guest) || socialFeeds.isSocialGuest(guest)) return;
        // Allow Bilibili/Niconico live player and chat webviews to navigate within their own domains.
        try {
          const curHost = (() => { try { return new URL(guest.getURL()).hostname.toLowerCase(); } catch (_) { return ''; } })();
          const nextHost = new URL(String(url || '')).hostname.toLowerCase();
          if (/(?:^|\.)bilibili\.com$/i.test(nextHost) && (!curHost || /(?:^|\.)bilibili\.com$/i.test(curHost))) return;
          if (/(?:^|\.)nicovideo\.jp$/i.test(nextHost) && (!curHost || /(?:^|\.)nicovideo\.jp$/i.test(curHost))) return;
        } catch (_) {}
        // allow spotify navigations
        if (url && !isSpotifyGuestAllowedNav(url)) {
          // block leaving to random sites
          if (/^https?:/i.test(url)) {
            e.preventDefault();
          }
        }
      });
    } catch (err) {
      console.warn('webview attach handler', err);
    }
  });
  // After the generic handler above: X feed webviews replace its popup rules.
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try { xFeed.attach(guest); } catch (err) { console.warn('x-feed attach', err && err.message); }
    try { socialFeeds.attach(guest); } catch (err) { console.warn('social-feed attach', err && err.message); }
  });


  // Block Spotify (and other) embeds from opening external/app windows
  mainWindow.webContents.setWindowOpenHandler(({ url, referrer }) => {
    try {
      const u = String(url || '');
      const refUrl = String((referrer && (referrer.url || referrer)) || '');
      // Google / YouTube sign-in (the chat panel's "Sign in to chat", channel
      // sign-in prompts) must open a real popup **in the same session as the
      // window that asked**. These URLs used to be swallowed by the Spotify
      // branch below and signed in to the persist:spotify partition, so the
      // cookies never reached Deck's own embeds — every "Sign in" button looked
      // dead. No partition here on purpose: the child inherits the opener's.
      if (isGoogleOrYoutubeSignInUrl(u)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520, height: 720, autoHideMenuBar: true, title: 'Sign in',
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined }
          }
        };
      }
      // Spotify login/OAuth must open as a real window sharing session cookies with the embed
      if (isSpotifyAuthPopupUrl(u)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 740,
            autoHideMenuBar: true,
            title: 'Spotify Login',
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              preload: undefined,
              partition: 'persist:spotify'
            }
          }
        };
      }
      // Never open system browser for open.spotify.com — Play must stay in Deck
      if (isSpotifyUrl(u)) {
        return { action: 'deny' };
      }
      // YouTube in-embed link-outs go to the renderer, which owns slot
      // state: end-screen/cards open watch?v=<other> (play inline in the
      // originating slot); the YouTube logo/title open watch?v=<same>
      // (integrated browser). The embed referrer identifies the source video.
      try {
        const refM = refUrl.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{6,})/);
        const ytM = u.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
        if (refM && ytM && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('open-in-slot', { url: u, refVid: refM[1], targetVid: ytM[1], refUrl });
          return { action: 'deny' };
        }
      } catch (_) {}
      // Player embed link-outs ("Visit KICK for HD quality", "Watch on Twitch",
      // "Watch on YouTube", "Watch on Rumble", Vimeo, Dailymotion, Bilibili,
      // Niconico, Odysee, Instagram, SoundCloud, PeerTube, SOOP/AfreecaTV) open
      // inside Deck's integrated website browser instead of leaving the app.
      // Chat embeds (/chat, /live_chat) stay external so chat links don't
      // replace the active video slot.
      try {
        const isPlayerEmbed =
          /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i.test(refUrl) ||
          /^https:\/\/(?:player\.twitch\.tv\/|clips\.twitch\.tv\/embed)/i.test(refUrl) ||
          /^https:\/\/player\.kick\.com\//i.test(refUrl) ||
          /^https:\/\/(?:www\.)?rumble\.com\/embed\//i.test(refUrl) ||
          /^https:\/\/player\.vimeo\.com\//i.test(refUrl) ||
          /^https:\/\/(?:geo\.dailymotion\.com\/|(?:www\.)?dailymotion\.com\/embed\/)/i.test(refUrl) ||
          /^https:\/\/(?:www\.)?instagram\.com\/[^?#]+\/embed\b/i.test(refUrl) ||
          /^https:\/\/w\.soundcloud\.com\/player\b/i.test(refUrl) ||
          /^https:\/\/player\.bilibili\.com\//i.test(refUrl) ||
          /^https:\/\/embed\.nicovideo\.jp\//i.test(refUrl) ||
          /^https:\/\/odysee\.com\/\$\/embed\//i.test(refUrl) ||
          /^https:\/\/play\.(?:afreecatv\.com|sooplive\.co\.kr|sooplive\.com)\/[^?#]+\/embed\b/i.test(refUrl) ||
          /^https:\/\/[^/]+\/videos\/embed\//i.test(refUrl);
        if (isPlayerEmbed && /^https?:\/\//i.test(u) && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('open-in-slot', { url: u, kind: 'embed-website', refUrl });
          return { action: 'deny' };
        }
      } catch (_) {}
      // Embedded chat links (Twitch/YouTube/Kick/DGG chat iframes): open Deck's
      // link action dialog beside the link so users can open in a new slot,
      // read in Deck, copy, or open in browser.
      try {
        const isChatEmbed =
          /^https:\/\/(?:www\.)?twitch\.tv\/embed\/[^/]+\/chat/i.test(refUrl) ||
          /^https:\/\/(?:www\.)?youtube\.com\/live_chat/i.test(refUrl) ||
          /^https:\/\/kick\.com\/(?:popout\/[^/]+\/chat|[^/]+\/chatroom)/i.test(refUrl) ||
          /^https:\/\/(?:www\.)?destiny\.gg\/embed\/chat/i.test(refUrl);
        if (isChatEmbed && /^https?:\/\//i.test(u) && mainWindow && !mainWindow.isDestroyed()) {
          const pt = deckFrameCtxPoint(mainWindow.webContents);
          mainWindow.webContents.send('deck-frame-ctx', Object.assign({ link: u, source: 'chat' }, pt || { x: 0, y: 0 }));
          return { action: 'deny' };
        }
      } catch (_) {}
      // Links the user clicks inside embeds (YouTube logo/title/channel/share
      // targets, end-screen links, Twitch/Kick link-outs) arrive here as
      // window.open. Denying them makes those buttons look dead, so hand web
      // links to the system browser. Other app schemes stay denied so embeds
      // can't launch random apps.
      if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) {
        try { shell.openExternal(u).catch(() => {}); } catch (_) {}
        return { action: 'deny' };
      }
      return { action: 'deny' };
    } catch (_) {
      return { action: 'deny' };
    }
  });

  // Popups we allow (sign-in) share this window's session, so once one closes
  // the renderer reloads its chat panes and the signed-in state shows up.
  try {
    mainWindow.webContents.on('did-create-window', (child) => {
      try {
        child.on('closed', () => {
          try {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-signin-done', {});
          } catch (_) {}
        });
      } catch (_) {}
    });
  } catch (_) {}

  try {
    const { session } = require('electron');
    // Twitch VOD HLS (usher + segment hosts) sends no CORS headers, which
    // blocks hls.js XHR in the renderer. Inject permissive CORS ONLY for
    // requests initiated by Deck's own renderer (127.0.0.1/localhost/file://)
    // so embedded players like player.twitch.tv keep their own CORS headers
    // intact (rewriting ACAO to '*' breaks credentialed CDN responses).
    const isDeckUrl = (u) => /^(file:|https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$))/i.test(String(u || ''));
    const isDeckInitiator = (details) => {
      const init = String(details.initiator || '');
      if (init) return isDeckUrl(init);
      const frameUrl = String((details.frame && details.frame.url) || '');
      if (frameUrl) return isDeckUrl(frameUrl);
      const ref = String(details.referrer || '');
      if (ref) return isDeckUrl(ref);
      return false;
    };
    const injectCors = (details, callback) => {
      try {
        if (!isDeckInitiator(details)) {
          callback({});
          return;
        }
        // Never overwrite credentialed CORS responses or specific non-Deck origins
        // (e.g. YouTube embed googlevideo.com requests with credentials).
        const rh = details.responseHeaders || {};
        for (const k of Object.keys(rh)) {
          const lk = String(k).toLowerCase();
          if (lk === 'access-control-allow-credentials' && String(rh[k] || '').toLowerCase().includes('true')) {
            callback({});
            return;
          }
          if (lk === 'access-control-allow-origin') {
            const val = String(Array.isArray(rh[k]) ? rh[k][0] : (rh[k] || '')).trim();
            if (val && val !== '*' && !isDeckUrl(val)) {
              callback({});
              return;
            }
          }
        }
        // Normalize: drop any existing ACAO entries first (Electron keys are
        // lowercase; a duplicate with a different value fails the CORS check
        // — this is what broke Kick, which already sends its own headers).
        const headers = {};
        Object.keys(rh).forEach(k => {
          if (String(k).toLowerCase() !== 'access-control-allow-origin') headers[k] = rh[k];
        });
        headers['access-control-allow-origin'] = ['*'];
        let hasMethods = false;
        Object.keys(headers).forEach(k => {
          if (String(k).toLowerCase() === 'access-control-allow-methods') hasMethods = true;
        });
        if (!hasMethods) {
          headers['access-control-allow-methods'] = ['GET, HEAD, OPTIONS'];
        }
        callback({ responseHeaders: headers });
      } catch (_) {
        try { callback({}); } catch (__) {}
      }
    };
    // One listener per session: the known HLS hosts above, plus whatever
    // direct stream host the renderer is playing (Settings > Direct streams).
    const knownHls = /(^|\.)(ttvnw\.net|vod-secure\.twitch\.tv|akamaized\.net|cloudfront\.net|googlevideo\.com|twimg\.com|dmcdn\.net|cdndirector\.dailymotion\.com|live-video\.net)$/i;
    const corsRouter = (details, callback) => {
      try {
        const url = details.url || '';
        if (streamHeaders.wantsCors(url, details)) { callback(streamHeaders.corsResponse(details)); return; }
        if (knownHls.test(new URL(url).hostname)) { injectCors(details, callback); return; }
      } catch (_) {}
      callback({});
    };
    const CORS_STATIC_URLS = [
      '*://*.ttvnw.net/*', '*://*.vod-secure.twitch.tv/*', '*://*.akamaized.net/*',
      '*://*.cloudfront.net/*', '*://*.twimg.com/*', '*://*.dmcdn.net/*',
      '*://*.cdndirector.dailymotion.com/*', '*://*.live-video.net/*'
    ];
    const BEFORE_SEND_STATIC_URLS = [
      '*://geo.dailymotion.com/*', '*://cdndirector.dailymotion.com/*', '*://*.dmcdn.net/*',
      '*://video.twimg.com/*', '*://*.live-video.net/*',
      'wss://*.platform.kick.com/*', 'https://*.platform.kick.com/*',
      '*://accounts.google.com/*', '*://accounts.youtube.com/*'
    ];
    let wideHeadersInstalled = false;
    const installHeaderHooks = (wide) => {
      if (wide && wideHeadersInstalled) return;
      if (wide) wideHeadersInstalled = true;
      const corsFilter = wide ? { urls: ['*://*/*'] } : { urls: CORS_STATIC_URLS };
      const sendFilter = wide ? { urls: ['*://*/*'] } : { urls: BEFORE_SEND_STATIC_URLS };
      try { session.defaultSession.webRequest.onHeadersReceived(corsFilter, corsRouter); } catch (_) {}
      try { session.defaultSession.webRequest.onBeforeSendHeaders(sendFilter, beforeSendHandler); } catch (_) {}
      try { session.fromPartition('persist:spotify').webRequest.onHeadersReceived(corsFilter, corsRouter); } catch (_) {}
      try { session.fromPartition('persist:spotify').webRequest.onBeforeSendHeaders(sendFilter, beforeSendHandler); } catch (_) {}
    };
    // Invisible ad-tech cookie-sync iframes: one renderer process each.
    try { require('./main-modules/sync-frames').register(require('electron')); } catch (e) { console.warn('sync-frames:', e && e.message); }
    // X video files (video.twimg.com) 403 renderer requests that carry a
    // file:// origin: pose them as X-page subrequests so mp4 + HLS segments
    // load in native players (mp4 embeds error out as "cannot decode" else).
    const beforeSendHandler = (details, callback) => {
      try {
        const url = details.url || '';
        let headers = Object.assign({}, details.requestHeaders);
        let changed = false;
        if (ELECTRON_HONEST_UA && /^https?:\/\/(?:accounts\.google\.com|accounts\.youtube\.com)\//i.test(url)) {
          const uaKey = Object.keys(headers).find(k => String(k).toLowerCase() === 'user-agent');
          if (uaKey) delete headers[uaKey];
          headers['User-Agent'] = ELECTRON_HONEST_UA;
          changed = true;
        } else if (/^https?:\/\/(geo\.dailymotion\.com|cdndirector\.dailymotion\.com|[^/]*\.dmcdn\.net)\//i.test(url)) {
          const ref = Object.keys(headers).find(k => String(k).toLowerCase() === 'referer');
          const cur = ref ? String(headers[ref]) : '';
          if (!cur || /^(file:|https?:\/\/(127\.0\.0\.1|localhost)[:/])/i.test(cur)) {
            if (ref) delete headers[ref];
            headers.Referer = 'https://www.dailymotion.com/';
            changed = true;
          }
        } else if (/^https?:\/\/video\.twimg\.com\//i.test(url)) {
          Object.keys(headers).forEach(k => {
            const lk = String(k).toLowerCase();
            if (lk === 'origin' || lk === 'referer') delete headers[k];
          });
          headers.Referer = 'https://x.com/';
          changed = true;
        } else if (/^(?:https?|wss?):\/\/[^/]*\.(?:live-video\.net|platform\.kick\.com)\//i.test(url)) {
          const origKey = Object.keys(headers).find(k => String(k).toLowerCase() === 'origin');
          const refKey = Object.keys(headers).find(k => String(k).toLowerCase() === 'referer');
          const curOrig = origKey ? String(headers[origKey]) : '';
          const curRef = refKey ? String(headers[refKey]) : '';
          const fromDeck = (!curOrig || /^(file:|https?:\/\/(127\.0\.0\.1|localhost)[:/]?)/i.test(curOrig)) &&
            (!curRef || /^(file:|https?:\/\/(127\.0\.0\.1|localhost)[:/])/i.test(curRef));
          if (fromDeck) {
            if (origKey) delete headers[origKey];
            if (refKey) delete headers[refKey];
            headers.Origin = 'https://kick.com';
            headers.Referer = 'https://kick.com/';
            changed = true;
          }
        }
        const customHeaders = streamHeaders.applyRequestHeaders ? streamHeaders.applyRequestHeaders(details, headers) : null;
        if (customHeaders) {
          headers = customHeaders;
          changed = true;
        }
        callback(changed ? { requestHeaders: headers } : {});
      } catch (_) { try { callback({}); } catch (__) {} }
    };
    installHeaderHooks(!!(streamHeaders.hasDynamicRules && streamHeaders.hasDynamicRules()));
    try { if (streamHeaders.onChange) streamHeaders.onChange((has) => { if (has) installHeaderHooks(true); }); } catch (_) {}
    // NOTE: no CORS injection on persist:kick-resolve — its hidden window only
    // needs onCompleted capture; extra handlers risk disturbing the resolve.
  } catch (_) {}

  mainWindow.webContents.on('will-navigate', (e, url) => {
    // Prevent top-level navigation away from Deck UI
    if (url && !uiOrigin.isUIURL(url)) {
      e.preventDefault();
    }
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuitting && process.platform === 'darwin') {
      e.preventDefault();
      mainWindow.hide();
      return;
    }
    // Close while transcription can still make progress: hide to the tray
    // instead of quitting, so the job finishes and its notification can open
    // the finished transcript. Tray ▸ Quit still exits.
    try {
      if (!app.isQuitting && transcriptionRuntime?.busy?.()) {
        e.preventDefault();
        try { deckCloseAllChildWindows(); } catch (_) {}
        try { mainWindow.hide(); } catch (_) {}
        if (!transcriptionBackgroundNotice) {
          transcriptionBackgroundNotice = true;
          try {
            const notice = { title: 'Transcription continues', body: 'Deck will notify you when your transcript is ready. Quit from the tray to stop it.' };
            deckNoteTranscriptionNotice(notice.title, notice.body);
            deckShowNotification(
              notice,
              [], () => { try { mainWindow.show(); mainWindow.focus(); } catch (_) {} }, () => {}, { notifyDeck: false, notifySystem: true }
            );
          } catch (_) {}
        }
        return;
      }
    } catch (_) {}
    // Main window going away quits the app: mark shutdown in progress so
    // window-places preserves r.open = true for child windows, then take every
    // Deck-owned window with it so nothing lingers orphaned on any display.
    app.isQuitting = true;
    try { if (places && typeof places.markClosing === 'function') places.markClosing(); } catch (_) {}
    try { deckCloseAllChildWindows(); } catch (_) {}
  });
  try { mainWindow.on('show', () => { transcriptionBackgroundNotice = false; }); } catch (_) {}
}

function deckParseHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed;
  } catch (_) {
    return null;
  }
}
function deckHostMatches(host, domain) {
  const h = String(host || '').toLowerCase();
  const d = String(domain || '').toLowerCase();
  return h === d || h.endsWith('.' + d);
}
function isSpotifyUrl(rawUrl) {
  const parsed = deckParseHttpUrl(rawUrl);
  return !!(parsed && deckHostMatches(parsed.hostname, 'spotify.com'));
}
function isSpotifyGuestAllowedNav(rawUrl) {
  const parsed = deckParseHttpUrl(rawUrl);
  if (!parsed) return false;
  const h = parsed.hostname.toLowerCase();
  return deckHostMatches(h, 'spotify.com') ||
    h === 'appleid.apple.com' ||
    deckHostMatches(h, 'facebook.com') ||
    h === 'accounts.google.com' ||
    deckHostMatches(h, 'okta.com');
}
function isGoogleOrYoutubeSignInUrl(rawUrl) {
  const parsed = deckParseHttpUrl(rawUrl);
  if (!parsed) return false;
  const h = parsed.hostname.toLowerCase();
  const p = parsed.pathname || '/';
  if (h === 'accounts.google.com' || h === 'accounts.youtube.com') return true;
  if (deckHostMatches(h, 'youtube.com') && /^\/(?:signin|live_chat)(?:\/|$)/i.test(p)) return true;
  if (deckHostMatches(h, 'google.com') && /^\/(?:ServiceLogin|accounts)(?:\/|$)/i.test(p)) return true;
  return false;
}
function isSpotifyAuthPopupUrl(rawUrl) {
  const parsed = deckParseHttpUrl(rawUrl);
  if (!parsed) return false;
  const h = parsed.hostname.toLowerCase();
  const p = parsed.pathname || '/';
  if (h === 'accounts.spotify.com' || h === 'login.spotify.com' || h === 'appleid.apple.com') return true;
  if (deckHostMatches(h, 'spotify.com') && /\/(?:login|signup|oauth|authorize)(?:\/|$)/i.test(p)) return true;
  if (deckHostMatches(h, 'facebook.com') && /\/login(?:\/|\.php|$)/i.test(p)) return true;
  return false;
}
function isChatSignInUrl(rawUrl) {
  if (isGoogleOrYoutubeSignInUrl(rawUrl)) return true;
  const parsed = deckParseHttpUrl(rawUrl);
  if (!parsed) return false;
  const h = parsed.hostname.toLowerCase();
  const p = parsed.pathname || '/';
  if (deckHostMatches(h, 'twitch.tv') && /^\/login(?:\/|$)/i.test(p)) return true;
  if (h === 'id.kick.com' || (deckHostMatches(h, 'kick.com') && /^\/login(?:\/|$)/i.test(p))) return true;
  return false;
}

let pipWindow = null;
// Multi-PiP: one PiP window per key ("0".."8" for slots, "follow" for the
// follows-active-slot window). Each window is a tiny page that renders the
// embed plus an optional chat column (?pip=1&src=…&chat=…).
const pipWindows = new Map();

function buildPipUrl(payload) {
  const url = payload && payload.url;
  if (!url) return null;
  let q = `${uiOrigin.ORIGIN}/?pip=1&src=${encodeURIComponent(url)}`;
  if (payload.chat) q += `&chat=${encodeURIComponent(payload.chat)}`;
  if (payload.chatpos) q += `&chatpos=${encodeURIComponent(payload.chatpos)}`;
  if (payload.label) q += `&label=${encodeURIComponent(String(payload.label).slice(0, 60))}`;
  return q;
}

function createPipWindow(key, target, payload) {
  const saved = places.get('pip:' + key);
  const fitted = places.fit(saved);
  const onTop = saved && typeof saved.top === 'boolean' ? saved.top : true;
  const win = new BrowserWindow({
    width: fitted ? fitted.width : 480,
    height: fitted ? fitted.height : 270,
    ...(fitted ? { x: fitted.x, y: fitted.y } : {}),
    alwaysOnTop: onTop,
    autoHideMenuBar: true,
    title: 'Deck PiP' + (key === 'follow' ? ' (follow)' : ' · slot ' + (+key + 1)),
    backgroundColor: '#0c0e12',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      v8CacheOptions: 'bypassHeatCheck',
      // The PiP page is the normal Deck UI in ?pip=1 mode: it needs the preload
      // so native HLS players (Kick/Twitch VOD) can resolve their source through
      // the main-process proxy, exactly like the main window.
      preload: path.join(__dirname, 'preload.js'),
      partition: 'persist:spotify'
    }
  });
  if (onTop) { try { win.setAlwaysOnTop(true, 'floating'); } catch (_) { try { win.setAlwaysOnTop(true); } catch (__) {} } }
  deckTrackChildWindow(win);
  try {
    win.webContents.setWindowOpenHandler(({ url }) => {
      const u = String(url || '');
      if (!isSpotifyUrl(u) && (/^https?:\/\//i.test(u) || /^mailto:/i.test(u))) {
        try { shell.openExternal(u).catch(() => {}); } catch (_) {}
      }
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (!uiOrigin.isUIURL(url)) event.preventDefault();
    });
  } catch (_) {}
  win.loadURL(target);
  win.on('closed', () => { pipWindows.delete(key); if (key === '0') pipWindow = null; });
  places.track('pip:' + key, win, { kind: 'pip', payload });
  if (saved && saved.max) { try { win.maximize(); } catch (_) {} }
  return win;
}

ipcMain.handle('open-pip-slot', async (_e, payload) => {
  try {
    const key = String((payload && payload.index !== undefined && payload.index !== null) ? payload.index : '0');
    const target = buildPipUrl(payload);
    if (!target) return { ok: false, error: 'no url' };
    const existing = pipWindows.get(key);
    if (existing && !existing.isDestroyed()) {
      existing.loadURL(target);
      existing.show();
      existing.focus();
      places.setPayload('pip:' + key, payload);
      return { ok: true, reused: true, index: key };
    }
    const win = createPipWindow(key, target, payload);
    pipWindows.set(key, win);
    if (key === '0') pipWindow = win;
    return { ok: true, index: key, count: pipWindows.size };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle('close-pip-slot', (_e, index) => {
  try {
    const key = String(index === undefined || index === null ? '0' : index);
    const win = pipWindows.get(key);
    if (win && !win.isDestroyed()) win.close();
    pipWindows.delete(key);
    return { ok: true };
  } catch (e) { return { ok: false }; }
});

ipcMain.handle('close-pip-all', () => {
  let n = 0;
  try {
    pipWindows.forEach((win) => {
      try { if (win && !win.isDestroyed()) { win.close(); n++; } } catch (_) {}
    });
    pipWindows.clear();
    if (n === 0 && pipWindow && !pipWindow.isDestroyed()) { pipWindow.close(); n++; }
    pipWindow = null;
  } catch (_) {}
  return { ok: true, closed: n };
});

ipcMain.handle('list-pip', () => {
  const out = [];
  try { pipWindows.forEach((win, key) => { if (win && !win.isDestroyed()) out.push(key); }); } catch (_) {}
  return { ok: true, keys: out };
});


ipcMain.handle('record-hint', async () => {
  return {
    ok: true,
    message: 'Recording uses ffmpeg when installed. Place ffmpeg on PATH, then use More → Record slot.'
  };
});

let spotifyLoginWin = null;
ipcMain.handle('open-spotify-login', async () => {
  try { if (spotifyLoginWin && !spotifyLoginWin.isDestroyed()) { spotifyLoginWin.focus(); return { ok: true, reused: true }; } } catch (_) {}
  const win = new BrowserWindow({
    width: 520,
    height: 740,
    autoHideMenuBar: true,
    title: 'Spotify Login',
    backgroundColor: '#121212',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Same partition as Spotify player webviews so cookies apply
      partition: 'persist:spotify'
    }
  });
  try { win.webContents.setUserAgent(SPOTIFY_UA); } catch (e) {}
  spotifyLoginWin = win;
  deckTrackChildWindow(win);
  win.loadURL('https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F');
  win.on('closed', () => {
    if (spotifyLoginWin === win) spotifyLoginWin = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('spotify-login-closed');
    }
  });
  return { ok: true };
});

// Clear Spotify session (logout)
ipcMain.handle('spotify-logout', async () => {
  try {
    const { session } = require('electron');
    await session.fromPartition('persist:spotify').clearStorageData();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('toggle-always-on-top', () => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    // Pin owns its own flag; mini-player may force topmost on top of it.
    pinOnTop = !pinOnTop;
    mainWindow.setAlwaysOnTop(pinOnTop || isMini);
    return pinOnTop;
  } catch (e) { return false; }
});

// ——— In-app log buffer (log viewer) ———
const deckLogs = [];
function deckLog(lvl, src, msg) {
  try {
    deckLogs.push({ ts: Date.now(), lvl: String(lvl || 'info').slice(0, 8), src: String(src || 'main').slice(0, 24), msg: String(msg || '').slice(0, 500) });
    if (deckLogs.length > 300) deckLogs.splice(0, deckLogs.length - 300);
  } catch (_) {}
}
function logCrash(msg) {
  try {
    const crashLog = path.join(app.getPath('userData'), 'deck-crash.log');
    let prev = '';
    try { prev = fs.readFileSync(crashLog, 'utf8'); } catch (_) {}
    if (prev.length > 200 * 1024) prev = prev.slice(-150 * 1024);
    fs.writeFileSync(crashLog, prev + new Date().toISOString() + ' ' + String(msg).slice(0, 800) + '\n', 'utf8');
  } catch (_) {}
}
try {
  process.on('uncaughtException', (e) => {
    deckLog('error', 'main', 'uncaught: ' + String((e && e.message) || e).slice(0, 300));
    logCrash('uncaughtException: ' + String((e && e.stack) || e).slice(0, 800));
  });
  process.on('unhandledRejection', (e) => {
    deckLog('error', 'main', 'unhandled rejection: ' + String((e && (e.message || e)) || e).slice(0, 300));
    logCrash('unhandledRejection: ' + String((e && e.stack) || e).slice(0, 500));
  });
} catch (_) {}
ipcMain.handle('renderer-log', (_e, payload) => {
  try {
    const p = payload || {};
    deckLog(p.lvl || 'error', 'renderer', (p.msg || '') + (p.stack ? '\n' + String(p.stack).slice(0, 300) : ''));
  } catch (_) {}
  return { ok: true };
});
ipcMain.handle('get-logs', () => ({ ok: true, logs: deckLogs.slice() }));
ipcMain.handle('clear-logs', () => { deckLogs.length = 0; return { ok: true }; });

// ——— Auto-updates (GitHub Releases + SHA-256 verification; packaged builds only) ———
let githubUpdater = null;
try {
  if (process.env.DECK_SKIP_UPDATE !== '1') {
    const { createGithubUpdater } = require('./main-modules/github-updater');
    githubUpdater = createGithubUpdater({
      getCurrentVersion: () => app.getVersion(),
      torrentEdition: TORRENT_EDITION,
      arch: process.arch,
      onStatus: (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('update-status', payload);
        }
      },
      log: (lvl, area, msg) => deckLog(lvl, area, msg),
      quitApp: () => {
        app.isQuitting = true;
        try { app.quit(); } catch (_) {}
        setTimeout(() => { try { app.exit(0); } catch (_) {} }, 2500).unref();
      }
    });
  }
} catch (e) { githubUpdater = null; }

// Update feed: Settings ▸ Update feed repo wins; otherwise resources/app-update.yml,
// falling back to package.json build.publish so portable ZIP builds work too.
function deckUpdateFeed() {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    const repo = String(settings.updateRepo || '').trim().replace(/^\//, '');
    const m = repo.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
    if (m) return { owner: m[1], repo: m[2], custom: true };
  } catch (_) {}
  try {
    const yml = fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const owner = (yml.match(/^owner:\s*(.+)$/m) || [])[1];
    const repo = (yml.match(/^repo:\s*(.+)$/m) || [])[1];
    if (owner && repo && !/YOUR_GITHUB_USER/i.test(owner)) return { owner: owner.trim(), repo: repo.trim(), custom: false };
  } catch (_) {}
  try {
    const pkg = require('./package.json');
    const pub = pkg && pkg.build && pkg.build.publish;
    if (pub && pub.owner && pub.repo && !/YOUR_GITHUB_USER/i.test(pub.owner)) {
      return { owner: String(pub.owner).trim(), repo: String(pub.repo).trim(), custom: false };
    }
  } catch (_) {}
  // Fallback for portable ZIP / unpacked builds where electron-builder strips
  // package.json#build and omits resources/app-update.yml.
  return { owner: 'Anshc22', repo: 'deck-player', custom: false };
}
function deckUpdateErrorText(e) {
  const raw = String((e && e.message) || e || '');
  const feed = deckUpdateFeed();
  const where = feed ? feed.owner + '/' + feed.repo : 'the update feed';
  if (/\b404\b/.test(raw)) return 'No releases found at ' + where + ' (GitHub 404) — check Settings ▸ Update feed repo.';
  if (/ENOTFOUND|ECONN|ETIMEDOUT|net::ERR_/i.test(raw)) return 'Could not reach GitHub — check your connection and try again.';
  return raw.split('\n')[0].slice(0, 160);
}

ipcMain.handle('check-updates', async () => {
  try {
    if (!githubUpdater || !app.isPackaged) return { ok: false, reason: 'dev' };
    const feed = deckUpdateFeed();
    if (!feed) return { ok: false, reason: 'unconfigured' };
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-status', { state: 'checking' });
    deckLog('info', 'updater', 'check started (' + feed.owner + '/' + feed.repo + ', channel=' + (settings.updateChannel || 'stable') + ')');
    const res = await githubUpdater.checkForUpdate(feed, { allowPrerelease: settings.updateChannel === 'beta' });
    if (res.hasUpdate) await githubUpdater.downloadPendingUpdate();
    return { ok: true, hasUpdate: res.hasUpdate, version: res.version || app.getVersion() };
  } catch (e) {
    deckLog('error', 'updater', 'check failed: ' + String((e && e.message) || e).slice(0, 200));
    return { ok: false, error: deckUpdateErrorText(e) };
  }
});

ipcMain.handle('quit-and-install', async () => {
  try {
    if (!githubUpdater) return { ok: false, error: 'Updater unavailable in this build.' };
    // Before installing a downloaded update, re-check GitHub once: if a newer
    // release was published since the download, download the newest one instead.
    const feed = deckUpdateFeed();
    if (feed && app.isPackaged) {
      try {
        const res = await Promise.race([
          githubUpdater.checkForUpdate(feed, { allowPrerelease: settings.updateChannel === 'beta' }),
          new Promise((resolve) => setTimeout(() => resolve(null), 5000))
        ]);
        if (res && res.hasUpdate && res.supersedes) {
          githubUpdater.downloadPendingUpdate().catch(() => {});
          return {
            ok: false,
            busy: true,
            supersededBy: res.version,
            error: `Newer update v${res.version} is available — downloading it instead of v${res.supersedes}…`
          };
        }
      } catch (_) { /* offline / transient error: proceed with verified installer on disk */ }
    }
    return githubUpdater.quitAndInstall();
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 200);
    deckLog('error', 'updater', 'quit-and-install failed: ' + msg);
    return { ok: false, error: msg };
  }
});

// ——— Live notifications + tray tip ———
// Live notifications: Electron drops click/action delivery once a
// Notification object is garbage collected, so every toast is kept here
// until Windows dismisses it (plus a cap so a flood can't leak).
const deckNotifs = new Map();
const deckNativeNotifications = require('./main-modules/native-notifications');
const deckNotifImages = require('./main-modules/notification-images').create({ nativeImage });
const deckNotificationWindows = require('./main-modules/notification-windows').create({ app, BrowserWindow, screen, ipcMain, getMainWindow: () => mainWindow, getSettings: () => settings });
let deckNotifSeq = 0;
function deckNotifKeep(n) {
  try {
    const tag = 'n' + (++deckNotifSeq) + '-' + Date.now().toString(36);
    deckNotifs.set(tag, n);
    try { n.on('close', () => deckNotifs.delete(tag)); } catch (_) {}
    while (deckNotifs.size > 20) { try { deckNotifs.delete(deckNotifs.keys().next().value); } catch (_) { break; } }
  } catch (_) {}
}
// Last line of defence against repeats: the same notice (title + body + link)
// from any window within two minutes shows once.
const deckNotifRecent = new Map();
// A finished transcript notification brings Deck forward and selects the
// saved job (the renderer opens its Transcripts view).
function deckOpenTranscription(job) {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('transcription-open', { id: job?.id || '', file: job?.file || '', name: job?.name || '' });
  } catch (_) {}
}
function deckNoteTranscriptionNotice(title, body) {
  try {
    const list = global.__deckTranscriptionNotices || (global.__deckTranscriptionNotices = []);
    list.push({ title: String(title || ''), body: String(body || ''), at: Date.now() });
    if (list.length > 20) list.shift();
  } catch (_) {}
}
async function deckShowNotification(opts, acts, onOpen, onAction, channels = {}) {
  if (app.isQuitting) return false;
  const deckOn = channels && channels.notifyDeck !== undefined ? channels.notifyDeck !== false : settings.notifyDeck !== false;
  const systemOn = channels && channels.notifySystem !== undefined ? channels.notifySystem === true : settings.notifySystem === true;
  if (!deckOn && !systemOn) return false;
  try { if (process.platform === 'win32' && !opts.appID) opts.appID = TORRENT_EDITION ? 'app.deck.player.torrents' : 'app.deck.player'; } catch (_) {}
  let shown = false;
  if (deckOn && process.platform === 'win32') {
    try {
      const icon = opts.icon && !opts.icon.isEmpty() ? opts.icon.toDataURL() : '';
      const position = channels.notifPosition || settings.notifPosition;
      if (await deckNotificationWindows.show({ title: opts.title, body: opts.body, icon, actions: acts, position }, onOpen, onAction)) shown = true;
    } catch (_) {} // A window creation failure still leaves the OS fallback.
  }
  if (app.isQuitting) return false;
  // Native when requested, and as a last resort when a Deck window cannot be
  // created (e.g. another platform) so an alert is never silently lost.
  if (systemOn || !shown) {
    const n = deckNativeNotifications.create(opts);
    n.on('click', onOpen);
    n.on('action', (_ev, idx) => onAction(idx));
    deckNotifKeep(n);
    n.show();
    shown = true;
  }
  return shown;
}
ipcMain.handle('notify-live', async (_e, payload) => {
  try {
    if (app.isQuitting) return false;
    const title = String((payload && payload.title) || 'Live now').slice(0, 120);
    let body = String((payload && payload.body) || '').slice(0, 200);
    const url = payload && payload.url;
    try {
      const now = Date.now();
      for (const [k, at] of deckNotifRecent) if (now - at > 120000) deckNotifRecent.delete(k);
      const dk = title + '|' + body + '|' + String(url || '');
      if (!payload?.preview && deckNotifRecent.has(dk)) return false;
      if (!payload?.preview) deckNotifRecent.set(dk, now);
    } catch (_) {}
    const slot = (payload && typeof payload.slot === 'number') ? payload.slot : -1;
    // Rich body: viewers + game when provided.
    try {
      const bits = [];
      if (payload && payload.viewers != null && isFinite(+payload.viewers)) bits.push(deckFmtViewers(+payload.viewers) + ' watching');
      if (payload && payload.game) bits.push(String(payload.game).slice(0, 60));
      if (bits.length) body = (body ? body + ' · ' : '') + bits.join(' · ');
    } catch (_) {}
    const icon = await deckNotifImages.icon(payload || {});
    const opts = icon ? { title, body, icon } : { title, body };
    // Windows toast attribution so clicks focus Deck reliably.
    try { if (process.platform === 'win32') opts.appID = TORRENT_EDITION ? 'app.deck.player.torrents' : 'app.deck.player'; } catch (_) {}
    // Actionable toasts: [{ id, title }] → renderer 'notif-action' { action, url }.
    let acts = [];
    try {
      if (Array.isArray(payload.actions)) acts = payload.actions.filter(a => a && a.id && a.title).slice(0, 3)
        .map(a => ({ id: String(a.id).slice(0, 24), title: String(a.title).slice(0, 30) }));
    } catch (_) {}
    if (acts.length) { try { opts.actions = acts.map(a => ({ type: 'button', text: a.title })); } catch (_) {} }
    const openUrl = () => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          if (url) mainWindow.webContents.send('open-live-url', { url, slot });
          else if (slot >= 0) mainWindow.webContents.send('deck-remote-cmd', { type: 'focus', index: slot });
        }
      } catch (_) {}
    };
    const runAction = idx => {
      try {
        const a = acts[idx] || acts[0];
        if (!a) return;
        if (a.id === 'watch') { openUrl(); return; }
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('notif-action', { action: a.id, url: url || null, title: String((payload && payload.title) || '') });
      } catch (_) {}
    };
    // Native Windows notifications use the OS-selected display. Deck alerts
    // only show while Deck is open and focused; otherwise they wait and
    // appear when the user returns to Deck.
    // A preview may exercise the unsaved on-screen choices.
    let channels;
    if (payload?.preview) {
      if (payload.previewChannels) {
        channels = {
          notifyDeck: payload.previewChannels.deck !== false,
          notifySystem: payload.previewChannels.system === true,
          notifPosition: payload.previewPosition || settings.notifPosition
        };
      } else if (payload.previewPlacement) {
        // Compatibility with builds that only knew the old single choice.
        channels = {
          notifyDeck: payload.previewPlacement !== 'system',
          notifySystem: payload.previewPlacement === 'system',
          notifPosition: settings.notifPosition
        };
      }
    }
    if (!channels) channels = { notifyDeck: settings.notifyDeck !== false, notifySystem: settings.notifySystem === true, notifPosition: settings.notifPosition };
    return await deckShowNotification(opts, acts, openUrl, runAction, channels);
  } catch (e) { return false; }
});
ipcMain.handle('notif-live-count', () => {
  try { return { ok: true, count: deckNotifs.size + deckNotificationWindows.count }; }
  catch (e) { return { ok: false, count: 0 }; }
});
function deckFmtViewers(n) {
  try {
    n = Math.floor(+n);
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
  } catch (_) { return String(n); }
}

ipcMain.handle('set-tray-tip', (_e, text) => {
  try {
    if (tray) tray.setToolTip(String(text || 'Deck').slice(0, 128));
    return true;
  } catch (e) { return false; }
});
// Tray live indicator: { count } → red dot + "Deck — N live" tooltip.
// The renderer calls this from its live watcher; click opens the live list.
ipcMain.handle('tray-live', (_e, payload) => {
  try {
    const n = Math.max(0, (payload && payload.count) | 0 || 0);
    trayLiveCount = n;
    if (!tray) return { ok: true, count: n };
    try { tray.setImage(n > 0 ? trayBadgedIcon() : (trayBaseIcon && !trayBaseIcon.isEmpty() ? trayBaseIcon : loadAppIcon())); } catch (_) {}
    try { tray.setToolTip(n > 0 ? ('Deck \u2014 ' + n + ' live') : 'Deck'); } catch (_) {}
    return { ok: true, count: n };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
// Show (restore + focus) the main window — e.g. minimized-to-tray live pop.
ipcMain.handle('show-window', () => {
  return places.focus('main');
});
// Custom titlebar controls (main window and detached panels: the sender owns
// the request, so a panel's buttons never move or close the main window).
function deckWinForSender(event) {
  try {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) return win;
  } catch (_) {}
  return mainWindow;
}
ipcMain.handle('window-minimize', (event) => {
  try {
    const win = deckWinForSender(event);
    if (!win || win.isDestroyed()) return { ok: false };
    win.minimize();
    return { ok: true };
  } catch (e) { return { ok: false }; }
});
ipcMain.handle('window-max-toggle', (event) => {
  try {
    const win = deckWinForSender(event);
    if (!win || win.isDestroyed()) return { ok: false };
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return { ok: true, maximized: win.isMaximized() };
  } catch (e) { return { ok: false }; }
});
ipcMain.handle('window-close', (event) => {
  try {
    const win = deckWinForSender(event);
    if (!win || win.isDestroyed()) return { ok: false };
    win.close();
    return { ok: true };
  } catch (e) { return { ok: false }; }
});
ipcMain.handle('window-is-maximized', (event) => {
  try {
    const win = deckWinForSender(event);
    if (!win || win.isDestroyed()) return { maximized: false };
    return { maximized: win.isMaximized() };
  } catch (e) { return { maximized: false }; }
});
// Post-playback wind-down from the queue-end setting: sleep / shutdown / quit.
// Shutdown carries a 30 s timer (abort with `shutdown /a`); unknown ops are
// rejected without executing anything.
ipcMain.handle('deck-power', (_e, p) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    const op = String((p && p.op) || '').toLowerCase();
    if (op !== 'sleep' && op !== 'shutdown' && op !== 'close') return { ok: false, error: 'unknown op (sleep, shutdown, close)' };
    if (op === 'close') { app.isQuitting = true; app.quit(); return { ok: true, op }; }
    if (process.platform !== 'win32') return { ok: false, error: 'power actions need Windows' };
    const { execFile } = require('child_process');
    if (op === 'sleep') execFile('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], { windowsHide: true }, () => {});
    else execFile('shutdown', ['/s', '/t', '30'], { windowsHide: true }, () => {});
    return { ok: true, op };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
// Window-chrome fullscreen (F11): element fullscreen can't cover the OS frame,
// so the window itself goes fullscreen. State is mirrored to the renderer.
ipcMain.handle('deck-winfs', (_e, p) => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    const want = p && typeof p.want === 'boolean' ? p.want : !mainWindow.isFullScreen();
    mainWindow.setFullScreen(!!want);
    return { ok: true, on: mainWindow.isFullScreen() };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
// Cookie containers: named partitions per platform (separate sign-ins).
// Renderer: deck_containers_v1. Partitions: persist:deck-<platform>-<name>.
ipcMain.handle('container-cookies', async (_e, p) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    const { session: sess } = require('electron');
    p = p || {};
    const op = String(p.op || 'count');
    const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    const part = (pl, nm) => 'persist:deck-' + clean(pl) + '-' + clean(nm);
    const allowedPart = (x) => x === 'main' || /^persist:deck-[a-z0-9_-]+-[a-z0-9_-]+$/.test(String(x || ''));
    if (op === 'count') {
      const s = sess.fromPartition(part(p.platform, p.name));
      const all = await s.cookies.get({});
      return { ok: true, cookies: all.length };
    }
    if (op === 'clear') {
      const s = sess.fromPartition(part(p.platform, p.name));
      await s.clearStorageData({ storages: ['cookies'] });
      return { ok: true };
    }
    if (op === 'copy') {
      // Copy cookies one way (signin jars <-> main session) so a container's
      // account can be activated in the iframe players, or the players'
      // login saved into a container. from/to: partition strings or 'main'.
      if (!allowedPart(p.from) || !allowedPart(p.to)) return { ok: false, error: 'bad partition' };
      const pick = (x) => x === 'main' ? sess.defaultSession : sess.fromPartition(String(x));
      const from = pick(p.from), to = pick(p.to);
      const dom = String(p.domain || '').toLowerCase();
      const all = await from.cookies.get({});
      let n = 0;
      for (const c of all) {
        try {
          const d = String(c.domain || '').toLowerCase().replace(/^\./, '');
          if (dom && d !== dom && !d.endsWith('.' + dom)) continue;
          const url = 'http' + (c.secure ? 's' : '') + '://' + d + (c.path || '/');
          await to.cookies.set({ url, name: c.name, value: c.value, domain: c.domain, path: c.path, secure: !!c.secure, httpOnly: !!c.httpOnly, expirationDate: c.expirationDate });
          n++;
        } catch (_) {}
      }
      return { ok: true, copied: n };
    }
    return { ok: false, error: 'bad op' };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
// Open a sign-in page inside a container's partition (separate cookie jar).
ipcMain.handle('container-login', (_e, p) => {
  try {
    p = p || {};
    const part = String(p.partition || '');
    const url = String(p.url || '');
    if (!/^persist:deck-[a-z0-9_-]+-[a-z0-9_-]+$/.test(part)) return { ok: false, error: 'bad partition' };
    if (!/^https:\/\/(www\.)?(twitch\.tv|accounts\.google\.com|kick\.com|youtube\.com)\//.test(url)) return { ok: false, error: 'bad url' };
    const win = new BrowserWindow({
      width: 520, height: 740, autoHideMenuBar: true, title: 'Sign in',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: part }
    });
    try { deckTrackChildWindow(win); } catch (_) {}
    win.loadURL(url);
    win.on('closed', () => {
      try {
        if (typeof cloudSync !== 'undefined' && cloudSync) {
          if (/twitch\.tv/i.test(url)) cloudSync.markBucketDirty('twitch_cookies');
          else if (/kick\.com/i.test(url)) cloudSync.markBucketDirty('kick_cookies');
          else if (/youtube\.com|google\.com/i.test(url)) cloudSync.markBucketDirty('yt_cookies');
        }
      } catch (_) {}
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-signin-done', {}); } catch (_) {}
    });
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
ipcMain.handle('yt-reset-playback-session', async (e, opts) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  try {
    try { require('./main-modules/cdn-breaker').shared.reset(); } catch (_) {}
    const targets = [session.defaultSession];
    try { targets.push(session.fromPartition('persist:web')); } catch (_) {}
    const purged = await purgeBrokenYouTubeCookies(targets, { forceLoggedOutPurge: !!(opts && opts.loggedOut) });
    if (purged > 0 && mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.webContents.send('deck-signin-done', { provider: 'youtube-browser' }); } catch (_) {}
    }
    return { ok: true, purged };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 120) };
  }
});
ipcMain.handle('yt-browser-auth-status', async () => {
  try {
    const cookies = await session.defaultSession.cookies.get({ domain: 'youtube.com' });
    const signedIn = hasYouTubeAuthCookies(cookies);
    return { ok: true, signedIn, count: (cookies || []).length };
  } catch (e) { return { ok: false, signedIn: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
ipcMain.handle('yt-browser-login', () => {
  try {
    const win = new BrowserWindow({
      width: 520, height: 740, autoHideMenuBar: true, title: 'Sign in to YouTube',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    try { deckTrackChildWindow(win); } catch (_) {}
    if (ELECTRON_HONEST_UA) try { win.webContents.setUserAgent(ELECTRON_HONEST_UA); } catch (_) {}
    win.loadURL(
      'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F',
      ELECTRON_HONEST_UA ? { userAgent: ELECTRON_HONEST_UA } : undefined
    );
    win.on('closed', () => {
      try { if (typeof cloudSync !== 'undefined' && cloudSync) cloudSync.markBucketDirty('yt_cookies'); } catch (_) {}
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-signin-done', { provider: 'youtube-browser' }); } catch (_) {}
    });
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
// Diagnostics + context: GPU/feature status, local network id, OS lock, subtitles.
ipcMain.handle('app-version', () => {
  try { return { ok: true, version: app.getVersion() }; }
  catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
ipcMain.handle('gpu-info', () => {
  try {
    const { screen: scr } = require('electron');
    return {
      ok: true,
      gpu: app.getGPUFeatureStatus(),
      versions: Object.assign({}, process.versions, { arch: process.arch, platform: process.platform }),
      os: (function() { try { return require('os').release(); } catch (_) { return ''; } })(),
      displays: scr.getAllDisplays().map(d => ({ w: d.size.width, h: d.size.height, scale: d.scaleFactor }))
    };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
// Local network fingerprint (no public IP lookup): non-internal IPv4s + iface names.
ipcMain.handle('net-id', () => {
  try {
    const os = require('os');
    const out = [];
    Object.keys(os.networkInterfaces()).forEach(nm => {
      (os.networkInterfaces()[nm] || []).forEach(a => {
        if (a.family === 'IPv4' && !a.internal) out.push({ iface: nm, ip: a.address });
      });
    });
    return { ok: true, nets: out };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
// Sibling subtitle files next to a local video (sidecar auto-load), subtitle
// file reads (renderer converts SRT→VTT itself so <track> always gets WebVTT
// over a blob: URL — Chromium renders no raw .srt and blocks file:// tracks
// from the http:// UI), and embedded MKV subtitle extraction via ffmpeg.
const deckSubs = require('./main-modules/subs');
ipcMain.handle('subs-siblings', (_e, file, altPath) => {
  try {
    const vp = deckLocalPath(file, altPath);
    if (!vp) return { ok: false, error: 'no local path for this video (open it via folder / double-click, not the File picker)' };
    return deckSubs.siblingSubs(vp);
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
ipcMain.handle('subs-read', async (_e, file) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    const vp = deckLocalPath(file, file);
    if (!vp || /^(\\\\|\/\/)/.test(vp)) return { ok: false, error: 'no local path' };
    if (/\.(ass|ssa|sub|sbv|smi|sami|txt)$/i.test(vp)) return playable.subToSrt(vp);
    return deckSubs.readSubFile(vp);
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
// Any renderer-side reference to a local file (file:// URL, /__media/ URL or
// raw path) → absolute path.
let mediaRelinks = null;
function deckLocalPath(target, altPath) {
  let vp = null;
  try { vp = deckSubs.resolveVideoPath(target, (t) => { try { return mediaSources.pathForToken(t); } catch (_) { return null; } }); } catch (_) {}
  if (!vp && altPath) {
    const ap = String(altPath);
    if (/^[A-Za-z]:[\\/]/.test(ap) || ap.startsWith('\\\\') || ap.startsWith('/')) vp = ap;
  }
  if(vp&&mediaRelinks){const resolved=mediaRelinks.resolve(vp);void mediaRelinks.remember(resolved);return resolved;}
  return vp || null;
}
mediaRelinks = require('./main-modules/media-relinks').register({ipcMain,app,dialog:require('electron').dialog,BrowserWindow,isUIURL:uiOrigin.isUIURL,transcripts:()=>transcriptionRuntime});
require('./main-modules/audio-alignment').register({ipcMain,isUIURL:uiOrigin.isUIURL,resolve:t=>deckLocalPath(t,t)});
const getDeckDeviceName = () => {
  try {
    const s = loadSettings() || {};
    if (s.deviceDisplayName && String(s.deviceDisplayName).trim()) return String(s.deviceDisplayName).trim();
  } catch (_) {}
  try { return require('os').hostname() || 'This PC'; } catch (_) { return 'This PC'; }
};
const localMediaMod = require('./main-modules/local-media');
localMediaMod.register(ipcMain, require('electron'), {
  resolve: (t) => deckLocalPath(t, t),
  getWin: () => mainWindow,
  getDeviceName: getDeckDeviceName
});
require('./main-modules/lan-media').register(ipcMain, require('electron'), {
  resolve: (t) => deckLocalPath(t, t),
  makeThumb: localMediaMod.makeThumb,
  getWin: () => mainWindow,
  getSyncAccount: () => {
    try {
      const st = cloudSync && typeof cloudSync.publicStatus === 'function' ? cloudSync.publicStatus() : null;
      return {
        signedIn: !!(st && st.signedIn && st.userId),
        userId: String((st && st.userId) || ''),
        email: String((st && st.email) || '')
      };
    } catch (_) {
      return { signedIn: false, userId: '', email: '' };
    }
  },
  loadSettings: () => ({ ...DEFAULT_SETTINGS, ...loadSettings() }),
  patchSettings: (patch) => {
    try {
      settings = { ...DEFAULT_SETTINGS, ...loadSettings(), ...(patch || {}) };
      saveSettings(settings);
    } catch (_) {}
  }
});
transcriptionRuntime = require('./main-modules/transcription').register(ipcMain, require('electron'), {
  resolve: (t) => deckLocalPath(t, t),
  isUIURL: uiOrigin.isUIURL,
  isBackground: () => {
    try { return !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || !mainWindow.isFocused(); } catch (_) { return true; }
  },
  notify: (job) => {
    try {
      const ok = job.state === 'complete';
      const detail = ok
        ? (job.segments ? job.segments + ' lines · ' + job.name : 'No speech detected · ' + job.name)
        : (job.error || 'Open Transcripts to retry.');
      const hidden = (() => { try { return !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible(); } catch (_) { return true; } })();
      const notice = { title: ok ? 'Transcript ready' : 'Transcription needs attention', body: String(detail).slice(0, 200) };
      deckNoteTranscriptionNotice(notice.title, notice.body);
      deckShowNotification(
        notice,
        [], () => deckOpenTranscription(job), () => {},
        hidden ? { notifyDeck: false, notifySystem: true } : {}
      );
    } catch (_) {}
  }
});
require('./main-modules/mem-monitor').register(ipcMain, require('electron'), {
  getWin: () => mainWindow,
  children: () => playable.children(),
  killChild: (pid) => playable.killChild(pid)
});
const chapterWindow = require('./main-modules/chapter-window').register(require('electron'), { getWin: () => mainWindow, places, origin: uiOrigin.ORIGIN, getIcon: loadAppIcon });
const playQueueWindow = require('./main-modules/play-queue-window').register(require('electron'), { getWin: () => mainWindow, places, origin: uiOrigin.ORIGIN, getIcon: loadAppIcon });
playable.register(ipcMain, require('electron'), {
  resolve: (t) => deckLocalPath(t, t),
  getWin: () => mainWindow,
  getPort: () => serverPort,
  media: mediaSources
});
// Embedded subtitle streams of a local file (for the track picker).
ipcMain.handle('subs-embedded-list', async (_e, file, altPath) => {
  try {
    const vp = deckLocalPath(file, altPath);
    if (!vp) return { ok: false, error: 'no-path' };
    const probe = await deckSubs.probeSubStreams(vp);
    if (!probe.ok) return probe;
    return { ok: true, streams: probe.streams.map(s => Object.assign({}, s, { text: deckSubs.TEXT_SUB_CODECS.has(s.codec) })) };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
ipcMain.handle('subs-embedded', async (_e, file, altPath, streamIndex) => {
  try {
    const vp = deckLocalPath(file, altPath);
    if (!vp) return { ok: false, error: 'no-path' };
    const probe = await deckSubs.probeSubStreams(vp);
    if (!probe.ok) return probe;
    if (!probe.streams.length) return { ok: false, error: 'none', count: 0 };
    const want = (streamIndex != null && isFinite(+streamIndex)) ? probe.streams.find(s => s.mapIndex === +streamIndex && deckSubs.TEXT_SUB_CODECS.has(s.codec)) : null;
    const pick = want || deckSubs.pickTextStream(probe.streams);
    if (!pick) {
      const codecs = probe.streams.map(s => s.codec).filter(Boolean).join(',');
      return { ok: false, error: 'image-subs', count: probe.streams.length, codecs };
    }
    const ex = await deckSubs.extractSubStream(vp, pick.mapIndex);
    if (!ex.ok) return ex;
    return { ok: true, text: ex.text, lang: pick.lang || 'en', codec: pick.codec, count: probe.streams.length, title: pick.title || '', mapIndex: pick.mapIndex };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
const deckChapters = require('./main-modules/chapters');
ipcMain.handle('chapters-read', async (_e, file, altPath) => {
  try {
    const vp = deckLocalPath(file, altPath);
    if (!vp) return { ok: false, error: 'no-path' };
    return deckChapters.readChapters(vp);
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
ipcMain.handle('chapters-write', async (_e, file, altPath, chapters) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    const vp = deckLocalPath(file, altPath);
    if (!vp) return { ok: false, error: 'no-path' };
    return deckChapters.writeChapters(vp, chapters);
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
ipcMain.handle('subs-pick', async () => {
  try {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog({ title: 'Choose subtitle file', filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt', 'ass', 'ssa', 'sub', 'sbv', 'smi'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelled: true };
    return { ok: true, file: r.filePaths[0] };
  } catch (e) { return { ok: false }; }
});
// Keep the machine awake while recording (video or audio). Idempotent.
let recPowerId = null;
ipcMain.handle('rec-power', (_e, on) => {
  try {
    if (on && recPowerId == null) { try { recPowerId = powerSaveBlocker.start('prevent-display-sleep'); } catch (_) { recPowerId = -1; } }
    else if (!on && recPowerId != null) { try { if (recPowerId >= 0) powerSaveBlocker.stop(recPowerId); } catch (_) {} recPowerId = null; }
    return { ok: true, held: recPowerId != null };
  } catch (e) { return { ok: false }; }
});

// Emergency auto-backups (renderer dumps localStorage+settings on quit;
// newest 5 kept, manual export lives in More menu).
function scrubBackupPayload(dump) {
  if (!dump || typeof dump !== 'object') return dump;
  const out = { ...dump };
  if (out.settings && typeof out.settings === 'object' && !Array.isArray(out.settings)) {
    const s = { ...out.settings };
    SENSITIVE_SETTINGS_KEYS.forEach((k) => { delete s[k]; });
    out.settings = s;
  }
  if (out.local && typeof out.local === 'object' && !Array.isArray(out.local)) {
    const l = { ...out.local };
    delete l.deck_ai_key;
    delete l.deck_ai_vault_v1;
    delete l.deck_rest_token;
    if (typeof l.deck_subs_v1 === 'string') {
      try {
        const sub = JSON.parse(l.deck_subs_v1 || '{}');
        if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
          delete sub.pass;
          delete sub.key;
          l.deck_subs_v1 = JSON.stringify(sub);
        } else {
          delete l.deck_subs_v1;
        }
      } catch (_) {
        delete l.deck_subs_v1;
      }
    }
    out.local = l;
  }
  return out;
}
ipcMain.handle('save-backup', (_e, dump) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    if (!dump || typeof dump !== 'object') return { ok: false };
    const cleanDump = scrubBackupPayload(dump);
    const dir = path.join(app.getPath('userData'), 'backups');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, 'deck-backup-' + stamp + '.json');
    fs.writeFileSync(file, JSON.stringify({ app: 'deck', v: 1, at: Date.now(), data: cleanDump }, null, 2), 'utf8');
    let files = [];
    try {
      files = fs.readdirSync(dir).filter(f => /^deck-backup-.*\.json$/.test(f)).sort();
      while (files.length > 5) {
        const old = files.shift();
        try { fs.unlinkSync(path.join(dir, old)); } catch (_) {}
      }
    } catch (_) {}
    return { ok: true, file, kept: files.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

// Explicit native Save dialog: Blob downloads are unreliable in the desktop UI.
ipcMain.handle('save-history-stats', async (event, payload) => {
  try {
    if (!uiOrigin.isUIURL(event.senderFrame?.url) || event.senderFrame !== event.sender.mainFrame) return { ok: false, error: 'Deck window required' };
    const kind = payload?.kind;
    if (!['csv', 'json'].includes(kind) || typeof payload.text !== 'string' || Buffer.byteLength(payload.text, 'utf8') > 20 * 1024 * 1024) return { ok: false, error: 'Invalid statistics export' };
    const { dialog } = require('electron'), owner = BrowserWindow.fromWebContents(event.sender);
    const name = 'deck-watch-stats-' + new Date().toISOString().slice(0, 10) + '.' + kind;
    const result = await dialog.showSaveDialog(owner, { title: 'Export viewing statistics', buttonLabel: 'Save', defaultPath: path.join(app.getPath('downloads'), name), filters: [{ name: kind.toUpperCase(), extensions: [kind] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    const file = path.extname(result.filePath) ? result.filePath : result.filePath + '.' + kind;
    await fs.promises.writeFile(file, payload.text, 'utf8');
    return { ok: true, file };
  } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 160) }; }
});

// Network health report: the renderer sends every format, the Save dialog's
// chosen extension picks which one is written (CSV samples by default).
let playlistExportBusy = false;
ipcMain.handle('playlist-import-youtube', async (event, listId) => {
  if (!uiOrigin.isUIURL(event.senderFrame?.url) || event.senderFrame !== event.sender.mainFrame) return {ok:false,error:'Deck window required'};
  try {
    const pe = require('./main-modules/playlist-export');
    return await pe.importYoutube(listId, {
      token: String(listId || '') === 'WL' ? null : await refreshYouTubeToken(),
      requestGet: async (endpoint,token) => {
        const response=await fetch('https://www.googleapis.com/youtube/v3/'+endpoint,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)}),data=await response.json();
        if(!response.ok)throw Error(data.error?.message||('YouTube HTTP '+response.status));return data;
      },
      fetchWatchLater: async () => {
        const needAuthRes = { ok: false, needAuth: true, error: 'Sign in to YouTube in Deck to import Watch Later (Google disabled Watch Later in the YouTube Data API).' };
        const sessions = [];
        if (session && session.defaultSession) sessions.push(session.defaultSession);
        try {
          const webSes = session.fromPartition('persist:web');
          if (webSes && webSes !== session.defaultSession) sessions.push(webSes);
        } catch (_) {}
        let lastErr = null;
        for (const ses of sessions) {
          if (!ses || typeof ses.fetch !== 'function') continue;
          try {
            const resp = await ses.fetch('https://www.youtube.com/playlist?list=WL', {
              headers: { 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': SPOTIFY_UA },
              signal: AbortSignal.timeout(20000)
            });
            const finalUrl = String(resp.url || '');
            const html = await resp.text();
            if (/accounts\.google\.com|\/ServiceLogin/i.test(finalUrl)) {
              lastErr = needAuthRes;
              continue;
            }
            const parsed = pe.extractWatchLaterFromHtml(html);
            if (parsed && parsed.ok) return parsed;
            lastErr = parsed;
          } catch (e) {
            lastErr = { ok: false, error: String((e && e.message) || e).slice(0, 300) };
          }
        }
        return lastErr || needAuthRes;
      }
    });
  } catch(e) {return {ok:false,error:String(e.message||e).slice(0,300)};}
});
ipcMain.handle('playlist-export-youtube', async (event, payload) => {
  if (!uiOrigin.isUIURL(event.senderFrame?.url) || event.senderFrame !== event.sender.mainFrame) return {ok:false,error:'Deck window required'};
  if (playlistExportBusy) return {ok:false,error:'A playlist export is already running.'};
  playlistExportBusy = true;
  try {
    return await require('./main-modules/playlist-export').exportYoutube(payload || {}, {
      token: await refreshYouTubeToken(),
      request: async (endpoint, body, token) => {
        const response = await fetch('https://www.googleapis.com/youtube/v3/' + endpoint, {method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
        const data = await response.json();
        if (!response.ok) throw Error(data.error?.message || ('YouTube HTTP '+response.status));
        return data;
      }
    });
  } catch (e) { return {ok:false,error:String(e.message || e).slice(0,300)}; }
  finally { playlistExportBusy = false; }
});
require('./main-modules/chart-export').register({ipcMain,app,BrowserWindow,dialog:require('electron').dialog,isUIURL:uiOrigin.isUIURL});
ipcMain.handle('save-net-report', async (event, payload) => {
  try {
    if (!uiOrigin.isUIURL(event.senderFrame?.url) || event.senderFrame !== event.sender.mainFrame) return { ok: false, error: 'Deck window required' };
    const kinds = ['csv', 'json', 'txt'];
    if (!payload || !kinds.every(k => typeof payload[k] === 'string' && Buffer.byteLength(payload[k], 'utf8') <= 20 * 1024 * 1024)) return { ok: false, error: 'Invalid network report' };
    const { dialog } = require('electron'), owner = BrowserWindow.fromWebContents(event.sender);
    const name = 'deck-network-' + new Date().toISOString().slice(0, 10) + '.csv';
    const result = await dialog.showSaveDialog(owner, { title: 'Export network report', buttonLabel: 'Save', defaultPath: path.join(app.getPath('downloads'), name),
      filters: [{ name: 'CSV samples', extensions: ['csv'] }, { name: 'JSON report', extensions: ['json'] }, { name: 'Text summary', extensions: ['txt'] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true };
    let ext = path.extname(result.filePath).slice(1).toLowerCase();
    const file = kinds.includes(ext) ? result.filePath : result.filePath + '.csv';
    if (!kinds.includes(ext)) ext = 'csv';
    await fs.promises.writeFile(file, payload[ext], 'utf8');
    return { ok: true, file, kind: ext };
  } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 160) }; }
});

// Pointer position in page (CSS) pixels of the window that asks, or null
// when outside it. Embeds are separate processes: the page gets no mouse
// events while the pointer is inside one, so hover features poll this.
ipcMain.handle('deck-cursor', (evt) => {
  try {
    const win = BrowserWindow.fromWebContents(evt.sender);
    if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return null;
    const p = screen.getCursorScreenPoint();
    const b = win.getContentBounds();
    if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return null;
    const z = evt.sender.getZoomFactor() || 1;
    return { x: (p.x - b.x) / z, y: (p.y - b.y) / z, focused: win.isFocused() };
  } catch (_) { return null; }
});
ipcMain.handle('get-always-on-top', () => {
  try {
    return !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isAlwaysOnTop());
  } catch (e) { return false; }
});

ipcMain.handle('toggle-mini-player', (_event, options) => {
  if (!mainWindow) return false;
  const wanted = options && typeof options.enabled === 'boolean' ? options.enabled : !isMini;
  if (wanted) {
    if (!isMini) normalBounds = mainWindow.getBounds();
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    mainWindow.setMinimumSize(360, 220);
    const area = workAreaFor(mainWindow);
    const corner = options && options.corner;
    if (['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(corner)) {
      const width = Math.min(480, area.width), height = Math.min(300, area.height);
      mainWindow.setBounds({ x: corner.endsWith('right') ? area.x + area.width - width : area.x,
        y: corner.startsWith('bottom') ? area.y + area.height - height : area.y, width, height });
    } else mainWindow.setSize(480, 300, true);
    mainWindow.setAlwaysOnTop(true);
    isMini = true;
  } else {
    if (normalBounds) mainWindow.setBounds(normalBounds);
    else mainWindow.setSize(1280, 900, true);
    places.recover('main');
    mainWindow.setMinimumSize(480, 320);
    isMini = false;
    // Leaving mini must not leave the window stuck on top.
    try { mainWindow.setAlwaysOnTop(pinOnTop); } catch (e) {}
  }
  return isMini;
});

ipcMain.handle('get-mini-state', () => isMini);

let deckImgInflight = 0; const deckImgWaiters = [];
async function deckImgAcquire() { if (deckImgInflight < 4 && !deckImgWaiters.length) { deckImgInflight++; return; } await new Promise(r => deckImgWaiters.push(r)); }
function deckImgRelease() { const w = deckImgWaiters.shift(); if (w) { w(); return; } deckImgInflight = Math.max(0, deckImgInflight - 1); }

ipcMain.handle('fetch-image-data', async (_evt, url) => {
  if (!isTrustedDeckEvent(_evt)) return { ok: false, error: 'Deck window required' };
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return { ok: false };
  await deckImgAcquire();
  try {
    let res;
    try {
      ({ res } = await safePublicFetch(url, { httpsOnly: true, headers: { 'User-Agent': 'Mozilla/5.0 DeckPlayer/1.0', Accept: 'image/*' }, signal: AbortSignal.timeout(10000) }));
    } catch (e) {
      if (e && /blocked|redirect/.test(String(e.message || ''))) return { ok: false, error: 'blocked host' };
      throw e;
    }
    if (!res.ok) { try { await res.body?.cancel?.(); } catch (_) {} return { ok: false, status: res.status }; }
    const ct = String(res.headers.get('content-type') || 'image/jpeg').toLowerCase().split(';')[0].trim();
    if (!/^image\/(?:png|jpe?g|gif|webp|avif|x-icon|vnd\.microsoft\.icon)$/.test(ct)) { try { await res.body?.cancel?.(); } catch (_) {} return { ok: false, error: 'unsupported image type' }; }
    let buf;
    try { buf = await readBoundedBuffer(res, 5 * 1024 * 1024); }
    catch (e) { return { ok: false, error: /too large/.test(String((e && e.message) || e)) ? 'image too large' : String((e && e.message) || e).slice(0, 120) }; }
    return { ok: true, dataUrl: 'data:' + ct + ';base64,' + buf.toString('base64') };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  } finally { deckImgRelease(); }
});

ipcMain.handle('twitch-user', async (_evt, login) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    if (!settings.twitchClientId || !login) return { ok: false, error: 'no client id or login' };
    const headers = {
      'Client-ID': String(settings.twitchClientId).trim(),
      Accept: 'application/json',
      'User-Agent': 'DeckPlayer/1.0'
    };
    // Prefer oauth token if connected
    try {
      const access = await refreshTwitchToken();
      if (access) headers.Authorization = 'Bearer ' + access;
    } catch (_) {}
    const res = await fetch(
      'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(String(login).toLowerCase()),
      { headers }
    );
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// ——— Follow / subscribe both ways + channel extras ———
// Twitch removed the Helix follow endpoints (2021): both go through the
// web-follow runner (twitch.tv's own API with the signed-in session, else
// the channel page's button).
ipcMain.handle('twitch-follow', async (_e, login) => {
  const r = await require('./main-modules/web-follow').run({ platform: 'twitch', channel: String(login || ''), action: 'follow' });
  if (r && r.ok) deckLog('info', 'twitch', 'followed ' + login + ' via ' + r.via);
  return r;
});
ipcMain.handle('twitch-unfollow', async (_e, login) => {
  const r = await require('./main-modules/web-follow').run({ platform: 'twitch', channel: String(login || ''), action: 'unfollow' });
  if (r && r.ok) deckLog('info', 'twitch', 'unfollowed ' + login + ' via ' + r.via);
  return r;
});
ipcMain.handle('twitch-channel-events', async (_e, login) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, error: 'Set Twitch Client-ID in Settings first.' };
    const access = await refreshTwitchToken();
    if (!access) return { ok: false, error: 'Connect Twitch first (More → Log in).' };
    const H = { 'Client-ID': clientId, Authorization: 'Bearer ' + access, Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' };
    const uRes = await fetch('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(String(login || '').toLowerCase()), { headers: H });
    const u = await uRes.json().catch(() => null);
    const bid = u && u.data && u.data[0] && u.data[0].id;
    if (!bid) return { ok: false, error: 'Channel not found' };
    const out = {};
    const gets = [
      ['predictions', 'https://api.twitch.tv/helix/predictions?broadcaster_id=' + bid + '&first=1'],
      ['polls', 'https://api.twitch.tv/helix/polls?broadcaster_id=' + bid + '&first=1'],
      ['hype', 'https://api.twitch.tv/helix/hype_train/events?broadcaster_id=' + bid + '&first=1'],
      ['markers', 'https://api.twitch.tv/helix/streams/markers?user_id=' + bid + '&first=5']
    ];
    for (const [k, url] of gets) {
      try {
        const r = await fetch(url, { headers: H });
        const j = await r.json().catch(() => null);
        out[k] = r.ok ? { ok: true, data: (j && j.data) || [] } : { ok: false, error: 'needs broadcaster/mod token (' + r.status + ')' };
      } catch (err) { out[k] = { ok: false, error: String((err && err.message) || err).slice(0, 100) }; }
    }
    return { ok: true, events: out };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
// Vote in a Twitch poll / prediction (needs a connected Twitch account).
ipcMain.handle('twitch-vote', async (_e, p) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    const access = await refreshTwitchToken();
    if (!access) return { ok: false, error: 'Connect Twitch first (More → Log in).' };
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, error: 'Set Twitch Client-ID in Settings first.' };
    const H = { 'Client-ID': clientId, Authorization: 'Bearer ' + access, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' };
    const kind = String((p && p.kind) || '').toLowerCase();
    if (kind === 'poll') {
      const r = await fetch('https://api.twitch.tv/helix/polls/votes', { method: 'POST', headers: H, body: JSON.stringify({ broadcaster_id: String(p.broadcasterId || ''), id: String(p.id || ''), choice_ids: [String(p.choiceId || '')] }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) return { ok: false, error: 'Twitch said ' + r.status + ': ' + String((j && j.message) || '').slice(0, 120) };
      return { ok: true };
    }
    if (kind === 'prediction') {
      const r = await fetch('https://api.twitch.tv/helix/predictions', { method: 'PATCH', headers: H, body: JSON.stringify({ broadcaster_id: String(p.broadcasterId || ''), id: String(p.id || ''), outcome_id: String(p.choiceId || ''), channel_points: Math.max(10, Math.min(2000000, +p.points || 100)) }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) return { ok: false, error: 'Twitch said ' + r.status + ': ' + String((j && j.message) || '').slice(0, 120) };
      return { ok: true };
    }
    return { ok: false, error: 'bad vote kind' };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
// Disk usage by Deck data category (async fs.promises — never blocks main process).
ipcMain.handle('deck-disk-usage', async () => {
  try {
    const du = async (d) => {
      let bytes = 0, files = 0;
      const walk = async (dir) => {
        let entries = [];
        try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const en of entries) {
          const fp = path.join(dir, en.name);
          try {
            if (en.isDirectory()) await walk(fp);
            else { const st = await fs.promises.stat(fp); bytes += st.size || 0; files++; }
          } catch (_) {}
        }
      };
      try { await walk(d); } catch (_) {}
      return { bytes, files };
    };
    const ud = app.getPath('userData');
    const out = { dir: ud, cats: {} };
    const cats = {
      recordings: ['recordings', 'Deck Recordings'],
      downloads: ['downloads'],
      chatlogs: ['chatlogs'],
      thumbs: ['thumbs', 'thumbnails', 'local-thumbs', 'cache'],
      offline: ['offline'],
      playable: ['playable'],
      transcripts: ['transcripts'],
      dvr: ['dvr'],
      subcache: ['subcache'],
      backups: ['backups']
    };
    if (TORRENT_EDITION) cats.torrentThumbs = ['torrent-thumbnails'];
    await Promise.all(Object.keys(cats).map(async (k) => {
      let b = 0, f = 0;
      for (const sub of cats[k]) {
        const d = path.join(ud, sub);
        try {
          const st = await fs.promises.stat(d);
          if (st.isDirectory()) { const r = await du(d); b += r.bytes; f += r.files; }
        } catch (_) {}
      }
      out.cats[k] = { bytes: b, files: f };
    }));
    try {
      const mediaDir = String((settings && settings.mediaSaveDir) || '');
      if (mediaDir) {
        const st = await fs.promises.stat(mediaDir).catch(() => null);
        if (st && st.isDirectory()) out.cats.mediaDir = Object.assign({ dir: mediaDir }, await du(mediaDir));
      }
    } catch (_) {}
    return { ok: true, usage: out };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
});
// Delete oldest files first until a category fits maxBytes (or wipe it when
// maxBytes is 0). Recordings / downloads / offline entries are only touched
// when the renderer passes an explicit confirm — the UI asks every time.
ipcMain.handle('deck-disk-prune', async (_e, p) => {
  try {
    const cat = String((p && p.cat) || '');
    const maxBytes = Math.max(0, Number((p && p.maxBytes) || 0) || 0);
    const confirmed = !!(p && p.confirmed);
    const SAFE = { chatlogs: 1, thumbs: 1, torrentThumbs: 1, subcache: 1, dvr: 1, playable: 1 };
    const USER = { recordings: 1, downloads: 1, offline: 1 };
    if (!SAFE[cat] && !USER[cat]) return { ok: false, error: 'unknown category' };
    if (USER[cat] && !confirmed) return { ok: false, error: 'needs confirm' };
    const ud = app.getPath('userData');
    const subs = {
      recordings: ['recordings', 'Deck Recordings'],
      downloads: ['downloads'],
      chatlogs: ['chatlogs'],
      thumbs: ['thumbs', 'thumbnails', 'local-thumbs', 'cache'],
      offline: ['offline'],
      playable: ['playable'],
      dvr: ['dvr'],
      subcache: ['subcache'],
      torrentThumbs: ['torrent-thumbnails']
    }[cat] || [];
    const files = [];
    const walk = async (dir) => {
      let entries = [];
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const en of entries) {
        const fp = path.join(dir, en.name);
        try {
          if (en.isDirectory()) await walk(fp);
          else { const st = await fs.promises.stat(fp); files.push({ fp, size: st.size || 0, at: st.mtimeMs || 0 }); }
        } catch (_) {}
      }
    };
    for (const s of subs) {
      const d = path.isAbsolute(s) ? s : path.join(ud, s);
      try {
        const st = await fs.promises.stat(d);
        if (st.isDirectory()) await walk(d);
      } catch (_) {}
    }
    files.sort((a, b) => a.at - b.at);
    let bytes = files.reduce((a, f) => a + f.size, 0);
    let removed = 0;
    for (const f of files) {
      if (maxBytes > 0 && bytes <= maxBytes) break;
      if (maxBytes <= 0 && !SAFE[cat]) break;
      try { await fs.promises.unlink(f.fp); removed++; bytes -= f.size; } catch (_) {}
    }
    return { ok: true, removed, bytes };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 140) }; }
});
ipcMain.handle('deck-rest-info', async () => {
  try {
    const info = global.__deckRest || { port: 0, on: false };
    return { ok: true, port: info.port || 0, on: !!info.on };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
ipcMain.handle('deck-rest-token', async () => {
  try {
    const { loadToken } = require('./main-modules/rest-api');
    return { ok: true, token: loadToken(app.getPath('userData')) };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
async function deckYTAccess() {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const access = await refreshYouTubeToken();
  if (!access) return { error: 'Connect YouTube first (Settings → Connect accounts).' };
  return { access };
}
ipcMain.handle('youtube-sub-status', async (_e, channelId) => {
  try {
    const a = await deckYTAccess();
    if (a.error) return { ok: false, error: a.error };
    const cid = String(channelId || '').trim();
    if (!cid) return { ok: false, error: 'no channel id' };
    const res = await fetch('https://www.googleapis.com/youtube/v3/subscriptions?part=id&mine=true&forChannelId=' + encodeURIComponent(cid), {
      headers: { Authorization: 'Bearer ' + a.access, Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' }
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: 'YouTube said ' + res.status };
    const items = (j && j.items) || [];
    return { ok: true, subscribed: items.length > 0, subId: items.length ? items[0].id : null };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
ipcMain.handle('youtube-subscribe', async (_e, channelId) => {
  try {
    const a = await deckYTAccess();
    if (a.error) return { ok: false, error: a.error };
    const cid = String(channelId || '').trim();
    if (!cid) return { ok: false, error: 'no channel id' };
    const res = await fetch('https://www.googleapis.com/youtube/v3/subscriptions?part=snippet', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + a.access, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' },
      body: JSON.stringify({ snippet: { resourceId: { kind: 'youtube#channel', channelId: cid } } })
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: 'YouTube said ' + res.status + ': ' + String((j && j.error && j.error.message) || '').slice(0, 140) };
    deckLog('info', 'youtube', 'subscribed ' + cid);
    return { ok: true, subId: j && j.id };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
ipcMain.handle('youtube-unsubscribe', async (_e, subId) => {
  try {
    const a = await deckYTAccess();
    if (a.error) return { ok: false, error: a.error };
    const sid = String(subId || '').trim();
    if (!sid) return { ok: false, error: 'no subscription id' };
    const res = await fetch('https://www.googleapis.com/youtube/v3/subscriptions?id=' + encodeURIComponent(sid), {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + a.access, 'User-Agent': 'DeckPlayer/1.0' }
    });
    if (!res.ok && res.status !== 204) return { ok: false, error: 'YouTube said ' + res.status };
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
ipcMain.handle('youtube-rate', async (_e, payload) => {
  try {
    const a = await deckYTAccess();
    if (a.error) return { ok: false, error: a.error };
    const vid = String((payload && payload.videoId) || '').trim();
    const rating = String((payload && payload.rating) || '').trim();
    if (!vid || (rating !== 'like' && rating !== 'dislike' && rating !== 'none')) return { ok: false, error: 'bad request' };
    const res = await fetch('https://www.googleapis.com/youtube/v3/videos/rate?id=' + encodeURIComponent(vid) + '&rating=' + rating, {
      method: 'POST', headers: { Authorization: 'Bearer ' + a.access, 'User-Agent': 'DeckPlayer/1.0' }
    });
    if (!res.ok && res.status !== 204) return { ok: false, error: 'YouTube said ' + res.status };
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
function deckParseChapters(desc) {
  return youtubeDescription.parseChapters(desc);
}
// YouTube auto-generated chapters (AUTO_CHAPTERS) and structured description
// chapters live in InnerTube /youtubei/v1/next (not shortDescription or Data
// API v3). Anonymous /next requests are A/B bucketed by visitorData; once we
// obtain a visitorData that returns AUTO_CHAPTERS, reusing it keeps subsequent
// fetches at a single request with ~100% hit rate.
async function deckYtFetch(url, opts) {
  try {
    const { net: eNet } = require('electron');
    if (app && typeof app.isReady === 'function' && app.isReady() && eNet && typeof eNet.fetch === 'function') {
      return await eNet.fetch(url, opts);
    }
  } catch (_) {}
  return await fetch(url, opts);
}
let deckYtChaptersVisitorData = '';
const deckYtStructuredChapCache = new Map();
const deckYtStructuredChapInflight = new Map();
async function deckYoutubeStructuredChapters(videoId) {
  const vid = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return [];
  const now = Date.now();
  const cached = deckYtStructuredChapCache.get(vid);
  if (cached && now - cached.at < 300000) return cached.chapters;
  if (deckYtStructuredChapInflight.has(vid)) return deckYtStructuredChapInflight.get(vid);
  const task = (async () => {
    try {
      const fetchOnce = async (visitorData) => {
        const headers = {
          'User-Agent': YT_UA,
          'Accept-Language': 'en-US,en;q=0.9',
          'Content-Type': 'application/json'
        };
        const client = { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' };
        if (visitorData) {
          headers['X-Goog-Visitor-Id'] = visitorData;
          client.visitorData = visitorData;
        }
        const res = await deckYtFetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
          method: 'POST',
          headers,
          body: JSON.stringify({ context: { client }, videoId: vid }),
          signal: AbortSignal.timeout(12000)
        });
        if (!res.ok) return { chapters: [], visitorData: '' };
        const json = await res.json().catch(() => null);
        if (!json) return { chapters: [], visitorData: '' };
        const chapters = youtubeDescription.parseStructuredChapters(json);
        const respVd = String((json.responseContext && json.responseContext.visitorData) || visitorData || '');
        const hasAuto = JSON.stringify(json.playerOverlays || '').includes('AUTO_CHAPTERS');
        return { chapters, visitorData: respVd, hasAuto };
      };
      let chapters = [];
      if (deckYtChaptersVisitorData) {
        const r = await fetchOnce(deckYtChaptersVisitorData);
        chapters = r.chapters;
      } else {
        // Cold start: probe up to 4 fresh anonymous buckets until one carries AUTO_CHAPTERS.
        for (let attempt = 0; attempt < 4; attempt++) {
          const r = await fetchOnce('');
          if (r.hasAuto && r.visitorData) deckYtChaptersVisitorData = r.visitorData;
          if (r.chapters.length) { chapters = r.chapters; break; }
          if (r.hasAuto) break;
        }
      }
      deckYtStructuredChapCache.set(vid, { at: Date.now(), chapters });
      if (deckYtStructuredChapCache.size > 200) {
        const oldest = deckYtStructuredChapCache.keys().next().value;
        if (oldest) deckYtStructuredChapCache.delete(oldest);
      }
      return chapters;
    } catch (_) {
      return [];
    } finally {
      deckYtStructuredChapInflight.delete(vid);
    }
  })();
  deckYtStructuredChapInflight.set(vid, task);
  return task;
}
function deckYoutubeCount(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = typeof value === 'string' ? value.trim() : value;
  if (text === '' || typeof text === 'string' && !/^\d+$/.test(text)) return null;
  const n = Number(text); return Number.isFinite(n) && n >= 0 ? n : null;
}
// ISO-8601 duration from the Data API (PT1H2M3S) → seconds.
function deckYoutubeIsoDuration(text) {
  const m = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(String(text || ''));
  if (!m) return null;
  const sec = (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
  return sec > 0 ? sec : null;
}
function deckYoutubeWatchViews(html, videoId) {
  const marker = /"videoDetails"\s*:\s*\{/.exec(html);
  if (!marker) return null;
  const start = marker.index + marker[0].length - 1;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quoted) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') quoted = false; continue; }
    if (ch === '"') quoted = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try { const data = JSON.parse(html.slice(start, i + 1)); return data.videoId && data.videoId !== videoId ? null : deckYoutubeCount(data.viewCount); } catch (_) { return null; }
    }
  }
  return null;
}
async function deckYoutubeDetailsStats(videoId, details) {
  const needsDescription=details.descriptionLimited===true||!details.desc;
  if (deckYoutubeCount(details.viewCount) != null&&!needsDescription) return details;
  const info = await deckYoutubePlayerInfo(videoId);
  if (!info.ok) return details;
  return Object.assign({}, details, {
    ok: true, viewCount: deckYoutubeCount(info.viewCount) != null ? info.viewCount : details.viewCount, live: details.live === true || info.live, liveContent: details.liveContent || info.liveContent,
    viewers: details.live === true && deckYoutubeCount(details.viewers) != null ? details.viewers : info.viewers,
    title: details.title || info.title, channel: details.channel || info.author, channelId: details.channelId || info.channelId,
    desc:needsDescription&&info.desc?info.desc:details.desc,
    descriptionLimited:needsDescription&&info.desc?false:details.descriptionLimited,
    chapters:details.chapters?.length?details.chapters:info.chapters||[],
    pubMs: info.pubMs, durSec: info.durSec
  });
}
ipcMain.handle('yt-video-details', async (_e, videoId) => {
  try {
    const vid = String(videoId || '').trim();
    if (!/^[A-Za-z0-9_-]{6,}$/.test(vid)) return { ok: false, error: 'bad video id' };
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    if (settings.youtubeApiKey) {
      try {
        const res = await deckYtFetch('https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics,liveStreamingDetails&id=' + encodeURIComponent(vid) + '&key=' + encodeURIComponent(settings.youtubeApiKey), {
          signal: AbortSignal.timeout(15000),
          headers: { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' }
        });
        const j = await res.json().catch(() => null);
        const it = j && j.items && j.items[0];
        const sn = it && it.snippet;
        if (sn) {
          const st = it.statistics || {};
          const ls = it.liveStreamingDetails || {};
          const liveNow = ls.concurrentViewers != null || !!ls.actualStartTime && !ls.actualEndTime;
          let chapters = deckParseChapters(sn.description);
          if (!chapters.length && !liveNow) {
            try { chapters = await deckYoutubeStructuredChapters(vid); } catch (_) {}
          }
          return await deckYoutubeDetailsStats(vid, {
            ok: true, title: sn.title || null, channel: sn.channelTitle || null, channelId: sn.channelId || null,
            desc: String(sn.description || '').slice(0, 12000), chapters,
            viewCount: deckYoutubeCount(st.viewCount),
            pubMs: Date.parse(sn.publishedAt || '') || null,
            durSec: deckYoutubeIsoDuration((it.contentDetails || {}).duration),
            live: liveNow, liveContent: ls.actualStartTime != null || liveNow,
            viewers: liveNow ? (+ls.concurrentViewers || 0) : null
          });
        }
      } catch (_) {}
    }
    const res = await deckYtFetch('https://www.youtube.com/watch?v=' + encodeURIComponent(vid) + '&hl=en', {
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }
    });
    const html = await res.text();
    // Google sometimes serves a bot-wall ("sorry") page to plain fetches —
    // detect it so callers can say "needs API key" instead of showing junk.
    if (/google\.com\/sorry|Our systems have detected unusual traffic/i.test(html)) {
      // oEmbed still answers key-free for title/author.
      try {
        const oe = await deckYtFetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid), {
          signal: AbortSignal.timeout(15000),
          headers: { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' }
        });
        const oj = await oe.json().catch(() => null);
        if (oj && oj.title) return await deckYoutubeDetailsStats(vid, { ok: true, title: oj.title, channel: oj.author_name || null, desc: null, chapters: [], limited: true });
      } catch (_) {}
      return await deckYoutubeDetailsStats(vid, { ok: false, error: 'YouTube is rate-limiting Deck right now — set a YouTube API key in Settings for details/chapters.', desc: null, chapters: [], limited: true });
    }
    const pick = (re) => { const m = html.match(re); return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 4000) : null; };
    const { desc: d, descriptionLimited } = youtubeDescription.fromWatchHtml(html);
    // A removed / unavailable video's page has no og:title or videoDetails,
    // and its <title> is just " - YouTube": that reads as no title, never as
    // "- YouTube" (nor the first stray "title" in the page JSON).
    const ytTitle = (t) => { const v = t ? t.replace(/\s*-\s*YouTube\s*$/i, '').trim() : ''; return v || null; };
    const title = ytTitle(pick(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']{1,200})/i)) || ytTitle(pick(/<title>([^<]{1,200})<\/title>/)) ||
      (html.indexOf('"videoDetails"') >= 0 ? pick(/"title":"((?:[^"\\]|\\.){1,200})"/) : null);
    const clean = (s) => s ? s.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/&#39;/g, "'") : s;
    // Key-free view/live stats from the watch page payload.
    let viewCount = null, liveNow = false, viewers = null;
    try {
      viewCount = deckYoutubeWatchViews(html, vid);
      const vdIdx = html.indexOf('"videoDetails"');
      const vdSlice = vdIdx >= 0 ? html.slice(vdIdx, vdIdx + 2000) : '';
      const lbIdx = html.indexOf('"liveBroadcastDetails"');
      const lbSlice = lbIdx >= 0 ? html.slice(lbIdx, lbIdx + 500) : '';
      const hasPrimaryMeta = vdIdx >= 0 || lbIdx >= 0;
      const isLiveHit = hasPrimaryMeta
        ? ((/"isLiveNow"\s*:\s*true/.test(lbSlice) || /"isLive"\s*:\s*true/.test(vdSlice)) && !/"isUpcoming"\s*:\s*true/.test(vdSlice))
        : (/"isLiveNow"\s*:\s*true|"isLive"\s*:\s*true/.test(html) && !/"isUpcoming"\s*:\s*true/.test(html));
      if (isLiveHit) {
        liveNow = true;
        const lv = ytLiveViewersFromHtml(html);
        if (lv != null && isFinite(lv)) viewers = lv;
      }
    } catch (_) {}
    let sbSpec = null;
    try {
      const sm = html.match(/"storyboards":\{"playerStoryboardSpecRenderer":\{"spec":"((?:[^"\\]|\\.)+)"/);
      if (sm) sbSpec = sm[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/').slice(0, 6000);
    } catch (_) {}
    // Upload date and duration are on the watch page itself, so the panel has
    // them even when the extra player-info round-trip is skipped below.
    let pubMs = null, durSec = null;
    try {
      const dm = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
      if (dm) durSec = Number(dm[1]) || null;
      const pm = html.match(/"publishDate"\s*:\s*"([^"]+)"/) || html.match(/"uploadDate"\s*:\s*"([^"]+)"/);
      if (pm) pubMs = Date.parse(pm[1]) || null;
    } catch (_) {}
    let chapters = deckParseChapters(d);
    if (!chapters.length && !liveNow) {
      chapters = youtubeDescription.chaptersFromWatchHtml(html);
      if (!chapters.length) {
        try { chapters = await deckYoutubeStructuredChapters(vid); } catch (_) {}
      }
    }
    return await deckYoutubeDetailsStats(vid, { ok: true, title: clean(title), channel: clean(pick(/"author":"((?:[^"\\]|\\.){1,200})"/)), desc: d, descriptionLimited, chapters, viewCount, pubMs, durSec, live: liveNow, viewers, sbSpec });
  } catch (e) { return await deckYoutubeDetailsStats(String(videoId || ''), { ok: false, error: String((e && e.message) || e).slice(0, 200), desc: null, chapters: [], limited: true }); }
});

// Transcript body parser: json3 events, srv3 <p t/d> XML, srv1 <text start/dur>
// XML, or VTT/SRT blocks. Returns [{ t, d, text }] (seconds, capped).
function ytParseTranscriptBody(bt) {
  return youtubeTranscript.parseBody(bt);
}
// Captions via the Innertube Android player endpoint. The web watch-page
// timedtext URL often answers 200 with an empty body to server-side fetches,
// while the Android player context returns downloadable tracks anonymously
// (same approach as yt-dlp). Returns { lang, auto, name, segments } or null.
async function ytTranscriptViaAndroid(vid, prefLang, watchHtml) {
  try {
    const key = (String(watchHtml || '').match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '';
    if (!key) return null;
    const pr = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false&key=' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'en', gl: 'US' } }, videoId: vid }),
      signal: AbortSignal.timeout(15000)
    });
    const pj = await pr.json().catch(() => null);
    const ctr = pj && pj.captions && pj.captions.playerCaptionsTracklistRenderer;
    const tracks = (ctr && ctr.captionTracks) || [];
    if (!tracks.length) return null;
    const pl = prefLang.toLowerCase();
    const pick = tracks.find(t => (t.languageCode || '').toLowerCase().indexOf(pl) === 0 && t.kind !== 'asr')
      || tracks.find(t => (t.languageCode || '').toLowerCase().indexOf('en') === 0 && t.kind !== 'asr')
      || tracks.find(t => (t.languageCode || '').toLowerCase().indexOf(pl) === 0)
      || tracks.find(t => (t.languageCode || '').toLowerCase().indexOf('en') === 0)
      || tracks[0];
    if (!pick || !pick.baseUrl) return null;
    const urls = [];
    const b0 = pick.baseUrl;
    urls.push(b0 + (b0.indexOf('?') >= 0 ? '&' : '?') + 'fmt=json3');
    urls.push(b0);
    for (const u of urls) {
      let bt = '';
      try {
        const tr = await fetch(u, { headers: { 'User-Agent': YT_UA, Accept: 'application/json,text/xml' }, signal: AbortSignal.timeout(15000) });
        bt = await tr.text();
      } catch (_) { bt = ''; }
      if (!bt || bt.length < 10) continue;
      const got = ytParseTranscriptBody(bt);
      if (got.length) {
        return {
          lang: pick.languageCode || prefLang, auto: pick.kind === 'asr',
          name: (pick.name && (pick.name.simpleText || pick.name.runsText)) || pick.languageCode || '',
          segments: got, duration: Number(pj.videoDetails?.lengthSeconds) || 0
        };
      }
    }
    return null;
  } catch (_) { return null; }
}
ipcMain.handle('yt-transcript', async (_e, p) => {
  try {
    const vid = String((p && p.videoId) || '').trim();
    const prefLang = String((p && p.lang) || 'en').trim().slice(0, 8) || 'en';
    if (!/^[A-Za-z0-9_-]{6,}$/.test(vid)) return { ok: false, error: 'bad video id' };
    const res = await fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(vid) + '&hl=en', {
      headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
      signal: AbortSignal.timeout(15000)
    });
    const html = await res.text();
    if (/google\.com\/sorry|unusual traffic/i.test(html)) return { ok: false, error: 'rate-limited', limited: true };
    if (/"isLiveNow"\s*:\s*true/.test(html) || /"isUpcoming"\s*:\s*true/.test(html)) return { ok: false, error: 'live' };
    const duration = Number((html.match(/"lengthSeconds"\s*:\s*"(\d+)"/) || [])[1]) || 0;
    const ci = html.indexOf('"captionTracks":');
    if (ci < 0) {
      // Watch page without player data (consent/bot page): the Android
      // player endpoint often still lists tracks.
      try {
        const alt = await ytTranscriptViaAndroid(vid, prefLang, html);
        if (alt && alt.segments && alt.segments.length) {
          return { ok: true, lang: alt.lang, auto: alt.auto, name: alt.name, segments: alt.segments, duration: duration || alt.duration || 0, via: 'innertube-android' };
        }
      } catch (_) {}
      return { ok: false, error: 'no-captions' };
    }
    let arr = null;
    try {
      let j = html.indexOf('[', ci);
      let depth = 0, instr = false, esc = false, end = -1;
      for (let k = j; k < html.length && k < j + 60000; k++) {
        const c = html[k];
        if (instr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') instr = false; }
        else { if (c === '"') instr = true; else if (c === '[') depth++; else if (c === ']') { depth--; if (!depth) { end = k + 1; break; } } }
      }
      if (end > j) arr = JSON.parse(html.slice(j, end));
    } catch (_) { arr = null; }
    if (!Array.isArray(arr) || !arr.length) return { ok: false, error: 'no-captions' };
    const norm = (t) => t.map(x => ({ baseUrl: x.baseUrl, lang: x.languageCode || '', kind: x.kind || '', name: (x.name && (x.name.simpleText || x.name.runsText)) || x.languageCode || '' }));
    const tracks = norm(arr);
    let pick = tracks.find(t => (t.lang || '').toLowerCase().indexOf(prefLang.toLowerCase()) === 0 && t.kind !== 'asr')
      || tracks.find(t => (t.lang || '').toLowerCase().indexOf('en') === 0 && t.kind !== 'asr')
      || tracks.find(t => t.kind !== 'asr') || tracks[0];
    if (!pick) return { ok: false, error: 'no-captions' };
    let url = pick.baseUrl;
    if (!/[?&]fmt=/.test(url)) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'fmt=json3';
    let j = null;
    try {
      const tr = await fetch(url, { headers: { 'User-Agent': YT_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      j = await tr.json().catch(() => null);
    } catch (_) { j = null; }
    if ((!j || !j.events || !j.events.length)) {
      // Retry with the app session (logged-in cookies often unlock captions).
      try {
        const { net: eNet, session: eSession } = require('electron');
        if (eNet && eNet.fetch && eSession && eSession.defaultSession) {
          const tr2 = await eNet.fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
          const t2 = await tr2.text();
          try { j = JSON.parse(t2); } catch (_) { j = null; }
        }
      } catch (_) {}
    }
    const segs = ytParseTranscriptBody(JSON.stringify(j || {}));
    if (!segs.length) {
      // Web timedtext came back empty: try the Android player endpoint.
      try {
        const alt = await ytTranscriptViaAndroid(vid, prefLang, html);
        if (alt && alt.segments && alt.segments.length) {
          return { ok: true, lang: alt.lang, auto: alt.auto, name: alt.name, segments: alt.segments, duration: duration || alt.duration || 0, via: 'innertube-android' };
        }
      } catch (_) {}
      // Invidious fallback: race public instances with a bounded timeout so dead
      // instances don't stall transcript lookup for >100s sequentially.
      const insts = ['https://inv.nadeko.net', 'https://invidious.nerdvpn.de', 'https://yewtu.be', 'https://iv.melmac.space'];
      const invTry = async (inst) => {
        const lr = await fetch(inst + '/api/v1/captions/' + vid, { headers: { 'User-Agent': YT_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
        const lj = await lr.json().catch(() => null);
        const list = lj && (lj.captions || lj);
        if (!Array.isArray(list) || !list.length) throw new Error('empty');
        const en = list.find(c => String(c.languageCode || '').toLowerCase().indexOf(prefLang.toLowerCase()) === 0)
          || list.find(c => String(c.languageCode || '').toLowerCase().indexOf('en') === 0) || list[0];
        if (!en || !en.url) throw new Error('no-track');
        const br = await fetch(inst + en.url, { headers: { 'User-Agent': YT_UA }, signal: AbortSignal.timeout(10000) });
        const bt = await br.text();
        if (!bt || bt.length < 10) throw new Error('empty-body');
        const got = ytParseTranscriptBody(bt);
        if (!got.length) throw new Error('empty-segs');
        return { ok: true, lang: en.languageCode || prefLang, auto: /auto/i.test(en.label || ''), name: en.label || en.languageCode || '', segments: got, duration, via: inst };
      };
      try { return await Promise.any(insts.map(invTry)); } catch (_) {}
      return { ok: false, error: 'empty' };
    }
    return { ok: true, lang: pick.lang, auto: pick.kind === 'asr', name: pick.name, segments: segs, duration };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
});
ipcMain.handle('list-recordings', async () => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    let dir = String(settings.mediaSaveDir || '').trim();
    if (!dir) dir = path.join(app.getPath('downloads'), 'Deck Recordings');
    let files = [];
    try { files = fs.readdirSync(dir); } catch (_) { return { ok: true, dir, files: [] }; }
    const out = [];
    files.forEach(f => {
      if (!/\.(webm|mp4|mkv|mov|m4a|mp3|wav|ogg)$/i.test(f)) return;
      try {
        const st = fs.statSync(path.join(dir, f));
        if (st.isFile()) out.push({ name: f, size: st.size, mtime: st.mtimeMs });
      } catch (_) {}
    });
    out.sort((a, b) => b.mtime - a.mtime);
    return { ok: true, dir, files: out.slice(0, 500) };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
});
// Ad probe: is this live channel playing an ad RIGHT NOW (before opening
// it)? Hidden muted window with the real embed; the ad watcher (player-ads)
// installs itself into every player frame, so poll its flag and close.
let adProbeBusy = false;
ipcMain.handle('ad-probe', async (_e, p) => {
  try {
    const url = String((p && p.url) || '');
    if (!/^https:\/\/(player\.twitch\.tv\/|(www\.)?youtube(-nocookie)?\.com\/embed\/)/.test(url)) {
      return { ok: false, error: 'unsupported (twitch / youtube embeds only)' };
    }
    if (adProbeBusy) return { ok: false, error: 'busy' };
    adProbeBusy = true;
    let w = null;
    try {
      const { BrowserWindow: BW } = require('electron');
      w = new BW({ show: false, width: 640, height: 360, backgroundColor: '#000000',
        webPreferences: { autoplayPolicy: 'no-user-gesture-required', contextIsolation: true, nodeIntegration: false, sandbox: true } });
      try { w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); } catch (_) {}
      try { w.webContents.on('will-navigate', (ev) => ev.preventDefault()); } catch (_) {}
      try { w.webContents.setAudioMuted(true); } catch (_) {}
      await w.loadURL(url);
      const timeout = Math.min(20000, Math.max(5000, (+(p && p.timeout)) || 12000));
      const t0 = Date.now();
      let ad = false;
      while (Date.now() - t0 < timeout) {
        await new Promise(r => setTimeout(r, 700));
        if (!w || w.isDestroyed()) break;
        try {
          const frames = w.webContents.mainFrame ? w.webContents.mainFrame.framesInSubtree : [];
          for (const f of frames) {
            try {
              const v = await f.executeJavaScript("document.documentElement.dataset.deckAd === '1'");
              if (v) { ad = true; break; }
            } catch (_) {}
          }
        } catch (_) {}
        if (ad) break;
      }
      const out = { ok: true, ad, ms: Date.now() - t0 };
      try { if (w && !w.isDestroyed()) w.close(); } catch (_) {}
      adProbeBusy = false;
      return out;
    } catch (e) {
      try { if (w && !w.isDestroyed()) w.close(); } catch (_) {}
      adProbeBusy = false;
      return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
    }
  } catch (e) { try { adProbeBusy = false; } catch (_) {} return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
const aiPricing=require('./main-modules/ai-pricing').create({file:()=>require('path').join(app.getPath('userData'),'deck-ai-prices.json'),onUpdate:()=>aiUsage.refreshEstimates()});
const aiUsage = require('./main-modules/ai-usage').create({file:()=>require('path').join(app.getPath('userData'),'deck-ai-usage.json'),pricing:aiPricing});
const aiAllowance = require('./main-modules/ai-allowance').create();
ipcMain.handle('ai-allowance-read',(_e,p)=>isTrustedDeckEvent(_e)?aiAllowance.read(p||{}):{ok:false,error:'Deck window required'});
ipcMain.handle('ai-usage-read',(_e,options)=>isTrustedDeckEvent(_e)?aiUsage.query(options||{}):{ok:false,error:'Deck window required'});
ipcMain.handle('ai-usage-export',(_e,options)=>isTrustedDeckEvent(_e)?aiUsage.exportData(options||{}):{ok:false,error:'Deck window required'});
ipcMain.handle('ai-usage-clear',async(_e)=>{if(!isTrustedDeckEvent(_e))return {ok:false,error:'Deck window required'};await aiUsage.clear();return aiUsage.query();});
ipcMain.handle('ai-usage-pricing-refresh',(_e)=>isTrustedDeckEvent(_e)?aiUsage.refreshPricing():{ok:false,error:'Deck window required'});
app.on('will-quit',()=>{aiPricing.close();aiUsage.shutdown();});
// A transport failure reaches undici as a bare "fetch failed"; the cause code
// is what tells the viewer whether the local server is down, the host is wrong
// or TLS was rejected. Translate it into a sentence they can act on.
function aiNetworkError(url, e) {
  const timedOut = /timeout|abort/i.test((e && e.name) || '');
  let host = '';
  try { host = new URL(url).host; } catch (_) {}
  const cause = String((e && e.cause && (e.cause.code || e.cause.errno || e.cause.message)) || '');
  if (timedOut) return { error: 'The AI provider took too long to respond. Retry the request; your existing results were kept.', code: 'ai-timeout' };
  if (/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/i.test(cause)) return { error: host + ' refused the connection \u2014 nothing is listening there.', code: 'ai-network' };
  if (/ECONNRESET/i.test(cause)) return { error: 'The connection to ' + (host || 'the endpoint') + ' was reset. Retry.', code: 'ai-network' };
  if (/ENOTFOUND|EAI_AGAIN/i.test(cause)) return { error: 'Cannot resolve ' + (host || 'the endpoint host') + ' \u2014 check the endpoint URL and your DNS.', code: 'ai-network' };
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|TLS/i.test(cause)) return { error: 'TLS certificate rejected for ' + (host || 'the endpoint') + ' \u2014 this client does not trust it.', code: 'ai-network' };
  if (/UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT/i.test(cause)) return { error: 'Timed out connecting to ' + (host || 'the endpoint') + '.', code: 'ai-timeout' };
  return { error: 'Could not reach ' + (host || 'the endpoint') + (cause ? ' (' + cause + ')' : '') + '.', code: 'ai-network' };
}
ipcMain.handle('ai-fetch', async (_e, p) => {
  // Renderer-side fetch is subject to CORS and carries the page origin, both
  // of which break third-party AI endpoints. This runs server-side instead.
  if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
  let usageId;
  try {
    const url = String((p && p.url) || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'not an http(s) url' };
    const method = String((p && p.method) || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    let body={};try{body=JSON.parse(p?.body||'{}');}catch(_){}
    const protocol=url.endsWith('/messages')?'messages':url.endsWith('/responses')?'responses':url.includes('/chat/completions')?'chat':'catalog';
    usageId=aiUsage.begin({...p?.usage,provider:p?.usage?.provider||new URL(url).hostname,endpoint:new URL(url).origin,model:body.model,protocol,kind:method==='GET'?'catalog':'generation',budget:body.max_output_tokens??body.max_completion_tokens??body.max_tokens});
    const headers = { Accept: 'application/json' };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    if (p && p.key) headers.Authorization = 'Bearer ' + String(p.key);
    if (p && p.headers && typeof p.headers === 'object') {
      Object.keys(p.headers).forEach(k => {
        if (/^[A-Za-z0-9-]+$/.test(k)) headers[k] = String(p.headers[k]).slice(0, 200);
      });
    }
    const timeoutMs=require('./main-modules/ai-request-policy').timeout({method,model:body.model,feature:p?.usage?.feature,requested:p?.timeoutMs});
    const res = await fetch(url, { method, headers, body: method === 'POST' ? String(p.body || '') : undefined, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    const numericHeader=name=>{const value=res.headers.get(name);return value!=null&&Number.isFinite(Number(value))?Number(value):null;};
    aiUsage.finish(usageId,{ok:res.ok,status:res.status,json,requestId:res.headers.get('x-request-id')||res.headers.get('request-id')||'',rate:{requestsRemaining:numericHeader('x-ratelimit-remaining-requests'),tokensRemaining:numericHeader('x-ratelimit-remaining-tokens'),retryAfter:numericHeader('retry-after')}});usageId=null;
    return { ok: res.ok, status: res.status, text: text.slice(0, 20000), json };
  } catch (e) { const net = aiNetworkError(String((p && p.url) || ''), e); const timedOut = net.code === 'ai-timeout'; if (usageId) aiUsage.finish(usageId, { ok: false, error: timedOut ? 'timeout' : 'network' }); return { ok: false, error: String(net.error || '').slice(0, 160), code: net.code }; }
});
// AI vision context: thumbnails/avatars are cross-origin, so the renderer asks
// the main process for a bounded data URL instead of fetching them itself.
const aiImages = require('./main-modules/ai-images');
ipcMain.handle('ai-image', async (_e, p) => isTrustedDeckEvent(_e) ? aiImages.fetchImage(p && p.url) : { ok: false, error: 'Deck window required' });
ipcMain.handle('opencode-auth', async (_e) => {
  if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
  // Read the OpenCode CLI's auth file (same machine, same user) so Deck can
  // offer one-click import of the stored API keys — OpenCode Go, OpenCode Zen,
  // OpenRouter and any other provider the CLI knows.
  try {
    const os = require('os');
    const cands = [];
    try { cands.push(path.join(os.homedir(), '.local', 'share', 'opencode', 'auth.json')); } catch (_) {}
    try { if (process.env.APPDATA) cands.push(path.join(process.env.APPDATA, 'opencode', 'auth.json')); } catch (_) {}
    for (const f of cands) {
      try {
        if (!fs.existsSync(f)) continue;
        const raw = fs.readFileSync(f, 'utf8');
        const j = JSON.parse(raw);
        const accounts = [], keys = {};
        Object.keys(j || {}).forEach(id => {
          const e = j[id] || {};
          // Only a real API key counts. An OAuth session (access + refresh
          // tokens) is not a key: it expires and the provider rejects it.
          const key = typeof e.key === 'string' ? e.key.trim() : '';
          const oauth = e.type === 'oauth' || !!e.refresh || !!e.access;
          accounts.push({ id, type: e.type || '', hasKey: !!key, oauth: oauth && !key, len: key ? key.length : 0 });
          if (key) keys[id] = key;
        });
        return { ok: true, path: f, accounts, keys };
      } catch (_) {}
    }
    return { ok: false, error: 'no OpenCode CLI auth found' };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
});
// Watch-page reads (YouTube) collapse under parallel bursts: excess
// connections get tarpitted/429'd for minutes, starving every surface at
// once (slot stats, vinfo, chapters, queue meta). Serialize them — at most
// 3 in flight, the rest queue. Combined with the per-request timeout above,
// a burst degrades into orderly delayed success instead of mass failure.
const fetchTextSem = { n: 0, q: [] };
function fetchTextTake() {
  return new Promise((res) => {
    try {
      if (fetchTextSem.n < 3) { fetchTextSem.n++; res(); }
      else fetchTextSem.q.push(res);
    } catch (_) { res(); }
  });
}
function fetchTextGive() {
  try {
    const nx = fetchTextSem.q.shift();
    if (nx) nx();
    else fetchTextSem.n = Math.max(0, fetchTextSem.n - 1);
  } catch (_) {}
}
ipcMain.handle('fetch-text', async (_evt, url) => {
  if (!isTrustedDeckEvent(_evt)) return { ok: false, error: 'Deck window required' };
  await fetchTextTake();
  try {
    if (typeof url !== 'string') return { ok: false };
    let cur;
    try { cur = new URL(url); } catch (_) { return { ok: false }; }
    const allowLoopback = cur.protocol === 'http:' && (cur.hostname === '127.0.0.1' || cur.hostname === 'localhost');
    if (!allowLoopback && cur.protocol !== 'https:') return { ok: false };
    const fetchSignal = AbortSignal.timeout(25000);
    let res;
    try {
      ({ res } = await safePublicFetch(cur.href, { httpsOnly: true, allowLoopbackInitial: allowLoopback, headers: { 'User-Agent': 'DeckPlayer/1.0' }, signal: fetchSignal }));
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (msg === 'blocked private host' || msg === 'redirect blocked') return { ok: false, error: 'blocked private host' };
      if (msg === 'blocked protocol') return { ok: false, error: 'blocked protocol' };
      if (msg === 'too many redirects') return { ok: false, error: 'too many redirects' };
      throw e;
    }
    if (!res) return { ok: false, error: 'too many redirects' };
    const chunks = []; let total = 0; const MAX = 6 * 1024 * 1024;
    let text = '';
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX) { try { await reader.cancel(); } catch (_) {} return { ok: false, error: 'response too large' }; }
          chunks.push(Buffer.from(value));
        }
      } catch (readErr) {
        try { await reader.cancel(); } catch (_) {}
        throw readErr;
      } finally {
        try { reader.releaseLock(); } catch (_) {}
      }
      text = Buffer.concat(chunks).toString('utf8');
    } else {
      text = await res.text();
    }
    return { ok: res.ok, status: res.status, text };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
  finally { fetchTextGive(); }
});

// YouTube player metadata through the innertube MWEB client. The plain
// watch-page fetch with a bot-labelled UA gets HTTP 429-tarpitted, while the
// mweb player context still answers: this keeps channel attribution
// (channelId + author) flowing for history grouping without a user key.
async function deckYoutubePlayerInfo(videoId) {
  try {
    const vid = String(videoId || '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return { ok: false };
    const res = await deckYtFetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPad; CPU OS 16_7_10 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
        'Content-Type': 'application/json',
        'X-YouTube-Client-Name': '2',
        'X-YouTube-Client-Version': '2.20240813.01.00',
      },
      body: JSON.stringify({ context: { client: { clientName: 'MWEB', clientVersion: '2.20240813.01.00', hl: 'en', gl: 'US' } }, videoId: vid }),
      signal: AbortSignal.timeout(15000),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j) return { ok: false, status: res.status };
    const vd = j.videoDetails || {};
    if (vd.videoId && vd.videoId !== vid) return { ok: false, error: 'Video metadata did not match the requested video' };
    const mf = (j.microformat || {}).playerMicroformatRenderer || {};
    const broadcast = mf.liveBroadcastDetails || {};
    const viewCount = deckYoutubeCount(vd.viewCount);
    const live = broadcast.isLiveNow === true || vd.isLive === true;
    const handle = (String(vd.ownerProfileUrl || '').match(/\/(@[A-Za-z0-9_.-]+)/) || [])[1] || '';
    return {
      ok: !!vd.channelId || !!handle,
      title: typeof vd.title === 'string' ? vd.title : '',
      desc: String(vd.shortDescription || mf.description?.simpleText || '').slice(0,12000),
      tags: Array.isArray(vd.keywords) ? vd.keywords.filter(v=>typeof v==='string').slice(0,40) : [],
      category: typeof mf.category === 'string' ? mf.category : '',
      language: typeof vd.defaultAudioLanguage === 'string' ? vd.defaultAudioLanguage : '',
      chapters: deckParseChapters(vd.shortDescription || mf.description?.simpleText || ''),
      author: typeof vd.author === 'string' ? vd.author : '',
      channelId: typeof vd.channelId === 'string' ? vd.channelId : '',
      handle,
      durSec: Number(vd.lengthSeconds) > 0 ? Number(vd.lengthSeconds) : null,
      pubMs: Date.parse(mf.publishDate || mf.uploadDate || vd.publishDate || '') || null,
      viewCount, live, liveContent: live || vd.isLiveContent === true,
      viewers: live ? ytLiveViewersFromHtml(JSON.stringify(j)) : null,
      playability: (j.playabilityStatus || {}).status || '',
    };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
}
ipcMain.handle('yt-video-info', (_evt, videoId) => deckYoutubePlayerInfo(videoId));

// Slot fullscreen hand-off. An embed's own ⛶ makes the IFRAME fullscreen
// (hiding Deck's controls); the renderer swaps that for the slot frame.
// From the page that second request needs a fresh user gesture (the
// iframe's request used it up) and races the window's own fullscreen
// transition, so it often failed and took 2–3 clicks. Run it here as a
// trusted gesture, after the window settles, with a few retries.
let deckElFsOn = false;
ipcMain.handle('fs-state', (_e, on) => {
  try { deckElFsOn = !!on; } catch (_) {}
  return { ok: true };
});
ipcMain.handle('fs-frame', async (evt, slot) => {
  try {
    const i = Math.max(0, Math.min(15, parseInt(slot, 10) || 0));
    const code = '(async () => {' +
      'const t0 = Date.now();' +
      'if ((window.__deckFsExitedAt || 0) >= t0 - 350) return { ok: false, aborted: true };' +
      'const sleep = (ms) => new Promise(r => setTimeout(r, ms));' +
      'const f = document.querySelector(\'.screen-frame[data-slot="' + i + '"]\');' +
      'if (!f) return { ok: false, err: "no frame" };' +
      'if (document.fullscreenElement === f) return { ok: true, already: true };' +
      'const hadFs = !!document.fullscreenElement;' +
      'for (let k = 0; k < 3 && document.fullscreenElement; k++) { try { await document.exitFullscreen(); } catch (e) {} await sleep(60); }' +
      'if (hadFs) { for (let k = 0; k < 20 && document.fullscreenElement; k++) await sleep(25); await sleep(120); }' +
      'let err = "";' +
      'for (let a = 0; a < 5; a++) {' +
      '  if ((window.__deckFsExitedAt || 0) >= t0 - 350) return { ok: false, aborted: true };' +
      '  try { await f.requestFullscreen(); } catch (e) { err = String((e && e.message) || e); }' +
      '  if (document.fullscreenElement === f) return { ok: true, tries: a + 1 };' +
      '  await sleep(180);' +
      '}' +
      'return { ok: false, err };' +
    '})()';
    return await evt.sender.executeJavaScript(code, true);
  } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 160) }; }
});

ipcMain.handle('fetch-json', async (_evt, url, extraHeaders) => {
  try {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return { ok: false, error: 'invalid url' };
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch (_) { return { ok: false, error: 'invalid url' }; }
    if (parsedUrl.protocol !== 'https:') return { ok: false, error: 'invalid url' };
    try { settings = { ...DEFAULT_SETTINGS, ...loadSettings() }; } catch (_) {}
    const allowed = [
      'https://kick.com/api/', 'https://www.kick.com/api/', 'https://web.kick.com/api/',
      'https://api.kick.com/',
      'https://polecat.me/api/',
      'https://api.twitch.tv/', 'https://gql.twitch.tv/', 'https://7tv.io/',
      'https://api.betterttv.net/', 'https://cdn.betterttv.net/',
      'https://api.frankerfacez.com/',
      'https://www.youtube.com/',
      'https://api.bilibili.com/',
      'https://api.live.bilibili.com/',
      'https://api.search.nicovideo.jp/',
      'https://www.googleapis.com/youtube/',
      'https://oauth2.googleapis.com/',
      'https://www.googleapis.com/',
      'https://sponsor.ajay.app/api/',
      'https://returnyoutubedislikeapi.com/',
      'https://api.opensubtitles.com/',
      'https://api.tvmaze.com/',
      'https://v3.sg.media-imdb.com/suggestion/',
      'https://itunes.apple.com/search',
      'https://en.wikipedia.org/w/api.php'
    ];
    const normalizedTarget = parsedUrl.origin + parsedUrl.pathname;
    if (!allowed.some(a => {
      try {
        const ap = new URL(a);
        return parsedUrl.origin === ap.origin && normalizedTarget.startsWith(ap.origin + ap.pathname);
      } catch (_) { return false; }
    })) return { ok: false, error: 'host not allowed' };
    // No Client-ID: public Twitch reads come from the web GraphQL instead.
    if (parsedUrl.protocol === 'https:' && parsedUrl.hostname === 'api.twitch.tv' && parsedUrl.pathname.startsWith('/helix/') && !String(settings.twitchClientId || '').trim()) {
      try {
        const data = await twitchHelixShim.helixViaGql(url);
        if (data) return { ok: true, status: 200, data, via: 'gql' };
      } catch (_) {}
      return { ok: false, status: 401, error: 'This Twitch feature needs a Client-ID (Settings).', needClientId: true };
    }
    const headers = { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' };
    if (parsedUrl.protocol === 'https:' && parsedUrl.hostname === 'api.twitch.tv' && settings.twitchClientId) {
      headers['Client-ID'] = String(settings.twitchClientId).trim();
      // Attach the user's OAuth token when present so Helix endpoints that
      // need authorization (emotes, badges, chat) work without extra logins.
      try {
        const tok = await refreshTwitchToken();
        if (tok) headers.Authorization = 'Bearer ' + tok;
      } catch (_) {}
      // Not signed in: read-only lookups (channels, VODs, search) work with
      // an app token when a Client-ID + secret are set.
      if (!headers.Authorization) {
        try {
          const app = await twitchAppToken();
          if (app) headers.Authorization = 'Bearer ' + app;
        } catch (_) {}
      }
    }
    if (parsedUrl.protocol === 'https:' && parsedUrl.hostname === 'api.kick.com') {
      try {
        const tok = await refreshKickToken();
        if (tok) headers.Authorization = 'Bearer ' + tok;
      } catch (_) {}
    }
    if (extraHeaders && typeof extraHeaders === 'object') {
      for (const [k, v] of Object.entries(extraHeaders)) {
        if (/^(?:authorization|client-id|cookie|host)$/i.test(k)) continue;
        headers[k] = v;
      }
    }
    // Same tarpit guard as fetch-text: never pend forever; reject cross-origin redirects to avoid leaking Client-ID.
    let res = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(25000) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (loc) {
        const nextUrl = new URL(loc, url);
        if (nextUrl.origin === parsedUrl.origin) {
          res = await fetch(nextUrl.href, { headers, redirect: 'manual', signal: AbortSignal.timeout(25000) });
        }
      }
    }
    const chunks = []; let total = 0; const MAX_JSON = 10 * 1024 * 1024;
    let textBody = '';
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_JSON) { try { await reader.cancel(); } catch (_) {} return { ok: false, error: 'response too large' }; }
        chunks.push(Buffer.from(value));
      }
      textBody = Buffer.concat(chunks).toString('utf8');
    } else {
      textBody = await res.text();
    }
    let data = null;
    try { data = JSON.parse(textBody); } catch (_) {}
    const kickChannel=/^https:\/\/(?:www\.|web\.)?kick\.com\/api\/v2\/channels\/([a-z0-9_-]+)\/?(?:\?.*)?$/i.exec(url);
    if(res.ok&&data&&kickChannel)data=await require('./main-modules/kick-artwork').modernize(kickChannel[1],data);
    return { ok: res.ok, status: res.status, data, rateLimitRemaining: res.headers.get('ratelimit-remaining') };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
});

// Twitch GQL (VOD chat replay + VOD playback tokens). POST-only, locked to
// gql.twitch.tv. Uses the user's Client-ID; attaches their OAuth token when
// present so sub-only content works for subscribers.
ipcMain.handle('twitch-gql', async (_e, payload) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    // gql.twitch.tv accepts only twitch.tv's own web client: a developer app's
    // Client-ID (Settings ▸ Accounts) is answered with 400 "Client-ID header is
    // invalid", which made every Twitch VOD fall back to the embed for anyone
    // who connected Twitch. Use the web client with the browser sign-in Deck's
    // players use (sub-only VODs); the own app ID stays for Helix.
    const ownId = '';
    const clientId = twitchHelixShim.WEB_CLIENT_ID;
    if (!payload || typeof payload.query !== 'string' || payload.query.length > 8000) {
      return { ok: false, error: 'bad query' };
    }
    // Reuse the shared refresh path so VOD chat keeps working after Twitch
    // access tokens expire; attaching an expired token turns public GQL reads
    // into HTTP 401 responses.
    let accessToken = null;
    if (ownId) accessToken = await refreshTwitchToken();
    else {
      try { const c = await session.defaultSession.cookies.get({ url: 'https://www.twitch.tv', name: 'auth-token' }); accessToken = (c && c[0] && c[0].value) || null; } catch (_) {}
    }
    const headers = {
      'Client-ID': clientId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'DeckPlayer/1.0'
    };
    if (accessToken) headers.Authorization = 'OAuth ' + accessToken;
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 15000);
    try {
      const request = () => fetch('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers,
        signal: ctrl.signal,
        body: JSON.stringify({ query: payload.query, variables: payload.variables || {}, operationName: payload.operationName || undefined })
      });
      let res = await request();
      // If Twitch has revoked a token without issuing a refresh token, retry
      // public VOD metadata/chat queries without it before reporting failure.
      if (res.status === 401 && headers.Authorization) {
        delete headers.Authorization;
        res = await request();
      }
      const textBody = await res.text();
      let data = null;
      try { data = JSON.parse(textBody); } catch (_) {}
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
});

// Twitch moderation (needs mod scopes — reconnect Twitch after upgrade).
// { action, channel, user, messageId, duration, seconds, reason }
ipcMain.handle('twitch-mod', async (_e, p) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const action = String((p && p.action) || '').toLowerCase();
    const login = String((p && p.channel) || '').toLowerCase();
    const user = String((p && p.user) || '').replace(/^@/, '').toLowerCase();
    if (!login) return { ok: false, error: 'No channel' };
    if (!['timeout', 'ban', 'unban', 'delete', 'slow', 'warn'].includes(action)) return { ok: false, error: 'bad action' };
    if ((action === 'timeout' || action === 'ban' || action === 'unban' || action === 'warn') && !user) return { ok: false, error: 'No user' };
    if (action === 'delete' && !(p && p.messageId)) return { ok: false, error: 'No message' };
    const access = await refreshTwitchToken();
    if (!access) return { ok: false, error: 'Connect Twitch first', needAuth: true };
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, error: 'Twitch Client-ID required in Settings' };
    const H = {
      'Client-ID': clientId,
      Authorization: 'Bearer ' + access,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'DeckPlayer/1.0'
    };
    const getId = async (name) => {
      const r = await fetch('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(name), { headers: H });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !(j && j.data && j.data[0])) return null;
      return j.data[0].id;
    };
    const needAuth = (res) => {
      if (res.status === 401 || res.status === 403) return { ok: false, error: 'Twitch refused (moderation permission) — reconnect Twitch to grant it', needAuth: true };
      return null;
    };
    const me = await (async () => {
      const r = await fetch('https://api.twitch.tv/helix/users', { headers: H });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !(j && j.data && j.data[0])) return null;
      return j.data[0];
    })();
    if (!me) return { ok: false, error: 'Twitch auth expired — reconnect Twitch', needAuth: true };
    const bid = await getId(login);
    if (!bid) return { ok: false, error: 'Channel not found' };
    const q = '?broadcaster_id=' + encodeURIComponent(bid) + '&moderator_id=' + encodeURIComponent(me.id);
    if (action === 'delete') {
      const r = await fetch('https://api.twitch.tv/helix/moderation/chat' + q + '&message_id=' + encodeURIComponent(p.messageId), { method: 'DELETE', headers: H });
      const na = needAuth(r);
      if (na) return na;
      if (!r.ok && r.status !== 204) return { ok: false, error: 'Delete failed (HTTP ' + r.status + ')' };
      return { ok: true };
    }
    if (action === 'slow') {
      const secs = (p.seconds == null || +p.seconds < 0) ? null : Math.max(3, Math.min(120, +p.seconds || 30));
      const r = await fetch('https://api.twitch.tv/helix/moderation/chat' + q, {
        method: 'PATCH', headers: H, body: JSON.stringify({ slow_mode_wait_time_seconds: secs })
      });
      const na = needAuth(r);
      if (na) return na;
      if (!r.ok && r.status !== 204) return { ok: false, error: 'Slow mode failed (HTTP ' + r.status + ')' };
      return { ok: true, seconds: secs };
    }
    if (action === 'unban') {
      const uid = await getId(user);
      if (!uid) return { ok: false, error: 'User not found' };
      const r = await fetch('https://api.twitch.tv/helix/moderation/bans' + q + '&user_id=' + encodeURIComponent(uid), { method: 'DELETE', headers: H });
      const na = needAuth(r);
      if (na) return na;
      if (!r.ok && r.status !== 204) return { ok: false, error: 'Unban failed (HTTP ' + r.status + ')' };
      return { ok: true };
    }
    if (action === 'warn') {
      const uid = await getId(user);
      if (!uid) return { ok: false, error: 'User not found' };
      const r = await fetch('https://api.twitch.tv/helix/moderation/warnings', {
        method: 'POST', headers: H,
        body: JSON.stringify({ data: { broadcaster_id: bid, moderator_id: me.id, user_id: uid, reason: String((p && p.reason) || 'Please follow the channel rules.').slice(0, 500) } })
      });
      const na = needAuth(r);
      if (na) return na;
      if (!r.ok) return { ok: false, error: 'Warn failed (HTTP ' + r.status + ')' };
      return { ok: true };
    }
    const uid = await getId(user);
    if (!uid) return { ok: false, error: 'User not found' };
    const body = { data: { broadcaster_id: bid, moderator_id: me.id, user_id: uid } };
    if (action === 'timeout') body.data.duration = Math.max(1, Math.min(1209600, +((p && p.duration) || 600) || 600));
    if (p && p.reason) body.data.reason = String(p.reason).slice(0, 500);
    const r = await fetch('https://api.twitch.tv/helix/moderation/bans', { method: 'POST', headers: H, body: JSON.stringify(body) });
    const na = needAuth(r);
    if (na) return na;
    if (!r.ok) {
      const j = await r.json().catch(() => null);
      return { ok: false, error: String((j && j.message) || ('HTTP ' + r.status)).slice(0, 140) };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
  }
});

// Send a Twitch live-chat message (needs user:write:chat — reconnect after upgrade).
ipcMain.handle('twitch-send', async (_e, channel, message) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const msg = String(message || '').trim().slice(0, 500);
    if (!msg) return { ok: false, error: 'Empty message' };
    const login = String(channel || '').toLowerCase();
    if (!login) return { ok: false, error: 'No channel' };
    const access = await refreshTwitchToken();
    if (!access) return { ok: false, error: 'Connect Twitch first', needAuth: true };
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, error: 'Twitch Client-ID required in Settings' };
    const H = {
      'Client-ID': clientId,
      Authorization: 'Bearer ' + access,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'DeckPlayer/1.0'
    };
    const meRes = await fetch('https://api.twitch.tv/helix/users', { headers: H });
    const meJson = await meRes.json().catch(() => ({}));
    const me = meJson && meJson.data && meJson.data[0];
    if (!meRes.ok || !me) {
      return { ok: false, error: 'Twitch auth expired — reconnect Twitch', needAuth: true };
    }
    const chRes = await fetch('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(login), { headers: H });
    const chJson = await chRes.json().catch(() => ({}));
    const ch = chJson && chJson.data && chJson.data[0];
    if (!chRes.ok || !ch) return { ok: false, error: 'Channel not found' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
    try {
      const res = await fetch('https://api.twitch.tv/helix/chat/messages', {
        method: 'POST',
        headers: H,
        signal: ctrl.signal,
        body: JSON.stringify({ broadcaster_id: ch.id, sender_id: me.id, message: msg })
      });
      const textBody = await res.text();
      let data = null;
      try { data = JSON.parse(textBody); } catch (_) {}
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: 'Twitch refused (chat permission) — reconnect Twitch to grant it', needAuth: true };
      }
      if (!res.ok) {
        const m = (data && data.message) || ('HTTP ' + res.status);
        return { ok: false, error: String(m).slice(0, 140) };
      }
      return { ok: true, data };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
  }
});

// Send a YouTube live-chat message (needs youtube.force-ssl — reconnect after upgrade).
ipcMain.handle('youtube-send', async (_e, videoId, message) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const msg = String(message || '').trim().slice(0, 200);
    if (!msg) return { ok: false, error: 'Empty message' };
    const vid = String(videoId || '');
    if (!vid) return { ok: false, error: 'No video' };
    const access = await refreshYouTubeToken();
    if (!access) return { ok: false, error: 'Connect YouTube first', needAuth: true };
    const Hjson = { Authorization: 'Bearer ' + access, Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' };
    // Find the active live chat id (API key if set, else the OAuth token).
    let chatId = null;
    try {
      let u = 'https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=' + encodeURIComponent(vid);
      u += settings.youtubeApiKey
        ? '&key=' + encodeURIComponent(settings.youtubeApiKey)
        : '';
      const headers = settings.youtubeApiKey ? { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' } : Hjson;
      const vr = await fetch(u, { headers });
      const vj = await vr.json().catch(() => ({}));
      const det = vj && vj.items && vj.items[0] && vj.items[0].liveStreamingDetails;
      chatId = det && det.activeLiveChatId;
    } catch (_) {}
    if (!chatId) return { ok: false, error: 'No live chat on this video (offline or chat disabled)' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
    try {
      const res = await fetch('https://www.googleapis.com/youtube/v3/liveChatMessages?part=snippet', {
        method: 'POST',
        headers: Object.assign({}, Hjson, { 'Content-Type': 'application/json' }),
        signal: ctrl.signal,
        body: JSON.stringify({ snippet: { liveChatId: chatId, type: 'textMessageEvent', textMessageDetails: { messageText: msg } } })
      });
      const textBody = await res.text();
      let data = null;
      try { data = JSON.parse(textBody); } catch (_) {}
      if (res.status === 401 || res.status === 403) {
        const reason = data && data.error && data.error.errors && data.error.errors[0] && data.error.errors[0].reason;
        return { ok: false, error: 'YouTube refused (' + (reason || 'forbidden') + ') — reconnect YouTube to grant chat permission', needAuth: true };
      }
      if (!res.ok) {
        const m = (data && data.error && data.error.message) || ('HTTP ' + res.status);
        return { ok: false, error: String(m).slice(0, 140) };
      }
      return { ok: true, data };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
  }
});

// Send a Kick live-chat message (needs chat:write scope via Kick OAuth 2.1).
ipcMain.handle('kick-send', async (_e, channel, message) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const msg = String(message || '').trim().slice(0, 500);
    if (!msg) return { ok: false, error: 'Empty message' };
    const slug = String(channel || '').trim().toLowerCase().replace(/^@/, '');
    if (!slug || !/^[a-z0-9_-]{1,64}$/.test(slug)) return { ok: false, error: 'No channel' };
    let access = await refreshKickToken();
    if (!access) return { ok: false, error: 'Connect Kick first (Settings \u2192 Accounts)', needAuth: true };
    const makeHeaders = (tok) => ({
      Authorization: 'Bearer ' + tok,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'DeckPlayer/1.0'
    });
    const resolveBroadcasterId = async (tok) => {
      try {
        const r = await fetch('https://api.kick.com/public/v1/channels?slug=' + encodeURIComponent(slug), {
          headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' },
          signal: AbortSignal.timeout(10000)
        });
        const j = await r.json().catch(() => null);
        const item = Array.isArray(j && j.data) ? j.data[0] : (j && j.data);
        const bid = Number(item && (item.broadcaster_user_id || item.user_id || (item.user && item.user.id)));
        if (Number.isFinite(bid) && bid > 0) return bid;
      } catch (_) {}
      try {
        const r2 = await fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(slug), {
          headers: { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' },
          signal: AbortSignal.timeout(10000)
        });
        const j2 = await r2.json().catch(() => null);
        const bid2 = Number(j2 && (j2.user_id || (j2.user && j2.user.id)));
        if (Number.isFinite(bid2) && bid2 > 0) return bid2;
      } catch (_) {}
      return null;
    };
    const broadcasterId = await resolveBroadcasterId(access);
    if (!broadcasterId) return { ok: false, error: 'Kick channel not found' };
    const sendOnce = async (tok) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
      try {
        const res = await fetch('https://api.kick.com/public/v1/chat', {
          method: 'POST',
          headers: makeHeaders(tok),
          signal: ctrl.signal,
          body: JSON.stringify({ broadcaster_user_id: broadcasterId, content: msg, type: 'user' })
        });
        const textBody = await res.text();
        let data = null;
        try { data = JSON.parse(textBody); } catch (_) {}
        return { res, data };
      } finally {
        clearTimeout(timer);
      }
    };
    let out = await sendOnce(access);
    if (out.res.status === 401 && tokens.kick && tokens.kick.refresh_token) {
      tokens.kick.expires_at = 0;
      saveTokens(tokens);
      const access2 = await refreshKickToken();
      if (access2 && access2 !== access) {
        access = access2;
        out = await sendOnce(access2);
      }
    }
    if (out.res.status === 401 || out.res.status === 403) {
      return { ok: false, error: 'Kick refused (chat permission) \u2014 reconnect Kick to grant it', needAuth: true };
    }
    if (!out.res.ok) {
      const m = (out.data && (out.data.message || out.data.error)) || ('HTTP ' + out.res.status);
      return { ok: false, error: String(m).slice(0, 140) };
    }
    return { ok: true, data: out.data };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
  }
});

// Kick moderation (needs moderation:ban scope on Kick app — timeout, ban, unban, delete).
ipcMain.handle('kick-mod', async (_e, p) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const action = String((p && p.action) || '').toLowerCase();
    const slug = String((p && p.channel) || '').trim().toLowerCase().replace(/^@/, '');
    const user = String((p && p.user) || '').trim().toLowerCase().replace(/^@/, '');
    if (!slug || !/^[a-z0-9_-]{1,64}$/.test(slug)) return { ok: false, error: 'No channel' };
    if (!['timeout', 'ban', 'unban', 'delete'].includes(action)) return { ok: false, error: 'Unsupported Kick moderation action' };
    if ((action === 'timeout' || action === 'ban' || action === 'unban') && !user) return { ok: false, error: 'No user' };
    if (action === 'delete' && !(p && p.messageId)) return { ok: false, error: 'No message' };
    const access = await refreshKickToken();
    if (!access) return { ok: false, error: 'Connect Kick first (Settings \u2192 Accounts)', needAuth: true };
    const H = {
      Authorization: 'Bearer ' + access,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'DeckPlayer/1.0'
    };
    const lookupKickChannel = async (targetSlug) => {
      try {
        const r = await fetch('https://api.kick.com/public/v1/channels?slug=' + encodeURIComponent(targetSlug), {
          headers: H,
          signal: AbortSignal.timeout(10000)
        });
        const j = await r.json().catch(() => null);
        const it = Array.isArray(j && j.data) ? j.data[0] : (j && j.data);
        const uid = Number(it && (it.broadcaster_user_id || it.user_id || (it.user && it.user.id)));
        if (Number.isFinite(uid) && uid > 0) return { userId: uid, chatroomId: Number(it && it.chatroom && it.chatroom.id) || null };
      } catch (_) {}
      try {
        const r2 = await fetch('https://kick.com/api/v2/channels/' + encodeURIComponent(targetSlug), {
          headers: { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' },
          signal: AbortSignal.timeout(10000)
        });
        const j2 = await r2.json().catch(() => null);
        const uid2 = Number(j2 && (j2.user_id || (j2.user && j2.user.id)));
        const cr2 = Number(j2 && j2.chatroom && j2.chatroom.id) || null;
        if (Number.isFinite(uid2) && uid2 > 0) return { userId: uid2, chatroomId: cr2 };
      } catch (_) {}
      return null;
    };
    const bc = await lookupKickChannel(slug);
    if (!bc || !bc.userId) return { ok: false, error: 'Kick channel not found' };
    if (action === 'delete') {
      const msgId = String(p.messageId || '').trim();
      const room = bc.chatroomId || bc.userId;
      const res = await fetch('https://kick.com/api/v2/chatrooms/' + encodeURIComponent(String(room)) + '/messages/' + encodeURIComponent(msgId), {
        method: 'DELETE',
        headers: H,
        signal: AbortSignal.timeout(10000)
      });
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: 'Kick refused (moderation permission) \u2014 reconnect Kick with moderation scope', needAuth: true };
      }
      if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
      return { ok: true };
    }
    let targetUserId = Number(p && p.userId);
    if (!Number.isFinite(targetUserId) || targetUserId <= 0) {
      const tu = await lookupKickChannel(user);
      targetUserId = tu && tu.userId ? tu.userId : 0;
    }
    if (!targetUserId) return { ok: false, error: 'Kick user not found: ' + user };
    if (action === 'timeout' || action === 'ban') {
      const body = { broadcaster_user_id: bc.userId, user_id: targetUserId };
      if (action === 'timeout') {
        const secs = Math.max(60, Number(p && (p.duration || p.seconds)) || 60);
        body.duration = Math.max(1, Math.min(10080, Math.round(secs / 60)));
      }
      if (p && p.reason) body.reason = String(p.reason).slice(0, 100);
      const res = await fetch('https://api.kick.com/public/v1/moderation/bans', {
        method: 'POST',
        headers: H,
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify(body)
      });
      const j = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: 'Kick refused (moderation:ban permission) \u2014 enable moderation scope and reconnect Kick', needAuth: true };
      }
      if (!res.ok) return { ok: false, error: String((j && (j.message || j.error)) || ('HTTP ' + res.status)).slice(0, 140) };
      return { ok: true, data: j && j.data };
    }
    if (action === 'unban') {
      const res = await fetch('https://api.kick.com/public/v1/moderation/bans', {
        method: 'DELETE',
        headers: H,
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({ broadcaster_user_id: bc.userId, user_id: targetUserId })
      });
      const j = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        return { ok: false, error: 'Kick refused (moderation:ban permission) \u2014 enable moderation scope and reconnect Kick', needAuth: true };
      }
      if (!res.ok) return { ok: false, error: String((j && (j.message || j.error)) || ('HTTP ' + res.status)).slice(0, 140) };
      return { ok: true };
    }
    return { ok: false, error: 'Unsupported action' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
  }
});

// Batched Kick Official API live status & metadata lookup (up to 50 slugs per request).
ipcMain.handle('kick-channels-batch', async (_e, rawSlugs) => {
  try {
    const slugs = [...new Set((Array.isArray(rawSlugs) ? rawSlugs : [])
      .map(s => String(s || '').trim().toLowerCase().replace(/^@/, ''))
      .filter(s => /^[a-z0-9_-]{1,64}$/.test(s)))].slice(0, 50);
    if (!slugs.length) return { ok: true, channels: {}, via: 'none' };
    const channels = {};
    const access = await refreshKickToken().catch(() => null);
    if (access) {
      try {
        const qs = slugs.map(s => 'slug=' + encodeURIComponent(s)).join('&');
        const res = await fetch('https://api.kick.com/public/v1/channels?' + qs, {
          headers: { Authorization: 'Bearer ' + access, Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' },
          signal: AbortSignal.timeout(12000)
        });
        if (res.ok) {
          const j = await res.json().catch(() => null);
          const list = Array.isArray(j && j.data) ? j.data : [];
          for (const it of list) {
            const sl = String((it && it.slug) || '').trim().toLowerCase();
            if (!sl) continue;
            const st = (it && it.stream) || {};
            const live = !!(st.is_live || it.is_live);
            const v = st.viewer_count != null ? +st.viewer_count : (it.viewer_count != null ? +it.viewer_count : null);
            channels[sl] = {
              live,
              viewers: live ? (v != null ? v : 0) : null,
              startedAt: live ? (st.start_time || null) : null,
              title: String(it.stream_title || st.session_title || ''),
              game: String((it.category && it.category.name) || ''),
              broadcasterUserId: Number(it.broadcaster_user_id || it.user_id) || null,
              name: String((it.user && it.user.username) || it.slug || sl)
            };
          }
          // Any requested slug omitted by the batch endpoint while others returned is offline or unknown.
          if (list.length > 0) {
            return { ok: true, channels, via: 'oauth-v1' };
          }
        }
      } catch (_) {}
    }
    return { ok: false, channels: {}, via: 'fallback' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120), channels: {} };
  }
});

// Persistent Disk Timeshift / Rolling DVR Buffer for live streams.
const deckDiskDvrJobs = new Map(); // slotKey -> { slot, url, file, proc, startedAt, maxMinutes }
function stopDiskDvrJob(slotKey, deleteFile, sync) {
  const job = deckDiskDvrJobs.get(slotKey);
  if (!job) return;
  deckDiskDvrJobs.delete(slotKey);
  const cleanup = () => { if (deleteFile && job.file) { try { if (fs.existsSync(job.file)) fs.unlinkSync(job.file); } catch (_) {} } };
  try {
    if (job.proc && !job.proc.killed && !job.exited) {
      if (sync) {
        if (process.platform === 'win32' && job.proc.pid) {
          try { require('node:child_process').execFileSync('taskkill', ['/PID', String(job.proc.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }); } catch (_) {}
        }
        try { job.proc.kill('SIGKILL'); } catch (_) {}
        cleanup();
        return;
      }
      job.proc.once('close', cleanup);
      if (process.platform === 'win32' && job.proc.pid) {
        try {
          require('node:child_process').execFile('taskkill', ['/PID', String(job.proc.pid), '/T', '/F'], { windowsHide: true }, (err) => {
            if (err) { try { job.proc.kill('SIGTERM'); } catch (_) {} }
          });
        } catch (_) { job.proc.kill('SIGTERM'); }
      } else {
        job.proc.kill('SIGTERM');
      }
      setTimeout(cleanup, 1200).unref();
      return;
    }
  } catch (_) {}
  cleanup();
}
app.whenReady().then(() => {
  try {
    const dvrRoot = path.join(app.getPath('userData'), 'dvr');
    if (fs.existsSync(dvrRoot)) {
      for (const f of fs.readdirSync(dvrRoot)) {
        if (/\.ts$/i.test(f)) try { fs.unlinkSync(path.join(dvrRoot, f)); } catch (_) {}
      }
    }
  } catch (_) {}
});
app.on('will-quit', () => {
  for (const k of [...deckDiskDvrJobs.keys()]) stopDiskDvrJob(k, true, true);
});
ipcMain.handle('dvr-disk', async (_e, p) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    p = p || {};
    const action = String(p.action || 'status').toLowerCase();
    const slotKey = String(p.slot != null ? p.slot : '0');
    const dvrRoot = path.join(app.getPath('userData'), 'dvr');
    if (action === 'clean') {
      for (const k of [...deckDiskDvrJobs.keys()]) stopDiskDvrJob(k, true);
      try { fs.rmSync(dvrRoot, { recursive: true, force: true }); } catch (_) {}
      return { ok: true };
    }
    if (action === 'stop') {
      stopDiskDvrJob(slotKey, p.keep !== true);
      return { ok: true };
    }
    if (action === 'status') {
      const job = deckDiskDvrJobs.get(slotKey);
      if (!job) return { ok: true, active: false };
      let bytes = 0;
      try { bytes = fs.statSync(job.file).size || 0; } catch (_) {}
      const elapsedSec = Math.max(0, Math.round((Date.now() - job.startedAt) / 1000));
      return {
        ok: true,
        active: !!(job.proc && !job.proc.killed && !job.exited),
        url: job.url,
        file: job.file,
        fileUrl: require('node:url').pathToFileURL(job.file).href,
        bytes,
        elapsedSec,
        startedAt: job.startedAt
      };
    }
    if (action === 'start') {
      const rawUrl = String(p.url || '').trim();
      let parsedDvr;
      try { parsedDvr = new URL(rawUrl); } catch (_) { return { ok: false, error: 'Live HTTP(S) stream URL required for disk DVR' }; }
      if (!/^https?:$/i.test(parsedDvr.protocol) || !(await deckIsPublicHostResolved(parsedDvr.hostname))) return { ok: false, error: 'Public HTTP(S) stream URL required for disk DVR' };
      stopDiskDvrJob(slotKey, true);
      fs.mkdirSync(dvrRoot, { recursive: true });
      const file = path.join(dvrRoot, 'dvr-slot-' + slotKey.replace(/[^a-z0-9_-]/gi, '') + '-' + Date.now() + '.ts');
      const { spawn } = require('node:child_process');
      const ownYtdlp = path.join(app.getPath('userData'), 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
      const ytdlpBin = fs.existsSync(ownYtdlp) ? ownYtdlp : 'yt-dlp';
      const isHls = /^https?:\/\/[^?#]+\.m3u8(\?|$)/i.test(rawUrl);
      // Use MPEG-TS container so the file can be read & seeked while still being written!
      const args = isHls
        ? ['-hide_banner', '-loglevel', 'error', '-y', '-i', rawUrl, '-t', '7200', '-c', 'copy', '-f', 'mpegts', file]
        : ['--ignore-config', '--no-part', '--no-playlist', '--quiet', '--hls-use-mpegts', '-o', file, '--', rawUrl];
      const bin = isHls ? 'ffmpeg' : ytdlpBin;
      const proc = spawn(bin, args, { windowsHide: true, stdio: 'ignore' });
      const job = { slot: slotKey, url: rawUrl, file, proc, startedAt: Date.now(), exited: false, error: '', capTimer: null };
      const clearCap = () => { if (job.capTimer) { clearTimeout(job.capTimer); job.capTimer = null; } };
      if (!isHls) {
        // Match HLS 2-hour cap on non-HLS yt-dlp captures so a forgotten 24/7 stream cannot fill the drive.
        job.capTimer = setTimeout(() => {
          try { if (!job.exited && job.proc && !job.proc.killed) job.proc.kill(); } catch (_) {}
        }, 7200 * 1000);
        if (job.capTimer.unref) job.capTimer.unref();
      }
      proc.on('error', (err) => { clearCap(); job.exited = true; job.error = String((err && err.code === 'ENOENT' ? (bin + ' not installed') : (err && err.message)) || err); });
      proc.on('exit', () => { clearCap(); job.exited = true; });
      deckDiskDvrJobs.set(slotKey, job);
      return {
        ok: true,
        active: true,
        file,
        fileUrl: require('node:url').pathToFileURL(file).href,
        startedAt: job.startedAt
      };
    }
    if (action === 'clip') {
      const job = deckDiskDvrJobs.get(slotKey);
      const srcFile = (p.file && isPathInsideDir(dvrRoot, p.file)) ? p.file : (job && job.file);
      if (!srcFile || !fs.existsSync(srcFile)) return { ok: false, error: 'No active disk DVR buffer found for this slot' };
      const startSec = Math.max(0, Number(p.startSec) || 0);
      const durSec = Math.max(3, Math.min(1800, Number(p.durationSec) || 30));
      settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
      let outDir = String(settings.mediaSaveDir || '').trim();
      if (!outDir) outDir = path.join(app.getPath('downloads'), 'Deck Recordings');
      fs.mkdirSync(outDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outFile = path.join(outDir, 'deck-dvr-clip-' + stamp + '.mp4');
      const { execFile } = require('node:child_process');
      await new Promise((resolve, reject) => {
        execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(startSec), '-t', String(durSec), '-i', srcFile, '-c', 'copy', '-movflags', '+faststart', outFile], { timeout: 60000, windowsHide: true }, (err) => {
          if (err) reject(err); else resolve();
        });
      });
      return { ok: true, file: outFile, dir: outDir };
    }
    return { ok: false, error: 'Unknown dvr-disk action' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
  }
});

// ——— YouTube channel live status (key-free) ———
// The Data API `search?eventType=live` is stale and shows live channels as
// offline. The channel /live page is authoritative; scan it in main so only a
// tiny verdict crosses IPC (pages are 1-2 MB).
ipcMain.handle('yt-channel-live', async (_e, target) => {
  try {
    const t = String(target || '').trim();
    if (!t) return { ok: false, error: 'no target' };
    let url;
    if (/^UC[A-Za-z0-9_-]{10,}$/.test(t)) url = 'https://www.youtube.com/channel/' + t + '/live';
    else if (/^@/.test(t)) url = 'https://www.youtube.com/' + t + '/live';
    else if (/^https?:\/\//.test(t)) {
      // Channel URLs with a tab suffix (/@hutch/videos, /channel/UC…/streams…)
      // must have it stripped first — appending /live to those yields a bogus
      // …/videos/live page that never reports live.
      try {
        const u = new URL(t);
        const host = String(u.hostname || '').replace(/^www\./, '');
        if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
          const m = u.pathname.match(/^(\/(?:channel\/UC[A-Za-z0-9_-]+|@[A-Za-z0-9._-]+|(?:c|user)\/[A-Za-z0-9._-]+))(?:\/(?:videos|streams|shorts|live|featured|about|community|channels|playlists|podcasts|releases))?\/?$/);
          if (m) url = 'https://www.youtube.com' + m[1] + '/live';
          else url = t.replace(/\/$/, '') + (t.includes('/live') ? '' : '/live');
        } else return { ok: false, error: 'not a YouTube URL' };
      } catch (_) { return { ok: false, error: 'invalid URL' }; }
    }
    else url = 'https://www.youtube.com/@' + t.replace(/^@/, '') + '/live';
    try { url = await ytHandles.rewriteUrl(url); } catch (_) {}
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Accept: 'text/html'
        }
      });
      const html = await res.text();
      const finalUrl = String(res.url || url);
      let live = false;
      let videoId = null;

      // Signal 1 (strongest): /live redirects to a watch URL when live.
      try {
        const rm = finalUrl.match(/\/watch[^#]*[?&]v=([A-Za-z0-9_-]{11})/);
        if (rm) { live = true; videoId = rm[1]; }
      } catch (_) {}
      // Signal 2: canonical link points at the live video.
      if (!live) {
        try {
          const cm = html.match(/<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/i)
            || html.match(/"canonicalUrl"\s*:\s*"[^"]*watch\?v=([A-Za-z0-9_-]{11})/);
          if (cm) { live = true; videoId = cm[1]; }
        } catch (_) {}
      }
      // Signal 3: embedded player state markers.
      if (!live) {
        const marked = /"isLiveNow"\s*:\s*true/.test(html) &&
          (/<meta\s+property="og:type"\s+content="video\.?[^"]*"/i.test(html) || /"isLiveContent"\s*:\s*true/.test(html));
        if (marked) {
          const marker = html.search(/"isLiveNow"\s*:\s*true/);
          const tail = marker >= 0 ? html.slice(marker, marker + 250000) : html;
          const ids = [...tail.matchAll(/"(?:videoId|contentId)"\s*:\s*"([A-Za-z0-9_-]{11})"/g)];
          if (ids.length) { live = true; videoId = ids[0][1]; }
          if (!videoId) {
            const any = html.match(/"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
            if (any && marked) { live = true; videoId = any[1]; }
          }
        }
      }
      // Signal 3b (loose): some 24/7 channels (e.g. CNN) serve a player with isLiveNow but without og:type markers.
      if (!live) {
        try {
          if (/"isLiveNow"\s*:\s*true/.test(html)) {
            const any2 = html.match(/"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
            if (any2) { live = true; videoId = any2[1]; }
          }
        } catch (_) {}
      }
      // Concurrent viewers for the live page (player response viewCount).
      let viewers = null;
      // A redirect/canonical videoId is only a CANDIDATE (premieres, trailers
      // and upcoming streams redirect too) — verify it is live RIGHT NOW on
      // its own watch page before calling the channel live.
      // When live, the /live page IS that video's watch page: if its own player
      // data already says "live now" (with live chat), that is the proof — no
      // second fetch, which YouTube often rate-limits (429 → "sorry" page)
      // while still serving /live. That mismatch showed live channels as OFF.
      let limited = false;
      if (videoId) {
        const own = ytVerifyVideoLive(html);
        const sameVideo = new RegExp('"videoId"\\s*:\\s*"' + videoId + '"').test(html);
        if (own.live && sameVideo && /"liveBroadcastDetails"\s*:\s*\{\s*"isLiveNow"\s*:\s*true/.test(html)) {
          if (own.viewers != null) viewers = own.viewers;
        } else {
          try {
            const v = await ytFetchWatchHtml('https://www.youtube.com/watch?v=' + videoId);
            if (v.status === 429 || /google\.com\/sorry|unusual traffic/i.test(v.finalUrl + ' ' + v.html.slice(0, 4000))) {
              // Can't verify right now: unknown, never "offline".
              limited = true; live = false; videoId = null;
            } else {
              const vv = ytVerifyVideoLive(v.html);
              if (!vv.live) { live = false; videoId = null; }
              else if (vv.viewers != null) viewers = vv.viewers;
            }
          } catch (_) {
            // Verification fetch failed: unknown, not offline.
            limited = true; live = false; videoId = null;
          }
        }
      }
      // Verification already supplies concurrent viewers when present. Never
      // fall back to total viewCount here — it misleads on live streams.
      // A "page" flag lets the renderer tell a real channel page (safe to mark
      // offline) from a throttled/consent interstitial (must not clear a badge).
      const blocked = limited || res.status === 429 || /google\.com\/sorry/i.test(finalUrl);
      // Real go-live time (uptime on LIVE badges), not first sighting.
      const startedAt = live ? ((html.match(/"liveBroadcastDetails"\s*:\s*\{[^}]*"startTimestamp"\s*:\s*"([^"]+)"/) || [])[1] || null) : null;
      return { ok: true, live, videoId, viewers, startedAt, status: res.status, limited: blocked,
        page: !blocked && /ytInitialData|"browseId"|"channelId"/.test(html) };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// ——— YouTube "more from this channel" without an API key ———
// Accepts a channel (@handle / UC…), a video id, or a watch URL. Finds the
// channel (page scrape) and returns its newest uploads from the public RSS feed
// — enough for Up-next, the suggestions panel and a playable fallback when a
// channel is offline. Results are cached briefly: one page fetch per target.
const ytChannelVideosCache = new Map();
const ytChannelVideosInflight = new Map();
ipcMain.handle('yt-channel-videos', async (_e, target, options) => {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
  const get = async (url) => {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html,application/xhtml+xml' }
    });
    return { ok: res.ok, status: res.status, body: await res.text() };
  };
  const decode = (s) => String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  try {
    let t = String(target || '').trim();
    if (!t) return { ok: false, error: 'no target' };
    const vm = t.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (vm) t = vm[1];
    const cached = ytChannelVideosCache.get(t);
    // Upload monitoring asks for fresh feeds; browsing keeps its normal cache.
    const maxAge = Number.isFinite(options?.maxAgeMs) ? Math.max(30000,Math.min(120000,options.maxAgeMs)) : 120000;
    if (cached && Date.now() - cached.ts < maxAge) return cached.data;
    if (ytChannelVideosInflight.has(t)) return await ytChannelVideosInflight.get(t);
    const read = async () => {
      let channelAt = cached?.channelAt || cached?.ts || Date.now();
      let channelId = /^UC[A-Za-z0-9_-]{10,}$/.test(t) ? t : Date.now()-channelAt<3600000 ? cached?.data?.channelId || null : null;
      if (!channelId) {
        // A bare video id: the watch page carries the owning channel.
        const pageUrl = /^[A-Za-z0-9_-]{11}$/.test(t)
          ? 'https://www.youtube.com/watch?v=' + t
          : (/^@/.test(t) ? 'https://www.youtube.com/' + t : 'https://www.youtube.com/@' + t.replace(/^@/, ''));
        const page = await get(pageUrl);
        const m = page.body.match(/"(?:externalId|channelId)"\s*:\s*"(UC[A-Za-z0-9_-]{20,})"/);
        if (m) { channelId = m[1]; channelAt = Date.now(); }
      }
      if (!channelId) return { ok: false, error: 'channel id not found' };
      // YouTube's feed endpoint flaps (404 / 500 for a while): retry, then
      // read the channel's Videos tab instead (same uploads, approximate dates).
      let feed = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        feed = await get('https://www.youtube.com/feeds/videos.xml?channel_id=' + channelId);
        if (feed.ok && /<entry>/.test(feed.body)) break;
        await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
      }
      if (!feed.ok || !/<entry>/.test(feed.body)) {
        try {
          const tab = await require('./main-modules/youtube-browse').channelTab({ target: channelId, tab: 'videos' });
          if (tab && tab.ok && tab.items && tab.items.length) {
            const data = { ok: true, channelId, via: 'channel-tab', videos: tab.items.map(v => ({
              videoId: v.id, title: v.title, published: v.ts ? new Date(v.ts).toISOString() : '', thumb: v.thumb, short: !!v.short, views: v.views || null,
              live: !!v.live, upcoming: !!v.upcoming, pastLive: !!v.pastLive
            })) };
            ytChannelVideosCache.set(t, { ts: Date.now(), channelAt, data });
            if (ytChannelVideosCache.size > 40) {
              const old = [...ytChannelVideosCache.entries()].sort((a, b) => a[1].ts - b[1].ts).slice(0, 20);
              old.forEach(([k]) => ytChannelVideosCache.delete(k));
            }
            return data;
          }
        } catch (_) {}
        // A failed read is not 'no uploads' (keeps callers' last good list).
        return { ok: false, error: 'feed HTTP ' + feed.status };
      }
      const videos = [];
      for (const e of feed.body.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
        const b = e[1];
        const videoId = (b.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
        if (!videoId) continue;
        videos.push({
          videoId,
          title: decode((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]),
          published: (b.match(/<published>([^<]+)<\/published>/) || [])[1] || '',
          thumb: (b.match(/<media:thumbnail url="([^"]+)"/) || [])[1] || '',
          // Shorts link to /shorts/<id> instead of /watch?v=<id>.
          short: /<link rel="alternate" href="[^"]*\/shorts\//.test(b),
          views: +((b.match(/<media:statistics views="(\d+)"/) || [])[1]) || null
        });
      }
      const data = { ok: true, channelId, videos };
      ytChannelVideosCache.set(t, { ts: Date.now(), channelAt, data });
      if (ytChannelVideosCache.size > 40) {
        const old = [...ytChannelVideosCache.entries()].sort((a, b) => a[1].ts - b[1].ts).slice(0, 20);
        old.forEach(([k]) => ytChannelVideosCache.delete(k));
      }
      return data;
    };
    const pending = read();
    ytChannelVideosInflight.set(t,pending);
    try { return await pending; }
    finally { ytChannelVideosInflight.delete(t); }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// ——— Feature modules (main-modules/) ———
// YouTube channel tabs + channel search (VOD browser), follow / subscribe
// through the sites, and theme colours for the live chat panes.
try { require('./main-modules/youtube-browse').register(ipcMain); } catch (e) { console.warn('youtube-browse:', e && e.message); }
try { require('./main-modules/google-signin').install(app, ELECTRON_HONEST_UA, session); } catch (e) { console.warn('google-signin:', e && e.message); }
// Heal any poisoned/partial cross-device YouTube/Google cookies on startup, then
// mirror genuinely signed-in YouTube cookies between defaultSession and persist:web.
app.whenReady().then(async () => {
  try {
    const webSes = session.fromPartition('persist:web');
    const purged = await purgeBrokenYouTubeCookies([session.defaultSession, webSes]);
    if (purged > 0) console.log('[youtube-auth] purged ' + purged + ' stale/partial YouTube/Google cookies on startup');
    const isSignedIn = async (ses) => {
      const list = await ses.cookies.get({ domain: 'youtube.com' });
      return hasYouTubeAuthCookies(list);
    };
    const [defIn, webIn] = await Promise.all([isSignedIn(session.defaultSession), isSignedIn(webSes)]);
    if (defIn === webIn) return;
    const src = defIn ? session.defaultSession : webSes;
    const dst = defIn ? webSes : session.defaultSession;
    const nowSec = Date.now() / 1000;
    const all = (await src.cookies.get({})).filter(c => c && /(?:^|\.)youtube\.com$|(?:^|\.)google\.com$/i.test(String(c.domain || '')) && (!c.expirationDate || c.expirationDate > nowSec));
    for (const c of all) {
      const cleanDomain = String(c.domain).replace(/^\./, '');
      const details = { url: (c.secure ? 'https://' : 'http://') + cleanDomain + (c.path || '/'), name: c.name, value: c.value || '', path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly };
      if (c.sameSite && ['unspecified', 'no_restriction', 'lax', 'strict'].includes(c.sameSite)) details.sameSite = c.sameSite;
      if (String(c.domain).startsWith('.') && !c.name.startsWith('__Host-')) details.domain = c.domain;
      if (c.expirationDate) details.expirationDate = c.expirationDate;
      try { await dst.cookies.set(details); } catch (_) {}
    }
    try { await dst.cookies.flushStore(); } catch (_) {}
  } catch (_) {}
});
try { require('./main-modules/web-follow').register(ipcMain, require('electron'), () => mainWindow); } catch (e) { console.warn('web-follow:', e && e.message); }
try { require('./main-modules/chat-theme').register(ipcMain, require('electron')); } catch (e) { console.warn('chat-theme:', e && e.message); }
try { require('./main-modules/live-chat').register(ipcMain); } catch (e) { console.warn('live-chat:', e && e.message); }
try { require('./main-modules/kick-realtime').register(ipcMain); } catch (e) { console.warn('kick-realtime:', e && e.message); }
try { require('./main-modules/twitch-public').register(ipcMain); } catch (e) { console.warn('twitch-public:', e && e.message); }
try { require('./main-modules/youtube-comments').register(ipcMain, () => ({ ...DEFAULT_SETTINGS, ...loadSettings() })); } catch (e) { console.warn('youtube-comments:', e && e.message); }
try { require('./main-modules/player-ads').register(ipcMain, require('electron')); } catch (e) { console.warn('player-ads:', e && e.message); }
try { scrobblerRuntime = require('./main-modules/scrobble').register(ipcMain, require('electron')); } catch (e) { console.warn('scrobble:', e && e.message); }
// Supabase Multi-Device Encrypted Cloud Sync IPC
ipcMain.handle('cloud-sync-status', (e) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return { ok: true, status: cloudSync.publicStatus(), schemaSql: cloudSync.SCHEMA_SQL };
});
ipcMain.handle('cloud-sync-configure', (e, cfg) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  try { return cloudSync.configure(cfg || {}); } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
});
ipcMain.handle('cloud-sync-test', (e) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.testConnection();
});
ipcMain.handle('cloud-sync-send-otp', (e, email) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.sendOtp(email);
});
ipcMain.handle('cloud-sync-verify-otp', (e, p) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.verifyOtp(p && p.email, p && p.code);
});
ipcMain.handle('cloud-sync-signin-password', (e, p) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.signInPassword(p && p.email, p && p.password, !!(p && p.createAccount));
});
ipcMain.handle('cloud-sync-signin-google', (e) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.signInGoogle();
});
ipcMain.handle('cloud-sync-signout', (e) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.signOut();
});
ipcMain.handle('cloud-sync-unlock', (e, passphrase) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.unlockPassphrase(passphrase);
});
ipcMain.handle('cloud-sync-reset', (e) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.resetCloudVault();
});
ipcMain.handle('cloud-sync-now', (e, payload) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.syncNow(payload || {});
});
ipcMain.handle('cloud-sync-push-merged', (e, bucketsMap) => {
  if (!isTrustedDeckEvent(e)) return { ok: false, error: 'Deck window required' };
  return cloudSync.pushMergedBuckets(bucketsMap || {});
});
try { require('./main-modules/embed-captions').register(ipcMain, require('electron')); } catch (e) { console.warn('embed-captions:', e && e.message); }
try { require('./main-modules/player-rate').register(ipcMain, require('electron')); } catch (e) { console.warn('player-rate:', e && e.message); }
try { require('./main-modules/youtube-watch').register(app); } catch (e) { console.warn('youtube-watch:', e && e.message); }
try { require('./main-modules/youtube-hls').register(ipcMain); } catch (e) { console.warn('youtube-hls:', e && e.message); }
try { streamHeaders.register(ipcMain, require('electron')); } catch (e) { console.warn('stream-headers:', e && e.message); }
try { mediaSources.register(ipcMain, require('electron'), () => mainWindow, () => serverPort, t => deckLocalPath(t,t)); } catch (e) { console.warn('media-sources:', e && e.message); }
require('./main-modules/reference-files').register({ipcMain,app,BrowserWindow,dialog:require('electron').dialog,shell,mediaSources,getPort:()=>serverPort,isUIURL:uiOrigin.isUIURL});
require('./main-modules/workspace-windows').register({app,ipcMain,BrowserWindow,screen,places,origin:uiOrigin.ORIGIN,isUIURL:uiOrigin.isUIURL,getMain:()=>mainWindow});
try { require('./main-modules/events-upcoming').register(ipcMain); } catch (e) { console.warn('events-upcoming:', e && e.message); }
try { places.register(DECK_HANDLERS); } catch (e) { console.warn('window-places:', e && e.message); }
try { require('./main-modules/chat-logs').create({ app, ipcMain, shell }).register(); } catch (e) { console.warn('chat-logs:', e && e.message); }
try { require('./main-modules/offline-dl').create({ app, ipcMain, shell }).register(); } catch (e) { console.warn('offline-dl:', e && e.message); }
try { require('./main-modules/link-check').register(ipcMain); } catch (e) { console.warn('link-check:', e && e.message); }
try { require('./main-modules/discovery').register(ipcMain); } catch (e) { console.warn('discovery:', e && e.message); }
try { require('./main-modules/esports').register(ipcMain); } catch (e) { console.warn('esports:', e && e.message); }
try { require('./main-modules/clips-extra').register(ipcMain); } catch (e) { console.warn('clips-extra:', e && e.message); }
try { require('./main-modules/tiktok').register(ipcMain); } catch (e) { console.warn('tiktok:', e && e.message); }
try {
  deckPlayerVersions = require('./main-modules/player-versions').create({
    app,
    ipcMain,
    onVendorUpdated: () => { try { STATIC_CACHE.clear(); } catch (_) {} }
  });
  deckPlayerVersions.register();
} catch (e) { console.warn('player-versions:', e && e.message); }
try { require('./main-modules/dgg-live').create().register(ipcMain); } catch (e) { console.warn('dgg-live:', e && e.message); }
try { require('./main-modules/x-media').register(ipcMain); } catch (e) { console.warn('x-media:', e && e.message); }
try { require('./main-modules/web-resolve').register(ipcMain, require('electron')); } catch (e) { console.warn('web-resolve:', e && e.message); }
try { require('./main-modules/media-embeds').register(ipcMain); } catch (e) { console.warn('media-embeds:', e && e.message); }
try { require('./main-modules/paint-probe').register(ipcMain, require('electron')); } catch (e) { console.warn('paint-probe:', e && e.message); }
try { const cpModule = require('./main-modules/chat-popout'); cpModule.register(ipcMain, require('electron'), () => mainWindow); cpModule.onWindow = deckTrackChildWindow; } catch (e) { console.warn('chat-popout:', e && e.message); }

// ——— Which YouTube ids are Shorts ———
// youtube.com/shorts/<id> answers 200 for a Short and redirects (303) for a
// normal video. Search results list some Shorts as plain /watch?v= entries,
// so Up Next asks here. Status only (body cancelled), cached, 12 at a time.
const ytShortCache = new Map();
ipcMain.handle('yt-shorts', async (_e, ids) => {
  const list = Array.isArray(ids) ? ids.filter((id) => /^[A-Za-z0-9_-]{11}$/.test(String(id))).slice(0, 80) : [];
  const check = async (id) => {
    if (ytShortCache.has(id)) return ytShortCache.get(id);
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch('https://www.youtube.com/shorts/' + id, {
        redirect: 'manual', signal: ctl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' }
      });
      clearTimeout(t);
      try { if (res.body) await res.body.cancel(); } catch (_) {}
      const isShort = res.status === 200;
      if (res.status === 200 || (res.status >= 300 && res.status < 400)) {
        ytShortCache.set(id, isShort);
        if (ytShortCache.size > 3000) ytShortCache.delete(ytShortCache.keys().next().value);
      }
      return isShort;
    } catch (_) { return false; }
  };
  const shorts = [];
  for (let i = 0; i < list.length; i += 12) {
    const part = list.slice(i, i + 12);
    const r = await Promise.all(part.map(check));
    part.forEach((id, k) => { if (r[k]) shorts.push(id); });
  }
  return { ok: true, shorts };
});


// ——— Recording: capture the Deck window (whole app or a cropped slot) ———
// Chromium's picker cannot be driven from the renderer, so we answer the
// getDisplayMedia request ourselves. Registered once the app is ready: at
// module load session.defaultSession does not exist yet (the old top-level
// registration threw silently, so capture fell back to "first window titled
// Deck" — which could be any window, e.g. a video player showing a Deck file).
app.whenReady().then(() => { try {
  const { session: sess } = require('electron');
  sess.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    try {
      // Only Deck's own main UI frame may capture its own page; cross-origin
      // iframes and third-party pages in defaultSession are always denied.
      const frame = request && request.frame ? request.frame : null;
      const mf = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null;
      if (frame && mf && frame.processId === mf.processId && frame.routingId === mf.routingId && uiOrigin.isUIURL(frame.url)) {
        callback({ video: frame });
        return;
      }
      callback({});
    } catch (e) {
      try { callback({}); } catch (_) {}
    }
  }, { useSystemPicker: false });
  // Deny-by-default browser permission guards across defaultSession and any
  // dynamically created partition sessions (except torrent-sites which sets its own).
  const websiteSitePerms = new Map();
  const websiteCertBypass = new Set();
  const PROMPTABLE_WEB_PERMS = new Set(['notifications', 'geolocation', 'media', 'audioCapture', 'clipboard-read']);
  const webPermKey = (url, perm) => { try { return new URL(url).origin + '|' + perm; } catch (_) { return ''; } };
  const installPermissionGuards = (targetSession) => {
    if (!targetSession || targetSession.__deckPermGuarded) return;
    targetSession.__deckPermGuarded = true;
    const SAFE_PERMS = new Set(['fullscreen', 'mediaKeySystem', 'pointerLock']);
    const UI_ONLY_PERMS = new Set(['clipboard-sanitized-write', 'clipboard-read', 'display-capture', 'media', 'audioCapture']);
    try {
      targetSession.setPermissionRequestHandler((wc, permission, callback, details) => {
        const url = String((details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '');
        if (SAFE_PERMS.has(permission)) return callback(true);
        if (permission === 'clipboard-sanitized-write' && websiteBrowser && websiteBrowser.isGuest(wc)) return callback(true);
        if (UI_ONLY_PERMS.has(permission) && uiOrigin.isUIURL(url)) {
          if (permission === 'media' && Array.isArray(details && details.mediaTypes) && details.mediaTypes.some(t => t !== 'audio')) {
            return callback(false);
          }
          return callback(true);
        }
        if (websiteBrowser && websiteBrowser.isGuest(wc) && PROMPTABLE_WEB_PERMS.has(permission)) {
          const pk = webPermKey(url, permission);
          if (pk && websiteSitePerms.has(pk)) return callback(!!websiteSitePerms.get(pk));
          const hostWin = BrowserWindow.fromWebContents((wc && wc.hostWebContents) || wc) || mainWindow || undefined;
          const originLabel = (() => { try { return new URL(url).origin; } catch (_) { return url || 'This site'; } })();
          try {
            dialog.showMessageBox(hostWin, {
              type: 'question',
              title: 'Site permission request',
              message: originLabel + ' wants to use ' + permission + '.',
              buttons: ['Block', 'Allow for this site'],
              defaultId: 0,
              cancelId: 0
            }).then((res) => {
              const allow = !!(res && res.response === 1);
              if (pk) websiteSitePerms.set(pk, allow);
              if (!allow && wc && !wc.isDestroyed() && wc.hostWebContents && !wc.hostWebContents.isDestroyed()) {
                wc.hostWebContents.send('website-event', { guestId: wc.id, action: 'perm-denied', permission: String(permission || '') });
              }
              callback(allow);
            }).catch(() => callback(false));
          } catch (_) { callback(false); }
          return;
        }
        try {
          if (websiteBrowser && websiteBrowser.isGuest(wc) && wc.hostWebContents && !wc.hostWebContents.isDestroyed()) {
            wc.hostWebContents.send('website-event', { guestId: wc.id, action: 'perm-denied', permission: String(permission || '') });
          }
        } catch (_) {}
        callback(false);
      });
      targetSession.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
        const url = String(requestingOrigin || (wc && wc.getURL && wc.getURL()) || '');
        if (SAFE_PERMS.has(permission)) return true;
        if (UI_ONLY_PERMS.has(permission) && uiOrigin.isUIURL(url)) {
          if (permission === 'media' && details && details.mediaType && details.mediaType !== 'audio') return false;
          return true;
        }
        if (websiteBrowser && websiteBrowser.isGuest(wc)) {
          const pk = webPermKey(url, permission);
          if (pk && websiteSitePerms.has(pk)) return !!websiteSitePerms.get(pk);
        }
        return false;
      });
    } catch (_) {}
  };
  app.on('certificate-error', (event, wc, url, error, _cert, callback) => {
    try {
      if (!websiteBrowser || !websiteBrowser.isGuest(wc)) return;
      const host = new URL(url).host;
      if (websiteCertBypass.has(host)) { event.preventDefault(); callback(true); return; }
      event.preventDefault();
      const hostWin = BrowserWindow.fromWebContents((wc && wc.hostWebContents) || wc) || mainWindow || undefined;
      dialog.showMessageBox(hostWin, {
        type: 'warning',
        title: 'Certificate warning',
        message: 'The certificate for ' + host + ' is not trusted (' + String(error || 'ERR_CERT') + ').',
        buttons: ['Cancel (Stay Safe)', 'Proceed anyway (this session)'],
        defaultId: 0,
        cancelId: 0
      }).then((res) => {
        const allow = !!(res && res.response === 1);
        if (allow) websiteCertBypass.add(host);
        callback(allow);
      }).catch(() => callback(false));
    } catch (_) { try { callback(false); } catch (_e) {} }
  });
  app.on('login', (event, wc, _details, authInfo, callback) => {
    try {
      if (!websiteBrowser || !websiteBrowser.isGuest(wc) || (authInfo && authInfo.isProxy)) return;
      const host = wc && wc.hostWebContents;
      if (!host || host.isDestroyed()) return;
      event.preventDefault();
      const reqId = 'auth-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      let settled = false;
      const done = (user, pass) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { if (user != null) callback(String(user), String(pass || '')); else callback(); } catch (_) {}
      };
      const timer = setTimeout(() => { ipcMain.removeAllListeners('website-auth-reply-' + reqId); done(null, null); }, 60000);
      ipcMain.once('website-auth-reply-' + reqId, (_ev, creds) => {
        if (creds && typeof creds.username === 'string') done(creds.username, creds.password || '');
        else done(null, null);
      });
      host.send('website-event', { guestId: wc.id, action: 'http-auth', reqId, host: String(authInfo?.host || ''), realm: String(authInfo?.realm || '') });
    } catch (_) {}
  });
  installPermissionGuards(sess.defaultSession);
  app.on('session-created', (s) => installPermissionGuards(s));
  // Catch-all webview security guard: strip arbitrary preloads and force isolation
  // before feature-specific handlers (website-browser, x-feed, youtube-watch) run.
  app.on('web-contents-created', (_ev, wc) => {
    wc.on('will-attach-webview', (event, webPreferences, params) => {
      try {
        const src = String((params && params.src) || '');
        if (src && !/^(?:https?:|about:blank)/i.test(src)) { event.preventDefault(); return; }
        webPreferences.nodeIntegration = false;
        webPreferences.nodeIntegrationInSubFrames = false;
        webPreferences.contextIsolation = true;
        webPreferences.sandbox = true;
        webPreferences.webSecurity = true;
        webPreferences.allowRunningInsecureContent = false;
        const allowedPreloads = new Set([
          path.join(__dirname, 'preload-website.js'),
          path.join(__dirname, 'main-modules', 'x-feed-preload.js'),
          path.join(__dirname, 'main-modules', 'social-feed-preload.js'),
          path.join(__dirname, 'main-modules', 'youtube-watch-preload.js')
        ]);
        if (webPreferences.preload && !allowedPreloads.has(path.resolve(String(webPreferences.preload)))) {
          delete webPreferences.preload;
        }
      } catch (_) { event.preventDefault(); }
    });
  });
} catch (_) {} });

// Pixel-exact slot screenshot: captures only the given client-area rect
// (CSS px, e.g. the .screen video box). No picker, no DPR math, no chrome.
ipcMain.handle('capture-slot', async (_e, rect) => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, error: 'no window' };
    const r = rect || {};
    const x = Math.max(0, Math.round(r.x || 0));
    const y = Math.max(0, Math.round(r.y || 0));
    const w = Math.max(2, Math.round(r.width || 0));
    const h = Math.max(2, Math.round(r.height || 0));
    const img = await mainWindow.webContents.capturePage({ x, y, width: w, height: h });
    if (!img || img.isEmpty()) return { ok: false, error: 'empty capture' };
    return { ok: true, dataUrl: img.toDataURL() };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

// Free acoustic song identification (Shazam landmark fingerprinting, no API key).
ipcMain.handle('song-identify', async (_e, payload) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    const b64 = payload && typeof payload.pcmBase64 === 'string' ? payload.pcmBase64 : '';
    if (!b64 || b64.length > 4 * 1024 * 1024) return { ok: false, error: 'Invalid audio sample' };
    const raw = Buffer.from(b64, 'base64');
    if (raw.byteLength < 32000) return { ok: false, error: 'Audio sample too short' };
    const evenLen = raw.byteLength - (raw.byteLength & 1);
    const pcm = new Int16Array(raw.buffer, raw.byteOffset, evenLen / 2);
    const sampleRate = Math.max(8000, Math.min(48000, Number(payload.sampleRate) || 16000));
    const songIdentify = require('./main-modules/song-identify');
    return await songIdentify.recognizePcm(pcm, { sampleRate });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

// Source list for the legacy getUserMedia fallback (renderer side).
ipcMain.handle('list-capture-sources', async () => {
  try {
    const { desktopCapturer } = require('electron');
    const list = await desktopCapturer.getSources({ types: ['window', 'screen'] });
    return {
      ok: true,
      sources: list.slice(0, 20).map(s => ({ id: s.id, name: s.name }))
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

let deckAskSaveLast = null;
const SAVE_REC_EXTS = new Set(['.webm', '.mp4', '.mkv', '.mov', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.json', '.txt', '.srt', '.vtt', '.csv', '.md']);
function isPathInsideDir(rootDir, targetFile) {
  const r = path.resolve(rootDir);
  const t = path.resolve(targetFile);
  const rel = process.platform === 'win32'
    ? path.relative(r.toLowerCase(), t.toLowerCase())
    : path.relative(r, t);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}
ipcMain.handle('save-recording', async (_e, payload) => {
  try {
    if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
    const os = require('os');
    if (payload && payload.removeTemp) {
      const tmpDir = path.resolve(os.tmpdir());
      const target = path.resolve(String(payload.removeTemp));
      const parent = path.dirname(target);
      const base = path.basename(target);
      const sameDir = process.platform === 'win32'
        ? parent.toLowerCase() === tmpDir.toLowerCase()
        : parent === tmpDir;
      if (!sameDir || !base.startsWith('deck-identify-')) {
        return { ok: false, error: 'invalid temp path' };
      }
      try { await fs.promises.unlink(target); } catch (_) {}
      return { ok: true };
    }
    if (!payload || !payload.data) return { ok: false, error: 'no data' };
    // payload.data is either raw bytes (Uint8Array/ArrayBuffer — used for
    // recordings so long captures never become one giant string) or base64
    // (small files). Writing a raw string would produce an unplayable file.
    let buf;
    if (payload.data instanceof Uint8Array) buf = Buffer.from(payload.data.buffer, payload.data.byteOffset, payload.data.byteLength);
    else if (payload.data instanceof ArrayBuffer) buf = Buffer.from(payload.data);
    else buf = Buffer.from(String(payload.data), 'base64');
    if (!buf.length) return { ok: false, error: 'empty recording' };
    const ext = String(payload.ext || '.webm').trim().toLowerCase();
    if (!SAVE_REC_EXTS.has(ext)) return { ok: false, error: 'unsupported file extension' };
    if (payload.temp === true) {
      const tmpDir = path.resolve(os.tmpdir());
      const file = path.join(tmpDir, 'deck-identify-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex') + ext);
      await fs.promises.writeFile(file, buf);
      const timer = setTimeout(() => { fs.promises.unlink(file).catch(() => {}); }, 5 * 60 * 1000);
      if (timer && typeof timer.unref === 'function') timer.unref();
      return { ok: true, path: file, file, dir: tmpDir };
    }
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    let dir = String(settings.mediaSaveDir || '').trim();
    try {
      if (dir) fs.mkdirSync(dir, { recursive: true });
    } catch (_) { dir = ''; }
    if (!dir) dir = path.join(app.getPath('downloads'), 'Deck Recordings');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const rawName = path.basename(String(payload.name || ('deck-' + stamp)));
    const name = rawName
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/\.{2,}/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 80) || ('deck-' + stamp);
    let baseDir = dir;
    let file = path.join(dir, name + ext);
    let userPicked = false;
    // Settings ▸ "Ask where to save": screenshots / recordings / clips go
    // through the Save dialog. A burst (saves within seconds of an answered
    // dialog) reuses that folder instead of asking per frame, and sidecars
    // (a recording's .markers.json) follow the file they belong to.
    const media = /^\.(png|jpe?g|webp|gif|webm|mp4|mkv|mov)$/i.test(ext);
    const last = deckAskSaveLast;
    if (settings.askSaveLocation !== false) {
      if (!media && last && Date.now() - last.at < 10 * 60 * 1000 && name.indexOf(last.origName) === 0) {
        const suffix = name.slice(last.origName.length).replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.{2,}/g, '_');
        baseDir = last.dir;
        file = path.join(last.dir, last.chosenBase + suffix + ext);
      } else if (media && last && last.ext === ext && Date.now() - last.at < 4000) {
        baseDir = last.dir;
        file = path.join(last.dir, name + ext);
        last.at = Date.now();
      } else if (media) {
        const { dialog } = require('electron');
        const kind = /^\.(png|jpe?g|webp)$/i.test(ext) ? 'Screenshot' : /gif/i.test(ext) ? 'GIF' : 'Recording';
        const startDir = (last && last.dir) || String(settings.mediaAskLastDir || '').trim() || dir;
        const r = await dialog.showSaveDialog(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
          title: 'Save ' + kind.toLowerCase(),
          defaultPath: path.join(startDir, name + ext),
          buttonLabel: 'Save',
          filters: [{ name: kind + ' (' + ext.slice(1).toUpperCase() + ')', extensions: [ext.slice(1)] }],
          properties: ['createDirectory', 'showOverwriteConfirmation']
        });
        if (r.canceled || !r.filePath) return { ok: false, cancelled: true, error: 'cancelled — not saved' };
        file = r.filePath;
        if (!path.extname(file)) file += ext;
        userPicked = true;
        const chosenDir = path.dirname(file);
        deckAskSaveLast = { dir: chosenDir, ext, at: Date.now(), origName: name, chosenBase: path.basename(file, path.extname(file)) };
        try { if (settings.mediaAskLastDir !== chosenDir) { settings.mediaAskLastDir = chosenDir; saveSettings(settings); } } catch (_) {}
      }
    }
    if (!userPicked && !isPathInsideDir(baseDir, file)) {
      return { ok: false, error: 'invalid save path' };
    }
    try { await fs.promises.mkdir(path.dirname(file), { recursive: true }); } catch (_) {}
    await fs.promises.writeFile(file, buf);
    return { ok: true, file, dir: path.dirname(file) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

// GIF from PNG frames (renderer captures a native <video> via canvas):
// palettegen + paletteuse in a temp dir, GIF bytes back for save-recording.
ipcMain.handle('gif-make', async (_e, p) => {
  const tmp = { dir: '' };
  try {
    const frames = (p && p.frames) || [];
    const fps = Math.max(1, Math.min(15, +((p && p.fps) || 8) || 8));
    if (!Array.isArray(frames) || !frames.length || frames.length > 120) return { ok: false, error: 'no frames' };
    const os = require('os');
    const { execFile } = require('child_process');
    const run = (args, timeout) => new Promise((res, rej) => {
      execFile('ffmpeg', args, { timeout: timeout || 120000, windowsHide: true }, (err, stdout, stderr) => {
        if (err) rej(new Error((err && err.code === 'ENOENT') ? 'no-ffmpeg' : String((stderr || err.message || err)).split('\n').pop().slice(0, 160)));
        else res(true);
      });
    });
    tmp.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-gif-'));
    frames.forEach((b64, k) => {
      fs.writeFileSync(path.join(tmp.dir, 'f' + String(k).padStart(3, '0') + '.png'), Buffer.from(String(b64 || ''), 'base64'));
    });
    const pal = path.join(tmp.dir, 'pal.png'), out = path.join(tmp.dir, 'out.gif');
    try {
      await run(['-hide_banner', '-nostdin', '-y', '-v', 'error', '-framerate', String(fps), '-i', path.join(tmp.dir, 'f%03d.png'), '-vf', 'scale=480:-1:flags=lanczos,palettegen', pal]);
      await run(['-hide_banner', '-nostdin', '-y', '-v', 'error', '-framerate', String(fps), '-i', path.join(tmp.dir, 'f%03d.png'), '-i', pal, '-lavfi', 'scale=480:-1:flags=lanczos[x];[x][1:v]paletteuse', out]);
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
    }
    let buf;
    try { buf = fs.readFileSync(out); } catch (e) { return { ok: false, error: 'encode failed' }; }
    if (!buf.length || buf.length > 40 * 1024 * 1024) return { ok: false, error: 'encode failed' };
    return { ok: true, data: buf.toString('base64'), bytes: buf.length, frames: frames.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  } finally {
    try { if (tmp.dir) fs.rmSync(tmp.dir, { recursive: true, force: true }); } catch (_) {}
  }
});

let deckEmbedFocus = false;
// Shortcut combos with Ctrl / Alt the renderer has bound, and whether a
// shortcut is being recorded (see deckEmbedKeys).
let deckScCombos = new Set();
let deckScRecording = false;
function deckScComboOf(input) {
  const k = String((input && input.key) || '');
  if (!k || ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS'].indexOf(k) >= 0) return null;
  const p = [];
  if (input.control || input.meta) p.push('ctrl');
  if (input.alt) p.push('alt');
  if (input.shift) p.push('shift');
  const dm = /^(?:Digit|Numpad)([0-9])$/.exec(String((input && input.code) || ''));
  if (dm && (input.shift || /^Numpad/.test(String(input.code || '')))) p.push(dm[1]);
  else p.push(k === ' ' ? 'space' : k.toLowerCase());
  return p.join('+');
}
ipcMain.on('sc-combos', (e, list) => {
  try { if (isTrustedDeckEvent(e) && mainWindow && e.sender === mainWindow.webContents) deckScCombos = new Set((Array.isArray(list) ? list : []).map(String).slice(0, 500)); } catch (_) {}
});
ipcMain.on('sc-recording', (e, on) => {
  try { if (isTrustedDeckEvent(e) && mainWindow && e.sender === mainWindow.webContents) deckScRecording = !!on; } catch (_) {}
});
let deckPlayerEmbedFocus = false;
let deckPlayerEmbedSlot = -1;
ipcMain.on('embed-focus', (e, on, playerIframe, slotIdx) => {
  try {
    if (isTrustedDeckEvent(e) && mainWindow && e.sender === mainWindow.webContents) {
      deckEmbedFocus = !!on;
      deckPlayerEmbedFocus = !!(on && playerIframe);
      deckPlayerEmbedSlot = (on && playerIframe && Number.isInteger(slotIdx) && slotIdx >= 0) ? slotIdx : -1;
    }
  } catch (_) {}
});

ipcMain.handle('choose-media-dir', async () => {
  try {
    const { dialog } = require('electron');
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    const cur = String(settings.mediaSaveDir || '').trim();
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Where should Deck save screenshots and recordings?',
      defaultPath: cur || path.join(app.getPath('downloads'), 'Deck Recordings'),
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
    return { ok: true, dir: r.filePaths[0] };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

ipcMain.handle('reveal-recording', async (_e, file) => {
  if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
  const target = String(file || '').trim();
  if (!target || /^(?:\\\\|\/\/)/.test(target) || /^file:\/\/(?!(?:localhost|127\.0\.0\.1)(?:\/|$))[^/]/i.test(target)) {
    return { ok: false, error: 'invalid path' };
  }
  try { shell.showItemInFolder(target); return { ok: true }; } catch (e) { return { ok: false }; }
});

// ——— YouTube VOD chat replay (innertube live_chat replay) ———
// The watch page carries the replay continuation; the continuation only needs
// to be discovered once, then we page through it with videoOffsetTimeMsec.
const YT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const ytChatCache = {}; // videoId -> { continuation, apiKey, context, fetchedAt }

function ytExtractJson(html, needle, from) {
  try {
    const i = html.indexOf(needle, from || 0);
    if (i < 0) return null;
    // The needle is an object key ("INNERTUBE_CONTEXT":{...}), so the value
    // starts at the first '{' AFTER it - searching backwards grabs some
    // unrelated enclosing object and the API rejects the call.
    let start = html.indexOf('{', i + needle.length);
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let k = start; k < html.length; k++) {
      const c = html[k];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (c === '\\') { esc = true; continue; }
        if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (!depth) { try { return JSON.parse(html.slice(start, k + 1)); } catch (_) { return null; } } }
    }
  } catch (_) {}
  return null;
}

async function ytWatchData(videoId) {
  const now = Date.now();
  const hit = ytChatCache[videoId];
  if (hit && now - hit.fetchedAt < 30 * 60 * 1000) return hit;
  // Prune expired / excess cache entries so INNERTUBE_CONTEXT objects don't grow unbounded.
  const keys = Object.keys(ytChatCache);
  if (keys.length > 40) {
    for (const k of keys) {
      if (!ytChatCache[k] || now - ytChatCache[k].fetchedAt >= 30 * 60 * 1000) delete ytChatCache[k];
    }
    const rem = Object.keys(ytChatCache);
    if (rem.length > 40) {
      rem.sort((a, b) => (ytChatCache[a].fetchedAt || 0) - (ytChatCache[b].fetchedAt || 0))
        .slice(0, rem.length - 40).forEach(k => delete ytChatCache[k]);
    }
  }
  const res = await fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=en', {
    headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' },
    signal: AbortSignal.timeout(15000)
  });
  const html = await res.text();
  // Too many requests: YouTube bounces to google.com/sorry. Report it and
  // never cache it (a cached miss kept chat replay dead for 30 minutes).
  if (res.status === 429 || /google\.com\/sorry/.test(res.url || '')) return { rateLimited: true };
  const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || null;
  const ctx = ytExtractJson(html, '"INNERTUBE_CONTEXT"');
  let continuation = null;
  // Replay continuation can appear as a reloadContinuationData on the chat bar.
  const m1 = html.match(/"liveChatRenderer":\{[\s\S]{0,4000}?"reloadContinuationData":\{"continuation":"([^"]+)"/);
  if (m1) continuation = m1[1];
  if (!continuation) {
    const m2 = html.match(/"conversationBar":[\s\S]{0,6000}?"continuation":"([^"]+)"/);
    if (m2) continuation = m2[1];
  }
  if (!continuation) {
    // Fallback: any replay continuation token on the page.
    const m3 = html.match(/"replayContinuationData":\{"continuation":"([^"]+)"/);
    if (m3) continuation = m3[1];
  }
  const out = { continuation, apiKey, context: ctx, fetchedAt: Date.now(), len: html.length };
  if (apiKey && ctx) ytChatCache[videoId] = out;
  return out;
}

function ytParseReplayActions(json) {
  const out = [];
  try {
    const actions = (json && json.continuationContents && json.continuationContents.liveChatContinuation &&
      json.continuationContents.liveChatContinuation.actions) || [];
    actions.forEach(a => {
      const replay = (a && a.replayChatItemAction) || {};
      // Video position comes from videoOffsetTimeMsec - timestampUsec is the
      // original wall-clock time and is useless for replay sync.
      const off = Number(replay.videoOffsetTimeMsec);
      const t = isFinite(off) && off >= 0 ? Math.round(off / 1000) : 0;
      const items = replay.actions || [];
      items.forEach(it => {
        const add = it && it.addChatItemAction;
        const item = add && add.item;
        const r = item && (item.liveChatTextMessageRenderer || item.liveChatPaidMessageRenderer);
        if (!r) return;
        const text = ((r.message && r.message.runs) || []).map(x => {
          if (x.text) return x.text;
          if (x.emoji && x.emoji.shortcuts) return x.emoji.shortcuts[0] || '';
          if (x.emoji && x.emoji.emojiId) return '{emoji:' + x.emoji.emojiId + '}';
          return '';
        }).join('');
        const badges = ((r.authorBadges && r.authorBadges.length ? r.authorBadges : (r.authorBadges || [])) || [])
          .map(b => b && b.liveChatAuthorBadgeRenderer)
          .filter(Boolean)
          .map(b => {
            const img = b.customThumbnail && b.customThumbnail.thumbnails && b.customThumbnail.thumbnails[0] && b.customThumbnail.thumbnails[0].url;
            if (img) return { img, name: b.tooltip || 'badge' };
            return { pill: String(b.tooltip || b.icon && b.icon.iconType || 'badge').slice(0, 12).toUpperCase(), name: b.tooltip || 'badge' };
          });
        const ts = Number(r.timestampUsec || 0);
        out.push({
          id: r.id || (ts + '|' + text.slice(0, 40)),
          t,
          user: (r.authorName && r.authorName.simpleText) || '',
          badges,
          text: String(text).slice(0, 500)
        });
      });
    });
  } catch (_) {}
  return out;
}

// Open a user-clicked chat link in the system browser.
ipcMain.handle('open-external', async (_e, url) => {
  try {
    const u = String(url || '');
    if (!/^https?:\/\//i.test(u)) return { ok: false };
    await shell.openExternal(u);
    return { ok: true };
  } catch (_) {
    return { ok: false };
  }
});

// Public post previews shared by every Deck chat/comment surface.
const chatLinkPreviews = require('./main-modules/link-previews').create({ userAgent: YT_UA });
ipcMain.handle('link-preview', (_e, url) => chatLinkPreviews.preview(url));

ipcMain.handle('yt-vod-chat', async (_e, videoId) => {
  try {
    const vid = String(videoId || '').trim();
    if (!/^[A-Za-z0-9_-]{6,}$/.test(vid)) return { ok: false, error: 'bad video id' };
    const w = await ytWatchData(vid);
    if (w.rateLimited) return { ok: false, error: 'rate-limited', rateLimited: true };
    if (!w.apiKey || !w.context) return { ok: false, error: 'page data missing' };
    if (!w.continuation) return { ok: false, error: 'this video has no chat replay' };
    const body = {
      context: w.context,
      continuation: w.continuation
    };
    const ctrl = new AbortController();
    const t = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 15000);
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/live_chat/get_live_chat_replay?key=' + encodeURIComponent(w.apiKey) + '&prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        signal: ctrl.signal,
        body: JSON.stringify(body)
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (_) {}
      if (!json) return { ok: false, error: 'bad replay response' };
      let next = null;
      try {
        const c = json.continuationContents && json.continuationContents.liveChatContinuation && json.continuationContents.liveChatContinuation.continuations;
        if (c && c[0]) next = (c[0].liveChatReplayContinuationData && c[0].liveChatReplayContinuationData.continuation) || (c[0].replayContinuationData && c[0].replayContinuationData.continuation) || (c[0].invalidationContinuationData && c[0].invalidationContinuationData.continuation) || null;
      } catch (_) {}
      return { ok: true, msgs: ytParseReplayActions(json), continuation: next };
    } finally {
      clearTimeout(t);
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// Page through a known replay continuation (used to jump near the playhead).
ipcMain.handle('yt-vod-chat-page', async (_e, payload) => {
  try {
    const vid = String((payload && payload.videoId) || '');
    const cont = String((payload && payload.continuation) || '');
    if (!vid || !cont) return { ok: false, error: 'bad request' };
    const w = await ytWatchData(vid);
    if (w.rateLimited) return { ok: false, error: 'rate-limited', rateLimited: true };
    if (!w.apiKey || !w.context) return { ok: false, error: 'page data missing' };
    const res = await fetch('https://www.youtube.com/youtubei/v1/live_chat/get_live_chat_replay?key=' + encodeURIComponent(w.apiKey) + '&prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA },
      body: JSON.stringify({ context: w.context, continuation: cont }),
      signal: AbortSignal.timeout(15000)
    });
    const json = await res.json().catch(() => null);
    if (!json) return { ok: false, error: 'bad response' };
    let next = null;
    try {
      const c = json.continuationContents && json.continuationContents.liveChatContinuation && json.continuationContents.liveChatContinuation.continuations;
      if (c && c[0]) next = (c[0].liveChatReplayContinuationData && c[0].liveChatReplayContinuationData.continuation) || (c[0].replayContinuationData && c[0].replayContinuationData.continuation) || (c[0].invalidationContinuationData && c[0].invalidationContinuationData.continuation) || null;
    } catch (_) {}
    return { ok: true, msgs: ytParseReplayActions(json), continuation: next };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// Chat replay positioned at a playhead time (YouTube VODs). YouTube's replay
// continuation accepts the player offset, so one request lands near any
// position - no walking the whole chat from the start. `continuation` (the
// `next` of an earlier answer) gives the following page.
ipcMain.handle('yt-replay-at', async (_e, p) => {
  try {
    p = p || {};
    const vid = String(p.videoId || '');
    if (!/^[A-Za-z0-9_-]{6,}$/.test(vid)) return { ok: false, error: 'bad video id' };
    const w = await ytWatchData(vid);
    if (w.rateLimited) return { ok: false, error: 'rate-limited', rateLimited: true };
    if (!w.apiKey || !w.context) return { ok: false, error: 'page data missing' };
    const cont = String(p.continuation || w.continuation || '');
    if (!cont) return { ok: false, error: 'this video has no chat replay' };
    const body = { context: w.context, continuation: cont };
    if (!p.continuation && isFinite(+p.offsetMs)) body.currentPlayerState = { playerOffsetMs: String(Math.max(0, Math.round(+p.offsetMs))) };
    const ctrl = new AbortController();
    const t = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 15000);
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/live_chat/get_live_chat_replay?key=' + encodeURIComponent(w.apiKey) + '&prettyPrint=false', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        signal: ctrl.signal, body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => null);
      const lc = json && json.continuationContents && json.continuationContents.liveChatContinuation;
      if (!lc) return { ok: false, error: 'this video has no chat replay' };
      let next = null;
      (lc.continuations || []).forEach((c) => { if (c && c.liveChatReplayContinuationData) next = c.liveChatReplayContinuationData.continuation; });
      return { ok: true, msgs: ytParseReplayActions(json), next };
    } finally { clearTimeout(t); }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// ——— YouTube channel avatar (key-free) ———
// Reads the channel page's own avatar thumbnail so profile icons work without
// a Data API key.
ipcMain.handle('yt-channel-avatar', async (_e, target) => {
  try {
    const t = String(target || '').trim();
    if (!t) return { ok: false, error: 'no target' };
    let url;
    if (/^UC[A-Za-z0-9_-]{10,}$/.test(t)) url = await ytHandles.channelBase(t);
    else url = 'https://www.youtube.com/' + (t.charAt(0) === '@' ? t : '@' + t);
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 12000);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Accept: 'text/html'
        }
      });
      const html = await res.text();
      let img = (html.match(/"avatar":\{"thumbnails":\[\{"url":"([^"]+)"/) || [])[1] || null;
      if (!img) img = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || null;
      if (img && /default-user/.test(img)) img = null;
      if (img) img = img.replace(/=s\d+(-c-k-c0x00ffffff-no-rj)?$/, '=s88-c-k-c0x00ffffff-no-rj');
      return { ok: !!img, url: img, status: res.status };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

require('./main-modules/session-state').create({ app, ipcMain, getMain: () => mainWindow, isUIURL: uiOrigin.isUIURL });
ipcMain.handle('get-settings', (_evt) => (isTrustedDeckEvent(_evt) ? { ...settings } : {}));ipcMain.handle('set-settings', (_evt, partial) => {
  if (!isTrustedDeckEvent(_evt)) return { ...settings };
  sharedWork.clear();
  if (!partial || typeof partial !== 'object' || Array.isArray(partial)) return { ...settings };
  const next = { ...settings, ...partial };
  // Old renderers send only notificationPlacement. Map it onto the two
  // independent channels; new renderers send the booleans directly.
  if ('notificationPlacement' in partial && !('notifyDeck' in partial) && !('notifySystem' in partial)) {
    next.notifySystem = partial.notificationPlacement === 'system';
    next.notifyDeck = !next.notifySystem;
  }
  next.notifyDeck = next.notifyDeck !== false;
  next.notifySystem = next.notifySystem === true;
  next.notifPosition = deckNotifPosition(next.notifPosition);
  if (next.notifyDeck && !next.notifySystem) next.notificationPlacement = 'app';
  else if (!next.notifyDeck && next.notifySystem) next.notificationPlacement = 'system';
  saveSettings(next);
  settings = next;
  try {
    if (next.restApi === false) {
      if (global.__deckRest && typeof global.__deckRest.close === 'function') global.__deckRest.close();
      global.__deckRest = { port: 0, on: false, pushState: () => {}, sendCmd: () => ({ ok: false }), close: () => {} };
      global.__deckRestStarted = false;
    } else if (!global.__deckRest || !global.__deckRest.on) {
      global.__deckRestStarted = false;
      startRestApiOnce();
    }
  } catch (_) {}
  applyLoginItem();
  for (const settingsWindow of BrowserWindow.getAllWindows()) if (!settingsWindow.isDestroyed() && uiOrigin.isUIURL(settingsWindow.webContents.getURL())) settingsWindow.webContents.send('settings-changed', settings);
  for (const displayWindow of BrowserWindow.getAllWindows()) if (!displayWindow.isDestroyed()) displayWindow.webContents.send('display-settings-changed', require('./renderer/shared/date-time').options({dateFormat:settings.dateFormat,timeFormat:settings.timeFormat,dateLocale:settings.dateLocale,dateTimeZone:settings.dateTimeZone}));
  return { ...settings };
});
ipcMain.handle('get-display-settings',()=>require('./renderer/shared/date-time').options({dateFormat:settings.dateFormat,timeFormat:settings.timeFormat,dateLocale:settings.dateLocale,dateTimeZone:settings.dateTimeZone}));

ipcMain.handle('set-progress', (_evt, value) => {
  if (!mainWindow || typeof value !== 'number') return false;
  mainWindow.setProgressBar(value);
  return true;
});

ipcMain.handle('set-overlay-icon', (_evt, dataUrl, description) => {
  if (!mainWindow || process.platform !== 'win32') return false;
  try {
    if (!dataUrl) { mainWindow.setOverlayIcon(null, ''); return true; }
    mainWindow.setOverlayIcon(nativeImage.createFromDataURL(dataUrl), description || '');
    return true;
  } catch (e) { return false; }
});

ipcMain.handle('open-chat-window', async (_evt, payload) => {
  if (!isTrustedDeckEvent(_evt)) return false;
  const appIcon = loadAppIcon();
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.focus();
    if (payload && payload.html) {
      try {
        await chatWindow.webContents.executeJavaScript(
          `document.open();document.write(${JSON.stringify(payload.html)});document.close();`
        );
      } catch (e) {}
    }
    return true;
  }
  chatWindow = new BrowserWindow({
    width: 420, height: 720, minWidth: 280, minHeight: 360,
    backgroundColor: '#0b0d11', title: 'Deck Chat',
    icon: appIcon.isEmpty() ? undefined : appIcon, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  // The chat's own "Sign in" links must open in this window's session (a denied
  // popup makes the platform's sign-in button look broken).
  try {
    chatWindow.webContents.setWindowOpenHandler(({ url }) => {
      const u = String(url || '');
      if (isChatSignInUrl(u)) {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, title: 'Sign in', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } } };
      }
      if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) {
        try { shell.openExternal(u).catch(() => {}); } catch (_) {}
      }
      return { action: 'deny' };
    });
    chatWindow.webContents.on('will-navigate', (ev, url) => {
      const u = String(url || '');
      if (/^data:text\/html/i.test(u) || isChatSignInUrl(u)) return;
      ev.preventDefault();
      if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) {
        try { shell.openExternal(u).catch(() => {}); } catch (_) {}
      }
    });
  } catch (_) {}
  const html = (payload && payload.html) ? payload.html :
    '<!DOCTYPE html><html><body style="margin:0;background:#0b0d11;color:#8b93a1;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif">No chat</body></html>';
  deckTrackChildWindow(chatWindow);
  chatWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  chatWindow.on('closed', () => { chatWindow = null; });
  return true;
});

ipcMain.handle('close-chat-window', () => {
  if (chatWindow && !chatWindow.isDestroyed()) { chatWindow.close(); chatWindow = null; }
  return true;
});

ipcMain.handle('oauth-redirect-urls', () => ({
  twitch: `http://localhost:${serverPort || 19234}/oauth/twitch/callback`,
  youtube: `http://localhost:${serverPort || 19234}/oauth/youtube/callback`,
  spotify: `http://127.0.0.1:${serverPort || 19234}/oauth/spotify/callback`,
  kick: `http://127.0.0.1:${serverPort || 19234}/oauth/kick/callback`,
  port: serverPort || 19234
}));

ipcMain.handle('oauth-status', () => ({
  twitch: !!(tokens.twitch && tokens.twitch.access_token),
  youtube: !!(tokens.youtube && tokens.youtube.access_token),
  spotify: !!(tokens.spotify && tokens.spotify.access_token),
  kick: !!(tokens.kick && tokens.kick.access_token)
}));

ipcMain.handle('oauth-twitch-start', async () => {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const cid = deckCred('twitchClientId');
  if (!cid) {
    return { ok: false, error: 'Set Twitch Client-ID in Settings first (or embed one in the app build).' };
  }
  // Device Code Grant — no redirect URL required (works when Twitch demands HTTPS redirects)
  try {
    const body = new URLSearchParams({
      client_id: cid,
      scopes: 'user:read:follows user:write:chat user:manage:follows channel:read:predictions channel:read:polls channel:read:hype_train moderator:manage:banned_users moderator:manage:chat_settings moderator:manage:chat_messages moderator:manage:warnings'
    });
    const res = await fetch('https://id.twitch.tv/oauth2/device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    const json = await res.json();
    if (!res.ok) {
      return { ok: false, error: json.message || JSON.stringify(json) };
    }
    oauthPending.twitch = {
      device_code: json.device_code,
      interval: (json.interval || 5) * 1000,
      expires_at: Date.now() + (json.expires_in || 1800) * 1000
    };
    // Open verification page for the user
    if (json.verification_uri) {
      await shell.openExternal(json.verification_uri);
    }
    return {
      ok: true,
      device: true,
      user_code: json.user_code,
      verification_uri: json.verification_uri,
      message: 'Enter code ' + json.user_code + ' at the page that opened (or twitch.tv/activate), then return here.'
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('oauth-twitch-poll', async () => {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const pending = oauthPending.twitch;
  if (!pending || !pending.device_code) {
    return { ok: false, error: 'No pending Twitch device login — click Connect Twitch first.' };
  }
  if (pending.expires_at && Date.now() > pending.expires_at) {
    oauthPending.twitch = null;
    return { ok: false, error: 'Device code expired — click Connect Twitch again.' };
  }
  try {
    const body = new URLSearchParams({
      client_id: String(settings.twitchClientId).trim(),
      device_code: pending.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
    });
    if (settings.twitchClientSecret) body.set('client_secret', settings.twitchClientSecret);
    const res = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    const json = await res.json();
    if (json.access_token) {
      tokens.twitch = {
        access_token: json.access_token,
        refresh_token: json.refresh_token,
        expires_at: Date.now() + (json.expires_in || 3600) * 1000,
        obtained_at: Date.now()
      };
      saveTokens(tokens);
      oauthPending.twitch = null;
      if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'twitch', connected: true });
      return { ok: true, connected: true, message: 'Twitch connected.' };
    }
    // pending states
    if (json.message === 'authorization_pending' || json.status === 'pending') {
      return { ok: true, pending: true, message: 'Waiting for you to approve in the browser…' };
    }
    if (json.message === 'slow_down') {
      return { ok: true, pending: true, message: 'Slow down — still waiting for approval…' };
    }
    return { ok: false, error: json.message || JSON.stringify(json) };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('oauth-youtube-start', async () => {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const cid = deckCred('youtubeClientId');
  if (!cid) {
    return { ok: false, error: 'Set YouTube OAuth Client-ID in Settings first (Google Cloud OAuth client, type Desktop or Web with loopback) — or embed one in the app build.' };
  }
  const { verifier, challenge } = pkcePair();
  const state = crypto.randomBytes(24).toString('hex');
  const redirectUri = `http://localhost:${serverPort}/oauth/youtube/callback`;
  oauthPending.youtube = { verifier, redirectUri, state };
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', cid);
  auth.searchParams.set('redirect_uri', redirectUri);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl');
  auth.searchParams.set('access_type', 'offline');
  auth.searchParams.set('prompt', 'consent');
  auth.searchParams.set('state', state);
  auth.searchParams.set('code_challenge', challenge);
  auth.searchParams.set('code_challenge_method', 'S256');
  await shell.openExternal(auth.toString());
  return { ok: true, message: 'Browser opened — approve YouTube access, then return to Deck.' };
});

ipcMain.handle('oauth-twitch-disconnect', () => {
  tokens.twitch = null;
  saveTokens(tokens);
  if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'twitch', connected: false });
  return { ok: true };
});

ipcMain.handle('oauth-youtube-disconnect', () => {
  tokens.youtube = null;
  saveTokens(tokens);
  if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'youtube', connected: false });
  return { ok: true };
});

const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-read-private'
].join(' ');

ipcMain.handle('oauth-spotify-start', async () => {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const cid = deckCred('spotifyClientId');
  if (!cid) {
    return { ok: false, error: 'Set Spotify Client-ID in Settings first (Spotify Developer Dashboard app) — or embed one in the app build.' };
  }
  // Spotify Client-IDs are 32 hex chars. Anything else (secret pasted by
  // mistake, truncated copy) gets a flat "Invalid client_id" page from
  // Spotify — catch it here with an actionable message instead.
  if (!/^[0-9a-f]{32}$/i.test(cid)) {
    return { ok: false, error: 'That Spotify Client-ID looks wrong (expect 32 hex characters). Open developer.spotify.com → your app → Settings, copy the Client ID — not the secret.' };
  }
  const { verifier, challenge } = pkcePair();
  const state = crypto.randomBytes(24).toString('hex');
  const redirectUri = `http://127.0.0.1:${serverPort}/oauth/spotify/callback`;
  oauthPending.spotify = { verifier, redirectUri, state };
  const auth = new URL('https://accounts.spotify.com/authorize');
  auth.searchParams.set('client_id', cid);   // settings value or the built-in one
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('redirect_uri', redirectUri);
  auth.searchParams.set('scope', SPOTIFY_SCOPES);
  auth.searchParams.set('state', state);
  auth.searchParams.set('code_challenge_method', 'S256');
  auth.searchParams.set('code_challenge', challenge);
  await shell.openExternal(auth.toString());
  return { ok: true, message: 'Browser opened — approve Spotify access, then return to Deck.' };
});

ipcMain.handle('oauth-spotify-disconnect', () => {
  tokens.spotify = null;
  saveTokens(tokens);
  if (mainWindow) mainWindow.webContents.send('oauth-update', { provider: 'spotify', connected: false });
  return { ok: true };
});

const KICK_SCOPES = 'user:read channel:read chat:write';
const KICK_MOD_SCOPES = 'user:read channel:read chat:write moderation:ban';

ipcMain.handle('oauth-kick-start', async (_e, opts) => {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const cid = deckCred('kickClientId');
  if (!cid) {
    return { ok: false, error: 'Set Kick Client ID in Settings first (Kick Developer App — kick.com/settings/developer) — or embed one in the app build.' };
  }
  const { verifier, challenge } = pkcePair();
  const state = crypto.randomBytes(24).toString('hex');
  const redirectUri = `http://127.0.0.1:${serverPort}/oauth/kick/callback`;
  oauthPending.kick = { verifier, redirectUri, state };
  const auth = new URL('https://id.kick.com/oauth/authorize');
  auth.searchParams.set('client_id', cid);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('redirect_uri', redirectUri);
  const wantMod = !!(opts && opts.mod) || !!settings.kickModScope;
  auth.searchParams.set('scope', wantMod ? KICK_MOD_SCOPES : KICK_SCOPES);
  auth.searchParams.set('state', state);
  auth.searchParams.set('code_challenge', challenge);
  auth.searchParams.set('code_challenge_method', 'S256');
  await shell.openExternal(auth.toString());
  return { ok: true, message: 'Browser opened — approve Kick access, then return to Deck.' };
});

ipcMain.handle('oauth-kick-disconnect', async () => {
  try {
    const tok = tokens.kick && (tokens.kick.refresh_token || tokens.kick.access_token);
    if (tok) {
      const hint = tokens.kick.refresh_token ? 'refresh_token' : 'access_token';
      await fetch('https://id.kick.com/oauth/revoke?token=' + encodeURIComponent(tok) + '&token_hint_type=' + hint, {
        method: 'POST',
        signal: AbortSignal.timeout(5000)
      }).catch(() => {});
    }
  } catch (_) {}
  tokens.kick = null;
  saveTokens(tokens);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('oauth-update', { provider: 'kick', connected: false });
  return { ok: true };
});

// Generic Spotify Web API proxy with auto-refresh (keeps tokens in main).
ipcMain.handle('spotify-api', async (_evt, method, apiPath, payload) => {
  try {
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/v1/')) {
      return { ok: false, error: 'API path must start with /v1/' };
    }
    const access = await refreshSpotifyToken();
    if (!access) return { ok: false, error: 'Connect Spotify first (Settings → Connect Spotify)' };
    const m = String(method || 'GET').toUpperCase();
    const doCall = async (token) => {
      const opts = {
        method: m,
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }
      };
      if (payload !== undefined && payload !== null && m !== 'GET' && m !== 'HEAD') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(payload);
      }
      const res = await fetch('https://api.spotify.com' + apiPath, opts);
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
      return { status: res.status, ok: res.ok, data };
    };
    let out = await doCall(access);
    if (out.status === 401 && tokens.spotify && tokens.spotify.refresh_token) {
      // Force a refresh and retry once.
      tokens.spotify.expires_at = 0;
      saveTokens(tokens);
      const access2 = await refreshSpotifyToken();
      if (access2 && access2 !== access) out = await doCall(access2);
    }
    return out;
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
});

// Import fetches must never hang the renderer: 20s abort on every call.
async function deckImportFetch(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 20000);
  try {
    return await fetch(url, { ...(opts || {}), signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}
ipcMain.handle('import-twitch-follows', async (_event, options) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, error: 'Twitch Client-ID required in Settings' };
    const access = await refreshTwitchToken();
    if (!access) return { ok: false, error: 'Connect Twitch first (Settings → Connect Twitch)' };

    const headers = {
      'Client-ID': clientId,
      Authorization: 'Bearer ' + access,
      Accept: 'application/json'
    };

    // Get user id
    const meRes = await deckImportFetch('https://api.twitch.tv/helix/users', { headers });
    const meJson = await meRes.json();
    if (!meRes.ok || !meJson.data || !meJson.data[0]) {
      return {
        ok: false,
        error: 'Could not read Twitch user (' + (meJson.message || meRes.status) + '). Reconnect Twitch and ensure scope user:read:follows.'
      };
    }
    const userId = meJson.data[0].id;
    const follows = [];
    let cursor = null;
    do {
      let url = 'https://api.twitch.tv/helix/channels/followed?user_id=' + encodeURIComponent(userId) + '&first=100';
      if (cursor) url += '&after=' + encodeURIComponent(cursor);
      const res = await deckImportFetch(url, { headers });
      const json = await res.json();
      if (!res.ok) {
        return {
          ok: false,
          error: (json.message || json.error || 'follows request failed') +
            (res.status === 401 || res.status === 403
              ? ' — reconnect Twitch; app needs user:read:follows scope'
              : '')
        };
      }
      (json.data || []).forEach(ch => {
        const login = ch.broadcaster_login || ch.broadcaster_name;
        if (!login) return;
        follows.push({
          url: 'https://www.twitch.tv/' + login,
          label: 'twitch.tv/' + login,
          kind: 'twitch',
          login
        });
      });
      cursor = json.pagination && json.pagination.cursor;
    } while (cursor && follows.length < (options?.all ? 10000 : 500));
    return { ok: true, follows, count: follows.length, complete:!cursor };
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort/i.test(msg)) return { ok: false, error: 'Twitch timed out — check connection and retry' };
    return { ok: false, error: msg };
  }
});

// Live streams of the channels this Twitch account follows (Browse live →
// "Followed / subscribed only"). Same login and scope as importing follows.
ipcMain.handle('twitch-followed-live', async () => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, needLogin: true, error: 'Twitch Client-ID required in Settings' };
    const access = await refreshTwitchToken();
    if (!access) return { ok: false, needLogin: true, error: 'Connect Twitch to see the live channels you follow' };
    const headers = { 'Client-ID': clientId, Authorization: 'Bearer ' + access, Accept: 'application/json' };
    const meRes = await deckImportFetch('https://api.twitch.tv/helix/users', { headers });
    const meJson = await meRes.json();
    const userId = meJson && meJson.data && meJson.data[0] && meJson.data[0].id;
    if (!meRes.ok || !userId) return { ok: false, needLogin: meRes.status === 401, error: 'Could not read your Twitch account — reconnect Twitch' };
    const streams = [];
    let cursor = null;
    do {
      const res = await deckImportFetch('https://api.twitch.tv/helix/streams/followed?user_id=' + encodeURIComponent(userId) + '&first=100' + (cursor ? '&after=' + encodeURIComponent(cursor) : ''), { headers });
      const json = await res.json();
      if (!res.ok) return { ok: false, needLogin: res.status === 401 || res.status === 403, error: (json.message || 'followed streams request failed') + (res.status === 401 || res.status === 403 ? ' — reconnect Twitch (needs user:read:follows)' : '') };
      (json.data || []).forEach(s => {
        const login = s.user_login;
        if (!login) return;
        streams.push({ url: 'https://www.twitch.tv/' + login, login, name: s.user_name || login, title: s.title || '', viewers: s.viewer_count || 0, game: s.game_name || '', live: true,
          thumb: String(s.thumbnail_url || '').replace('{width}', '440').replace('{height}', '248') });
      });
      cursor = json.pagination && json.pagination.cursor;
    } while (cursor && streams.length < 1000);
    return { ok: true, streams };
  } catch (e) {
    const msg = String((e && e.message) || e);
    return { ok: false, error: /abort/i.test(msg) ? 'Twitch timed out — check connection and retry' : msg };
  }
});

ipcMain.handle('import-youtube-subs', async (_event, options) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const access = await refreshYouTubeToken();
    if (!access) return { ok: false, error: 'Connect YouTube first (Settings → Connect YouTube)' };

    const channels = [];
    let pageToken = '';
    do {
      let url = 'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=50';
      if (pageToken) url += '&pageToken=' + encodeURIComponent(pageToken);
      const res = await deckImportFetch(url, {
        headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' }
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = (json.error && json.error.message) || 'subs request failed';
        return {
          ok: false,
          error: msg + (res.status === 401 || res.status === 403
            ? ' — reconnect YouTube; ensure scope youtube.readonly and add yourself as Test user'
            : '')
        };
      }
      (json.items || []).forEach(item => {
        const sn = item.snippet || {};
        const chId = sn.resourceId && sn.resourceId.channelId;
        const title = sn.title || chId;
        if (chId) {
          channels.push({
            url: 'https://www.youtube.com/channel/' + chId,
            label: 'YouTube · ' + title,
            kind: 'youtube-channel',
            channelId: chId
          });
        }
      });
      pageToken = json.nextPageToken || '';
    } while (pageToken && channels.length < (options?.all ? 10000 : 500));
    return { ok: true, channels, count: channels.length, complete:!pageToken };
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort/i.test(msg)) return { ok: false, error: 'YouTube timed out — check connection and retry' };
    return { ok: false, error: msg };
  }
});

// Crash logging and process-level uncaughtException/unhandledRejection handlers
// are registered once above (non-blocking — no synchronous modal ErrorBox).

// Single instance: second launch focuses us and forwards any URLs instead of
// opening a duplicate window (which also fights over the user-data lock).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // Synchronous exit: app.quit() before ready doesn't reliably terminate
  // (ready handlers still run, so a duplicate boots a full second window on
  // the same profile and wedges past any timeout). The duplicate owns no
  // windows or state; the primary forwards URLs via second-instance.
  process.exit(0);
} else {
  app.on('second-instance', (_e, argv) => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        places.focus('main');
        const urls = collectLaunchUrls(argv);
        urls.forEach((u, k) => setTimeout(() => {
          try { mainWindow.webContents.send('open-live-url', { url: u }); } catch (_) {}
        }, 400 + k * 400));
        const cli = collectCliCmd(argv);
        if (cli) setTimeout(() => sendCliCmd(cli), 600 + urls.length * 400);
      }
      // A second launch can arrive before the first window has finished loading.
      forwardLaunchFiles(collectLaunchFiles(argv));
    } catch (_) {}
  });
  // deck:// links: deck://open?url=<encoded>  (registered for packaged builds)
  try {
    if (!TORRENT_EDITION && require('./main-modules/os-integrations').canRegister(app, process.execPath)) app.setAsDefaultProtocolClient('deck');
  } catch (_) {}
  app.on('open-url', (e, url) => {
    try {
      e.preventDefault();
      const u = normalizeLaunchUrl(url);
      if (u && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.webContents.send('open-live-url', { url: u });
      } else if (u) {
        pendingLaunchUrls.push(u);
      }
    } catch (_) {}
  });
}

const pendingLaunchUrls = [];
const pendingLaunchFiles = [];
const launchFileWaiters = new WeakSet();
// File associations (.mp4/.m3u8/.deckpl …): media files open as file:// URLs,
// .deckpl playlist files are forwarded with their content for the renderer.
const DECK_MEDIA_EXTS = ['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.wmv', '.flv', '.ts', '.m2ts', '.mts', '.mpg', '.mpeg', '.vob', '.3gp', '.ogv', '.mp3', '.m4a', '.m4b', '.aac', '.ac3', '.dts', '.flac', '.ogg', '.opus', '.wav', '.wma', '.mka', '.m3u8', '.mpd'];
function deckFileUrl(p) { try { return require('url').pathToFileURL(p).href; } catch (_) { return 'file:///' + String(p).replace(/\\/g, '/'); } }
function collectLaunchFiles(argv) {
  const out = [];
  try {
    (argv || []).forEach(a => {
      const s = String(a || '');
      if (!s || /^-/.test(s) || /^(https?|deck):\/\//i.test(s)) return;
      const p = s.replace(/^["'](.*)["']$/, '$1');
      const low = p.toLowerCase();
      try {
        if (low.endsWith('.deckpl')) { if (fs.existsSync(p)) out.push({ kind: 'playlist', path: p, content: fs.readFileSync(p, 'utf8') }); return; }
        if (DECK_MEDIA_EXTS.some(e => low.endsWith(e)) && fs.existsSync(p) && fs.statSync(p).isFile()) out.push({ kind: 'media', path: p, url: deckFileUrl(p) });
      } catch (_) {}
    });
  } catch (_) {}
  return out;
}
function forwardLaunchFiles(files) {
  try {
    pendingLaunchFiles.push(...files);
    if (!mainWindow || mainWindow.isDestroyed() || !pendingLaunchFiles.length) return;
    const contents = mainWindow.webContents;
    if (contents.isLoadingMainFrame() || !contents.getURL().startsWith(uiOrigin.ORIGIN + '/')) {
      if (!launchFileWaiters.has(contents)) {
        launchFileWaiters.add(contents);
        // did-finish-load can fire while Electron still reports loading. Wait
        // for loading to stop before flushing, including during UI reloads.
        contents.once('did-stop-loading', () => { launchFileWaiters.delete(contents); forwardLaunchFiles([]); });
      }
      return;
    }
    files = pendingLaunchFiles.splice(0);
    const send = (channel, payload, retry, delay) => setTimeout(() => {
      try {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        if (mainWindow.webContents.isLoadingMainFrame()) { forwardLaunchFiles(retry); return; }
        mainWindow.webContents.send(channel, payload);
      } catch (_) {}
    }, delay);
    // Several files opened together from Explorer: play the first, queue the rest.
    const local = files.filter(f => f.kind === 'media' && f.path && !/\.(m3u8|mpd)$/i.test(f.path));
    if (local.length > 1) {
      send('open-local-files', { paths: local.map(f => f.path) }, local, 400);
      files = files.filter(f => local.indexOf(f) < 0);
    }
    files.forEach((f, k) => {
      if (f.kind === 'playlist') send('open-playlist-file', { content: String(f.content || '').slice(0, 200000), name: path.basename(f.path) }, [f], 400 + k * 400);
      else send('open-live-url', { url: f.url }, [f], 400 + k * 400);
    });
  } catch (_) {}
}
function normalizeLaunchUrl(raw) {
  try {
    const s = String(raw || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^deck:\/\//i.test(s)) {
      const inner = s.replace(/^deck:\/\//i, '');
      // deck://settings/<field> deep links: the renderer opens Settings there.
      if (/^settings\b/i.test(inner)) return 'deck://' + inner;
      const m = inner.match(/[?&]url=([^&]+)/);
      const cand = m ? decodeURIComponent(m[1]) : inner;
      if (/^https?:\/\//i.test(cand)) return cand;
    }
  } catch (_) {}
  return null;
}
function collectLaunchUrls(argv) {
  const out = [];
  try {
    (argv || []).forEach(a => {
      const u = normalizeLaunchUrl(a);
      if (u && !out.includes(u)) out.push(u);
    });
  } catch (_) {}
  return out;
}
// CLI automation flags: --play <url> [--slot N] [--mute|--unmute] [--pause]
// --record <minutes> [--queue <url> ...]. Forwarded to the main window as one
// deck-remote-cmd {type:'cli'}. Unknown --flags are ignored (Electron owns some).
function collectCliCmd(argv) {
  const cmd = {};
  try {
    const args = argv || [];
    for (let k = 0; k < args.length; k++) {
      const a = String(args[k] || '');
      if (a === '--play' && args[k + 1]) { cmd.play = String(args[++k]).trim(); }
      else if (a === '--slot' && args[k + 1]) { const n = parseInt(args[++k], 10); if (isFinite(n)) cmd.slot = Math.max(1, Math.min(16, n)) - 1; }
      else if (a === '--mute') cmd.mute = true;
      else if (a === '--unmute') cmd.mute = false;
      else if (a === '--pause') cmd.pause = true;
      else if (a === '--record' && args[k + 1]) { const m = parseFloat(args[++k]); if (isFinite(m) && m > 0) cmd.recordMin = Math.min(480, m); }
      else if (a === '--queue' && args[k + 1]) { (cmd.queue = cmd.queue || []).push(String(args[++k]).trim()); }
    }
  } catch (_) {}
  return (cmd.play || cmd.pause || cmd.mute !== undefined || cmd.recordMin || (cmd.queue && cmd.queue.length)) ? cmd : null;
}
function sendCliCmd(cmd) {
  try {
    if (!cmd || !mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('deck-remote-cmd', Object.assign({ type: 'cli' }, cmd));
  } catch (_) {}
}
// Local automation API (REST + events) on 127.0.0.1. Started once the main
// window exists; the token lives in <profile>/deck-rest-token.
function startRestApiOnce() {
  try {
    if (global.__deckRestStarted) return;
    global.__deckRestStarted = true;
    const rest = require('./main-modules/rest-api');
    rest.start({
      app,
      getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
      restOn: () => { try { return (settings && settings.restApi) !== false; } catch (_) { return true; } },
      log: () => {}
    }).then((info) => { global.__deckRest = info; }).catch(() => {});
    if (!global.__deckRestPushHooked) {
      global.__deckRestPushHooked = true;
      ipcMain.on('deck-rest-push', (_e, snap) => { try { if (!isTrustedDeckEvent(_e)) return; if (global.__deckRest) global.__deckRest.pushState(snap); } catch (_) {} });
    }
  } catch (_) {}
}

const _createWindow = createWindow;
createWindow = async function () {
  await _createWindow();
  // Flush URLs / files from this launch (CLI args / protocol / open-file) once the UI is up.
  try {
    const urls = collectLaunchUrls(process.argv).concat(pendingLaunchUrls.splice(0));
    urls.forEach((u, k) => setTimeout(() => {
      try {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('open-live-url', { url: u });
      } catch (_) {}
    }, 2500 + k * 800));
    forwardLaunchFiles(collectLaunchFiles(process.argv));
    const cli = collectCliCmd(process.argv);
    if (cli) setTimeout(() => sendCliCmd(cli), 3200 + urls.length * 800);
    startRestApiOnce();
  } catch (_) {}
};
// macOS document-open (double-click an associated file while running or not).
try {
  app.on('open-file', (e, p) => {
    try {
      e.preventDefault();
      const files = collectLaunchFiles([p]);
      if (!files.length) return;
      if (mainWindow && !mainWindow.isDestroyed()) forwardLaunchFiles(files);
      else pendingLaunchFiles.push.apply(pendingLaunchFiles, files);
    } catch (_) {}
  });
} catch (_) {}

app.whenReady().then(createWindow);
// Portable builds never run the installer, so Windows has no Start Menu
// shortcut — and without one, toast action buttons (Watch/Queue) silently
// do nothing. Create it once (never overwrite an existing shortcut, which
// may belong to an installed copy).
try {
  app.whenReady().then(() => {
    try {
      if (process.platform !== 'win32') return;
      if (!require('./main-modules/os-integrations').canRegister(app, process.execPath)) return;
      const { shell } = require('electron');
      const exe = process.execPath || '';
      // Legacy unsuffixed names and the architecture-suffixed release names.
      if (!/deck(?:-(?:standard|torrents))?(?:-(?:x64|arm64))?\.exe$/i.test(exe)) return;
      const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', TORRENT_EDITION ? 'Deck Torrents.lnk' : 'Deck.lnk');
      let cur = null;
      try { cur = shell.readShortcutLink(link); } catch (_) {}
      // The taskbar draws Deck's button from this shortcut (matched by the
      // AppUserModelID). A shortcut to an exe that is gone (rebuilt / moved
      // copy) or one without an explicit icon shows a blank page tile, so
      // repair those; a healthy one (maybe an installed copy's) stays.
      if (cur && cur.target && fs.existsSync(cur.target)) {
        const repair = {};
        if (!cur.icon) Object.assign(repair, { icon: cur.target, iconIndex: 0 });
        if (cur.cwd && !fs.existsSync(cur.cwd)) repair.cwd = path.dirname(cur.target);
        if (Object.keys(repair).length) { try { shell.writeShortcutLink(link, 'update', repair); } catch (_) {} }
        return;
      }
      shell.writeShortcutLink(link, cur ? 'replace' : 'create', { target: exe, cwd: path.dirname(exe), icon: exe, iconIndex: 0, appUserModelId: TORRENT_EDITION ? 'app.deck.player.torrents' : 'app.deck.player', description: TORRENT_EDITION ? 'Deck Torrents' : 'Deck' });
    } catch (_) {}
  });
} catch (_) {}
// OS lock / suspend: tell the renderer so it can pause VODs (Bluetooth setting reuses the same path).
try {
  app.whenReady().then(() => {
    try {
      const { powerMonitor } = require('electron');
      const tell = () => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-os-lock', { at: Date.now() }); } catch (_) {} };
      powerMonitor.on('lock-screen', tell);
      powerMonitor.on('suspend', tell);
    } catch (_) {}
  });
} catch (_) {}

app.on('window-all-closed', () => {
  if (localServer) localServer.close();
  if (tray) { tray.destroy(); tray = null; }
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => { app.isQuitting = true; });
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
  else if (mainWindow) places.focus('main');
});

// ═══════════════════════════════════════════════════════════════════════════
// Feature pack v25 (main process)
// Global hotkeys · window bounds/snap · second window (video wall + control
// deck) · embed URL probe for the renderer health watchdog.
// ═══════════════════════════════════════════════════════════════════════════

// ——— Global hotkeys (work while the app is unfocused, e.g. gaming) ———
let registeredHotkeys = [];
function applyGlobalHotkeys(list) {
  const report = [];
  try { globalShortcut.unregisterAll(); } catch (_) {}
  registeredHotkeys = [];
  (Array.isArray(list) ? list : []).forEach(h => {
    if (!h || !h.accelerator || !h.id) return;
    let ok = false;
    try {
      ok = globalShortcut.register(String(h.accelerator), () => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('global-hotkey', { id: String(h.id), accelerator: String(h.accelerator) });
          }
        } catch (_) {}
      });
    } catch (_) { ok = false; }
    if (ok) registeredHotkeys.push({ id: String(h.id), accelerator: String(h.accelerator) });
    report.push({ id: String(h.id), accelerator: String(h.accelerator), ok: !!ok });
  });
  return report;
}

ipcMain.handle('set-global-hotkeys', (_e, list) => ({ ok: true, results: applyGlobalHotkeys(list) }));
ipcMain.handle('get-global-hotkeys', () => ({ ok: true, keys: registeredHotkeys.slice() }));

// ——— Window bounds: remember per preset + snap to screen halves ———
// workAreaFor(win): defined once, further down (display under the window's centre).

ipcMain.handle('get-window-bounds', () => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const b = mainWindow.getBounds();
    return { x: b.x, y: b.y, width: b.width, height: b.height, maximized: mainWindow.isMaximized() };
  } catch (_) { return null; }
});

ipcMain.handle('set-window-bounds', (_e, bounds) => {
  try {
    if (!mainWindow || mainWindow.isDestroyed() || !bounds) return { ok: false };
    const wasVisible = mainWindow.isVisible();
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    const w = Math.max(480, Math.round(Number(bounds.width) || 1280));
    const h = Math.max(320, Math.round(Number(bounds.height) || 900));
    const x = Number.isFinite(bounds.x) ? Math.round(bounds.x) : mainWindow.getBounds().x;
    const y = Number.isFinite(bounds.y) ? Math.round(bounds.y) : mainWindow.getBounds().y;
    const fitted = places.fit({ b: { x, y, width: w, height: h } });
    if (!fitted) return { ok: false, error: 'No valid window position on a connected display' };
    mainWindow.setBounds({ x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height });
    if (bounds.maximized) { try { mainWindow.maximize(); } catch (_) {} }
    if (!wasVisible) mainWindow.hide();
    return { ok: true, bounds: { ...mainWindow.getBounds(), maximized: mainWindow.isMaximized() } };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});

ipcMain.handle('snap-window', (_e, mode) => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    const wasMini = isMini;
    if (wasMini) {
      // Leave mini-player sizing before snapping, otherwise 480×300 sticks.
      // Also drop mini's forced topmost — restore the pin's own state.
      mainWindow.setMinimumSize(480, 320);
      isMini = false;
      try { mainWindow.setAlwaysOnTop(pinOnTop); } catch (_) {}
    }
    const a = workAreaFor(mainWindow);
    const half = { w: Math.floor(a.width / 2), h: Math.floor(a.height / 2) };
    // setBounds is ignored on a maximized window — match the OS (Win+Left
    // un-maximizes first) so snap works from any state.
    try { if (mainWindow.isMaximized()) mainWindow.unmaximize(); } catch (_) {}
    let b = null;
    switch (String(mode || '')) {
      case 'left': b = { x: a.x, y: a.y, width: half.w, height: a.height }; break;
      case 'right': b = { x: a.x + half.w, y: a.y, width: a.width - half.w, height: a.height }; break;
      case 'top-left': b = { x: a.x, y: a.y, width: half.w, height: half.h }; break;
      case 'top-right': b = { x: a.x + half.w, y: a.y, width: a.width - half.w, height: half.h }; break;
      case 'bottom-left': b = { x: a.x, y: a.y + half.h, width: half.w, height: a.height - half.h }; break;
      case 'bottom-right': b = { x: a.x + half.w, y: a.y + half.h, width: a.width - half.w, height: a.height - half.h }; break;
      case 'center': b = { x: a.x + Math.floor(a.width * 0.1), y: a.y + Math.floor(a.height * 0.1), width: Math.floor(a.width * 0.8), height: Math.floor(a.height * 0.8) }; break;
      case 'maximize': mainWindow.maximize(); return { ok: true, mode: 'maximize', wasMini };
      case 'restore':
        if (normalBounds) mainWindow.setBounds(normalBounds);
        else mainWindow.setBounds({ x: a.x, y: a.y, width: a.width, height: a.height });
        places.recover('main');
        return { ok: true, mode: 'restore', wasMini };
      default: return { ok: false, error: 'unknown snap mode' };
    }
    if (b) mainWindow.setBounds(b);
    return { ok: true, mode: String(mode), bounds: mainWindow.getBounds(), wasMini };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});

// ——— Embed URL probe (used by the slot health watchdog for 404/403 embeds) ———
ipcMain.handle('probe-url', async (_e, url) => {
  if (!isTrustedDeckEvent(_e)) return { ok: false, error: 'Deck window required' };
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { ok: false, error: 'bad url' };
  let parsed;
  try { parsed = new URL(url); } catch (_) { return { ok: false, error: 'bad url' }; }
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 8000);
  try {
    // Kick's API WAF blocks Chrome UAs from non-browser stacks — probe it
    // with the same neutral UA the app's API calls use.
    const ua = /kick\.com\/api\//i.test(url)
      ? 'DeckPlayer/1.0'
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
    let res;
    try {
      ({ res } = await safePublicFetch(parsed.href, { method: 'GET', signal: ctrl.signal, headers: { 'User-Agent': ua } }));
    } catch (e) {
      if (e && (e.message === 'blocked private host' || e.message === 'redirect blocked')) return { ok: false, error: 'blocked private host' };
      if (e && e.message === 'too many redirects') return { ok: false, error: 'too many redirects' };
      throw e;
    }
    let body = '';
    try {
      const MAX = 64 * 1024;
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        while (total < MAX) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Buffer.from(value));
          total += value.byteLength;
        }
        try { await reader.cancel(); } catch (_) {}
        body = Buffer.concat(chunks).toString('utf8').slice(0, 4000);
      } else {
        body = (await res.text()).slice(0, 4000);
      }
    } catch (_) {}
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, error: String((e && e.message) || e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
});

// ——— Kick VOD resolver: /videos/<uuid> has no public API mapping, so load
// the watch page once in a hidden window and capture its master playlist.
let kickResolveChain = Promise.resolve();
ipcMain.handle('resolve-kick-vod', (_e, pageUrl) => {
  const job = kickResolveChain.then(() => kickResolveVodOnce(pageUrl));
  kickResolveChain = job.catch(() => null).then(() => null);
  return job;
});

function kickResolveVodOnce(pageUrl) {
  return new Promise((resolve) => {
    let done = false;
    let win = null;
    let sesh = null;
    const filt = { urls: ['*://*.cloudfront.net/*m3u8*', '*://stream.kick.com/*m3u8*', '*://*.kick.com/*m3u8*', '*://*.live-video.net/*m3u8*'] };
    const finish = (out) => {
      if (done) return;
      done = true;
      try { clearTimeout(timer); } catch (_) {}
      try { if (sesh) sesh.webRequest.onCompleted(filt, null); } catch (_) {}
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (_) {}
      resolve(out && typeof out === 'object' ? out : { ok: false, error: 'resolve failed' });
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'Kick page took too long to resolve.' }), 35000);
    try {
      if (typeof pageUrl !== 'string' || !/^https:\/\/(www\.)?kick\.com\//i.test(pageUrl)) {
        finish({ ok: false, error: 'bad url' });
        return;
      }
      const { session: sess } = require('electron');
      sesh = sess.fromPartition('persist:kick-resolve');
      sesh.webRequest.onCompleted(filt, async (details) => {
        if (done) return;
        try {
          const url = details && details.url;
          const code = details && details.statusCode;
          if ((/\/v1\/master\//i.test(url) || /\/master\.m3u8/i.test(url) || /\/ivs\/v1\/.*\.m3u8/i.test(url)) && /\.m3u8/i.test(url) && code === 200) {
            let finalUrl = pageUrl;
            try { if (win && !win.isDestroyed()) finalUrl = win.webContents.getURL(); } catch (_) {}
            finish({ ok: true, hls: url, finalUrl: String(finalUrl || pageUrl) });
          }
        } catch (_) {}
      });
      win = new BrowserWindow({
        show: false, width: 1280, height: 800, autoHideMenuBar: true,
        backgroundColor: '#000000',
        webPreferences: {
          contextIsolation: true, nodeIntegration: false, sandbox: true,
          partition: 'persist:kick-resolve', backgroundThrottling: false
        }
      });
      try { win.webContents.setAudioMuted(true); } catch (_) {}
      try { win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); } catch (_) {}
      win.webContents.on('did-fail-load', (_ev, code, _desc, _u, isMainFrame) => {
        if (!isMainFrame || code === -3) return;
        finish({ ok: false, error: 'Kick page failed to load (' + code + ').' });
      });
      win.loadURL(pageUrl).catch(() => {});
    } catch (e) {
      finish({ ok: false, error: String((e && e.message) || e).slice(0, 120) });
    }
  });
}

// ——— Second window: video wall (slots on monitor 2) or control deck (remote) ———
let deckWindow = null;
let deckWindowMode = null;

function deckWindowTarget(mode) {
  return `${uiOrigin.ORIGIN}/?deckwindow=${encodeURIComponent(mode)}`;
}

ipcMain.handle('open-deck-window', (_e, payload) => {
  try {
    const mode = (payload && payload.mode) === 'wall' ? 'wall' : 'control';
    if (deckWindow && !deckWindow.isDestroyed()) {
      if (deckWindowMode === mode) { deckWindow.focus(); return { ok: true, reused: true, mode }; }
      try { deckWindow.close(); } catch (_) {}
      deckWindow = null;
    }
    deckWindowMode = mode;
    const appIcon = loadAppIcon();
    const opts = {
      autoHideMenuBar: true,
      backgroundColor: '#0c0e12',
      title: mode === 'wall' ? 'Deck — Video wall' : 'Deck — Control deck',
      icon: appIcon.isEmpty() ? undefined : appIcon,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: true,
        v8CacheOptions: 'bypassHeatCheck',
        preload: path.join(__dirname, 'preload.js')
      }
    };
    const savedPlace = places.get(mode);
    const fitted = places.fit(savedPlace);
    if (mode === 'wall') {
      // Prefer a non-primary display so the wall lands on the second monitor.
      let area = null;
      try {
        const all = screen.getAllDisplays();
        const primary = screen.getPrimaryDisplay();
        const other = all.find(d => d.id !== primary.id);
        if (other) area = other.workArea;
      } catch (_) {}
      if (!area) area = workAreaFor(mainWindow);
      // Where the wall was last time (monitor included) wins over the default.
      deckWindow = new BrowserWindow(Object.assign({}, opts, fitted ? {
        x: fitted.x, y: fitted.y, width: Math.max(640, fitted.width), height: Math.max(360, fitted.height)
      } : {
        x: area.x, y: area.y,
        width: Math.max(640, Math.round(area.width)),
        height: Math.max(360, Math.round(area.height))
      }));
      if (!fitted || (savedPlace && savedPlace.max)) { try { deckWindow.maximize(); } catch (_) {} }
    } else {
      deckWindow = new BrowserWindow(Object.assign({}, opts, { width: 420, height: 820, minWidth: 320, minHeight: 420 }, fitted ? { x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height } : {}));
    }
    if (savedPlace && savedPlace.top) { try { deckWindow.setAlwaysOnTop(true, 'floating'); } catch (_) {} }
    places.track(mode, deckWindow, { kind: mode });
    deckWindow.loadURL(deckWindowTarget(mode));
    deckTrackChildWindow(deckWindow);
    try {
      deckWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      deckWindow.webContents.on('will-navigate', (e, url) => {
        if (url && !uiOrigin.isUIURL(url)) e.preventDefault();
      });
    } catch (_) {}
    const thisDeckWindow = deckWindow;
    deckWindow.on('closed', () => {
      if (deckWindow !== thisDeckWindow) return; // replaced by a newer wall/control window
      deckWindow = null;
      deckWindowMode = null;
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-window-closed', {}); } catch (_) {}
    });
    return {
      ok: true,
      mode,
      display: mode === 'wall' ? 'secondary-if-available' : 'primary'
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

ipcMain.handle('close-deck-window', () => {
  try { if (deckWindow && !deckWindow.isDestroyed()) deckWindow.close(); } catch (_) {}
  deckWindow = null;
  deckWindowMode = null;
  return { ok: true };
});

ipcMain.handle('get-deck-window', () => ({
  ok: true,
  open: !!(deckWindow && !deckWindow.isDestroyed()),
  mode: deckWindowMode
}));

// ——— Panel windows: detachable VOD browser / related / history / playlists /
// queue / library. Same renderer, ?deckwindow=panel&panel=<id>; slot actions
// are bridged back to the main window through the remote-cmd channel, so a
// panel works fully from any display. Native OS windows drag across screens;
// move-window-display jumps one to the next display programmatically. ———
const panelWindows = new Map(); // panel id -> BrowserWindow
const DECK_PANELS = {
  xfeed: { title: 'Deck — X feed', w: 520, h: 800, minW: 320, minH: 420 },
  vod: { title: 'Deck — VOD browser', w: 980, h: 720, minW: 560, minH: 480 },
  related: { title: 'Deck — Up next', w: 560, h: 720, minW: 340, minH: 420 },
  history: { title: 'Deck — History & stats', w: 820, h: 700, minW: 480, minH: 420 },
  aiusage: { title: 'Deck — AI usage & statistics', w: 1180, h: 820, minW: 480, minH: 420 },
  playlists: { title: 'Deck — Playlists', w: 760, h: 660, minW: 440, minH: 400 },
  queue: { title: 'Deck — Media queue', w: 560, h: 700, minW: 340, minH: 420 },
  library: { title: 'Deck — Library', w: 760, h: 760, minW: 420, minH: 440 },
  transcript: { title: 'Deck — Transcript', w: 620, h: 700, minW: 380, minH: 420 },
  airecap: { title: 'Deck — AI recap', w: 620, h: 700, minW: 380, minH: 420 },
  mem: { title: 'Deck — Memory usage', w: 780, h: 860, minW: 440, minH: 480 }
};
const PANEL_BOUNDS_PATH = path.join(app.getPath('userData'), 'deck-panel-bounds.json');
function loadPanelBounds() {
  try {
    if (fs.existsSync(PANEL_BOUNDS_PATH)) return JSON.parse(fs.readFileSync(PANEL_BOUNDS_PATH, 'utf8')) || {};
  } catch (_) {}
  return {};
}
function savePanelBounds(all) {
  try { fs.writeFileSync(PANEL_BOUNDS_PATH, JSON.stringify(all, null, 2), 'utf8'); } catch (_) {}
}
function rememberPanelBounds(panel, win) {
  try {
    let t = null;
    const save = () => {
      try {
        if (!win || win.isDestroyed() || win.isMinimized()) return;
        const b = typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : win.getBounds();
        const all = loadPanelBounds();
        all[panel] = { x: b.x, y: b.y, width: b.width, height: b.height };
        savePanelBounds(all);
      } catch (_) {}
    };
    const deb = () => { try { clearTimeout(t); } catch (_) {} t = setTimeout(save, 600); };
    win.on('move', deb);
    win.on('resize', deb);
    win.once('closed', () => { try { clearTimeout(t); } catch (_) {} });
  } catch (_) {}
}
function panelWindowTarget(panel, params) {
  let q = `${uiOrigin.ORIGIN}/?deckwindow=panel&panel=${encodeURIComponent(panel)}`;
  try {
    if (params && params.slot !== undefined && params.slot !== null) q += `&slot=${encodeURIComponent(params.slot)}`;
    if (params && params.url) q += `&url=${encodeURIComponent(String(params.url).slice(0, 500))}`;
    if (params && params.channel) q += `&channel=${encodeURIComponent(String(params.channel).slice(0, 120))}`;
    if (params && params.platform) q += `&platform=${encodeURIComponent(String(params.platform).slice(0, 24))}`;
    if (params && params.search) q += `&search=${encodeURIComponent(String(params.search).slice(0, 120))}`;
  } catch (_) {}
  return q;
}
function workAreaFor(win) {
  try {
    if (win && !win.isDestroyed()) {
      const b = win.getBounds();
      const cx = b.x + Math.round(b.width / 2), cy = b.y + Math.round(b.height / 2);
      const all = screen.getAllDisplays();
      for (const d of all) {
        const w = d.workArea;
        if (cx >= w.x && cx < w.x + w.width && cy >= w.y && cy < w.y + w.height) return w;
      }
    }
  } catch (_) {}
  try { return screen.getPrimaryDisplay().workArea; } catch (_) {}
  return { x: 60, y: 60, width: 1280, height: 800 };
}

ipcMain.handle('open-panel-window', (_e, payload) => {
  try {
    const panel = String((payload && payload.panel) || '').toLowerCase();
    if (panel === 'chapters') return chapterWindow.open();
    if (panel === 'playqueue') return playQueueWindow.open();
    if (panel === 'torrents') return torrentBrowser ? torrentBrowser.open() : { ok: false, error: 'Torrent Browser is available in Deck Torrents.' };
    const def = DECK_PANELS[panel];
    if (!def) return { ok: false, error: 'Unknown panel: ' + panel };
    const existing = panelWindows.get(panel);
    if (existing && !existing.isDestroyed()) {
      try {
        existing.loadURL(panelWindowTarget(panel, payload));
        existing.show();
        existing.focus();
      } catch (_) {}
      return { ok: true, reused: true, panel };
    }
    const appIcon = loadAppIcon();
    const saved = loadPanelBounds()[panel] || {};
    const area = workAreaFor(mainWindow);
    const w = Math.max(def.minW, Math.min(saved.width || def.w, area.width));
    const h = Math.max(def.minH, Math.min(saved.height || def.h, area.height));
    let x = isFinite(saved.x) ? saved.x : area.x + Math.round((area.width - w) / 2);
    let y = isFinite(saved.y) ? saved.y : area.y + Math.round((area.height - h) / 2);
    let pw = w, ph = h;
    const placed = places.fit(places.get('panel:' + panel) || (isFinite(saved.x) ? { b: { x: saved.x, y: saved.y, width: w, height: h } } : null));
    if (placed) { x = placed.x; y = placed.y; pw = Math.max(def.minW, placed.width); ph = Math.max(def.minH, placed.height); }
    const win = new BrowserWindow({
      x, y, width: pw, height: ph, minWidth: def.minW, minHeight: def.minH,
      title: def.title,
      backgroundColor: '#0c0e12',
      autoHideMenuBar: true,
      // Deck panels use the same themed in-app titlebar as the main window.
      frame: false,
      icon: appIcon.isEmpty() ? undefined : appIcon,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: true,
        v8CacheOptions: 'bypassHeatCheck',
        preload: path.join(__dirname, 'preload.js')
      }
    });
    panelWindows.set(panel, win);
    rememberPanelBounds(panel, win);
    deckTrackChildWindow(win);
    const restoreTop = !!places.get('panel:' + panel)?.top;
    places.track('panel:' + panel, win, { kind: 'panel', payload: { url: payload && payload.url, channel: payload && payload.channel, platform: payload && payload.platform, search: payload && payload.search, slot: payload && payload.slot } });
    if (restoreTop) places.setTop('panel:' + panel, true);
    win.loadURL(panelWindowTarget(panel, payload));
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (e, url) => {
        if (url && !uiOrigin.isUIURL(url)) e.preventDefault();
      });
    } catch (_) {}
    win.on('closed', () => { if (panelWindows.get(panel) === win) panelWindows.delete(panel); });
    return { ok: true, panel };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});

ipcMain.handle('close-panel-window', (_e, panel) => {
  try {
    if (panel === 'chapters') return chapterWindow.close();
    if (panel === 'playqueue') return playQueueWindow.close();
    if (panel) {
      const w = panelWindows.get(String(panel));
      if (w && !w.isDestroyed()) w.close();
      panelWindows.delete(String(panel));
    } else {
      chapterWindow.close();
      playQueueWindow.close();
      panelWindows.forEach((w) => { try { if (w && !w.isDestroyed()) w.close(); } catch (_) {} });
      panelWindows.clear();
    }
    return { ok: true };
  } catch (_) {
    return { ok: false };
  }
});

ipcMain.handle('list-panel-windows', () => {
  const out = [];
  try {
    const chapter = chapterWindow.status(); if (chapter.open) out.push({ panel: 'chapters', bounds: chapter.bounds });
    const pq = playQueueWindow.status(); if (pq.open) out.push({ panel: 'playqueue', bounds: pq.bounds });
    panelWindows.forEach((w, panel) => {
      if (w && !w.isDestroyed()) {
        let bounds = null;
        try { bounds = w.getBounds(); } catch (_) {}
        out.push({ panel, bounds, focused: (() => { try { return w.isFocused(); } catch (_) { return false; } })() });
      }
    });
  } catch (_) {}
  return { ok: true, panels: out };
});

ipcMain.handle('panel-window-top', (_e, panel, on) => {
  try {
    if (panel === 'chapters') return places.setTop('panel:chapters', on);
    if (panel === 'playqueue') return places.setTop('panel:playqueue', on);
    const w = panelWindows.get(String(panel));
    if (!w || w.isDestroyed()) return { ok: false, error: 'panel not open' };
    return places.setTop('panel:' + String(panel), on);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// Move any Deck window to the next display (same size, centered work area).
// Native dragging already crosses screens; this is the one-click / hotkey path.
ipcMain.handle('move-window-display', (_e, target) => {
  try { return places.moveToDisplay(String(target || 'main')); }
  catch (e) { return {ok:false,error:String(e?.message||e).slice(0,160)}; }
});
// Main window broadcasts its slot/layout state → relay to the second window
// and every open panel window (related panels follow the active slot).
ipcMain.on('deck-state', (_e, state) => {
  if (!isTrustedDeckEvent(_e)) return;
  try {
    if (deckWindow && !deckWindow.isDestroyed()) deckWindow.webContents.send('deck-wall-state', state);
  } catch (_) {}
  try {
    panelWindows.forEach((w) => {
      if (w && !w.isDestroyed()) w.webContents.send('deck-wall-state', state);
    });
  } catch (_) {}
});
// Second window sends a command → execute it in the main window renderer.
ipcMain.on('remote-cmd', (_e, cmd) => {
  if (!isTrustedDeckEvent(_e)) return;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-remote-cmd', cmd);
  } catch (_) {}
});
// ——— Shared theme hub: Settings (main window) is the single source of truth.
// The main window broadcasts the RESOLVED theme ({ theme, light, accent }); it
// is relayed live to every secondary window. Same-origin default-session
// windows (second window, panels, Torrent Browser) also share localStorage,
// but PiP (persist:spotify partition) and third-party windows can only follow
// through this hub. ———
let deckThemeState = null;
const deckThemeBg = t => t && t.palette && t.palette.bg || ((t && t.light) ? '#f4f2ec' : '#12151a');
function deckPushTheme() {
  const t = deckThemeState;
  if (!t) return;
  try { if (deckWindow && !deckWindow.isDestroyed()) deckWindow.webContents.send('deck-theme-apply', t); } catch (_) {}
  try {
    panelWindows.forEach((w, key) => {
      if (key === 'torrents') return; // Torrent Browser follows via torrent-update.
      if (w && !w.isDestroyed()) w.webContents.send('deck-theme-apply', t);
    });
  } catch (_) {}
  try { pipWindows.forEach((w) => { if (w && !w.isDestroyed()) w.webContents.send('deck-theme-apply', t); }); } catch (_) {}
  try { if (torrentBrowser && torrentBrowser.pushTheme) torrentBrowser.pushTheme(t); } catch (_) {}
  // Chrome-level only for third-party content: window background, not theming.
  try { require('./main-modules/chat-popout').applyTheme(deckThemeBg(t)); } catch (_) {}
  try { if (chatWindow && !chatWindow.isDestroyed()) chatWindow.setBackgroundColor(deckThemeBg(t)); } catch (_) {}
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(deckThemeBg(t)); } catch (_) {}
  try {
    const bootFile = path.join(app.getPath('userData'), 'deck-theme-boot.json');
    fs.writeFileSync(bootFile + '.tmp', JSON.stringify({ theme: t.theme || 'default', light: !!t.light, bg: deckThemeBg(t) }));
    fs.renameSync(bootFile + '.tmp', bootFile);
  } catch (_) {}
}
ipcMain.handle('deck-theme-broadcast', (_e, t) => {
  try {
    if (!t || typeof t !== 'object') return { ok: false, error: 'bad theme' };
    const name = String(t.theme || 'default').slice(0, 60);
    deckThemeState = { theme: /^[a-z0-9-]+$/i.test(name) ? name : 'default', light: !!t.light, accent: String(t.accent || '').slice(0, 32) };
    if (t.palette && typeof t.palette === 'object') {
      const palette = {};
      for (const key of ['bg', 'bgRaised', 'bgInset', 'line', 'text', 'textDim', 'textFaint', 'tally', 'focus', 'focusInk', 'tallyInk', 'good', 'info', 'danger', 'warning', 'onAccent', 'onTally']) {
        const value = t.palette[key];
        if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) palette[key] = value;
      }
      deckThemeState.palette = palette;
    }
  } catch (_) { return { ok: false }; }
  deckPushTheme();
  return { ok: true };
});
ipcMain.handle('deck-theme-current', () => ({ ok: true, theme: deckThemeState }));

app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch (_) {}
  try { pipWindows.forEach(w => { if (w && !w.isDestroyed()) w.close(); }); } catch (_) {}
  try { if (deckWindow && !deckWindow.isDestroyed()) deckWindow.close(); } catch (_) {}
  try { panelWindows.forEach(w => { if (w && !w.isDestroyed()) w.close(); }); } catch (_) {}
});

const torrentBrowser = TORRENT_EDITION ? require('./main-modules/torrent-browser').create({
  electron: require('electron'), places, origin: uiOrigin.ORIGIN, getMain: () => mainWindow,
  trackChild: deckTrackChildWindow, icon: loadAppIcon, rootDir: __dirname,
  desktopNotify: (payload, onClick) => deckShowNotification(payload, [], onClick, () => {}),
  onWindow: win => { if (win) panelWindows.set('torrents', win); else panelWindows.delete('torrents'); },
  // Idle again: back to the live-channel tooltip rather than a bare 'Deck'.
  trayTip: tip => { try { tray.setToolTip(tip === 'Deck' && trayLiveCount > 0 ? 'Deck — ' + trayLiveCount + ' live' : tip); } catch (_) {} }
}) : null;
ipcMain.handle('deck-features', () => ({ ok: true, edition: DECK_EDITION, torrents: TORRENT_EDITION }));
// QA launches set DECK_SKIP_UPDATE=1; a tour test can still opt in with DECK_QA_TOUR=1.
ipcMain.on('deck-qa-run', (e) => { e.returnValue = isTrustedDeckEvent(e) && (process.env.DECK_QA === '1' || (process.env.DECK_SKIP_UPDATE === '1' && process.env.DECK_QA_TOUR !== '1')); });
ipcMain.handle('open-torrent-browser', () => torrentBrowser ? torrentBrowser.open() : { ok: false, error: 'Use Deck Torrents to open Torrent Browser.' });
ipcMain.handle('torrent-stream-coverage', (event, url) => {
  if (!uiOrigin.isUIURL(event.senderFrame?.url) || event.senderFrame !== event.sender.mainFrame) return {ok:false,error:'Deck window required'};
  return torrentBrowser ? torrentBrowser.streamCoverage(String(url || '')) : {ok:false,error:'Torrent streaming is available in Deck Torrents'};
});
const torrentOwners=new Set();
ipcMain.handle('torrent-stream-use',async(event,p={})=>{if(!uiOrigin.isUIURL(event.senderFrame?.url)||event.senderFrame!==event.sender.mainFrame||!Number.isInteger(p.slot)||p.slot<0||p.slot>=32)return {ok:false,error:'Deck slot required'};if(!torrentBrowser)return {ok:false};if(!torrentOwners.has(event.sender.id)){torrentOwners.add(event.sender.id);event.sender.once('destroyed',()=>{torrentBrowser.streamRelease(event.sender.id+':');torrentOwners.delete(event.sender.id);});}try{return await torrentBrowser.streamUse(event.sender.id+':'+p.slot,String(p.url||''));}catch(error){return {ok:false,error:String(error.message||error).slice(0,180)};}});


const nativeConfigFile=()=>require('path').join(app.getPath('userData'),'deck-native-engine.json');
function nativeConfig(){try{return JSON.parse(require('fs').readFileSync(nativeConfigFile(),'utf8'));}catch(_){return {};}}
const nativeOwners=new Map(),nativeEngine=require('./main-modules/native-engine').create({config:nativeConfig,silent:app.commandLine.hasSwitch('mute-audio'),onState:(owner,data)=>{const sender=nativeOwners.get(owner);if(sender&&!sender.isDestroyed())sender.send('native-engine-state',data);}});
const nativeWindows=new Set();
ipcMain.handle('native-engine',async(event,p={})=>{
  if(!uiOrigin.isUIURL(event.senderFrame?.url)||event.senderFrame!==event.sender.mainFrame)return {ok:false,error:'Deck window required'};
  try{
    if(p.action==='config')return {ok:true,path:nativeConfig().path||'',engine:'mpv',window:'Separate or slot-docked native player window; controlled from Deck'};
    if(p.action==='choose'){const result=await require('electron').dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:'Choose installed mpv.exe',properties:['openFile'],filters:[{name:'mpv',extensions:['exe']}]});if(result.canceled)return {ok:true,cancelled:true};const file=result.filePaths[0];if(require('path').basename(file).toLowerCase()!=='mpv.exe')throw Error('Choose mpv.exe.');await new Promise((resolve,reject)=>require('child_process').execFile(file,['--version'],{windowsHide:true,timeout:5000,maxBuffer:1024*1024},(error,stdout)=>error||!/^mpv\s/im.test(stdout)?reject(Error('The selected program did not identify itself as mpv.')):resolve()));require('fs').writeFileSync(nativeConfigFile()+'.tmp',JSON.stringify({path:file}));require('fs').renameSync(nativeConfigFile()+'.tmp',nativeConfigFile());return {ok:true,path:file};}
    if(!Number.isInteger(p.slot)||p.slot<0||p.slot>=32)throw Error('Choose a valid slot');const owner=event.sender.id+':'+p.slot;
    const toScreenGeom = (rect) => {
      if (!rect || typeof rect !== 'object') return typeof rect === 'string' ? rect : null;
      const w = BrowserWindow.fromWebContents(event.sender);
      if (!w || w.isDestroyed()) return null;
      const cb = w.getContentBounds(), z = event.sender.getZoomFactor() || 1;
      const gw = Math.max(160, Math.round((Number(rect.width) || 640) * z));
      const gh = Math.max(90, Math.round((Number(rect.height) || 360) * z));
      const gx = Math.round(cb.x + (Number(rect.x) || 0) * z);
      const gy = Math.round(cb.y + (Number(rect.y) || 0) * z);
      return `${gw}x${gh}${gx >= 0 ? '+' + gx : gx}${gy >= 0 ? '+' + gy : gy}`;
    };
    if(p.action==='start'){
      nativeOwners.set(owner,event.sender);
      if(!nativeWindows.has(event.sender.id)){nativeWindows.add(event.sender.id);event.sender.once('destroyed',()=>{nativeEngine.stopPrefix(event.sender.id+':');nativeWindows.delete(event.sender.id);for(const key of nativeOwners.keys())if(key.startsWith(event.sender.id+':'))nativeOwners.delete(key);});}
      const opts = { ...(p.options || {}) };
      if (opts.rect) opts.geometry = toScreenGeom(opts.rect);
      return await nativeEngine.start(owner,p.slot,String(p.url||''),opts);
    }
    const val = (p.action === 'geometry' && p.value && typeof p.value === 'object') ? toScreenGeom(p.value) : p.value;
    return await nativeEngine.control(owner,p.session,p.action,val);
  }catch(error){return {ok:false,error:String(error.message||error).slice(0,240)};}
});
let nativeQuitReady=false,nativeQuitting=false;app.on('before-quit',event=>{if(nativeQuitReady)return;event.preventDefault();if(nativeQuitting)return;nativeQuitting=true;Promise.race([Promise.all([nativeEngine.close(),torrentBrowser?.prepareQuit()]),new Promise(resolve=>setTimeout(resolve,5000))]).finally(()=>{nativeQuitReady=true;app.quit();});});

