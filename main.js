const { app, BrowserWindow, Menu, ipcMain, Tray, nativeImage, shell, session, Notification, globalShortcut, screen, powerSaveBlocker } = require('electron');
// Handlers by channel, so windows that were open at the last quit can be
// reopened through the same code paths as a click (window-places).
const DECK_HANDLERS = {};
{ const __h = ipcMain.handle.bind(ipcMain); ipcMain.handle = (ch, fn) => { DECK_HANDLERS[ch] = fn; return __h(ch, fn); }; }
const places = require('./main-modules/window-places').create({ app, screen, ipcMain });
const streamHeaders = require('./main-modules/stream-headers');
const mediaSources = require('./main-modules/media-sources');
const playable = require('./main-modules/playable');
// Mitigate disk_cache invalid size noise
// Parts the memory panel can turn off (read before the app is ready).
const memPrefs = require('./main-modules/mem-monitor').readPrefs(app);
try {
  app.commandLine.appendSwitch('disable-features', ['DiskCacheLimit'].concat(memPrefs.noSpare ? ['SpareRendererForSitePerProcess'] : []).join(','));
} catch (_) {}
// Taskbar grouping + Windows toast notifications
try { if (process.platform === 'win32') app.setAppUserModelId('app.deck.player'); } catch (_) {}
// Let embedded players (Spotify/Twitch/etc.) start audio on a real click
// without an extra prior gesture inside each guest.
try {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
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
// Plain Chrome UA for Spotify surfaces: Electron-branded agents get degraded
// (preview-only) playback even on Premium accounts.
const SPOTIFY_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const DEFAULT_SETTINGS = {
  startMinimized: false,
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
  youtubeApiKey: '',
  youtubeClientId: '',
  youtubeClientSecret: '',
  notifyLive: true,
  chatReadOnly: false,
  libraryCollapsed: false,
  spotifyClientId: '',
  spotifyClientSecret: '',
  speedYoutube: 1,
  speedLocal: 1,
  seekSeconds: 10,
  seekBackSeconds: 10,
  seekFwdSeconds: 10,
  mediaSaveDir: '',
  // Ask where to save each screenshot / recording (Windows Save dialog).
  askSaveLocation: true
};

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
  spotifyClientSecret: ''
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

function loadSettings() {
  let s;
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      s = { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8')) };
    } else {
      s = { ...DEFAULT_SETTINGS };
    }
  } catch (e) {
    s = { ...DEFAULT_SETTINGS };
  }
  // Built-in owner credentials fill blanks so users just click Connect.
  try {
    ['twitchClientId', 'twitchClientSecret', 'youtubeApiKey', 'youtubeClientId', 'youtubeClientSecret', 'spotifyClientId', 'spotifyClientSecret'].forEach(k => {
      if (!String(s[k] || '').trim() && BUILTIN_CREDENTIALS && String(BUILTIN_CREDENTIALS[k] || '').trim()) {
        s[k] = String(BUILTIN_CREDENTIALS[k]).trim();
      }
    });
  } catch (e) {}
  return s;
}
function saveSettings(s) {
  try { fs.writeFileSync(SETTINGS_PATH, JSON.stringify(s, null, 2), 'utf8'); } catch (e) {}
}

function loadTokens() {
  try {
    if (fs.existsSync(TOKENS_PATH)) return JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
  } catch (e) {}
  return { twitch: null, youtube: null };
}
function saveTokens(t) {
  try { fs.writeFileSync(TOKENS_PATH, JSON.stringify(t, null, 2), 'utf8'); } catch (e) {}
}

let settings = loadSettings();
let tokens = loadTokens();
let mainWindow;
let chatWindow = null;
let localServer;
let tray = null;
let isMini = false;
let pinOnTop = false;
let normalBounds = null;
let serverPort = 0;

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
  spotify: null
};

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function pkcePair() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function loadAppIcon() {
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
        if (!img.isEmpty()) return img;
      }
    } catch (e) {}
    try {
      if (fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) return img;
      }
    } catch (e) {}
  }
  return nativeImage.createEmpty();
}

// ——— YouTube live-check helpers (module scope: used by yt-video-live AND
// yt-channel-live handlers, which live in different scopes) ———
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

function startLocalServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');

        // ——— OAuth callbacks ———
        if (u.pathname === '/oauth/twitch/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.twitch;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (err || !code || !pending) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">Twitch auth failed or cancelled. You can close this window.</body></html>');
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
            const tokenJson = await tokenRes.json();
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
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e) + '</body></html>');
          }
          return;
        }

        if (u.pathname === '/oauth/youtube/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.youtube;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (err || !code || !pending) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">YouTube auth failed or cancelled. You can close this window.</body></html>');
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
            const tokenJson = await tokenRes.json();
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
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e) + '</body></html>');
          }
          return;
        }

        if (u.pathname === '/oauth/spotify/callback') {
          const code = u.searchParams.get('code');
          const err = u.searchParams.get('error');
          const pending = oauthPending.spotify;
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          if (err || !code || !pending) {
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#e9e7e0;padding:40px">Spotify auth failed or cancelled. You can close this window.</body></html>');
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
            const tokenJson = await tokenRes.json();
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
            res.end('<html><body style="font-family:system-ui;background:#12151a;color:#ff5a36;padding:40px">Token exchange failed: ' + String(e.message || e) + '</body></html>');
          }
          return;
        }

        // local files / network shares streamed to the page (Range-capable)
        if (mediaSources.handleHttp(req, res, u)) return;
        if (playable.handleHttp(req, res, u)) return;

        // static files
        let rel = u.pathname === '/' ? '/index.html' : u.pathname;
        if (rel.includes('..')) { res.writeHead(403); res.end(); return; }
        const filePath = path.join(__dirname, 'renderer', rel);
        fs.readFile(filePath, (err, data) => {
          if (err) {
            const alt = path.join(__dirname, rel.replace(/^\//, ''));
            fs.readFile(alt, (err2, data2) => {
              if (err2) { res.writeHead(404); res.end('Not found'); return; }
              const ext = path.extname(alt).toLowerCase();
              const types = { '.png': 'image/png', '.ico': 'image/x-icon', '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
              res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
              res.end(data2);
            });
            return;
          }
          const ext = path.extname(filePath).toLowerCase();
          const types = { '.png': 'image/png', '.ico': 'image/x-icon', '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
          res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
          res.end(data);
        });
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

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
    return { ok: true, live: v.live, viewers: v.viewers, channelId, handle, status, limited,
      page: !limited && /ytInitialData|"channelId"/.test(html) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});
    const tryPort = 19234;
    let settled = false;
    server.once('error', (err) => {
      if (settled) return;
      if (err && err.code === 'EADDRINUSE') {
        console.warn('Port 19234 busy, using random port — update OAuth redirect URLs');
        server.listen(0, '127.0.0.1', () => { settled = true; resolve(server); });
      } else {
        reject(err);
      }
    });
    server.listen(tryPort, '127.0.0.1', () => { settled = true; resolve(server); });
  });
}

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

async function refreshTwitchToken() {
  tokens = loadTokens();
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.twitch || !tokens.twitch.access_token) return null;
  // Still valid
  if (tokens.twitch.expires_at && Date.now() < tokens.twitch.expires_at - 60000) {
    return tokens.twitch.access_token;
  }
  // No refresh token (some device grants) — return existing access token anyway
  if (!tokens.twitch.refresh_token) {
    return tokens.twitch.access_token;
  }
  const body = new URLSearchParams({
    client_id: String(settings.twitchClientId || '').trim(),
    grant_type: 'refresh_token',
    refresh_token: tokens.twitch.refresh_token
  });
  if (settings.twitchClientSecret) body.set('client_secret', String(settings.twitchClientSecret).trim());
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const json = await res.json();
  if (!res.ok) {
    // Fall back to existing token if refresh fails
    if (tokens.twitch.access_token) return tokens.twitch.access_token;
    throw new Error(json.message || json.error || 'twitch refresh failed');
  }
  tokens.twitch.access_token = json.access_token;
  if (json.refresh_token) tokens.twitch.refresh_token = json.refresh_token;
  tokens.twitch.expires_at = Date.now() + (json.expires_in || 3600) * 1000;
  saveTokens(tokens);
  return tokens.twitch.access_token;
}

async function refreshYouTubeToken() {
  tokens = loadTokens();
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.youtube || !tokens.youtube.access_token) return null;
  if (tokens.youtube.expires_at && Date.now() < tokens.youtube.expires_at - 60000) {
    return tokens.youtube.access_token;
  }
  if (!tokens.youtube.refresh_token) {
    return tokens.youtube.access_token;
  }
  const body = new URLSearchParams({
    client_id: String(settings.youtubeClientId || '').trim(),
    grant_type: 'refresh_token',
    refresh_token: tokens.youtube.refresh_token
  });
  if (settings.youtubeClientSecret) body.set('client_secret', String(settings.youtubeClientSecret).trim());
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const json = await res.json();
  if (!res.ok) {
    if (tokens.youtube.access_token) return tokens.youtube.access_token;
    throw new Error(json.error_description || json.error || 'youtube refresh failed');
  }
  tokens.youtube.access_token = json.access_token;
  tokens.youtube.expires_at = Date.now() + (json.expires_in || 3600) * 1000;
  if (json.refresh_token) tokens.youtube.refresh_token = json.refresh_token;
  saveTokens(tokens);
  return tokens.youtube.access_token;
}

async function refreshSpotifyToken() {
  tokens = loadTokens();
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  if (!tokens.spotify || !tokens.spotify.access_token) return null;
  if (tokens.spotify.expires_at && Date.now() < tokens.spotify.expires_at - 60000) {
    return tokens.spotify.access_token;
  }
  if (!tokens.spotify.refresh_token) {
    return tokens.spotify.access_token;
  }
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
    body
  });
  const json = await res.json();
  if (!res.ok) {
    if (tokens.spotify.access_token) return tokens.spotify.access_token;
    throw new Error((json && (json.error_description || json.error)) || 'spotify refresh failed');
  }
  tokens.spotify.access_token = json.access_token;
  tokens.spotify.expires_at = Date.now() + (json.expires_in || 3600) * 1000;
  if (json.refresh_token) tokens.spotify.refresh_token = json.refresh_token;
  saveTokens(tokens);
  return tokens.spotify.access_token;
}

