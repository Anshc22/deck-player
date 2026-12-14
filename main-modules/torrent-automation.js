'use strict';
// Background torrent automation that keeps running while the Torrent Browser
// is closed: completion actions (play / queue in Deck) and pausing Deck's
// downloads while Deck itself is playing.
const fs = require('fs'), path = require('path');
const MEDIA = /\.(?:mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|mp3|m4a|aac|flac|ogg|opus|wav|wma)$/i;
const VIDEO = /\.(?:mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg)$/i;
const UNSAFE = /(?:^|[/\\])\.\.(?:[/\\]|$)|^(?:[/\\]|[a-z]:)/i;
const HASH = /^(?:[a-f\d]{40}|[a-f\d]{64})$/i;
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
function create({ file, client, config, isConnected, isDeckTorrent, isPlaying, send, notify, version, now = Date.now, interval = 8000, onComplete = null }) {
  let state = null, timer = null, busy = false, quietTicks = 0, stopped = false;
  function load() {
    if (state) return state;
    state = { actions: {}, paused: [] };
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
      for (const [hash, a] of Object.entries(saved.actions || {})) if (HASH.test(hash) && a && ['play', 'queue'].includes(a.action)) state.actions[hash.toLowerCase()] = { action: a.action, title: String(a.title || '').slice(0, 300), added: Number(a.added) || now() };
      state.paused = (saved.paused || []).filter(h => HASH.test(h)).map(h => h.toLowerCase());
    } catch (_) {}
    return state;
  }
  function save() {
    try { const target = file(); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target + '.tmp', JSON.stringify({ version: 1, ...state })); fs.renameSync(target + '.tmp', target); } catch (_) {}
  }
  const exempt = new Set();
  function setAction(hash, action, title) {
    load(); hash = String(hash || '').toLowerCase(); if (!HASH.test(hash)) return;
    if (action === 'play' || action === 'queue') state.actions[hash] = { action, title: String(title || '').slice(0, 300), added: now() };
    else delete state.actions[hash];
    save(); schedule();
  }
  function actions() { return { ...load().actions }; }
  // A resume the user asked for during playback is never re-paused.
  function userResumed(hashes) { load(); for (const h of hashes) { const k = String(h).toLowerCase(); exempt.add(k); state.paused = state.paused.filter(x => x !== k); } save(); }
  function mediaFiles(torrent, files) {
    const base = path.resolve(torrent.save_path || '');
    const prefix = base.endsWith(path.sep) ? base : base + path.sep;
    let realPrefix = '';
    try {
      const realBase = fs.realpathSync(base);
      realPrefix = realBase.endsWith(path.sep) ? realBase : realBase + path.sep;
    } catch (_) {}
    return files.map((f, i) => ({ ...f, index: f.index ?? i, name: String(f.name || '') }))
      .filter(f => MEDIA.test(f.name) && !UNSAFE.test(f.name) && f.priority !== 0)
      .map(f => ({ ...f, full: path.resolve(base, f.name) }))
      .filter(f => {
        if (!f.full.toLowerCase().startsWith(prefix.toLowerCase())) return false;
        if (fs.existsSync(f.full)) {
          if (!realPrefix) return false;
          try {
            const rf = fs.realpathSync(f.full);
            if (!rf.toLowerCase().startsWith(realPrefix.toLowerCase())) return false;
          } catch (_) { return false; }
        }
        return true;
      })
      .sort((a, b) => (VIDEO.test(b.name) - VIDEO.test(a.name)) || natural(a.name, b.name));
  }
  const fileUrl = full => require('url').pathToFileURL(full).href;
  async function runActions() {
    const pending = Object.keys(load().actions); if (!pending.length) return;
    const list = await client.qbit('torrents/info', { hashes: pending.join('|') });
    const found = new Map(list.map(t => [String(t.hash).toLowerCase(), t]));
    let changed = false;
    for (const hash of pending) {
      const a = state.actions[hash], t = found.get(hash);
      if (!t || now() - a.added > 14 * 86400000) { delete state.actions[hash]; changed = true; continue; }
      if (/metaDL/i.test(t.state)) continue;
      const files = mediaFiles(t, await client.qbit('torrents/files', { hash }));
      if (!files.length) { if (t.progress >= 1) { delete state.actions[hash]; changed = true; notify({ message: (a.title || t.name) + ' finished, but it has no playable media files.' }); } continue; }
      if (a.action === 'play') {
        const first = files[0];
        if (!(first.progress >= 1) || !fs.existsSync(first.full)) continue;
        send({ type: 'load', url: fileUrl(first.full), title: path.basename(first.name) }, true);
        notify({ message: 'Playing ' + path.basename(first.name) + ' in Deck.', actions: [{ label: 'Reveal', act: 'fileAction', hash, index: first.index, action: 'reveal' }] });
        if (onComplete) { try { await onComplete({ hash }); } catch (_) {} }
      } else {
        if (!(t.progress >= 1) && !files.every(f => f.progress >= 1)) continue;
        const ready = files.filter(f => fs.existsSync(f.full));
        if (!ready.length) continue;
        for (const f of ready.sort((x, y) => natural(x.name, y.name))) send({ type: 'queue-add', url: fileUrl(f.full), title: path.basename(f.name) }, false);
        notify({ message: ready.length + ' file' + (ready.length === 1 ? '' : 's') + ' from ' + (a.title || t.name) + ' added to Deck’s queue.', actions: ready.length ? [{ label: 'Play first', act: 'fileAction', hash, index: ready.sort((x, y) => natural(x.name, y.name))[0].index, action: 'play' }, { label: 'Reveal', act: 'fileAction', hash, index: ready.sort((x, y) => natural(x.name, y.name))[0].index, action: 'reveal' }] : [] });
        if (onComplete) { try { await onComplete({ hash }); } catch (_) {} }
      }
      delete state.actions[hash]; changed = true;
    }
    if (changed) save();
  }
  const ACTIVE = /^(?:downloading|stalledDL|metaDL|queuedDL|checkingDL|allocating)$/;
  async function runPause() {
    load();
    const enabled = !!config().pauseWhilePlaying;
    if (!enabled && !state.paused.length) return;
    const playing = enabled && await isPlaying();
    if (playing) {
      quietTicks = 0;
      const list = (await client.qbit('torrents/info')).filter(t => isDeckTorrent(t) && ACTIVE.test(t.state) && !t.force_start && !exempt.has(String(t.hash).toLowerCase()));
      if (!list.length) return;
      const hashes = list.map(t => String(t.hash).toLowerCase());
      await client.qbit('torrents/' + (version() >= 5 ? 'stop' : 'pause'), { hashes: hashes.join('|') }, true);
      state.paused = [...new Set(state.paused.concat(hashes))]; save();
      notify({ message: 'Paused ' + hashes.length + ' download' + (hashes.length === 1 ? '' : 's') + ' while Deck plays.', refresh: true });
      return;
    }
    // Two quiet ticks first, so pausing a video or seeking doesn't flap downloads.
    if (!state.paused.length || ++quietTicks < 2) return;
    const resume = state.paused.slice();
    await client.qbit('torrents/' + (version() >= 5 ? 'start' : 'resume'), { hashes: resume.join('|') }, true);
    state.paused = state.paused.filter(h => !resume.includes(h));
    exempt.clear();
    save();
    notify({ message: 'Deck stopped playing; resumed ' + resume.length + ' download' + (resume.length === 1 ? '' : 's') + '.', refresh: true });
  }
  async function tick() {
    timer = null;
    if (stopped) return;
    if (busy) return schedule();
    busy = true;
    try {
      if (isConnected()) {
        try { await runActions(); } catch (_) {}
        try { await runPause(); } catch (_) {}
      }
    } finally { busy = false; if (!stopped) schedule(); }
  }
  function schedule() {
    if (stopped || timer) return;
    load();
    if (!Object.keys(state.actions).length && !state.paused.length && !config().pauseWhilePlaying) return;
    timer = setTimeout(tick, interval);
    timer.unref?.();
  }
  function stop() { stopped = true; clearTimeout(timer); timer = null; }
  return { setAction, actions, userResumed, schedule, stop, tick, mediaFiles };
}
module.exports = { create };
