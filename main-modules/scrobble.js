'use strict';
// Local episode & film scrobbling for Trakt, MyAnimeList, and Letterboxd (CSV diary).
// Uses fixed HTTPS endpoints only; tokens stay in userData/scrobble-config.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RELEASE_TAGS_RE = /\b(2160p|1080p|720p|480p|4k|uhd|hdr10\+?|hdr|dv|dolby|bluray|blu-ray|bdrip|brrip|web-dl|webdl|webrip|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|aac|ac3|eac3|dts(?:-hd)?|truehd|atmos|10bit|8bit|proper|repack|extended|uncut|directors?\.?cut|multi|dual\.?audio)\b.*$/i;

function slugify(text) {
  const raw = String(text || '').toLowerCase().trim();
  const s = raw.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (s) return s;
  if (!raw) return '';
  return 'h-' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12);
}

function cleanTitle(raw) {
  let s = String(raw || '');
  // Strip leading/trailing fansub/release brackets like [SubsPlease] or [1080p]
  s = s.replace(/\[[^\]]*\]/g, ' ').replace(/\((?:1080p|720p|480p|2160p|bluray|web|hevc|x264|x265|aac|flac|dual|bd)[^)]*\)/gi, ' ');
  s = s.replace(/[._]+/g, ' ').replace(RELEASE_TAGS_RE, ' ').replace(/\s*-\s*$/, '').replace(/\s+/g, ' ').trim();
  return s;
}

function extractBasename(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (/^file:\/\//i.test(s)) {
    try { s = decodeURIComponent(new URL(s).pathname); } catch (_) {}
  }
  s = s.replace(/\\/g, '/');
  const base = s.split('/').pop() || s;
  return base.replace(/\.[a-z0-9]{2,5}$/i, '');
}

function parseMediaIdentity(input, titleHint) {
  const base = extractBasename(input) || String(titleHint || '').trim();
  if (!base) return null;
  const normalized = base.replace(/\[[^\]]*\]/g, ' ').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. Standard S01E02 / S01E01E02 / S01E01v2 / S01E1122 / 1x02 / Season 1 Episode 2
  let m = /^(.*?)\s*(?:s(\d{1,2})\s*e(\d{1,4})(?:e\d{1,4}|v\d+)?|(\d{1,2})x(\d{1,4})(?:v\d+)?|season\s*(\d{1,2})\s*episode\s*(\d{1,4}))(?=\b|[^0-9])/i.exec(normalized);
  if (m) {
    const show = cleanTitle(m[1] || titleHint || '');
    const season = parseInt(m[2] || m[4] || m[6], 10);
    const episode = parseInt(m[3] || m[5] || m[7], 10);
    if (show && Number.isFinite(season) && Number.isFinite(episode) && episode > 0) {
      const sPad = String(season).padStart(2, '0');
      const ePad = String(episode).padStart(2, '0');
      return {
        kind: 'episode',
        show,
        season,
        episode,
        key: `ep:${slugify(show)}:s${sPad}e${ePad}`,
        display: `${show} S${sPad}E${ePad}`
      };
    }
  }

  // 2. Movie with explicit parenthesized year before anime hyphen check (e.g. "Fast & Furious - 9 (2021)", "Blade Runner 2049 (2017)", "2046 (2004)")
  const parenYearMatches = [...normalized.matchAll(/\((\d{4})\)/g)];
  if (parenYearMatches.length) {
    const last = parenYearMatches[parenYearMatches.length - 1];
    const year = parseInt(last[1], 10);
    const before = cleanTitle(normalized.slice(0, last.index));
    if (before && year >= 1900 && year <= 2100) {
      return {
        kind: 'movie',
        title: before,
        year,
        key: `movie:${slugify(before)}:${year}`,
        display: `${before} (${year})`
      };
    }
  }

  // 3. Anime absolute numbering: "Frieren - 08", "Frieren - 08v2", "One Piece - 1122"
  m = /^(.*?)\s+-\s+(\d{1,4})(?:v\d+)?(?:\s|$)/i.exec(normalized);
  if (m) {
    const show = cleanTitle(m[1]);
    const episode = parseInt(m[2], 10);
    if (show && Number.isFinite(episode) && episode > 0 && episode < 1900) {
      const ePad = String(episode).padStart(2, '0');
      return {
        kind: 'episode',
        show,
        season: 1,
        episode,
        key: `ep:${slugify(show)}:s01e${ePad}`,
        display: `${show} S01E${ePad}`
      };
    }
  }

  // 4. Movie with trailing release year: "Dune Part Two 2024 1080p", "Blade Runner 2049 2017 1080p"
  const beforeTags = normalized.replace(RELEASE_TAGS_RE, ' ').trim();
  const yearMatches = [...beforeTags.matchAll(/\b((?:19|20)\d{2})\b/g)];
  if (yearMatches.length) {
    const last = yearMatches[yearMatches.length - 1];
    const year = parseInt(last[1], 10);
    const title = cleanTitle(beforeTags.slice(0, last.index));
    if (title && year >= 1900 && year <= 2100) {
      return {
        kind: 'movie',
        title,
        year,
        key: `movie:${slugify(title)}:${year}`,
        display: `${title} (${year})`
      };
    }
  }

  // 5. Fallback movie title
  const title = cleanTitle(normalized || titleHint || '');
  if (!title) return null;
  return {
    kind: 'movie',
    title,
    year: null,
    key: `movie:${slugify(title)}:0`,
    display: title
  };
}