function createTray() {
  const icon = loadAppIcon();
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'icons', 'tray-icon.png')) : icon);
  try { trayBaseIcon = icon.isEmpty() ? tray.getImage() : icon; } catch (_) { trayBaseIcon = icon; }
  tray.setToolTip('Deck');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Deck', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } } },
    { label: 'Mini player', click: () => { if (mainWindow) mainWindow.webContents.send('toggle-mini-from-tray'); } },
    { type: 'separator' },
    { label: 'Play / pause', click: () => { deckTrayAction('play-pause'); } },
    { label: 'Mute all', click: () => { deckTrayAction('mute-all'); } },
    { label: 'Next in queue', click: () => { deckTrayAction('queue-next'); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } }
  ]));
  tray.on('double-click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });
  // Single click: when favorites are live, open the live list; otherwise focus.
  tray.on('click', () => {
    try {
      if (trayLiveCount > 0 && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.webContents.send('show-live-list', { count: trayLiveCount });
        mainWindow.focus();
      } else if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); }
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
    app.setLoginItemSettings({ openAtLogin: !!settings.startOnBoot, path: process.execPath });
  } catch (e) {}
}

async function createWindow() {
  localServer = await startLocalServer();
  serverPort = localServer.address().port;
  const appIcon = loadAppIcon();

  const mainPlace = places.get('main');
  const mainFit = places.fit(mainPlace);
  mainWindow = new BrowserWindow({
    width: mainFit ? mainFit.width : 1280,
    height: mainFit ? mainFit.height : 900,
    ...(mainFit ? { x: mainFit.x, y: mainFit.y } : {}),
    minWidth: 480,
    minHeight: 320,
    backgroundColor: '#12151a',
    title: 'Deck',
    icon: appIcon.isEmpty() ? undefined : appIcon,
    autoHideMenuBar: true,
    show: !settings.startMinimized,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      // Media deck: rAF/timer throttling when the window is occluded or in the
      // background stalls audio-only playback, the stats sampler and the health
      // watchdog. Keep the renderer at full speed; the app already tracks real
      // background state via the deck-bg-state IPC above.
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] }
  ]));

  createTray();
  applyLoginItem();
  places.track('main', mainWindow, { kind: 'main' });
  if (mainPlace && mainPlace.max && mainWindow.maximize) { try { mainWindow.maximize(); } catch (_) {} }
  mainWindow.loadURL(`http://127.0.0.1:${serverPort}/`);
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
  try { mainWindow.webContents.on('did-finish-load', emitBgState); } catch (_) {}
  try { setTimeout(emitBgState, 800); } catch (_) {}
  // Crash guard: renderer crash -> auto-reload (layout restore runs on boot);
  // frozen renderer -> offer reload instead of a dead window.
  // Crash-loop breaker: a toxic boot state (e.g. a layout that crashes the
  // renderer on load) must not spin reload-forever — after 3 crashes inside
  // 60s, stop and tell the user instead of looping.
  const crashTimes = [];
  try {
    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      try {
        logCrash('render-process-gone reason=' + ((details && details.reason) || '?') + ' exit=' + ((details && details.exitCode) || '?'));
      } catch (_) {}
      if (details && details.reason === 'clean-exit') return;
      try {
        const now = Date.now();
        crashTimes.push(now);
        while (crashTimes.length && now - crashTimes[0] > 60000) crashTimes.shift();
        if (crashTimes.length > 3) {
          try { logCrash('crash loop detected (' + crashTimes.length + ' in 60s) — auto-reload stopped'); } catch (_) {}
          // Never block the main process with a modal here (that turns a
          // renderer loop into a frozen app). Reload once more into the UI and
          // let the renderer surface the warning in its own log/toast.
          try {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.reload();
              mainWindow.webContents.once('did-finish-load', () => {
                try { mainWindow.webContents.send('renderer-log', { lvl: 'error', msg: 'Deck window crashed repeatedly — auto-reload paused. Consider closing some streams or clearing the layout.' }); } catch (_) {}
              });
            }
          } catch (_) {}
          crashTimes.length = 0;
          return;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          // Reload; boot-time crash-layout restore brings the streams back.
          mainWindow.reload();
        }
      } catch (_) {}
    });
    mainWindow.on('unresponsive', async () => {
      try {
        logCrash('window unresponsive');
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
    });
  } catch (_) {}
  // Silent update check shortly after launch (packaged builds only)
  setTimeout(() => {
    try {
      if (updater && app.isPackaged && !app.isQuitting && deckPrepareUpdater()) updater.checkForUpdates().catch(() => {});
    } catch (_) {}
  }, 25000);

  // Spotify (and other) webviews: keep window.open / Play inside the same guest
  // Keys typed while a video/chat embed has focus never reach Deck's page.
  // Forward the few that should always work (palette + slot focus) from here.
  // Electron (unlike Chrome) does not leave HTML fullscreen on Esc, and when
  // an embed has focus the page never sees the key: exit here, wherever focus is.
  let deckHtmlFs = false;
  mainWindow.webContents.on('enter-html-full-screen', () => { deckHtmlFs = true; });
  mainWindow.webContents.on('leave-html-full-screen', () => { deckHtmlFs = false; });
  const deckEmbedKeys = (event, input) => {
    try {
      if (input && deckHtmlFs && input.type === 'keyDown' && input.key === 'Escape' && !input.control && !input.alt && !input.meta) {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.executeJavaScript('(async () => { for (let k = 0; k < 3 && document.fullscreenElement; k++) { try { await document.exitFullscreen(); } catch (e) { break; } await new Promise(r => setTimeout(r, 120)); } })()', true).catch(() => {});
        }
        return;
      }
      // Deck shortcuts with Ctrl / Alt (Settings ▸ Shortcuts) also work while an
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
      const ctrlK = (input.control || input.meta) && !input.alt && k.toLowerCase() === 'k';
      const altDigit = input.alt && !input.control && !input.meta && /^[1-9]$/.test(k);
      if (!ctrlK && !altDigit) return;
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('embed-key', { key: k, ctrl: !!input.control, meta: !!input.meta, alt: !!input.alt, shift: !!input.shift });
      }
    } catch (_) {}
  };
  mainWindow.webContents.on('before-input-event', deckEmbedKeys);
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try { guest.on('before-input-event', deckEmbedKeys); } catch (_) {}
  });
  // Right-click inside an embedded player (iframe / webview) never reaches
  // the renderer's DOM: forward the point so Deck opens its slot menu there.
  mainWindow.webContents.on('context-menu', (_e, params) => {
    try {
      if (!params || !params.frame || params.frame === mainWindow.webContents.mainFrame) return;
      mainWindow.webContents.send('deck-frame-ctx', { x: params.x, y: params.y });
    } catch (_) {}
  });
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try {
      guest.on('context-menu', (_e, params) => {
        try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-frame-ctx', { guestId: guest.id, x: params.x, y: params.y }); } catch (_) {}
      });
    } catch (_) {}
  });
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    try {
      guest.setWindowOpenHandler(({ url }) => {
        try {
          const u = String(url || '');
          // spotify: deep links → system app optional
          if (/^spotify:/i.test(u)) {
            shell.openExternal(u).catch(() => {});
            return { action: 'deny' };
          }
          // Stay in webview for open.spotify.com navigations (Play, tracks, etc.)
          if (/spotify\.com/i.test(u) || /accounts\.spotify/i.test(u)) {
            guest.loadURL(u);
            return { action: 'deny' };
          }
          return { action: 'deny' };
        } catch (_) {
          return { action: 'deny' };
        }
      });
      guest.on('will-navigate', (e, url) => {
        // allow spotify navigations
        if (url && !/spotify\.com|accounts\.spotify|appleid\.apple|facebook\.com|accounts\.google|okta/i.test(url)) {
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


  // Block Spotify (and other) embeds from opening external/app windows
  mainWindow.webContents.setWindowOpenHandler(({ url, referrer }) => {
    try {
      const u = String(url || '');
      const refUrl = String((referrer && (referrer.url || referrer)) || '');
      try { console.log('[deck-window-open]', u.slice(0, 160), '| ref:', refUrl.slice(0, 90)); } catch (_) {}
      // Google / YouTube sign-in (the chat panel's "Sign in to chat", channel
      // sign-in prompts) must open a real popup **in the same session as the
      // window that asked**. These URLs used to be swallowed by the Spotify
      // branch below and signed in to the persist:spotify partition, so the
      // cookies never reached Deck's own embeds — every "Sign in" button looked
      // dead. No partition here on purpose: the child inherits the opener's.
      if (/accounts\.google\.com|accounts\.youtube\.com|youtube\.com\/(?:signin|live_chat)|google\.com\/(?:ServiceLogin|accounts)/i.test(u)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520, height: 720, autoHideMenuBar: true, title: 'Sign in',
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
          }
        };
      }
      // Spotify login/OAuth must open as a real window sharing session cookies with the embed
      if (/accounts\.spotify\.com|login\.spotify\.com|spotify\.com\/.*(?:login|signup|oauth|authorize)/i.test(u) || /appleid\.apple\.com|facebook\.com\/.*login/i.test(u)) {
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
              partition: 'persist:spotify'
            }
          }
        };
      }
      // Never open system browser for open.spotify.com — Play must stay in Deck
      if (/open\.spotify\.com|spotify\.com/i.test(u)) {
        return { action: 'deny' };
      }
      // YouTube in-embed link-outs go to the renderer, which owns slot
      // state: end-screen/cards open watch?v=<other> (play inline in the
      // originating slot); the YouTube logo/title open watch?v=<same>
      // (system browser). The embed referrer identifies the source video.
      try {
        const refM = refUrl.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{6,})/);
        const ytM = u.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
        if (refM && ytM && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('open-in-slot', { url: u, refVid: refM[1], targetVid: ytM[1] });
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

  // Ignore noisy third-party fingerprint hosts from embeds
  try {
    const { session } = require('electron');
    session.defaultSession.webRequest.onErrorOccurred((details) => {
      if (details.url && /fpjs\.io|turn\.fpjs/i.test(details.url)) return;
    });
    // Twitch VOD HLS (usher + segment hosts) sends no CORS headers, which
    // blocks hls.js XHR in the renderer. Inject permissive CORS so native
    // Twitch VOD playback (seek/speed/preview/chat-replay) works.
    const twitchHlsUrls = [
      '*://usher.ttvnw.net/*',
      '*://*.ttvnw.net/*',
      '*://vod-secure.twitch.tv/*',
      '*://*.akamaized.net/*',
      '*://*.cloudfront.net/*',
      // YouTube HLS-direct (native player): only Deck's own requests get
      // CORS — YouTube's embeds load the same hosts and are left alone.
      '*://manifest.googlevideo.com/*',
      '*://*.googlevideo.com/*'
    ];
    const injectCors = (details, callback) => {
      try {
        if (/googlevideo\.com/i.test(details.url || '') &&
            !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(details.referrer || '')) {
          callback({});
          return;
        }
        // Normalize: drop any existing ACAO entries first (Electron keys are
        // lowercase; a duplicate with a different value fails the CORS check
        // — this is what broke Kick, which already sends its own headers).
        const headers = {};
        Object.keys(details.responseHeaders || {}).forEach(k => {
          if (String(k).toLowerCase() !== 'access-control-allow-origin') headers[k] = details.responseHeaders[k];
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
    const knownHls = /(^|\.)(ttvnw\.net|vod-secure\.twitch\.tv|akamaized\.net|cloudfront\.net|googlevideo\.com)$/i;
    const corsRouter = (details, callback) => {
      try {
        const url = details.url || '';
        if (streamHeaders.wantsCors(url, details)) { callback(streamHeaders.corsResponse(details)); return; }
        if (knownHls.test(new URL(url).hostname)) { injectCors(details, callback); return; }
      } catch (_) {}
      callback({});
    };
    try {
      session.defaultSession.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, corsRouter);
    } catch (_) {}
    try {
      session.fromPartition('persist:spotify').webRequest.onHeadersReceived({ urls: ['*://*/*'] }, corsRouter);
    } catch (_) {}
    // NOTE: no CORS injection on persist:kick-resolve — its hidden window only
    // needs onCompleted capture; extra handlers risk disturbing the resolve.
  } catch (_) {}

  mainWindow.webContents.on('will-navigate', (e, url) => {
    // Prevent top-level navigation away from Deck UI
    if (url && !url.startsWith(`http://127.0.0.1:${serverPort}`) && !url.startsWith('http://localhost:' + serverPort)) {
      e.preventDefault();
    }
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuitting && process.platform === 'darwin') {
      e.preventDefault();
      mainWindow.hide();
      return;
    }
    // Main window going away quits the app: take every Deck-owned window
    // with it (panels, wall/control, PiP, chat popouts, login windows) so
    // nothing lingers orphaned on any display.
    try { deckCloseAllChildWindows(); } catch (_) {}
  });
}



let pipWindow = null;
// Multi-PiP: one PiP window per key ("0".."8" for slots, "follow" for the
// follows-active-slot window). Each window is a tiny page that renders the
// embed plus an optional chat column (?pip=1&src=…&chat=…).
const pipWindows = new Map();

function buildPipUrl(payload) {
  const url = payload && payload.url;
  if (!url) return null;
  let q = `http://127.0.0.1:${serverPort}/?pip=1&src=${encodeURIComponent(url)}`;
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
      // The PiP page is the normal Deck UI in ?pip=1 mode: it needs the preload
      // so native HLS players (Kick/Twitch VOD) can resolve their source through
      // the main-process proxy, exactly like the main window.
      preload: path.join(__dirname, 'preload.js'),
      partition: 'persist:spotify'
    }
  });
  if (onTop) { try { win.setAlwaysOnTop(true, 'floating'); } catch (_) { try { win.setAlwaysOnTop(true); } catch (__) {} } }
  deckTrackChildWindow(win);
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
    pipWindow = null;
    if (n === 0 && pipWindow && !pipWindow.isDestroyed()) { pipWindow.close(); n++; }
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
try {
  process.on('uncaughtException', (e) => deckLog('error', 'main', 'uncaught: ' + String((e && e.message) || e).slice(0, 300)));
  process.on('unhandledRejection', (e) => deckLog('error', 'main', 'unhandled rejection: ' + String((e && (e.message || e)) || e).slice(0, 300)));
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

// ——— Auto-updates (electron-updater; packaged builds only) ———
let updater = null;
try {
  if (process.env.DECK_SKIP_UPDATE !== '1') {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = false;
    autoUpdater.on('update-available', (info) => {
      deckLog('info', 'updater', 'update available: ' + ((info && info.version) || ''));
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-status', { state: 'available', version: (info && info.version) || '' });
      }
    });
    autoUpdater.on('update-downloaded', (info) => {
      deckLog('info', 'updater', 'update downloaded: ' + ((info && info.version) || ''));
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-status', { state: 'downloaded', version: (info && info.version) || '' });
      }
    });
    autoUpdater.on('error', (err) => {
      deckLog('error', 'updater', String((err && err.message) || err).slice(0, 200));
      // Background checks fail quietly (logged only); a check the user asked
      // for reports through the check-updates reply instead.
      if (!deckUpdateManual) return;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-status', { state: 'error', message: deckUpdateErrorText(err) });
      }
    });
    updater = autoUpdater;
  }
} catch (e) { updater = null; }

