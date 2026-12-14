  // === Ad-now badges: is this live channel in an ad BEFORE you open it ===
  // Twitch/YouTube embeds expose ad state only inside a running player, so a
  // hidden muted probe window watches for up to ~12s (same watcher as slot
  // ad-muting). One probe at a time; results cached 3 min. Badges paint on
  // favorite chips, queue rows, the live dashboard and VOD live rows.
  // Kick is unsupported (the watcher only reads Twitch/YouTube players).
  const ADST_KEY = 'deck_adstate_v1', ADST_TTL = 3 * 60000;
  function adStAll() { try { return JSON.parse(localStorage.getItem(ADST_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function adStGet(url) {
    try {
      const e = adStAll()[url];
      if (!e || Date.now() - (e.ts || 0) > ADST_TTL) return null;
      return e;
    } catch (e) { return null; }
  }
  // Seconds remaining on a badge, from stored {left, leftAt}. Null when
  // unknown (or when the timer was caught counting up) — callers show a
  // plain AD then, never a count-up.
  function adStLeft(e) {
    try {
      if (!e || !e.ad || typeof e.left !== 'number' || typeof e.leftAt !== 'number') return null;
      const left = Math.max(0, Math.ceil(e.left - (Date.now() - e.leftAt) / 1000));
      return left;
    } catch (err) { return null; }
  }
  function adStPut(url, ad, left) {
    try {
      const m = adStAll();
      const e = { ad: ad ? 1 : 0, ts: Date.now() };
      if (ad && typeof left === 'number' && left >= 0) { e.left = left; e.leftAt = Date.now(); }
      m[url] = e;
      const ks = Object.keys(m);
      if (ks.length > 60) { ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)); ks.slice(0, ks.length - 60).forEach(k => delete m[k]); }
      localStorage.setItem(ADST_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:35', e); }
  }
  function adEmbedUrl(url) {
    // Returns {embed} or {skip: reason}.
    try {
      const p = (typeof parseUrl === 'function') ? parseUrl(url) : null;
      if (!p) return { skip: 'unparseable' };
      if (p.kind === 'twitch' && p.channel) {
        return { embed: 'https://player.twitch.tv/?channel=' + encodeURIComponent(p.channel) + '&parent=localhost&parent=127.0.0.1&autoplay=true&muted=true' };
      }
      if ((p.kind === 'youtube' || p.kind === 'youtube-channel')) {
        let vid = (p.kind === 'youtube' && p.id) ? p.id : null;
        if (!vid) {
          try {
            const lm = (typeof liveMeta !== 'undefined' && liveMeta[url]) || {};
            if (lm.videoId) vid = lm.videoId;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:51', e); }
        }
        if (!vid) return { skip: 'live video id unknown yet' };
        return { embed: 'https://www.youtube.com/embed/' + encodeURIComponent(vid) + '?autoplay=1&mute=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin || 'http://127.0.0.1') };
      }
      return { skip: 'twitch / youtube-live only' };
    } catch (e) { return { skip: 'error' }; }
  }
  // Bridge: loaded slots already know (1s ad poll in 59-ads-v2) when THEY are
  // in an ad — mirror that into the badge state, so chips/queue/dash light up
  // with zero probing. Slot ground truth also wins over stale probe cache.
  // Channels that leave all slots while still in ad move to background
  // tracking below: re-probed periodically until the ad ends, so the
  // favorite banner follows the channel, not the slot.
  let adSlotMirror = {}, adSlotRefresh = 0;
  const adBgTrack = {};
  function adBgForget(url) { try { delete adBgTrack[url]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:67', e); } }
  function adFavLive(url) {
    try {
      if (typeof liveStatus === 'undefined' || liveStatus[url] !== 'on') return false;
      return (favorites || []).some(f => f && f.url === url);
    } catch (e) { return false; }
  }
  // "Ad over" flash: brief toast + sound when a tracked ad concludes on a
  // favorited channel. Fires only on real endings (channel still loaded and
  // its ad gone, or a background re-probe finding it over) — never on
  // switches, which now keep tracking instead. 10-min per-channel guard.
  const adFlashAt = {};
  function adEndedFlash(url) {
    try {
      const t = Date.now();
      if (adFlashAt[url] && t - adFlashAt[url] < 10 * 60 * 1000) return 'dup';
      const fav = (typeof favorites !== 'undefined' && favorites.find(f => f && f.url === url)) || null;
      if (!fav) return 'skipped';
      adFlashAt[url] = t;
      let name = fav.label || url;
      try { if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(url, name); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:87', e); }
      name = String(name).slice(0, 50);
      try { if (typeof deckNotify === 'function') deckNotify({ title: 'Ad over · ' + name, body: 'Sound is back on ' + name, url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:89', e); }
      try { if (typeof deckAlertSound === 'function') deckAlertSound('ad-end'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:90', e); }
      return 'sent';
    } catch (e) { return 'skipped'; }
  }
  function adSlotHasUrl(u) {
    try { return (typeof slots !== 'undefined' && slots.some(s => s && s.url === u)) || false; } catch (e) { return false; }
  }
  function adSlotTick() {
    try {
      const active = (window.__deck25 && window.__deck25.adActive) ? window.__deck25.adActive() : {};
      const now = {};
      Object.keys(active || {}).forEach(k => {
        try {
          const s = (typeof slots !== 'undefined' && slots[+k]) || null;
          if (s && s.url) now[s.url] = active[k] && typeof active[k] === 'object' ? active[k] : { since: active[k], left: null, leftAt: Date.now(), up: false };
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:105', e); }
      });
      let changed = false;
      Object.keys(now).forEach(u => {
        const prev = adSlotMirror[u];
        const cur = now[u] || {};
        const wasLeft = prev && typeof prev.left === 'number' ? prev.left : null;
        const isLeft = typeof cur.left === 'number' ? cur.left : null;
        // Persist on transitions and every ~5s of countdown (not every
        // 2s tick); the live badge itself always reads the fresh mirror.
        if (!prev || ((wasLeft == null) !== (isLeft == null)) || (wasLeft != null && isLeft != null && Math.abs(wasLeft - isLeft) >= 5)) {
          adStPut(u, true, cur.up ? null : isLeft);
          changed = true;
        }
        adBgForget(u);
      });
      Object.keys(adSlotMirror).forEach(u => {
        if (now[u]) return;
        // Ad gone from every slot poll. Still loaded somewhere = truly
        // ended on a watched stream: flash it. Gone from slots too = the
        // stream was switched: keep tracking, flash only when a re-probe
        // later finds it over.
        if (adSlotHasUrl(u)) {
          adStPut(u, false);
          changed = true;
          try { adBgForget(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:127', e); }
          try { adEndedFlash(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:128', e); }
        } else {
          // Was in ad, left every slot (switched stream, closed slot): the
          // ad keeps playing on the CHANNEL, so keep the banner and let a
          // background re-probe clear it when the ad truly ends. Clearing
          // here is what wiped the banner on every switch.
          let keep = false;
          try { keep = adFavLive(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:135', e); }
          if (keep) {
            try { adBgTrack[u] = Date.now() + 20000; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:137', e); }
          } else {
            adStPut(u, false);
            changed = true;
            try { adBgForget(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:141', e); }
          }
        }
      });
      adSlotMirror = now;
      // Keep the cache timestamp fresh during long ads (TTL is 3 min).
      if (Object.keys(now).length && Date.now() - adSlotRefresh > 60000) {
        adSlotRefresh = Date.now();
        Object.keys(now).forEach(u => { const c = now[u] || {}; adStPut(u, true, c.up ? null : (typeof c.left === 'number' ? c.left : null)); });
      }
      if (changed || Object.keys(now).length) { try { paintAdBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:151', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:152', e); }
  }
  setInterval(adSlotTick, 2000);
  // Background re-probes for channels that left the slots mid-ad. Serial,
  // favorites + still-live only, ~1/min per channel; each result refreshes
  // (or clears) the banner.
  setInterval(() => {
    try {
      const due = Object.keys(adBgTrack).filter(u => adBgTrack[u] <= Date.now());
      if (!due.length) return;
      const u = due[0];
      delete adBgTrack[u];
      if (!adFavLive(u)) { adStPut(u, false); try { paintAdBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:164', e); } return; }
      adProbeRun(u, (isAd, cached) => {
        try {
          if (isAd && adFavLive(u)) { adBgTrack[u] = Date.now() + 60000; return; }
          // A real (non-cached) negative after tracking = the ad ended.
          if (isAd === false && !cached) { try { adEndedFlash(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:169', e); } }
          adBgForget(u);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:171', e); }
      }, true);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:173', e); }
  }, 15000);
  function adSlotIsAd(url) { try { return !!adSlotMirror[url]; } catch (e) { return false; } }
  const adProbeQ = [];
  let adProbeBusy = false;
  function adProbeRun(url, done, force) {
    try {
      // Background re-probes pass force to bypass the cache — they exist to
      // freshen it. Everything else prefers cache.
      if (!force) {
        const hit = adStGet(url);
        if (hit) { try { if (done) done(hit.ad ? true : false, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:184', e); } paintAdBadges(); return true; }
      }
      adProbeQ.push({ url, done });
      adProbePump();
      return true;
    } catch (e) { return false; }
  }
  async function adProbePump() {
    if (adProbeBusy) return;
    const job = adProbeQ.shift();
    if (!job) return;
    adProbeBusy = true;
    try {
      paintAdBadges();
      const em = adEmbedUrl(job.url);
      if (em.skip || !window.deck || !window.deck.adProbe) {
        try { if (job.done) job.done(null, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:200', e); }
      } else {
        let r = null;
        try { r = await window.deck.adProbe({ url: em.embed, timeout: 12000 }); } catch (e) { r = null; }
        if (r && r.ok) {
          adStPut(job.url, !!r.ad);
          try { if (job.done) job.done(!!r.ad, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:206', e); }
        } else {
          try { if (job.done) job.done(null, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:208', e); }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:211', e); }
    adProbeBusy = false;
    try { paintAdBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:213', e); }
    if (adProbeQ.length) setTimeout(adProbePump, 400);
  }
  function adLiveUrls() {
    const out = [];
    try {
      (favorites || []).forEach(f => {
        if (!f || !f.url) return;
        let live = false;
        try { live = (typeof liveStatus !== 'undefined' && liveStatus[f.url] === 'on'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:222', e); }
        if (live) out.push(f.url);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:225', e); }
    return out;
  }
  async function adSweep() {
    try {
      const urls = adLiveUrls().filter(u => !adStGet(u));
      if (!urls.length) { errorLine.textContent = 'Ad check: everything live is fresh (3-min cache) or unsupported.'; return true; }
      const list = urls.slice(0, 10);
      errorLine.textContent = 'Ad check: probing ' + list.length + ' live channel' + (list.length === 1 ? '' : 's') + ' in the background…';
      let n = 0, ads = 0;
      for (const u of list) {
        await new Promise(res => {
          adProbeRun(u, (isAd) => { n++; if (isAd) ads++; try { paintAdBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:237', e); } res(); });
        });
      }
      errorLine.textContent = ads ? ('Ad check: ' + ads + ' channel' + (ads === 1 ? ' is' : 's are') + ' in ads right now (AD badge).') : 'Ad check: no ads on the live channels right now.';
      try { paintAdBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:241', e); }
      return true;
    } catch (e) { return false; }
  }
  // Hover-intent probing on LIVE chips (1.2s hover, cached 3 min).
  let adHoverT = 0;
  document.addEventListener('mouseover', (e) => {
    try {
      const chip = e.target && e.target.closest ? e.target.closest('#favChips .chip[data-url]') : null;
      if (!chip) return;
      const btn = chip.matches('[data-url]') ? chip : chip.querySelector('button[data-url]');
      const url = btn && btn.dataset.url;
      if (!url) return;
      let live = false;
      try { live = (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:255', err); }
      if (!live || adStGet(url)) return;
      clearTimeout(adHoverT);
      adHoverT = setTimeout(() => { try { adProbeRun(url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:258', err); } }, 1200);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:259', err); }
  }, true);
  document.addEventListener('mouseout', (e) => {
    try {
      if (e.target && e.target.closest && e.target.closest('#favChips .chip[data-url]')) clearTimeout(adHoverT);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:264', err); }
  }, true);
  // Badge text: countdown while remaining time is known (live slot truth
  // preferred — it ticks every poll; persisted state otherwise), plain AD
  // when unknown or expired. Never a count-up, never a stuck 0:00.
  function adBadgeText(url) {
    try {
      const m = adSlotMirror[url];
      if (m && typeof m.left === 'number' && !m.up) {
        const left = Math.max(0, Math.ceil(m.left - (Date.now() - (m.leftAt || Date.now())) / 1000));
        if (left > 0) return 'AD ' + fmtTime(left);
        return 'AD';
      }
      const st = adStGet(url);
      const left = adStLeft(st);
      if (left != null && left > 0) return 'AD ' + fmtTime(left);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:280', e); }
    return 'AD';
  }
  function adBadgeName(txt) {
    const m = /^AD (\d+:\d+)$/.exec(txt || '');
    return m ? 'Ad break, ends in about ' + m[1] : 'Ad break in progress';
  }
  function paintAdBadges() {
    try {
      // Nothing to do most of the time: a hidden window waits for its next
      // visible tick (a 1 s-old countdown is unnoticeable), and with no live
      // channel and no badge on screen there is no countdown to advance.
      if (document.hidden) return;
      let anyLive = !!document.querySelector('.ad-badge');
      if (!anyLive) {
        try { for (const k in liveStatus) { if (liveStatus[k] === 'on') { anyLive = true; break; } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:295', e); }
      }
      if (!anyLive) return;
      // One badge per element: creates, counts down in place, or hides.
      // opts.before: insert before this child (dash rows keep Play last).
      // opts.host: append inside this descendant instead (VOD thumbnails).
      // opts.noTitle: chip grid — countdown stays, but no hover title there
      // (the grid's no-popup rule stays uniform; the dock carries the tip).
      const paintOne = (el, url, opts) => {
        opts = opts || {};
        let live = false;
        try { live = (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:306', e); }
        const host = (opts.host && el.querySelector(opts.host)) || el;
        let badge = host.querySelector(':scope > .ad-badge');
        let on = false;
        try { on = live && (adSlotIsAd(url) || ((() => { const st = adStGet(url); return st && st.ad; })())); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:310', e); }
        if (!on) { if (badge) badge.style.display = 'none'; return; }
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'ad-badge';
          badge.setAttribute('role', 'img');
          let before = opts.before || null;
          try { if (!before && opts.beforeSel) before = el.querySelector(opts.beforeSel) || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:317', e); }
          host.insertBefore(badge, before);
        }
        const txt = adBadgeText(url);
        if (badge.textContent !== txt) badge.textContent = txt;
        const name = adBadgeName(txt);
        try { badge.setAttribute('aria-label', name); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:323', e); }
        if (!opts.noTitle) badge.title = name === 'Ad break in progress' ? 'Playing ads right now (checked moments ago)' : 'Ad ends in about ' + txt.slice(3) + ' — sound returns when it ends';
        else badge.removeAttribute('title');
        badge.style.display = '';
      };
      const apply = (root, getUrl, opts) => {
        root.querySelectorAll('[data-url]').forEach(el => {
          let url = null;
          try { url = getUrl(el); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:331', e); }
          if (!url) return;
          paintOne(el, url, opts);
        });
      };
      const fav = document.getElementById('favChips');
      // Badge before the × so the remove button keeps the outer edge.
      if (fav) apply(fav, (el) => el.dataset.url, { noTitle: true, beforeSel: ':scope > .remove' });
      // VOD browser "live now" cards (main window and panel windows alike):
      // badge lives inside the thumbnail corner, never over title/+.
      try {
        document.querySelectorAll('.vb-live-card').forEach(card => {
          let url = null;
          try { url = card.dataset.url || card.dataset.tipUrl || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:344', e); }
          if (url) paintOne(card, url, { host: '.vb-live-thumb' });
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:347', e); }
      const ql = document.getElementById('queueList');
      if (ql) {
        Array.from(ql.children).forEach((row, j) => {
          try {
            const it = (typeof ytQueue !== 'undefined' && ytQueue[j]) || null;
            if (!it || !it.url) return;
            paintOne(row, it.url);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:355', e); }
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:358', e); }
  }
  setInterval(() => { try { paintAdBadges(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:360', e); } try { const f = window.__deck25 && window.__deck25.fiAdTick; if (typeof f === 'function') f(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:360', e); } }, 1000);
  // Pre-roll warning: when the cache already KNOWS a live channel is in an
  // ad (fresh <90s sighting), ask before playing — open anyway, queue
  // instead, or cancel. Cache-only means zero latency: no probe ever blocks
  // a play. Skipped for replays of what's loaded, non-tracked kinds, stale
  // sightings, and secondary windows.
  function adWarnChoice(url) {
    return new Promise((resolve) => {
      let done = false, timer = null, flipped = false, sawCountdown = false;
      const go = (v) => { if (!done) { done = true; try { if (timer) clearInterval(timer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:369', e); } resolve(v); } };
      try {
        let name = url;
        try {
          const fv = (typeof favorites !== 'undefined' && favorites.find(f => f && f.url === url)) || null;
          name = (fv && fv.label) || url;
          if (typeof deckFriendlyLabel === 'function') name = deckFriendlyLabel(url, name);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:376', e); }
        const bd = msModal('adWarnModal',
          '<h2><span id="adWarnTitle">Likely in an ad</span><span id="adWarnLeft" style="font-variant-numeric:tabular-nums"></span></h2>' +
          '<p class="hint">' + escHtml(String(name).slice(0, 80)) + ' is showing ads right now (seen moments ago).</p>' +
          '<div class="actions"><button type="button" id="adWarnCancel">Cancel</button>' +
          '<button type="button" id="adWarnQueue">Media queue</button>' +
          '<button type="button" id="adWarnLibrary">Media library</button>' +
          '<button type="button" id="adWarnOpen" class="primary">Open anyway</button></div>', 'ms-modal');
        const tick = () => {
          try {
            if (!bd.isConnected) return;
            const m = /^AD (\d+:\d+)$/.exec((typeof adBadgeText === 'function') ? adBadgeText(url) : '');
            const title = bd.querySelector('#adWarnTitle'), left = bd.querySelector('#adWarnLeft'), open = bd.querySelector('#adWarnOpen');
            if (m) {
              sawCountdown = true;
              if (left) left.textContent = ' (~' + m[1] + ' left)';
            } else if (sawCountdown && !flipped) {
              // Countdown reached zero while deciding: the ad is likely
              // over. Relabel once (never flip back), keep focus, no
              // auto-dismiss.
              flipped = true;
              if (title) title.textContent = 'Ad likely over';
              if (left) left.textContent = '';
              if (open) open.textContent = 'Open';
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:400', e); }
        };
        tick();
        try { timer = setInterval(tick, 1000); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:403', e); }
        bd.querySelector('#adWarnOpen').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:404', e); } go('open'); });
        bd.querySelector('#adWarnQueue').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:405', e); } go('queue'); });
        bd.querySelector('#adWarnLibrary').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:405l', e); } go('library'); });
        bd.querySelector('#adWarnCancel').addEventListener('click', () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:406', e); } go('cancel'); });
        try { bd.querySelector('#adWarnOpen').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:407', e); }
        // Backdrop/Esc dismissals remove the modal without resolving —
        // treat any removal as cancel so loadUrl never hangs.
        try {
          let mo = null;
          const origGo = go;
          go = (v) => { try { mo && mo.disconnect(); } catch (_e) { deckDebugCatch('99-ad-probe', _e); } origGo(v); };
          mo = new MutationObserver(() => { if (!bd.isConnected) go('cancel'); });
          mo.observe(bd.parentElement || document.body, { childList: true });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:412', e); }
      } catch (e) { go('open'); }
    });
  }
  
  deckHook('loadUrl', '99-ad-probe-__loadUrlAdWarn', function(next, args) { const __loadUrlAdWarn = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    try {
      if (typeof deckSecondaryAll !== 'function' || !deckSecondaryAll()) {
        const url = String(raw || '');
        const st = (typeof adStGet === 'function') ? adStGet(url) : null;
        const fresh = !!(st && st.ad && (Date.now() - (st.ts || 0) < 90000));
        let live = false;
        try { live = (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:424', e); }
        let kind = '';
        try { kind = ((typeof parseUrl === 'function' && parseUrl(url)) || {}).kind || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:426', e); }
        const trackable = kind === 'twitch' || kind === 'youtube' || kind === 'youtube-channel';
        const si = (typeof targetSlot === 'number') ? targetSlot : (typeof activeSlot === 'number' ? activeSlot : 0);
        let same = false;
        try { same = !!(typeof slots !== 'undefined' && slots[si] && slots[si].url === url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:430', e); }
        if (fresh && live && trackable && !same && typeof msModal === 'function') {
          const choice = await adWarnChoice(url);
          if (choice === 'cancel') return false;
          if (choice === 'queue' || choice === 'library') {
            try {
              let label = url;
              try {
                const fv = favorites.find(f => f && f.url === url);
                label = (fv && fv.label) || url;
                if (typeof deckFriendlyLabel === 'function') label = deckFriendlyLabel(url, label);
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:442', e); }
              if (choice === 'queue' && window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function') {
                window.DeckPlayQueue.add(url, label);
              } else if (typeof deckQueueAddItem === 'function' && typeof deckQueueReport === 'function') {
                deckQueueReport([deckQueueAddItem(url, label)], '"' + String(label).slice(0, 50) + '"');
              } else if (typeof addToQueue === 'function') addToQueue(url);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:445', e); }
            return false;
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:450', e); }
    return __loadUrlAdWarn.apply(this, arguments);
  }).apply(this, args); }, { order: deckWrapperOrder() });
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Check live channels for ads…', run: () => adSweep(), hay: 'ad check sweep live commercials badge' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:458', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      adState: (u) => { try { return adStGet(u); } catch (e) { return null; } },
      adProbeRun: (u) => adProbeRun(u),
      adSweep: () => adSweep(),
      adEmbed: (u) => adEmbedUrl(u),
      adLiveUrls: () => adLiveUrls(),
      adPaint: () => paintAdBadges(),
      adSlotTick: () => adSlotTick(),
      adBadgeText: (u) => { try { return adBadgeText(u); } catch (e) { return 'AD'; } },
      adStPut: (u, ad, left) => { try { adStPut(u, ad, left); return true; } catch (e) { return false; } },
      adBgTrack: () => { try { return Object.assign({}, adBgTrack); } catch (e) { return {}; } },
      adFlashTest: (u) => { try { return adEndedFlash(u); } catch (e) { return 'skipped'; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('99-ad-probe:474', e); }
