  // ═══ Ad muting v2 ═══
  // Per-platform sensitivity (off / normal / sensitive / aggressive), an unmute
  // delay, an AD badge on the slot while its ad plays, and a history of every
  // ad Deck muted (when, where, how long).
  const AD_KEY = 'deck_ad_cfg_v1', ADH_KEY = 'deck_ad_history_v1';
  function adCfg() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(AD_KEY) || '{}') || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:8', e); }
    return Object.assign({ twitch: 'normal', youtube: 'normal', unmuteDelay: 500 }, o);
  }
  function adHist() { try { return JSON.parse(localStorage.getItem(ADH_KEY) || '[]') || []; } catch (e) { return []; } }
  function adVolLevel() {
    try { const v = parseInt(autoPref('adVol', '100'), 10); return isFinite(v) ? Math.max(0, Math.min(100, v)) : 100; } catch (e) { return 100; }
  }
  function adPush() {
    try {
      const c = adCfg();
      if (window.deck && window.deck.setAdMute) window.deck.setAdMute({ enabled: autoPref('adMute', '1') === '1', twitch: c.twitch, youtube: c.youtube, unmuteDelay: c.unmuteDelay, adVol: adVolLevel() });
      if (typeof applyAudioStates === 'function') applyAudioStates();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:19', e); }
  }
  deckAdMuteSync = adPush;
  adPush();
  // Background-mute option: background slots stay silent after their ad
  // ends (the active slot is never touched by this).
  function adBgMuteOn() { try { return localStorage.getItem('deck_ad_bg_mute') === '1'; } catch (e) { return false; } }
  // Alert-sound hook: the custom-sounds settings (per-type sounds, MP3s,
  // global mute) build on this single call site.
  function deckAlertSound(kind) {
    try { if (typeof deck26Beep === 'function') deck26Beep(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:29', e); }
  }
  // Frame url → slot.
  function adSlotsOf(url) {
    const out = [];
    try {
      const u = String(url || '');
      for (let i = 0; i < MAX_SLOTS; i++) {
        const p = slots[i] && slots[i].parsed;
        if (!p) continue;
        if (p.kind === 'twitch' && p.channel && new RegExp('[?&]channel=' + p.channel + '(&|$)', 'i').test(u)) out.push(i);
        else if (p.kind === 'twitch-vod' && p.video && u.indexOf('video=' + p.video) >= 0) out.push(i);
        else if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id && u.indexOf('/embed/' + p.id) >= 0) out.push(i);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:42', e); }
    return out;
  }
  function adSlotOf(url) { const list = adSlotsOf(url); return list.length ? list[0] : -1; }
  const adState = { cur: {}, busy: false };
  async function adPoll() {
    if (adState.busy || !window.deck || !window.deck.adPoll) return;
    if (document.hidden && !Object.keys(adState.cur).length) return;
    let any = false, anyStale = Object.keys(adState.cur).length > 0;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i];
      if (s && s._ad) anyStale = true;
      if (i < layoutCount) {
        const k = s && s.parsed && s.parsed.kind;
        if (k === 'twitch' || k === 'twitch-vod' || k === 'youtube' || k === 'youtube-channel') any = true;
      }
    }
    if (!any && !anyStale) return;
    adState.busy = true;
    try {
      const r = await window.deck.adPoll();
      const nowActive = {};
      (r.frames || []).forEach((f) => {
        const idxs = adSlotsOf(f.url);
        if (!idxs.length) return;
        idxs.forEach((i, kIdx) => {
        if (f.ad && f.since) {
          if (slots[i]) {
            const prev = slots[i]._ad || {};
            let left = (typeof f.left === 'number' && f.left >= 0) ? f.left : null;
            let up = !!prev.up;
            // Direction check: a platform timer that grows is elapsed time
            // misread as remaining — never count it down, show plain AD.
            if (left != null && typeof prev.left === 'number' && left > prev.left + 2) up = true;
            else if (left != null) up = false;
            const hadAd = !!slots[i]._ad;
            slots[i]._ad = { since: f.since, left, leftAt: Date.now(), up };
            if (!hadAd) {
              try { if (typeof applyAudioState === 'function') applyAudioState(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:68a', e); }
              try { if (typeof deckApplySlotAudio === 'function') deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:68', e); }
              try { pbPaintPills(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:69', e); }
            }
          }
          nowActive[i] = slots[i] && slots[i]._ad ? { since: slots[i]._ad.since, left: slots[i]._ad.left, leftAt: slots[i]._ad.leftAt, up: slots[i]._ad.up } : { since: f.since, left: null, leftAt: Date.now(), up: false };
        }
        try { adApplyMeta(i, f.meta); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:72', e); }
        if (kIdx === 0) (f.log || []).forEach((e) => {
          const dur = Math.max(0, ((e.e || Date.now()) - e.s) / 1000);
          if (dur < 0.5) return;
          const h = adHist();
          const owner = slots[i], identity = owner?.url ? deckChannelNoticeIdentity(owner.url, owner) : null;
          h.push({ ts: e.s, dur: Math.round(dur * 10) / 10, platform: e.platform, level: e.level, url: owner?.url || '', channelUrl: identity?.channelUrl || '', label: String((owner && (owner.customLabel || owner.label)) || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 50) });
          while (h.length > 300) h.shift();
          try { localStorage.setItem(ADH_KEY, JSON.stringify(h)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:79', err); }
        });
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
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:94', e); }
          delete slots[i]._ad;
          try { if (typeof wdAdTick === 'function') wdAdTick(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:95w', e); }
          try { if (typeof applyAudioState === 'function') applyAudioState(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:95a', e); }
          try { pbPaintPills(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:95', e); }
          try { if (typeof deckApplySlotAudio === 'function') deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:96', e); }
        }
      }
      adState.cur = nowActive;
    } catch (e) {
      // A poll still in flight when the window closes rejects with "reply was
      // never sent" / "Render frame was disposed". That is teardown, not a
      // fault, and must not show up as a recoverable error in Diagnostics.
      const msg = String((e && e.message) || e);
      if (!/reply was never sent|Render frame was disposed|Object has been destroyed|WebFrameMain/i.test(msg)) {
        if (typeof deckWarn === 'function') deckWarn('59-ads-v2:100', e);
      }
    }
    adState.busy = false;
  }
  function adApplyMeta(i, fmeta) {
    try {
      if (!slots[i]) return false;
      const hadMeta = !!slots[i]._meta;
      if (fmeta) { slots[i]._meta = fmeta; return true; }
      if (hadMeta) { delete slots[i]._meta; try { pbPaintPills(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:108', e); } return true; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:109', e); }
    return false;
  }
  setInterval(adPoll, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) adPoll(); });
  // AD badge in the slot's pill row.
  /* Static styles live in 50-runtime-services.css. */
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
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:147', e); }
        let el = old;
        if (!el) {
          el = document.createElement('span');
          el.className = 'pb-pill ad';
          el.setAttribute('role', 'img');
          box.insertBefore(el, box.firstChild);
        }
        el.textContent = txt;
        el.title = tip;
        try { el.setAttribute('aria-label', txt === 'AD' ? 'Ad break in progress' : 'Ad break, ends in about ' + txt.slice(3)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:157', e); }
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
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:175', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:176', e); }
  };
  setInterval(() => {
    for (let i = 0; i < layoutCount; i++) {
      const fr = pbFrameEl(i);
      const staleAdPill = !!(fr && fr.querySelector('.pb-pill.ad') && !(slots[i] && slots[i]._ad));
      if (staleAdPill || (slots[i] && (slots[i]._ad || slots[i]._meta))) pbPaintPills(i);
      const hb = document.getElementById('health' + i);
      if (hb && hb.classList.contains('ad') && !(slots[i] && slots[i]._ad)) {
        try { if (typeof wdAdTick === 'function') wdAdTick(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:182w', e); }
      }
      // Forced background mute lifts the moment its slot becomes active (never during an active ad).
      if (slots[i] && slots[i]._bgMuted && !slots[i]._ad && i === activeSlot && window.deck && window.deck.setSlotMute) {
        try {
          const p = slots[i].parsed || {};
          delete slots[i]._bgMuted;
          window.deck.setSlotMute({ embed: { kind: p.kind, channel: p.channel, video: p.video, id: p.id }, muted: false }).catch(() => {});
        } catch (e) { try { delete slots[i]._bgMuted; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:187', e2); } }
      }
    }
  }, 1000);

  function adHistorySource(entry) {
    const platform = ['youtube', 'twitch'].includes(entry.platform) ? entry.platform : 'other';
    const direct = String(entry.channelUrl || entry.url || '');
    if (/^https:\/\//i.test(direct) && deckPlatOf(direct) === platform) return direct;
    const label = String(entry.label || '').trim().toLowerCase();
    const known = [...favorites, ...recent, ...ytQueue, ...slots.filter(Boolean)];
    const match = known.find(item => item?.url && deckPlatOf(item.url) === platform && String(item.customLabel || item.label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 50).trim().toLowerCase() === label);
    if (match) return match.url;
    return platform === 'twitch' && /^[a-z0-9_]{1,25}$/i.test(label) ? 'https://www.twitch.tv/' + label : '';
  }
  function adHistoryIdentity(entry) {
    const url = adHistorySource(entry), platform = ['youtube', 'twitch'].includes(entry.platform) ? entry.platform : 'other';
    const avatar = url ? deckAvatarTag(url, 20) : deckAvBadge('<span class="deck-av ad-identity-placeholder" aria-hidden="true">' + deckIcon('user') + '</span>', platform, 20);
    return '<span class="ad-stream-identity">' + avatar + '<span class="ad-stream-name">' + escHtml(entry.label || 'Unknown stream') + '</span></span>';
  }
  function adOpenHistory() {
    const h = adHist().slice().reverse();
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const sum = (f) => h.filter(f).reduce((a, x) => a + x.dur, 0);
    const today = sum(x => x.ts >= day.getTime()), tw = sum(x => x.platform === 'twitch'), yt = sum(x => x.platform === 'youtube');
    const rows = h.map((x, i) => ({ ...x, key: String(x.ts) + ':' + i }));
    const bd = msModal('adModal', '<h2>Ad history</h2><p class="hint">Every ad Deck muted in the Twitch and YouTube players. Only the sound is affected — nothing is skipped or blocked.</p>' +
      '<div class="ad-sum"><span><b>' + h.length + '</b> ' + (h.length === 1 ? 'ad' : 'ads') + ' muted</span><span>Muted today <b>' + fmtTime(Math.round(today)) + '</b></span><span>Twitch <b>' + fmtTime(Math.round(tw)) + '</b></span><span>YouTube <b>' + fmtTime(Math.round(yt)) + '</b></span></div>' +
      '<div id="adList"></div>' +
      '<div class="actions"><button type="button" class="danger" id="adClear"' + (h.length ? '' : ' disabled') + '>Clear history…</button><button type="button" id="adClose">Close</button></div>', 'ms-modal');
    const platformLabel = p => p === 'twitch' ? 'Twitch' : p === 'youtube' ? 'YouTube' : (p || 'Other');
    DeckTables.mount(bd.querySelector('#adList'), {
      id: 'ad-history',
      label: 'Ad history',
      rows,
      rowKey: x => x.key,
      defaultSort: 'when',
      defaultDir: -1,
      empty: 'No ads muted yet.',
      columns: [
        { id: 'when', label: 'When', value: x => x.ts, text: x => deckDateTime(new Date(x.ts)) },
        { id: 'platform', label: 'Platform', value: x => x.platform || '', text: x => platformLabel(x.platform), render: x => deckPlatSvg(x.platform) + ' ' + escHtml(platformLabel(x.platform)) },
        { id: 'stream', label: 'Stream', value: x => x.label || '', render: adHistoryIdentity },
        { id: 'level', label: 'Level', value: x => x.level || 'normal' },
        { id: 'duration', label: 'Muted', value: x => Number(x.dur) || 0, text: x => (Number(x.dur) || 0) + ' s' }
      ],
      filters: [
        { id: 'platform', label: 'Platform', options: items => [...new Set(items.map(x => x.platform).filter(Boolean))].map(p => [p, platformLabel(p)]), test: (x, v) => (x.platform || '') === v },
        { id: 'level', label: 'Level', options: items => [...new Set(items.map(x => x.level || 'normal'))].sort(), test: (x, v) => (x.level || 'normal') === v }
      ]
    });
    bd.querySelector('#adClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#adClear').addEventListener('click', () => { deckConfirm('Clear ad history?', 'The list of ads Deck has seen is deleted.', 'Clear').then((ok) => { if (!ok) return; try { localStorage.removeItem(ADH_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:203', e); } bd.remove(); adOpenHistory(); }); });
    return bd;
  }
  // Settings.
  (function() {
    const c = adCfg();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); return el; };
    const wire = (id, key, parse) => {
      const el = set(id, c[key]);
      if (el) el.addEventListener('change', () => { const o = adCfg(); o[key] = parse ? parse(el.value) : el.value; try { localStorage.setItem(AD_KEY, JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:212', e); } adPush(); });
    };
    wire('setAdTwitch', 'twitch'); wire('setAdYoutube', 'youtube'); wire('setAdDelay', 'unmuteDelay', (v) => +v);
    const bgm = document.getElementById('setAdBgMute');
    if (bgm) {
      try { bgm.checked = adBgMuteOn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:217', e); }
      bgm.addEventListener('change', () => { try { localStorage.setItem('deck_ad_bg_mute', bgm.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:218', e); } });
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
      adVol: (v) => {
        if (v === undefined) return adVolLevel();
        try { localStorage.setItem('deck_ad_vol', String(Math.max(0, Math.min(100, parseInt(v, 10) || 0)))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:231', e); }
        try { adPush(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:232', e); }
        return adVolLevel();
      },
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('59-ads-v2:249', e); }