// Update feed: Settings ▸ Update feed repo wins; otherwise the repo baked into
// the build (resources/app-update.yml). The template placeholder
// "YOUR_GITHUB_USER" means updates were never set up — don't query GitHub.
let deckUpdateManual = false;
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
  return null;
}
function deckPrepareUpdater() {
  const feed = deckUpdateFeed();
  if (!feed) return null;
  try { updater.allowPrerelease = settings.updateChannel === 'beta'; } catch (_) {}
  try { if (feed.custom && updater.setFeedURL) updater.setFeedURL({ provider: 'github', owner: feed.owner, repo: feed.repo }); } catch (_) {}
  return feed;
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
    if (!updater || !app.isPackaged) return { ok: false, reason: 'dev' };
    const feed = deckPrepareUpdater();
    if (!feed) return { ok: false, reason: 'unconfigured' };
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update-status', { state: 'checking' });
    deckLog('info', 'updater', 'check started (' + feed.owner + '/' + feed.repo + ', channel=' + (settings.updateChannel || 'stable') + ')');
    deckUpdateManual = true;
    const res = await updater.checkForUpdates();
    const latest = res && res.updateInfo && res.updateInfo.version;
    const hasUpdate = !!(latest && latest !== app.getVersion());
    if (hasUpdate) await updater.downloadUpdate();
    return { ok: true, hasUpdate, version: latest || app.getVersion() };
  } catch (e) {
    deckLog('error', 'updater', 'check failed: ' + String((e && e.message) || e).slice(0, 200));
    return { ok: false, error: deckUpdateErrorText(e) };
  } finally {
    deckUpdateManual = false;
  }
});

ipcMain.handle('quit-and-install', () => {
  try {
    if (updater) { updater.quitAndInstall(false, true); return true; }
  } catch (e) {}
  return false;
});

