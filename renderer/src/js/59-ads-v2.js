  // ═══ Ad muting v2 ═══
  // Per-platform sensitivity (off / normal / sensitive / aggressive), an unmute
  // delay, an AD badge on the slot while its ad plays, and a history of every
  // ad Deck muted (when, where, how long).
  const AD_KEY = 'deck_ad_cfg_v1', ADH_KEY = 'deck_ad_history_v1';
  function adCfg() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(AD_KEY) || '{}') || {}; } catch (e) {}
    return Object.assign({ twitch: 'normal', youtube: 'normal', unmuteDelay: 500 }, o);
  }
  function adHist() { try { return JSON.parse(localStorage.getItem(ADH_KEY) || '[]') || []; } catch (e) { return []; } }
  function adPush() {
    try {
      const c = adCfg();
      if (window.deck && window.deck.setAdMute) window.deck.setAdMute({ enabled: autoPref('adMute', '1') === '1', twitch: c.twitch, youtube: c.youtube, unmuteDelay: c.unmuteDelay });
    } catch (e) {}
  }
  deckAdMuteSync = adPush;
  adPush();
  // Background-mute option: background slots stay silent after their ad
  // ends (the active slot is never touched by this).
  function adBgMuteOn() { try { return localStorage.getItem('deck_ad_bg_mute') === '1'; } catch (e) { return false; } }
  // Alert-sound hook: the custom-sounds settings (per-type sounds, MP3s,
  // global mute) build on this single call site.
  function deckAlertSound(kind) {
    try { if (typeof deck26Beep === 'function') deck26Beep(); } catch (e) {}
  }
  // Frame url → slot.
  function adSlotOf(url) {
    try {
      const u = String(url || '');
      for (let i = 0; i < MAX_SLOTS; i++) {
        const p = slots[i] && slots[i].parsed;
        if (!p) continue;
        if (p.kind === 'twitch' && p.channel && new RegExp('[?&]channel=' + p.channel + '(&|$)', 'i').test(u)) return i;
        if (p.kind === 'twitch-vod' && p.video && u.indexOf('video=' + p.video) >= 0) return i;
        if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id && u.indexOf('/embed/' + p.id) >= 0) return i;
      }
    } catch (e) {}
    return -1;
  }
  const adState = { cur: {}, busy: false };
  async function adPoll() {
    if (adState.busy || !window.deck || !window.deck.adPoll) return;
    let any = false;
    for (let i = 0; i < layoutCount; i++) { const k = slots[i] && slots[i].parsed && slots[i].parsed.kind; if (k === 'twitch' || k === 'twitch-vod' || k === 'youtube' || k === 'youtube-channel') any = true; }
    if (!any) return;
    adState.busy = true;
    try {
      const r = await window.deck.adPoll();
      const nowActive = {};
      (r.frames || []).forEach((f) => {
        const i = adSlotOf(f.url);
        if (i < 0) return;
        if (f.ad && f.since) {
          if (slots[i]) {
            const prev = slots[i]._ad || {};
            let left = (typeof f.left === 'number' && f.left >= 0) ? f.left : null;
            let up = !!prev.up;
            // Direction check: a platform timer that grows is elapsed time
            // misread as remaining — never count it down, show plain AD.
            if (left != null && typeof prev.left === 'number' && left > prev.left + 2) up = true;
            else if (left != null) up = false;
            slots[i]._ad = { since: f.since, left, leftAt: Date.now(), up };
          }
          nowActive[i] = slots[i] && slots[i]._ad ? { since: slots[i]._ad.since, left: slots[i]._ad.left, leftAt: slots[i]._ad.leftAt, up: slots[i]._ad.up } : { since: f.since, left: null, leftAt: Date.now(), up: false };
        }
        try { adApplyMeta(i, f.meta); } catch (e) {}
        (f.log || []).forEach((e) => {
          const dur = Math.max(0, ((e.e || Date.now()) - e.s) / 1000);
          if (dur < 0.5) return;
          const h = adHist();
          h.push({ ts: e.s, dur: Math.round(dur * 10) / 10, platform: e.platform, level: e.level, label: String((slots[i] && (slots[i].customLabel || slots[i].label)) || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 50) });
          while (h.length > 300) h.shift();
          try { localStorage.setItem(ADH_KEY, JSON.stringify(h)); } catch (err) {}
        });
      });
      for (let i = 0; i < MAX_SLOTS; i++) {
        if (slots[i] && slots[i]._ad && !nowActive[i]) {
          // Background-mute option: a background slot keeps its silence
          // after its ad ends (the active slot is never touched).
          try {
            if (adBgMuteOn() && i !== activeSlot && window.deck && window.deck.setSlotMute) {
              const p = slots[i].parsed || {};
              if (p.kind === 'twitch' || p.kind === 'youtube' || p.kind === 'youtube-channel') {
                slots[i]._bgMuted = true;
                window.deck.setSlotMute({ embed: { kind: p.kind, channel: p.channel, video: p.video, id: p.id }, muted: true }).catch(() => {});
              }
            }
          } catch (e) {}
          delete slots[i]._ad;
        }
      }
      adState.cur = nowActive;
    } catch (e) {}
    adState.busy = false;
  }
  function adApplyMeta(i, fmeta) {
    try {
      if (!slots[i]) return false;
      const hadMeta = !!slots[i]._meta;
      if (fmeta) { slots[i]._meta = fmeta; return true; }
      if (hadMeta) { delete slots[i]._meta; try { pbPaintPills(i); } catch (e) {} return true; }
    } catch (e) {}
    return false;
  }
  setInterval(adPoll, 1000);
  // AD badge in the slot's pill row.
  (function() {
    const css = document.createElement('style');
    // Same red badge as everywhere else: solid fill, bold, tabular figures
    // so the countdown doesn't shift neighbors. Pulses twice on arrival
    // for attention, then stays still (a never-ending pulse plus a
    // ticking countdown is two kinds of motion at once).
    css.textContent = '.pb-pill.ad { color:#fff; background:#d13438; border-color:#ff6369; font-weight:700; font-variant-numeric:tabular-nums; min-width:54px; text-align:center; animation: ev-pulse 1.2s ease-in-out 2; }';
    document.head.appendChild(css);
  })();
  const __pillsAd = pbPaintPills;
  pbPaintPills = function(i) {
    __pillsAd.apply(this, arguments);
    try {
      const s = slots[i], fr = pbFrameEl(i);
      if (!fr) return;
      let box = fr.querySelector('.pb-pills');
      const old = fr.querySelector('.pb-pill.ad');
      const meta = (s && s._meta) || null;
      const wantV = !!(meta && meta.viewers), wantD = !!(meta && meta.drops);
      if (!s || !s._ad) {
        if (old) old.remove();
        if (!wantV && !wantD) {
          const pv = fr.querySelector('.pb-pill.viewers'); if (pv) pv.remove();
          const pd = fr.querySelector('.pb-pill.drops'); if (pd) pd.remove();
          if (box && !box.children.length) box.remove();
          return;
        }
      } else {
        if (!box) { box = document.createElement('div'); box.className = 'pb-pills'; fr.appendChild(box); }
        // Countdown when the platform reports remaining time, plain AD
        // otherwise — including at zero (never a stuck "AD 0:00").
        let txt = 'AD', tip = 'An ad is playing — its sound is muted and comes back when it ends';
        try {
          const a = s._ad || {};
          if (!a.up && typeof a.left === 'number' && typeof a.leftAt === 'number') {
            const left = Math.max(0, Math.ceil(a.left - (Date.now() - a.leftAt) / 1000));
            if (left > 0) {
              txt = 'AD ' + fmtTime(left);
              tip = 'Ad ends in about ' + fmtTime(left) + ' — sound comes back when it ends';
            }
          }
        } catch (e) {}
        let el = old;
        if (!el) {
          el = document.createElement('span');
          el.className = 'pb-pill ad';
          el.setAttribute('role', 'img');
          box.insertBefore(el, box.firstChild);
        }
        el.textContent = txt;
        el.title = tip;
        try { el.setAttribute('aria-label', txt === 'AD' ? 'Ad break in progress' : 'Ad break, ends in about ' + txt.slice(3)); } catch (e) {}
      }
      // Same row, same logic: Drops + viewer count scraped from the player.
      try {
        if ((wantV || wantD) && !box) { box = document.createElement('div'); box.className = 'pb-pills'; fr.appendChild(box); }
        let pv = fr.querySelector('.pb-pill.viewers');
        if (wantV) {
          if (!pv) { pv = document.createElement('span'); pv.className = 'pb-pill viewers'; box.appendChild(pv); }
          pv.textContent = '👁 ' + meta.viewers;
          pv.title = meta.viewers + ' watching now';
        } else if (pv) pv.remove();
        let pd = fr.querySelector('.pb-pill.drops');
        if (wantD) {
          if (!pd) { pd = document.createElement('span'); pd.className = 'pb-pill drops'; box.appendChild(pd); }
          pd.textContent = '🎁 Drops';
          pd.title = 'Drops enabled — watch to earn';
        } else if (pd) pd.remove();
        if (box && !box.children.length) box.remove();
      } catch (e) {}
    } catch (e) {}
  };
  setInterval(() => {
    for (let i = 0; i < layoutCount; i++) {
      if (slots[i] && (slots[i]._ad || slots[i]._meta)) pbPaintPills(i);
      // Forced background mute lifts the moment its slot becomes active.
      if (slots[i] && slots[i]._bgMuted && i === activeSlot && window.deck && window.deck.setSlotMute) {
        try {
          const p = slots[i].parsed || {};
          delete slots[i]._bgMuted;
          window.deck.setSlotMute({ embed: { kind: p.kind, channel: p.channel, video: p.video, id: p.id }, muted: false }).catch(() => {});
        } catch (e) { try { delete slots[i]._bgMuted; } catch (e2) {} }
      }
    }
  }, 1000);

  function adOpenHistory() {
    const h = adHist().slice().reverse();
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const sum = (f) => h.filter(f).reduce((a, x) => a + x.dur, 0);
    const today = sum(x => x.ts >= day.getTime()), tw = sum(x => x.platform === 'twitch'), yt = sum(x => x.platform === 'youtube');
    const bd = msModal('adModal', '<h2>Ad history</h2><p class="hint">Every ad Deck muted in the Twitch and YouTube players. Only the sound is affected — nothing is skipped or blocked.</p>' +
      '<div class="ad-sum"><span><b>' + h.length + '</b> ' + (h.length === 1 ? 'ad' : 'ads') + ' muted</span><span>Muted today <b>' + fmtTime(Math.round(today)) + '</b></span><span>Twitch <b>' + fmtTime(Math.round(tw)) + '</b></span><span>YouTube <b>' + fmtTime(Math.round(yt)) + '</b></span></div>' +
      '<div class="ev-list">' + (h.length ? h.slice(0, 120).map(x => '<div class="ev-row"><span class="ev-ph">' + (x.platform === 'twitch' ? 'TV' : '▶') + '</span><div class="ev-m"><b></b><span>' + new Date(x.ts).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' · ' + escHtml(x.level || 'normal') + '</span></div><div class="ev-cd">' + x.dur + ' s</div></div>').join('') : '<div class="ms-empty">No ads muted yet.</div>') + '</div>' +
      '<div class="actions"><button type="button" class="danger" id="adClear"' + (h.length ? '' : ' disabled') + '>Clear history…</button><button type="button" id="adClose">Close</button></div>', 'ms-modal');
    bd.querySelectorAll('.ev-row b').forEach((b, j) => { b.textContent = h[j].label || h[j].platform; });
    bd.querySelector('#adClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#adClear').addEventListener('click', () => { deckConfirm('Clear ad history?', 'The list of ads Deck has seen is deleted.', 'Clear').then((ok) => { if (!ok) return; try { localStorage.removeItem(ADH_KEY); } catch (e) {} bd.remove(); adOpenHistory(); }); });
    return bd;
  }
  // Settings.
  (function() {
    const c = adCfg();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); return el; };
    const wire = (id, key, parse) => {
      const el = set(id, c[key]);
      if (el) el.addEventListener('change', () => { const o = adCfg(); o[key] = parse ? parse(el.value) : el.value; try { localStorage.setItem(AD_KEY, JSON.stringify(o)); } catch (e) {} adPush(); });
    };
    wire('setAdTwitch', 'twitch'); wire('setAdYoutube', 'youtube'); wire('setAdDelay', 'unmuteDelay', (v) => +v);
    const bgm = document.getElementById('setAdBgMute');
    if (bgm) {
      try { bgm.checked = adBgMuteOn(); } catch (e) {}
      bgm.addEventListener('change', () => { try { localStorage.setItem('deck_ad_bg_mute', bgm.checked ? '1' : '0'); } catch (e) {} });
    }
    const hb = document.getElementById('adHistoryBtn');
    if (hb) hb.addEventListener('click', () => adOpenHistory());
    deckPaletteExtra.push({ label: 'Ad history: what Deck muted…', run: () => adOpenHistory(), hay: 'ads muted history badge twitch youtube' });
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#adHistBtn')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'adHistBtn'; b.setAttribute('data-dm', '1'); b.textContent = 'Ad history…'; b.addEventListener('click', () => adOpenHistory()); menu.appendChild(b); }
  })();
  try {
    Object.assign(window.__deck25, {
      adConfig: () => adCfg(), adHistory: () => adHist(), adActive: () => Object.assign({}, adState.cur),
      adOpen: () => { adOpenHistory(); return true; }, adSync: () => adPush(), adPollNow: () => adPoll(), adApplyMeta: (i, m) => adApplyMeta(i, m), paintPills: (i) => { try { pbPaintPills(i); return true; } catch (e) { return false; } },
      adSlotState: (i) => { try { const s = slots[i]; return s ? { ad: !!s._ad, bg: !!s._bgMuted } : null; } catch (e) { return null; } },
      adPillSim: (i, left) => {
        try {
          const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
          if (!fr) return { err: 'no frame' };
          if (!slots[i]) slots[i] = { url: 'https://www.twitch.tv/sim', label: 'sim', kind: 'twitch', parsed: { kind: 'twitch', channel: 'sim' } };
          slots[i]._ad = { since: Date.now() - 5000, left, leftAt: Date.now(), up: false };
          pbPaintPills(i);
          const el = fr.querySelector('.pb-pill.ad');
          return { text: el ? el.textContent : null };
        } catch (e) { return { err: String(e).slice(0, 80) }; }
      }
    });
  } catch (e) {}