function csvEscape(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function formatLetterboxdCsv(history) {
  const rows = [['Title', 'Year', 'WatchedDate', 'Tags']];
  const seen = new Set();
  for (const h of (history || [])) {
    if (!h || h.kind !== 'movie' || !h.title) continue;
    const date = new Date(h.at || Date.now()).toISOString().slice(0, 10);
    const dedupe = `${h.key}|${date}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    rows.push([h.title, h.year || '', date, 'deck-player']);
  }
  return rows.map(r => r.map(csvEscape).join(',')).join('\n') + '\n';
}

function defaultConfig() {
  return {
    enabled: false,
    minPercent: 85,
    trakt: { enabled: false, clientId: '', accessToken: '' },
    mal: { enabled: false, accessToken: '' },
    letterboxd: { enabled: false }
  };
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function deckSafeStorage() {
  try {
    const e = require('electron');
    if (e && e.app && typeof e.app.isReady === 'function' && !e.app.isReady()) return null;
    if (e && e.safeStorage && typeof e.safeStorage.isEncryptionAvailable === 'function' && e.safeStorage.isEncryptionAvailable()) {
      return e.safeStorage;
    }
  } catch (_) {}
  return null;
}

function createScrobbler(opts = {}) {
  const dir = opts.userDataDir || path.join(process.cwd(), '.scrobble-tmp');
  const fetchFn = opts.fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const endpoints = Object.assign({
    traktBase: 'https://api.trakt.tv',
    malBase: 'https://api.myanimelist.net/v2'
  }, opts.endpoints || {});

  const hasSafeStorageOpt = Object.prototype.hasOwnProperty.call(opts, 'safeStorage');
  const getSafeStorage = () => {
    if (hasSafeStorageOpt) {
      const ss = opts.safeStorage;
      if (!ss) return null;
      if (typeof ss.isEncryptionAvailable === 'function') {
        try { return ss.isEncryptionAvailable() ? ss : null; } catch (_) { return null; }
      }
      return ss;
    }
    return deckSafeStorage();
  };
  const scEnc = (v) => {
    const s = String(v || '');
    if (!s || s.startsWith('enc:v1:')) return s;
    const ss = getSafeStorage();
    if (!ss) return s;
    try { return 'enc:v1:' + ss.encryptString(s).toString('base64'); } catch (_) { return s; }
  };
  const scDecInfo = (v) => {
    const s = String(v || '');
    if (!s) return { value: '', encrypted: false, failed: false };
    if (!s.startsWith('enc:v1:')) return { value: s, encrypted: false, failed: false };
    const ss = getSafeStorage();
    if (!ss) return { value: '', encrypted: true, failed: true };
    try { return { value: ss.decryptString(Buffer.from(s.slice(7), 'base64')), encrypted: true, failed: false }; }
    catch (_) { return { value: '', encrypted: true, failed: true }; }
  };

  const cfgFile = path.join(dir, 'scrobble-config.json');
  const histFile = path.join(dir, 'scrobble-history.json');
  const queueFile = path.join(dir, 'scrobble-queue.json');
  const malCacheFile = path.join(dir, 'scrobble-mal-cache.json');

  function parseConfigRaw(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const traktRawTok = String((r.trakt && r.trakt.accessToken) || '');
    const malRawTok = String((r.mal && r.mal.accessToken) || '');
    const traktDec = scDecInfo(traktRawTok);
    const malDec = scDecInfo(malRawTok);
    const cfg = {
      enabled: !!r.enabled,
      minPercent: Number.isFinite(+r.minPercent) ? Math.max(50, Math.min(100, +r.minPercent)) : 85,
      trakt: {
        enabled: !!(r.trakt && r.trakt.enabled),
        clientId: String((r.trakt && r.trakt.clientId) || '').trim(),
        accessToken: traktDec.value.trim()
      },
      mal: {
        enabled: !!(r.mal && r.mal.enabled),
        accessToken: malDec.value.trim()
      },
      letterboxd: {
        enabled: !!(r.letterboxd && r.letterboxd.enabled)
      }
    };
    return { cfg, traktRawTok, malRawTok, traktDec, malDec };
  }

  function getConfig() {
    const raw = readJson(cfgFile, null);
    const parsed = parseConfigRaw(raw || {});
    if (raw && getSafeStorage()) {
      const migrateTrakt = !parsed.traktDec.encrypted && !!parsed.cfg.trakt.accessToken;
      const migrateMal = !parsed.malDec.encrypted && !!parsed.cfg.mal.accessToken;
      if (migrateTrakt || migrateMal) {
        try {
          const migrated = Object.assign({}, raw, {
            trakt: Object.assign({}, raw.trakt || {}, migrateTrakt ? { accessToken: scEnc(parsed.cfg.trakt.accessToken) } : {}),
            mal: Object.assign({}, raw.mal || {}, migrateMal ? { accessToken: scEnc(parsed.cfg.mal.accessToken) } : {})
          });
          writeJson(cfgFile, migrated);
        } catch (_) {}
      }
    }
    return parsed.cfg;
  }

  function setConfig(patch) {
    const raw = readJson(cfgFile, {});
    const { cfg: cur, traktRawTok, malRawTok, traktDec, malDec } = parseConfigRaw(raw);
    const p = patch && typeof patch === 'object' ? patch : {};
    const next = {
      enabled: p.enabled !== undefined ? !!p.enabled : cur.enabled,
      minPercent: Number.isFinite(+p.minPercent) ? Math.max(50, Math.min(100, +p.minPercent)) : cur.minPercent,
      trakt: Object.assign({}, cur.trakt, p.trakt && typeof p.trakt === 'object' ? {
        enabled: p.trakt.enabled !== undefined ? !!p.trakt.enabled : cur.trakt.enabled,
        clientId: p.trakt.clientId !== undefined ? String(p.trakt.clientId).trim() : cur.trakt.clientId,
        accessToken: p.trakt.accessToken !== undefined ? String(p.trakt.accessToken).trim() : cur.trakt.accessToken
      } : {}),
      mal: Object.assign({}, cur.mal, p.mal && typeof p.mal === 'object' ? {
        enabled: p.mal.enabled !== undefined ? !!p.mal.enabled : cur.mal.enabled,
        accessToken: p.mal.accessToken !== undefined ? String(p.mal.accessToken).trim() : cur.mal.accessToken
      } : {}),
      letterboxd: Object.assign({}, cur.letterboxd, p.letterboxd && typeof p.letterboxd === 'object' ? {
        enabled: p.letterboxd.enabled !== undefined ? !!p.letterboxd.enabled : cur.letterboxd.enabled
      } : {})
    };
    const preserveTrakt = traktDec.failed && traktRawTok.startsWith('enc:v1:') && !next.trakt.accessToken;
    const preserveMal = malDec.failed && malRawTok.startsWith('enc:v1:') && !next.mal.accessToken;
    const stored = {
      enabled: next.enabled,
      minPercent: next.minPercent,
      trakt: Object.assign({}, next.trakt, { accessToken: preserveTrakt ? traktRawTok : scEnc(next.trakt.accessToken) }),
      mal: Object.assign({}, next.mal, { accessToken: preserveMal ? malRawTok : scEnc(next.mal.accessToken) }),
      letterboxd: next.letterboxd
    };
    writeJson(cfgFile, stored);
    return next;
  }

  function getHistory() { return readJson(histFile, []); }
  function getQueue() { return readJson(queueFile, []); }

  function pushHistory(entry) {
    const list = getHistory();
    list.unshift(entry);
    if (list.length > 500) list.length = 500;
    writeJson(histFile, list);
    return list;
  }

  function enqueue(item) {
    const q = getQueue();
    if (!q.some(x => x.service === item.service && x.media && x.media.key === item.media.key)) {
      q.push(item);
      if (q.length > 200) q.shift();
      writeJson(queueFile, q);
    }
  }

  function recentlyScrobbled(service, key) {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return getHistory().some(h => h.service === service && h.key === key && h.status === 'ok' && (h.at || 0) >= cutoff);
  }

  async function sendTrakt(cfg, media, percent) {
    if (!cfg.trakt.clientId || !cfg.trakt.accessToken) return { ok: false, skipped: true, reason: 'missing credentials' };
    if (!fetchFn) return { ok: false, reason: 'fetch unavailable' };
    const body = media.kind === 'episode'
      ? { show: { title: media.show }, episode: { season: media.season, number: media.episode }, progress: Math.min(100, Math.max(1, Math.round(percent || 100))) }
      : { movie: { title: media.title, ...(media.year ? { year: media.year } : {}) }, progress: Math.min(100, Math.max(1, Math.round(percent || 100))) };
    const res = await fetchFn(`${endpoints.traktBase}/scrobble/stop`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': cfg.trakt.clientId,
        'Authorization': `Bearer ${cfg.trakt.accessToken}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}`, retryable: res.status >= 500 || res.status === 429 };
    return { ok: true, status: res.status };
  }

  async function sendMal(cfg, media) {
    if (media.kind !== 'episode') return { ok: false, skipped: true, reason: 'episodes only' };
    if (!cfg.mal.accessToken) return { ok: false, skipped: true, reason: 'missing token' };
    if (!fetchFn) return { ok: false, reason: 'fetch unavailable' };
    const cache = readJson(malCacheFile, {});
    const season = Number.isFinite(+media.season) && +media.season > 0 ? +media.season : 1;
    const slug = `${slugify(media.show)}:s${season}`;
    let animeId = cache[slug];
    if (!animeId) {
      const q = season > 1 ? `${media.show} Season ${season}` : media.show;
      const searchRes = await fetchFn(`${endpoints.malBase}/anime?q=${encodeURIComponent(q)}&limit=3`, {
        headers: { 'Authorization': `Bearer ${cfg.mal.accessToken}` },
        signal: AbortSignal.timeout(15000)
      });
      if (!searchRes.ok) return { ok: false, status: searchRes.status, reason: `search HTTP ${searchRes.status}`, retryable: searchRes.status >= 500 || searchRes.status === 429 };
      const json = await searchRes.json();
      const first = json && Array.isArray(json.data) && json.data[0] && json.data[0].node;
      if (!first || !first.id) return { ok: false, reason: 'anime not found on MAL' };
      animeId = first.id;
      cache[slug] = animeId;
      writeJson(malCacheFile, cache);
    }
    const form = new URLSearchParams({ status: 'watching', num_watched_episodes: String(media.episode) });
    const putRes = await fetchFn(`${endpoints.malBase}/anime/${animeId}/my_list_status`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${cfg.mal.accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15000)
    });
    if (!putRes.ok) return { ok: false, status: putRes.status, reason: `update HTTP ${putRes.status}`, retryable: putRes.status >= 500 || putRes.status === 429 };
    return { ok: true, status: putRes.status, animeId };
  }

  async function record(payload = {}) {
    const cfg = getConfig();
    const percent = Number.isFinite(+payload.percent) ? +payload.percent : 100;
    const force = !!payload.force;
    if (!force && (!cfg.enabled || percent < cfg.minPercent)) {
      return { ok: true, skipped: true, reason: !cfg.enabled ? 'disabled' : 'below threshold' };
    }
    const media = parseMediaIdentity(payload.url || payload.path || '', payload.title || '');
    if (!media) return { ok: false, reason: 'could not parse media title' };

    const results = [];
    const runService = async (service, fn) => {
      if (!force && recentlyScrobbled(service, media.key)) {
        results.push({ service, ok: true, skipped: true, reason: 'duplicate' });
        return;
      }
      try {
        const r = await fn();
        if (r.ok) {
          pushHistory({ at: Date.now(), service, status: 'ok', key: media.key, kind: media.kind, display: media.display, title: media.title || media.show, year: media.year || null, season: media.season || null, episode: media.episode || null });
        } else if (r.retryable) {
          enqueue({ at: Date.now(), service, media, percent, attempts: 1, nextRetryAt: Date.now() + 60000 });
        } else if (!r.skipped) {
          pushHistory({ at: Date.now(), service, status: 'error', error: r.reason || (r.status ? `HTTP ${r.status}` : 'failed'), key: media.key, kind: media.kind, display: media.display, title: media.title || media.show, year: media.year || null, season: media.season || null, episode: media.episode || null });
        }
        results.push(Object.assign({ service }, r));
      } catch (err) {
        enqueue({ at: Date.now(), service, media, percent, attempts: 1, nextRetryAt: Date.now() + 60000 });
        results.push({ service, ok: false, retryable: true, reason: String((err && err.message) || err).slice(0, 120) });
      }
    };

    if (cfg.trakt.enabled) await runService('trakt', () => sendTrakt(cfg, media, percent));
    if (cfg.mal.enabled) await runService('mal', () => sendMal(cfg, media));
    if (cfg.letterboxd.enabled && media.kind === 'movie') {
      await runService('letterboxd', async () => ({ ok: true, diary: true }));
    }
    return { ok: true, media, results };
  }

  async function retryQueue(opts) {
    const respectBackoff = !!(opts && opts.respectBackoff);
    const cfg = getConfig();
    const q = getQueue();
    if (!q.length) return { ok: true, retried: 0, remaining: 0 };
    const now = Date.now();
    const MAX_ATTEMPTS = 8;
    const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
    const remaining = [];
    let succeeded = 0;
    for (const item of q) {
      if (!item || !item.media) continue;
      if ((item.at && now - item.at > MAX_AGE_MS) || (item.attempts || 0) >= MAX_ATTEMPTS) continue;
      const enabled = (item.service === 'trakt' && cfg.trakt.enabled) || (item.service === 'mal' && cfg.mal.enabled);
      if (!enabled) { remaining.push(item); continue; }
      if (respectBackoff && item.nextRetryAt && now < item.nextRetryAt) { remaining.push(item); continue; }
      let r = { ok: false };
      try {
        if (item.service === 'trakt') r = await sendTrakt(cfg, item.media, item.percent);
        else if (item.service === 'mal') r = await sendMal(cfg, item.media);
      } catch (_) { r = { ok: false, retryable: true }; }
      if (r.ok) {
        succeeded++;
        pushHistory({ at: now, service: item.service, status: 'ok', key: item.media.key, kind: item.media.kind, display: item.media.display, title: item.media.title || item.media.show, year: item.media.year || null, season: item.media.season || null, episode: item.media.episode || null });
      } else if (r.retryable) {
        const attempts = (item.attempts || 0) + 1;
        if (attempts < MAX_ATTEMPTS) {
          const backoff = Math.min(60 * 60 * 1000, 60000 * Math.pow(2, attempts - 1));
          remaining.push(Object.assign({}, item, { attempts, nextRetryAt: now + backoff }));
        }
      } else if (!r.skipped) {
        pushHistory({ at: now, service: item.service, status: 'error', error: r.reason || (r.status ? `HTTP ${r.status}` : 'failed'), key: item.media.key, kind: item.media.kind, display: item.media.display, title: item.media.title || item.media.show, year: item.media.year || null, season: item.media.season || null, episode: item.media.episode || null });
      }
    }
    writeJson(queueFile, remaining);
    return { ok: true, retried: q.length, succeeded, remaining: remaining.length };
  }

  function exportLetterboxdCsv() {
    return formatLetterboxdCsv(getHistory());
  }

  return { getConfig, setConfig, getHistory, getQueue, record, retryQueue, exportLetterboxdCsv, parseMediaIdentity };
}

function register(ipcMain, electron) {
  const { app, dialog } = electron;
  const scrobbler = createScrobbler({ userDataDir: app.getPath('userData') });
  ipcMain.handle('scrobble-get-config', () => scrobbler.getConfig());
  ipcMain.handle('scrobble-set-config', (_e, patch) => scrobbler.setConfig(patch));
  ipcMain.handle('scrobble-parse', (_e, p) => parseMediaIdentity(p && p.url, p && p.title));
  ipcMain.handle('scrobble-record', (_e, p) => scrobbler.record(p));
  ipcMain.handle('scrobble-history', () => ({ history: scrobbler.getHistory(), queued: scrobbler.getQueue().length }));
  ipcMain.handle('scrobble-retry-queue', () => scrobbler.retryQueue());
  ipcMain.handle('scrobble-export-letterboxd-csv', async (_e, opts) => {
    const csv = scrobbler.exportLetterboxdCsv();
    if (opts && opts.save) {
      const res = await dialog.showSaveDialog({
        title: 'Export Letterboxd diary CSV',
        defaultPath: 'deck-letterboxd-diary.csv',
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(res.filePath, csv, 'utf8');
      return { ok: true, path: res.filePath };
    }
    return { ok: true, csv };
  });
  return scrobbler;
}

module.exports = { register, createScrobbler, parseMediaIdentity, formatLetterboxdCsv };
