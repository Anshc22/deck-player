  // ═══ Chat pro ═══
  //   • Merged timeline: platform colour bars, filters (Twitch / YouTube / Kick / mentions)
  //   • Mentions & keywords v2: regex rules, per-favorite scope, TTS read-out, toast, ping
  //   • Room state in the chat header: slow / followers-only / subs-only / emote-only / r9k
  //   • Emote wall + autocomplete with a big preview (Twitch, BTTV, FFZ, 7TV — global + channel)
  //   • Day-logs of the live chats, searchable day view
  const CP = { mode: 'all', room: {}, rules: null, tts: { q: 0 }, logq: [], lastFlush: 0, logCount: 0 };
  const cpGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const cpPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} };
  CP.mode = cpGet('deck_tl_mode', 'all');
  const PLAT_COLOR = { twitch: '#9147ff', youtube: '#ff3d3d', kick: '#53fc18' };
  const cpPlatOfSlot = (i) => { try { return slots[i] ? deckPlatOf(slots[i].url) : ''; } catch (e) { return ''; } };

  // ——— Mentions & keywords v2 ———
  const MN_KEY = 'deck_mentions_v1';
  function mnLoad() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(MN_KEY) || '{}') || {}; } catch (e) {}
    return Object.assign({ names: [], rules: [], tts: { voice: '', rate: 1, max: 140, speakNames: true } }, o);
  }
  function mnSave(o) { try { localStorage.setItem(MN_KEY, JSON.stringify(o)); } catch (e) {} CP.rules = null; }
  function mnCompiled() {
    if (CP.rules) return CP.rules;
    const o = mnLoad();
    const rules = [];
    (o.names || []).map(s => String(s).trim()).filter(Boolean).forEach((n) => {
      try { rules.push({ label: '@' + n, re: new RegExp('(^|[^A-Za-z0-9_])@?' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'i'), name: true, scope: 'all', toast: true, tts: false, ping: true }); } catch (e) {}
    });
    (o.rules || []).forEach((r) => {
      if (!r || !r.pat || r.off) return;
      try {
        const re = r.regex ? new RegExp(r.pat, 'i') : new RegExp(r.pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        rules.push({ label: r.label || r.pat, re, scope: r.scope || 'all', toast: r.toast !== false, tts: !!r.tts, ping: r.ping !== false, id: r.id });
      } catch (e) {}
    });
    CP.rules = rules;
    return rules;
  }
  function cpScopeKey(url) {
    try {
      const c = deckChannelOf(url);
      if (!c || !c.channel) return null;
      return c.platform + ':' + String(c.channel).toLowerCase().replace(/^@/, '');
    } catch (e) { return null; }
  }
  function mnMatch(m, slotIdx) {
    const rules = mnCompiled();
    if (!rules.length) return null;
    const text = String(m.text || '').replace(/[⁣⁣][A-Z]{2}[^⁣⁣]*[⁣⁣]/g, '');
    const skey = (slotIdx != null && slots[slotIdx]) ? cpScopeKey(slots[slotIdx].url) : null;
    for (const r of rules) {
      if (r.scope !== 'all' && r.scope !== skey) continue;
      if (r.name && m.user && String(m.user).toLowerCase() === r.label.slice(1).toLowerCase()) continue;   // your own messages
      if (r.re.test(text) || (!r.name && r.re.test(String(m.user || '')))) return r;
    }
    return null;
  }
  const __hlMn = deckMsgHighlight;
  deckMsgHighlight = function(m, f) {
    const w = __hlMn.apply(this, arguments);
    if (w) return w;
    try { const r = mnMatch(m, m._i); if (r) { m._mr = r; return r.label; } } catch (e) {}
    return null;
  };
  function cpSpeakText(m) {
    let t = String(m.text || '').replace(/[⁣][A-Z]{2}[^⁣]*⁣/g, ' ').replace(/https?:\/\/\S+/g, ' link ').replace(/\s+/g, ' ').trim();
    const o = mnLoad();
    t = t.slice(0, Math.max(30, Math.min(400, o.tts.max || 140)));
    return (o.tts.speakNames !== false ? String(m.user || 'someone') + ' says ' : '') + t;
  }
  function cpSpeak(text, force) {
    try {
      if (!window.speechSynthesis) return false;
      const o = mnLoad();
      if (speechSynthesis.speaking && speechSynthesis.pending && CP.tts.q > 3 && !force) return false;
      const u = new SpeechSynthesisUtterance(text);
      u.rate = Math.max(0.5, Math.min(2.5, +o.tts.rate || 1));
      if (o.tts.voice) { const v = speechSynthesis.getVoices().find(x => x.name === o.tts.voice); if (v) u.voice = v; }
      CP.tts.q++;
      u.onend = u.onerror = () => { CP.tts.q = Math.max(0, CP.tts.q - 1); };
      speechSynthesis.speak(u);
      CP.tts.last = text;
      return true;
    } catch (e) { return false; }
  }
  const __notifyMn = deckMaybeNotifyHighlight;
  deckMaybeNotifyHighlight = function(m, slotIdx, word) {
    const r = m && m._mr;
    if (!r || !word || r.label !== word) return __notifyMn.apply(this, arguments);
    try {
      const key = 'mn|' + word + '|' + (m.id || (m.user + ':' + String(m.text || '').slice(0, 40)));
      if (deckHiNotified[key]) return;
      deckHiNotified[key] = Date.now();
      const where = slotIdx != null && slots[slotIdx] ? ' · S' + (slotIdx + 1) + ' ' + String(slots[slotIdx].label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 24) : '';
      if (r.toast && typeof deckNotify === 'function') deckNotify({ title: (r.name ? 'Mention' : 'Chat: ' + word) + where, body: (m.user || '?') + ': ' + String(m.text || '').replace(/[⁣][A-Z]{2}[^⁣]*⁣/g, ' ').slice(0, 140), url: null });
      if (r.ping && typeof deckChatPing === 'function') deckChatPing();
      if (r.tts) cpSpeak(cpSpeakText(m));
      CP.mentionCount = (CP.mentionCount || 0) + 1;
    } catch (e) {}
  };
  // Live messages remember the slot they came from.
  const __lcPushCp = deckLcPush;
  deckLcPush = function(i, st, m) {
    const fresh = !!(m && m.id != null && !(st && st.ids && st.ids[m.id]));
    if (m && m._i == null) m._i = i;
    const r = __lcPushCp.apply(this, arguments);
    if (fresh && st && st.ids && st.ids[m.id]) cpLogPush(i, st, m);
    return r;
  };

  // ——— Timeline: filters + colour bars ———
  const __filteredCp = deckMsgFiltered;
  deckMsgFiltered = function(m, slotIdx, f) {
    const r = __filteredCp.apply(this, arguments);
    if (r !== 'show' || CP.mode === 'all' || !document.getElementById('vodMerged')) return r;
    if (CP.mode === 'mentions') return (deckMsgHighlight(m, f) ? 'show' : 'hide');
    return cpPlatOfSlot(slotIdx) === CP.mode ? 'show' : 'hide';
  };
  const __renderMergedCp = renderMergedChat;
  renderMergedChat = function() {
    const r = __renderMergedCp.apply(this, arguments);
    try {
      document.querySelectorAll('#vodMerged .dk-ac-row').forEach((row) => {
        const p = cpPlatOfSlot(+row.dataset.slot);
        if (p && row.dataset.plat !== p) row.dataset.plat = p;
      });
      cpPaintBar();
    } catch (e) {}
    return r;
  };

  // ——— Room state ———
  const RS_LABEL = (rs) => {
    const b = [];
    if (rs.slow > 0) b.push({ t: '🐢 ' + (rs.slow >= 60 ? Math.round(rs.slow / 60) + 'm' : rs.slow + 's'), tip: 'Slow mode: one message every ' + rs.slow + ' s' });
    if (rs.followers != null && rs.followers >= 0) b.push({ t: '👥 ' + (rs.followers === 0 ? 'followers' : (rs.followers >= 60 ? Math.round(rs.followers / 60) + 'h' : rs.followers + 'm')), tip: rs.followers === 0 ? 'Followers-only chat' : 'Followers-only: following for ' + rs.followers + ' min or more' });
    if (rs.subs) b.push({ t: '⭐ subs', tip: 'Subscribers-only chat' });
    if (rs.emote) b.push({ t: '😀 emotes', tip: 'Emote-only chat' });
    if (rs.r9k) b.push({ t: '🤖 r9k', tip: 'Unique-messages-only (r9k) mode' });
    return b;
  };
  async function cpRoomTick() {
    try {
      const want = [];
      for (let i = 0; i < layoutCount; i++) { const s = slots[i]; if (s && s.parsed && (s.parsed.kind === 'twitch' || s.parsed.kind === 'kick') && s.parsed.channel) want.push(i); }
      for (const i of want) {
        const s = slots[i];
        if (s.parsed.kind === 'twitch') {
          // Twitch: the IRC reader carries ROOMSTATE; keep it running for these slots.
          try { deckLiveChatEnsure(i); if (DECK_LC[i]) DECK_LC[i].seen = Date.now(); } catch (e) {}
          const st = DECK_LC[i];
          if (st && st.room) CP.room[i] = st.room;
        } else if (window.deck && window.deck.fetchJson && (!CP.roomAt || Date.now() - (CP.roomAt[i] || 0) > 30000)) {
          (CP.roomAt = CP.roomAt || {})[i] = Date.now();
          const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(s.parsed.channel.toLowerCase()) + '/chatroom');
          const d = r && r.data ? (r.data.data || r.data) : null;
          if (d) CP.room[i] = {
            slow: d.slow_mode && d.slow_mode.enabled ? (d.slow_mode.message_interval || 1) : 0,
            followers: d.followers_mode && d.followers_mode.enabled ? (d.followers_mode.min_duration || 0) : -1,
            subs: !!(d.subscribers_mode && d.subscribers_mode.enabled), emote: !!(d.emotes_mode && d.emotes_mode.enabled), r9k: false, at: Date.now()
          };
        }
      }
      Object.keys(CP.room).forEach((k) => { if (!slots[k] || !want.includes(+k)) delete CP.room[k]; });
      cpPaintBar();
    } catch (e) {}
  }
  setInterval(cpRoomTick, 4000);
  setTimeout(cpRoomTick, 2500);

  // ——— The bar under the chat header ———
  function cpBarEnsure() {
    let bar = document.getElementById('chatPro');
    if (bar) return bar;
    const head = document.querySelector('#chatPanel .chat-header');
    if (!head) return null;
    bar = document.createElement('div');
    bar.id = 'chatPro';
    bar.className = 'chat-pro';
    bar.innerHTML = '<span class="cp-modes" id="cpModes"></span><span class="cp-room" id="cpRoom"></span><span class="cp-tools">' +
      '<button type="button" data-a="emotes" title="Emote wall — every Twitch / BTTV / FFZ / 7TV emote of this chat">' + deckIcon('smile') + '</button>' +
      '<button type="button" data-a="mentions" title="Mentions &amp; keywords: regex rules, per-channel, read aloud, toast">' + deckIcon('bell') + '</button>' +
      '<button type="button" data-a="log" id="cpLogBtn" title="Log the live chats to disk (day-logs)">● Log</button>' +
      '<button type="button" data-a="logs" title="Chat logs — day view and search">' + deckIcon('text') + '</button></span>';
    head.insertAdjacentElement('afterend', bar);
    bar.addEventListener('click', (e) => {
      const m = e.target.closest('[data-m]');
      if (m) { CP.mode = m.dataset.m; cpPut('deck_tl_mode', CP.mode); cpPaintBar(); try { renderMergedChat(); } catch (err) {} return; }
      const b = e.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'emotes') ewOpen();
      else if (b.dataset.a === 'mentions') mnOpen();
      else if (b.dataset.a === 'log') cpLogToggle();
      else if (b.dataset.a === 'logs') lgOpen();
    });
    return bar;
  }
  function cpPaintBar() {
    const bar = cpBarEnsure();
    if (!bar) return;
    const merged = !!document.getElementById('vodMerged') || chatStackAll === 'merged';
    const modes = bar.querySelector('#cpModes');
    const html = merged ? [['all', 'All'], ['twitch', 'Twitch'], ['youtube', 'YouTube'], ['kick', 'Kick'], ['mentions', '@ Mentions']].map(([k, t]) => '<button type="button" data-m="' + k + '" class="cp-chip' + (CP.mode === k ? ' on' : '') + '"' + (PLAT_COLOR[k] ? ' style="--pc:' + PLAT_COLOR[k] + '"' : '') + '>' + t + '</button>').join('') : '';
    if (modes._h !== html) { modes._h = html; modes.innerHTML = html; }
    const room = bar.querySelector('#cpRoom');
    const parts = [];
    const slotsShown = merged ? Object.keys(CP.room).map(Number) : [activeChatTab].filter(i => CP.room[i]);
    slotsShown.forEach((i) => {
      const bs = RS_LABEL(CP.room[i] || {});
      if (!bs.length) return;
      parts.push('<span class="cp-rs" title="' + escHtml('Slot ' + (i + 1) + ' room: ' + bs.map(b => b.tip).join(' · ')) + '">' + (merged || layoutCount > 1 ? '<em>S' + (i + 1) + '</em>' : '') + bs.map(b => '<b title="' + escHtml(b.tip) + '">' + escHtml(b.t) + '</b>').join('') + '</span>');
    });
    const rh = parts.join('');
    if (room._h !== rh) { room._h = rh; room.innerHTML = rh; }
    const lb = bar.querySelector('#cpLogBtn');
    lb.classList.toggle('on', cpLogOn());
    lb.title = cpLogOn() ? 'Logging live chats to disk — click to stop (' + CP.logCount + ' lines this session)' : 'Log the live chats to disk (day-logs)';
    // Icon-only tools (including ones other packs add) need an accessible name.
    bar.querySelectorAll('.cp-tools button').forEach((b) => { const t = (b.title || '').split(/ — |:/)[0].trim(); if (t && b.getAttribute('aria-label') !== t) b.setAttribute('aria-label', t); });
  }
  setInterval(cpPaintBar, 1500);
  try { cpBarEnsure(); cpPaintBar(); } catch (e) {}

  // ═══ Mentions & keywords dialog ═══
  function mnOpen() {
    const o = mnLoad();
    const favOpts = '<option value="all">All chats</option>' + favorites.map((f) => { const k = cpScopeKey(f.url); if (!k) return ''; let opt = String(f.label || f.url).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 30); try { if (typeof deckFriendlyLabel === 'function') opt = deckFriendlyLabel(f.url, opt); } catch (e) {} return '<option value="' + escHtml(k) + '">' + escHtml(opt) + '</option>'; }).join('');
    const bd = msModal('mnModal', '<h2>Mentions &amp; keywords</h2><p class="hint">Messages that match are highlighted, and can pop a toast, ping and be <b>read aloud</b>. Rules can be plain text or regular expressions, for every chat or for one favorite’s chat only. (The “highlight words” box under the chat still works too.)</p>' +
      '<label>Your names (mentions of these — with or without @ — always count)</label><input type="text" id="mnNames" placeholder="e.g. mynick, my_other_nick" autocomplete="off" style="width:100%">' +
      '<div class="mn-rules" id="mnRules"></div><div class="mn-add"><input type="text" id="mnPat" placeholder="Word or /regex/" autocomplete="off"><select id="mnScope">' + favOpts + '</select><button type="button" id="mnAdd" class="primary">Add rule</button></div>' +
      '<div class="settings-section">Read aloud</div><div class="row"><label for="mnVoice">Voice</label><select id="mnVoice"><option value="">System default</option></select><label for="mnRate">Speed</label><input type="range" id="mnRate" min="0.6" max="2" step="0.1" style="max-width:120px"><span id="mnRateV"></span><label class="mp-t"><input type="checkbox" id="mnSpeakNames"> Say who wrote it</label></div>' +
      '<div class="row"><input type="text" id="mnTest" placeholder="Test a message against the rules…" autocomplete="off" style="flex:1"><button type="button" id="mnTestBtn">Test</button><button type="button" id="mnSpeakTest">Speak sample</button></div><div class="hint" id="mnTestOut"></div>' +
      '<div class="actions"><button type="button" id="mnClose">Done</button></div>', 'ms-modal');
    const $ = (id) => bd.querySelector('#' + id);
    $('mnNames').value = (o.names || []).join(', ');
    const voices = () => { try { return speechSynthesis.getVoices(); } catch (e) { return []; } };
    const fillVoices = () => { $('mnVoice').innerHTML = '<option value="">System default</option>' + voices().map(v => '<option value="' + escHtml(v.name) + '"' + (v.name === o.tts.voice ? ' selected' : '') + '>' + escHtml(v.name.slice(0, 50)) + '</option>').join(''); };
    fillVoices(); try { speechSynthesis.onvoiceschanged = fillVoices; } catch (e) {}
    $('mnRate').value = o.tts.rate || 1; $('mnRateV').textContent = (o.tts.rate || 1) + '×'; $('mnSpeakNames').checked = o.tts.speakNames !== false;
    const scopeName = (sc) => { if (sc === 'all') return 'all chats'; const f = favorites.find(x => cpScopeKey(x.url) === sc); if (!f) return sc; try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(f.url, f.label || f.url).slice(0, 24); } catch (e) {} return String(f.label || f.url).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 24); };
    const paint = () => {
      $('mnRules').innerHTML = o.rules.length ? o.rules.map((r, j) => '<div class="mn-row" data-j="' + j + '"><code></code><span class="mn-sc"></span>' +
        '<label title="Regular expression"><input type="checkbox" data-f="regex"' + (r.regex ? ' checked' : '') + '> regex</label><label><input type="checkbox" data-f="toast"' + (r.toast !== false ? ' checked' : '') + '> toast</label><label><input type="checkbox" data-f="tts"' + (r.tts ? ' checked' : '') + '> speak</label><label><input type="checkbox" data-f="ping"' + (r.ping !== false ? ' checked' : '') + '> ping</label><button type="button" data-del="1">×</button></div>').join('') : '<div class="ms-empty">No rules yet.</div>';
      $('mnRules').querySelectorAll('.mn-row').forEach((row, j) => { row.querySelector('code').textContent = o.rules[j].pat; row.querySelector('.mn-sc').textContent = scopeName(o.rules[j].scope || 'all'); });
    };
    paint();
    const persist = () => { o.names = $('mnNames').value.split(',').map(s => s.trim()).filter(Boolean); o.tts = { voice: $('mnVoice').value, rate: +$('mnRate').value, max: 140, speakNames: $('mnSpeakNames').checked }; mnSave(o); };
    $('mnRate').addEventListener('input', () => { $('mnRateV').textContent = $('mnRate').value + '×'; });
    ['mnNames', 'mnVoice', 'mnRate', 'mnSpeakNames'].forEach(id => $(id).addEventListener('change', () => { $('mnRateV').textContent = $('mnRate').value + '×'; persist(); }));
    $('mnRules').addEventListener('click', (e) => { const row = e.target.closest('.mn-row'); if (!row) return; const j = +row.dataset.j; if (e.target.closest('[data-del]')) o.rules.splice(j, 1); else if (e.target.dataset.f) o.rules[j][e.target.dataset.f] = e.target.checked; persist(); paint(); });
    const add = () => {
      let pat = $('mnPat').value.trim();
      if (!pat) return;
      let regex = false;
      const m = /^\/(.+)\/[a-z]*$/.exec(pat);
      if (m) { regex = true; pat = m[1]; }
      if (regex) { try { new RegExp(pat, 'i'); } catch (err) { errorLine.textContent = 'That regular expression is invalid: ' + err.message; return; } }
      o.rules.push({ id: Date.now().toString(36), pat, regex, scope: $('mnScope').value, toast: true, tts: false, ping: true });
      $('mnPat').value = ''; persist(); paint();
    };
    $('mnAdd').addEventListener('click', add);
    $('mnPat').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    $('mnTestBtn').addEventListener('click', () => { persist(); const r = mnMatch({ user: 'tester', text: $('mnTest').value }, activeSlot); $('mnTestOut').textContent = r ? 'Matches: ' + r.label + (r.tts ? ' — would be read aloud' : '') : 'No rule matches (for slot ' + (activeSlot + 1) + ').'; });
    $('mnSpeakTest').addEventListener('click', () => { persist(); cpSpeak(cpSpeakText({ user: 'Viewer', text: $('mnTest').value || 'This is how chat messages will sound.' }), true); });
    $('mnClose').addEventListener('click', () => { persist(); bd.remove(); });
    return bd;
  }

  // ═══ Emote wall + autocomplete with preview ═══
  const EW_SRC = [
    ['tw-global', 'Twitch · global'], ['tw-ch:{L}', 'Twitch · channel'],
    ['bttv-global', 'BTTV · global'], ['bttv-twitch:{ID}', 'BTTV · channel'],
    ['ffz-global', 'FFZ · global'], ['ffz-twitch:{ID}', 'FFZ · channel'],
    ['7tv-global', '7TV · global'], ['7tv-twitch:{ID}', '7TV · channel'], ['7tv-kick:{KID}', '7TV · channel']
  ];
  function ewGroups(i) {
    const groups = [];
    try {
      const s = slots[i];
      const kind = s && s.parsed && s.parsed.kind;
      const login = String((s && (s.parsed.channel || s._twLogin)) || '').toLowerCase();
      EW_SRC.forEach(([key, name]) => {
        const k = key.replace('{L}', login).replace('{ID}', (s && s._twId) || '').replace('{KID}', (s && s._kickId) || '');
        if (/\{|:$/.test(k) || (key.indexOf('{KID}') >= 0 && !(kind === 'kick' || kind === 'kick-vod')) || (key.indexOf('twitch:') >= 0 && !(kind === 'twitch' || kind === 'twitch-vod'))) return;
        const c = emoteCache[k];
        if (c && c.map && Object.keys(c.map).length) groups.push({ name, key: k, items: Object.keys(c.map).map(n => ({ name: n, url: c.map[n], src: name })) });
      });
    } catch (e) {}
    return groups;
  }
  function ewAll(i) { const seen = {}; const out = []; ewGroups(i).forEach(g => g.items.forEach(it => { if (!seen[it.name]) { seen[it.name] = 1; out.push(it); } })); return out; }
  function ewInsert(name) {
    const inp = document.getElementById('chatSendInput');
    if (inp && inp.offsetParent !== null) {
      const pos = inp.selectionStart != null ? inp.selectionStart : inp.value.length;
      inp.value = inp.value.slice(0, pos) + name + ' ' + inp.value.slice(pos);
      try { inp.focus(); } catch (e) {}
      return 'inserted';
    }
    try { navigator.clipboard.writeText(name); } catch (e) {}
    return 'copied';
  }
  async function ewOpen() {
    const i = (slots[activeChatTab] ? activeChatTab : activeSlot);
    if (!slots[i]) { errorLine.textContent = 'Load a Twitch or Kick chat first.'; return; }
    try { await ensureSlotChatAssets(i); } catch (e) {}
    const groups = ewGroups(i);
    if (!groups.length) { errorLine.textContent = 'No emotes loaded for this chat yet (Twitch and Kick channels have them).'; return; }
    const bd = msModal('ewModal', '<h2>Emote wall <span class="ew-sub"></span></h2>' +
      '<div class="ew-top"><input type="search" id="ewQ" placeholder="Search emotes…" autocomplete="off"><span class="ew-tabs" id="ewTabs"></span></div>' +
      '<div class="ew-body"><div class="ew-grid" id="ewGrid"></div><div class="ew-prev" id="ewPrev"><div class="ew-pimg"></div><b></b><em></em></div></div>' +
      '<div class="hint" id="ewHint"></div><div class="actions"><button type="button" class="primary" id="ewClose">Close</button></div>', 'ms-modal ew-modal');
    const $ = (id) => bd.querySelector('#' + id);
    bd.querySelector('.ew-sub').textContent = '· ' + String(slots[i].label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 30) + ' · ' + groups.reduce((a, g) => a + g.items.length, 0) + ' emotes';
    let tab = 'all';
    const tabs = [['all', 'All']].concat(groups.map(g => [g.key, g.name + ' (' + g.items.length + ')']));
    $('ewTabs').innerHTML = tabs.map(([k, t]) => '<button type="button" data-k="' + escHtml(k) + '" class="cp-chip' + (k === 'all' ? ' on' : '') + '">' + escHtml(t) + '</button>').join('');
    const paint = () => {
      const q = $('ewQ').value.trim().toLowerCase();
      const items = tab === 'all' ? ewAll(i) : groups.find(g => g.key === tab).items;
      const list = items.filter(x => !q || x.name.toLowerCase().indexOf(q) >= 0).slice(0, 500);
      $('ewGrid').innerHTML = list.map((x, j) => '<button type="button" class="ew-cell" data-j="' + j + '" title="' + escHtml(x.name) + '"><img loading="lazy" alt="" src="' + escHtml(x.url) + '"></button>').join('') || '<div class="ms-empty">No emote matches.</div>';
      $('ewGrid')._list = list;
    };
    paint();
    $('ewQ').addEventListener('input', paint);
    $('ewTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (!b) return; tab = b.dataset.k; $('ewTabs').querySelectorAll('.cp-chip').forEach(x => x.classList.toggle('on', x === b)); paint(); });
    const prev = $('ewPrev');
    $('ewGrid').addEventListener('mouseover', (e) => { const c = e.target.closest('.ew-cell'); if (!c) return; const x = $('ewGrid')._list[+c.dataset.j]; prev.querySelector('.ew-pimg').innerHTML = '<img alt="" src="' + escHtml(x.url.replace(/\/[1-3]x(\.[a-z]+)$/i, '/4x$1').replace(/1\.0$/, '3.0').replace(/\/1x\.webp/, '/4x.webp')) + '" onerror="this.src=\'' + escHtml(x.url) + '\'">'; prev.querySelector('b').textContent = x.name; prev.querySelector('em').textContent = x.src; });
    $('ewGrid').addEventListener('click', (e) => {
      const c = e.target.closest('.ew-cell'); if (!c) return;
      const x = $('ewGrid')._list[+c.dataset.j];
      const how = ewInsert(x.name);
      $('ewHint').textContent = x.name + ' ' + how + (how === 'copied' ? ' to the clipboard (no message box open)' : ' in the message box') + ' — click more, or Close.';
      if (!e.shiftKey && how === 'inserted' && !e.ctrlKey) { /* keep open for several picks */ }
    });
    $('ewClose').addEventListener('click', () => bd.remove());
    setTimeout(() => { try { $('ewQ').focus(); } catch (e) {} }, 60);
    return bd;
  }
  // Autocomplete: typing part of an emote name (2+ letters) — or :name / @user —
  // offers matches from every source with a large preview of the selection.
  deckCompleteToken = function() {
    try {
      const inp = document.getElementById('chatSendInput');
      if (!inp) return null;
      const pos = inp.selectionStart != null ? inp.selectionStart : inp.value.length;
      const before = inp.value.slice(0, pos);
      const m = before.match(/([:@]?[A-Za-z0-9_]{2,30})$/);
      if (!m) return null;
      return { tok: m[1], start: pos - m[1].length, end: pos };
    } catch (e) { return null; }
  };
  deckCompleteShow = function() {
    try {
      const t = deckCompleteToken();
      if (!t) { deckCompleteClose(); return; }
      const raw = t.tok;
      const user = raw.charAt(0) === '@';
      const needle = raw.replace(/^[:@]/, '').toLowerCase();
      const i = (typeof activeChatTab === 'number' && slots[activeChatTab]) ? activeChatTab : activeSlot;
      let pool;
      if (user) pool = deckChatCompleteItems().filter(x => x.kind === 'user').map(x => ({ kind: 'user', key: x.key, label: x.label }));
      else pool = ewAll(i).map(x => ({ kind: 'emote', key: x.name, label: x.name, img: x.url, src: x.src }));
      const scored = [];
      pool.forEach((x) => {
        const k = x.key.replace(/^@/, '').toLowerCase();
        const at = k.indexOf(needle);
        if (at < 0) return;
        scored.push({ x, s: (at === 0 ? 0 : 1) * 100 + k.length });
      });
      scored.sort((a, b) => a.s - b.s);
      deckCompleteItems = scored.slice(0, 10).map(o => o.x);
      if (!deckCompleteItems.length || (!user && raw.charAt(0) !== ':' && needle.length < 2)) { deckCompleteClose(); return; }
      deckCompleteSel = 0;
      const inp = document.getElementById('chatSendInput');
      if (!deckCompleteBox) {
        deckCompleteBox = document.createElement('div');
        deckCompleteBox.id = 'deckCompleteBox';
        deckCompleteBox.className = 'chat-complete-box';
        document.body.appendChild(deckCompleteBox);
      }
      deckCompleteBox.innerHTML = '<div class="cc-list"></div><div class="cc-prev"></div>';
      const list = deckCompleteBox.querySelector('.cc-list');
      deckCompleteItems.forEach((it, idx) => {
        const row = document.createElement('div');
        row.className = 'chat-complete-row' + (idx === deckCompleteSel ? ' on' : '');
        row.innerHTML = (it.img ? '<img src="' + escHtml(it.img) + '" loading="lazy" alt="">' : '<span class="cc-kind">@</span>') + '<span></span><em></em>';
        row.querySelector('span:nth-of-type(2), span:last-of-type').textContent = it.label;
        row.querySelector('em').textContent = it.src ? it.src.replace(' · ', ' ') : '';
        row.addEventListener('mousedown', (e) => { try { e.preventDefault(); } catch (err) {} deckCompletePick(idx); });
        row.addEventListener('mouseenter', () => { deckCompleteSel = idx; deckCompletePaint(); });
        list.appendChild(row);
      });
      deckCompletePaint();
      const r = inp.getBoundingClientRect();
      deckCompleteBox.style.left = Math.max(8, Math.min(window.innerWidth - 330, r.left)) + 'px';
      deckCompleteBox.style.top = Math.max(8, r.top - deckCompleteBox.offsetHeight - 8) + 'px';
      deckCompleteBox.style.display = 'block';
    } catch (e) {}
  };
  const __completePaintCp = deckCompletePaint;
  deckCompletePaint = function() {
    __completePaintCp.apply(this, arguments);
    try {
      const pv = deckCompleteBox && deckCompleteBox.querySelector('.cc-prev');
      const it = deckCompleteItems[deckCompleteSel];
      if (!pv) return;
      if (it && it.img) { pv.style.display = ''; pv.innerHTML = '<img alt="" src="' + escHtml(it.img.replace(/\/[1-3]x(\.[a-z]+)$/i, '/4x$1').replace(/1\.0$/, '3.0')) + '" onerror="this.src=\'' + escHtml(it.img) + '\'"><b></b>'; pv.querySelector('b').textContent = it.label; }
      else pv.style.display = 'none';
    } catch (e) {}
  };
  deckCompletePick = function(idx) {
    try {
      const it = deckCompleteItems[idx != null ? idx : deckCompleteSel];
      const t = deckCompleteToken();
      const inp = document.getElementById('chatSendInput');
      if (!it || !t || !inp) { deckCompleteClose(); return; }
      const v = inp.value;
      inp.value = v.slice(0, t.start) + it.key + ' ' + v.slice(t.end);
      inp.selectionStart = inp.selectionEnd = t.start + it.key.length + 1;
      try { inp.focus(); } catch (e) {}
      deckCompleteClose();
    } catch (e) {}
  };
  // The send bar only shows for chats you can write in; the emote wall works everywhere.
  deckEmotePickerOpen = function() { ewOpen(); };

  // ═══ Day-logs ═══
  function cpLogOn() { return cpGet('deck_chatlog', '0') === '1'; }
  function cpLogToggle(force) {
    const on = typeof force === 'boolean' ? force : !cpLogOn();
    cpPut('deck_chatlog', on ? '1' : '0');
    errorLine.textContent = on ? 'Logging live chats to disk (More ▸ Chat logs…). Chats of loaded live slots are read in the background.' : 'Chat logging stopped.';
    cpPaintBar();
  }
  function cpLogPush(i, st, m) {
    if (!cpLogOn() || !window.deck || !window.deck.chatLogAppend) return;
    const s = slots[i];
    if (!s || s.private) return;
    CP.logq.push({ t: m.arrived || Date.now(), p: deckPlatOf(s.url) || (st && st.plat) || '', c: String((s.customLabel || s.label || '')).replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').replace(/^(www\.)?(twitch\.tv|kick\.com)\//i, '').slice(0, 50), u: m.user || '', m: String(m.text || '').replace(/[⁣][A-Z]{2}[^⁣]*⁣/g, m._tw ? '' : ' ') });
    // Twitch native emotes carry the emote name in _tw: put the words back.
    if (m._tw) { const last = CP.logq[CP.logq.length - 1]; last.m = String(m.text || '').replace(/[⁣]TW([^⁣]+)[⁣]/g, (x, id) => m._tw[id] || '').replace(/[⁣][A-Z]{2}[^⁣]*⁣/g, ' '); }
    CP.logCount++;
  }
  async function cpLogFlush() {
    if (!CP.logq.length || !window.deck || !window.deck.chatLogAppend) return;
    const batch = CP.logq.splice(0, 1500);
    try { const r = await window.deck.chatLogAppend(batch); if (!r || !r.ok) CP.logq = batch.concat(CP.logq).slice(-5000); } catch (e) { CP.logq = batch.concat(CP.logq).slice(-5000); }
  }
  setInterval(cpLogFlush, 3000);
  window.addEventListener('beforeunload', () => { cpLogFlush(); });
  // While logging, live chats of loaded slots keep being read even when the
  // merged view is not open.
  setInterval(() => {
    if (!cpLogOn()) return;
    for (let i = 0; i < layoutCount; i++) { try { if (deckLiveReadable(slots[i])) { deckLiveChatEnsure(i); if (DECK_LC[i]) DECK_LC[i].seen = Date.now(); } } catch (e) {} }
  }, 8000);
  setTimeout(() => { try { if (window.deck && window.deck.chatLogPrune) window.deck.chatLogPrune(parseInt(cpGet('deck_chatlog_keep', '60'), 10) || 60); } catch (e) {} }, 20000);
  async function lgOpen() {
    const bd = msModal('lgModal', '<h2>Chat logs</h2><p class="hint">Live chats Deck read while logging was on — one file per day. Search a day, or every day at once. Regex works: <code>/pattern/</code>.</p>' +
      '<div class="lg-top"><input type="search" id="lgQ" placeholder="Search text, user or channel…" autocomplete="off"><select id="lgPlat"><option value="">All platforms</option><option value="twitch">Twitch</option><option value="youtube">YouTube</option><option value="kick">Kick</option></select><select id="lgCh"><option value="">All channels</option></select><label class="mp-t"><input type="checkbox" id="lgAll"> All days</label></div>' +
      '<div class="lg-body"><div class="lg-days" id="lgDays"></div><div class="lg-rows" id="lgRows"></div></div>' +
      '<div class="row lg-opts"><span class="hint" id="lgInfo" style="margin:0;flex:1"></span><label for="lgKeep">Keep</label><select id="lgKeep"><option value="7">7 days</option><option value="30">30 days</option><option value="60">60 days</option><option value="365">1 year</option></select>' +
      '<label class="mp-t"><input type="checkbox" id="lgOn"> Log live chats</label></div>' +
      '<div class="actions"><button type="button" id="lgReveal">Show file</button><button type="button" class="danger" id="lgDel">Delete this day</button><button type="button" id="lgClose">Close</button></div>', 'ms-modal lg-modal');
    const $ = (id) => bd.querySelector('#' + id);
    let day = null;
    $('lgKeep').value = cpGet('deck_chatlog_keep', '60'); $('lgKeep').addEventListener('change', () => cpPut('deck_chatlog_keep', $('lgKeep').value));
    $('lgOn').checked = cpLogOn(); $('lgOn').addEventListener('change', () => cpLogToggle($('lgOn').checked));
    await cpLogFlush();
    const d = await window.deck.chatLogDays();
    const days = (d && d.days) || [];
    // Nothing logged yet: one centred empty state with the switch right in it.
    if (!days.length) {
      bd.querySelector('.lg-body').innerHTML = '<div class="lg-empty"><b>No chat logs yet</b><span>Deck saves live chats to disk while logging is on — one file per day, searchable here.</span><button type="button" class="primary" id="lgStart">Start logging live chats</button></div>';
      // Nothing to search or keep yet: hide the filter and retention rows instead of greying them out.
      ['.lg-top', '.lg-opts', '#lgReveal', '#lgDel'].forEach(sel => { const el = bd.querySelector(sel); if (el) el.hidden = true; });
      const st = bd.querySelector('#lgStart');
      if (st) { if (cpLogOn()) { st.textContent = 'Logging is on — chats appear here as they arrive'; st.disabled = true; } st.addEventListener('click', () => { cpLogToggle(true); $('lgOn').checked = true; st.textContent = 'Logging is on — chats appear here as they arrive'; st.disabled = true; }); }
      try { $('lgClose').addEventListener('click', () => bd.remove()); } catch (e) {}
      return;
    }
    $('lgDays').innerHTML = days.length ? days.map(x => '<button type="button" class="ms-src" data-d="' + x.day + '"><span>' + x.day + '</span><em>' + (x.size > 1048576 ? (x.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(x.size / 1024)) + ' KB') + '</em></button>').join('') : '<div class="ms-empty">No logs yet. Turn on “Log live chats” (or ● Log in the chat header) while a live chat is loaded.</div>';
    const esc = (s) => escHtml(String(s));
    const run = async () => {
      const q = $('lgQ').value.trim();
      const p = { q, platform: $('lgPlat').value, channel: $('lgCh').value, limit: 600 };
      let r;
      if ($('lgAll').checked) { r = await window.deck.chatLogSearch(Object.assign(p, { days: 90 })); r.rows = (r.rows || []).slice().reverse(); }
      else { if (!day) { $('lgRows').innerHTML = '<div class="ms-empty">Pick a day.</div>'; return; } r = await window.deck.chatLogRead(Object.assign(p, { day })); }
      if (!r || !r.ok) { $('lgRows').innerHTML = '<div class="ms-empty">' + esc((r && r.error) || 'Could not read the log.') + '</div>'; return; }
      if (r.channels && !$('lgCh')._day !== day) { const cur = $('lgCh').value; $('lgCh').innerHTML = '<option value="">All channels</option>' + r.channels.map(c => '<option value="' + esc(c.c) + '"' + (c.c === cur ? ' selected' : '') + '>' + esc(c.c) + ' (' + c.n + ')</option>').join(''); $('lgCh')._day = day; }
      const rows = r.rows || [];
      $('lgRows').innerHTML = rows.length ? rows.map(x => '<div class="lg-row" data-p="' + esc(x.p) + '"><time>' + new Date(x.t).toLocaleString([], $('lgAll').checked ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' } : { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '</time><i>' + esc(x.c) + '</i><b>' + esc(x.u) + '</b><span>' + esc(x.m) + '</span></div>').join('') : '<div class="ms-empty">Nothing matches.</div>';
      $('lgInfo').textContent = rows.length + (r.total != null && r.total > rows.length ? ' of ' + r.total : '') + ' line' + (rows.length === 1 ? '' : 's') + (q ? ' matching' : '') + ' · ' + ($('lgAll').checked ? 'all days' : day);
      const sc = $('lgRows'); if (!q) sc.scrollTop = sc.scrollHeight;
    };
    $('lgDays').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (!b) return; day = b.dataset.d; $('lgAll').checked = false; $('lgCh').value = ''; $('lgCh')._day = null; $('lgDays').querySelectorAll('.ms-src').forEach(x => x.classList.toggle('on', x === b)); run(); });
    let t = null;
    $('lgQ').addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 250); });
    ['lgPlat', 'lgCh', 'lgAll'].forEach(id => $(id).addEventListener('change', run));
    $('lgReveal').addEventListener('click', () => window.deck.chatLogReveal(day));
    $('lgDel').addEventListener('click', async () => { if (!day || !(await deckConfirm('Delete the chat log of ' + day + '?', 'Every line Deck saved for that day is removed from disk.', 'Delete'))) return; await window.deck.chatLogDelete(day); bd.remove(); lgOpen(); });
    $('lgClose').addEventListener('click', () => bd.remove());
    if (days[0]) { day = days[0].day; const b = $('lgDays').querySelector('[data-d]'); if (b) b.classList.add('on'); run(); }
    return bd;
  }

  // ——— Menu, palette, shortcuts ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#lgBtn')) {
        [['mnBtn', 'Mentions & keywords…', () => mnOpen()], ['ewBtn', 'Emote wall…', () => ewOpen()], ['lgBtn', 'Chat logs…', () => lgOpen()]].forEach(([id, t, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b); });
      }
      [
        { label: 'Mentions & keywords (regex, read aloud, per channel)…', run: () => mnOpen(), hay: 'mention keyword highlight regex tts speak ping' },
        { label: 'Emote wall: every emote of this chat…', run: () => ewOpen(), hay: 'emote bttv ffz 7tv twitch wall picker' },
        { label: 'Chat logs: day view and search…', run: () => lgOpen(), hay: 'chat log daylog history search destiny' },
        { label: 'Chat logging: on / off', run: () => cpLogToggle(), hay: 'log chat record disk' },
        { label: 'Merged chat: Twitch only', run: () => { CP.mode = 'twitch'; cpPut('deck_tl_mode', 'twitch'); chatStackAll = 'merged'; refreshChats(); }, hay: 'timeline filter twitch' },
        { label: 'Merged chat: YouTube only', run: () => { CP.mode = 'youtube'; cpPut('deck_tl_mode', 'youtube'); chatStackAll = 'merged'; refreshChats(); }, hay: 'timeline filter youtube' },
        { label: 'Merged chat: mentions only', run: () => { CP.mode = 'mentions'; cpPut('deck_tl_mode', 'mentions'); chatStackAll = 'merged'; refreshChats(); }, hay: 'timeline filter mentions' }
      ].forEach(x => deckPaletteExtra.push(x));
      [{ id: 'emote-wall', label: 'Emote wall', def: '' }, { id: 'mentions-dialog', label: 'Mentions & keywords', def: '' }, { id: 'chat-logs', label: 'Chat logs', def: '' }].forEach(d => { if (!DECK_SC.defs.some(x => x.id === d.id)) DECK_SC.defs.push(d); });
      deckRebuildShortcutIndex();
      const __runCp = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'emote-wall') { ewOpen(); return true; }
        if (id === 'mentions-dialog') { mnOpen(); return true; }
        if (id === 'chat-logs') { lgOpen(); return true; }
        return __runCp.apply(this, arguments);
      };
    } catch (e) {}
  })();
  try {
    Object.assign(window.__deck25, {
      tlMode: (m) => { if (m) { CP.mode = m; cpPut('deck_tl_mode', m); cpPaintBar(); try { renderMergedChat(); } catch (e) {} } return CP.mode; },
      mnMatch: (m, i) => { const r = mnMatch(m, i); return r ? { label: r.label, tts: r.tts, scope: r.scope } : null; },
      mnSave: (o) => { mnSave(o); return true; }, mnLoad: () => mnLoad(),
      mnNotify: (m, i) => { const w = deckMsgHighlight(m, deckChatFilters()); if (w) deckMaybeNotifyHighlight(m, i, w); return w; },
      ttsLast: () => CP.tts.last || null,
      roomOf: (i) => CP.room[i] || null, roomLabels: (i) => RS_LABEL(CP.room[i] || {}).map(b => b.t),
      roomSet: (i, rs) => { CP.room[i] = rs; cpPaintBar(); },
      emoteGroups: (i) => ewGroups(i).map(g => ({ name: g.name, n: g.items.length })), emoteWall: () => { ewOpen(); return true; },
      logQueue: () => CP.logq.length, logCount: () => CP.logCount, logFlush: () => cpLogFlush(), logToggle: (on) => cpLogToggle(on), logsOpen: () => { lgOpen(); return true; },
      vodState: (i) => { const st = vodChatState[i]; return st ? { n: st.msgs.length, first: st.msgs[0] && st.msgs[0].t, last: st.msgs[st.msgs.length - 1] && st.msgs[st.msgs.length - 1].t, pos: st.pos, status: st.status, ready: !!st.ready } : null; },
      vodNudge: (i) => deckVodChatNudge(i),
      seekSlot: (i, t) => deckSeekSlot(i, t)
    });
  } catch (e) {}
