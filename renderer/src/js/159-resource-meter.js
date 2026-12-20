  // ═══ Per-slot resource meter: CPU, GPU (estimated), memory ═══
  // Built on the memory panel's process attribution (109): every embed /
  // webview process is matched to its slot, and its CPU % and private memory
  // are split between the slots that share it. Chromium reports GPU use only
  // for the one shared Graphics process, so each slot's GPU figure is that
  // process's load split by how many pixels per second the slot decodes
  // (resolution × fps; paused slots count a tenth) — labelled "est.".
  // Native players run inside the Deck window: their CPU is the window's,
  // split the same way. "Suspend heaviest" sleeps the slot with the highest
  // combined load (live slots resume at the live edge).
  const RES = { timer: 0, last: null, hist: {}, overlay: false, rows: [], slotStats: Array(MAX_SLOTS).fill(false) };
  // Opt in per slot. The old global badge preference does not enable meters.
  try { const saved = JSON.parse(localStorage.getItem('deck_slot_stats_v1')); if (Array.isArray(saved)) RES.slotStats = RES.slotStats.map((_, i) => saved[i] === true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:13', e); }
  const RES_YT_H = { hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 };
  function resPixRate(i) {
    try {
      if (!slots[i] || (SLP.asleep && SLP.asleep[i])) return 0;
      let p = null;
      try { p = pbPos(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:19', e); }
      const idle = p && p.paused ? 0.1 : 1;
      const m = pbMedia(i);
      if (m && m.tagName === 'VIDEO' && m.videoWidth) return m.videoWidth * m.videoHeight * (m._pbFps || 30) * idle;
      if (m && m.tagName === 'AUDIO') return 0;
      if (pbYtFrame(i)) {
        const h = RES_YT_H[(PB.yt[i] || {}).quality] || 720;
        return h * h * 16 / 9 * 30 * idle;
      }
      const tw = pbTwApi(i);
      if (tw && tw.getPlaybackStats) {
        const st = tw.getPlaybackStats() || {};
        const r = /(\d+)\s*[x×]\s*(\d+)/.exec(String(st.videoResolution || ''));
        if (r) return (+r[1]) * (+r[2]) * (+st.fps || 30) * idle;
      }
      // Embeds without stats decode at roughly the size they are shown.
      const sc = screens[i];
      const r = sc && sc.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      return r && r.width ? r.width * r.height * dpr * dpr * 30 * idle : 0;
    } catch (e) { return 0; }
  }
  function resLive(i) { try { return !!pbLive(i); } catch (e) { return false; } }
  // One sample: [{ slot, name, kind, cpu, mb, gpuCpu, gpuMb, inMain, asleep, est }]
  async function resSample() {
    if (!window.deck || !window.deck.memSnapshot) return null;
    let snap = null;
    try { snap = await window.deck.memSnapshot(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:46', e); }
    if (!snap || !snap.ok) return null;
    const G = memGroup(snap);
    const rows = (G.videos || []).map(r => ({ slot: r.slot, name: r.name, sub: r.sub, mb: r.mb || 0, procs: r.procs || [], inMain: !!r.inMain, canSleep: !!r.canSleep }));
    const share = {};
    rows.forEach(r => r.procs.forEach((pid) => { share[pid] = (share[pid] || 0) + 1; }));
    const byPid = {};
    snap.procs.forEach((p) => { byPid[p.pid] = p; });
    rows.forEach((r) => { r.cpu = r.procs.reduce((a, pid) => a + ((byPid[pid] && byPid[pid].cpu) || 0) / (share[pid] || 1), 0); });
    // GPU process load and the Deck window's, split by pixel rate.
    const gpu = snap.procs.find(p => p.type === 'GPU') || { cpu: 0, mb: 0 };
    const mainPr = snap.procs.find(p => (p.owners || []).some(o => o.kind === 'main')) || { cpu: 0, mb: 0 };
    rows.forEach((r) => { r.pix = resPixRate(r.slot); r.asleep = !!(SLP.asleep && SLP.asleep[r.slot]); r.live = resLive(r.slot); });
    const pixAll = rows.reduce((a, r) => a + r.pix, 0);
    const nativeRows = rows.filter(r => r.inMain && !r.asleep);
    const pixNative = nativeRows.reduce((a, r) => a + r.pix, 0);
    rows.forEach((r) => {
      const f = pixAll > 0 ? r.pix / pixAll : 0;
      r.gpuCpu = (gpu.cpu || 0) * f;
      r.gpuMb = (gpu.mb || 0) * f;
      if (r.inMain && !r.asleep) {
        // A share of the Deck window, capped: the interface itself uses some.
        const fn = pixNative > 0 ? r.pix / pixNative : 1 / Math.max(1, nativeRows.length);
        r.cpu = (mainPr.cpu || 0) * 0.8 * fn;
        r.cpuEst = true;
      }
      r.score = r.asleep ? -1 : (r.cpu + r.gpuCpu) + (r.mb + r.gpuMb) / 40;
      const h = RES.hist[r.slot] = (RES.hist[r.slot] || []).concat([r.cpu + r.gpuCpu]).slice(-40);
      r.hist = h;
    });
    rows.sort((a, b) => a.slot - b.slot);
    RES.last = { at: snap.at || Date.now(), rows, snapshot: snap, totals: snap.totals, gpu: { cpu: gpu.cpu || 0, mb: gpu.mb || 0 }, main: { cpu: mainPr.cpu || 0, mb: mainPr.mb || 0 }, total: snap.total || 0 };
    RES.rows = rows;
    return RES.last;
  }
  function resHeaviest() {
    const rows = (RES.rows || []).filter(r => !r.asleep && slots[r.slot]);
    if (!rows.length) return null;
    return rows.slice().sort((a, b) => b.score - a.score)[0];
  }
  // Alarm styling is for high load, not merely "the heaviest of two idle
  // slots". A single slot is still the suspend target, it just isn't flagged.
  const RES_HEAVY_CPU = 15;
  const RES_HEAVY_MB = 1500;
  function resHeavyLoad(r) {
    if (!r || r.asleep) return false;
    return (r.cpu + r.gpuCpu) >= RES_HEAVY_CPU || (r.mb + r.gpuMb) >= RES_HEAVY_MB;
  }
  function resSuspend(i) {
    try {
      if (!slots[i]) return false;
      if (SLP.asleep && SLP.asleep[i]) { errorLine.textContent = 'Slot ' + (i + 1) + ' is already asleep.'; return false; }
      const live = resLive(i);
      let p = null;
      try { p = pbPos(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:92', e); }
      slpSleep(i, live ? 0 : (p ? p.t : 0));
      errorLine.textContent = 'Suspended slot ' + (i + 1) + (live ? ' — Resume reconnects at the live edge.' : ' — Resume continues where it was.');
      return true;
    } catch (e) { return false; }
  }
  async function resSuspendHeaviest() {
    if (!RES.last || Date.now() - RES.last.at > 4000) await resSample();
    const h = resHeaviest();
    if (!h) { errorLine.textContent = 'No running slot to suspend.'; return null; }
    resSuspend(h.slot);
    return h.slot;
  }
  const resPct = (v) => (v >= 10 ? Math.round(v) : (Math.round(v * 10) / 10)) + '%';
  const resMb = (mb) => mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : Math.round(mb) + ' MB';
  function resSpark(h){return DeckCharts.spark((h||[]).map((v,t)=>({v,t})),{zero:true,className:'res-spark',h:24});}
  function resRender(bd) {
    const L = RES.last;
    const body = bd.querySelector('.res-body');
    if (!body) return;
    if (!L) { body.innerHTML = '<div class="mem-empty">Could not read process stats. Restart Deck after updating.</div>'; return; }
    const heavy = resHeaviest();
    const maxCpu = Math.max(10, ...L.rows.map(r => r.cpu + r.gpuCpu));
    const maxMb = Math.max(200, ...L.rows.map(r => r.mb + r.gpuMb));
    let html = '<div class="res-top"><div class="res-tot"><b>' + resPct(L.rows.reduce((a, r) => a + r.cpu, 0)) + '</b><span>CPU, all slots</span></div>' +
      '<div class="res-tot"><b>' + resPct(L.gpu.cpu) + '</b><span>Graphics process · ' + resMb(L.gpu.mb) + '</span></div>' +
      '<div class="res-tot"><b>' + resMb(L.total) + '</b><span>Deck in total</span></div>' +
      '<button type="button" class="res-heavy" id="resHeavy"' + (heavy ? '' : ' disabled') + ' title="Sleep the slot using the most CPU + GPU + memory (one click resumes it)">Suspend heaviest' + (heavy ? ' (slot ' + (heavy.slot + 1) + ')' : '') + '</button></div>';
    if (!L.rows.length) html += '<div class="mem-empty">No videos open.</div>';
    else {
      html += '<div class="res-grid res-head"><span>Slot</span><span>CPU</span><span title="Share of the Graphics process, by pixels decoded">GPU est.</span><span>Memory</span><span>Last 80 s</span><span></span></div>';
      L.rows.forEach((r, k) => {
        const load = r.cpu + r.gpuCpu;
        const btns = r.asleep ? '<button type="button" data-wake="' + r.slot + '">Resume</button>'
          : '<button type="button" data-susp="' + r.slot + '" title="' + (r.live ? 'Release the player; Resume reconnects at the live edge' : 'Release the player; Resume continues at the same spot') + '">Suspend</button>';
        html += '<div class="res-grid res-row' + (heavy && heavy.slot === r.slot && resHeavyLoad(r) ? ' heavy' : '') + (r.asleep ? ' asleep' : '') + '" data-k="' + k + '">' +
          '<span class="res-name"><b></b><em></em></span>' +
          '<span class="res-v"><i style="width:' + Math.min(100, r.cpu / maxCpu * 100).toFixed(1) + '%"></i><em>' + (r.asleep ? '—' : resPct(r.cpu) + (r.cpuEst ? ' est.' : '')) + '</em></span>' +
          '<span class="res-v gpu"><i style="width:' + Math.min(100, r.gpuCpu / maxCpu * 100).toFixed(1) + '%"></i><em>' + (r.asleep ? '—' : resPct(r.gpuCpu) + ' · ' + resMb(r.gpuMb)) + '</em></span>' +
          '<span class="res-v mem"><i style="width:' + Math.min(100, r.mb / maxMb * 100).toFixed(1) + '%"></i><em>' + (r.inMain ? 'in Deck window' : resMb(r.mb)) + '</em></span>' +
          '<span class="res-sp" title="CPU + GPU load, last 80 s (peak ' + resPct(Math.max.apply(null, r.hist || [0])) + ')">' + resSpark(r.hist) + '</span>' +
          '<span class="res-b">' + btns + '</span></div>';
        void load;
      });
    }
    html += '<label class="res-ovl"><input type="checkbox" id="resOverlay"' + (RES.slotStats.every(Boolean) ? ' checked' : '') + '> Show stats and audio levels on every slot</label>';
    const paintBody = () => {
      body.innerHTML = html;
      body.querySelector('#resOverlay').indeterminate = RES.overlay && !RES.slotStats.every(Boolean);
      body.querySelectorAll('.res-row').forEach((row) => {
        const r = L.rows[+row.dataset.k];
        if (!r) return;
        row.querySelector('b').textContent = 'Slot ' + (r.slot + 1) + ' · ' + r.name;
        row.querySelector('b').title = r.name;
        row.querySelector('em').textContent = (r.live ? 'live · ' : '') + (r.asleep ? 'suspended' : (r.inMain ? 'native player' : (r.procs.length ? 'own process' + (r.procs.length > 1 ? 'es' : '') : 'embed')));
      });
    };
    if (typeof deckKeepScroll === 'function') deckKeepScroll(bd, paintBody);
    else { const scroll = body.scrollTop; paintBody(); body.scrollTop = scroll; }
  }
  function resPaintOverlay() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const sc = screens[i];
        const fr = sc && (sc.closest('.screen-frame') || sc.parentElement);
        if (!fr) continue;
        let b = fr.querySelector(':scope > .res-badge');
        const r = (RES.rows || []).find(x => x.slot === i);
        if (!RES.slotStats[i] || !slots[i]) { if (b) b.remove(); continue; }
        if (!b) { b = document.createElement('div'); b.className = 'res-badge'; b.setAttribute('role', 'status'); b.setAttribute('aria-live', 'polite'); b.setAttribute('aria-atomic', 'true'); fr.appendChild(b); }
        b.textContent = !r ? 'Stats: measuring…' : r.asleep ? 'Stats: suspended' : 'CPU ' + resPct(r.cpu) + ' · GPU est. ' + resPct(r.gpuCpu) + ' · ' + (r.inMain ? 'native' : resMb(r.mb));
        b.title = 'Slot ' + (i + 1) + ' load (GPU is an estimate). More ▸ Resource meter for details.';
        const heavy = resHeaviest();
        b.classList.toggle('heavy', !!(heavy && heavy.slot === i && resHeavyLoad(r) && (RES.rows || []).filter(x => !x.asleep).length > 1));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:170', e); }
  }
  let resOvlTimer = 0;
  let resOvlBusy = false;
  async function resOverlayTick() {
    if (resOvlBusy || document.hidden) return; resOvlBusy = true;
    try { if (!document.getElementById('resModal')) await resSample(); resPaintOverlay(); }
    finally { resOvlBusy = false; }
  }
  function resStatsPersist() { try { localStorage.setItem('deck_slot_stats_v1', JSON.stringify(RES.slotStats)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:179', e); } }
  function resOverlaySync() {
    RES.overlay = RES.slotStats.some(Boolean);
    frames.forEach((frame, i) => {
      const bar = frame && frame.querySelector('.slot-controls'); if (!bar) return;
      let button = bar.querySelector('.slot-stats-btn');
      if (!button) {
        button = document.createElement('button'); button.type = 'button'; button.className = 'slot-stats-btn'; button.innerHTML = deckIcon('chart');
        button.addEventListener('click', e => { e.stopPropagation(); resSlotStatsSet(i, !RES.slotStats[i]); });
        const gear = bar.querySelector('.slot-settings-btn'), close = bar.querySelector('.close-slot'); bar.insertBefore(button, gear || close || null);
      }
      const on = RES.slotStats[i], loaded = !!slots[i];
      frame.classList.toggle('slot-stats-enabled', on && loaded);
      button.style.visibility = loaded ? 'visible' : 'hidden';if(button.disabled!==!loaded)button.disabled=!loaded;
      button.classList.toggle('on', on); deckAttr(button,'aria-pressed',on); deckAttr(button,'aria-label','Stats for slot '+(i+1));
      const title=(on?'Hide':'Show')+' stats: viewers, live latency, CPU attribution, GPU availability, memory and audio level';if(button.title!==title)button.title=title;
    });
    const active = RES.slotStats.some((on, i) => on && slots[i] && i < layoutCount);
    if (active && !resOvlTimer) { resOvlTimer = setInterval(resOverlayTick, 3000); resOverlayTick(); }
    else if (!active && resOvlTimer) { clearInterval(resOvlTimer); resOvlTimer = 0; }
    resPaintOverlay();
  }
  function resSlotStatsSet(i, on) {
    if (!Number.isInteger(i) || i < 0 || i >= MAX_SLOTS) return false;
    RES.slotStats[i] = !!on; resStatsPersist(); resOverlaySync();
    errorLine.textContent = 'Stats ' + (on ? 'on' : 'off') + ' for slot ' + (i + 1) + '.'; return RES.slotStats[i];
  }
  function resOverlaySet(on) {
    RES.slotStats.fill(!!on); resStatsPersist(); resOverlaySync();
    errorLine.textContent = on ? 'Slot stats and audio levels on.' : 'Slot stats and audio levels off.'; return RES.overlay;
  }
  try { const previous = updateSlotChrome; updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return; const result = previous.apply(this, arguments); resOverlaySync(); return result; }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:210', e); }
  function resOpen() {
    if (!window.deck || !window.deck.memSnapshot) { errorLine.textContent = 'Restart Deck to use the resource meter.'; return null; }
    const bd = msModal('resModal', '<div class="sub-head"><div><h2>Resource meter</h2><div class="sub-file">CPU, GPU and memory per slot · updates every 2 s</div></div>' +
      '<button type="button" class="mem-pop" id="resMem" title="Every process Deck runs (windows, helpers, Deck itself)">Memory panel…</button><button type="button" class="sub-x" id="resX" title="Close">×</button></div>' +
      '<div class="res-body mem-body"><div class="mem-empty">Measuring…</div></div>' +
      '<div class="actions"><button type="button" id="resActivity">Resource activity…</button><span class="mem-foot">CPU % is of one core, like Task Manager\'s per-process view. GPU per slot is estimated from the shared Graphics process by pixels decoded.</span><button type="button" id="resDone">Done</button></div>', 'ms-modal sub-modal mem-modal res-modal');
    let timer = 0;
    const close = () => { clearInterval(timer); try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:218', e); } };
    const refresh = async () => {
      if (!bd.isConnected) { clearInterval(timer); return; }
      await resSample();
      if (!bd.isConnected) return;
      resRender(bd);
      resPaintOverlay();
    };
    bd.querySelector('#resX').addEventListener('click', close);
    bd.querySelector('#resDone').addEventListener('click', close);
    bd.querySelector('#resActivity').addEventListener('click',perfResourcesOpen);
    bd.querySelector('#resMem').addEventListener('click', () => { close(); try { memOpen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:228', e); } });
    bd.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !bd.contains(b)) return;
      if (b.id === 'resHeavy') { resSuspendHeaviest().then(() => setTimeout(refresh, 600)); }
      else if (b.dataset.susp != null) { resSuspend(+b.dataset.susp); setTimeout(refresh, 600); }
      else if (b.dataset.wake != null) { try { slpWake(+b.dataset.wake); } catch (err) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:234', err); } setTimeout(refresh, 900); }
    });
    bd.addEventListener('change', (e) => { if (e.target && e.target.id === 'resOverlay') resOverlaySet(e.target.checked); });
    refresh();
    timer = setInterval(refresh, 2000);
    return bd;
  }
  // The memory panel gets the same one-click relief.
  try {
    const __memRenderRes = memRender;
    memRender = function(bd) {
      const r = __memRenderRes.apply(this, arguments);
      try {
        const top = bd.querySelector('.mem-top');
        if (top && !top.querySelector('.res-heavy')) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'res-heavy mem-free';
          b.textContent = 'Resource meter…';
          b.title = 'CPU / GPU / memory per slot, with Suspend heaviest';
          b.addEventListener('click', (e) => { e.stopPropagation(); try { const m = document.getElementById('memModal'); if (m) m.remove(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:254', err); } resOpen(); });
          top.appendChild(b);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:257', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:260', e); }
  try {
    const menu = document.getElementById('moreMenu');
    const anchor = document.getElementById('memoryBtn');
    if (menu && !document.getElementById('resMeterBtn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'resMeterBtn'; b.textContent = 'Resource meter…';
      b.title = 'CPU, GPU and memory per slot; suspend the heaviest one (Ctrl+Shift+R)';
      b.addEventListener('click', () => resOpen());
      if (anchor && anchor.parentElement) anchor.insertAdjacentElement('afterend', b); else menu.appendChild(b);
    }
    if (menu && !document.getElementById('resHeavyBtn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'resHeavyBtn'; b.textContent = 'Suspend heaviest slot';
      b.title = 'Sleep the slot using the most CPU + GPU + memory (one click on it resumes)';
      b.addEventListener('click', () => resSuspendHeaviest());
      const a2 = document.getElementById('resMeterBtn');
      if (a2) a2.insertAdjacentElement('afterend', b); else menu.appendChild(b);
    }
    Object.assign(DECK_MENU_ICONS, { resMeterBtn: 'meter', resHeavyBtn: 'suspendSlot' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:280', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Resource meter (CPU, memory and GPU availability)…', run: () => resOpen(), hay: 'cpu gpu ram memory load performance usage task manager per slot heavy' },
      { label: 'Suspend heaviest slot', run: () => resSuspendHeaviest(), hay: 'sleep suspend cpu gpu heavy slow lag free resources' },
      { label: 'Slot stats and audio levels on / off', run: () => resOverlaySet(!RES.overlay), hay: 'cpu gpu overlay badge load meter slot audio stats' }
    );
    if (!DECK_SC.defs.some(x => x.id === 'resource-meter')) DECK_SC.defs.push({ id: 'resource-meter', label: 'Resource meter (CPU, memory and GPU availability)', def: 'ctrl+shift+r' });
    if (!DECK_SC.defs.some(x => x.id === 'suspend-heaviest')) DECK_SC.defs.push({ id: 'suspend-heaviest', label: 'Suspend heaviest slot', def: '' });
    deckRebuildShortcutIndex();
    const __runRes = deckRunAction;
    deckRunAction = function(id) {
      if (id === 'resource-meter') { resOpen(); return true; }
      if (id === 'suspend-heaviest') { resSuspendHeaviest(); return true; }
      return __runRes.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:296', e); }
  try { resOverlaySync(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:297', e); }
  try {
    Object.assign(window.__deck25, {
      resOpen: () => !!resOpen(),
      resSample: () => resSample(),
      resRows: () => RES.rows,
      resHeaviest: () => resHeaviest(),
      resSuspendHeaviest: () => resSuspendHeaviest(),
      resOverlay: (on) => resOverlaySet(on),
      slotStats: (i, on) => on === undefined ? !!RES.slotStats[i] : resSlotStatsSet(i, on)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('159-resource-meter:308', e); }
