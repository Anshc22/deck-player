  // ═══ System batch: offline-first, battery saver, parity audit,
  // encrypted full backup, privacy dashboard ═══
  // ——— Offline-first: banner, retry on reconnect ———
  function deckOfflineBanner() {
    try {
      if (!navigator.onLine) errorLine.textContent = 'Offline — library, queue and history work; streams retry when you reconnect.';
      return !navigator.onLine;
    } catch (e) { return false; }
  }
  function deckRetryFailed(auto) {
    try {
      let n = 0;
      const cn = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < cn; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        let bad = false;
        try { const st = (typeof wdSt === 'function') ? wdSt(i) : null; bad = !!(st && (st.state === 'blocked' || st.state === 'error')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:18', e); }
        if (!bad) continue;
        try { delete s._fbTried; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:20', e); }
        try { if (typeof renderSlot === 'function') renderSlot(i); n++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:21', e); }
      }
      // The reconnect retry was not asked for: nothing to retry is just "back online".
      errorLine.textContent = n ? 'Retrying ' + n + ' failed slot' + (n === 1 ? '' : 's') + '…' : (auto ? 'Back online.' : 'No failed slots to retry.');
      return n > 0;
    } catch (e) { return false; }
  }
  try {
    window.addEventListener('offline', () => deckOfflineBanner());
    window.addEventListener('online', () => {
      try { errorLine.textContent = 'Back online — retrying failed slots…'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:31', e); }
      setTimeout(() => { try { deckRetryFailed(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:32', e); } }, 1500);
      try { if (typeof refreshLiveBadgesBatched === 'function') refreshLiveBadgesBatched(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:33', e); }
    });
    setTimeout(() => { try { deckOfflineBanner(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:35', e); } }, 2500);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:36', e); }
  // ——— Battery saver: pause inaudible native slots on battery ———
  function deckBattAuto() { try { return localStorage.getItem('deck_batt_auto') !== '0'; } catch (e) { return true; } }
  async function deckBattCheck() {
    try {
      if (!deckBattAuto() || !navigator.getBattery) return false;
      const b = await navigator.getBattery();
      if (b.charging) return false;
      let n = 0;
      const cn = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < cn; i++) {
        if (i === activeSlot) continue;
        let audible = true;
        try { audible = (typeof effectiveMuted === 'function') ? !effectiveMuted(i) : !(slots[i] && slots[i].muted); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:49', e); }
        if (audible) continue;
        const v = screens[i] && (screens[i].querySelector('video') || screens[i].querySelector('audio'));
        if (v && !v.paused) { try { v.pause(); n++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:52', e); } }
      }
      if (n) errorLine.textContent = 'Battery saver: paused ' + n + ' inaudible slot' + (n === 1 ? '' : 's') + ' (on battery).';
      return n > 0;
    } catch (e) { return false; }
  }
  try {
    if (navigator.getBattery) {
      navigator.getBattery().then((b) => {
        try {
          b.addEventListener('chargingchange', () => setTimeout(() => deckBattCheck(), 2000));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:63', e); }
      }).catch(() => {});
      setTimeout(() => deckBattCheck(), 30000);
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:67', e); }
  // ——— Parity audit: menu vs palette coverage ———
  function deckParityAudit() {
    try {
      let mp = null;
      try { mp = (window.__deck25 && typeof window.__deck25.menuParity === 'function') ? window.__deck25.menuParity() : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:72', e); }
      const menuN = (() => { try { return document.querySelectorAll('#moreMenu button[id]').length; } catch (e) { return 0; } })();
      const palN = (() => { try { return (typeof deckPaletteExtra !== 'undefined' ? deckPaletteExtra.length : 0); } catch (e) { return 0; } })();
      const unm = (mp && mp.unmirrored) || [];
      const bd = msModal('parityModal', '<h2>Menu ↔ palette parity</h2><p class="hint">' + menuN + ' menu actions · ' + palN + ' palette commands · ' + ((mp && mp.mirrored) || 0) + ' auto-mirrored.</p>' +
        (unm.length ? '<div class="menu-group-label">Palette-only (' + unm.length + ')</div><div class="ev-list">' + unm.slice(0, 40).map(l => '<div class="tg-row"><b>' + escHtml(String(l).slice(0, 70)) + '</b></div>').join('') + '</div>'
          : '<div class="ms-empty">Full parity — every static command lives in both. ✓</div>') +
        '<div class="actions"><button type="button" class="primary" id="paClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#paClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { return false; }
  }
  // ——— Full encrypted backup: every local key, one file ———
  async function deckBackupKey(password, salt) {
    const enc = new TextEncoder();
    const km = await crypto.subtle.importKey('raw', enc.encode(String(password || '')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function deckBackupExport() {
    try {
      const pw = await askText('Backup password', '', 'Encrypts everything (settings, library, history, notes). Needed to restore.');
      if (!pw) return false;
      const data = buildBackupDump();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deckBackupKey(pw, salt);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
      const b64 = (buf) => {
        const bytes = new Uint8Array(buf); let text = '';
        for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return btoa(text);
      };
      const payload = JSON.stringify({ v: 2, app: 'deck', at: Date.now(), salt: b64(salt), iv: b64(iv), data: b64(ct) });
      const blob = new Blob([payload], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'deck-backup-' + new Date().toISOString().slice(0, 10) + '.deckbak';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:111', e); } }, 4000);
      errorLine.textContent = 'Backup saved (' + Object.keys(data.local).length + ' keys, encrypted).';
      return true;
    } catch (e) { try { errorLine.textContent = 'Backup failed: ' + String((e && e.message) || e).slice(0, 100); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('156-system:114', e2); } return false; }
  }
  async function deckBackupImport() {
    try {
      const picked = await new Promise((res) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.deckbak,.json,application/json';
        inp.onchange = () => res(inp.files && inp.files[0]);
        inp.oncancel = () => res(null);
        inp.click();
      });
      if (!picked) return false;
      const payload = JSON.parse(await picked.text());
      if (!payload || payload.app !== 'deck' || ![1, 2].includes(payload.v) || typeof payload.data !== 'string' || !payload.salt || !payload.iv) { errorLine.textContent = 'Not an encrypted Deck backup file.'; return false; }
      const pw = await askText('Backup password', '', 'Password used when this backup was saved.');
      if (!pw) return false;
      const b64d = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
      const key = await deckBackupKey(pw, b64d(payload.salt));
      let pt = null;
      try {
        pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(payload.iv) }, key, b64d(payload.data));
      } catch (e) { errorLine.textContent = 'Wrong password or corrupted backup.'; return false; }
      const plain = JSON.parse(new TextDecoder().decode(pt));
      // v1 encrypted only localStorage; v2 also contains desktop settings.
      if (!plain || typeof plain !== 'object' || Array.isArray(plain)) throw new Error('Invalid backup contents');
      const data = payload.v === 1 ? { local: Object.fromEntries(Object.entries(plain).filter(([k]) => k.startsWith('deck_'))) } : plain;
      const ok = await deckConfirm('Restore backup?', 'Restore saved library and settings, then reload Deck. Existing entries with matching keys will be replaced.', 'Restore');
      if (!ok) return false;
      const restored = await applyBackupDump(data);
      if (!restored.ok) errorLine.textContent = 'Import failed: ' + restored.error;
      return restored.ok;
    } catch (e) { try { errorLine.textContent = 'Import failed: ' + String((e && e.message) || e).slice(0, 100); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('156-system:146', e2); } return false; }
  }
  // ——— Privacy dashboard: counted traffic + kill switches ———
  const PRIV_PROVIDERS = [
    { id: 'google', label: 'Google (Translate, favicons)', hosts: ['translate.googleapis.com', 'www.google.com'] },
    { id: 'youtube', label: 'YouTube APIs', hosts: ['youtube.com', 'youtu.be', 'youtubei.googleapis.com', 'googlevideo.com', 'ytimg.com'] },
    { id: 'twitch', label: 'Twitch', hosts: ['twitch.tv', 'ttvnw.net'] },
    { id: 'spotify', label: 'Spotify', hosts: ['spotify.com'] },
    { id: 'kick', label: 'Kick', hosts: ['kick.com'] },
    { id: 'rumble', label: 'Rumble', hosts: ['rumble.com'] },
    { id: 'ai', label: 'AI provider (your endpoint)', hosts: [] },
    { id: 'other', label: 'Everything else', hosts: [] }
  ];
  const PRIV_N = {};
  function deckPrivOff() { try { return JSON.parse(localStorage.getItem('deck_privacy_off') || '{}') || {}; } catch (e) { return {}; } }
  function deckPrivProv(host, url) {
    try {
      host = String(host || '').toLowerCase();
      if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]') return 'local';
      if (typeof aiBase === 'function') { try { const b = new URL(aiBase()).hostname.toLowerCase(); if (host === b || host.endsWith('.' + b)) return 'ai'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:165', e); } }
      for (const p of PRIV_PROVIDERS) {
        if ((p.hosts || []).some(h => host === h || host.endsWith('.' + h))) return p.id;
      }
      return 'other';
    } catch (e) { return 'other'; }
  }
  function deckPrivCount(host) {
    try {
      const p = deckPrivProv(host);
      PRIV_N[p] = PRIV_N[p] || { n: 0, at: 0 };
      PRIV_N[p].n++;
      PRIV_N[p].at = Date.now();
      return p;
    } catch (e) { return 'other'; }
  }
  function deckPrivBlocked(prov) {
    try { return prov !== 'local' && !!deckPrivOff()[prov]; } catch (e) { return false; }
  }
  function deckPrivUrlStr(a) {
    if (typeof a === 'string') return a;
    if (typeof URL !== 'undefined' && a instanceof URL) return a.href;
    return (a && typeof a === 'object' && typeof a.url === 'string') ? a.url : '';
  }
  function deckPrivHostOf(a) {
    try {
      const u = deckPrivUrlStr(a);
      if (!u) return '';
      if (/^(blob|data|file):/i.test(u)) return '';
      return new URL(u, location.href).hostname;
    } catch (e) { return ''; }
  }
  try {
    if (typeof window.fetch === 'function' && !window.fetch._deckPriv) {
      const __fetch = window.fetch.bind(window);
      const wrapped = function(...a) {
        let uStr = '';
        try {
          uStr = deckPrivUrlStr(a[0]);
          const h = deckPrivHostOf(a[0]);
          if (h) {
            const p = deckPrivCount(h);
            if (deckPrivBlocked(p)) return Promise.reject(new Error('Blocked by privacy switch (' + p + ')'));
          }
          // Attach a default 25 s timeout signal to external non-streaming HTTP(S)
          // fetches that didn't supply their own AbortSignal.
          const init = a[1];
          const isReq = typeof Request !== 'undefined' && a[0] instanceof Request;
          const initHasSignal = !!((init && init.signal) || (isReq && a[0].signal));
          const isLocal = h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
          const hdrs = init && init.headers;
          let isSse = false;
          try {
            const accept = hdrs && (typeof hdrs.get === 'function' ? hdrs.get('accept') : (hdrs.Accept || hdrs.accept));
            if (/text\/event-stream|application\/x-ndjson/i.test(String(accept || ''))) isSse = true;
            if (typeof (init && init.body) === 'string' && /"stream"\s*:\s*true/i.test(init.body)) isSse = true;
            if (typeof ReadableStream !== 'undefined' && init && init.body instanceof ReadableStream) isSse = true;
          } catch (_e) { deckDebugCatch('156-system', _e); }
          if (!initHasSignal && !isSse && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' &&
              /^https?:\/\//i.test(uStr) && !isLocal &&
              !/(\.(m3u8|mpd|ts|m4s|mp4|webm|mkv|mp3|m4a|ogg|flac|mov)(\?|$)|\/videoplayback\b|\/events\b|stream=true)/i.test(uStr)) {
            a[1] = Object.assign({}, init || {}, { signal: AbortSignal.timeout(25000) });
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:202', e); }
        return __fetch(...a);
      };
      wrapped._deckPriv = true;
      wrapped._deckTimeout = 25000;
      try { window.fetch = wrapped; } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:206', e); }
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:208', e); }
  function deckPrivacyOpen() {
    try {
      const off = deckPrivOff();
      const rows = PRIV_PROVIDERS.map((p) => {
        const s = PRIV_N[p.id] || { n: 0, at: 0 };
        return '<div class="tg-row" data-p="' + p.id + '"><b>' + escHtml(p.label) + '</b><em>' + s.n + ' calls' + (s.at ? ' · ' + deckTime(new Date(s.at)) : '') + '</em><span class="tg-sp"></span>' +
          '<button type="button" data-k="1">' + (off[p.id] ? 'Unblock' : 'Block') + '</button></div>';
      }).join('');
      const bd = msModal('privModal', '<h2>Privacy</h2><p class="hint">Renderer-initiated traffic since launch (main-process calls are not counted). Blocking breaks the feature that needs it.</p>' +
        '<div class="ev-list">' + rows + '</div>' +
        '<div class="actions"><button type="button" class="primary" id="privClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#privClose').addEventListener('click', () => bd.remove());
      bd.querySelectorAll('.tg-row[data-p]').forEach((row) => {
        row.querySelector('button').addEventListener('click', () => {
          try {
            const id = row.dataset.p;
            const m = deckPrivOff();
            if (m[id]) delete m[id]; else m[id] = 1;
            localStorage.setItem('deck_privacy_off', JSON.stringify(m));
            row.querySelector('button').textContent = m[id] ? 'Unblock' : 'Block';
            row.querySelector('em').textContent = ((PRIV_N[id] || {}).n || 0) + ' calls' + (m[id] ? ' · BLOCKED' : '');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:230', e); }
        });
      });
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Retry failed slots', run: () => deckRetryFailed(), icon: 'refresh', hay: 'retry failed slots offline reconnect error' },
      { label: 'Battery saver: pause inaudible now', run: () => deckBattCheck(), icon: 'zap', hay: 'battery saver pause inaudible power' },
      { label: 'Battery saver auto: on / off', run: () => { try { const on = !deckBattAuto(); localStorage.setItem('deck_batt_auto', on ? '1' : '0'); errorLine.textContent = 'Battery auto-saver ' + (on ? 'on.' : 'off.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:240', e); } }, icon: 'zap', hay: 'battery saver auto power' },
      { label: 'Parity audit: menu vs palette…', run: () => deckParityAudit(), icon: 'text', hay: 'parity audit menu palette coverage' },
      { label: 'Backup everything (encrypted)…', run: () => deckBackupExport(), icon: 'save', hay: 'backup export encrypted settings library' },
      { label: 'Restore from backup…', run: () => deckBackupImport(), icon: 'upload', hay: 'restore import backup settings' },
      { label: 'Privacy dashboard…', run: () => deckPrivacyOpen(), icon: 'shield', hay: 'privacy tracking calls block api' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:246', e); }
  try {
    Object.assign(window.__deck25, {
      retryFailed: () => deckRetryFailed(), battCheck: () => deckBattCheck(), parityAudit: () => deckParityAudit(),
      backupExport: () => deckBackupExport(), backupImport: () => deckBackupImport(), privacy: () => deckPrivacyOpen()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('156-system:252', e); }