// ——— Live notifications + tray tip ———
ipcMain.handle('notify-live', async (_e, payload) => {
  try {
    const title = String((payload && payload.title) || 'Live now').slice(0, 120);
    let body = String((payload && payload.body) || '').slice(0, 200);
    const url = payload && payload.url;
    const slot = (payload && typeof payload.slot === 'number') ? payload.slot : -1;
    // Rich body: viewers + game when provided.
    try {
      const bits = [];
      if (payload && payload.viewers != null && isFinite(+payload.viewers)) bits.push(deckFmtViewers(+payload.viewers) + ' watching');
      if (payload && payload.game) bits.push(String(payload.game).slice(0, 60));
      if (bits.length) body = (body ? body + ' · ' : '') + bits.join(' · ');
    } catch (_) {}
    // Thumbnail icon: a renderer-composited image (video thumbnail + channel
    // avatar) wins when present, else download the thumbnail URL.
    let icon = null;
    try {
      const du = payload && payload.composite;
      if (typeof du === 'string' && du.indexOf('data:image/') === 0 && du.length > 100 && du.length < 500000) {
        const comp = nativeImage.createFromDataURL(du);
        if (comp && !comp.isEmpty()) icon = comp;
      }
    } catch (_) {}
    try {
      if (!icon) {
        const tu = payload && payload.thumbUrl;
        if (typeof tu === 'string' && /^https:\/\//i.test(tu)) {
          const res = await fetch(tu, { headers: { 'User-Agent': 'DeckPlayer/1.0' } });
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            const img = nativeImage.createFromBuffer(buf);
            if (!img.isEmpty()) icon = img.resize({ width: 64, height: 64 });
          }
        }
      }
    } catch (_) {}
    const opts = icon ? { title, body, icon } : { title, body };
    // Windows toast attribution so clicks focus Deck reliably.
    try { if (process.platform === 'win32') opts.appID = 'app.deck.player'; } catch (_) {}
    // Actionable toasts: [{ id, title }] → renderer 'notif-action' { action, url }.
    let acts = [];
    try {
      if (Array.isArray(payload.actions)) acts = payload.actions.filter(a => a && a.id && a.title).slice(0, 3)
        .map(a => ({ id: String(a.id).slice(0, 24), title: String(a.title).slice(0, 30) }));
    } catch (_) {}
    if (acts.length) { try { opts.actions = acts.map(a => ({ type: 'button', text: a.title })); } catch (_) {} }
    const n = new Notification(opts);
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
    n.on('click', openUrl);
    if (acts.length) {
      try {
        n.on('action', (_ev, idx) => {
          try {
            const a = acts[idx] || acts[0];
            if (a.id === 'watch') { openUrl(); return; }
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('notif-action', { action: a.id, url: url || null });
          } catch (_) {}
        });
      } catch (_) {}
    }
    n.show();
    return true;
  } catch (e) { return false; }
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
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return { ok: true };
  } catch (e) { return { ok: false }; }
});
// Cookie containers: named partitions per platform (separate sign-ins).
// Renderer: deck_containers_v1. Partitions: persist:deck-<platform>-<name>.
ipcMain.handle('container-cookies', async (_e, p) => {
  try {
    const { session: sess } = require('electron');
    p = p || {};
    const op = String(p.op || 'count');
    const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    const part = (pl, nm) => 'persist:deck-' + clean(pl) + '-' + clean(nm);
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
    win.on('closed', () => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-signin-done', {}); } catch (_) {} });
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
    let vp = deckSubs.resolveVideoPath(file, (t) => { try { return mediaSources.pathForToken(t); } catch (_) { return null; } });
    if (!vp && altPath) {
      try {
        const ap = String(altPath);
        if (/^[A-Za-z]:[\\/]/.test(ap) || ap.startsWith('\\\\') || ap.startsWith('/')) vp = ap;
      } catch (_) {}
    }
    if (!vp) return { ok: false, error: 'no local path for this video (open it via folder / double-click, not the File picker)' };
    return deckSubs.siblingSubs(vp);
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
ipcMain.handle('subs-read', async (_e, file) => {
  try {
    let vp = deckSubs.resolveVideoPath(file, (t) => { try { return mediaSources.pathForToken(t); } catch (_) { return null; } });
    if (!vp) {
      try {
        const ap = String(file || '');
        if (/^[A-Za-z]:[\\/]/.test(ap) || ap.startsWith('\\\\') || ap.startsWith('/')) vp = ap;
      } catch (_) {}
    }
    if (!vp) return { ok: false, error: 'no local path' };
    if (/\.(ass|ssa|sub|sbv|smi|sami|txt)$/i.test(vp)) return playable.subToSrt(vp);
    return deckSubs.readSubFile(vp);
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 100) }; }
});
// Any renderer-side reference to a local file (file:// URL, /__media/ URL or
// raw path) → absolute path.
function deckLocalPath(target, altPath) {
  let vp = null;
  try { vp = deckSubs.resolveVideoPath(target, (t) => { try { return mediaSources.pathForToken(t); } catch (_) { return null; } }); } catch (_) {}
  if (!vp && altPath) {
    const ap = String(altPath);
    if (/^[A-Za-z]:[\\/]/.test(ap) || ap.startsWith('\\\\') || ap.startsWith('/')) vp = ap;
  }
  return vp || null;
}
require('./main-modules/local-media').register(ipcMain, require('electron'), {
  resolve: (t) => deckLocalPath(t, t),
  getWin: () => mainWindow
});
require('./main-modules/mem-monitor').register(ipcMain, require('electron'), {
  getWin: () => mainWindow,
  children: () => playable.children(),
  killChild: (pid) => playable.killChild(pid)
});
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
    let vp = deckSubs.resolveVideoPath(file, (t) => { try { return mediaSources.pathForToken(t); } catch (_) { return null; } });
    if (!vp && altPath) {
      try {
        const ap = String(altPath);
        if (/^[A-Za-z]:[\\/]/.test(ap) || ap.startsWith('\\\\') || ap.startsWith('/')) vp = ap;
      } catch (_) {}
    }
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
ipcMain.handle('save-backup', (_e, dump) => {
  try {
    if (!dump || typeof dump !== 'object') return { ok: false };
    const dir = path.join(app.getPath('userData'), 'backups');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, 'deck-backup-' + stamp + '.json');
    fs.writeFileSync(file, JSON.stringify({ app: 'deck', v: 1, at: Date.now(), data: dump }, null, 2), 'utf8');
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

ipcMain.handle('get-always-on-top', () => {
  try {
    return !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isAlwaysOnTop());
  } catch (e) { return false; }
});

ipcMain.handle('toggle-mini-player', () => {
  if (!mainWindow) return false;
  if (!isMini) {
    normalBounds = mainWindow.getBounds();
    mainWindow.setMinimumSize(360, 220);
    mainWindow.setSize(480, 300, true);
    mainWindow.setAlwaysOnTop(true);
    isMini = true;
  } else {
    if (normalBounds) mainWindow.setBounds(normalBounds);
    else mainWindow.setSize(1280, 900, true);
    mainWindow.setMinimumSize(480, 320);
    isMini = false;
    // Leaving mini must not leave the window stuck on top.
    try { mainWindow.setAlwaysOnTop(pinOnTop); } catch (e) {}
  }
  return isMini;
});

ipcMain.handle('get-mini-state', () => isMini);

ipcMain.handle('fetch-image-data', async (_evt, url) => {
  try {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return { ok: false };
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 DeckPlayer/1.0', Accept: 'image/*' },
      redirect: 'follow'
    });
    if (!res.ok) return { ok: false, status: res.status };
    const buf = Buffer.from(await res.arrayBuffer());
    const ct = res.headers.get('content-type') || 'image/jpeg';
    return { ok: true, dataUrl: 'data:' + ct + ';base64,' + buf.toString('base64') };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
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
async function deckTwitchIds(login) {
  settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
  const clientId = String(settings.twitchClientId || '').trim();
  if (!clientId) return { error: 'Set Twitch Client-ID in Settings first.' };
  const access = await refreshTwitchToken();
  if (!access) return { error: 'Connect Twitch first (More → Log in).' };
  const H = { 'Client-ID': clientId, Authorization: 'Bearer ' + access, Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' };
  const meRes = await fetch('https://api.twitch.tv/helix/users', { headers: H });
  const me = await meRes.json().catch(() => null);
  const meId = me && me.data && me.data[0] && me.data[0].id;
  if (!meId) return { error: 'Could not read Twitch user (' + ((me && me.message) || meRes.status) + '). Reconnect Twitch.' };
  const chRes = await fetch('https://api.twitch.tv/helix/users?login=' + encodeURIComponent(String(login || '').toLowerCase()), { headers: H });
  const ch = await chRes.json().catch(() => null);
  const chId = ch && ch.data && ch.data[0] && ch.data[0].id;
  if (!chId) return { error: 'Channel not found' };
  return { meId, chId, headers: H };
}
ipcMain.handle('twitch-follow', async (_e, login) => {
  try {
    const ids = await deckTwitchIds(login);
    if (ids.error) return { ok: false, error: ids.error };
    const res = await fetch('https://api.twitch.tv/helix/users/follows?from_user_id=' + encodeURIComponent(ids.meId) + '&to_user_id=' + encodeURIComponent(ids.chId), {
      method: 'POST', headers: ids.headers
    });
    const txt = await res.text().catch(() => '');
    if (!res.ok) return { ok: false, error: 'Twitch said ' + res.status + (txt ? ': ' + txt.slice(0, 160) : '') + ' — follow on twitch.tv if this persists (Twitch restricts follow APIs).' };
    deckLog('info', 'twitch', 'followed ' + login);
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});
ipcMain.handle('twitch-unfollow', async (_e, login) => {
  try {
    const ids = await deckTwitchIds(login);
    if (ids.error) return { ok: false, error: ids.error };
    const res = await fetch('https://api.twitch.tv/helix/users/follows?from_user_id=' + encodeURIComponent(ids.meId) + '&to_user_id=' + encodeURIComponent(ids.chId), {
      method: 'DELETE', headers: ids.headers
    });
    if (!res.ok && res.status !== 204) {
      const txt = await res.text().catch(() => '');
      return { ok: false, error: 'Twitch said ' + res.status + (txt ? ': ' + txt.slice(0, 160) : '') };
    }
    deckLog('info', 'twitch', 'unfollowed ' + login);
    return { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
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
  const out = [];
  try {
    String(desc || '').split('\n').forEach(line => {
      const m = line.match(/(?:^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s+[-–—]\s+|\s+)(.{3,90})/);
      if (!m) return;
      const parts = m[1].split(':').map(x => parseInt(x, 10));
      let sec = 0;
      parts.forEach(p => { sec = sec * 60 + (isFinite(p) ? p : 0); });
      out.push({ t: sec, title: m[2].trim() });
    });
  } catch (_) {}
  return out.slice(0, 60);
}
ipcMain.handle('yt-video-details', async (_e, videoId) => {
  try {
    const vid = String(videoId || '').trim();
    if (!/^[A-Za-z0-9_-]{6,}$/.test(vid)) return { ok: false, error: 'bad video id' };
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    if (settings.youtubeApiKey) {
      try {
        const res = await fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics,liveStreamingDetails&id=' + encodeURIComponent(vid) + '&key=' + encodeURIComponent(settings.youtubeApiKey), {
          headers: { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' }
        });
        const j = await res.json().catch(() => null);
        const it = j && j.items && j.items[0];
        const sn = it && it.snippet;
        if (sn) {
          const st = it.statistics || {};
          const ls = it.liveStreamingDetails || {};
          const liveNow = ls.concurrentViewers != null;
          return {
            ok: true, title: sn.title || null, channel: sn.channelTitle || null, channelId: sn.channelId || null,
            desc: String(sn.description || '').slice(0, 12000), chapters: deckParseChapters(sn.description),
            viewCount: st.viewCount != null ? (+st.viewCount || 0) : null,
            live: liveNow, liveContent: ls.actualStartTime != null || liveNow,
            viewers: liveNow ? (+ls.concurrentViewers || 0) : null
          };
        }
      } catch (_) {}
    }
    const res = await fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(vid) + '&hl=en', {
      headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }
    });
    const html = await res.text();
    // Google sometimes serves a bot-wall ("sorry") page to plain fetches —
    // detect it so callers can say "needs API key" instead of showing junk.
    if (/google\.com\/sorry|Our systems have detected unusual traffic/i.test(html)) {
      // oEmbed still answers key-free for title/author.
      try {
        const oe = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid), {
          headers: { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' }
        });
        const oj = await oe.json().catch(() => null);
        if (oj && oj.title) return { ok: true, title: oj.title, channel: oj.author_name || null, desc: null, chapters: [], limited: true };
      } catch (_) {}
      return { ok: false, error: 'YouTube is rate-limiting Deck right now — set a YouTube API key in Settings for details/chapters.' };
    }
    const pick = (re) => { const m = html.match(re); return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 4000) : null; };
    const desc = pick(/"shortDescription":"((?:[^"\\]|\\.){1,12000})"/) || pick(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']{1,2000})/i);
    const title = pick(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']{1,200})/i) || pick(/<title>([^<]{1,200})<\/title>/) || pick(/"title":"((?:[^"\\]|\\.){1,200})"/);
    const clean = (s) => s ? s.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/&#39;/g, "'") : s;
    const d = clean(desc);
    // Key-free view/live stats from the watch page payload.
    let viewCount = null, liveNow = false, viewers = null;
    try {
      const vm = html.match(/"viewCount":"(\d+)"/);
      if (vm) viewCount = parseInt(vm[1], 10);
      if (/"isLiveNow"\s*:\s*true/.test(html)) {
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
    return { ok: true, title: clean(title), desc: d, chapters: deckParseChapters(d), viewCount, live: liveNow, viewers, sbSpec };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
});

// Transcript body parser: json3 events, srv3 <p t/d> XML, srv1 <text start/dur>
// XML, or VTT/SRT blocks. Returns [{ t, d, text }] (seconds, capped).
function ytParseTranscriptBody(bt) {
  const got = [];
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, ' ').replace(/\s+/g, ' ').trim();
  const push = (t, d, text) => {
    text = clean(text).slice(0, 300);
    // Full-video span, not head-only: long videos have thousands of caption
    // lines and AI chapters must reach the end (renderer downsamples for cache).
    if (text && got.length < 4000) got.push({ t: Math.floor(+t) || 0, d: Math.floor(+d) || 0, text });
  };
  try {
    const jj = JSON.parse(bt);
    (jj.events || []).forEach(e => {
      const text = ((e.segs || []).map(x => x.utf8 || '').join('')).replace(/\n/g, ' ').trim();
      if (text) push((e.tStartMs || 0) / 1000, (e.dDurationMs || 0) / 1000, text);
    });
  } catch (_) {}
  if (!got.length) {
    // srv3: <p t="ms" d="ms">…<s>words</s>…</p>
    const reP = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
    let m;
    while ((m = reP.exec(bt)) && got.length < 4000) {
      const tm = m[1].match(/\bt="(\d+)"/), dm = m[1].match(/\bd="(\d+)"/);
      if (!tm) continue;
      push(+tm[1] / 1000, dm ? +dm[1] / 1000 : 0, m[2]);
    }
  }
  if (!got.length) {
    // srv1: <text start="s" dur="s">…</text>
    const re = /<text[^>]*start="([\d.]+)"[^>]*dur="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g;
    let m2;
    while ((m2 = re.exec(bt)) && got.length < 4000) push(+m2[1], +m2[2], m2[3]);
  }
  if (!got.length) {
    // VTT / SRT blocks
    const tss = (t) => {
      if (t == null) return 0;
      if (typeof t === 'number') return Math.floor(t > 10000 ? t / 1000 : t);
      const m = String(t).match(/(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/);
      if (!m) return 0;
      return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
    };
    const blocks = String(bt).split(/\r?\n\r?\n/);
    blocks.forEach(bl => {
      const lines = bl.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      if (!lines.length) return;
      const ti = lines.findIndex(l => /-->/.test(l));
      if (ti < 0) return;
      const tm = lines[ti].match(/(\S+)\s*-->\s*(\S+)/);
      const text = lines.slice(ti + 1).join(' ');
      if (!text || text.toUpperCase() === 'WEBVTT' || /^NOTE/.test(text)) return;
      push(tss(tm && tm[1]), 0, text);
    });
  }
  return got;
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
          segments: got.slice(0, 4000)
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
      headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }
    });
    const html = await res.text();
    if (/google\.com\/sorry|unusual traffic/i.test(html)) return { ok: false, error: 'rate-limited', limited: true };
    if (/"isLiveNow"\s*:\s*true/.test(html) || /"isUpcoming"\s*:\s*true/.test(html)) return { ok: false, error: 'live' };
    const ci = html.indexOf('"captionTracks":');
    if (ci < 0) {
      // Watch page without player data (consent/bot page): the Android
      // player endpoint often still lists tracks.
      try {
        const alt = await ytTranscriptViaAndroid(vid, prefLang, html);
        if (alt && alt.segments && alt.segments.length) {
          return { ok: true, lang: alt.lang, auto: alt.auto, name: alt.name, segments: alt.segments, via: 'innertube-android' };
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
      const tr = await fetch(url, { headers: { 'User-Agent': YT_UA, Accept: 'application/json' } });
      j = await tr.json().catch(() => null);
    } catch (_) { j = null; }
    if ((!j || !j.events || !j.events.length)) {
      // Retry with the app session (logged-in cookies often unlock captions).
      try {
        const { net: eNet, session: eSession } = require('electron');
        if (eNet && eNet.fetch && eSession && eSession.defaultSession) {
          const tr2 = await eNet.fetch(url, { headers: { Accept: 'application/json' } });
          const t2 = await tr2.text();
          try { j = JSON.parse(t2); } catch (_) { j = null; }
        }
      } catch (_) {}
    }
    const ev = (j && j.events) || [];
    const segs = [];
    ev.forEach(e => {
      const text = ((e.segs || []).map(x => x.utf8 || '').join('')).replace(/\n/g, ' ').trim();
      if (!text) return;
      segs.push({ t: Math.floor((e.tStartMs || 0) / 1000), d: Math.floor((e.dDurationMs || 0) / 1000), text: text.slice(0, 300) });
      if (segs.length >= 4000) return;
    });
    if (!segs.length) {
      // Web timedtext came back empty: try the Android player endpoint.
      try {
        const alt = await ytTranscriptViaAndroid(vid, prefLang, html);
        if (alt && alt.segments && alt.segments.length) {
          return { ok: true, lang: alt.lang, auto: alt.auto, name: alt.name, segments: alt.segments, via: 'innertube-android' };
        }
      } catch (_) {}
      // Invidious fallback: public instances proxy captions when direct
      // timedtext is locked down from here.
      const insts = ['https://inv.nadeko.net', 'https://invidious.nerdvpn.de', 'https://yewtu.be', 'https://iv.melmac.space'];
      for (const inst of insts) {
        try {
          const lr = await fetch(inst + '/api/v1/captions/' + vid, { headers: { 'User-Agent': YT_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
          const lj = await lr.json().catch(() => null);
          const list = lj && (lj.captions || lj);
          if (!Array.isArray(list) || !list.length) continue;
          const en = list.find(c => String(c.languageCode || '').toLowerCase().indexOf(prefLang.toLowerCase()) === 0)
            || list.find(c => String(c.languageCode || '').toLowerCase().indexOf('en') === 0) || list[0];
          if (!en || !en.url) continue;
          const br = await fetch(inst + en.url, { headers: { 'User-Agent': YT_UA }, signal: AbortSignal.timeout(15000) });
          const bt = await br.text();
          if (!bt || bt.length < 10) continue;
          const got = ytParseTranscriptBody(bt);
          if (got.length) return { ok: true, lang: en.languageCode || prefLang, auto: /auto/i.test(en.label || ''), name: en.label || en.languageCode || '', segments: got.slice(0, 4000), via: inst };
        } catch (_) {}
      }
      return { ok: false, error: 'empty' };
    }
    return { ok: true, lang: pick.lang, auto: pick.kind === 'asr', name: pick.name, segments: segs };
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
        webPreferences: { autoplayPolicy: 'no-user-gesture-required' } });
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
ipcMain.handle('ai-fetch', async (_e, p) => {
  // Renderer-side fetch is subject to CORS and carries the page origin, both
  // of which break third-party AI endpoints. This runs server-side instead.
  try {
    const url = String((p && p.url) || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'not an http(s) url' };
    const method = String((p && p.method) || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    const headers = { Accept: 'application/json' };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    if (p && p.key) headers.Authorization = 'Bearer ' + String(p.key);
    if (p && p.headers && typeof p.headers === 'object') {
      Object.keys(p.headers).forEach(k => {
        if (/^[A-Za-z0-9-]+$/.test(k)) headers[k] = String(p.headers[k]).slice(0, 200);
      });
    }
    const res = await fetch(url, { method, headers, body: method === 'POST' ? String(p.body || '') : undefined, signal: AbortSignal.timeout(60000) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { ok: res.ok, status: res.status, text: text.slice(0, 20000), json };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) }; }
});
ipcMain.handle('opencode-auth', async () => {
  // Read the OpenCode CLI's auth file (same machine, same user) so Deck can
  // offer one-click import of e.g. the OpenCode Go subscription key.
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
        const accounts = [];
        Object.keys(j || {}).forEach(id => {
          const e = j[id] || {};
          const key = e.key || e.access || e.token || '';
          accounts.push({ id, type: e.type || '', hasKey: !!key, len: key ? key.length : 0 });
        });
        return { ok: true, path: f, accounts, keys: Object.fromEntries(Object.keys(j || {}).map(id => [id, (j[id] || {}).key || (j[id] || {}).access || ''])) };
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
  await fetchTextTake();
  try {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return { ok: false };
    // YouTube tarpits excess parallel reads (holds the socket open): without
    // a timeout the promise pends forever and every deduped caller behind
    // it starves too. Fail fast so retries/backoff can work.
    const res = await fetch(url, { headers: { 'User-Agent': 'DeckPlayer/1.0' }, signal: AbortSignal.timeout(25000) });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
  finally { fetchTextGive(); }
});

// Slot fullscreen hand-off. An embed's own ⛶ makes the IFRAME fullscreen
// (hiding Deck's controls); the renderer swaps that for the slot frame.
// From the page that second request needs a fresh user gesture (the
// iframe's request used it up) and races the window's own fullscreen
// transition, so it often failed and took 2–3 clicks. Run it here as a
// trusted gesture, after the window settles, with a few retries.
ipcMain.handle('fs-frame', async (evt, slot) => {
  try {
    const i = Math.max(0, Math.min(8, parseInt(slot, 10) || 0));
    const code = '(async () => {' +
      'const sleep = (ms) => new Promise(r => setTimeout(r, ms));' +
      'const f = document.querySelector(\'.screen-frame[data-slot="' + i + '"]\');' +
      'if (!f) return { ok: false, err: "no frame" };' +
      'if (document.fullscreenElement === f) return { ok: true, already: true };' +
      'for (let k = 0; k < 3 && document.fullscreenElement; k++) { try { await document.exitFullscreen(); } catch (e) {} await sleep(60); }' +
      'for (let k = 0; k < 20 && document.fullscreenElement; k++) await sleep(25);' +
      'await sleep(120);' +
      'let err = "";' +
      'for (let a = 0; a < 5; a++) {' +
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
    try { settings = { ...DEFAULT_SETTINGS, ...loadSettings() }; } catch (_) {}
    const allowed = [
      'https://kick.com/api/', 'https://www.kick.com/api/', 'https://web.kick.com/api/',
      'https://polecat.me/api/',
      'https://api.twitch.tv/', 'https://gql.twitch.tv/', 'https://7tv.io/',
      'https://api.betterttv.net/', 'https://cdn.betterttv.net/',
      'https://api.frankerfacez.com/',
      'https://www.youtube.com/',
      'https://www.googleapis.com/youtube/',
      'https://oauth2.googleapis.com/',
      'https://www.googleapis.com/',
      'https://sponsor.ajay.app/api/',
      'https://returnyoutubedislikeapi.com/',
      'https://api.opensubtitles.com/'
    ];
    if (!allowed.some(a => url.startsWith(a))) return { ok: false, error: 'host not allowed' };
    const headers = { Accept: 'application/json', 'User-Agent': 'DeckPlayer/1.0' };
    if (url.includes('api.twitch.tv') && settings.twitchClientId) {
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
    if (extraHeaders && typeof extraHeaders === 'object') Object.assign(headers, extraHeaders);
    // Same tarpit guard as fetch-text: never pend forever.
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
    const textBody = await res.text();
    let data = null;
    try { data = JSON.parse(textBody); } catch (_) {}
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
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    const clientId = String(settings.twitchClientId || '').trim();
    if (!clientId) return { ok: false, error: 'Twitch Client-ID required in Settings' };
    if (!payload || typeof payload.query !== 'string' || payload.query.length > 8000) {
      return { ok: false, error: 'bad query' };
    }
    // Reuse the shared refresh path so VOD chat keeps working after Twitch
    // access tokens expire; attaching an expired token turns public GQL reads
    // into HTTP 401 responses.
    const accessToken = await refreshTwitchToken();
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

// Send a Twitch live-chat message (needs user:write:chat — reconnect after upgrade).
ipcMain.handle('twitch-send', async (_e, channel, message) => {
  try {
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    tokens = loadTokens();
    const msg = String(message || '').trim().slice(0, 500);
    if (!msg) return { ok: false, error: 'Empty message' };
    const login = String(channel || '').toLowerCase();
    if (!login) return { ok: false, error: 'No channel' };
    const access = tokens.twitch && tokens.twitch.access_token;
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
    const access = tokens.youtube && tokens.youtube.access_token;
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
        } else url = t.replace(/\/$/, '') + (t.includes('/live') ? '' : '/live');
      } catch (_) { url = t.replace(/\/$/, '') + (t.includes('/live') ? '' : '/live'); }
    }
    else url = 'https://www.youtube.com/@' + t.replace(/^@/, '') + '/live';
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
      return { ok: true, live, videoId, viewers, status: res.status, limited: blocked,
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
ipcMain.handle('yt-channel-videos', async (_e, target) => {
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
  const get = async (url) => {
    const res = await fetch(url, {
      redirect: 'follow',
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
    if (cached && Date.now() - cached.ts < 120000) return cached.data;
    let channelId = /^UC[A-Za-z0-9_-]{10,}$/.test(t) ? t : null;
    if (!channelId) {
      // A bare video id: the watch page carries the owning channel.
      const pageUrl = /^[A-Za-z0-9_-]{11}$/.test(t)
        ? 'https://www.youtube.com/watch?v=' + t
        : (/^@/.test(t) ? 'https://www.youtube.com/' + t : 'https://www.youtube.com/@' + t.replace(/^@/, ''));
      const page = await get(pageUrl);
      const m = page.body.match(/"(?:externalId|channelId)"\s*:\s*"(UC[A-Za-z0-9_-]{20,})"/);
      if (m) channelId = m[1];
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
            live: !!v.live, upcoming: !!v.upcoming
          })) };
          ytChannelVideosCache.set(t, { ts: Date.now(), data });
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
    ytChannelVideosCache.set(t, { ts: Date.now(), data });
    if (ytChannelVideosCache.size > 40) {
      const old = [...ytChannelVideosCache.entries()].sort((a, b) => a[1].ts - b[1].ts).slice(0, 20);
      old.forEach(([k]) => ytChannelVideosCache.delete(k));
    }
    return data;
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// ——— Feature modules (main-modules/) ———
// YouTube channel tabs + channel search (VOD browser), follow / subscribe
// through the sites, and theme colours for the live chat panes.
try { require('./main-modules/youtube-browse').register(ipcMain); } catch (e) { console.warn('youtube-browse:', e && e.message); }
try { require('./main-modules/google-signin').install(app); } catch (e) { console.warn('google-signin:', e && e.message); }
try { require('./main-modules/web-follow').register(ipcMain, require('electron'), () => mainWindow); } catch (e) { console.warn('web-follow:', e && e.message); }
try { require('./main-modules/chat-theme').register(ipcMain, require('electron')); } catch (e) { console.warn('chat-theme:', e && e.message); }
try { require('./main-modules/live-chat').register(ipcMain); } catch (e) { console.warn('live-chat:', e && e.message); }
try { require('./main-modules/twitch-public').register(ipcMain); } catch (e) { console.warn('twitch-public:', e && e.message); }
try { require('./main-modules/youtube-comments').register(ipcMain, () => ({ ...DEFAULT_SETTINGS, ...loadSettings() })); } catch (e) { console.warn('youtube-comments:', e && e.message); }
try { require('./main-modules/player-ads').register(ipcMain, require('electron')); } catch (e) { console.warn('player-ads:', e && e.message); }
try { require('./main-modules/player-rate').register(ipcMain, require('electron')); } catch (e) { console.warn('player-rate:', e && e.message); }
try { require('./main-modules/youtube-hls').register(ipcMain); } catch (e) { console.warn('youtube-hls:', e && e.message); }
try { streamHeaders.register(ipcMain, require('electron')); } catch (e) { console.warn('stream-headers:', e && e.message); }
try { mediaSources.register(ipcMain, require('electron'), () => mainWindow, () => serverPort); } catch (e) { console.warn('media-sources:', e && e.message); }
try { require('./main-modules/events-upcoming').register(ipcMain); } catch (e) { console.warn('events-upcoming:', e && e.message); }
try { places.register(DECK_HANDLERS); } catch (e) { console.warn('window-places:', e && e.message); }
try { require('./main-modules/chat-logs').create({ app, ipcMain, shell }).register(); } catch (e) { console.warn('chat-logs:', e && e.message); }
try { require('./main-modules/offline-dl').create({ app, ipcMain, shell }).register(); } catch (e) { console.warn('offline-dl:', e && e.message); }
try { require('./main-modules/link-check').register(ipcMain); } catch (e) { console.warn('link-check:', e && e.message); }
try { require('./main-modules/discovery').register(ipcMain); } catch (e) { console.warn('discovery:', e && e.message); }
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
      // Deck captures its own page (a "browser" surface): no title bar, no
      // other windows (a window titled "deck-…" in VLC used to match), and the
      // renderer can restrict it to one player element (Element Capture).
      const topFrame = request && request.frame ? (request.frame.top || request.frame) : null;
      const mf = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null;
      if (topFrame && mf && topFrame.processId === mf.processId && topFrame.routingId === mf.routingId) {
        callback({ video: request.frame });
        return;
      }
      const { desktopCapturer } = require('electron');
      desktopCapturer.getSources({ types: ['window', 'screen'] }).then((list) => {
        let pick = null;
        try {
          pick = list.find(s => s.name && /Deck/i.test(s.name)) || null;
        } catch (_) {}
        if (!pick) pick = list[0] || null;
        if (!pick) { callback({}); return; }
        // Video only: 'loopback' audio is platform-dependent and makes the
        // whole request fail with NotSupportedError when unavailable.
        callback({ video: pick });
      }).catch(() => callback({}));
    } catch (e) {
      try { callback({}); } catch (_) {}
    }
  }, { useSystemPicker: false });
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
ipcMain.handle('save-recording', async (_e, payload) => {
  try {
    if (!payload || !payload.data) return { ok: false, error: 'no data' };
    // payload.data is either raw bytes (Uint8Array/ArrayBuffer — used for
    // recordings so long captures never become one giant string) or base64
    // (small files). Writing a raw string would produce an unplayable file.
    let buf;
    if (payload.data instanceof Uint8Array) buf = Buffer.from(payload.data.buffer, payload.data.byteOffset, payload.data.byteLength);
    else if (payload.data instanceof ArrayBuffer) buf = Buffer.from(payload.data);
    else buf = Buffer.from(String(payload.data), 'base64');
    if (!buf.length) return { ok: false, error: 'empty recording' };
    settings = { ...DEFAULT_SETTINGS, ...loadSettings() };
    let dir = String(settings.mediaSaveDir || '').trim();
    try {
      if (dir) fs.mkdirSync(dir, { recursive: true });
    } catch (_) { dir = ''; }
    if (!dir) dir = path.join(app.getPath('downloads'), 'Deck Recordings');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = String(payload.name || ('deck-' + stamp)).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
    const ext = String(payload.ext || '.webm');
    let file = path.join(dir, name + ext);
    // Settings ▸ "Ask where to save": screenshots / recordings / clips go
    // through the Save dialog. A burst (saves within seconds of an answered
    // dialog) reuses that folder instead of asking per frame, and sidecars
    // (a recording's .markers.json) follow the file they belong to.
    const media = /^\.(png|jpe?g|webp|gif|webm|mp4|mkv|mov)$/i.test(ext);
    const last = deckAskSaveLast;
    if (settings.askSaveLocation !== false) {
      if (!media && last && Date.now() - last.at < 10 * 60 * 1000 && name.indexOf(last.origName) === 0) {
        file = path.join(last.dir, last.chosenBase + name.slice(last.origName.length) + ext);
      } else if (media && last && last.ext === ext && Date.now() - last.at < 4000) {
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
        const chosenDir = path.dirname(file);
        deckAskSaveLast = { dir: chosenDir, ext, at: Date.now(), origName: name, chosenBase: path.basename(file, path.extname(file)) };
        try { if (settings.mediaAskLastDir !== chosenDir) { settings.mediaAskLastDir = chosenDir; saveSettings(settings); } } catch (_) {}
      }
    }
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch (_) {}
    fs.writeFileSync(file, buf);
    return { ok: true, file, dir: path.dirname(file) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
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
  p.push(k === ' ' ? 'space' : k.toLowerCase());
  return p.join('+');
}
ipcMain.on('sc-combos', (e, list) => {
  try { if (mainWindow && e.sender === mainWindow.webContents) deckScCombos = new Set((Array.isArray(list) ? list : []).map(String).slice(0, 500)); } catch (_) {}
});
ipcMain.on('sc-recording', (e, on) => {
  try { if (mainWindow && e.sender === mainWindow.webContents) deckScRecording = !!on; } catch (_) {}
});
ipcMain.on('embed-focus', (e, on) => {
  try { if (mainWindow && e.sender === mainWindow.webContents) deckEmbedFocus = !!on; } catch (_) {}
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
  try { shell.showItemInFolder(String(file || '')); return { ok: true }; } catch (e) { return { ok: false }; }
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
  const hit = ytChatCache[videoId];
  if (hit && Date.now() - hit.fetchedAt < 30 * 60 * 1000) return hit;
  const res = await fetch('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=en', {
    headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }
  });
  const html = await res.text();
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
  ytChatCache[videoId] = out;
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

// Hover preview for chat links: page title + description, no page execution.
ipcMain.handle('link-preview', async (_e, url) => {
  try {
    const u = String(url || '');
    if (!/^https?:\/\//i.test(u)) return { ok: false };
    // X/Twitter: tweet images first, tweeter avatar as fallback (key-free
    // syndication API — the tweet page itself needs JS).
    try {
      const xm = u.match(/^https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/[A-Za-z0-9_]+\/status\/(\d+)/i);
      if (xm && xm[1]) {
        const ctrlx = new AbortController();
        const tx = setTimeout(() => { try { ctrlx.abort(); } catch (_) {} }, 8000);
        try {
          const xr = await fetch('https://cdn.syndication.twimg.com/tweet-result?id=' + xm[1] + '&lang=en', {
            signal: ctrlx.signal,
            headers: { 'User-Agent': YT_UA, Accept: 'application/json' }
          });
          const xj = await xr.json().catch(() => null);
          if (xr.ok && xj) {
            const photos = Array.isArray(xj.photos) ? xj.photos : [];
            const user = xj.user || {};
            let img = null;
            if (photos.length && photos[0] && photos[0].url) img = photos[0].url;
            if (!img && user.profile_image_url_https) {
              img = String(user.profile_image_url_https).replace(/_normal(\.[a-z]+)$/i, '_400x400$1');
            }
            const who = (user.name ? user.name + (user.screen_name ? ' (@' + user.screen_name + ')' : '') : null);
            return { ok: true, url: u, title: who ? (who + ' on X') : 'Post on X', desc: String(xj.text || '').slice(0, 400) || null, img: img || null };
          }
        } finally {
          clearTimeout(tx);
        }
      }
    } catch (_) {}
    const ctrl = new AbortController();
    const t = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 8000);
    try {
      const res = await fetch(u, {
        redirect: 'follow', signal: ctrl.signal,
        headers: { 'User-Agent': YT_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }
      });
      const ct = String((res.headers && res.headers.get('content-type')) || '');
      if (ct && !/html|text/i.test(ct)) return { ok: true, url: u, title: null, desc: null, nonHtml: true };
      const buf = Buffer.from(await res.arrayBuffer());
      // Some pages (YouTube channels) put <title>/meta deep in the markup.
      const html = buf.slice(0, 1000000).toString('utf8');
      const pick = (re) => {
        const m = html.match(re);
        return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 400) : null;
      };
      const dec = (s) => s ? s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'") : s;
      const title = dec(pick(/<title[^>]*>([^<]{1,200})<\/title>/i)) ||
        dec(pick(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']{1,200})/i)) ||
        dec(pick(/<meta[^>]+content=["']([^"']{1,200})["'][^>]*property=["']og:title["']/i));
      const desc = dec(pick(/<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']{1,400})/i)) ||
        dec(pick(/<meta[^>]+content=["']([^"']{1,400})["'][^>]*property=["']og:description["']/i)) ||
        dec(pick(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']{1,400})/i)) ||
        dec(pick(/<meta[^>]+content=["']([^"']{1,400})["'][^>]*name=["']description["']/i));
      // Preview image: og:image when present; YouTube watch/shorts links get
      // the video thumbnail without fetching anything extra.
      let img = dec(pick(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']{1,500})/i)) ||
        dec(pick(/<meta[^>]+content=["']([^"']{1,500})["'][^>]*property=["']og:image["']/i));
      try {
        const ym = u.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
        if (ym && ym[1]) img = 'https://i.ytimg.com/vi/' + ym[1] + '/hqdefault.jpg';
      } catch (_) {}
      return { ok: true, url: u, title, desc, img: img || null };
    } finally {
      clearTimeout(t);
    }
  } catch (_) {
    return { ok: false };
  }
});

ipcMain.handle('yt-vod-chat', async (_e, videoId) => {
  try {
    const vid = String(videoId || '').trim();
    if (!/^[A-Za-z0-9_-]{6,}$/.test(vid)) return { ok: false, error: 'bad video id' };
    const w = await ytWatchData(vid);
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
    if (!w.apiKey || !w.context) return { ok: false, error: 'page data missing' };
    const res = await fetch('https://www.youtube.com/youtubei/v1/live_chat/get_live_chat_replay?key=' + encodeURIComponent(w.apiKey) + '&prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': YT_UA },
      body: JSON.stringify({ context: w.context, continuation: cont })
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
    if (/^UC[A-Za-z0-9_-]{10,}$/.test(t)) url = 'https://www.youtube.com/channel/' + t;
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

ipcMain.handle('get-settings', () => ({ ...settings }));ipcMain.handle('set-settings', (_evt, partial) => {
  if (!partial || typeof partial !== 'object') return { ...settings };
  settings = { ...settings, ...partial };
  saveSettings(settings);
  applyLoginItem();
  if (mainWindow) mainWindow.webContents.send('settings-changed', settings);
  return { ...settings };
});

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
      if (/accounts\.google\.com|accounts\.youtube\.com|youtube\.com\/(?:signin|live_chat)|twitch\.tv\/login|kick\.com\/login|google\.com\/(?:ServiceLogin|accounts)/i.test(u)) {
        return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, title: 'Sign in' } };
      }
      if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) {
        try { shell.openExternal(u).catch(() => {}); } catch (_) {}
      }
      return { action: 'deny' };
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
  port: serverPort || 19234
}));

ipcMain.handle('oauth-status', () => ({
  twitch: !!(tokens.twitch && tokens.twitch.access_token),
  youtube: !!(tokens.youtube && tokens.youtube.access_token),
  spotify: !!(tokens.spotify && tokens.spotify.access_token)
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
      scopes: 'user:read:follows user:write:chat user:manage:follows channel:read:predictions channel:read:polls channel:read:hype_train'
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
  const redirectUri = `http://localhost:${serverPort}/oauth/youtube/callback`;
  oauthPending.youtube = { verifier, redirectUri };
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', cid);
  auth.searchParams.set('redirect_uri', redirectUri);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl');
  auth.searchParams.set('access_type', 'offline');
  auth.searchParams.set('prompt', 'consent');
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
  const redirectUri = `http://127.0.0.1:${serverPort}/oauth/spotify/callback`;
  oauthPending.spotify = { verifier, redirectUri };
  const auth = new URL('https://accounts.spotify.com/authorize');
  auth.searchParams.set('client_id', cid);   // settings value or the built-in one
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('redirect_uri', redirectUri);
  auth.searchParams.set('scope', SPOTIFY_SCOPES);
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
ipcMain.handle('import-twitch-follows', async () => {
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
    } while (cursor && follows.length < 500);
    return { ok: true, follows, count: follows.length };
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort/i.test(msg)) return { ok: false, error: 'Twitch timed out — check connection and retry' };
    return { ok: false, error: msg };
  }
});

ipcMain.handle('import-youtube-subs', async () => {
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
    } while (pageToken && channels.length < 500);
    return { ok: true, channels, count: channels.length };
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort/i.test(msg)) return { ok: false, error: 'YouTube timed out — check connection and retry' };
    return { ok: false, error: msg };
  }
});

const CRASH_LOG = path.join(app.getPath('userData'), 'deck-crash.log');
function logCrash(msg) {
  try {
    let prev = '';
    try { prev = fs.readFileSync(CRASH_LOG, 'utf8'); } catch (_) {}
    if (prev.length > 200 * 1024) prev = prev.slice(-150 * 1024);
    fs.writeFileSync(CRASH_LOG, prev + new Date().toISOString() + ' ' + String(msg).slice(0, 500) + '\n', 'utf8');
  } catch (_) {}
}
process.on('uncaughtException', (err) => {
  try {
    logCrash('uncaughtException: ' + String((err && err.stack) || err).slice(0, 800));
    try {
      const { dialog } = require('electron');
      dialog.showErrorBox('Deck hit a problem', 'Logged to deck-crash.log. The app will try to keep running.');
    } catch (_) {}
  } catch (_) {}
});
process.on('unhandledRejection', (reason) => {
  try { logCrash('unhandledRejection: ' + String(reason).slice(0, 500)); } catch (_) {}
});

// Single instance: second launch focuses us and forwards any URLs instead of
// opening a duplicate window (which also fights over the user-data lock).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        const urls = collectLaunchUrls(argv);
        urls.forEach((u, k) => setTimeout(() => {
          try { mainWindow.webContents.send('open-live-url', { url: u }); } catch (_) {}
        }, 400 + k * 400));
        forwardLaunchFiles(collectLaunchFiles(argv));
      }
    } catch (_) {}
  });
  // deck:// links: deck://open?url=<encoded>  (registered for packaged builds)
  try {
    if (app.isPackaged) app.setAsDefaultProtocolClient('deck');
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
        if (DECK_MEDIA_EXTS.some(e => low.endsWith(e)) && fs.existsSync(p)) out.push({ kind: 'media', path: p, url: deckFileUrl(p) });
      } catch (_) {}
    });
  } catch (_) {}
  return out;
}
function forwardLaunchFiles(files) {
  try {
    if (!mainWindow || mainWindow.isDestroyed() || !files.length) return;
    // Several files opened together from Explorer: play the first, queue the rest.
    const local = files.filter(f => f.kind === 'media' && f.path && !/\.(m3u8|mpd)$/i.test(f.path));
    if (local.length > 1) {
      setTimeout(() => { try { mainWindow.webContents.send('open-local-files', { paths: local.map(f => f.path) }); } catch (_) {} }, 400);
      files = files.filter(f => local.indexOf(f) < 0);
    }
    files.forEach((f, k) => setTimeout(() => {
      try {
        if (f.kind === 'playlist') mainWindow.webContents.send('open-playlist-file', { content: String(f.content || '').slice(0, 200000), name: path.basename(f.path) });
        else mainWindow.webContents.send('open-live-url', { url: f.url });
      } catch (_) {}
    }, 400 + k * 400));
  } catch (_) {}
}
function normalizeLaunchUrl(raw) {
  try {
    const s = String(raw || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^deck:\/\//i.test(s)) {
      const inner = s.replace(/^deck:\/\//i, '');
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
    forwardLaunchFiles(collectLaunchFiles(process.argv).concat(pendingLaunchFiles.splice(0)));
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
      const { shell } = require('electron');
      const exe = process.execPath || '';
      if (!/deck\.exe$/i.test(exe)) return;
      const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Deck.lnk');
      let cur = null;
      try { cur = shell.readShortcutLink(link); } catch (_) {}
      if (cur && cur.target) return;
      shell.writeShortcutLink(link, 'create', { target: exe, appUserModelId: 'app.deck.player', description: 'Deck' });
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
  else if (mainWindow) mainWindow.show();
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
function workAreaFor(win) {
  try {
    const bounds = win && !win.isDestroyed() ? win.getBounds() : null;
    const disp = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
    return disp.workArea;
  } catch (_) {
    return { x: 0, y: 0, width: 1280, height: 900 };
  }
}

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
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    const w = Math.max(480, Math.round(Number(bounds.width) || 1280));
    const h = Math.max(320, Math.round(Number(bounds.height) || 900));
    const x = Number.isFinite(bounds.x) ? Math.round(bounds.x) : mainWindow.getBounds().x;
    const y = Number.isFinite(bounds.y) ? Math.round(bounds.y) : mainWindow.getBounds().y;
    mainWindow.setBounds({ x, y, width: w, height: h });
    if (bounds.maximized) { try { mainWindow.maximize(); } catch (_) {} }
    return { ok: true, bounds: mainWindow.getBounds() };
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
        return { ok: true, mode: 'restore', wasMini };
      default: return { ok: false, error: 'unknown snap mode' };
    }
    if (b) mainWindow.setBounds(b);
    return { ok: true, mode: String(mode), bounds: mainWindow.getBounds(), wasMini };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});

// ——— Embed URL probe (used by the slot health watchdog for 404/403 embeds) ———
ipcMain.handle('probe-url', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { ok: false, error: 'bad url' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 8000);
  try {
    // Kick's API WAF blocks Chrome UAs from non-browser stacks — probe it
    // with the same neutral UA the app's API calls use.
    const ua = /kick\.com\/api\//i.test(url)
      ? 'DeckPlayer/1.0'
      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': ua }
    });
    let body = '';
    try { body = (await res.text()).slice(0, 4000); } catch (_) {}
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
    const filt = { urls: ['*://*.cloudfront.net/*m3u8*'] };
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
          if (/\/v1\/master\//i.test(url) && /\.m3u8/i.test(url) && code === 200) {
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
      win.webContents.on('did-fail-load', (_ev, code) => {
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
  return `http://127.0.0.1:${serverPort}/?deckwindow=${encodeURIComponent(mode)}`;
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
        if (url && !url.startsWith(`http://127.0.0.1:${serverPort}`)) e.preventDefault();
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
  vod: { title: 'Deck — VOD browser', w: 980, h: 720, minW: 560, minH: 480 },
  related: { title: 'Deck — Up next', w: 560, h: 720, minW: 340, minH: 420 },
  history: { title: 'Deck — History & stats', w: 820, h: 700, minW: 480, minH: 420 },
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
        if (!win || win.isDestroyed()) return;
        const b = win.getBounds();
        const all = loadPanelBounds();
        all[panel] = { x: b.x, y: b.y, width: b.width, height: b.height };
        savePanelBounds(all);
      } catch (_) {}
    };
    const deb = () => { try { clearTimeout(t); } catch (_) {} t = setTimeout(save, 600); };
    win.on('move', deb);
    win.on('resize', deb);
  } catch (_) {}
}
function panelWindowTarget(panel, params) {
  let q = `http://127.0.0.1:${serverPort}/?deckwindow=panel&panel=${encodeURIComponent(panel)}`;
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
      icon: appIcon.isEmpty() ? undefined : appIcon,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: true,
        preload: path.join(__dirname, 'preload.js')
      }
    });
    panelWindows.set(panel, win);
    rememberPanelBounds(panel, win);
    deckTrackChildWindow(win);
    places.track('panel:' + panel, win, { kind: 'panel', payload: { url: payload && payload.url, channel: payload && payload.channel, platform: payload && payload.platform, search: payload && payload.search, slot: payload && payload.slot } });
    { const sp = places.get('panel:' + panel); if (sp && sp.top) { try { win.setAlwaysOnTop(true, 'floating'); } catch (_) {} } }
    win.loadURL(panelWindowTarget(panel, payload));
    try {
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (e, url) => {
        if (url && !url.startsWith(`http://127.0.0.1:${serverPort}`)) e.preventDefault();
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
    if (panel) {
      const w = panelWindows.get(String(panel));
      if (w && !w.isDestroyed()) w.close();
      panelWindows.delete(String(panel));
    } else {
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
    const w = panelWindows.get(String(panel));
    if (!w || w.isDestroyed()) return { ok: false, error: 'panel not open' };
    const next = typeof on === 'boolean' ? on : !w.isAlwaysOnTop();
    try { w.setAlwaysOnTop(next, 'floating'); } catch (_) { try { w.setAlwaysOnTop(next); } catch (__) {} }
    return { ok: true, onTop: w.isAlwaysOnTop() };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
});

// Move any Deck window to the next display (same size, centered work area).
// Native dragging already crosses screens; this is the one-click / hotkey path.
ipcMain.handle('move-window-display', (_e, target) => {
  try {
    const t = String(target || 'main');
    let win = null;
    if (t === 'main') win = mainWindow;
    else if (t === 'wall' || t === 'control') win = deckWindow;
    else if (t.indexOf('panel:') === 0) win = panelWindows.get(t.slice(6)) || null;
    else if (t.indexOf('pip:') === 0) win = pipWindows.get(t.slice(4)) || null;
    if (!win || win.isDestroyed()) return { ok: false, error: 'window not open' };
    let displays = [];
    try { displays = screen.getAllDisplays(); } catch (_) {}
    if (!displays || displays.length < 2) return { ok: false, error: 'Only one display detected' };
    const cur = win.getBounds();
    const ccx = cur.x + Math.round(cur.width / 2), ccy = cur.y + Math.round(cur.height / 2);
    let idx = 0;
    displays.forEach((d, i) => {
      const w = d.workArea;
      if (ccx >= w.x && ccx < w.x + w.width && ccy >= w.y && ccy < w.y + w.height) idx = i;
    });
    const next = displays[(idx + 1) % displays.length].workArea;
    win.setBounds({
      x: next.x + Math.max(0, Math.round((next.width - cur.width) / 2)),
      y: next.y + Math.max(0, Math.round((next.height - cur.height) / 2)),
      width: Math.min(cur.width, next.width),
      height: Math.min(cur.height, next.height)
    });
    try { win.focus(); } catch (_) {}
    return { ok: true, display: (idx + 1) % displays.length, displays: displays.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 160) };
  }
});
// Main window broadcasts its slot/layout state → relay to the second window
// and every open panel window (related panels follow the active slot).
ipcMain.on('deck-state', (_e, state) => {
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
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('deck-remote-cmd', cmd);
  } catch (_) {}
});

app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch (_) {}
  try { pipWindows.forEach(w => { if (w && !w.isDestroyed()) w.close(); }); } catch (_) {}
  try { if (deckWindow && !deckWindow.isDestroyed()) deckWindow.close(); } catch (_) {}
  try { panelWindows.forEach(w => { if (w && !w.isDestroyed()) w.close(); }); } catch (_) {}
});

