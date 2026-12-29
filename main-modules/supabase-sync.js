'use strict';

// Multi-device encrypted delta cloud sync backed by Supabase (free tier).
// - Zero external npm dependencies (uses Node crypto, zlib, http, fetch).
// - Client-side E2EE: scrypt (N=16384, r=8, p=1) + gzip + AES-256-GCM.
// - Delta sync: fetches lightweight metadata (~1 KB) first, only transfers
//   buckets whose content_hash changed, staying far below the 5 GB/mo egress cap.
// - Per-device exclusions: UI scale, window bounds, folder paths, local REST
//   token, caches, website cookie jars, and local media files stay per-device.
// - OAuth refresh-rotation safeguard: pulls fresh `secrets_oauth` before
//   refreshing rotating tokens (Twitch/Spotify/Kick) and pushes immediately after.

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const ENC_PREFIX = 'e2e:v1:';
const LOCAL_ENC_PREFIX = 'enc:v1:';
const MAX_BUCKET_BYTES = 15 * 1024 * 1024; // 15 MB compressed safety ceiling per bucket
const AI_USAGE_SYNC_MIN_MS = 30 * 60 * 1000; // throttle heavy AI usage log pushes
const FREE_TIER_DAILY_EGRESS_CAP_BYTES = 100 * 1024 * 1024; // 100 MB/day auto-sync guard (keeps Free Plan < 3 GB/mo)
const BUCKET_PUSH_COOLDOWN_MS = {
  yt_cookies: 6 * 60 * 60 * 1000,
  twitch_cookies: 6 * 60 * 60 * 1000,
  kick_cookies: 6 * 60 * 60 * 1000,
  ai_usage: AI_USAGE_SYNC_MIN_MS,
  ai_meta: 10 * 60 * 1000,
  extra_main: 10 * 60 * 1000,
  layouts: 5 * 60 * 1000,
  history: 3 * 60 * 1000,
  resume: 2 * 60 * 1000
};
const MAX_SYNC_AI_USAGE_EVENTS = 2000;
const VERIFY_SENTINEL = 'deck-cloud-sync-v1';

const PER_DEVICE_SETTINGS_KEYS = new Set([
  'uiScale',
  'startWithWindows',
  'openAtLogin',
  'startMinimized',
  'minimizeToTray',
  'mediaSaveDir',
  'mediaAskLastDir',
  'lanTransferDir',
  'deviceDisplayName',
  'localFolders',
  'watchedFolders',
  'restApiToken'
]);

const SYNCED_STATIC_SECRET_SETTINGS_KEYS = [
  'twitchClientSecret',
  'youtubeApiKey',
  'youtubeClientSecret',
  'spotifyClientSecret',
  'kickClientSecret',
  'aiKey',
  'aiVaultJson'
];

const EXTRA_MAIN_FILES = [
  'offline.json',
  'media-relinks.json',
  'deck-yt-handles.json',
  'skip-web-cache.json'
];

const TORRENT_EXTRA_EXCLUDE = new Set([
  'deck-torrent-settings.json' // contains qBittorrent/Jackett logins (opt-in secret)
]);

