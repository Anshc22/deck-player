'use strict';
// Per-source search health: last success, rolling latency, success rate and
// the most recent error. Persisted so the dashboard survives restarts.
const fs = require('fs'), path = require('path');
const WINDOW = 20;
function create({ file, now = Date.now }) {
  let data = null, timer = null;
  function load() {
    if (data) return data;
    data = Object.create(null);
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
      for (const [id, h] of Object.entries(saved.sources || {})) if (/^[a-z\d:_-]{1,120}$/i.test(id) && h && typeof h === 'object') data[id] = { lastOk: Number(h.lastOk) || null, lastError: String(h.lastError || '').slice(0, 240), lastErrorAt: Number(h.lastErrorAt) || null, runs: Array.isArray(h.runs) ? h.runs.filter(r => r && typeof r.ms === 'number').slice(-WINDOW) : [] };
    } catch (_) {}
    return data;
  }
  function save() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { const target = file(); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target + '.tmp', JSON.stringify({ version: 1, sources: data })); fs.renameSync(target + '.tmp', target); } catch (_) {}
    }, 1500);
  }
  function record(id, { ok, ms, error, count }) {
    const h = load()[id] || (data[id] = { lastOk: null, lastError: '', lastErrorAt: null, runs: [] });
    h.runs.push({ ok: !!ok, ms: Math.max(0, Math.round(ms || 0)), at: now(), count: Number.isFinite(count) ? count : null });
    if (h.runs.length > WINDOW) h.runs.splice(0, h.runs.length - WINDOW);
    if (ok) h.lastOk = now(); else { h.lastError = String(error || 'Request failed').slice(0, 240); h.lastErrorAt = now(); }
    save();
  }
  function snapshot() {
    return Object.fromEntries(Object.entries(load()).map(([id, h]) => {
      const okRuns = h.runs.filter(r => r.ok);
      return [id, { lastOk: h.lastOk, lastError: h.lastError, lastErrorAt: h.lastErrorAt, checks: h.runs.length, successRate: h.runs.length ? okRuns.length / h.runs.length : null, avgMs: okRuns.length ? Math.round(okRuns.reduce((a, r) => a + r.ms, 0) / okRuns.length) : null, lastCount: okRuns.length ? okRuns[okRuns.length - 1].count : null }];
    }));
  }
  function clear() { data = Object.create(null); save(); }
  return { record, snapshot, clear };
}
module.exports = { create };
