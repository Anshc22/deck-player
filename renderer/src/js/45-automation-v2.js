  // ——— Automation v2 ———
  //   • Rules v2: "if game=X and viewers>Y then open in slot Z + toast", for
  //     one channel or every favorite on a platform
  //   • Ads muted inside the Twitch / YouTube players (main-modules/player-ads)
  //   • Muted parts of Twitch VODs: skip them (or just say so)
  //   • What happens when a video / VOD / stream ends: default, next in
  //     queue, close the slot, loop, nothing
  //   • Theater when exactly one favorite is live
  //   • Binge mode: two in a row from one channel → queue its next one
  //   • Per-item finish threshold (right-click ▸ Finish threshold…)
  const AUTO_KEYS = { adMute: 'deck_ad_mute', mutedSegs: 'deck_muted_segs', endAction: 'deck_end_action', autoTheater: 'deck_auto_theater', binge: 'deck_binge', queueEnd: 'deck_queue_end', adVol: 'deck_ad_vol' };
  function autoPref(k, def) { try { const v = localStorage.getItem(AUTO_KEYS[k]); return v == null ? def : v; } catch (e) { return def; } }
  // live: a go-live announcement — once per channel per live session; a
  // repeat only updates the (silent) status line.
  function autoAlert(title, body, url, item, live) {   // one in-app toast + one OS notification
    let identity = null;
    const text = title + (body ? ' — ' + body : '');
    if (live && url && typeof deckLiveAlertClaim === 'function' && !deckLiveAlertClaim(url)) {
      try { errorLine._deckToastShown = text; errorLine.textContent = text; } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:19', e); }
      return;
    }
    try {
      if (url) identity = deckChannelNotice(url, item, text);
      else errorLine.textContent = text;
    } catch (e) { try { errorLine.textContent = text; } catch (err) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:25', err); } }
    try { if (typeof deckNotify === 'function') deckNotify({ title, body: body || '', url: url || null,
      avatar: identity && identity.avatar, channelName: identity && identity.name, channelUrl: identity && identity.channelUrl,
      // With a URL the channel notice above was the toast.
      toast: url ? false : undefined, liveKey: live ? url : undefined, liveClaimed: !!live }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:29', e); }
  }
  // Settings wiring (saved on change).
  (function() {
    const bind = (id, k, def, isBool) => {
      const el = document.getElementById(id);
      if (!el) return;
      const v = autoPref(k, def);
      if (isBool) el.checked = v === '1'; else el.value = v;
      el.addEventListener('change', () => {
        try { localStorage.setItem(AUTO_KEYS[k], isBool ? (el.checked ? '1' : '0') : el.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:39', e); }
        if (k === 'adMute' || k === 'adVol') { deckAdMuteSync(); if (typeof applyAudioStates === 'function') applyAudioStates(); }
      });
    };
    bind('setAdMute', 'adMute', '1', true);
    bind('setMutedSegs', 'mutedSegs', 'skip');
    bind('setEndAction', 'endAction', 'default');
    bind('setQueueEnd', 'queueEnd', 'off');
    bind('setAdVol', 'adVol', '100');
    bind('setAutoTheater', 'autoTheater', '0', true);
    bind('setBinge', 'binge', '1', true);
  })();

  // ——— Ads muted in the players ———
  function deckAdMuteSync() {
    try { if (window.deck && window.deck.setAdMute) window.deck.setAdMute(autoPref('adMute', '1') === '1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:54', e); }
  }
  deckAdMuteSync();

  // ——— Rules v2 ———
  function deckRuleCandidates(r) {
    const one = deckRuleUrl(r);
    if (one) return [one];
    // No channel: every favorite on the rule's platform ("any" = all).
    return (favorites || []).map(f => f.url).filter(u => {
      const p = deckPlatOf(u);
      if (!p || !/twitch\.tv\/[^/]+$|kick\.com\/[^/]+$|youtube\.com\/(channel|@|c\/|user)/.test(u.replace(/\/$/, ''))) return false;
      return !r.platform || r.platform === 'any' || r.platform === p;
    });
  }
  // Live now? with viewers + game, from the platform (Twitch via GQL, no
  // Client-ID needed), else from the live badges.
  async function deckRuleLiveInfo(url) {
    const p = (function() { try { return parseUrl(url); } catch (e) { return null; } })();
    try {
      if (p && p.kind === 'twitch' && p.channel && deckTwitchReads()) {
        const hr = await window.deck.fetchJson('https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(String(p.channel).toLowerCase()));
        if (hr && hr.ok && hr.data && Array.isArray(hr.data.data)) {
          const st = hr.data.data[0];
          return st ? { live: true, viewers: st.viewer_count || 0, game: st.game_name || '' } : { live: false };
        }
      }
      if (p && p.kind === 'twitch' && p.channel && window.deck.twitchPublic) {
        const r = await window.deck.twitchPublic({ op: 'stream', login: p.channel });
        if (r && r.ok && typeof r.live === 'boolean') return r.live ? { live: true, viewers: r.viewers || 0, game: r.game || '' } : { live: false };
      }
      if (p && p.kind === 'kick' && p.channel) {
        const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(p.channel.toLowerCase()));
        const d = r && r.data;
        if (r && r.ok && d && Object.prototype.hasOwnProperty.call(d, 'livestream')) {
          const ls = d.livestream;
          if (!ls) return { live: false };
          return { live: true, viewers: ls.viewer_count || ls.viewers || 0, game: ((ls.categories && ls.categories[0] && ls.categories[0].name) || '') };
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:94', e); }
    try { await checkLive({ url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:95', e); }
    const m = (typeof liveMeta === 'object' && liveMeta[url]) || {};
    // No answer must preserve fired rules through a network interruption.
    return { live: liveStatus[url] === 'on' ? true : liveStatus[url] === 'off' ? false : null,
      viewers: m.viewers != null ? m.viewers : null, game: m.game || '' };
  }
  deckEvalRules = async function(manual) {
    const st = document.getElementById('rulesStatus');
    try {
      const act = deckRules.filter(r => r && r.enabled !== false);
      // Session floor: channels already live at boot must not fire rules.
      // The first automatic pass each session only baselines (marks
      // currently-live as fired silently); later passes fire normally, and
      // manual "run now" always fires on demand.
      let baselining = false;
      try { if (!manual && !window.__deckRulesBased) baselining = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:110', e); }
      if (!act.length) { if (st) st.textContent = manual ? 'No enabled rules.' : ''; return; }
      if (st) st.textContent = 'Checking ' + act.length + ' rule(s)…';
      let fired = 0;
      for (const r of act) {
        r.fired = r.fired || {};
        const urls = deckRuleCandidates(r);
        for (const url of urls) {
          try {
            const info = await deckRuleLiveInfo(url);
            if (info.live !== true) { if (info.live === false && r.fired[url]) { delete r.fired[url]; deckSaveRules(); } continue; }
            if (r.fired[url]) continue;
            if (baselining) { r.fired[url] = Date.now(); try { deckSaveRules(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:122', e); } continue; }
            if (r.game && String(info.game || '').toLowerCase().indexOf(String(r.game).toLowerCase()) < 0) continue;
            if (r.minViewers && !(info.viewers >= r.minViewers)) continue;
            const si = Math.max(0, Math.min(MAX_SLOTS - 1, (parseInt(r.slot, 10) || 1) - 1));
            if (slots[si] && slots[si].url === url) { r.fired[url] = Date.now(); deckSaveRules(); continue; }
            if (slots[si] && !r.overwrite) continue;
            loadUrl(url, si);
            r.fired[url] = Date.now(); r.lastUrl = url; deckSaveRules(); fired++;
            const name = (function() { const f = (favorites || []).find(x => x.url === url); return (f && f.label) || url.replace(/^https?:\/\/(www\.)?/, ''); })();
            autoAlert('Rule fired: ' + name, 'Live' + (info.game ? ' · ' + info.game : '') + (info.viewers != null ? ' · ' + deckCompactViewers(info.viewers) + ' watching' : '') + ' → slot ' + (si + 1), url, null, true);
            break;   // one slot per rule per check
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:133', e); }
        }
      }
      try { if (baselining) window.__deckRulesBased = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:136', e); }
      deckRenderRules();
      if (st) st.textContent = fired ? ('Fired ' + fired + ' rule(s).') : (manual ? 'No rules matched.' : '');
    } catch (e) { if (st) st.textContent = ''; }
  };
  deckRenderRules = function() {
    try {
      const host = document.getElementById('rulesList');
      if (!host) return;
      host.innerHTML = '';
      if (!deckRules.length) { host.innerHTML = '<p class="hint">No rules yet.</p>'; return; }
      deckRules.forEach((r, idx) => {
        const row = document.createElement('div');
        row.className = 'shortcut-row';
        const lab = document.createElement('span');
        lab.className = 'sc-label';
        const who = r.channel ? (r.platform === 'any' ? '' : (r.platform || '?') + ' · ') + r.channel : 'any ' + (r.platform && r.platform !== 'any' ? r.platform + ' ' : '') + 'favorite';
        const cond = [r.game ? 'game=' + r.game : '', r.minViewers ? 'viewers>' + r.minViewers : ''].filter(Boolean).join(' and ');
        lab.textContent = 'if ' + who + ' is live' + (cond ? ' and ' + cond : '') + ' → slot ' + (r.slot || 1) + ' + toast' + (r.overwrite ? ' (overwrite)' : '');
        const en = document.createElement('input');
        en.type = 'checkbox'; en.checked = r.enabled !== false; en.title = 'Enabled';
        en.addEventListener('change', () => { r.enabled = en.checked; deckSaveRules(); });
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'sc-clear'; del.textContent = '×'; del.title = 'Delete rule';
        del.addEventListener('click', () => { deckRules.splice(idx, 1); deckSaveRules(); deckRenderRules(); });
        row.appendChild(lab); row.appendChild(en); row.appendChild(del);
        host.appendChild(row);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:164', e); }
  };
  (function() {
    const add = document.getElementById('ruleAddBtn');
    if (!add) return;
    add.addEventListener('click', (e) => {
      e.stopImmediatePropagation();
      const v = (id) => ((document.getElementById(id) || {}).value || '').trim();
      const ch = v('ruleChannel'), game = v('ruleGame'), minV = parseInt(v('ruleViewers'), 10) || 0;
      if (!ch && !game && !minV) { errorLine.textContent = 'A rule needs a channel, a game or a viewer count.'; return; }
      deckRules.push({ platform: v('rulePlatform') || 'any', channel: ch, game, minViewers: minV, slot: parseInt(v('ruleSlot'), 10) || 1, overwrite: !!(document.getElementById('ruleOverwrite') || {}).checked, enabled: true, fired: {} });
      deckSaveRules(); deckRenderRules();
      ['ruleChannel', 'ruleGame', 'ruleViewers'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    }, true);
    deckRenderRules();
  })();

  // ——— When something ends ———
  function deckSlotOfSource(src) {
    for (let si = 0; si < MAX_SLOTS; si++) {
      const fr = screens[si] && screens[si].querySelectorAll('iframe');
      if (fr) for (const f of fr) if (f.contentWindow === src) return si;
    }
    return -1;
  }
  function deckLoopSlot(si) {
    const s = slots[si];
    if (!s) return;
    const fr = screens[si] && screens[si].querySelector('iframe');
    const v = screens[si] && screens[si].querySelector('video');
    const tw = screens[si] && screens[si].querySelector('.twapi-wrap');
    try {
      if (v) { v.currentTime = 0; v.play().catch(() => {}); return; }
      if (tw && tw._twPlayer) { tw._twPlayer.seek(0); tw._twPlayer.play(); return; }
      if (fr && /youtube/.test(fr.src || '')) {
        fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*');
        fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
        return;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:203', e); }
    loadUrl(s.url, si);
  }
  function deckQueueNextInto(si) {
    // Only advance from the manual Media queue (DeckPlayQueue) — never from
    // the Media library (ytQueue). Skip items already on screen in another slot.
    const pq = window.DeckPlayQueue;
    if (!pq || typeof pq.state !== 'function') {
      errorLine.textContent = 'Slot ' + (si + 1) + ' ended — the Media queue has nothing next.';
      return false;
    }
    const st = pq.state();
    const items = (st && Array.isArray(st.items)) ? st.items : [];
    if (!items.length) {
      errorLine.textContent = 'Slot ' + (si + 1) + ' ended — the Media queue has nothing next.';
      return false;
    }
    const onScreenElsewhere = (it) => !!it && slots.some((s, k) => k !== si && k < layoutCount && s && deckQueueItemMatchesSlot(it, s));
    const curIdx = typeof st.index === 'number' ? st.index : -1;
    const cur = curIdx >= 0 ? items[curIdx] : null;
    const playing = !!(cur && (deckQueueItemMatchesSlot(cur, slots[si]) || onScreenElsewhere(cur)));
    let next = curIdx < 0 ? 0 : (playing ? curIdx + 1 : curIdx);
    while (next < items.length && onScreenElsewhere(items[next])) next++;
    if (next >= items.length) {
      errorLine.textContent = 'Slot ' + (si + 1) + ' ended — the Media queue has nothing next.';
      return false;
    }
    pq.play(next, si);
    return true;
  }
  // Returns true when the end was handled here (the default handlers skip).
  function deckEndAction(si, live) {
    const a = autoPref('endAction', 'default');
    if (a === 'default') return false;
    const s = slots[si];
    if (!s) return false;
    if (live && (a === 'loop' || a === 'nothing')) return a === 'nothing';
    try { if (!live) deckWatchMarkDone(s.url, s.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:226', e); }
    if (a === 'close') { errorLine.textContent = 'Slot ' + (si + 1) + ' ended — closed.'; closeSlot(si); }
    else if (a === 'next') deckQueueNextInto(si);
    else if (a === 'loop') { errorLine.textContent = 'Slot ' + (si + 1) + ' ended — looping.'; deckLoopSlot(si); }
    return true;
  }
  // YouTube (state 0) / Twitch embed ("…ended") messages: runs before the
  // default queue / series handler and stops it when an action is set.
  window.addEventListener('message', (event) => {
    try {
      let data = event.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { return; } }
      if (!data || !event.source) return;
      const state = data.info && data.info.playerState;
      const ytEnd = state === 0 || data.info === 0 || (data.event === 'onStateChange' && (data.info === 0 || data.data === 0));
      const evName = String(data.event || data.name || '').toLowerCase();
      const twEnd = /(^|\.)ended$|video_ended|^ended$/.test(evName);
      if (!ytEnd && !twEnd) return;
      const si = deckSlotOfSource(event.source);
      if (si < 0) return;
      const fr = screens[si].querySelector('iframe');
      if (twEnd && !(fr && /player\.twitch\.tv/.test(fr.src || ''))) return;
      if (deckEndAction(si, false)) event.stopImmediatePropagation();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:249', e); }
  }, true);
  // Native player (Kick VODs, files): capture beats the element's own handler.
  document.addEventListener('ended', (e) => {
    try {
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO') return;
      let si = -1;
      for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && screens[k].contains(v)) { si = k; break; }
      if (si < 0) return;
      if (deckEndAction(si, false)) e.stopPropagation();
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:260', err); }
  }, true);
  // Live streams ending (the channel goes offline while it plays).
  const deckLiveWas = {};
  let deckLiveEndChecking = false;
  setInterval(async () => {
    if (deckLiveEndChecking) return;
    deckLiveEndChecking = true;
    try {
      for (let si = 0; si < layoutCount; si++) {
        const s = slots[si];
        const k = s && s.parsed && s.parsed.kind;
        if (!(k === 'twitch' || k === 'kick')) { delete deckLiveWas[si]; continue; }
        const key = s.url;
        try { await checkLive({ url: s.url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:274', e); }
        if (si >= layoutCount || slots[si] !== s || s.url !== key) { delete deckLiveWas[si]; continue; }
        const now = liveStatus[key];
        if (deckLiveWas[si] && deckLiveWas[si].url === key && deckLiveWas[si].st === 'on' && now === 'off') {
          const identity = deckChannelNoticeIdentity(key, s);
          // Capture identity before the end action closes or replaces the slot.
          if (deckEndAction(si, true)) autoAlert('Stream ended', identity.name + ' went offline', key, s);
        }
        deckLiveWas[si] = { url: key, st: now };
      }
    } finally { deckLiveEndChecking = false; }
  }, 90000);

  // ——— Muted parts of Twitch VODs ———
  const deckMutedSegs = {};   // video id -> [{ offset, duration }] | 'loading'
  async function deckMutedSegsFor(vid) {
    if (deckMutedSegs[vid]) return deckMutedSegs[vid];
    deckMutedSegs[vid] = 'loading';
    let segs = [];
    try {
      const pr = window.deck.twitchPublic ? await window.deck.twitchPublic({ op: 'muted', video: vid }) : null;
      if (pr && pr.ok) { deckMutedSegs[vid] = pr.segments || []; return deckMutedSegs[vid]; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:296', e); }
    if (deckTwitchReads()) {
      try {
        const r = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?id=' + encodeURIComponent(vid));
        const v = r && r.data && r.data.data && r.data.data[0];
        if (v) { deckMutedSegs[vid] = (v.muted_segments || []).map(n => ({ offset: +n.offset || 0, duration: +n.duration || 0 })).filter(n => n.duration > 0); return deckMutedSegs[vid]; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:302', e); }
    }
    try {
      const r = await twitchGql('query { video(id: "' + String(vid).replace(/\D/g, '') + '") { muteInfo { mutedSegmentConnection { nodes { duration offset } } } } }', {}, undefined);
      const d = twitchGqlData(r);
      const nodes = d && d.video && d.video.muteInfo && d.video.muteInfo.mutedSegmentConnection && d.video.muteInfo.mutedSegmentConnection.nodes;
      if (nodes) segs = nodes.map(n => ({ offset: +n.offset || 0, duration: +n.duration || 0 })).filter(n => n.duration > 0);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:309', e); }
    if (!segs.length && deckTwitchReads()) {
      try {
        const r = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?id=' + encodeURIComponent(vid));
        const v = r && r.data && r.data.data && r.data.data[0];
        if (v && v.muted_segments) segs = v.muted_segments.map(n => ({ offset: +n.offset || 0, duration: +n.duration || 0 }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:315', e); }
    }
    deckMutedSegs[vid] = segs;
    return segs;
  }
  const deckSegToasted = {};
  setInterval(() => {
    const mode = autoPref('mutedSegs', 'skip');
    if (mode === 'off') return;
    for (let si = 0; si < layoutCount; si++) {
      const s = slots[si];
      if (!s || !s.parsed || s.parsed.kind !== 'twitch-vod' || !s.parsed.video) continue;
      const c = screens[si] && screens[si].querySelector('.twapi-wrap');
      const pl = c && c._twPlayer;
      if (!pl || !c._twReady) continue;
      const segs = deckMutedSegs[s.parsed.video];
      if (!segs) { deckMutedSegsFor(s.parsed.video); continue; }
      if (segs === 'loading' || !segs.length) continue;
      let t = 0;
      try { t = pl.getCurrentTime(); } catch (e) { continue; }
      const seg = segs.find(g => t >= g.offset - 0.5 && t < g.offset + g.duration - 1);
      if (!seg) continue;
      const k = s.parsed.video + ':' + seg.offset;
      if (mode === 'skip') {
        try { pl.seek(seg.offset + seg.duration + 0.5); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:339', e); }
        errorLine.textContent = 'Slot ' + (si + 1) + ': skipped a muted part (' + fmtTime(seg.offset) + '–' + fmtTime(seg.offset + seg.duration) + ').';
      } else if (!deckSegToasted[k]) {
        deckSegToasted[k] = 1;
        errorLine.textContent = 'Slot ' + (si + 1) + ': this part of the VOD is muted by Twitch (until ' + fmtTime(seg.offset + seg.duration) + ').';
      }
    }
  }, 1000);

  // ——— Theater when exactly one favorite is live ———
  // Session floor: a single live favorite already running at boot still gets
  // theater, but without the toast (only fresh while-open solos alert).
  let deckAutoTheaterUrl = null;
  function deckAutoTheaterCheck() {
    try {
      if (autoPref('autoTheater', '0') !== '1') { if (deckAutoTheaterUrl && DECK_SLOT_THEATER.slot >= 0) deckSetSlotTheater(-1, false); deckAutoTheaterUrl = null; return; }
      if (!navigator.onLine) return;
      if (deckAutoTheaterUrl && liveStatus[deckAutoTheaterUrl] !== 'on' && liveStatus[deckAutoTheaterUrl] !== 'off') return;
      const live = (favorites || []).filter(f => liveStatus[f.url] === 'on');
      if (live.length === 1) {
        const url = live[0].url;
        if (deckAutoTheaterUrl === url) return;
        let baselining = false;
        try { if (!window.__deckTheaterBased) { window.__deckTheaterBased = true; baselining = true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:362', e); }
        let si = -1, busy = false;
        for (let i = 0; i < MAX_SLOTS; i++) { if (slots[i]) { if (slots[i].url === url) si = i; else busy = true; } }
        if (busy && si < 0) return;         // something else is playing: leave it
        if (si < 0) { si = 0; loadUrl(url, 0); }
        deckAutoTheaterUrl = url;
        setTimeout(() => { try { deckSetSlotTheater(si, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:368', e); } }, si === 0 ? 1200 : 0);
        if (baselining) return;
        let theaName = live[0].label || url;
        try { if (typeof deckFriendlyLabel === 'function') theaName = deckFriendlyLabel(url, theaName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:371', e); }
        autoAlert('Theater: ' + theaName, 'the only favorite live right now', url, null, true);
      } else if (deckAutoTheaterUrl) {
        const si = slots.findIndex(s => s && s.url === deckAutoTheaterUrl);
        if (si >= 0 && DECK_SLOT_THEATER.slot === si) deckSetSlotTheater(-1, false);
        deckAutoTheaterUrl = null;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:378', e); }
  }
  setInterval(deckAutoTheaterCheck, 60000);
  setTimeout(deckAutoTheaterCheck, 20000);

  // ——— Binge mode ———
  const deckBingeLog = [];      // [{ url, ch, ts }]
  const deckBingeQueued = {};   // url -> true (never queue twice)
  const deckBingeTold = {};     // ch.key -> true (manual-queue notice, once per channel per session)
  async function deckBingeChannel(url) {
    const p = (function() { try { return parseUrl(url); } catch (e) { return null; } })();
    if (!p) return null;
    if (p.kind === 'youtube' && p.id) {
      let v = deckVinfoGet(url);
      if (!v.channelId) { try { await deckVinfoFetch(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:392', e); } v = deckVinfoGet(url); }
      return v.channelId ? { platform: 'youtube', key: 'yt:' + v.channelId, id: v.channelId, pastLive: v.pastLive === 1, name: v.channel || '' } : null;
    }
    if (p.kind === 'twitch-vod' && p.video) {
      let login = null, id = null;
      try { const o = await twitchVodOwner(p.video); login = o.login; id = o.id; } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:397', e); }
      if (!login && window.deck.twitchPublic) { try { const o = await window.deck.twitchPublic({ op: 'owner', video: p.video }); if (o && o.ok) { login = o.login; id = o.id; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:398', e); } }
      return login ? { platform: 'twitch', key: 'tw:' + login.toLowerCase(), login, id, name: login } : null;
    }
    if (p.kind === 'kick-vod' && p.channel) return { platform: 'kick', key: 'kick:' + p.channel.toLowerCase(), slug: p.channel.toLowerCase(), name: p.channel };
    return null;
  }
  // The channel's next video / VOD after this one (newer), or null.
  async function deckBingeNextOf(url, ch) {
    const p = parseUrl(url);
    if (ch.platform === 'youtube') {
      const r = await window.deck.ytChannelTab({ target: ch.id, tab: ch.pastLive ? 'streams' : 'videos', sort: 'latest' });
      const items = (r && r.ok && r.items) || [];
      const i = items.findIndex(v => v.id === p.id);
      return i > 0 ? { url: items[i - 1].url || ('https://www.youtube.com/watch?v=' + items[i - 1].id), title: items[i - 1].title } : null;
    }
    if (ch.platform === 'twitch') {
      let list = [];
      if (ch.id && deckTwitchReads()) {
        try {
          const hr = await window.deck.fetchJson('https://api.twitch.tv/helix/videos?type=archive&first=100&user_id=' + encodeURIComponent(ch.id));
          list = ((hr && hr.data && hr.data.data) || []).map(v => ({ id: v.id, title: v.title }));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:419', e); }
      }
      if (!list.length && window.deck.twitchPublic) { try { const pr = await window.deck.twitchPublic({ op: 'videos', login: ch.login }); if (pr && pr.ok) list = pr.videos; } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:421', e); } }
      if (!list.length) try {
        const r = await twitchGql('query { user(login: "' + ch.login.replace(/[^a-z0-9_]/gi, '') + '") { videos(first: 50, type: ARCHIVE, sort: TIME) { edges { node { id title } } } } }', {}, undefined);
        const d = twitchGqlData(r);
        list = ((d && d.user && d.user.videos && d.user.videos.edges) || []).map(e => e.node);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:426', e); }
      const i = list.findIndex(v => String(v.id) === String(p.video));
      return i > 0 ? { url: 'https://www.twitch.tv/videos/' + list[i - 1].id, title: list[i - 1].title } : null;
    }
    if (ch.platform === 'kick') {
      const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(ch.slug) + '/videos');
      const arr = (Array.isArray(r && r.data) ? r.data : []).slice().sort((a, b) => Date.parse(String(b.start_time || b.created_at).replace(' ', 'T')) - Date.parse(String(a.start_time || a.created_at).replace(' ', 'T')));
      const i = arr.findIndex(v => String(url).indexOf((v.video && v.video.uuid) || '~') >= 0);
      return i > 0 ? { url: 'https://kick.com/' + ch.slug + '/videos/' + arr[i - 1].video.uuid, title: arr[i - 1].session_title || 'Kick VOD' } : null;
    }
    return null;
  }
  async function deckBingeNote(url) {
    try {
      if (!url || autoPref('binge', '1') !== '1') return;
      if (deckBingeLog.some(x => x.url === url)) return;
      const ch = await deckBingeChannel(url);
      if (!ch) return;
      deckBingeLog.push({ url, ch: ch.key, ts: Date.now() });
      while (deckBingeLog.length > 12) deckBingeLog.shift();
      const last = deckBingeLog.slice(-2);
      if (last.length < 2 || last[0].ch !== last[1].ch || last[1].ts - last[0].ts > 8 * 3600000) return;
      // Manual queue: stop before any lookup — the pair alone means an
      // auto-add is imminent. Notice once per channel per session.
      if (typeof deckQueueAutoAllowed === 'function' && !deckQueueAutoAllowed()) {
        if (!deckBingeTold[ch.key]) {
          deckBingeTold[ch.key] = true;
          if (typeof deckQueueAutoBlocked === 'function') deckQueueAutoBlocked('same-channel videos (binge mode)');
        }
        return;
      }
      const nx = await deckBingeNextOf(url, ch);
      if (!nx || deckBingeQueued[nx.url]) return;
      if (deckIsWatched(nx.url) || deckInQueue(nx.url) >= 0) return;
      // The channel's newest entry can be its live stream (or a VOD still recording).
      try { if (typeof deckLiveNowCheck === 'function' && (await deckLiveNowCheck(nx.url, nx)) !== false) return; } catch (e) { return; }
      const res = (typeof deckQueueAutoAdd === 'function') ? deckQueueAutoAdd(nx.url, nx.title) : deckQueueAddItem(nx.url, nx.title);
      if (res === 'added') {
        deckBingeQueued[nx.url] = true;
        saveQueue(); renderQueue(); autoAlert('Binge mode: queued the next one', '“' + String(nx.title || '').slice(0, 70) + '” from ' + (ch.name || 'this channel'), nx.url);
      }

    } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:465', e); }
  }
  // Finished = the end reached, or past the finish threshold while playing.
  try {
    const __markDone = deckWatchMarkDone;
    deckWatchMarkDone = function(url, label) { const r = __markDone.apply(this, arguments); deckBingeNote(url); return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:471', e); }
  setInterval(() => {
    for (let si = 0; si < layoutCount; si++) {
      const s = slots[si];
      if (!s || !s.url) continue;
      try { const w = deckWatchInfo(s.url); if (w && w.done) deckBingeNote(s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:476', e); }
    }
  }, 20000);

  // ——— Finish threshold per item ———
  async function deckFinishPrompt(url, title) {
    if (!url) return;
    const cur = deckFinishOverride(url);
    const v = await askText('Counts as watched at … %', cur != null ? String(cur) : '', 'For “' + String(title || url).slice(0, 60) + '” only. 10–100; leave empty to use the default (' + deckWatchedPct() + '%).');
    if (v == null) return;
    const m = deckFinishOverrides();
    const k = resumeKeyFor(url);
    const n = parseFloat(String(v).replace('%', ''));
    if (String(v).trim() === '' || !isFinite(n)) delete m[k];
    else m[k] = Math.max(10, Math.min(100, Math.round(n)));
    try { localStorage.setItem(FINISH_OVR_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:491', e); }
    errorLine.textContent = m[k] != null ? 'Finish threshold for this item: ' + m[k] + '%.' : 'This item uses the default threshold (' + deckWatchedPct() + '%).';
    try { renderContinue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:493', e); }
    try { renderRelated(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:494', e); }
    try { renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:495', e); }
  }
  try {
    deckPaletteExtra.push({ label: 'Finish threshold for the active slot…', run: () => { const s = slots[activeSlot]; if (s && s.url) deckFinishPrompt(s.url, s.label); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; }, icon: 'eye', hay: 'watched percent done complete' });
    deckPaletteExtra.push({ label: 'Rules: run automation rules now', run: () => deckEvalRules(true), icon: 'zap', hay: 'automation game viewers' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:500', e); }
  try {
    Object.assign(window.__deck25, {
      autoPrefs: () => ({ adMute: autoPref('adMute', '1'), mutedSegs: autoPref('mutedSegs', 'skip'), endAction: autoPref('endAction', 'default'), autoTheater: autoPref('autoTheater', '0'), binge: autoPref('binge', '1') }),
      endAction: (si, live) => deckEndAction(si, !!live),
      ruleInfo: (u) => deckRuleLiveInfo(u),
      evalRules: () => deckEvalRules(true),
      mutedSegs: (vid) => deckMutedSegsFor(vid),
      bingeNote: (u) => deckBingeNote(u),
      bingeNext: async (u) => { const ch = await deckBingeChannel(u); return ch ? deckBingeNextOf(u, ch) : null; },
      bingeReset: () => { deckBingeLog.length = 0; for (const k of Object.keys(deckBingeQueued)) delete deckBingeQueued[k]; for (const k of Object.keys(deckBingeTold)) delete deckBingeTold[k]; return true; },
      finishPct: (u) => deckWatchedPct(u),
      autoTheater: () => { deckAutoTheaterCheck(); return deckAutoTheaterUrl; },
      queueAdd: (u, t) => { const r = deckQueueAddItem(u, t); deckQueueReport([r], '', { quiet: true }); return r; },
      queueClear: () => { ytQueue.length = 0; ytQueueIndex = 0; saveQueue(); renderQueue(); return true; },
      queueUrls: () => ytQueue.map(q => q.url),
      queueRemoved: (u) => (typeof deckSmartFillExcluded === 'function' ? deckSmartFillExcluded(u) : false),
      queueAutoAdd: (u, t) => (typeof deckQueueAutoAdd === 'function' ? deckQueueAutoAdd(u, t) : 'bad'),
      queuePlay: (idx) => { playQueueIndex(idx); return ytQueueIndex; },
      queueIndex: () => ytQueueIndex,
      relSeed: (items, slot) => { deckRelItems = items || []; deckRelFor = (typeof slot === 'number') ? slot : activeSlot; return deckRelItems.length; },
      slotUrl: (i) => (slots[i] && slots[i].url) || null
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('45-automation-v2:521', e); }
