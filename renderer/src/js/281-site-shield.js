  // ═══ #440 Per-site ad and tracker blocking ═══
  // Visible per-slot switch, per-site allowlist, blocked-request inspector,
  // and breakage reporting for website slots — separate from stream-ad muting.
  const SHIELD_GLOBAL_KEY = 'deck_site_shield_global';
  const SHIELD_SLOTS_KEY = 'deck_site_shield_slots_v1';
  const SHIELD_ALLOW_KEY = 'deck_site_shield_allowlist_v1';
  const SHIELD_BREAK_KEY = 'deck_site_shield_breakage_v1';
  const SHIELD_LOCAL_STATS = {};
  function shieldHost(raw) {
    try {
      const s = String(raw || '').trim();
      if (!s || s === 'about:blank') return '';
      const u = /^https?:\/\//i.test(s) ? new URL(s) : new URL('https://' + s);
      return u.hostname.toLowerCase().replace(/^www\./, '');
    } catch (_) { return ''; }
  }
  function shieldGlobalOn() { return localStorage.getItem(SHIELD_GLOBAL_KEY) !== '0'; }
  function shieldSlotsAll() { try { const o = JSON.parse(localStorage.getItem(SHIELD_SLOTS_KEY) || '{}'); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (_) { return {}; } }
  function shieldSlotOn(slot) {
    const map = shieldSlotsAll();
    return Object.prototype.hasOwnProperty.call(map, String(slot)) ? !!map[String(slot)] : shieldGlobalOn();
  }
  function shieldAllowlist() {
    try {
      const a = JSON.parse(localStorage.getItem(SHIELD_ALLOW_KEY) || '[]');
      return Array.isArray(a) ? Array.from(new Set(a.map(shieldHost).filter(Boolean))) : [];
    } catch (_) { return []; }
  }
  function shieldAllowlistSave(list) {
    const clean = Array.from(new Set((Array.isArray(list) ? list : []).map(shieldHost).filter(Boolean)));
    localStorage.setItem(SHIELD_ALLOW_KEY, JSON.stringify(clean));
    if (window.deck && window.deck.websiteAdblock) window.deck.websiteAdblock({ action: 'allowlist-set', hosts: clean }).catch(() => {});
    shieldPaintAllToolbars();
    return clean;
  }
  function shieldBreakageList() {
    try { const a = JSON.parse(localStorage.getItem(SHIELD_BREAK_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  function shieldBreakageSave(list) {
    localStorage.setItem(SHIELD_BREAK_KEY, JSON.stringify((list || []).slice(0, 50)));
  }
  async function shieldSyncToMain() {
    try {
      if (!window.deck || !window.deck.websiteAdblock) return;
      await window.deck.websiteAdblock({ action: 'set-global', enabled: shieldGlobalOn() });
      await window.deck.websiteAdblock({ action: 'allowlist-set', hosts: shieldAllowlist() });
      const map = shieldSlotsAll();
      for (const k of Object.keys(map)) {
        const idx = parseInt(k, 10);
        if (Number.isInteger(idx)) await window.deck.websiteAdblock({ action: 'set-slot', slot: idx, enabled: !!map[k] });
      }
    } catch (_e) { deckDebugCatch('281-site-shield', _e); }
  }
  async function shieldSetGlobal(on) {
    localStorage.setItem(SHIELD_GLOBAL_KEY, on ? '1' : '0');
    if (window.deck && window.deck.websiteAdblock) await window.deck.websiteAdblock({ action: 'set-global', enabled: !!on }).catch(() => {});
    shieldPaintAllToolbars();
    return !!on;
  }
  async function shieldSetSlot(slot, on) {
    const idx = Number.isInteger(slot) ? slot : activeSlot;
    const map = shieldSlotsAll();
    map[String(idx)] = !!on;
    localStorage.setItem(SHIELD_SLOTS_KEY, JSON.stringify(map));
    if (window.deck && window.deck.websiteAdblock) await window.deck.websiteAdblock({ action: 'set-slot', slot: idx, enabled: !!on }).catch(() => {});
    shieldPaintAllToolbars();
    return !!on;
  }
  function shieldAllowMatches(host, list) {
    const h = shieldHost(host);
    if (!h) return false;
    const arr = Array.isArray(list) ? list : shieldAllowlist();
    return arr.some(entry => h === entry || h.endsWith('.' + entry));
  }
  function shieldAllowAdd(hostOrUrl) {
    const h = shieldHost(hostOrUrl);
    if (!h) return shieldAllowlist();
    const list = shieldAllowlist();
    if (!list.includes(h)) list.push(h);
    return shieldAllowlistSave(list);
  }
  function shieldAllowRemove(hostOrUrl) {
    const h = shieldHost(hostOrUrl);
    return shieldAllowlistSave(shieldAllowlist().filter(x => x !== h));
  }
  function shieldCurrentUrl(slot) {
    const i = Number.isInteger(slot) ? slot : activeSlot;
    const w = screens[i] && screens[i].querySelector('webview[data-website]');
    if (w) { try { const u = w.getURL(); if (u) return u; } catch (_e) { deckDebugCatch('281-site-shield', _e); } }
    return (slots[i] && slots[i].url) || '';
  }
  function shieldPaintToolbar(root) {
    if (!root) return;
    const tb = root.querySelector('.website-toolbar');
    const w = root.querySelector('webview[data-website]');
    if (!tb || !w) return;
    const slot = deckWebSlotOfEl(w);
    const idx = slot >= 0 ? slot : activeSlot;
    let btn = tb.querySelector('[data-web-action="shield"]');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.webAction = 'shield';
      const more = tb.querySelector('[data-web-action="more"]');
      tb.insertBefore(btn, more || null);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        deckSiteShieldOpen(deckWebSlotOfEl(w) >= 0 ? deckWebSlotOfEl(w) : activeSlot);
      });
    }
    const url = (() => { try { return w.getURL() || w.dataset.website || ''; } catch (_) { return w.dataset.website || ''; } })();
    const host = shieldHost(url);
    const on = shieldSlotOn(idx);
    const allowed = !!(host && shieldAllowMatches(host));
    const st = SHIELD_LOCAL_STATS[idx] || { blockedCount: 0 };
    const state = !on ? 'off' : allowed ? 'allow' : 'on';
    btn.dataset.shield = state;
    btn.dataset.noActionIcon = '';
    btn.setAttribute('aria-pressed', String(state === 'on'));
    const shieldSvg = '<svg class="dk-ic" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
    btn.innerHTML = shieldSvg + '<span class="shield-dot" aria-hidden="true"></span>';
    btn.setAttribute('aria-label', state === 'off' ? 'Shield Off' : state === 'allow' ? 'Shield Allowlisted' : ('Shield On' + (st.blockedCount > 0 ? ' (' + st.blockedCount + ' blocked)' : '')));
    btn.title = state === 'off'
      ? 'Ad & tracker blocking is OFF for Slot ' + (idx + 1) + ' (separate from stream-ad muting)'
      : state === 'allow'
        ? host + ' is on the ad/tracker allowlist — click to manage'
        : 'Ad & tracker blocking is ON for Slot ' + (idx + 1) + ' (' + (st.blockedCount || 0) + ' blocked) — separate from stream-ad muting';
  }
  function shieldPaintAllToolbars() {
    document.querySelectorAll('.website-browser').forEach(shieldPaintToolbar);
  }
  function shieldBindWebview(root) {
    const w = root && root.querySelector('webview[data-website]');
    if (!w || w._shieldBound) return;
    w._shieldBound = true;
    let lastHost = shieldHost(w.dataset.website || '');
    const bind = () => {
      try {
        const slot = deckWebSlotOfEl(w);
        const guestId = w.getWebContentsId();
        if (slot >= 0 && guestId && window.deck && window.deck.websiteAdblock) {
          window.deck.websiteAdblock({ action: 'bind-guest', guestId, slot }).catch(() => {});
        }
        shieldPaintToolbar(root);
      } catch (_e) { deckDebugCatch('281-site-shield', _e); }
    };
    const onNav = (e) => {
      try {
        const nextHost = shieldHost((e && e.url) || (w.getURL && w.getURL()) || '');
        const slot = deckWebSlotOfEl(w);
        if (nextHost && lastHost && nextHost !== lastHost && slot >= 0) {
          SHIELD_LOCAL_STATS[slot] = { blockedCount: 0, adsBlocked: 0, trackersBlocked: 0, allowedByList: 0, recent: [] };
          if (window.deck && window.deck.websiteAdblock) window.deck.websiteAdblock({ action: 'clear-stats', slot }).catch(() => {});
        }
        if (nextHost) lastHost = nextHost;
      } catch (_e) { deckDebugCatch('281-site-shield', _e); }
      bind();
    };
    w.addEventListener('did-start-loading', bind);
    w.addEventListener('dom-ready', bind);
    w.addEventListener('did-navigate', onNav);
    w.addEventListener('did-navigate-in-page', onNav);
    shieldPaintToolbar(root);
  }
  function deckShieldRemapSlots(order) {
    try {
      const prevMap = shieldSlotsAll();
      const nextMap = {};
      const prevStats = Object.assign({}, SHIELD_LOCAL_STATS);
      Object.keys(SHIELD_LOCAL_STATS).forEach(k => delete SHIELD_LOCAL_STATS[k]);
      order.forEach((from, to) => {
        if (Object.prototype.hasOwnProperty.call(prevMap, String(from))) nextMap[String(to)] = prevMap[String(from)];
        if (prevStats[from]) SHIELD_LOCAL_STATS[to] = prevStats[from];
      });
      localStorage.setItem(SHIELD_SLOTS_KEY, JSON.stringify(nextMap));
      shieldSyncToMain();
      shieldPaintAllToolbars();
    } catch (_e) { deckDebugCatch('281-site-shield', _e); }
  }
  try {
    const __buildWebShield = deckWebsiteBuild;
    deckWebsiteBuild = function() {
      const root = __buildWebShield.apply(this, arguments);
      setTimeout(() => shieldBindWebview(root), 0);
      return root;
    };
    window.deck?.onWebsiteEvent?.((data) => {
      if (!data || data.action !== 'shield-blocked') return;
      if (Number.isInteger(data.slot) && data.stats) {
        SHIELD_LOCAL_STATS[data.slot] = data.stats;
        shieldPaintAllToolbars();
      }
    });
  } catch (_e) { deckDebugCatch('281-site-shield', _e); }
  async function deckSiteShieldStatus(slot) {
    const idx = Number.isInteger(slot) ? slot : activeSlot;
    if (window.deck && window.deck.websiteAdblock) {
      const r = await window.deck.websiteAdblock({ action: 'status', slot: idx }).catch(() => null);
      if (r && r.ok) {
        SHIELD_LOCAL_STATS[idx] = r.stats || { blockedCount: 0, adsBlocked: 0, trackersBlocked: 0, allowedByList: 0, recent: [] };
        return r;
      }
    }
    return {
      ok: true, enabled: shieldGlobalOn(), slotEnabled: shieldSlotsAll(), allowlist: shieldAllowlist(),
      stats: SHIELD_LOCAL_STATS[idx] || { blockedCount: 0, adsBlocked: 0, trackersBlocked: 0, allowedByList: 0, recent: [] },
      breakage: shieldBreakageList()
    };
  }
  async function deckSiteShieldTestRequest(opts) {
    opts = opts || {};
    if (window.deck && window.deck.websiteAdblock) {
      const r = await window.deck.websiteAdblock({ action: 'test-request', url: opts.url, pageUrl: opts.pageUrl, slot: opts.slot ?? activeSlot, resourceType: opts.resourceType || 'script' });
      if (r && r.ok && r.result && r.result.stats) {
        SHIELD_LOCAL_STATS[opts.slot ?? activeSlot] = r.result.stats;
        shieldPaintAllToolbars();
      }
      return r;
    }
    return { ok: false, error: 'Website shield bridge unavailable.' };
  }
  async function deckSiteShieldReportBreakage(opts) {
    opts = opts || {};
    const slot = Number.isInteger(opts.slot) ? opts.slot : activeSlot;
    const url = opts.url || shieldCurrentUrl(slot);
    const host = shieldHost(opts.host || url);
    let report = null;
    if (window.deck && window.deck.websiteAdblock) {
      const r = await window.deck.websiteAdblock({
        action: 'report-breakage', slot, url, host,
        symptom: opts.symptom || 'layout-or-media', note: opts.note || '', autoAllowlist: !!opts.autoAllowlist
      }).catch(() => null);
      if (r && r.ok && r.report) report = r.report;
    }
    if (!report) {
      report = { id: 'brk-' + Date.now(), ts: Date.now(), slot, url, host, symptom: opts.symptom || 'layout-or-media', note: opts.note || '', blockedCount: (SHIELD_LOCAL_STATS[slot] && SHIELD_LOCAL_STATS[slot].blockedCount) || 0, blockedDomains: [], autoAllowlisted: !!opts.autoAllowlist };
    }
    const list = shieldBreakageList();
    list.unshift(report);
    shieldBreakageSave(list);
    if (opts.autoAllowlist && host) {
      shieldAllowAdd(host);
      const w = screens[slot] && screens[slot].querySelector('webview[data-website]');
      if (w) { try { w.reload(); } catch (_e) { deckDebugCatch('281-site-shield', _e); } }
    }
    shieldPaintAllToolbars();
    return report;
  }
  async function deckSiteShieldOpen(slotIdx) {
    const idx = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const curUrl = shieldCurrentUrl(idx);
    const curHost = shieldHost(curUrl);
    const st = await deckSiteShieldStatus(idx);
    const bd = msModal('siteShieldModal',
      '<h2>Per-Site Ad &amp; Tracker Blocking — Slot ' + (idx + 1) + '</h2>' +
      '<p class="hint">Blocks third-party ad and tracker requests in website slots. Separate from Twitch/YouTube stream-ad audio muting.</p>' +
      '<div class="sb-hybrid-controls">' +
        '<label class="row" style="gap:8px"><input type="checkbox" id="shieldSlotChk"' + (shieldSlotOn(idx) ? ' checked' : '') + '> <b>Block ads &amp; trackers in Slot ' + (idx + 1) + '</b> (per-slot switch)</label>' +
        '<label class="row" style="gap:8px"><input type="checkbox" id="shieldGlobalChk"' + (shieldGlobalOn() ? ' checked' : '') + '> Enable blocking by default on new website slots</label>' +
      '</div>' +
      '<div class="shield-stats">' +
        '<div class="shield-stat"><b id="shieldStatTotal">' + (st.stats?.blockedCount || 0) + '</b><span>Total blocked</span></div>' +
        '<div class="shield-stat"><b id="shieldStatAds">' + (st.stats?.adsBlocked || 0) + '</b><span>Ad requests</span></div>' +
        '<div class="shield-stat"><b id="shieldStatTrackers">' + (st.stats?.trackersBlocked || 0) + '</b><span>Trackers</span></div>' +
      '</div>' +
      '<div class="sb-section-head">Site allowlist</div>' +
      '<div class="row" style="gap:6px;margin-bottom:6px">' +
        '<input type="text" id="shieldAllowInput" placeholder="domain.com (e.g. example.com)" value="' + escHtml(curHost) + '" style="flex:1">' +
        '<button type="button" id="shieldAllowAddBtn">Allowlist site</button>' +
      '</div>' +
      '<div id="shieldAllowList" class="shield-list"></div>' +
      '<div class="sb-section-head">Recent blocked requests (Slot ' + (idx + 1) + ')</div>' +
      '<div id="shieldRecentList" class="shield-list"></div>' +
      '<div class="sb-section-head">Report site breakage</div>' +
      '<div class="sb-channel-box">' +
        '<div class="row" style="gap:6px">' +
          '<select id="shieldBreakSymptom"><option value="media-blocked">Video / audio won’t play</option><option value="login-broken">Sign-in or captcha broken</option><option value="layout-broken">Page layout / buttons missing</option><option value="other">Other site breakage</option></select>' +
          '<input type="text" id="shieldBreakNote" placeholder="Optional note (what broke?)" style="flex:1">' +
        '</div>' +
        '<label class="row" style="gap:6px;font-size:12px"><input type="checkbox" id="shieldBreakAllowChk" checked> Add <b>' + escHtml(curHost || 'current site') + '</b> to allowlist and reload slot</label>' +
        '<div class="row" style="gap:6px"><button type="button" id="shieldBreakSubmit">Record breakage report</button><button type="button" id="shieldBreakCopy">Copy latest report JSON</button></div>' +
        '<div id="shieldBreakList" class="shield-list"></div>' +
      '</div>' +
      '<div class="hint" id="shieldStatusMsg" role="status"></div>' +
      '<div class="actions"><button type="button" class="primary" id="shieldCloseBtn">Done</button></div>', 'ms-modal shield-modal');
    const msg = (t) => { const el = bd.querySelector('#shieldStatusMsg'); if (el) el.textContent = t || ''; };
    const paint = async () => {
      const cur = await deckSiteShieldStatus(idx);
      bd.querySelector('#shieldStatTotal').textContent = String(cur.stats?.blockedCount || 0);
      bd.querySelector('#shieldStatAds').textContent = String(cur.stats?.adsBlocked || 0);
      bd.querySelector('#shieldStatTrackers').textContent = String(cur.stats?.trackersBlocked || 0);
      const allowHost = bd.querySelector('#shieldAllowList');
      const allow = shieldAllowlist();
      allowHost.innerHTML = allow.length
        ? allow.map(h => '<div class="shield-item" data-h="' + escHtml(h) + '"><span>' + escHtml(h) + '</span><button type="button" class="shield-allow-del">Remove</button></div>').join('')
        : '<div class="hint">No sites allowlisted.</div>';
      const hostMatches = (pageH, domain) => !!pageH && !!domain && (pageH === domain || pageH.endsWith('.' + domain));
      allowHost.querySelectorAll('.shield-allow-del').forEach(b => b.addEventListener('click', () => {
        const removedHost = b.closest('.shield-item').dataset.h;
        shieldAllowRemove(removedHost);
        const w = screens[idx] && screens[idx].querySelector('webview[data-website]');
        const liveHost = shieldHost(shieldCurrentUrl(idx)) || curHost;
        if (w && hostMatches(liveHost, removedHost)) { try { w.reload(); } catch (_e) { deckDebugCatch('281-site-shield', _e); } }
        paint();
      }));
      const recHost = bd.querySelector('#shieldRecentList');
      const rec = (cur.stats && cur.stats.recent) || [];
      recHost.innerHTML = rec.length
        ? rec.slice(0, 15).map(r => '<div class="shield-item"><span><b>' + escHtml(r.domain || r.host) + '</b> <small style="color:var(--text-dim)">' + escHtml(r.pageHost || '') + '</small></span><span class="shield-tag">' + escHtml(r.category) + '</span></div>').join('')
        : '<div class="hint">No blocked ad or tracker requests recorded in this slot yet.</div>';
      const brkHost = bd.querySelector('#shieldBreakList');
      const brks = shieldBreakageList();
      brkHost.innerHTML = brks.length
        ? brks.slice(0, 8).map(b => '<div class="shield-item"><span><b>' + escHtml(b.host || b.url || 'site') + '</b> · ' + escHtml(b.symptom) + (b.note ? ' — ' + escHtml(b.note) : '') + '</span><span class="shield-tag">' + (b.blockedDomains ? b.blockedDomains.length : 0) + ' domains</span></div>').join('')
        : '<div class="hint">No breakage reports recorded.</div>';
    };
    bd.querySelector('#shieldSlotChk').addEventListener('change', async (e) => {
      await shieldSetSlot(idx, e.target.checked);
      const w = screens[idx] && screens[idx].querySelector('webview[data-website]');
      if (w) { try { w.reload(); } catch (_e) { deckDebugCatch('281-site-shield', _e); } }
      msg('Slot ' + (idx + 1) + ' ad & tracker blocking ' + (e.target.checked ? 'enabled' : 'disabled') + ' (reloaded).');
    });
    bd.querySelector('#shieldGlobalChk').addEventListener('change', async (e) => {
      await shieldSetGlobal(e.target.checked);
      msg('Default blocking for website slots ' + (e.target.checked ? 'enabled' : 'disabled') + '.');
    });
    bd.querySelector('#shieldAllowAddBtn').addEventListener('click', () => {
      const h = shieldHost(bd.querySelector('#shieldAllowInput').value);
      if (!h) { msg('Enter a valid domain name (e.g. example.com).'); return; }
      shieldAllowAdd(h);
      const w = screens[idx] && screens[idx].querySelector('webview[data-website]');
      const liveHost = shieldHost(shieldCurrentUrl(idx)) || curHost;
      if (w && liveHost && (liveHost === h || liveHost.endsWith('.' + h))) { try { w.reload(); } catch (_e) { deckDebugCatch('281-site-shield', _e); } }
      msg('Added ' + h + ' to the allowlist.');
      paint();
    });
    bd.querySelector('#shieldBreakSubmit').addEventListener('click', async () => {
      const rep = await deckSiteShieldReportBreakage({
        slot: idx, url: curUrl, host: curHost || bd.querySelector('#shieldAllowInput').value,
        symptom: bd.querySelector('#shieldBreakSymptom').value,
        note: bd.querySelector('#shieldBreakNote').value.trim(),
        autoAllowlist: bd.querySelector('#shieldBreakAllowChk').checked
      });
      msg('Breakage report saved (' + rep.id + ')' + (rep.autoAllowlisted ? ' and ' + rep.host + ' allowlisted.' : '.'));
      paint();
    });
    bd.querySelector('#shieldBreakCopy').addEventListener('click', () => {
      const brks = shieldBreakageList();
      if (!brks.length) { msg('No breakage report to copy.'); return; }
      navigator.clipboard?.writeText(JSON.stringify(brks[0], null, 2)).then(() => msg('Copied latest breakage report JSON.')).catch(() => msg('Copy failed.'));
    });
    bd.querySelector('#shieldCloseBtn').addEventListener('click', () => bd.remove());
    paint();
    return bd;
  }

  shieldSyncToMain();
  try {
    deckPaletteExtra.push({
      label: 'Website ad & tracker shield: per-slot switch, allowlist & breakage report…',
      run: () => deckSiteShieldOpen(activeSlot),
      hay: 'adblock tracker shield website slot allowlist breakage report privacy'
    });
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      siteShieldOpen: deckSiteShieldOpen,
      siteShieldStatus: deckSiteShieldStatus,
      siteShieldSetSlot: shieldSetSlot,
      siteShieldSetGlobal: shieldSetGlobal,
      siteShieldSlotOn: shieldSlotOn,
      siteShieldAllowlist: shieldAllowlist,
      siteShieldAllowAdd: shieldAllowAdd,
      siteShieldAllowRemove: shieldAllowRemove,
      siteShieldTestRequest: deckSiteShieldTestRequest,
      siteShieldReportBreakage: deckSiteShieldReportBreakage,
      siteShieldBreakageList: shieldBreakageList,
      siteShieldRemapSlots: deckShieldRemapSlots
    });
  } catch (_e) { deckDebugCatch('281-site-shield', _e); }