const SCHEMA_SQL = `-- Deck Multi-Device Cloud Sync Schema (Supabase Free Tier)
create table if not exists public.deck_sync_meta (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kdf_salt text not null,
  kdf_params jsonb not null default '{"n":16384,"r":8,"p":1}'::jsonb,
  enc_check text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.deck_sync_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket text not null,
  revision bigint not null default 1,
  content_hash text not null,
  ciphertext text not null,
  byte_size integer not null default 0,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket)
);

create index if not exists deck_sync_items_user_updated_idx
  on public.deck_sync_items (user_id, updated_at desc);

alter table public.deck_sync_meta enable row level security;
alter table public.deck_sync_items enable row level security;

drop policy if exists "deck_sync_meta_owner" on public.deck_sync_meta;
create policy "deck_sync_meta_owner"
  on public.deck_sync_meta for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "deck_sync_items_owner" on public.deck_sync_items;
create policy "deck_sync_items_owner"
  on public.deck_sync_items for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;

function deriveKeyAsync(passphrase, saltB64, params) {
  const pw = Buffer.from(String(passphrase || ''), 'utf8');
  const salt = Buffer.from(String(saltB64 || ''), 'base64');
  const p = params && typeof params === 'object' ? params : {};
  const N = Number(p.n) || 16384;
  const r = Number(p.r) || 8;
  const parallel = Number(p.p) || 1;
  return new Promise((resolve, reject) => {
    crypto.scrypt(pw, salt, 32, { N, r, p: parallel, maxmem: 64 * 1024 * 1024 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(typeof input === 'string' ? input : JSON.stringify(input)).digest('hex');
}

function encryptPayload(obj, keyBuf) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const gz = zlib.gzipSync(json, { level: 6 });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const ct = Buffer.concat([cipher.update(gz), cipher.final()]);
  const tag = cipher.getAuthTag();
  const encoded = ENC_PREFIX + iv.toString('base64') + '.' + tag.toString('base64') + '.' + ct.toString('base64');
  return { ciphertext: encoded, byteSize: Buffer.byteLength(encoded, 'utf8') };
}

function decryptPayload(encoded, keyBuf) {
  const s = String(encoded || '');
  if (!s.startsWith(ENC_PREFIX)) throw new Error('Unsupported encrypted sync format');
  const parts = s.slice(ENC_PREFIX.length).split('.');
  if (parts.length !== 3) throw new Error('Corrupt encrypted sync payload');
  const iv = Buffer.from(parts[0], 'base64');
  const tag = Buffer.from(parts[1], 'base64');
  const ct = Buffer.from(parts[2], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
  decipher.setAuthTag(tag);
  const gz = Buffer.concat([decipher.update(ct), decipher.final()]);
  const raw = zlib.gunzipSync(gz);
  return JSON.parse(raw.toString('utf8'));
}

function normalizeProjectUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch (_) { throw new Error('Enter a valid Supabase Project URL (https://xxxx.supabase.co).'); }
  const isLocal = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (u.protocol !== 'https:' && !(isLocal && u.protocol === 'http:')) {
    throw new Error('Supabase Project URL must use https:// (http:// is allowed only for localhost testing).');
  }
  return u.origin;
}

function monthKeyNow(nowMs) {
  const d = new Date(nowMs || Date.now());
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
}

function dayKeyNow(nowMs) {
  const d = new Date(nowMs || Date.now());
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

function classifyNetworkError(err, status, bodyText) {
  const msg = String((err && err.message) || bodyText || err || '');
  if (status === 540 || /project.*paused|paused.*inactiv/i.test(msg)) {
    return {
      paused: true,
      message: 'Your Supabase project looks paused (7 days of inactivity). Wake it at supabase.com/dashboard — your local data is safe and will sync once awake.'
    };
  }
  if (status === 401 || status === 403) {
    return { paused: false, authError: true, message: 'Supabase session expired or unauthorized. Sign in again in Settings ▸ Backups.' };
  }
  if (status === 404 && /deck_sync_/i.test(msg)) {
    return { paused: false, schemaMissing: true, message: 'Sync tables not found in Supabase yet. Copy the SQL setup and run it once in your Supabase SQL Editor.' };
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|fetch failed|abort|network/i.test(msg)) {
    return { paused: false, offline: true, message: 'Offline or Supabase unreachable (if unused for 7+ days, check supabase.com/dashboard in case the free project paused). Changes are queued locally.' };
  }
  return { paused: false, message: msg.slice(0, 240) || ('Supabase HTTP ' + (status || 'error')) };
}

function mergeOAuthPayloads(localOAuth, remoteOAuth) {
  const out = {};
  const providers = ['twitch', 'youtube', 'spotify', 'kick'];
  for (const p of providers) {
    const l = localOAuth && localOAuth[p] && typeof localOAuth[p] === 'object' ? localOAuth[p] : null;
    const r = remoteOAuth && remoteOAuth[p] && typeof remoteOAuth[p] === 'object' ? remoteOAuth[p] : null;
    if (l && !r) { out[p] = l; continue; }
    if (r && !l) { out[p] = r; continue; }
    if (!l && !r) continue;
    const lt = Number(l.updatedAt || l.expires_at || 0);
    const rt = Number(r.updatedAt || r.expires_at || 0);
    const le = Number(l.expires_at || 0);
    const re = Number(r.expires_at || 0);
    // Prefer whichever entry has a strictly newer updatedAt, breaking ties by later expires_at.
    if (rt > lt || (rt === lt && re > le)) out[p] = r;
    else out[p] = l;
  }
  return out;
}

function mergeStaticSecrets(localSec, remoteSec, preferRemote) {
  const l = localSec && typeof localSec === 'object' ? localSec : {};
  const r = remoteSec && typeof remoteSec === 'object' ? remoteSec : {};
  const out = {
    settings: Object.assign({}, preferRemote ? l.settings : r.settings, preferRemote ? r.settings : l.settings),
    subs: Object.assign({}, preferRemote ? l.subs : r.subs, preferRemote ? r.subs : l.subs),
    scrobble: Object.assign({}, preferRemote ? l.scrobble : r.scrobble, preferRemote ? r.scrobble : l.scrobble),
    torrentSettings: preferRemote ? (r.torrentSettings || l.torrentSettings || null) : (l.torrentSettings || r.torrentSettings || null)
  };
  // Never wipe a populated local secret with an empty remote string on merge
  for (const k of Object.keys(l.settings || {})) {
    if (!out.settings[k] && l.settings[k]) out.settings[k] = l.settings[k];
  }
  for (const k of Object.keys(r.settings || {})) {
    if (!out.settings[k] && r.settings[k]) out.settings[k] = r.settings[k];
  }
  return out;
}

function mergeExtraMain(localEx, remoteEx, preferRemote) {
  const l = localEx && typeof localEx === 'object' ? localEx : {};
  const r = remoteEx && typeof remoteEx === 'object' ? remoteEx : {};
  const files = Object.assign({}, preferRemote ? l.files : r.files, preferRemote ? r.files : l.files);
  // Special-case smart merge for object maps like media-relinks / deck-yt-handles
  for (const name of ['media-relinks.json', 'deck-yt-handles.json', 'skip-web-cache.json']) {
    if (l.files && l.files[name] && r.files && r.files[name] &&
        typeof l.files[name] === 'object' && !Array.isArray(l.files[name]) &&
        typeof r.files[name] === 'object' && !Array.isArray(r.files[name])) {
      files[name] = Object.assign({}, preferRemote ? l.files[name] : r.files[name], preferRemote ? r.files[name] : l.files[name]);
    }
  }
  return { files };
}

function create(deps) {
  const userDataDir = deps.userDataDir;
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const nowFn = deps.nowFn || (() => Date.now());
  const safeStore = deps.safeStorage || {
    canUse: () => false,
    encrypt: (s) => s,
    decrypt: (s) => ({ value: s, pending: false })
  };
  const getSettings = deps.getSettings || (() => ({}));
  const saveSettingsPatch = deps.saveSettingsPatch || (() => {});
  const getOAuthTokens = deps.getOAuthTokens || (() => ({}));
  const saveOAuthTokens = deps.saveOAuthTokens || (() => {});
  const getYtCookies = deps.getYtCookies || null;
  const setYtCookies = deps.setYtCookies || null;
  const getTwitchCookies = deps.getTwitchCookies || null;
  const setTwitchCookies = deps.setTwitchCookies || null;
  const getKickCookies = deps.getKickCookies || null;
  const setKickCookies = deps.setKickCookies || null;
  const COOKIE_BUCKET_HANDLERS = {
    yt_cookies: { get: getYtCookies, set: setYtCookies },
    twitch_cookies: { get: getTwitchCookies, set: setTwitchCookies },
    kick_cookies: { get: getKickCookies, set: setKickCookies }
  };
  const getScrobbleConfig = deps.getScrobbleConfig || (() => null);
  const saveScrobbleTokens = deps.saveScrobbleTokens || (() => {});
  const openAuthWindow = deps.openAuthWindow || null;
  const onStatusChange = deps.onStatusChange || (() => {});
  const log = typeof deps.log === 'function' ? deps.log : (_lvl, _tag, ...args) => { try { console.warn('[cloud-sync]', ...args); } catch (_) {} };

  function mergeAiUsageData(localData, remoteData) {
    const l = (localData && typeof localData === 'object') ? localData : {};
    const r = (remoteData && typeof remoteData === 'object') ? remoteData : {};
    const base = Object.assign({}, l, r);
    const lEvents = Array.isArray(l.events) ? l.events : [];
    const rEvents = Array.isArray(r.events) ? r.events : [];
    const byKey = new Map();
    const keyOf = (ev, i) => {
      if (!ev || typeof ev !== 'object') return 'raw:' + i;
      if (ev.id) return 'id:' + String(ev.id);
      return [ev.ts || ev.at || 0, ev.provider || '', ev.model || '', ev.feature || '', ev.status || '', ev.promptTokens || 0, ev.completionTokens || 0].join('|');
    };
    for (let i = 0; i < lEvents.length; i++) byKey.set(keyOf(lEvents[i], i), lEvents[i]);
    for (let i = 0; i < rEvents.length; i++) {
      const k = keyOf(rEvents[i], i);
      if (!byKey.has(k)) byKey.set(k, rEvents[i]);
    }
    const merged = Array.from(byKey.values()).sort((a, b) => (Number(a && (a.ts || a.at)) || 0) - (Number(b && (b.ts || b.at)) || 0));
    base.events = merged.length > MAX_SYNC_AI_USAGE_EVENTS ? merged.slice(-MAX_SYNC_AI_USAGE_EVENTS) : merged;
    return base;
  }

  const statePath = path.join(userDataDir, 'deck-sync-state.json');
  const stateBackupPath = statePath + '.bak';
  const backupDir = path.join(userDataDir, 'backups');

  function writeFileAtomicSync(targetPath, content, opts) {
    const o = opts || {};
    const mode = o.mode != null ? o.mode : 0o600;
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tmp = targetPath + '.tmp.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
    let fd = null;
    try {
      fd = fs.openSync(tmp, 'w', mode);
      fs.writeFileSync(fd, content, 'utf8');
      try { fs.fsyncSync(fd); } catch (_) {}
      fs.closeSync(fd);
      fd = null;
      fs.renameSync(tmp, targetPath);
    } catch (err) {
      if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} }
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
      throw err;
    }
  }

  function defaultState() {
    return {
      url: '',
      anonKey: '',
      deviceId: 'deck-' + crypto.randomBytes(6).toString('hex'),
      email: '',
      userId: '',
      enabled: false,
      includeSecrets: true,
      includeOAuth: true,
      includeTorrentLogins: false, // opt-in: qBittorrent/Jackett usually point to localhost
      includeAiUsage: false, // opt-in: deck-ai-usage.json can be multi-MB; synced in its own throttled bucket when enabled
      autoSyncSec: 300,
      accessToken: '',
      refreshToken: '',
      expiresAt: 0,
      derivedKeyB64: '',
      kdfSalt: '',
      kdfParams: { n: 16384, r: 8, p: 1 },
      hasPrePullBackup: false,
      lastSyncedAt: 0,
      lastCheckedAt: 0,
      lastError: '',
      paused: false,
      offline: false,
      buckets: {}, // { [bucket]: { revision, hash, updatedAt } }
      dirty: {},   // { [bucket]: true }
      stats: { monthKey: monthKeyNow(nowFn()), bytesUp: 0, bytesDown: 0, dayKey: dayKeyNow(nowFn()), dayBytesUp: 0, dayBytesDown: 0 }
    };
  }

  let state = defaultState();
  let syncInflight = null;
  let oauthRefreshInflight = null;
  let pendingSecretDisk = false;

  function applyLoadedRaw(raw) {
    const merged = Object.assign(defaultState(), raw);
    pendingSecretDisk = false;
    for (const k of ['accessToken', 'refreshToken', 'derivedKeyB64']) {
      if (typeof merged[k] === 'string' && merged[k].startsWith(LOCAL_ENC_PREFIX)) {
        const dec = safeStore.decrypt(merged[k]);
        if (dec.pending) pendingSecretDisk = true;
        merged[k] = dec.value || '';
      }
    }
    if (!merged.buckets || typeof merged.buckets !== 'object') merged.buckets = {};
    if (!merged.dirty || typeof merged.dirty !== 'object') merged.dirty = {};
    if (!merged.stats || merged.stats.monthKey !== monthKeyNow(nowFn())) {
      merged.stats = { monthKey: monthKeyNow(nowFn()), bytesUp: 0, bytesDown: 0 };
    }
    state = merged;
    return state;
  }

  function loadState() {
    let rawText = '';
    try {
      if (!fs.existsSync(statePath)) return state;
      rawText = fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '');
      const raw = JSON.parse(rawText);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Sync state JSON root is not an object');
      return applyLoadedRaw(raw);
    } catch (err) {
      try {
        if (fs.existsSync(statePath)) {
          const bak = statePath + '.corrupt.' + Date.now();
          fs.copyFileSync(statePath, bak);
        }
      } catch (_) {}
      // Attempt automatic recovery from the last-known-good rolling backup before resetting.
      try {
        if (fs.existsSync(stateBackupPath)) {
          const bakText = fs.readFileSync(stateBackupPath, 'utf8').replace(/^\uFEFF/, '');
          const bakRaw = JSON.parse(bakText);
          if (bakRaw && typeof bakRaw === 'object' && !Array.isArray(bakRaw)) {
            applyLoadedRaw(bakRaw);
            try { writeFileAtomicSync(statePath, bakText, { mode: 0o600 }); } catch (_) {}
            try { log('warn', 'cloud-sync', 'Recovered sync state from backup after primary file was unreadable'); } catch (_) {}
            return state;
          }
        }
      } catch (_) {}
      const isZeroed = !rawText || !/[^\u0000\s]/.test(rawText);
      const cleanErr = String((err && err.message) || err).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
      const msg = isZeroed
        ? 'Sync state file was corrupted (zeroed out after an unexpected shutdown) and reset (corrupt copy saved). Reconnect in Settings ▸ Backups — your cloud data is intact.'
        : 'Sync state file was unreadable and reset (corrupt copy saved): ' + cleanErr;
      state = defaultState();
      state.lastError = msg;
      try { log('warn', 'cloud-sync', msg); } catch (_) {}
    }
    return state;
  }

  function saveState() {
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      let priorRaw = {};
      try { if (fs.existsSync(statePath)) priorRaw = JSON.parse(fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '')) || {}; } catch (_) {}
      const out = Object.assign({}, state);
      const canEnc = safeStore.canUse();
      for (const k of ['accessToken', 'refreshToken', 'derivedKeyB64']) {
        const plain = String(out[k] || '');
        if (!plain && pendingSecretDisk && typeof priorRaw[k] === 'string' && priorRaw[k].startsWith(LOCAL_ENC_PREFIX)) {
          out[k] = priorRaw[k];
        } else if (plain) {
          // Never persist plaintext tokens/derived keys when OS credential encryption is unavailable.
          out[k] = canEnc ? safeStore.encrypt(plain) : '';
        } else {
          out[k] = '';
        }
      }
      const serialized = JSON.stringify(out, null, 2);
      writeFileAtomicSync(statePath, serialized, { mode: 0o600 });
      try { writeFileAtomicSync(stateBackupPath, serialized, { mode: 0o600 }); } catch (_) {}
    } catch (err) {
      try { log('warn', 'cloud-sync', 'saveState failed: ' + String((err && err.message) || err)); } catch (_) {}
    }
  }

  function ensureLoaded() {
    if (pendingSecretDisk && safeStore.canUse()) loadState();
  }

  function addBandwidth(up, down) {
    const mk = monthKeyNow(nowFn());
    const dk = dayKeyNow(nowFn());
    if (!state.stats || state.stats.monthKey !== mk) {
      state.stats = { monthKey: mk, bytesUp: 0, bytesDown: 0, dayKey: dk, dayBytesUp: 0, dayBytesDown: 0 };
    } else if (state.stats.dayKey !== dk) {
      state.stats.dayKey = dk;
      state.stats.dayBytesUp = 0;
      state.stats.dayBytesDown = 0;
    }
    const u = Math.max(0, Number(up) || 0);
    const d = Math.max(0, Number(down) || 0);
    state.stats.bytesUp += u;
    state.stats.bytesDown += d;
    state.stats.dayBytesUp = (Number(state.stats.dayBytesUp) || 0) + u;
    state.stats.dayBytesDown = (Number(state.stats.dayBytesDown) || 0) + d;
  }

  function getKeyBuf() {
    ensureLoaded();
    if (!state.derivedKeyB64) return null;
    try {
      const b = Buffer.from(state.derivedKeyB64, 'base64');
      return b.length === 32 ? b : null;
    } catch (_) { return null; }
  }

  function isBlockedByQaGuard(urlStr) {
    if (process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC !== '1') return false;
    try {
      const u = new URL(String(urlStr || ''));
      return u.hostname !== '127.0.0.1' && u.hostname !== 'localhost';
    } catch (_) {
      return true;
    }
  }

  function publicStatus() {
    ensureLoaded();
    const configured = !!(state.url && state.anonKey);
    const signedIn = !!(state.accessToken && state.userId);
    const unlocked = !!getKeyBuf();
    const qaBlocked = !!(state.url && isBlockedByQaGuard(state.url));
    return {
      configured,
      signedIn,
      unlocked,
      enabled: qaBlocked ? false : !!state.enabled,
      url: state.url || '',
      anonKeySet: !!state.anonKey,
      email: state.email || '',
      userId: state.userId || '',
      deviceId: state.deviceId,
      includeSecrets: !!state.includeSecrets,
      includeOAuth: !!state.includeOAuth,
      includeTorrentLogins: !!state.includeTorrentLogins,
      includeAiUsage: !!state.includeAiUsage,
      autoSyncSec: Number(state.autoSyncSec) || 60,
      lastSyncedAt: Number(state.lastSyncedAt) || 0,
      lastCheckedAt: Number(state.lastCheckedAt) || 0,
      lastError: state.lastError || '',
      paused: !!state.paused,
      offline: !!state.offline,
      dirtyCount: Object.keys(state.dirty || {}).length,
      bucketCount: Object.keys(state.buckets || {}).length,
      buckets: Object.fromEntries(Object.entries(state.buckets || {}).map(([k, v]) => [k, {
        revision: Number(v && v.revision) || 0,
        byteSize: Number(v && v.byteSize) || 0,
        updatedAt: (v && v.updatedAt) || ''
      }])),
      stats: Object.assign({ monthKey: monthKeyNow(nowFn()), bytesUp: 0, bytesDown: 0 }, state.stats || {})
    };
  }

  function emitStatus() {
    try { onStatusChange(publicStatus()); } catch (_) {}
  }

  async function sbFetch(relPath, opts) {
    ensureLoaded();
    if (!state.url || !state.anonKey) throw new Error('Configure your Supabase Project URL and Anon Key first.');
    if (isBlockedByQaGuard(state.url)) {
      throw new Error('Remote Cloud Sync blocked by DECK_DISABLE_REMOTE_CLOUD_SYNC=1.');
    }
    const o = opts || {};
    const headers = Object.assign({
      apikey: state.anonKey,
      Accept: 'application/json'
    }, o.headers || {});
    if (o.auth !== false && state.accessToken) {
      headers.Authorization = 'Bearer ' + state.accessToken;
    }
    const bodyStr = o.body != null ? (typeof o.body === 'string' ? o.body : JSON.stringify(o.body)) : undefined;
    if (bodyStr != null && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (bodyStr != null) addBandwidth(Buffer.byteLength(bodyStr, 'utf8'), 0);

    let res;
    try {
      res = await fetchFn(state.url + relPath, {
        method: o.method || 'GET',
        headers,
        body: bodyStr,
        signal: AbortSignal.timeout ? AbortSignal.timeout(o.timeoutMs || 20000) : undefined
      });
    } catch (err) {
      const info = classifyNetworkError(err, 0, '');
      state.offline = !!info.offline;
      state.paused = !!info.paused;
      state.lastError = info.message;
      saveState();
      emitStatus();
      const e = new Error(info.message);
      e.syncInfo = info;
      throw e;
    }

    const text = await res.text().catch(() => '');
    addBandwidth(0, Buffer.byteLength(text, 'utf8'));
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}

    if (!res.ok) {
      const errMsg = (json && (json.msg || json.error_description || json.message || json.error)) || text || ('HTTP ' + res.status);
      const info = classifyNetworkError(null, res.status, String(errMsg));
      state.paused = !!info.paused;
      state.offline = !!info.offline;
      state.lastError = info.message;
      saveState();
      emitStatus();
      const e = new Error(info.message);
      e.status = res.status;
      e.syncInfo = info;
      throw e;
    }

    state.paused = false;
    state.offline = false;
    return { status: res.status, json, text };
  }

  async function ensureAuthToken() {
    ensureLoaded();
    if (!state.accessToken) throw new Error('Sign in to Supabase first.');
    if (state.expiresAt && nowFn() < state.expiresAt - 60000) return state.accessToken;
    if (!state.refreshToken) return state.accessToken;
    const { json } = await sbFetch('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      auth: false,
      body: { refresh_token: state.refreshToken }
    });
    if (!json || !json.access_token) throw new Error('Could not refresh Supabase session — sign in again.');
    applyAuthSession(json);
    return state.accessToken;
  }

  function applyAuthSession(json) {
    if (!json || !json.access_token) return;
    state.accessToken = String(json.access_token);
    if (json.refresh_token) state.refreshToken = String(json.refresh_token);
    const expiresIn = Number(json.expires_in) || 3600;
    state.expiresAt = nowFn() + expiresIn * 1000;
    if (json.user && json.user.id) state.userId = String(json.user.id);
    if (json.user && json.user.email) state.email = String(json.user.email);
    state.lastError = '';
    saveState();
    emitStatus();
  }

  function configure(cfg) {
    ensureLoaded();
    const c = cfg || {};
    if (c.url !== undefined) {
      const nextUrl = c.url ? normalizeProjectUrl(c.url) : '';
      if (nextUrl !== state.url) {
        // Switching project resets auth/meta pointers safely
        state.url = nextUrl;
        state.accessToken = '';
        state.refreshToken = '';
        state.expiresAt = 0;
        state.userId = '';
        state.buckets = {};
        state.kdfSalt = '';
      }
    }
    if (c.anonKey !== undefined) state.anonKey = String(c.anonKey || '').trim();
    if (typeof c.enabled === 'boolean') state.enabled = c.enabled;
    if (typeof c.includeSecrets === 'boolean') state.includeSecrets = c.includeSecrets;
    if (typeof c.includeOAuth === 'boolean') state.includeOAuth = c.includeOAuth;
    if (typeof c.includeTorrentLogins === 'boolean') state.includeTorrentLogins = c.includeTorrentLogins;
    if (typeof c.includeAiUsage === 'boolean') state.includeAiUsage = c.includeAiUsage;
    if (c.autoSyncSec !== undefined) {
      const s = Number(c.autoSyncSec);
      if (Number.isFinite(s) && s >= 15 && s <= 3600) state.autoSyncSec = Math.round(s);
    }
    state.lastError = '';
    saveState();
    emitStatus();
    return { ok: true, status: publicStatus() };
  }

  async function testConnection() {
    ensureLoaded();
    if (!state.url || !state.anonKey) return { ok: false, error: 'Enter your Supabase Project URL and Anon Key first.' };
    try {
      await sbFetch('/auth/v1/settings', { method: 'GET', auth: false });
      state.lastError = '';
      state.paused = false;
      state.offline = false;
      saveState();
      emitStatus();
      return { ok: true, status: publicStatus() };
    } catch (e) {
      return { ok: false, error: e.message, paused: !!(e.syncInfo && e.syncInfo.paused), status: publicStatus() };
    }
  }

  async function sendOtp(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, error: 'Enter a valid email address.' };
    try {
      await sbFetch('/auth/v1/otp', {
        method: 'POST',
        auth: false,
        body: { email: clean, create_user: true }
      });
      state.email = clean;
      state.lastError = '';
      saveState();
      emitStatus();
      return { ok: true, message: 'Check your email for the 6-digit Supabase sign-in code (note: Supabase free tier limits built-in email to ~2/hour; you can also use Email + Password or Google sign-in).' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async function verifyOtp(email, code) {
    const clean = String(email || state.email || '').trim().toLowerCase();
    const tok = String(code || '').trim();
    if (!clean || !tok) return { ok: false, error: 'Enter both your email and the 6-digit code.' };
    try {
      const { json } = await sbFetch('/auth/v1/verify', {
        method: 'POST',
        auth: false,
        body: { email: clean, token: tok, type: 'email' }
      });
      if (!json || !json.access_token) return { ok: false, error: 'Verification succeeded without a session token.' };
      applyAuthSession(json);
      return { ok: true, status: publicStatus() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async function signInPassword(email, password, createAccount) {
    const clean = String(email || '').trim().toLowerCase();
    const pw = String(password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, error: 'Enter a valid email address.' };
    if (pw.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    try {
      if (createAccount) {
        const { json } = await sbFetch('/auth/v1/signup', {
          method: 'POST',
          auth: false,
          body: { email: clean, password: pw }
        });
        if (json && json.access_token) {
          applyAuthSession(json);
          return { ok: true, status: publicStatus() };
        }
        state.email = clean;
        saveState();
        return { ok: true, needsConfirm: true, message: 'Account created — check your email to confirm, or disable "Confirm email" in Supabase Auth settings for instant sign-in.', status: publicStatus() };
      }
      const { json } = await sbFetch('/auth/v1/token?grant_type=password', {
        method: 'POST',
        auth: false,
        body: { email: clean, password: pw }
      });
      if (!json || !json.access_token) return { ok: false, error: 'Sign-in returned no session token.' };
      applyAuthSession(json);
      return { ok: true, status: publicStatus() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async function signInGoogle() {
    ensureLoaded();
    if (!state.url || !state.anonKey) return { ok: false, error: 'Configure your Supabase Project URL and Anon Key first.' };
    if (!openAuthWindow) return { ok: false, error: 'OAuth sign-in window is unavailable in this runtime.' };
    return new Promise((resolve) => {
      let settled = false;
      let closeAuthWin = null;
      const done = (res) => {
        if (settled) return;
        settled = true;
        try { server.close(); } catch (_) {}
        try { if (typeof closeAuthWin === 'function') closeAuthWin(); } catch (_) {}
        resolve(res);
      };
      const finishToken = crypto.randomBytes(24).toString('hex');
      const server = http.createServer((req, res) => {
        try {
          const u = new URL(req.url || '/', 'http://127.0.0.1');
          if (u.pathname === '/callback') {
            // Supabase implicit/PKCE redirect delivers tokens in URL fragment (#access_token=...)
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(`<!doctype html><html><body style="font-family:sans-serif;background:#111;color:#eee;padding:24px"><p>Completing Deck sign-in…</p><script>
              const h = new URLSearchParams(location.hash.slice(1));
              const q = new URLSearchParams(location.search);
              const payload = { access_token: h.get('access_token') || q.get('access_token') || '', refresh_token: h.get('refresh_token') || q.get('refresh_token') || '', expires_in: Number(h.get('expires_in') || 3600), error: h.get('error_description') || q.get('error_description') || h.get('error') || '' };
              fetch('/finish', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Deck-Finish-Token': ${JSON.stringify(finishToken)} }, body: JSON.stringify(payload) }).then(() => { document.body.innerHTML = '<p>Signed in to Deck! You can close this window.</p>'; });
            </script></body></html>`);
            return;
          }
          if (u.pathname === '/finish' && req.method === 'POST') {
            const tok = String(req.headers['x-deck-finish-token'] || '');
            const tokBuf = Buffer.from(tok, 'utf8');
            const expBuf = Buffer.from(finishToken, 'utf8');
            if (tokBuf.length !== expBuf.length || !crypto.timingSafeEqual(tokBuf, expBuf)) {
              res.writeHead(403, { 'Content-Type': 'text/plain' });
              res.end('forbidden');
              return;
            }
            let body = '';
            req.on('data', c => { if (body.length < 32768) body += c; });
            req.on('end', async () => {
              res.writeHead(200, { 'Content-Type': 'text/plain' });
              res.end('ok');
              try {
                const data = JSON.parse(body || '{}');
                if (data.error) return done({ ok: false, error: String(data.error) });
                if (!data.access_token) return done({ ok: false, error: 'Google sign-in returned no token.' });
                // Verify the token via /auth/v1/user BEFORE mutating persisted state so a failed network check never leaves a half-signed-in account.
                const userRes = await fetchFn(state.url + '/auth/v1/user', {
                  method: 'GET',
                  headers: { apikey: state.anonKey, Authorization: 'Bearer ' + data.access_token }
                });
                const user = await userRes.json().catch(() => null);
                if (!userRes.ok || !user || !user.id) {
                  return done({ ok: false, error: (user && (user.msg || user.error_description || user.message)) || ('Failed to verify Google session (HTTP ' + userRes.status + ')') });
                }
                state.accessToken = data.access_token;
                state.refreshToken = data.refresh_token || '';
                state.expiresAt = nowFn() + (Number(data.expires_in) || 3600) * 1000;
                state.userId = String(user.id);
                if (user.email) state.email = String(user.email);
                state.lastError = '';
                saveState();
                emitStatus();
                done({ ok: true, status: publicStatus() });
              } catch (err) {
                done({ ok: false, error: String(err.message || err) });
              }
            });
            return;
          }
          res.writeHead(404); res.end();
        } catch (err) {
          done({ ok: false, error: String(err.message || err) });
        }
      });
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const redirectTo = 'http://127.0.0.1:' + port + '/callback';
        const authUrl = state.url + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(redirectTo);
        const closer = openAuthWindow(authUrl, () => done({ ok: false, error: 'Sign-in window closed before completing.' }));
        if (typeof closer === 'function') closeAuthWin = closer;
      });
      server.on('error', (err) => done({ ok: false, error: String(err.message || err) }));
      setTimeout(() => done({ ok: false, error: 'Google sign-in timed out.' }), 180000).unref();
    });
  }

  async function signOut() {
    ensureLoaded();
    if (state.accessToken && state.url && state.anonKey) {
      try { await sbFetch('/auth/v1/logout', { method: 'POST' }); } catch (_) {}
    }
    state.accessToken = '';
    state.refreshToken = '';
    state.expiresAt = 0;
    state.userId = '';
    state.derivedKeyB64 = '';
    state.enabled = false;
    state.buckets = {};
    state.dirty = {};
    state.lastError = '';
    saveState();
    emitStatus();
    return { ok: true, status: publicStatus() };
  }

  // Unlock existing cloud vault OR initialize a new one with passphrase.
  async function unlockPassphrase(passphrase) {
    const pw = String(passphrase || '');
    if (pw.length < 8) return { ok: false, error: 'Sync passphrase must be at least 8 characters.' };
    try {
      await ensureAuthToken();
      const { json: rows } = await sbFetch('/rest/v1/deck_sync_meta?select=user_id,kdf_salt,kdf_params,enc_check&limit=1', { method: 'GET' });
      const meta = Array.isArray(rows) && rows.length ? rows[0] : null;
      if (meta && meta.kdf_salt && meta.enc_check) {
        const keyBuf = await deriveKeyAsync(pw, meta.kdf_salt, meta.kdf_params);
        let check;
        try { check = decryptPayload(meta.enc_check, keyBuf); } catch (_) {
          return { ok: false, wrongPassphrase: true, error: 'Wrong sync passphrase — could not unlock your cloud vault.' };
        }
        if (!check || check.check !== VERIFY_SENTINEL) {
          return { ok: false, wrongPassphrase: true, error: 'Wrong sync passphrase — verification failed.' };
        }
        state.kdfSalt = meta.kdf_salt;
        state.kdfParams = meta.kdf_params || { n: 16384, r: 8, p: 1 };
        state.derivedKeyB64 = keyBuf.toString('base64');
        state.enabled = true;
        state.lastError = '';
        saveState();
        emitStatus();
        return { ok: true, created: false, status: publicStatus() };
      }

      // First device: create salt + encrypted verification sentinel in deck_sync_meta.
      const saltB64 = crypto.randomBytes(16).toString('base64');
      const params = { n: 16384, r: 8, p: 1 };
      const keyBuf = await deriveKeyAsync(pw, saltB64, params);
      const { ciphertext: encCheck } = encryptPayload({ check: VERIFY_SENTINEL, createdAt: nowFn() }, keyBuf);
      await sbFetch('/rest/v1/deck_sync_meta', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: {
          user_id: state.userId,
          kdf_salt: saltB64,
          kdf_params: params,
          enc_check: encCheck,
          updated_at: new Date(nowFn()).toISOString()
        }
      });
      state.kdfSalt = saltB64;
      state.kdfParams = params;
      state.derivedKeyB64 = keyBuf.toString('base64');
      state.enabled = true;
      state.lastError = '';
      saveState();
      emitStatus();
      return { ok: true, created: true, status: publicStatus() };
    } catch (e) {
      return { ok: false, error: e.message, status: publicStatus() };
    }
  }

  async function resetCloudVault() {
    try {
      await ensureAuthToken();
      await sbFetch('/rest/v1/deck_sync_items?user_id=eq.' + encodeURIComponent(state.userId), { method: 'DELETE' });
      await sbFetch('/rest/v1/deck_sync_meta?user_id=eq.' + encodeURIComponent(state.userId), { method: 'DELETE' });
      state.derivedKeyB64 = '';
      state.kdfSalt = '';
      state.buckets = {};
      state.dirty = {};
      state.enabled = false;
      state.lastError = '';
      saveState();
      emitStatus();
      return { ok: true, status: publicStatus() };
    } catch (e) {
      return { ok: false, error: e.message, status: publicStatus() };
    }
  }

  // --- Main-process data collectors & appliers ---

  function collectExtraMain() {
    const files = {};
    const names = [...EXTRA_MAIN_FILES];
    try {
      for (const entry of fs.readdirSync(userDataDir)) {
        if (/^deck-torrent-.*\.json$/i.test(entry) && !TORRENT_EXTRA_EXCLUDE.has(entry)) {
          if (!names.includes(entry)) names.push(entry);
        }
      }
    } catch (_) {}
    for (const name of names) {
      const full = path.join(userDataDir, name);
      try {
        if (!fs.existsSync(full)) continue;
        const st = fs.statSync(full);
        if (!st.isFile() || st.size > 20 * 1024 * 1024) continue;
        files[name] = JSON.parse(fs.readFileSync(full, 'utf8'));
      } catch (_) {}
    }
    return { files };
  }

  function collectAiUsage() {
    const full = path.join(userDataDir, 'deck-ai-usage.json');
    try {
      if (!fs.existsSync(full)) return null;
      const st = fs.statSync(full);
      if (!st.isFile() || st.size > 20 * 1024 * 1024) return null;
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (data && Array.isArray(data.events) && data.events.length > MAX_SYNC_AI_USAGE_EVENTS) {
        return Object.assign({}, data, { events: data.events.slice(-MAX_SYNC_AI_USAGE_EVENTS) });
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  function applyAiUsage(data) {
    if (!data || typeof data !== 'object' || !state.includeAiUsage) return 0;
    const full = path.join(userDataDir, 'deck-ai-usage.json');
    try {
      writeFileAtomicSync(full, JSON.stringify(data), { mode: 0o600 });
      return 1;
    } catch (_) {
      return 0;
    }
  }

  function applyExtraMain(payload) {
    if (!payload || typeof payload !== 'object' || !payload.files || typeof payload.files !== 'object') return 0;
    let written = 0;
    for (const [name, data] of Object.entries(payload.files)) {
      if (!/^[A-Za-z0-9._-]+\.json$/.test(name) || TORRENT_EXTRA_EXCLUDE.has(name)) continue;
      if (name === 'deck-ai-usage.json' && !state.includeAiUsage) continue;
      const allowed = EXTRA_MAIN_FILES.includes(name) || name === 'deck-ai-usage.json' || /^deck-torrent-.*\.json$/i.test(name);
      if (!allowed) continue;
      const full = path.join(userDataDir, name);
      try {
        writeFileAtomicSync(full, JSON.stringify(data, null, 2), { mode: 0o600 });
        written++;
      } catch (_) {}
    }
    return written;
  }

  function collectStaticSecrets(rendererSubsSecrets) {
    const curSettings = getSettings() || {};
    const secSettings = {};
    for (const k of SYNCED_STATIC_SECRET_SETTINGS_KEYS) {
      if (typeof curSettings[k] === 'string' && curSettings[k]) secSettings[k] = curSettings[k];
    }
    const sc = getScrobbleConfig();
    const scrobble = {};
    if (sc && sc.trakt && sc.trakt.accessToken) scrobble.traktAccessToken = sc.trakt.accessToken;
    if (sc && sc.mal && sc.mal.accessToken) scrobble.malAccessToken = sc.mal.accessToken;

    let torrentSettings = null;
    if (state.includeTorrentLogins) {
      const tp = path.join(userDataDir, 'deck-torrent-settings.json');
      try {
        if (fs.existsSync(tp)) torrentSettings = JSON.parse(fs.readFileSync(tp, 'utf8'));
      } catch (_) {}
    }
    const subs = rendererSubsSecrets && typeof rendererSubsSecrets === 'object' ? {
      pass: String(rendererSubsSecrets.pass || ''),
      key: String(rendererSubsSecrets.key || '')
    } : {};
    return { settings: secSettings, subs, scrobble, torrentSettings };
  }

  function applyStaticSecrets(payload) {
    if (!payload || typeof payload !== 'object') return { subs: null };
    if (payload.settings && typeof payload.settings === 'object') {
      const patch = {};
      for (const k of SYNCED_STATIC_SECRET_SETTINGS_KEYS) {
        if (typeof payload.settings[k] === 'string' && payload.settings[k]) patch[k] = payload.settings[k];
      }
      if (Object.keys(patch).length) saveSettingsPatch(patch);
    }
    if (payload.scrobble && (payload.scrobble.traktAccessToken || payload.scrobble.malAccessToken)) {
      saveScrobbleTokens(payload.scrobble);
    }
    if (state.includeTorrentLogins && payload.torrentSettings && typeof payload.torrentSettings === 'object') {
      const tp = path.join(userDataDir, 'deck-torrent-settings.json');
      try {
        writeFileAtomicSync(tp, JSON.stringify(payload.torrentSettings, null, 2), { mode: 0o600 });
      } catch (_) {}
    }
    return { subs: payload.subs && typeof payload.subs === 'object' ? payload.subs : null };
  }

  function collectOAuthPayload() {
    const raw = getOAuthTokens() || {};
    const out = {};
    for (const p of ['twitch', 'youtube', 'spotify', 'kick']) {
      const t = raw[p];
      if (!t || typeof t !== 'object' || !t.access_token) continue;
      out[p] = {
        access_token: t.access_token,
        refresh_token: t.refresh_token || '',
        expires_at: Number(t.expires_at) || 0,
        scope: t.scope || '',
        user: t.user || null,
        updatedAt: Number(t.updatedAt || t.expires_at || nowFn()),
        deviceId: t.deviceId || state.deviceId
      };
    }
    return out;
  }

  function applyOAuthPayload(remoteOAuth) {
    const cur = getOAuthTokens() || {};
    const merged = mergeOAuthPayloads(collectOAuthPayload(), remoteOAuth);
    let changed = false;
    for (const p of ['twitch', 'youtube', 'spotify', 'kick']) {
      if (!merged[p]) continue;
      const before = cur[p];
      if (!before || before.access_token !== merged[p].access_token || before.refresh_token !== merged[p].refresh_token || Number(before.expires_at || 0) !== Number(merged[p].expires_at || 0)) {
        cur[p] = Object.assign({}, before || {}, merged[p]);
        changed = true;
      }
    }
    if (changed) saveOAuthTokens(cur);
    return { changed, merged };
  }

  function writePrePullBackup(rendererBuckets) {
    if (state.hasPrePullBackup) return;
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      const file = path.join(backupDir, 'deck-sync-prepull-backup.json');
      const snapshot = {
        createdAt: new Date(nowFn()).toISOString(),
        note: 'Automatic local snapshot taken before first Supabase cloud pull.',
        rendererBuckets: rendererBuckets || {},
        extraMain: collectExtraMain()
      };
      const key = getKeyBuf();
      let payloadStr;
      if (key) {
        payloadStr = JSON.stringify({
          createdAt: snapshot.createdAt,
          encrypted: 'e2e:v1',
          ciphertext: encryptPayload(snapshot, key).ciphertext
        }, null, 2);
      } else if (safeStore.canUse()) {
        payloadStr = JSON.stringify({
          createdAt: snapshot.createdAt,
          encrypted: 'safeStorage',
          ciphertext: safeStore.encrypt(JSON.stringify(snapshot))
        }, null, 2);
      } else {
        payloadStr = JSON.stringify(snapshot, null, 2);
      }
      fs.writeFileSync(file, payloadStr, { encoding: 'utf8', mode: 0o600 });
      state.hasPrePullBackup = true;
      saveState();
    } catch (_) {}
  }

  // --- Low-level Supabase bucket metadata / fetch / upsert ---

  async function listRemoteMeta() {
    await ensureAuthToken();
    const { json } = await sbFetch('/rest/v1/deck_sync_items?select=bucket,revision,content_hash,byte_size,updated_at,updated_by', { method: 'GET' });
    const map = {};
    if (Array.isArray(json)) {
      for (const row of json) {
        if (row && row.bucket) map[row.bucket] = row;
      }
    }
    return map;
  }

  async function pullBucket(bucket, keyBuf) {
    await ensureAuthToken();
    const { json } = await sbFetch('/rest/v1/deck_sync_items?select=bucket,revision,content_hash,ciphertext,byte_size,updated_at,updated_by&bucket=eq.' + encodeURIComponent(bucket) + '&limit=1', { method: 'GET' });
    const row = Array.isArray(json) && json.length ? json[0] : null;
    if (!row || !row.ciphertext) return null;
    const data = decryptPayload(row.ciphertext, keyBuf);
    return {
      bucket,
      revision: Number(row.revision) || 1,
      hash: String(row.content_hash || ''),
      updatedAt: row.updated_at || '',
      updatedBy: row.updated_by || '',
      data
    };
  }

  async function pushBucket(bucket, data, keyBuf, prevRevision) {
    await ensureAuthToken();
    const contentHash = sha256Hex(data);
    const { ciphertext, byteSize } = encryptPayload(data, keyBuf);
    if (byteSize > MAX_BUCKET_BYTES) {
      throw new Error('Bucket "' + bucket + '" exceeds the 15 MB per-bucket free-tier safety limit (' + Math.round(byteSize / 1048576) + ' MB).');
    }
    const revision = (Number(prevRevision) || 0) + 1;
    const updatedAt = new Date(nowFn()).toISOString();
    await sbFetch('/rest/v1/deck_sync_items', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: {
        user_id: state.userId,
        bucket,
        revision,
        content_hash: contentHash,
        ciphertext,
        byte_size: byteSize,
        updated_by: state.deviceId,
        updated_at: updatedAt
      }
    });
    state.buckets[bucket] = { revision, hash: contentHash, updatedAt };
    delete state.dirty[bucket];
    return { revision, hash: contentHash, byteSize, updatedAt };
  }

  // --- OAuth Refresh-Rotation Safeguard ---
  // Before refreshing Twitch/Spotify/Kick, pull fresh secrets_oauth from Supabase
  // in case another device already rotated the refresh token.
  async function beforeOAuthRefresh(provider) {
    if (!['twitch', 'spotify', 'kick'].includes(provider)) return { updated: false };
    ensureLoaded();
    const keyBuf = getKeyBuf();
    if (!state.enabled || !state.includeOAuth || !state.accessToken || !keyBuf) return { updated: false };
    if (oauthRefreshInflight) {
      try { await oauthRefreshInflight; } catch (_) {}
      return { updated: true };
    }
    oauthRefreshInflight = (async () => {
      try {
        const remote = await pullBucket('secrets_oauth', keyBuf);
        if (!remote || !remote.data) return { updated: false };
        const res = applyOAuthPayload(remote.data);
        state.buckets.secrets_oauth = { revision: remote.revision, hash: remote.hash, updatedAt: remote.updatedAt };
        saveState();
        return { updated: res.changed };
      } catch (_) {
        return { updated: false };
      } finally {
        oauthRefreshInflight = null;
      }
    })();
    return oauthRefreshInflight;
  }

  // Immediately push secrets_oauth after a local refresh or fresh OAuth login.
  async function notifyOAuthUpdated(provider) {
    ensureLoaded();
    const keyBuf = getKeyBuf();
    if (!state.enabled || !state.includeOAuth || !state.accessToken || !keyBuf) return { ok: false, skipped: true };
    try {
      const remote = await pullBucket('secrets_oauth', keyBuf).catch(() => null);
      const localOAuth = collectOAuthPayload();
      if (provider && localOAuth[provider]) {
        localOAuth[provider].updatedAt = nowFn();
        localOAuth[provider].deviceId = state.deviceId;
      }
      const merged = remote && remote.data ? mergeOAuthPayloads(localOAuth, remote.data) : localOAuth;
      const rev = (remote && remote.revision) || (state.buckets.secrets_oauth && state.buckets.secrets_oauth.revision) || 0;
      await pushBucket('secrets_oauth', merged, keyBuf, rev);
      saveState();
      emitStatus();
      return { ok: true };
    } catch (_) {
      state.dirty.secrets_oauth = true;
      saveState();
      return { ok: false, queued: true };
    }
  }

  // --- Full Delta Sync Cycle ---
  // Input from renderer: { rendererBuckets: { settings, library, queue, ... }, subsSecrets: { pass, key }, force }
  // Output to renderer: { ok, pulled: { [bucket]: data }, subsSecrets, pushed: [...], unchanged: [...], status }
  async function syncNow(payload) {
    ensureLoaded();
    if (syncInflight) return syncInflight;
    const p = payload || {};
    const keyBuf = getKeyBuf();
    if (!state.url || !state.anonKey) return { ok: false, error: 'Configure Supabase Project URL and Anon Key first.', status: publicStatus() };
    if (!state.accessToken || !state.userId) return { ok: false, error: 'Sign in to Supabase first.', status: publicStatus() };
    if (!keyBuf) return { ok: false, error: 'Enter your sync passphrase to unlock cloud sync.', status: publicStatus() };

    const mk = monthKeyNow(nowFn());
    const dk = dayKeyNow(nowFn());
    if (!state.stats || state.stats.monthKey !== mk) {
      state.stats = { monthKey: mk, bytesUp: 0, bytesDown: 0, dayKey: dk, dayBytesUp: 0, dayBytesDown: 0 };
    } else if (state.stats.dayKey !== dk) {
      state.stats.dayKey = dk;
      state.stats.dayBytesUp = 0;
      state.stats.dayBytesDown = 0;
    }
    if (p.auto && !p.force && (Number(state.stats.dayBytesDown) || 0) >= FREE_TIER_DAILY_EGRESS_CAP_BYTES) {
      return { ok: true, skipped: true, egressCapped: true, pushed: [], pulled: {}, unchanged: [], status: publicStatus() };
    }

    syncInflight = (async () => {
      const pushed = [];
      const pulled = {};
      const pulledMeta = {};
      const unchanged = [];
      let subsSecretsOut = null;
      try {
        const remoteMeta = await listRemoteMeta();
        state.lastCheckedAt = nowFn();

        // 1. Collect all local buckets (renderer + main + secrets + oauth)
        const localBuckets = Object.assign({}, p.rendererBuckets || {});
        localBuckets.extra_main = collectExtraMain();
        if (state.includeAiUsage) {
          const aiUsageData = collectAiUsage();
          if (aiUsageData) localBuckets.ai_usage = aiUsageData;
        }
        if (state.includeSecrets) localBuckets.secrets_static = collectStaticSecrets(p.subsSecrets);
        if (state.includeOAuth) {
          localBuckets.secrets_oauth = collectOAuthPayload();
          for (const [cBucket, handler] of Object.entries(COOKIE_BUCKET_HANDLERS)) {
            if (typeof handler.get === 'function') {
              try {
                const cRes = await handler.get();
                if (cRes && cRes.signedIn && Array.isArray(cRes.cookies) && cRes.cookies.length) {
                  localBuckets[cBucket] = { signedIn: true, cookies: cRes.cookies };
                }
              } catch (_) {}
            }
          }
        }

        const allNames = new Set([...Object.keys(localBuckets), ...Object.keys(remoteMeta)]);
        const hasRemoteItems = Object.keys(remoteMeta).length > 0;
        if (hasRemoteItems && !state.hasPrePullBackup) {
          writePrePullBackup(p.rendererBuckets || {});
        }

        for (const bucket of allNames) {
          if (bucket === 'secrets_static' && !state.includeSecrets) continue;
          if ((bucket === 'secrets_oauth' || !!COOKIE_BUCKET_HANDLERS[bucket]) && !state.includeOAuth) continue;
          if (bucket === 'ai_usage' && !state.includeAiUsage) continue;

          const localData = localBuckets[bucket];
          const localHash = localData !== undefined ? sha256Hex(localData) : '';
          const last = state.buckets[bucket] || null;
          const rem = remoteMeta[bucket] || null;

          const localChanged = localData !== undefined && (!last || last.hash !== localHash || !!state.dirty[bucket]);
          const remoteChanged = !!rem && (!last || last.hash !== rem.content_hash) && rem.content_hash !== localHash;

          if (!localChanged && !remoteChanged && !p.force) {
            unchanged.push(bucket);
            continue;
          }

          // Throttle high-churn / heavy bucket auto-pushes unless forced or remote changed.
          const cooldownMs = BUCKET_PUSH_COOLDOWN_MS[bucket] || 0;
          if (cooldownMs > 0 && localChanged && !remoteChanged && !p.force && last && last.updatedAt) {
            const lastMs = Date.parse(last.updatedAt) || 0;
            if (lastMs && (nowFn() - lastMs) < cooldownMs) {
              unchanged.push(bucket);
              continue;
            }
          }

          // Case A: Only remote changed -> pull & apply
          if (remoteChanged && !localChanged) {
            const fetched = await pullBucket(bucket, keyBuf);
            if (!fetched) continue;
            if (bucket === 'extra_main') {
              applyExtraMain(fetched.data);
            } else if (bucket === 'ai_usage') {
              applyAiUsage(fetched.data);
            } else if (bucket === 'secrets_static') {
              const r = applyStaticSecrets(fetched.data);
              if (r.subs) subsSecretsOut = r.subs;
            } else if (bucket === 'secrets_oauth') {
              applyOAuthPayload(fetched.data);
            } else if (COOKIE_BUCKET_HANDLERS[bucket]) {
              if (typeof COOKIE_BUCKET_HANDLERS[bucket].set === 'function') await COOKIE_BUCKET_HANDLERS[bucket].set(fetched.data);
            } else {
              pulled[bucket] = fetched.data;
              pulledMeta[bucket] = { remoteRevision: fetched.revision, remoteHash: fetched.hash, remoteUpdatedAt: fetched.updatedAt };
            }
            state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
            delete state.dirty[bucket];
            continue;
          }

          // Case B: Only local changed (or no remote yet, or forced push) -> push
          if (((localChanged && !remoteChanged) || (p.force && !localChanged && !remoteChanged)) && localData !== undefined) {
            await pushBucket(bucket, localData, keyBuf, rem ? rem.revision : (last ? last.revision : 0));
            pushed.push(bucket);
            continue;
          }

          // Case C: Both local and remote changed -> pull remote, merge cleanly, push if needed
          if (remoteChanged && localChanged && localData !== undefined) {
            const fetched = await pullBucket(bucket, keyBuf);
            if (!fetched) {
              await pushBucket(bucket, localData, keyBuf, rem ? rem.revision : 0);
              pushed.push(bucket);
              continue;
            }
            if (bucket === 'extra_main') {
              const merged = mergeExtraMain(localData, fetched.data, true);
              applyExtraMain(merged);
              if (sha256Hex(merged) !== fetched.hash) {
                await pushBucket(bucket, merged, keyBuf, fetched.revision);
                pushed.push(bucket);
              } else {
                state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
              }
            } else if (bucket === 'ai_usage') {
              const merged = mergeAiUsageData(localData, fetched.data);
              applyAiUsage(merged);
              if (sha256Hex(merged) !== fetched.hash) {
                await pushBucket(bucket, merged, keyBuf, fetched.revision);
                pushed.push(bucket);
              } else {
                state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
              }
            } else if (bucket === 'secrets_static') {
              const merged = mergeStaticSecrets(localData, fetched.data, true);
              const r = applyStaticSecrets(merged);
              if (r.subs) subsSecretsOut = r.subs;
              if (sha256Hex(merged) !== fetched.hash) {
                await pushBucket(bucket, merged, keyBuf, fetched.revision);
                pushed.push(bucket);
              } else {
                state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
              }
            } else if (bucket === 'secrets_oauth') {
              const res = applyOAuthPayload(fetched.data);
              const mergedHash = sha256Hex(res.merged);
              if (mergedHash !== fetched.hash) {
                await pushBucket(bucket, res.merged, keyBuf, fetched.revision);
                pushed.push(bucket);
              } else {
                state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
              }
            } else if (COOKIE_BUCKET_HANDLERS[bucket]) {
              const setCookieFn = COOKIE_BUCKET_HANDLERS[bucket].set;
              const remSigned = !!(fetched.data && fetched.data.signedIn && Array.isArray(fetched.data.cookies) && fetched.data.cookies.length);
              const locSigned = !!(localData && localData.signedIn && Array.isArray(localData.cookies) && localData.cookies.length);
              if (remSigned && !locSigned) {
                if (typeof setCookieFn === 'function') await setCookieFn(fetched.data);
                state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
              } else if (locSigned && !remSigned) {
                await pushBucket(bucket, localData, keyBuf, fetched.revision);
                pushed.push(bucket);
              } else if (remSigned && locSigned) {
                const remAt = Date.parse(fetched.updatedAt || '') || 0;
                const lastAt = Date.parse((last && last.updatedAt) || '') || 0;
                if (remAt > lastAt) {
                  if (typeof setCookieFn === 'function') await setCookieFn(fetched.data);
                  state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
                } else {
                  await pushBucket(bucket, localData, keyBuf, fetched.revision);
                  pushed.push(bucket);
                }
              }
            } else {
              // Hand remote data back to renderer for smart collection/timestamp merge;
              // renderer merges and calls pushMergedBuckets() for any buckets whose merged hash differs.
              pulled[bucket] = { __conflict: true, remote: fetched.data, remoteRevision: fetched.revision, remoteHash: fetched.hash, remoteUpdatedAt: fetched.updatedAt };
              state.buckets[bucket] = { revision: fetched.revision, hash: fetched.hash, updatedAt: fetched.updatedAt };
            }
            delete state.dirty[bucket];
          }
        }

        state.lastSyncedAt = nowFn();
        state.lastError = '';
        state.paused = false;
        state.offline = false;
        saveState();
        emitStatus();
        return { ok: true, pushed, pulled, pulledMeta, unchanged, subsSecrets: subsSecretsOut, status: publicStatus() };
      } catch (e) {
        // Mark locally changed buckets dirty so they push once back online
        if (p.rendererBuckets) {
          for (const [b, v] of Object.entries(p.rendererBuckets)) {
            const h = sha256Hex(v);
            if (!state.buckets[b] || state.buckets[b].hash !== h) state.dirty[b] = true;
          }
        }
        saveState();
        emitStatus();
        return {
          ok: false,
          error: e.message,
          paused: !!(e.syncInfo && e.syncInfo.paused),
          offline: !!(e.syncInfo && e.syncInfo.offline),
          status: publicStatus()
        };
      } finally {
        syncInflight = null;
      }
    })();
    return syncInflight;
  }

  // Called by renderer right after resolving a conflict merge locally to push merged buckets.
  async function pushMergedBuckets(bucketsMap) {
    ensureLoaded();
    const keyBuf = getKeyBuf();
    if (!keyBuf || !state.accessToken) return { ok: false, error: 'Cloud sync is locked or signed out.' };
    const pushed = [];
    try {
      for (const [bucket, entry] of Object.entries(bucketsMap || {})) {
        if (!entry || entry.data === undefined) continue;
        const hash = sha256Hex(entry.data);
        if (entry.remoteHash && hash === entry.remoteHash) {
          state.buckets[bucket] = { revision: entry.remoteRevision || 1, hash, updatedAt: new Date(nowFn()).toISOString() };
          continue;
        }
        await pushBucket(bucket, entry.data, keyBuf, entry.remoteRevision || (state.buckets[bucket] && state.buckets[bucket].revision) || 0);
        pushed.push(bucket);
      }
      state.lastSyncedAt = nowFn();
      state.lastError = '';
      saveState();
      emitStatus();
      return { ok: true, pushed, status: publicStatus() };
    } catch (e) {
      return { ok: false, error: e.message, status: publicStatus() };
    }
  }

  function markBucketDirty(bucket) {
    ensureLoaded();
    if (!state.enabled || !bucket) return;
    state.dirty[String(bucket)] = true;
    saveState();
  }

  loadState();

  return {
    SCHEMA_SQL,
    PER_DEVICE_SETTINGS_KEYS,
    SYNCED_STATIC_SECRET_SETTINGS_KEYS,
    publicStatus,
    configure,
    testConnection,
    sendOtp,
    verifyOtp,
    signInPassword,
    signInGoogle,
    signOut,
    unlockPassphrase,
    resetCloudVault,
    syncNow,
    pushMergedBuckets,
    beforeOAuthRefresh,
    notifyOAuthUpdated,
    markBucketDirty
  };
}

module.exports = {
  create,
  SCHEMA_SQL,
  PER_DEVICE_SETTINGS_KEYS,
  SYNCED_STATIC_SECRET_SETTINGS_KEYS,
  deriveKeyAsync,
  encryptPayload,
  decryptPayload,
  mergeOAuthPayloads,
  mergeStaticSecrets,
  mergeExtraMain,
  normalizeProjectUrl,
  classifyNetworkError
};
