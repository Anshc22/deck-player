  // ═══ Most-replayed heatmap (from your own watch samples) ═══
  // Every 2s each playing slot records its position bucket (100/video).
  // A 5px strip under the slot shows replay density plus a live playhead, so
  // the line tracks the video instead of lagging it; hover previews the
  // frame (storyboards for YouTube, time for the rest), click seeks.
  const HEAT_KEY = 'deck_heat_v1', HEAT_N = 100, HEAT_MAX_VIDS = 200;
  const DAY_KEY = 'deck_days_v1';
  function heatAll() { try { return JSON.parse(localStorage.getItem(HEAT_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function heatSave(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > HEAT_MAX_VIDS) {
        ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0));
        ks.slice(0, ks.length - HEAT_MAX_VIDS).forEach(k => delete m[k]);
      }
      localStorage.setItem(HEAT_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:17', e); }
  }
  function heatPosDur(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      const v = fr && (fr.querySelector('.nv-main') || fr.querySelector('video, audio'));
      if (v && isFinite(v.currentTime)) {
        const d = isFinite(v.duration) && v.duration > 0 ? v.duration : null;
        return { pos: v.currentTime, dur: d, playing: !v.paused && !v.ended };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:27', e); }
    try {
      const s = slots[i];
      let t = null;
      try { t = (typeof deckYtEstPos === 'function') ? deckYtEstPos(i) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:31', e); }
      if (t == null) t = s && (typeof s.ytTime === 'number' && isFinite(s.ytTime)) ? s.ytTime : null;
      const d = s && (typeof s.ytDur === 'number' && isFinite(s.ytDur) && s.ytDur > 0) ? s.ytDur : null;
      if (t != null) return { pos: t, dur: d, playing: true };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:35', e); }
    return null;
  }
  const heatLast = {};
  function heatSample() {
    try {
      if (!slots.some(s => s && s.url && !s.userPaused)) return;
      const m = heatAll();
      let changed = false;
      const today = deckHistDayKey();   // local day, like History & stats
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.url || s.userPaused) continue;
        const pd = heatPosDur(i);
        if (!pd || !(pd.pos >= 0)) continue;
        const prev = heatLast[i];
        heatLast[i] = pd.pos;
        if (pd.playing === false) continue;
        if (prev != null && !(pd.pos > prev + 0.3)) continue;
        // advancing playback: counts as watched time + a replay sample
        try {
          const dm = JSON.parse(localStorage.getItem(DAY_KEY) || '{}') || {};
          dm[today] = (dm[today] || 0) + 10;
          const dk = Object.keys(dm).sort();
          while (dk.length > 730) delete dm[dk.shift()];
          localStorage.setItem(DAY_KEY, JSON.stringify(dm));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:60', e); }
        if (!(pd.dur > 0) || pd.pos > pd.dur) continue;
        let key = null;
        try { key = resumeKeyFor(s.url, s.parsed); } catch (e) { key = s.url; }
        if (!key) continue;
        const e2 = m[key] || (m[key] = { dur: Math.round(pd.dur), n: HEAT_N, b: [], ts: Date.now() });
        e2.dur = Math.round(pd.dur); e2.ts = Date.now();
        const idx = Math.max(0, Math.min(HEAT_N - 1, Math.floor(pd.pos / pd.dur * HEAT_N)));
        e2.b[idx] = (e2.b[idx] || 0) + 1;
        changed = true;
      }
      if (changed) heatSave(m);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:72', e); }
  }
  function heatFor(url, parsed) {
    try {
      const key = resumeKeyFor(url, parsed);
      return heatAll()[key] || null;
    } catch (e) { return null; }
  }
  // The strip under each slot is off by default (one progress line per
  // player is enough); the palette turns it back on. Heat is still recorded.
  function heatStripOn() { try { return (typeof deckPrefGet === 'function' ? deckPrefGet('deck_heat_strip') : localStorage.getItem('deck_heat_strip')) === '1'; } catch (e) { return false; } }
  let heatStripsMounted = false;
  function heatPaint() {
    try {
      if (!heatStripOn()) {
        if (heatStripsMounted) { document.querySelectorAll('.screen-frame > .deck-heat').forEach(b => b.remove()); heatStripsMounted = false; }
        return;
      }
      if (!slots.some(Boolean) && !heatStripsMounted) return;
      heatStripsMounted = true;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
        if (!fr) continue;
        const s = slots[i];
        const h = (s && s.url) ? heatFor(s.url, s.parsed) : null;
        let bar = fr.querySelector(':scope > .deck-heat');
        if (!h || !h.b || !h.b.length) { if (bar) bar.remove(); continue; }
        if (!bar) {
          bar = document.createElement('div');
          bar.className = 'deck-heat';
          const ch = fr.querySelector(':scope > .deck-chapters');
          if (ch) fr.insertBefore(bar, ch); else fr.appendChild(bar);
          bar.addEventListener('mousemove', (e) => {
            try {
              const r = bar.getBoundingClientRect();
              const f = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
              heatHover(i, f, e.clientX, e.clientY);
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:103', err); }
          });
          bar.addEventListener('mouseleave', () => { try { heatHoverHide(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:105', e); } });
          bar.addEventListener('click', (e) => {
            try {
              const r = bar.getBoundingClientRect();
              const f = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
              const hh = heatFor(slots[i].url, slots[i].parsed);
              if (hh && hh.dur) deckSeekSlot(i, f * hh.dur);
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:112', err); }
          });
        }
        let mx = 0;
        for (let j = 0; j < HEAT_N; j++) mx = Math.max(mx, h.b[j] || 0);
        if (bar._mx !== mx || bar._dur !== h.dur) {
          bar._mx = mx; bar._dur = h.dur;
          let html = '';
          const per = HEAT_N / 50;
          for (let j = 0; j < 50; j++) {
            let c = 0;
            for (let k = Math.floor(j * per); k < Math.floor((j + 1) * per); k++) c += h.b[k] || 0;
            const o = mx ? (0.12 + 0.88 * c / (mx * per)) : 0.12;
            html += '<span style="opacity:' + o.toFixed(2) + '"></span>';
          }
          bar.innerHTML = html;
          bar._play = null;
        }
        // Live playhead: tracks the video every pass (no extra timers).
        try {
          const pd = heatPosDur(i);
          if (pd && pd.dur > 0 && pd.pos >= 0) {
            let ph = bar._play;
            if (!ph || !ph.isConnected) {
              ph = document.createElement('i');
              ph.className = 'deck-heat-play';
              bar.appendChild(ph);
              bar._play = ph;
            }
            ph.style.left = (Math.max(0, Math.min(1, pd.pos / pd.dur)) * 100).toFixed(2) + '%';
          } else if (bar._play && bar._play.isConnected) {
            bar._play.remove();
            bar._play = null;
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:146', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:148', e); }
  }
  setInterval(() => { try { heatSample(); heatPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:150', e); } }, 2000);
  setTimeout(() => { try { heatPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:151', e); } }, 4000);
  // ═══ Storyboards (YouTube scrub thumbnails, cached per video) ═══
  // Tile model (verified live): template …/storyboard3_L$L/$N.jpg?sqp=…,
  // boards after '|': W#H#COUNT#COLS#ROWS#IV_MS#M$M#SIGH.
  // Tile image m of level L: $L→L, $N→M{m}, plus &sigh=.
  const SB_KEY = 'deck_sb_v1';
  function sbCacheGet(id) { try { const m = JSON.parse(localStorage.getItem(SB_KEY) || '{}') || {}; return m[id] || null; } catch (e) { return null; } }
  function sbCachePut(id, spec) {
    try {
      const m = JSON.parse(localStorage.getItem(SB_KEY) || '{}') || {};
      m[id] = { spec: String(spec).slice(0, 6000), ts: Date.now() };
      const ks = Object.keys(m);
      if (ks.length > 150) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 150).forEach(k => delete m[k]); }
      localStorage.setItem(SB_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:165', e); }
  }
  function sbParse(spec) {
    try {
      const parts = String(spec || '').split('|');
      if (parts.length < 2 || parts[0].indexOf('$L') < 0) return null;
      const boards = [];
      for (let j = 1; j < parts.length; j++) {
        const f = parts[j].split('#');
        const w = +f[0], h = +f[1], n = +f[2], cols = +f[3], rows = +f[4], iv = +f[5];
        if (!(w > 0 && h > 0 && n > 0 && cols > 0 && rows > 0) || !f[7]) continue;
        boards.push({ w, h, n, cols, rows, iv: iv || 0, name:f[6], level:j-1, sigh: f[7] });
      }
      if (!boards.length) return null;
      return { tpl: parts[0], boards };
    } catch (e) { return null; }
  }
  const sbRequests=new Map();
  async function sbSpecFor(vid,force=false,privateMode=false) {
    try {
      const hit = sbCacheGet(vid);
      if (!force&&!privateMode&&hit?.spec&&Date.now()-(hit.ts||0)<3600000) { const p = sbParse(hit.spec); if (p) return p; }
      if (!window.deck || !window.deck.ytVideoDetails) return null;
      const key=vid+':'+privateMode;
      if(!sbRequests.has(key))sbRequests.set(key,Promise.resolve(window.deck.ytStoryboards?window.deck.ytStoryboards(vid):window.deck.ytVideoDetails(vid)).finally(()=>sbRequests.delete(key)));
      const d=await sbRequests.get(key);
      if(d?.sbSpec){if(!privateMode)sbCachePut(vid,d.sbSpec);return sbParse(d.sbSpec);}
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:189', e); }
    return null;
  }
  function sbLevelFor(sb, minW) {
    try {
      // Prefer a timed level at/above minW; fall back to the largest timed one.
      const timed = sb.boards.map((b, j) => ({ b, j })).filter(x => x.b.iv > 0);
      const pool = timed.length ? timed : sb.boards.map((b, j) => ({ b, j }));
      pool.sort((a, c) => a.b.w - c.b.w);
      for (const x of pool) if (x.b.w >= (minW || 160)) return { lvl: x.j, b: x.b };
      return { lvl: pool[pool.length - 1].j, b: pool[pool.length - 1].b };
    } catch (e) { return null; }
  }
  function sbTile(sb, lvl, tSec) {
    try {
      const b = sb.boards[lvl];
      if (!b) return null;
      const per = (b.cols || 1) * (b.rows || 1);
      const iv = b.iv > 0 ? b.iv / 1000 : Math.max(1, 600 / Math.max(1, b.n));
      let idx = Math.max(0, Math.min(b.n - 1, Math.floor(tSec / iv)));
      const m = Math.floor(idx / per), k = idx % per;
      const name=(b.name||'M$M').replace('$M',String(m));
      const base=sb.tpl.replace('$L',String(b.level??lvl)).replace('$N',name).replace('$M',String(m));
      const url=base+(base.includes('?')?'&':'?')+'sigh='+b.sigh;
      return { url, w: b.w, h: b.h, x: (k % b.cols) * b.w, y: Math.floor(k / b.cols) * b.h };
    } catch (e) { return null; }
  }
  function sbYtId(url, parsed) {
    try {
      if (parsed && parsed.kind === 'youtube' && parsed.id) return parsed.id;
      const m = String(url || '').match(/[?&]v=([A-Za-z0-9_-]{11})/);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }
  // Floating scrub preview shared by the heat strip (and chapters in 85).
  let sbPrevEl = null, sbPrevHideT = null;
  function sbPreviewShow(tile, tSec, x, y) {
    try {
      clearTimeout(sbPrevHideT);
      if (!sbPrevEl) {
        sbPrevEl = document.createElement('div');
        sbPrevEl.className = 'deck-sbprev';
        sbPrevEl.innerHTML = '<div class="deck-sbimg"><img loading="lazy" alt=""></div><div class="deck-sbtime"></div>';
        sbPrevEl.querySelector('img').addEventListener('error',event=>{event.target.style.display='none';const id=/\/sb\/([A-Za-z0-9_-]{11})\//.exec(event.target.src)?.[1];if(id)sbCachePut(id,'');});
        document.body.appendChild(sbPrevEl);
        const sbHideNow = () => { clearTimeout(sbPrevHideT); if (sbPrevEl) sbPrevEl.style.display = 'none'; };
        document.addEventListener('mouseleave', sbHideNow);
        window.addEventListener('blur', sbHideNow);
        document.addEventListener('visibilitychange', () => { if (document.hidden) sbHideNow(); });
        document.addEventListener('pointerdown', sbHideNow, true);
      }
      const img = sbPrevEl.querySelector('img');
      const box = sbPrevEl.querySelector('.deck-sbimg');
      if (tile) {
        box.style.width = tile.w + 'px'; box.style.height = tile.h + 'px';
        if (img.getAttribute('src') !== tile.url) img.setAttribute('src', tile.url);
        img.style.width = 'auto';
        img.style.marginLeft = (-tile.x) + 'px'; img.style.marginTop = (-tile.y) + 'px';
        img.style.display = 'block';
      } else img.style.display = 'none';
      sbPrevEl.querySelector('.deck-sbtime').textContent = fmtTime(tSec || 0);
      sbPrevEl.style.display = 'block';
      const px = Math.max(8, Math.min(innerWidth - 180, x - 80));
      const py = Math.max(8, y - (sbPrevEl.offsetHeight || 130) - 14);
      sbPrevEl.style.left = px + 'px'; sbPrevEl.style.top = py + 'px';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:246', e); }
  }
  function sbPreviewHideSoon() {
    try { clearTimeout(sbPrevHideT); sbPrevHideT = setTimeout(() => { try { if (sbPrevEl) sbPrevEl.style.display = 'none'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:249', e); } }, 50); } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:249', e); }
  }
  function heatHoverHide() { sbPreviewHideSoon(); }
  const sbSpecLoading = {};
  function heatHover(i, f, cx, cy) {
    try {
      const s = slots[i];
      if (!s || !s.url) return;
      const h = heatFor(s.url, s.parsed);
      const dur = h && h.dur ? h.dur : null;
      const t = dur ? f * dur : 0;
      const vid = sbYtId(s.url, s.parsed);
      if (!vid) { sbPreviewShow(null, t, cx, cy); return; }
      const done = (sb) => {
        try {
          if (!sb) { sbPreviewShow(null, t, cx, cy); return; }
          const pick = sbLevelFor(sb, 160);
          if (!pick) { sbPreviewShow(null, t, cx, cy); return; }
          sbPreviewShow(sbTile(sb, pick.lvl, t), t, cx, cy);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:268', e); }
      };
      const hit = sbCacheGet(vid);
      if (hit && hit.spec && Date.now()-(hit.ts||0)<3600000) { const p = sbParse(hit.spec); if (p) { done(p); return; } }
      if (sbSpecLoading[vid]) { sbPreviewShow(null, t, cx, cy); return; }
      sbSpecLoading[vid] = true;
      sbPreviewShow(null, t, cx, cy);
      sbSpecFor(vid).then(p => { try { delete sbSpecLoading[vid]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:275', e); } }).catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:276', e); }
  }
  // ═══ Resume preview thumbnails (frame where you stopped) ═══
  const TH_KEY = 'deck_resume_thumbs_v1';
  function thAll() { try { return JSON.parse(localStorage.getItem(TH_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function thSave(m) {
    try {
      const ks = Object.keys(m);
      if (ks.length > 80) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 80).forEach(k => delete m[k]); }
      localStorage.setItem(TH_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:286', e); }
  }
  async function thCapture(i) {
    try {
      const s = slots[i];
      if (!s || !s.url) return false;
      if (sbYtId(s.url, s.parsed)) return false; // YouTube keeps its thumb
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      const v = fr && (fr.querySelector('.nv-main') || fr.querySelector('video'));
      if (!v || !v.videoWidth || v.readyState < 2) return false;
      let blob;
      if(DeckVideoSampling.supported())blob=await DeckVideoSampling.sample(v,{mode:'jpeg'});
      else{
        const cv=document.createElement('canvas');cv.width=160;cv.height=Math.max(40,Math.round(160*v.videoHeight/v.videoWidth));
        cv.getContext('2d').drawImage(v,0,0,cv.width,cv.height);blob=await new Promise(resolve=>cv.toBlob(resolve,'image/jpeg',.6));
      }
      if(!blob||slots[i]!==s||!v.isConnected)return false;
      const img=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
      if(slots[i]!==s||!v.isConnected)return false;
      if (!img || img.length > 60000) return false;
      let key = null;
      try { key = resumeKeyFor(s.url, s.parsed); } catch (e) { key = s.url; }
      const m = thAll(); m[key] = { img, ts: Date.now() };
      thSave(m);
      return true;
    } catch (e) { return false; }
  }
  const thLastCap = {},thCapturing=new Set();
  setInterval(() => {
    // One frame a minute per playing slot, only when the position moved on.
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.url || s.userPaused || deckAppHidden || document.hidden) continue;
        const pd = heatPosDur(i);
        if (!pd || !(pd.pos >= 0) || pd.playing === false) continue;
        let key = null;
        try { key = resumeKeyFor(s.url, s.parsed); } catch (e) { key = s.url; }
        const lc = thLastCap[key];
        if (lc && (Date.now() - lc.at < 60000 || Math.abs(pd.pos - lc.pos) < 20)) continue;
        if(thCapturing.has(key))continue;
        thCapturing.add(key);
        thCapture(i).then(ok=>{if(ok&&slots[i]===s)thLastCap[key]={at:Date.now(),pos:pd.pos};}).finally(()=>thCapturing.delete(key));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:323', e); }
  }, 15000);
  try {
    const __renderContinueHeat = renderContinue;
    renderContinue = function() { if(!DeckPanelRuntime.owns('continue'))return;
      const r = __renderContinueHeat.apply(this, arguments);
      try {
        const list = document.getElementById('continueList');
        if (!list) return r;
        const m = (typeof loadResumeMap === 'function') ? loadResumeMap() : {};
        const items = Object.keys(m).map(url => ({ url, r: m[url] }))
          .filter(x => x.r && typeof x.r.t === 'number' && x.r.t >= 3)
          .filter(x => !(x.r.dur && x.r.t >= x.r.dur - 8))
          .sort((a, b) => (b.r.ts || 0) - (a.r.ts || 0))
          .slice(0, 12);
        const thumbs = thAll();
        document.querySelectorAll('#continueReel .continue-card[data-ckey]').forEach((card) => {
          try {
            if (card.querySelector('.cc-shot')) return;
            // By key, never by position: live cards and skipped entries
            // shifted positions and put one video's frame on another's card.
            const it = items.find(x => x.url === card.dataset.ckey);
            if (!it) return;
            let key = it.url;
            const th = thumbs[key];
            if (!th || !th.img) return;
            const img = document.createElement('img');
            img.className = 'cc-thumb cc-shot';
            img.alt = ''; img.loading = 'lazy'; img.src = th.img;
            // The frame where you stopped replaces the stock thumbnail (one
            // picture per card).
            card.querySelectorAll('.cc-thumb').forEach(x => x.remove());
            card.insertBefore(img, card.firstChild);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:356', e); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:358', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:361', e); }
  // ═══ Watch calendar heatmap (year view of minutes watched) ═══
  function dayCalOpen() {
    try {
      let days = {};
      try { days = JSON.parse(localStorage.getItem(DAY_KEY) || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:366', e); }
      const now = new Date(); now.setHours(0, 0, 0, 0);
      const start = new Date(now); start.setDate(start.getDate() - 364);
      // Local days: UTC keys put today's watching on yesterday (or tomorrow).
      const keyOf = (d) => deckHistDayKey(d);
      let mx = 0, total = 0;
      const from = keyOf(start), to = keyOf(now);
      Object.keys(days).forEach(k => { if (k < from || k > to) return; mx = Math.max(mx, days[k] || 0); total += days[k] || 0; });
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      let cells = '', cur = new Date(start);
      let lastMon = -1;
      while (cur <= now) {
        const k = keyOf(cur);
        const v = days[k] || 0;
        const lv = mx <= 0 ? 0 : v <= 0 ? 0 : v < mx * 0.25 ? 1 : v < mx * 0.5 ? 2 : v < mx * 0.8 ? 3 : 4;
        const mon = cur.getMonth();
        const lab = mon !== lastMon ? '<span class="deck-cal-mon">' + months[mon] + '</span>' : '';
        lastMon = mon;
        cells += lab + '<i class="deck-cal-d lv' + lv + '" title="' + k + ' · ' + Math.round(v / 60) + ' min"></i>';
        cur.setDate(cur.getDate() + 1);
      }
      const bd = msModal('dayCalModal', '<h2>Watch calendar</h2>' +
        '<p class="hint">' + Math.round(total / 60) + ' min in the last year · daily totals accumulate while you watch (from this update on).</p>' +
        '<div class="deck-cal">' + cells + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="dayCalClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#dayCalClose').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:391', e); } });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:392', e); }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Watch calendar…', run: () => dayCalOpen(), hay: 'watch calendar heatmap year activity' },
        { label: 'Replay heat strip under slots: on / off', run: () => { try { const on = !heatStripOn(); localStorage.setItem('deck_heat_strip', on ? '1' : '0'); heatPaint(); errorLine.textContent = 'Replay heat strip ' + (on ? 'on' : 'off') + '.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:398', e); } }, hay: 'replay heat strip line bar under slot most replayed red' },
        { label: 'Replay heat: clear this video', run: () => { try { const s = slots[activeSlot]; if (!s || !s.url) return; const m = heatAll(); delete m[resumeKeyFor(s.url, s.parsed)]; heatSave(m); heatPaint(); errorLine.textContent = 'Replay heat cleared.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:399', e); } }, hay: 'replay heat clear reset most replayed' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:401', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      heatSample: () => { heatSample(); return true; },
      heatFor: (url) => { try { return heatFor(url); } catch (e) { return null; } },
      heatPaint: () => { heatPaint(); return true; },
      sbParse: (spec) => sbParse(spec),
      sbSpecFor: (vid) => sbSpecFor(vid),
      sbThumb: (vid, t) => {
        try {
          const hit = sbCacheGet(vid);
          const sb = hit && hit.spec ? sbParse(hit.spec) : null;
          if (!sb) return null;
          const pick = sbLevelFor(sb, 160);
          return pick ? sbTile(sb, pick.lvl, t) : null;
        } catch (e) { return null; }
      },
      resumeThumbs: () => Object.keys(thAll()).length,
      thCapture: (i) => thCapture(i),
      dayCal: () => { dayCalOpen(); return true; },
      dayAdd: (secs, date) => {
        try {
          const dm = JSON.parse(localStorage.getItem(DAY_KEY) || '{}') || {};
          const k = date || deckHistDayKey();
          dm[k] = (dm[k] || 0) + (secs || 0);
          localStorage.setItem(DAY_KEY, JSON.stringify(dm));
          return dm[k];
        } catch (e) { return 0; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('83-replay-story:432', e); }
