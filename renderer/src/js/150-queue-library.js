  // ═══ Queue + library upgrades batch ═══
  // Smart-fill reasons with veto, duplicate flash-to-row, history trends,
  // GIF export from native slots, storage forecast, history in Ctrl+K,
  // keyboard-map audit with one-click tooltip backfill.
  function deckSmartVeto() { try { return JSON.parse(localStorage.getItem('deck_smart_veto') || '[]') || []; } catch (e) { return []; } }
  function deckSmartVetoAdd(id, name) {
    try {
      const v = deckSmartVeto();
      const k = String(id || name || '').toLowerCase();
      if (k && v.indexOf(k) < 0) { v.push(k); localStorage.setItem('deck_smart_veto', JSON.stringify(v.slice(-100))); }
      return k;
    } catch (e) { return ''; }
  }
  function deckSmartChanOf(url) {
    try { if (typeof smartFillChanOf === 'function') return smartFillChanOf(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:15', e); }
    return null;
  }
  try {
    const __sfOnce = smartFillOnce;
    smartFillOnce = async function() {
      let before = 0;
      try { before = ytQueue.length; } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:22', e); }
      const r = await __sfOnce.apply(this, arguments);
      try {
        if (r) {
          const veto = deckSmartVeto();
          const trig = ytQueue[before - 1];
          const tc = trig ? deckSmartChanOf(trig.url) : null;
          const why = 'Smart radio' + (tc && (tc.name || tc.id) ? ' · via ' + (tc.name || tc.id) : '');
          let dropped = 0;
          for (let k = ytQueue.length - 1; k >= before; k--) {
            const it = ytQueue[k];
            if (!it) continue;
            const c = deckSmartChanOf(it.url);
            const ck = c ? String(c.id || c.name || '').toLowerCase() : '';
            if (ck && veto.indexOf(ck) >= 0) { ytQueue.splice(k, 1); dropped++; continue; }
            if (!it.why) it.why = why;
          }
          try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:39', e); }
          if (dropped) errorLine.textContent = 'Skipped ' + dropped + ' from vetoed channels.';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:42', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:45', e); }
  // Veto button on smart-filled rows (reason in its tooltip).
  try {

    deckHook('renderQueue', '150-queue-library-__renderQueueVeto', function(next, args) { const __renderQueueVeto = function() { return next(Array.from(arguments)); }; return (function() {
      const r = __renderQueueVeto.apply(this, arguments);
      try {
        const rows = deckQueueRows();
        rows.forEach((row, idx) => {
          try {
            const it = (typeof ytQueue !== 'undefined' && idx >= 0) ? ytQueue[idx] : null;
            if (!it || !it.why || row.querySelector('.q-veto')) return;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'q-veto';
            b.textContent = '⊘';
            b.title = it.why + ' — click to remove and never auto-suggest this channel';
            b.addEventListener('click', (ev) => {
              try {
                ev.stopPropagation();
                const c = deckSmartChanOf(it.url);
                const k = deckSmartVetoAdd(c && (c.id || c.name), c && c.name);
                const at = ytQueue.indexOf(it);
                if (at >= 0) { deckSmartFillExcludeItems([it], { aiMemory: true }); ytQueue.splice(at, 1); }
                try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:74', e); }
                errorLine.textContent = k ? 'Vetoed auto-suggest from ' + k + '.' : 'Removed.';
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:76', e); }
            });
            const lab = row.querySelector('.q-label');
            if (lab) lab.appendChild(b);
            else row.appendChild(b);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:81', e); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:83', e); }
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:86', e); }
  // ——— Duplicates: flash the existing row instead of just saying so ———
  try {
    const __qAddDup = deckQueueAddItem;
    deckQueueAddItem = function(url, label, extra) {
      const r = __qAddDup.apply(this, arguments);
      try {
        if (r === 'dup' && typeof deckInQueue === 'function') {
          const at = deckInQueue(url);
          errorLine.textContent = 'Already in queue (#' + (at + 1) + ').';
          const rows = deckQueueRows();
          const row = rows[at];
          if (row) {
            try { deckScrollRowWithin(queueList,row); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:99', e); }
            row.classList.add('q-flash');
            setTimeout(() => { try { row.classList.remove('q-flash'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:101', e); } }, 1400);
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:104', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:107', e); }
  // ——— History trends: growth, top channels, streak ———
  function deckTrendsCalc() {
    try {
      const days = (typeof deckHist !== 'undefined' && deckHist && deckHist.days) || {};
      const keys = Object.keys(days).sort();
      if (!keys.length) return null;
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const dayMs = 86400000;
      const inRange = (k, back0, back1) => {
        const d = new Date(k + 'T12:00:00');
        if (!isFinite(d)) return false;
        const age = Math.round((today - d) / dayMs);
        return age >= back0 && age < back1;
      };
      const agg = (back0, back1) => {
        const o = { ms: 0, chan: {}, plat: {} };
        keys.forEach((k) => {
          if (!inRange(k, back0, back1)) return;
          const d = days[k] || {};
          o.ms += d.ms || 0;
          Object.keys(d.byChan || {}).forEach(c => { o.chan[c] = (o.chan[c] || 0) + (d.byChan[c] || 0); });
          Object.keys(d.byPlat || {}).forEach(p => { o.plat[p] = (o.plat[p] || 0) + (d.byPlat[p] || 0); });
        });
        return o;
      };
      const cur = agg(0, 30), prev = agg(30, 60);
      const top = Object.keys(cur.chan).map(c => ({ c, v: cur.chan[c], pv: prev.chan[c] || 0 }))
        .sort((a, b) => b.v - a.v).slice(0, 5)
        .map(x => ({ c: x.c, v: x.v, g: x.pv > 0 ? Math.round((x.v - x.pv) / x.pv * 100) : null }));
      let streak = 0;
      for (let a = 0; a < 365; a++) {
        const d = new Date(today - a * dayMs);
        const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        if (days[k] && days[k].ms > 0) streak++;
        else if (a > 0) break;
      }
      const hrs = (ms) => (ms / 3600000).toFixed(ms >= 36000000 ? 0 : 1) + 'h';
      return { hrs30: hrs(cur.ms), d30: hrs(cur.ms - prev.ms), top, streak, plat: Object.keys(cur.plat).sort((a, b) => cur.plat[b] - cur.plat[a]).slice(0, 3) };
    } catch (e) { return null; }
  }
  function deckTrendsOpen() {
    try {
      const t = deckTrendsCalc();
      const rows = !t ? '<div class="ms-empty">No history yet — watch something first.</div>' :
        '<div class="ev-list"><div class="tg-row"><b>Last 30 days</b><em>' + t.hrs30 + ' watched (' + (t.d30.indexOf('-') === 0 ? '' : '+') + t.d30 + ' vs prior)</em></div>' +
        '<div class="tg-row"><b>Streak</b><em>' + t.streak + ' day' + (t.streak === 1 ? '' : 's') + ' in a row</em></div>' +
        (t.top.length ? '<div class="menu-group-label">Top channels</div>' + t.top.map(x => '<div class="tg-row"><b>' + escHtml(String(x.c).slice(0, 40)) + '</b><em>' + (x.g == null ? 'new' : ((x.g >= 0 ? '+' : '') + x.g + '%')) + '</em></div>').join('') : '') +
        (t.plat.length ? '<div class="menu-group-label">Platforms</div><div class="tg-row"><b>' + t.plat.map(p => escHtml(p)).join(' · ') + '</b></div>' : '') + '</div>';
      const bd = msModal('trendModal2', '<h2>History trends</h2>' + rows + '<div class="actions"><button type="button" class="primary" id="trClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#trClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { return false; }
  }
  // ——— GIF export from native slots (canvas capture + compact encoder) ———
  function deckGifEncode(frames, w, h, delayCs) {
    // 3-3-2 bit palette, Netscape loop, LZW — small unoptimized writer.
    const pal = [];
    for (let i = 0; i < 256; i++) pal.push([(i >> 5) * 36, ((i >> 2) & 7) * 36, (i & 3) * 85]);
    const idx = new Uint8Array(frames.length * w * h);
    frames.forEach((px, f) => {
      for (let i = 0; i < w * h; i++) {
        const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
        idx[f * w * h + i] = ((r >> 5) << 5) | (((g >> 5) & 7) << 2) | (b >> 6);
      }
    });
    const out = [];
    const wstr = (s) => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255); };
    const w16 = (v) => { out.push(v & 255, (v >> 8) & 255); };
    wstr('GIF89a'); w16(w); w16(h);
    out.push(0xF7, 0, 0);
    pal.forEach(c => out.push(c[0], c[1], c[2]));
    out.push(0x21, 0xFF, 0x0B);
    wstr('NETSCAPE2.0');
    out.push(3, 1, 0, 0, 0);
    const lzw = (minCode, data) => {
      const bytes = [];
      let acc = 0, nbits = 0;
      const put = (code, len) => { acc |= code << nbits; nbits += len; while (nbits >= 8) { bytes.push(acc & 255); acc >>= 8; nbits -= 8; } };
      const clear = 1 << minCode, eoi = clear + 1;
      let codeSize = minCode + 1, dict = new Map(), next = eoi + 1;
      put(clear, codeSize);
      let w = data[0];
      for (let i = 1; i < data.length; i++) {
        const c = data[i], wc = w * 256 + c;
        const hit = dict.get(wc);
        if (hit !== undefined) { w = hit; continue; }
        put(w, codeSize);
        if (next < 4096) {
          dict.set(wc, next++);
          if (next > (1 << codeSize) && codeSize < 12) codeSize++;
        } else {
          put(clear, codeSize);
          dict = new Map(); codeSize = minCode + 1; next = eoi + 1;
        }
        w = c;
      }
      put(w, codeSize);
      put(eoi, codeSize);
      if (nbits > 0) bytes.push(acc & 255);
      return bytes;
    };
    for (let f = 0; f < frames.length; f++) {
      const slice = idx.subarray(f * w * h, (f + 1) * w * h);
      out.push(0x21, 0xF9, 0x04, 0x00);
      out.push(delayCs & 255, (delayCs >> 8) & 255, 0, 0);
      out.push(0x2C, 0, 0, 0, 0);
      w16(w); w16(h);
      out.push(0x00, 0x08);
      const comp = lzw(8, slice);
      for (let i = 0; i < comp.length; i += 255) {
        const n = Math.min(255, comp.length - i);
        out.push(n);
        for (let j = 0; j < n; j++) out.push(comp[i + j]);
      }
      out.push(0);
    }
    out.push(0x3B);
    return new Blob([new Uint8Array(out)], { type: 'image/gif' });
  }
  async function deckGifSlot(i, secs) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      const v = screens[i] && screens[i].querySelector('video');
      if (!v || !v.videoWidth) { errorLine.textContent = 'GIF needs a native video player — embeds (YouTube/Twitch iframes) cannot be captured.'; return false; }
      try {
        const t = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        t.canvas.width = 2; t.canvas.height = 2;
        t.drawImage(v, 0, 0, 2, 2);
        t.getImageData(0, 0, 2, 2);
      } catch (e) { errorLine.textContent = 'This video is cross-origin — GIF capture blocked by the browser.'; return false; }
      secs = Math.max(1, Math.min(4, Math.round(+secs || 3)));
      errorLine.textContent = 'Capturing ' + secs + ' s for GIF… keep it playing.';
      const W = 320, H = Math.max(2, Math.round(W * (v.videoHeight || 9) / (v.videoWidth || 16)));
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      const frames = [];
      const fps = 8, total = secs * fps;
      await new Promise((res) => {
        let n = 0;
        const iv = setInterval(() => {
          try { cx.drawImage(v, 0, 0, W, H); frames.push(cx.getImageData(0, 0, W, H).data.slice()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:251', e); }
          if (++n >= total) { clearInterval(iv); res(); }
        }, 1000 / fps);
      });
      if (!frames.length) { errorLine.textContent = 'Capture failed.'; return false; }
      const blob = deckGifEncode(frames.map(f => new Uint8ClampedArray(f)), W, H, Math.round(100 / fps));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'deck-slot' + (i + 1) + '-' + Date.now().toString(36) + '.gif';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:262', e); } }, 4000);
      errorLine.textContent = 'GIF saved (' + frames.length + ' frames).';
      return true;
    } catch (e) { return false; }
  }
  // ——— Storage forecast: growth rate → days to fill ———
  async function deckStoreForecast() {
    try {
      let usage = null;
      try { if (window.deck && window.deck.diskUsage) { const r = await window.deck.diskUsage(); if (r && r.ok) usage = r.usage; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:271', e); }
      if (!usage) { errorLine.textContent = 'Storage info unavailable in this build.'; return false; }
      const tot = Object.keys(usage.cats || {}).reduce((a, k) => a + ((usage.cats[k] && usage.cats[k].bytes) || 0), 0);
      let hist = [];
      try { hist = JSON.parse(localStorage.getItem('deck_store_hist_v1') || '[]') || []; } catch (e) { hist = []; }
      hist.push({ t: Date.now(), b: tot });
      hist = hist.filter(p => Date.now() - p.t < 90 * 86400000).slice(-20);
      try { localStorage.setItem('deck_store_hist_v1', JSON.stringify(hist)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:278', e); }
      const fmt = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : (n / 1048576).toFixed(1) + ' MB';
      let msg = 'Media using ' + fmt(tot) + '.';
      if (hist.length >= 2) {
        const dt = (hist[hist.length - 1].t - hist[0].t) / 86400000;
        const db = hist[hist.length - 1].b - hist[0].b;
        if (dt >= 0.5 && db > 0) {
          const perDay = db / dt;
          msg += ' Growing ~' + fmt(perDay) + '/day → +' + fmt(perDay * 30) + ' in 30 days.';
          try {
            const caps = JSON.parse(localStorage.getItem('deck_store_caps_v1') || '{}') || {};
            const capMb = parseFloat(caps.recordings) || 0;
            if (capMb > 0) {
              const capB = capMb * 1048576;
              const recB = (usage.cats && usage.cats.recordings && usage.cats.recordings.bytes) || 0;
              const days = (capB - recB) / perDay;
              msg += days <= 0 ? ' Recordings cap already exceeded.' : ' Recordings cap in ~' + Math.max(1, Math.round(days)) + ' days.';
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:296', e); }
        } else msg += ' Growth flat over the sampled period.';
      } else msg += ' Check again tomorrow for a growth rate.';
      errorLine.textContent = msg;
      return true;
    } catch (e) { return false; }
  }
  // ——— History inside Ctrl+K (added before the inner build renders) ———
  try {
    const __bpiHist = buildPaletteItems;
    buildPaletteItems = function(q) {
      if (deckPaletteCollecting) return __bpiHist.apply(this, arguments); // Unified saved-content search owns these rows.
      try {
        if (Array.isArray(paletteItems)) {
          for (let i = paletteItems.length - 1; i >= 0; i--) if (paletteItems[i] && paletteItems[i].__hist) paletteItems.splice(i, 1);
          const query = String(q || '').trim().toLowerCase();
          if (query.length >= 2 && typeof deckHistItems === 'function') {
            deckHistItems()
              .filter(it => (it.title + ' ' + it.channel + ' ' + it.url).toLowerCase().indexOf(query) >= 0)
              .slice(0, 5)
              .forEach(it => {
                paletteItems.push({ label: 'History: ' + String(it.title || it.url).slice(0, 70), run: ((u) => () => { try { input.value = u; loadUrl(u, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:316', e); } })(it.url), icon: 'history', hay: 'history watched ' + (it.channel || ''), __hist: true });
              });
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:320', e); }
      return __bpiHist.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:323', e); }
  // ——— Keyboard-map audit: every button titled, shortcuts listed ———
  function deckKbAudit() {
    try {
      const btns = Array.from(document.querySelectorAll('#moreMenu button[id], .header-actions button, .deck-controls button, .chat-send button'));
      const missing = btns.filter(b => !(b.title || '').trim() && !(b.getAttribute('aria-label') || '').trim());
      const rows = missing.slice(0, 60).map(b => '<div class="tg-row"><b>' + escHtml(b.id || '?') + '</b><em>' + escHtml(String(b.textContent || '').trim().slice(0, 50)) + '</em></div>').join('');
      const bd = msModal('kbModal', '<h2>Keyboard &amp; tooltip audit</h2><p class="hint">' + btns.length + ' buttons checked · ' + missing.length + ' without tooltip. Tooltips show on hover and feed Ctrl+K search.</p>' +
        (missing.length ? '<div class="ev-list">' + rows + '</div>' : '<div class="ms-empty">Every button has a tooltip ✓</div>') +
        '<div class="actions">' + (missing.length ? '<button type="button" id="kbFix">Add missing tooltips</button>' : '') + '<button type="button" class="primary" id="kbClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#kbClose').addEventListener('click', () => bd.remove());
      const fix = bd.querySelector('#kbFix');
      if (fix) fix.addEventListener('click', () => {
        try {
          missing.forEach(b => { try { if (!b.title) b.title = String(b.textContent || '').trim().slice(0, 80); } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:337', e); } });
          errorLine.textContent = 'Tooltips added for this session (tell me which need better wording to make them permanent).';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:339', e); }
        bd.remove();
      });
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Never auto-suggest this channel again', run: () => { try { const s = slots[activeSlot]; const c = s && s.url ? deckSmartChanOf(s.url) : null; const k = c ? deckSmartVetoAdd(c.id || c.name, c.name) : ''; errorLine.textContent = k ? 'Vetoed auto-suggest from ' + k + '.' : 'No channel on the active slot.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:347', e); } }, icon: 'ban', hay: 'smart queue veto block channel suggest radio' },
      { label: 'History trends: growth, top channels, streak…', run: () => deckTrendsOpen(), icon: 'chart', hay: 'history trends stats growth streak top channels' },
      { label: 'Export GIF of the active slot (3 s)…', run: () => deckGifSlot(activeSlot, 3), icon: 'camera', hay: 'gif export clip animate image capture' },
      { label: 'Storage forecast: fill rate…', run: () => deckStoreForecast(), icon: 'chart', hay: 'storage forecast disk fill growth recordings' },
      { label: 'Keyboard & tooltip audit…', run: () => deckKbAudit(), icon: 'keyboard', hay: 'keyboard shortcuts audit tooltip accessible focus' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:353', e); }
  try {
    Object.assign(window.__deck25, {
      trends: () => deckTrendsOpen(), gifSlot: (i, s) => deckGifSlot(typeof i === 'number' ? i : activeSlot, s),
      storeForecast: () => deckStoreForecast(), kbAudit: () => deckKbAudit()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('150-queue-library:359', e); }
  // Reveal a row only inside its own list. scrollIntoView also scrolls every
  // ancestor, taking readers from Library back to a queue above the stage.
  function deckScrollRowWithin(list, row) {
    if (!list?.contains(row) || !list.getClientRects().length || !row.getClientRects().length) return;
    const style=getComputedStyle(list), port=list.getBoundingClientRect(), rect=row.getBoundingClientRect();
    const nearest=(start,end,lo,hi)=>start<lo&&end>hi?0:start<lo?start-lo:end>hi?end-hi:0;
    const top=port.top+list.clientTop,left=port.left+list.clientLeft;
    if (/auto|scroll/.test(style.overflowY) && list.scrollHeight>list.clientHeight)
      list.scrollTop+=nearest(rect.top,rect.bottom,top,top+list.clientHeight);
    if (/auto|scroll/.test(style.overflowX) && list.scrollWidth>list.clientWidth)
      list.scrollLeft+=nearest(rect.left,rect.right,left,left+list.clientWidth);
  }
