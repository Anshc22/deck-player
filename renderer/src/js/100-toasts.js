  // === Toasts: status messages pop top-right instead of sitting inline ===
  // A MutationObserver watches #errorLine (the single status channel every
  // feature already writes to): settled text becomes a toast that slides in
  // from the top right, lingers, and fades out. Rapid progress updates
  // collapse into the final message (700ms settle). errorLine itself is
  // visually hidden (CSS), so users only ever see the toast — but its
  // textContent is untouched, so anything reading it (PALETTE, QA, tests,
  // diagnostics) keeps working.
  // deckToast(text, kind) posts directly. Kinds: info | ok | err.
  const TOAST_MAX = 4, TOAST_MS = 4600, TOAST_SETTLE = 700;
  // User-set toast duration (Settings → Notifications), seconds. Doubles as
  // the parser for the settings field: deckToastSecs(raw?) returns clamped
  // seconds, defaulting to the current saved value (or 5).
  function deckToastSecs(raw) {
    try {
      let v = raw !== undefined ? Number(raw) : Number(appSettings && appSettings.notifToastSecs);
      if (!isFinite(v)) v = 5;
      return Math.min(60, Math.max(1, Math.round(v)));
    } catch (e) { return 5; }
  }
  function deckPopupSecs(raw) {
    try {
      let v = raw !== undefined ? Number(raw) : Number(appSettings && appSettings.notifPopupSecs);
      if (!isFinite(v)) v = 10;
      return Math.min(120, Math.max(1, Math.round(v)));
    } catch (e) { return 10; }
  }
  function deckToastMs() { return deckToastSecs() * 1000; }
  var deckToastPointerCheck = null;
  // Channel alerts use channel metadata, never the current broadcast title
  // or a raw link. Slot parses retain the channel behind YouTube watch URLs.
  function deckChannelNoticeIdentity(url, item) {
    let p = {}, vi = {}, fav = null, prev = null, name = '', avatar = null, platform = '', channelUrl = '';
    try { p = (item && item.parsed) || deckSlotParsed(url) || parseUrl(url) || {}; } catch (e) {
      try { p = parseUrl(url) || {}; } catch (err) { if (typeof deckWarn === 'function') deckWarn('100-toasts:35', err); }
    }
    try { vi = deckVinfoGet(url) || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:37', e); }
    try { fav = deckFindFavorite(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:38', e); }
    try { prev = deckChanPrevSync(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:39', e); }
    try { platform = deckPlatOf(url) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:40', e); }
    const clean = value => {
      let t = String(value || '').replace(/\s+/g, ' ').trim();
      for (let i = 0; i < 3; i++) t = t.replace(/^(LIVE|Upcoming|YouTube|Twitch|Kick)\s*\u00b7\s*/i, '').trim();
      if (!t || /^(?:https?:\/\/|www\.|(?:m\.)?(?:youtube\.com|youtu\.be|twitch\.tv|kick\.com)\/)/i.test(t) ||
          /^UC[A-Za-z0-9_-]{16,}$/.test(t) || t === p.id || t === p.channelId) return '';
      return t.slice(0, 120);
    };
    try {
      if (platform === 'youtube') {
        const id = vi.channelId || p.channelId;
        if (id) channelUrl = 'https://www.youtube.com/channel/' + id;
        else if (p.handle || p.legacy) channelUrl = 'https://www.youtube.com/@' + (p.handle || p.legacy);
      }
      const key = deckChanKey(channelUrl || url);
      name = clean(deckChanNames[key]);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:56', e); }
    if (!name) name = clean(vi.channel) || clean(prev && prev.name);
    // A favorite video label names the broadcast, not its author.
    try {
      const fp = fav && parseUrl(fav.url);
      if (!name && fp && fp.kind !== 'youtube') name = clean(fav.label);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:62', e); }
    try { if (!name) name = clean(deckChanNameFor(url, p)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:63', e); }
    if (!name) name = clean(p.channel) || clean(p.handle ? '@' + p.handle : p.legacy);
    if (!name) name = ({ youtube: 'YouTube channel', twitch: 'Twitch channel', kick: 'Kick channel' })[platform] || 'Channel';
    try { avatar = (item && item.avatar) || avatarCacheGet(url) || (channelUrl && avatarCacheGet(channelUrl)) || (prev && prev.avatar) || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:66', e); }
    try {
      if (!avatar) {
        const key = platform === 'youtube' ? 'yt:' + (vi.channelId || p.channelId || '') : platform + ':' + String(p.channel || '').toLowerCase();
        avatar = avatarCacheRead(key);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:72', e); }
    return { name, avatar, platform, url, channelUrl: channelUrl || url, channelName: name };
  }
  // Media toasts (a queue removal) show the item itself: the channel portrait
  // with its platform badge plus the video's own artwork. A channel URL gets no
  // second copy of its portrait as a thumbnail.
  const DECK_TOAST_CHANNEL_KINDS = { twitch: 1, kick: 1, 'youtube-channel': 1, 'rumble-channel': 1, trovo: 1, facebook: 1 };
  function deckToastMediaIdentity(url, item) {
    const identity = deckChannelNoticeIdentity(url, item);
    let kind = '';
    try { kind = (parseUrl(String(url || '')) || {}).kind || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:media-kind', e); }
    let thumb = '';
    if (!DECK_TOAST_CHANNEL_KINDS[kind]) {
      try { thumb = String((item && item.thumb) || '').trim(); } catch (e) { thumb = ''; }
      if (!thumb) {
        try { if (typeof deckTipThumb === 'function') thumb = deckTipThumb(url) || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:media-thumb', e); }
      }
    }
    identity.thumb = thumb;
    return identity;
  }
  function deckChannelNotice(url, item, message) {
    const identity = deckChannelNoticeIdentity(url, item);
    const text = typeof message === 'function' ? message(identity.name) : String(message || '');
    try { errorLine.textContent = text; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:78', e); }
    // Keep the diagnostic status text, but don't mirror a rich notice again
    // after 700 ms (or drop earlier notices when several streams end at once).
    if (deckToast(text, 'info', identity)) {
      try { errorLine._deckToastShown = text; } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:82', e); }
    }
    return identity;
  }
  function toastPaintIdentity(el, opts) {
    try {
      opts = opts || {};
      const validAvatar = value => /^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i.test(String(value || ''));
      const validThumb = value => /^(https?:\/\/|data:image\/|blob:|file:\/\/)/i.test(String(value || ''));
      const anchor = () => el.querySelector('.toast-tx');
      const placeholder = () => {
        const ph = document.createElement('span');
        ph.className = 'toast-av toast-av-ph';
        ph.setAttribute('aria-hidden', 'true');
        ph.textContent = Array.from(String(opts.channelName || 'Channel').replace(/^@/, ''))[0].toUpperCase();
        return ph;
      };
      // The video's own artwork leads the toast; it appears when the cached
      // thumbnail is known and is filled in later when it is not.
      const paintThumb = thumb => {
        if (!validThumb(thumb) || !el.isConnected || el.classList.contains('out')) return;
        let img = el.querySelector(':scope > img.toast-thumb');
        if (!img) {
          img = document.createElement('img');
          img.className = 'toast-thumb';
          img.alt = '';
          img.decoding = 'async';
          img.addEventListener('error', () => { if (img.isConnected) img.remove(); }, { once: true });
          el.insertBefore(img, el.firstChild);
        }
        if (img.getAttribute('src') !== thumb) img.src = thumb;
        toastBoxFit();
      };
      const paintAvatar = avatar => {
        if (!el.isConnected || el.classList.contains('out')) return;
        const old = el.querySelector('.toast-av');
        if (old && old.tagName === 'IMG' && !validAvatar(avatar)) return;
        if (old && old.tagName === 'IMG' && old.getAttribute('src') === avatar) return;
        let av;
        if (validAvatar(avatar)) {
          av = document.createElement('img'); av.className = 'toast-av'; av.alt = ''; av.src = avatar;
          av.addEventListener('error', () => { if (av.isConnected) av.replaceWith(placeholder()); }, { once: true });
        } else if (opts.channelName) av = placeholder();
        if (av) { if (old) old.replaceWith(av); else el.insertBefore(av, anchor()); }
      };
      // Portrait + platform badge is one mark (the app-wide dk-avp combo), so
      // a badged toast never also carries a separate platform icon.
      const paintCombo = () => {
        if (!opts.platform || typeof deckPlatSvg !== 'function') return;
        const av = el.querySelector('.toast-av');
        if (!av) return;
        let combo = el.querySelector('.toast-id');
        if (!combo) {
          combo = document.createElement('span');
          combo.className = 'toast-id dk-avp';
          combo.setAttribute('aria-hidden', 'true');
          el.insertBefore(combo, av);
          combo.appendChild(av);
        }
        if (!combo.querySelector('svg.dk-plat-badge')) {
          const html = deckPlatSvg(opts.platform, 'dk-plat-badge');
          if (html) {
            const wrap = document.createElement('span');
            wrap.innerHTML = html;
            if (wrap.firstChild) combo.appendChild(wrap.firstChild);
          }
        }
        const solo = Array.from(el.children).find(node => node.classList && node.classList.contains('toast-plat'));
        if (solo) solo.remove();
      };
      if (opts.thumb !== undefined) paintThumb(opts.thumb);
      if (opts.avatar || opts.channelName) paintAvatar(opts.avatar);
      paintCombo();
      if (opts.platform && !el.querySelector('.toast-id') && !el.querySelector('.toast-plat') && typeof deckPlatSvg === 'function') {
        const svg = deckPlatSvg(opts.platform, 'toast-plat');
        if (svg) {
          const mark = document.createElement('span'); mark.className = 'toast-plat'; mark.setAttribute('aria-hidden', 'true'); mark.innerHTML = svg;
          el.insertBefore(mark, anchor());
        }
      }
      // Resolve a cold avatar without delaying the alert. Never bring a
      // dismissed toast back, and keep richer metadata on plain duplicates.
      if (opts.channelName && opts.url && !validAvatar(opts.avatar) && !el._toastAvatarRequest && typeof deckAvatarResolve === 'function') {
        el._toastAvatarRequest = opts.url;
        Promise.resolve(deckAvatarResolve(opts.url)).then(avatar => {
          if (!validAvatar(avatar) || !el.isConnected || el.classList.contains('out') || el._toastAvatarRequest !== opts.url) return;
          if (el.querySelector('img.toast-av')) return;
          try { avatarCacheSet(opts.url, avatar); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:123', e); }
          paintAvatar(avatar);
          paintCombo();
        }).catch(() => {});
      }
      // Same for the artwork: the toast never waits on a provider read.
      if (opts.thumb !== undefined && opts.url && !validThumb(opts.thumb) && !el._toastThumbRequest && typeof deckMediaTipFetch === 'function') {
        el._toastThumbRequest = opts.url;
        Promise.resolve(deckMediaTipFetch(opts.url)).then(() => {
          if (!el.isConnected || el.classList.contains('out') || el._toastThumbRequest !== opts.url) return;
          let thumb = '';
          try { thumb = (typeof deckTipThumb === 'function' && deckTipThumb(opts.url)) || (typeof deckVinfoGet === 'function' && (deckVinfoGet(opts.url) || {}).thumb) || ''; } catch (e) { thumb = ''; }
          if (thumb) paintThumb(thumb);
        }).catch(() => {});
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:127', e); }
  }
  function toastKindOf(text) {
    const t = String(text || '');
    if (/fail|error|blocked|denied|can\u0027t|couldn\u0027t|unable|invalid|expired|crash|refused|went wrong|not (found|playable|available)|no (transcript|captions|results|match)|\b(?:came back|is|was|returned) empty\b/i.test(t)) return 'err';
    if (/^(saved|done|complete|restored|updated|applied|pinned|queued|works|\u2713|on|off)\b|saved\.|copied|restored\.|success|works \u2014/i.test(t)) return 'ok';
    return 'info';
  }
  function toastBox() {
    let box = document.getElementById('deckToasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'deckToasts';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    return box;
  }
  // A toast that carries artwork needs the extra width; the stack goes back to
  // its text width once the last one leaves.
  function toastBoxFit() {
    try {
      const box = document.getElementById('deckToasts');
      if (!box) return;
      box.classList.toggle('art', !!box.querySelector('.deck-toast:not(.out) > .toast-thumb'));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:boxfit', e); }
  }
  // A rich result can own the legacy status written by that same operation.
  // Consume only its matching success text; unrelated failures still announce.
  let toastOwnedStatuses = [];
  function toastOwnStatus(match) {
    if (typeof match !== 'function') return;
    const now = Date.now();
    toastOwnedStatuses = toastOwnedStatuses.filter(x => x.until > now).slice(-15);
    toastOwnedStatuses.push({match,until:now + 2500});
  }
  function toastTakeOwnedStatus(text) {
    const now = Date.now();
    toastOwnedStatuses = toastOwnedStatuses.filter(x => x.until > now);
    for (let i = toastOwnedStatuses.length - 1; i >= 0; i--) {
      if (toastOwnedStatuses[i].match(text)) { toastOwnedStatuses.splice(i,1); return true; }
    }
    return false;
  }
  function toastSchedule(el,ms) {
    clearTimeout(el._toastT);
    if (el._toastAction && (el.matches(':hover') || el.contains(document.activeElement))) return;
    el._toastT=setTimeout(() => dismissToast(el),ms);
  }
  function toastSetAction(el, action) {
    if (!action || !action.label || typeof action.run !== 'function') return;
    el._toastAction = action;
    let b = el.querySelector('.toast-act');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act';
      b.addEventListener('click',ev => { ev.stopPropagation(); const run = el._toastAction?.run; dismissToast(el); try { run?.(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('toast.action',e); } });
      const dismissBtn = el.querySelector('.toast-x');
      if (dismissBtn) el.insertBefore(b, dismissBtn);
      else el.appendChild(b);
      el.classList.add('has-act');
      el.addEventListener('mouseenter',() => clearTimeout(el._toastT));
      el.addEventListener('mouseleave',() => toastSchedule(el,2500));
      el.addEventListener('focusin',() => clearTimeout(el._toastT));
      el.addEventListener('focusout',e => { if (!el.contains(e.relatedTarget)) requestAnimationFrame(() => toastSchedule(el,2500)); });
    }
    b.textContent = action.label;
  }
  // deckToast(text, kind, opts): kinds info | ok | err. opts { avatar, platform, thumb, url, channelName, group }
  // renders the channel portrait + platform badge beside the text, plus the
  // video's own artwork when opts.thumb is supplied (media notices).
  // opts.action { label, run } adds a button (dead-end messages get theirs
  // from deckDeadEndAction); such toasts stay clickable, stay visible under
  // the pointer and wait while hovered.
  function deckToast(text, kind, opts) {
    try {
      text = String(text || '').trim();
      if (!text) return false;
      opts = (opts && typeof opts === 'object') ? opts : {};
      if (!opts.action && typeof deckDeadEndAction === 'function') { try { opts.action = deckDeadEndAction(text); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:156', e); } }
      const box = toastBox();
      // Refresh the duplicate instead of stacking it.
      let channelKey = '';
      try { if (opts.channelName && opts.url) channelKey = deckCanonUrl(opts.url); } catch (e) { channelKey = opts.url || ''; }
      const group = typeof opts.group === 'string' ? opts.group : '';
      const dup = Array.from(box.children).find(el => !el.classList.contains('out') && (group ? el._toastGroup === group :
        !el._toastGroup && el._toastText === text && (!channelKey || !el._toastChannelKey || el._toastChannelKey === channelKey) &&
        (!opts.action || !el._toastAction || opts.action.label !== 'Undo' || opts.action.run === el._toastAction.run)));
      if (dup) {
        try { clearTimeout(dup._toastT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:163', e); }
        dup.classList.remove('out');
        if (channelKey) dup._toastChannelKey = channelKey;
        toastPaintIdentity(dup, opts);
        toastBoxFit();
        const upgrade = !!opts.action && !dup._toastAction;
        dup._toastRepeats = group || upgrade ? 1 : (dup._toastRepeats || 1) + 1;
        dup._toastText = text;
        dup.querySelector('.toast-tx').textContent = text + (dup._toastRepeats > 1 ? ' ×' + dup._toastRepeats : '');
        dup.classList.remove('info','ok','err'); dup.classList.add(kind || toastKindOf(text));
        toastSetAction(dup,opts.action); toastOwnStatus(opts.statusMatch || (!opts.fromStatus ? t => t === text : null));
        toastSchedule(dup,dup._toastAction ? deckToastMs() * 2 + 1000 : deckToastMs());
        return true;
      }
      while (box.children.length >= TOAST_MAX) box.firstChild.remove();
      const el = document.createElement('div');
      el.className = 'deck-toast ' + (kind || toastKindOf(text));
      el._toastText = text;
      el._toastChannelKey = channelKey;
      el._toastGroup = group;
      if (group) el.dataset.toastGroup = group;
      el.innerHTML = '<span class="toast-tx"></span><button type="button" class="toast-x" tabindex="-1" aria-label="Dismiss notification" title="Dismiss">×</button>';
      el.querySelector('.toast-tx').textContent = text;
      el.querySelector('.toast-x').addEventListener('click', (ev) => { ev.stopPropagation(); dismissToast(el); });
      toastSetAction(el,opts.action); toastOwnStatus(opts.statusMatch || (!opts.fromStatus ? t => t === text : null));
      box.appendChild(el);
      toastPaintIdentity(el, opts);
      toastBoxFit();
      // Two frames so the transition runs.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        try { el.classList.add('in'); if (deckToastPointerCheck) deckToastPointerCheck(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:193', e); }
      }));
      toastSchedule(el,el._toastAction ? deckToastMs() * 2 + 1000 : el.classList.contains('err') ? deckToastMs() + 2400 : deckToastMs());
      return true;
    } catch (e) { return false; }
  }
  function dismissToast(el) {
    try {
      if (!el || !el.isConnected) return;
      try { clearTimeout(el._toastT); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:202', e); }
      el.classList.add('out');
      toastBoxFit();
      setTimeout(() => { try { el.remove(); toastBoxFit(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:204', e); } }, 350);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:205', e); }
  }
  let toastTimer = 0;
  function toastWatch() {
    try {
      const el = document.getElementById('errorLine');
      if (!el) return;
      // The visible notification is the single announcement channel; direct
      // toasts and mirrored status messages must both reach screen readers.
      el.removeAttribute('role');
      el.setAttribute('aria-live', 'off');
      const flush = () => {
        try {
          const t = (el.textContent || '').trim();
          if (toastTakeOwnedStatus(t)) return;
          if (!t || el._deckToastShown === t) return;
          deckToast(t,undefined,{fromStatus:true});
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:221', e); }
      };
      new MutationObserver(() => {
        try {
          const t = (el.textContent || '').trim();
          clearTimeout(toastTimer);
          if (toastTakeOwnedStatus(t)) return;
          if (!t) return;
          toastTimer = setTimeout(() => {
            const now = (el.textContent || '').trim();
            if (!now || el._deckToastShown === now) return;
            deckToast(now,undefined,{fromStatus:true});
          }, TOAST_SETTLE);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:233', e); }
      }).observe(el, { childList: true, characterData: true, subtree: true });
      flush();   // boot messages written before the watcher started (e.g. safe-mode notice)
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:236', e); }
  }
  setTimeout(toastWatch, 1500);
  // Toasts never block what is under them: they are click-through and fade
  // out while the pointer is over the stack (bottom-right, see css/26).
  (function() {
    let raf = 0, lx = -1, ly = -1;
    const check = () => {
      raf = 0;
      try {
        const box = document.getElementById('deckToasts');
        if (!box) return;
        if (!box.firstChild) { box.classList.remove('ghost'); return; }
        const r = box.getBoundingClientRect();
        const near = lx >= r.left && lx <= r.right && ly >= r.top && ly <= r.bottom;
        box.classList.toggle('ghost', near);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:252', e); }
    };
    deckToastPointerCheck = check;
    document.addEventListener('mousemove', (e) => { lx = e.clientX; ly = e.clientY; if (!raf) raf = requestAnimationFrame(check); }, { passive: true });
    document.addEventListener('mouseleave', () => { lx = ly = -1; if (!raf) raf = requestAnimationFrame(check); });
  })();
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Notifications: test toast', run: () => deckToast('Deck notifications slide in here — they fade away when your pointer comes near.'), hay: 'toast notification test preview' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:263', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      toast: (t, k, o) => deckToast(t, k, o),
      toastKind: (t) => toastKindOf(t),
      channelNoticeIdentity: (url, item) => deckChannelNoticeIdentity(url, item),
      toastMediaIdentity: (url, item) => deckToastMediaIdentity(url, item),
      channelNotice: (url, item, prefix) => deckChannelNotice(url, item, name => (prefix || 'Went offline: ') + name + '.'),
      refreshLoadedLive: () => deckRefreshLoadedLive()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('100-toasts:273', e); }
