  // ═══ Memory panel: what uses RAM, grouped, with close / sleep buttons ═══
  // More ▾ ▸ Memory usage (Ctrl+Shift+M). Every process Deck runs, grouped as
  // Videos (per slot), Windows, Background helpers (hidden pages, ffmpeg) and
  // Deck itself (engine, window, graphics, network, sound). Updates every 2 s.
  const MEMP = { timer: 0, last: null };
  const memFmt = (mb) => mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : Math.round(mb) + ' MB';
  function memHost(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
  function memSlotLabel(i) {
    const s = slots[i];
    if (!s) return 'Slot ' + (i + 1);
    let t = '';
    try { t = (typeof deckFriendlyLabel === 'function' && deckFriendlyLabel(s.url, s.label)) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:12', e); }
    return String(t || s.label || (s.parsed && s.parsed.label) || s.url || 'Slot ' + (i + 1)).slice(0, 90);
  }
  function memSlotKind(i) {
    const k = (slots[i] && slots[i].parsed && slots[i].parsed.kind) || '';
    if (/^youtube/.test(k)) return 'YouTube';
    if (/^twitch/.test(k)) return 'Twitch';
    if (/^kick/.test(k)) return 'Kick';
    if (k === 'spotify') return 'Spotify';
    if (k === 'local-direct') return (slots[i].parsed.file ? 'Local file' : 'Direct stream');
    return k ? k.replace(/-/g, ' ') : 'Video';
  }
  // What each slot is made of in the page: an iframe (own process), a
  // webview (own process) or a native <video> (inside the Deck window).
  // Plain data, so a popped-out Memory window can get it from the main one.
  function memSlotParts() {
    const out = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      if (!slots[i] || !screens[i]) continue;
      if (typeof layoutCount === 'number' && i >= layoutCount && !screens[i].querySelector('iframe, webview, video')) continue;
      const sc = screens[i];
      const p = { i, hosts: [], wcIds: [], native: !!sc.querySelector('video.nv-main, video'), asleep: !!sc.querySelector('.slot-sleep'), label: memSlotLabel(i), kind: memSlotKind(i), canSleep: false };
      p.url=slots[i].url;
      try {
        const info=deckVinfoGet(p.url)||{};
        p.platform=deckPlatOf(p.url);p.thumb=info.thumb||deckLiveThumb(p.url)||deckTipThumb(p.url)||'';
        p.avatar=info.avatar||avatarCacheGet(p.url)||(info.channelId&&avatarCacheGet('https://www.youtube.com/channel/'+info.channelId))||'';
        if(!p.avatar&&typeof deckMediaTipAvatarLoad==='function')deckMediaTipAvatarLoad(p.url);
      } catch (_e) { deckDebugCatch('109-memory-panel', _e); }
      try { p.canSleep = !p.asleep && !!slpEligible(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:34', e); }
      sc.querySelectorAll('iframe').forEach((f) => { const h = memHost(f.src); if (h) p.hosts.push(h); });
      sc.querySelectorAll('webview').forEach((w) => { try { p.wcIds.push(w.getWebContentsId()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:36', e); } });
      out.push(p);
    }
    return out;
  }
  function memMainInfo() {
    let heap = 0;
    try { heap = Math.round(((performance.memory && performance.memory.usedJSHeapSize) || 0) / 1048576); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:43', e); }
    return { parts: memSlotParts(), heap, at: Date.now() };
  }
  // Popped-out window (?deckwindow=panel&panel=mem) <-> main window.
  const MEM_IS_POP = (function() { try { return deckIsPanelWindow() && deckPanelParams().panel === 'mem'; } catch (e) { return false; } })();
  let memChan = null;
  try { memChan = new BroadcastChannel('deck-mem'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:49', e); }
  function memAct(a) {
    if (MEM_IS_POP) { try { memChan.postMessage(Object.assign({ type: 'act' }, a)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:51', e); } return; }
    try {
      if (a.what === 'sleep') { const p = pbPos(a.slot); slpSleep(a.slot, p ? p.t : 0); }
      else if (a.what === 'close') closeSlot(a.slot);
      else if (a.what === 'sleep-paused') {
        let n = 0;
        for (let i = 0; i < layoutCount; i++) { try { if (SLP.asleep[i] || !slpEligible(i)) continue; const p = pbPos(i); if (p && p.paused && p.t > 3) { slpSleep(i, p.t); n++; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:57', err); } }
        errorLine.textContent = n ? 'Put ' + n + ' paused video' + (n === 1 ? '' : 's') + ' to sleep.' : 'No paused videos to put to sleep (live streams never sleep).';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:60', e); }
  }
  const MEM_IS_MAIN = (function() { try { const q = new URLSearchParams(location.search); return !q.get('deckwindow') && !q.get('pip') && !q.get('workspace'); } catch (e) { return false; } })();
  if (memChan && MEM_IS_MAIN) {
    memChan.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.type === 'req') { try { memChan.postMessage({ type: 'info', info: memMainInfo() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:66', e); } }
      else if (m.type === 'act') memAct(m);
    };
  }
  function memInfo() {
    if (!MEM_IS_POP) return memMainInfo();
    return MEMP.remote || { parts: [], heap: 0, at: 0 };
  }
  // Every Deck window loads the same page (title "Deck"), so name windows
  // from their URL: ?pip=1, ?deckwindow=wall|control|panel&panel=<id>.
  const MEM_PANELS = { vod: 'VOD browser', related: 'Up next', history: 'History & stats', playlists: 'Playlists', queue: 'Media library', library: 'Favorites', transcript: 'Transcript', airecap: 'AI recap', mem: 'Memory usage' };
  function memWinName(w) {
    let u = null;
    try { u = new URL(w.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:79', e); }
    const title = String(w.title || '').trim();
    if (u && /^(127\.0\.0\.1|localhost)$/.test(u.hostname) && (u.searchParams.get('pip') || u.searchParams.get('deckwindow'))) {
      const q = u.searchParams;
      if (q.get('pip')) { const h = memHost(q.get('src') || ''); return ['Mini player (picture-in-picture)', 'Pop-out player' + (h ? ' · ' + h : '') + (q.get('chat') ? ' with chat' : '')]; }
      const m = (q.get('deckwindow') || '').toLowerCase();
      if (m === 'wall') return ['Video wall', 'Second window showing your slots full screen'];
      if (m === 'control') return ['Control deck', 'Second window with slot controls'];
      if (m === 'panel') { const id = q.get('panel') || ''; return [(MEM_PANELS[id] || id || 'Panel') + ' (popped-out panel)', 'Panel window from the main Deck window']; }
      return ['Deck window (' + m + ')', 'Second Deck window'];
    }
    if (u && u.protocol === 'data:') return [/chat/i.test(title) ? 'Chat pop-out' : (title || 'Deck page'), 'Pop-out window'];
    const h = u ? memHost(w.url) : '';
    if (/sign in|login/i.test(title)) return ['Sign-in window' + (h ? ': ' + h : ''), 'Login page; close it once you are signed in'];
    if (/chat/i.test(title) || /chat|popout/i.test(w.url || '')) return ['Chat pop-out' + (h ? ': ' + h : ''), title && title !== 'Deck Chat' ? title : 'Pop-out window'];
    return ['Web page' + (h ? ': ' + h : ''), (title ? title + ' · ' : '') + 'Separate browser window'];
  }
  // Parts of "Deck itself" that cannot be turned off, and why.
  const MEM_NEED = {
    'Deck engine': 'Needed: it is Deck',
    'Deck window': 'Needed: the app itself; closing or sleeping videos shrinks it',
    'Graphics': 'Needed; shrinks when you sleep or close videos',
    'Network': 'Needed for anything online',
    'Sound output': 'Needed for sound',
    'Storage': 'Needed for settings and history',
    'Data decoder': 'Needed; short-lived'
  };
  const MEM_UTIL = {
    'Network Service': ['Network', 'Downloads pages, video streams and pictures for every slot.'],
    'Audio Service': ['Sound output', 'Mixes and plays the sound of every slot.'],
    'Video Capture': ['Device watcher', 'Started when Deck lists your audio devices (headphone auto-pause, output picker).'],
    'Storage Service': ['Storage', 'Saves settings, history and the page cache.'],
    'Data Decoder Service': ['Data decoder', 'Decodes images and data for Chromium.']
  };
  function memGroup(snap) {
    const info = memInfo();
    const parts = info.parts || [];
    const G = { videos: [], windows: [], helpers: [], core: [] };
    const slotRows = {};
    parts.forEach((p) => {
      slotRows[p.i] = { id: 'slot' + p.i, slot: p.i, name: p.label, sub: 'Slot ' + (p.i + 1) + ' · ' + p.kind + (p.asleep ? ' · asleep' : ''), mb: 0, procs: [], note: '', canSleep: p.canSleep };
      Object.assign(slotRows[p.i],{url:p.url,platform:p.platform,thumb:p.thumb,avatar:p.avatar});
      G.videos.push(slotRows[p.i]);
    });
    let mainMb = 0;
    snap.procs.forEach((pr) => {
      const own = pr.owners || [];
      if (pr.type === 'Browser') { G.core.push({ id: 'p' + pr.pid, name: 'Deck engine', sub: 'Main process: windows, files, the local media server, downloads', mb: pr.mb, pid: pr.pid }); return; }
      if (pr.type === 'GPU') { G.core.push({ id: 'p' + pr.pid, name: 'Graphics', sub: 'Decodes video and draws every slot (more slots and higher resolutions use more)', mb: pr.mb, pid: pr.pid }); return; }
      if (pr.type === 'Utility') {
        const u = MEM_UTIL[pr.name] || [pr.name || 'Helper service', 'A Chromium service Deck needs.'];
        G.core.push({ id: 'p' + pr.pid, name: u[0], sub: u[1], mb: pr.mb, pid: pr.pid });
        return;
      }
      if (pr.type !== 'Tab') { G.core.push({ id: 'p' + pr.pid, name: pr.name || pr.type, sub: 'Chromium ' + String(pr.type).toLowerCase() + ' process', mb: pr.mb, pid: pr.pid }); return; }
      // Renderer processes.
      if (own.some(o => o.kind === 'main')) { mainMb = pr.mb; return; }
      const frames = own.filter(o => o.kind === 'frame' && o.inMain);
      const webv = own.filter(o => o.kind === 'webview');
      const hitSlots = [];
      frames.forEach((f) => { const h = memHost(f.url); parts.forEach((p) => { if (h && p.hosts.some(x => x === h || x.endsWith('.' + h) || h.endsWith('.' + x)) && hitSlots.indexOf(p.i) < 0) hitSlots.push(p.i); }); });
      webv.forEach((w) => { parts.forEach((p) => { if (p.wcIds.indexOf(w.wcId) >= 0 && hitSlots.indexOf(p.i) < 0) hitSlots.push(p.i); }); });
      if (hitSlots.length) {
        const share = pr.mb / hitSlots.length;
        hitSlots.forEach((k) => {
          const r = slotRows[k];
          r.mb += share;
          r.procs.push(pr.pid);
          if (hitSlots.length > 1) r.note = 'Shares one ' + (memHost((frames[0] || webv[0] || {}).url) || 'player') + ' process (' + memFmt(pr.mb) + ') with slot' + (hitSlots.length > 2 ? 's ' : ' ') + hitSlots.filter(x => x !== k).map(x => x + 1).join(', ');
        });
        return;
      }
      const win = own.find(o => o.kind === 'window');
      if (win) { const nm = memWinName(win); G.windows.push({ id: 'p' + pr.pid, name: nm[0], sub: nm[1], mb: pr.mb, close: { kind: 'window', id: win.winId } }); return; }
      const hid = own.find(o => o.kind === 'hidden' || o.kind === 'other');
      if (hid) { G.helpers.push({ id: 'p' + pr.pid, name: 'Hidden page: ' + (memHost(hid.url) || hid.title || 'helper'), sub: 'Deck opened it in the background (stream lookup, sign-in, ad check). Closing it is safe; Deck reopens one when needed.', mb: pr.mb, close: { kind: 'webcontents', id: hid.wcId } }); return; }
      if (webv.length) { G.helpers.push({ id: 'p' + pr.pid, name: 'Embedded page: ' + (memHost(webv[0].url) || 'web view'), sub: 'A web view that is not in a slot', mb: pr.mb, close: { kind: 'webcontents', id: webv[0].wcId } }); return; }
      if (frames.length) { G.helpers.push({ id: 'p' + pr.pid, name: 'Embedded frame: ' + (memHost(frames[0].url) || 'page'), sub: 'An embedded page inside Deck that is not a slot player', mb: pr.mb }); return; }
      G.core.push({ id: 'p' + pr.pid, name: 'Spare page process', sub: 'Chromium keeps one ready so the next page opens fast', mb: pr.mb, pid: pr.pid, opt: 'spare' });
    });
    // Native players live inside the Deck window process.
    const nativeSlots = parts.filter(p => p.native && !p.hosts.length && !p.wcIds.length && !p.asleep);
    const heap = info.heap || 0;
    nativeSlots.forEach((p) => { slotRows[p.i].note = 'Plays inside the Deck window (counted there)'; slotRows[p.i].inMain = true; });
    G.core.unshift({ id: 'mainwin', name: 'Deck window', sub: 'The interface' + (nativeSlots.length ? ', ' + nativeSlots.length + ' local / direct player' + (nativeSlots.length === 1 ? '' : 's') : '') + ', the mixer and chat' + (heap ? ' · scripts ' + memFmt(heap) : ''), mb: mainMb });
    (snap.helpers || []).forEach((h) => {
      const nm = String(h.file || '').split(/[\\/]/).pop();
      G.helpers.push({ id: 'h' + h.pid, name: (h.kind === 'convert' ? (h.video ? 'Converting video: ' : 'Converting sound: ') : 'Live sound: ') + nm, sub: h.kind === 'convert' ? 'ffmpeg · ' + (h.pct || 0) + '% done · stopping it keeps the live sound' : 'ffmpeg · plays this file\'s sound while its copy is made', mb: h.mb, close: { kind: 'helper', id: h.pid }, stopLabel: 'Stop' });
    });
    G.core.forEach((r) => { if (r.name === 'Device watcher') r.opt = 'devices'; else if (!r.opt) r.need = MEM_NEED[r.name] || 'Needed by Chromium'; });
    G.videos.forEach((r) => { r.mb = Math.round(r.mb); });
    Object.keys(G).forEach(k => G[k].sort((a, b) => (b.mb || 0) - (a.mb || 0)));
    return G;
  }
  const MEM_GROUPS = [
    ['videos', 'Videos', 'Each slot\'s player. Online embeds and Spotify run in their own processes; local and direct files play inside the Deck window.'],
    ['windows', 'Windows & pop-outs', 'Chat pop-outs, mini player, video wall and other windows.'],
    ['helpers', 'Background helpers', 'Hidden pages and ffmpeg jobs Deck runs for you.'],
    ['core', 'Deck itself', 'Always running. Graphics grows with the number and size of videos.']
  ];
  const MEM_COLORS = { videos: '#f97316', windows: '#a78bfa', helpers: '#38bdf8', core: '#64748b' };
  // Parts that can be switched off for good (Optional parts section).
  const MEM_OPTS = [
    { key: 'devices', name: 'Headphone auto-pause (Device watcher)', desc: 'Pauses videos when headphones are unplugged or the PC locks. Off: the Device watcher process (about 60 MB) is not started next time; picking an audio output device still starts it.',
      get: () => pfOn('deck_bt_pause', true), set: (v) => pfPut('deck_bt_pause', v ? '1' : '0'), restart: (snap) => !pfOn('deck_bt_pause', true) && snap.procs.some(p => p.name === 'Video Capture') },
    { key: 'spare', name: 'Spare page process', desc: 'Chromium keeps an empty page process ready so new embeds open a little faster. Off: one less process (often 20 to 60 MB).',
      get: (pr) => !(pr && pr.prefs && pr.prefs.noSpare), set: (v) => window.deck.memPrefs({ noSpare: !v }), restart: (snap, pr) => !!(pr && pr.launch && pr.prefs && pr.launch.noSpare !== pr.prefs.noSpare) },
    { key: 'prefetch', name: 'Prepare the next file in advance', desc: 'While a file plays, ffmpeg converts the next file in the folder or queue if it needs it, so it starts at once. Off: no background job until you open the next file.',
      get: () => pfOn('deck_pl_prefetch', true), set: (v) => pfPut('deck_pl_prefetch', v ? '1' : '0'), restart: () => false }
  ];
  function memRender(bd, snap, prefs) {
    const G = memGroup(snap);
    const sum = (k) => G[k].reduce((a, r) => a + (r.mb || 0), 0);
    const allInMain = (k) => G[k].length > 0 && G[k].every(r => r.inMain);
    const total = snap.total || 1;
    const bar = MEM_GROUPS.filter(([k]) => sum(k) > 0).map(([k, t]) => '<i style="flex:' + sum(k) + ';background:' + MEM_COLORS[k] + '" title="' + t + ' · ' + memFmt(sum(k)) + '"></i>').join('');
    const legend = MEM_GROUPS.filter(([k]) => sum(k) > 0 || allInMain(k)).map(([k, t]) => '<span><b style="background:' + MEM_COLORS[k] + '"></b>' + t + ' ' + (sum(k) > 0 ? memFmt(sum(k)) : '(in Deck window)') + '</span>').join('');
    let html = '<div class="mem-top"><div class="mem-total"><b>' + memFmt(total) + '</b><span>used by Deck right now</span></div>' +
      '<button type="button" class="mem-free" title="Put every paused video to sleep (it keeps its place; one click resumes)">Sleep paused videos</button></div>' +
      '<div class="mem-bar">' + bar + '</div><div class="mem-legend">' + legend + '</div>';
    MEM_GROUPS.forEach(([k, t, hint]) => {
      const rows = G[k];
      const groupMb = sum(k);
      const secVal = groupMb > 0
        ? '<em>' + memFmt(groupMb) + '</em>'
        : (allInMain(k) ? '<em>in Deck window</em>' : '');
      html += '<section class="mem-sec"><div class="mem-sec-h"><span>' + t + '</span>' + secVal + '</div><div class="mem-sec-hint">' + hint + '</div>';
      if (!rows.length) html += '<div class="mem-empty">' + (k === 'videos' ? 'No videos open.' : 'Nothing running.') + '</div>';
      rows.forEach((r) => {
        const pct = Math.min(100, (r.mb || 0) / total * 100);
        let btns = '';
        if (r.slot != null) {
          if (r.canSleep) btns += '<button type="button" data-sleep="' + r.slot + '" title="Release the player but keep the slot and its position; one click resumes">Sleep</button>';
          btns += '<button type="button" class="mem-x" data-slotclose="' + r.slot + '" title="Stop this slot and free its memory">Stop slot</button>';
        } else if (r.close) {
          btns += '<button type="button" class="mem-x" data-close="' + escHtml(JSON.stringify(r.close)) + '">' + (r.stopLabel || 'Close') + '</button>';
        } else if (r.opt) {
          const o = MEM_OPTS.find(x => x.key === r.opt);
          btns += o && o.get(prefs) ? '<button type="button" data-opt="' + r.opt + '" data-val="0" title="' + escHtml(o.desc) + '">Turn off</button>' : '<span class="mem-need">Off after restart</span>';
        } else if (r.need) {
          btns += '<span class="mem-need" title="' + escHtml(r.need) + '">Needed</span>';
        }
        const memBadge=(r.platform&&typeof deckPlatSvg==='function')?'<span class="mem-plat-badge" title="'+escHtml(r.platform)+'">'+deckPlatSvg(r.platform||'other')+'</span>':'';
        const art=r.slot==null?'':'<span class="mem-art" aria-hidden="true"><span class="mem-thumb">'+deckPlatSvg(r.platform||'other')+(r.thumb?'<img alt="" loading="lazy" src="'+escHtml(r.thumb)+'" data-remove-on-error="1">':'')+'</span><span class="mem-avatar">'+deckIcon('user')+(r.avatar?'<img alt="" loading="lazy" src="'+escHtml(r.avatar)+'" data-remove-on-error="1">':'')+memBadge+'</span></span>';
        html += '<div class="mem-row' + (r.inMain ? ' inmain' : '') + '">'+art+'<div class="mem-row-m"><b></b><span class="mem-sub"></span>' + (r.note ? '<span class="mem-note"></span>' : '') + '</div>' +
          '<div class="mem-row-v">' + (r.inMain ? '<em>in Deck window</em>' : '<em>' + memFmt(r.mb || 0) + '</em><i style="width:' + pct.toFixed(1) + '%;background:' + MEM_COLORS[k] + '"></i>') + '</div>' +
          '<div class="mem-row-b">' + btns + '</div></div>';
      });
      html += '</section>';
    });
    let pending = false;
    html += '<section class="mem-sec mem-opts"><div class="mem-sec-h"><span>Optional parts</span></div><div class="mem-sec-hint">Turn off what you do not use. Deck remembers these.</div>';
    MEM_OPTS.forEach((o) => {
      const on = !!o.get(prefs);
      const rs = !!o.restart(snap, prefs);
      if (rs) pending = true;
      html += '<div class="mem-row mem-opt"><div class="mem-row-m"><b>' + escHtml(o.name) + '</b><span class="mem-sub">' + escHtml(o.desc) + '</span>' + (rs ? '<span class="mem-note">Turned off; frees its memory after a restart</span>' : '') + '</div>' +
        '<div class="mem-row-b"><button type="button" class="mem-sw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + on + '" data-opt="' + o.key + '" data-val="' + (on ? 0 : 1) + '" title="' + (on ? 'Turn off' : 'Turn on') + '"><i></i></button></div></div>';
    });
    if (pending) html += '<div class="mem-restart"><span>Restart Deck to free the parts you turned off.</span><button type="button" data-restart="1">Restart Deck</button></div>';
    html += '</section>';
    const body = bd.querySelector('.mem-body');
    if (!body) return;
    const paintBody = () => {
      body.innerHTML = html;
      // Text through textContent (titles come from pages).
      let n = 0;
      MEM_GROUPS.forEach(([k]) => G[k].forEach((r) => {
        const row = body.querySelectorAll('.mem-row')[n++];
        if (!row) return;
        row.querySelector('b').textContent = r.name; row.querySelector('b').title = r.name;
        row.querySelector('.mem-sub').textContent = r.sub || '';
        const nt = row.querySelector('.mem-note'); if (nt) nt.textContent = r.note;
      }));
    };
    if (typeof deckKeepScroll === 'function') deckKeepScroll(bd, paintBody);
    else { const scroll = body.scrollTop; paintBody(); body.scrollTop = scroll; }
    MEMP.lastGroups = G;
  }
  async function memRefresh(bd) {
    if (!bd.isConnected) { clearInterval(MEMP.timer); return; }
    if (MEM_IS_POP && memChan) { try { memChan.postMessage({ type: 'req' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:250', e); } await new Promise(r => setTimeout(r, 150)); }
    let snap = null;
    try { snap = await window.deck.memSnapshot(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:252', e); }
    if (!bd.isConnected) return;
    if (!snap || !snap.ok) { bd.querySelector('.mem-body').innerHTML = '<div class="mem-empty">Could not read memory use' + (snap && snap.error ? ': ' + escHtml(snap.error) : '') + '. Restart Deck after updating.</div>'; return; }
    MEMP.last = snap;
    let prefs = null;
    try { prefs = window.deck.memPrefs ? await window.deck.memPrefs() : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:257', e); }
    MEMP.prefs = prefs;
    // Closed while waiting for the prefs: nothing left to paint.
    if (!bd.isConnected) { clearInterval(MEMP.timer); return; }
    memRender(bd, snap, prefs);
  }
  function memWire(bd, close) {
    bd.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || !bd.contains(b)) return;
      if (b.dataset.sleep != null) memAct({ what: 'sleep', slot: +b.dataset.sleep });
      else if (b.dataset.slotclose != null) memAct({ what: 'close', slot: +b.dataset.slotclose });
      else if (b.dataset.opt) { const o = MEM_OPTS.find(x => x.key === b.dataset.opt); if (o) { try { await o.set(b.dataset.val === '1'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:269', err); } } }
      else if (b.dataset.restart) { try { await window.deck.memRestart(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:270', err); } return; }
      else if (b.dataset.close) { b.disabled = true; try { await window.deck.memClose(JSON.parse(b.dataset.close)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:271', err); } }
      else if (b.classList.contains('mem-free')) memAct({ what: 'sleep-paused' });
      else if (b.id === 'memPop') { close(); try { deckOpenPanel('mem'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:273', err); } return; }
      else return;
      setTimeout(() => memRefresh(bd), 600);
    });
    clearInterval(MEMP.timer);
    memRefresh(bd);
    MEMP.timer = setInterval(() => memRefresh(bd), 2000);
  }
  // Name the task manager of the OS Deck runs on.
  const MEM_FOOT = (() => {
    const p = String((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '');
    if (/mac/i.test(p)) return 'Numbers are private memory, like the Memory column in macOS Activity Monitor.';
    if (/linux|x11|cros/i.test(p)) return 'Numbers are private memory, like the Memory column in the Linux System Monitor.';
    return 'Numbers match Windows Task Manager\'s Memory column (private memory).';
  })();
  function memOpen() {
    if (!window.deck || !window.deck.memSnapshot) { errorLine.textContent = 'Restart Deck to use the memory panel.'; return null; }
    if (MEM_IS_POP) return document.getElementById('memPanel');
    const bd = msModal('memModal', '<div class="sub-head"><div><h2>Memory usage</h2><div class="sub-file">Everything Deck is running · updates every 2 s</div></div>' +
      '<button type="button" class="mem-pop" id="memPop" title="Open in its own window (drag it to another screen)">Pop out ⧉</button><button type="button" class="sub-x" id="memX" title="Close">×</button></div>' +
      '<div class="mem-body"><div class="mem-empty">Reading…</div></div>' +
      '<div class="actions"><span class="mem-foot">' + MEM_FOOT + '</span><button type="button" id="memDone">Done</button></div>', 'ms-modal sub-modal mem-modal');
    const close = () => { clearInterval(MEMP.timer); bd.remove(); };
    bd.querySelector('#memX').addEventListener('click', close);
    bd.querySelector('#memDone').addEventListener('click', close);
    memWire(bd, close);
    return bd;
  }
  // Popped-out window: the same panel, full window, fed by the main window.
  if (MEM_IS_POP) {
    try {
      memChan.onmessage = (ev) => { const m = ev.data || {}; if (m.type === 'info') MEMP.remote = m.info; };
      const wrap = document.createElement('div');
      wrap.id = 'memPanel';
      wrap.className = 'mem-popwin';
      wrap.innerHTML = '<div class="modal sub-modal mem-modal"><div class="sub-head"><div><h2>Memory usage</h2><div class="sub-file">Everything Deck is running · updates every 2 s</div></div></div>' +
        '<div class="mem-body"><div class="mem-empty">Reading…</div></div><div class="actions"><span class="mem-foot">' + MEM_FOOT + '</span></div></div>';
      document.body.appendChild(wrap);
      void 0;
      memWire(wrap, () => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:313', e); }
  }
  // More ▾ menu, palette, shortcut.
  try {
    const menu = document.getElementById('moreMenu');
    const anchor = document.getElementById('historySearchBtn');
    if (menu && !document.getElementById('memoryBtn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'memoryBtn'; b.textContent = 'Memory usage…';
      b.title = 'See what uses RAM and close or sleep it (Ctrl+Shift+M)';
      b.addEventListener('click', () => memOpen());
      if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(b, anchor); else menu.appendChild(b);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:326', e); }
  try {
    deckPaletteExtra.push({ label: 'Memory usage (RAM per video, window and helper)…', run: () => memOpen(), hay: 'ram memory task manager processes mb gb usage' });
    if (!DECK_SC.defs.some(x => x.id === 'memory-panel')) DECK_SC.defs.push({ id: 'memory-panel', label: 'Memory usage panel', def: 'ctrl+shift+m' });
    deckRebuildShortcutIndex();
    const __runMem = deckRunAction;
    deckRunAction = function(id) { if (id === 'memory-panel') { memOpen(); return true; } return __runMem.apply(this, arguments); };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:333', e); }
  try { Object.assign(window.__deck25, { memOpen: () => !!memOpen(), memGroups: () => MEMP.lastGroups || null, memLast: () => MEMP.last, memPrefs: () => MEMP.prefs }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('109-memory-panel:334', e); }
