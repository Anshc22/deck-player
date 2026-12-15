// Automatic runtime updater for the video players (hls.js / dash.js).
// Compares the active version (runtime override in userData/vendor-updates/ or
// bundled renderer/vendor/) against the latest npm release via jsDelivr API,
// and automatically downloads + syntax-checks newer releases into userData so
// no manual download or rebuild is needed.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PINNED = { hls: '1.7.3', dash: '5.2.1' }; // renderer/vendor as shipped
const FILES = { hls: 'hls.min.js', dash: 'dash.all.min.js' };

function vendorDir(app) {
  try {
    if (app && app.getAppPath) {
      const p = path.join(app.getAppPath(), 'renderer', 'vendor');
      if (fs.existsSync(p)) return p;
    }
  } catch (_) {}
  return path.join(__dirname, '..', 'renderer', 'vendor');
}

function overrideDir(app) {
  try {
    if (app && app.getPath) return path.join(app.getPath('userData'), 'vendor-updates');
  } catch (_) {}
  return null;
}

function readHead(f, n) {
  try {
    const fd = fs.openSync(f, 'r');
    const buf = Buffer.alloc(n || 400000);
    const r = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    return buf.subarray(0, r).toString('utf8');
  } catch (_) { return ''; }
}

function parseVersionFromText(kind, t) {
  if (!t) return null;
  let m;
  if (kind === 'hls') {
    m = t.match(/hls\.js version (\d+\.\d+\.\d+[^"'\s\\]*)/) || t.match(/"version"\s*:\s*"(\d+\.\d+\.\d+[^"]*)"/);
  } else {
    m = t.match(/const r="(\d+\.\d+\.\d+[^"]*)"/) || t.match(/version:\s*"(\d+\.\d+\.\d+[^"]*)"/);
  }
  if (m) return m[1];
  const any = t.match(/(\d+\.\d+\.\d+)/);
  return any ? any[1] : null;
}

function localVersion(kind, dir) {
  const file = path.join(dir, FILES[kind]);
  const t = readHead(file, 900000);
  return parseVersionFromText(kind, t);
}

const cmp = (a, b) => {
  const pa = String(a || '').split('.').map(x => parseInt(x, 10) || 0);
  const pb = String(b || '').split('.').map(x => parseInt(x, 10) || 0);
  for (let k = 0; k < 3; k++) { if (pa[k] !== pb[k]) return pa[k] < pb[k] ? -1 : 1; }
  return 0;
};

function readManifest(dir) {
  try {
    if (!dir) return {};
    const p = path.join(dir, 'manifest.json');
    if (!fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch (_) { return {}; }
}

function writeManifest(dir, data) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, 'manifest.json');
    const tmp = p + '.tmp.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, p);
  } catch (_) {}
}

const verifiedCache = new Map(); // oFile -> { key: 'mtime:size:sha', ok: boolean }

function validateOverride(app, kind) {
  const filename = FILES[kind];
  if (!filename) return null;
  const oDir = overrideDir(app);
  if (!oDir) return null;
  const oFile = path.join(oDir, filename);
  try {
    if (!fs.existsSync(oFile)) return null;
    const st = fs.statSync(oFile);
    if (!st.isFile() || st.size < 50000 || st.size > 10 * 1024 * 1024) return null;
    const manifest = readManifest(oDir);
    const entry = manifest[kind];
    const oVer = entry && entry.version;
    const expectedSha = entry && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(entry.sha256)
      ? entry.sha256.toLowerCase()
      : '';
    if (!oVer || !expectedSha) return null;
    const bVer = localVersion(kind, vendorDir(app)) || PINNED[kind];
    if (cmp(oVer, bVer) <= 0) return null;
    const cacheKey = `${st.mtimeMs}:${st.size}:${expectedSha}`;
    const cached = verifiedCache.get(oFile);
    if (cached && cached.key === cacheKey) {
      return cached.ok ? { file: oFile, version: oVer } : null;
    }
    const actualSha = crypto.createHash('sha256').update(fs.readFileSync(oFile)).digest('hex').toLowerCase();
    const ok = actualSha === expectedSha;
    verifiedCache.set(oFile, { key: cacheKey, ok });
    return ok ? { file: oFile, version: oVer } : null;
  } catch (_) {}
  return null;
}

function resolveVendorFile(app, filename) {
  const kind = filename === FILES.hls ? 'hls' : (filename === FILES.dash ? 'dash' : null);
  if (!kind) return null;
  const v = validateOverride(app, kind);
  return v ? v.file : null;
}

function activeVersion(kind, app) {
  const bVer = localVersion(kind, vendorDir(app)) || PINNED[kind];
  const v = validateOverride(app, kind);
  if (v) return { version: v.version, source: 'auto-updated' };
  return { version: bVer, source: 'bundled' };
}

async function fetchPackageFileSha256(kind, version, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 12000);
  try {
    const name = kind === 'hls' ? 'hls.js' : 'dashjs';
    const targetPath = kind === 'hls' ? '/dist/hls.min.js' : '/dist/dash.all.min.js';
    const r = await fetch(`https://data.jsdelivr.com/v1/packages/npm/${name}@${encodeURIComponent(version)}/flat`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error('metadata HTTP ' + r.status);
    const j = await r.json();
    const hit = Array.isArray(j && j.files) ? j.files.find(f => f && f.name === targetPath && typeof f.hash === 'string') : null;
    if (!hit) throw new Error('missing integrity hash in package metadata');
    return Buffer.from(hit.hash, 'base64').toString('hex').toLowerCase();
  } finally { clearTimeout(to); }
}

async function latestNpm(pkg, ms) {
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, ms || 12000);
  try {
    const name = pkg === 'hls' ? 'hls.js' : 'dashjs';
    const r = await fetch('https://data.jsdelivr.com/v1/packages/npm/' + name, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const tags = j && j.tags;
    const v = tags && (tags.latest || tags.version);
    if (!v || !/^\d+\.\d+\.\d+/.test(v)) throw new Error('no version field');
    return String(v);
  } finally { clearTimeout(to); }
}

async function downloadAndInstall(app, kind, version, cdnUrl, onVendorUpdated) {
  const oDir = overrideDir(app);
  if (!oDir) throw new Error('no userData dir');
  const expectedSha = await fetchPackageFileSha256(kind, version);
  const ctrl = new AbortController();
  const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 30000);
  let part = '';
  try {
    const r = await fetch(cdnUrl, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    const text = buf.toString('utf8');
    if (!text || buf.length < 50000 || buf.length > 10 * 1024 * 1024 || /^\s*</.test(text)) {
      throw new Error('invalid JS bundle');
    }
    const actualSha = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
    if (actualSha !== expectedSha) {
      throw new Error('integrity mismatch for ' + FILES[kind]);
    }
    // Syntax-check before saving so a corrupt download can never break playback.
    new vm.Script(text, { filename: FILES[kind] });
    fs.mkdirSync(oDir, { recursive: true });
    const dest = path.join(oDir, FILES[kind]);
    part = dest + '.part.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(part, buf);
    fs.renameSync(part, dest);
    part = '';
    const manifest = readManifest(oDir);
    manifest[kind] = {
      version,
      sha256: actualSha,
      updatedAt: new Date().toISOString()
    };
    writeManifest(oDir, manifest);
    verifiedCache.delete(dest);
    if (typeof onVendorUpdated === 'function') {
      try { onVendorUpdated(kind, dest, version); } catch (_) {}
    }
    return true;
  } finally {
    clearTimeout(to);
    if (part) { try { fs.unlinkSync(part); } catch (_) {} }
  }
}

async function checkVersions(app, mock, opts = {}) {
  if (mock === 'sample') {
    return {
      ok: true,
      via: 'sample',
      hls: { local: PINNED.hls, latest: '9.9.9', file: FILES.hls, cdn: 'https://cdn.jsdelivr.net/npm/hls.js@9.9.9/dist/hls.min.js', source: 'bundled', updated: false },
      dash: { local: PINNED.dash, latest: PINNED.dash, file: FILES.dash, cdn: 'https://cdn.jsdelivr.net/npm/dashjs@' + PINNED.dash + '/dist/dash.all.min.js', source: 'bundled', updated: false },
      update: true,
      updatedAny: false
    };
  }
  const autoApply = opts.autoUpdate !== false;
  const ah = activeVersion('hls', app);
  const ad = activeVersion('dash', app);
  let lh = ah.version, ld = ad.version;
  let sh = ah.source, sd = ad.source;
  let latestH = null, latestD = null, err = '';
  try { latestH = await latestNpm('hls'); } catch (e) { err = String((e && e.message) || e).slice(0, 60); }
  try { latestD = await latestNpm('dash'); } catch (e) { err = (err ? err + '; ' : '') + String((e && e.message) || e).slice(0, 60); }
  if (!latestH && !latestD) {
    return { ok: false, error: 'latest versions unreadable (' + (err || 'offline?') + ')', hls: { local: lh, latest: null, source: sh }, dash: { local: ld, latest: null, source: sd } };
  }

  const cdnH = latestH ? 'https://cdn.jsdelivr.net/npm/hls.js@' + latestH + '/dist/hls.min.js' : null;
  const cdnD = latestD ? 'https://cdn.jsdelivr.net/npm/dashjs@' + latestD + '/dist/dash.all.min.js' : null;
  let updatedH = false, updatedD = false;
  let prevH = lh, prevD = ld;

  if (autoApply && latestH && cdnH && cmp(lh, latestH) < 0) {
    try {
      await downloadAndInstall(app, 'hls', latestH, cdnH, opts.onVendorUpdated);
      updatedH = true;
      lh = latestH;
      sh = 'auto-updated';
    } catch (_) {}
  }
  if (autoApply && latestD && cdnD && cmp(ld, latestD) < 0) {
    try {
      await downloadAndInstall(app, 'dash', latestD, cdnD, opts.onVendorUpdated);
      updatedD = true;
      ld = latestD;
      sd = 'auto-updated';
    } catch (_) {}
  }

  const upd = (!!latestH && cmp(lh, latestH) < 0) || (!!latestD && cmp(ld, latestD) < 0);
  return {
    ok: true,
    via: 'jsdelivr',
    hls: { local: lh, prev: prevH, latest: latestH, file: FILES.hls, cdn: cdnH, source: sh, updated: updatedH },
    dash: { local: ld, prev: prevD, latest: latestD, file: FILES.dash, cdn: cdnD, source: sd, updated: updatedD },
    update: upd,
    updatedAny: updatedH || updatedD
  };
}

function create({ app, ipcMain, onVendorUpdated }) {
  const register = () => {
    ipcMain.handle('player-versions', async (_e, p) => {
      try {
        return await checkVersions(app, p && p.mock, {
          autoUpdate: !(p && p.autoUpdate === false),
          onVendorUpdated
        });
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e).slice(0, 140) };
      }
    });
  };
  return {
    register,
    resolveVendorFile: (filename) => resolveVendorFile(app, filename)
  };
}

module.exports = { create, PINNED, localVersion, cmp, resolveVendorFile };
