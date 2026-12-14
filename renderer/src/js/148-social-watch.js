  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("watch-rooms",run);else run();})(function(){
  // ═══ Watch-together rooms (no server: WebRTC with copy/paste codes) ═══
  // Host creates a room and shares a short invite code out-of-band; the guest
  // pastes it, returns an answer code, host pastes that back — then playheads
  // stay together: same URL loads everywhere on a countdown, host pause/seek
  // applies to native slots, plus a tiny room chat over the same channel.
  // Needs direct P2P (works on most home NATs; symmetric NATs may not link).
  const WT = { pc: null, dc: null, room: null, name: '', follow: true,hb: 0 };
  function wtName() {
    try {
      let n = localStorage.getItem('deck_wt_name') || '';
      if (!n) { n = 'Guest' + Math.floor(100 + Math.random() * 900); localStorage.setItem('deck_wt_name', n); }
      return n;
    } catch (e) { return 'Guest'; }
  }
  function wtCodePack(o) {
    try { return 'deckwt1.' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/=+$/, ''); } catch (e) { return ''; }
  }
  function wtCodeUnpack(s) {
    try {
      s = String(s || '').trim().replace(/\s+/g, '');
      if (s.indexOf('deckwt1.') !== 0) return null;
      return JSON.parse(decodeURIComponent(escape(atob(s.slice(8)))));
    } catch (e) { return null; }
  }
  function wtClose() {
    try { if (WT.dc) WT.dc.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:26', e); }
    try { if (WT.pc) WT.pc.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:27', e); }
    WT.pc = WT.dc = WT.room = null;
    clearInterval(WT.hb);
    try { errorLine.textContent = 'Watch room closed.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:30', e); }
  }
  function wtSend(o) {
    try { if (WT.dc && WT.dc.readyState === 'open') WT.dc.send(JSON.stringify(o)); return true; } catch (e) { return false; }
  }
  function wtNewPC() {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    return pc;
  }
  function wtWire(host) {
    const pc = WT.pc;
    WT.room = { host: !!host, peers: 0, at: Date.now() };
    pc.onconnectionstatechange = () => {
      try {
        const st = pc.connectionState;
        if (st === 'connected') { errorLine.textContent = host ? 'Guest joined — use "Push my slot to room".' : 'Joined room — following the host. Toggle follow in More ▸ Watch together.'; }
        else if (st === 'failed' || st === 'closed' || st === 'disconnected') { if (WT.room) errorLine.textContent = 'Room link ' + st + ' (symmetric NATs often fail — same network works best).'; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:47', e); }
    };
    pc.ondatachannel = (e) => { WT.dc = e.channel; wtWireDC(false); };
  }
  function wtWireDC(host) {
    const dc = WT.dc;
    if (!dc) return;
    dc.onopen = () => { try { wtSend({ k: 'hello', name: wtName() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:54', e); } };
    dc.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data || '{}');
        if (!m || !m.k) return;
        if (m.k === 'hello') { errorLine.textContent = (m.name || 'Guest') + ' is in the room.'; if (WT.room) WT.room.peers++; }
        else if (m.k === 'chat') { try { errorLine.textContent = 'Room · ' + (m.name || '?') + ': ' + String(m.text || '').slice(0, 140); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:60', e2); } wtRoomLog(m.name, m.text); }
        else if (m.k === 'sync' && !WT.room.host && WT.follow) wtApplySync(m);
        else if (m.k === 'bye') { errorLine.textContent = (m.name || 'Peer') + ' left the room.'; }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:63', e); }
    };
  }
  function wtPos(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('video') || screens[i].querySelector('audio'));
      if (v && isFinite(v.duration) && v.duration > 0) return { t: v.currentTime || 0, paused: !!v.paused, rate: v.playbackRate || 1 };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:70', e); }
    return null;
  }
  function wtPushSlot() {
    try {
      const i = activeSlot;
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Active slot is empty — load something first.'; return false; }
      const p = wtPos(i);
      wtSend({ k: 'sync', url: s.url, label: s.label || s.url, t: p ? p.t : 0, paused: p ? p.paused : false, rate: p ? p.rate : 1, at: Date.now() });
      errorLine.textContent = 'Pushed slot ' + (i + 1) + ' to the room.';
      return true;
    } catch (e) { return false; }
  }
  async function wtApplySync(m) {
    try {
      const i = activeSlot;
      const cur = slots[i] && slots[i].url;
      let same = false;
      try { same = cur && m.url && deckCanonUrl(cur) === deckCanonUrl(m.url); } catch (e) { same = cur === m.url; }
      if (!same && m.url) {
        try { input.value = m.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:91', e); }
        try { await loadUrl(m.url, i); } catch (e) { return; }
      }
      setTimeout(() => {
        try {
          const v = screens[i] && (screens[i].querySelector('video') || screens[i].querySelector('audio'));
          if (v && isFinite(m.t)) {
            try { v.currentTime = Math.max(0, m.t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:98', e); }
            try { if (m.rate) v.playbackRate = m.rate; } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:99', e); }
            if (m.paused) { try { v.pause(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:100', e); } }
            else { try { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:101', e); } }
          } else if (!same) {
            errorLine.textContent = 'Room is on an embed — loaded the same link (embeds cannot be remote-paused).';
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:105', e); }
      }, same ? 50 : 2500);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:107', e); }
  }
  function wtRoomLog(name, text) {
    try {
      let box = document.getElementById('wtLog');
      if (!box) return;
      const d = document.createElement('div');
      d.className = 'wt-line';
      d.innerHTML = '<b></b><span></span>';
      d.querySelector('b').textContent = String(name || '?') + ': ';
      d.querySelector('span').textContent = String(text || '').slice(0, 300);
      box.appendChild(d);
      box.scrollTop = box.scrollHeight;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:120', e); }
  }
  async function wtHostFlow() {
    try {
      if (typeof RTCPeerConnection === 'undefined') { errorLine.textContent = 'WebRTC unavailable in this build.'; return false; }
      wtClose();
      WT.pc = wtNewPC();
      WT.dc = WT.pc.createDataChannel('deck');
      wtWireDC(true);
      wtWire(true);
      const offer = await WT.pc.createOffer();
      await WT.pc.setLocalDescription(offer);
      const code = await new Promise((res) => {
        const iv = setInterval(() => {
          try {
            if (WT.pc && WT.pc.localDescription && WT.pc.localDescription.sdp && WT.pc.localDescription.sdp.indexOf('candidate') >= 0) { clearInterval(iv); res(wtCodePack({ sdp: WT.pc.localDescription })); }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:136', e); }
        }, 300);
        setTimeout(() => { clearInterval(iv); try { res(wtCodePack({ sdp: WT.pc.localDescription })); } catch (e) { res(''); } }, 4000);
      });
      const step2 = await askText('Room created — send this invite code', code, 'Guest: More ▸ Watch together ▸ Join with code, paste this, send back their answer code.');
      if (step2 == null) { wtClose(); return false; }
      const ans = wtCodeUnpack(step2);
      if (!ans || !ans.sdp) { errorLine.textContent = 'That answer code did not parse — room closed.'; wtClose(); return false; }
      await WT.pc.setRemoteDescription(ans.sdp);
      errorLine.textContent = 'Answer accepted — waiting for the link… use "Push my slot to room".';
      wtRoomModal(true);
      return true;
    } catch (e) { try { errorLine.textContent = 'Could not create room: ' + String((e && e.message) || e).slice(0, 100); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:148', e2); } wtClose(); return false; }
  }
  async function wtJoinFlow() {
    try {
      if (typeof RTCPeerConnection === 'undefined') { errorLine.textContent = 'WebRTC unavailable in this build.'; return false; }
      const inv = await askText('Join a room — paste the invite code', '', 'From the host (More ▸ Watch together ▸ Create room).');
      if (!inv) return false;
      const o = wtCodeUnpack(inv);
      if (!o || !o.sdp) { errorLine.textContent = 'That invite code did not parse.'; return false; }
      wtClose();
      WT.pc = wtNewPC();
      wtWire(false);
      await WT.pc.setRemoteDescription(o.sdp);
      const answer = await WT.pc.createAnswer();
      await WT.pc.setLocalDescription(answer);
      const code = await new Promise((res) => {
        const iv = setInterval(() => {
          try {
            if (WT.pc && WT.pc.localDescription && WT.pc.localDescription.sdp && WT.pc.localDescription.sdp.indexOf('candidate') >= 0) { clearInterval(iv); res(wtCodePack({ sdp: WT.pc.localDescription })); }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:167', e); }
        }, 300);
        setTimeout(() => { clearInterval(iv); try { res(wtCodePack({ sdp: WT.pc.localDescription })); } catch (e) { res(''); } }, 4000);
      });
      const done = await askText('Send this answer code back to the host', code, 'The room links once the host pastes it.');
      if (done == null) { wtClose(); return false; }
      wtRoomModal(false);
      return true;
    } catch (e) { try { errorLine.textContent = 'Could not join room: ' + String((e && e.message) || e).slice(0, 100); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:175', e2); } wtClose(); return false; }
  }
  function wtRoomModal(host) {
    try {
      const bd = msModal('wtModal', '<h2>Watch together' + (host ? ' (host)' : ' (guest)') + '</h2>' +
        '<div class="ev-list wt-log" id="wtLog" style="min-height:120px"></div>' +
        '<div class="row" style="display:flex;gap:6px;margin-top:8px"><input type="text" id="wtSay" placeholder="Message the room…" autocomplete="off" style="flex:1"><button type="button" class="primary" id="wtSend">Send</button></div>' +
        '<div class="actions"><button type="button" id="wtPush">Push my slot to room</button><button type="button" id="wtFollow">' + (WT.follow ? 'Following: on' : 'Following: off') + '</button><button type="button" id="wtLeave">Leave</button><button type="button" class="primary" id="wtClose">Done</button></div>', 'ms-modal');
      const say = () => {
        try {
          const inp = bd.querySelector('#wtSay');
          const t = String((inp && inp.value) || '').trim();
          if (!t) return;
          if (wtSend({ k: 'chat', name: wtName(), text: t })) wtRoomLog(wtName() + ' (you)', t);
          inp.value = '';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:190', e); }
      };
      bd.querySelector('#wtSend').addEventListener('click', say);
      bd.querySelector('#wtSay').addEventListener('keydown', (e) => { if (e.key === 'Enter') say(); });
      bd.querySelector('#wtPush').addEventListener('click', () => wtPushSlot());
      bd.querySelector('#wtFollow').addEventListener('click', (e) => { WT.follow = !WT.follow; e.target.textContent = WT.follow ? 'Following: on' : 'Following: off'; });
      bd.querySelector('#wtLeave').addEventListener('click', () => { try { wtSend({ k: 'bye', name: wtName() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:196', e); } wtClose(); bd.remove(); });
      bd.querySelector('#wtClose').addEventListener('click', () => bd.remove());
      return bd;
    } catch (e) { return null; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Watch together: create a room…', run: () => wtHostFlow(), icon: 'share', hay: 'watch together sync room host invite friends same video' },
      { label: 'Watch together: join with a code…', run: () => wtJoinFlow(), icon: 'login', hay: 'watch together sync room join guest invite code' },
      { label: 'Watch together: push my slot to room', run: () => wtPushSlot(), icon: 'upload', hay: 'watch together sync push slot host' },
      { label: 'Watch together: leave room', run: () => wtClose(), icon: 'x', hay: 'watch together leave close room' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:208', e); }
  try {
    Object.assign(window.__deck25, {
      wtCreate: () => wtHostFlow(), wtJoin: () => wtJoinFlow(), wtPush: () => wtPushSlot(), wtLeave: () => wtClose(),
      wtState: () => ({ connected: !!(WT.dc && WT.dc.readyState === 'open'), host: !!(WT.room && WT.room.host), follow: WT.follow })
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('148-social-watch:214', e); }

  });
