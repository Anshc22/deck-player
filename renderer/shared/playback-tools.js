(function(root) {
  'use strict';
  const finite = n => typeof n === 'number' && Number.isFinite(n);
  function clampTime(t, duration) {
    if (!finite(+t)) return null;
    return Math.max(0, finite(duration) && duration > 0 ? Math.min(Math.max(0, duration - 0.001), +t) : +t);
  }
  class SeekTrail {
    constructor(limit = 100) { this.limit = limit; this.entries = []; this.cursor = 0; }
    record(from, to, label = 'Seek') {
      if (!finite(from) || !finite(to) || from < 0 || to < 0 || Math.abs(from - to) < 0.0005) return false;
      this.entries.splice(this.cursor);
      this.entries.push({ from, to, label });
      if (this.entries.length > this.limit) this.entries.shift();
      this.cursor = this.entries.length;
      return true;
    }
    target(dir, current) {
      const entry = this.entries[dir < 0 ? this.cursor - 1 : this.cursor];
      if (!entry) return null;
      return { entry, value: dir < 0 ? entry.from : entry.to, current, dir };
    }
    commit(move) {
      if (!move || move.entry !== this.entries[move.dir < 0 ? this.cursor - 1 : this.cursor]) return false;
      if (move.dir < 0) { if (finite(move.current)) move.entry.to = move.current; this.cursor--; }
      else this.cursor++;
      return true;
    }
    get canUndo() { return this.cursor > 0; }
    get canRedo() { return this.cursor < this.entries.length; }
  }
  function fpsInfo(video) {
    const probed = +(video && video._deckInfo && video._deckInfo.video && video._deckInfo.video.fps);
    const measured = +(video && video._pbFps);
    if (probed >= 1 && probed <= 240) return { fps: probed, source: video?._deckInfo?.video?.variableRate ? 'variable-rate file average' : 'file metadata', estimated: !!video?._deckInfo?.video?.variableRate };
    if (measured >= 1 && measured <= 240) return { fps: measured, source: 'measured', estimated: true };
    return { fps: 30, source: 'assumed', estimated: true };
  }
  function frameAt(t, fps) { return Math.max(0, Math.floor(Math.max(0, +t || 0) * fps + 0.0001)); }
  function frameTarget(t, dir, count, fps, duration) {
    if (!(finite(fps) && fps > 0)) return null;
    return clampTime((frameAt(t, fps) + (dir < 0 ? -1 : 1) * Math.max(1, Math.floor(count || 1))) / fps + 0.00001, duration);
  }
  function timecode(t, format = 'clock', fps = 30) {
    t = Math.max(0, finite(t) ? t : 0);
    if (format === 'seconds') return t.toFixed(3) + ' s';
    const pad = (v, n = 2) => String(v).padStart(n, '0');
    if (format === 'frames') {
      const n = frameAt(t, fps), base = Math.max(1, Math.round(fps));
      return pad(Math.floor(n / (base * 3600))) + ':' + pad(Math.floor(n / (base * 60)) % 60) + ':' + pad(Math.floor(n / base) % 60) + ':' + pad(n % base);
    }
    const ms = Math.floor(t * 1000 + 0.0001), seconds = Math.floor(ms / 1000);
    return pad(Math.floor(seconds / 3600)) + ':' + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60) + '.' + pad(ms % 1000, 3);
  }
  function fineWindow(center, duration, span = 10) {
    const end = finite(duration) && duration > 0 ? Math.max(0, duration - 0.001) : Math.max(0, center + span / 2);
    const width = Math.min(span, end);
    const lo = Math.max(0, Math.min(end - width, center - width / 2));
    return { lo, hi: lo + width };
  }
  const fields = ['speed', 'volume', 'muted', 'quality', 'cc', 'zoom', 'autoNext'];
  function clean(values) {
    const out = {};
    if (!values || typeof values !== 'object') return out;
    if (finite(values.speed) && values.speed >= 0.0625 && values.speed <= 4) out.speed = values.speed;
    if (finite(values.volume) && values.volume >= 0 && values.volume <= 200) out.volume = values.volume;
    for (const k of ['muted', 'cc', 'autoNext']) if (typeof values[k] === 'boolean') out[k] = values[k];
    if (typeof values.quality === 'string' && /^(auto|ladder|audio|\d{3,4})$/.test(values.quality)) out.quality = values.quality;
    if (values.zoom && typeof values.zoom === 'object') {
      const z = values.zoom, num = (value, fallback) => finite(value) ? value : fallback;
      out.zoom = { mode: typeof z.mode === 'string' ? z.mode : 'fit', z: Math.max(0.1, Math.min(10, num(z.z, 1))), x: num(z.x, 0), y: num(z.y, 0), rot: num(z.rot, 0), fh: z.fh === true, fv: z.fv === true };
    }
    return out;
  }
  function resolve(layers) {
    const result = {};
    for (const layer of layers) for (const [key, value] of Object.entries(clean(layer.values))) {
      const chain = result[key] ? result[key].chain : [];
      result[key] = { value, source: layer.source, key: layer.key, chain: [...chain, { source: layer.source, value, key: layer.key }] };
    }
    return result;
  }
  function compatible(info) { return !!(info && info.ok && info.plan && !info.plan.need && (!info.video || info.video.ok !== false)); }
  function transitionSeconds(mode, seconds, currentAudio, nextAudio) {
    return mode === 'crossfade' && currentAudio && nextAudio ? Math.max(0, Math.min(12, +seconds || 0)) : 0;
  }
  const api = { SeekTrail, clampTime, fpsInfo, frameAt, frameTarget, timecode, fineWindow, fields, clean, resolve, compatible, transitionSeconds };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DeckPlaybackTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
