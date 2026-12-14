  // ═══ One-click follow / subscribe (Twitch, Kick, YouTube) ═══
  // Every Twitch / Kick / YouTube slot gets a button in its controls that
  // shows whether you follow (subscribe to) the channel. State comes from the
  // site's own API with Deck's sign-in (well under a second, cached 10 min) —
  // no page load. YouTube video slots resolve to their channel on the way.
  //   • Not following → one click follows / subscribes (and adds the channel
  //     to Deck's favorites so its live alerts work).
  //   • Following → click arms it, a second click within 3 s undoes it
  //     (Twitch resets follow age, which follower-only chats check).
  //   • Not signed in → sign in once in the window that opens; the action
  //     then finishes by itself. YouTube with a connected Google account
  //     (and no browser sign-in) keeps using the API flow.
  // Menus, the palette and the chat user card use the same path: follow
  // without a dialog, unfollow after a confirm.
  // v2: YouTube states before it could be another channel's (grey bell on
  // subscribed channels); drop them once.
  const FOL_KEY = 'deck_follow_state_v2';
  try { localStorage.removeItem('deck_follow_state_v1'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:18', e); }
  const FOL_TTL = 10 * 60 * 1000;
  const FOL_ARM_MS = 3000;
  const FOL = { state: {}, busy: {}, arm: {}, inflight: {} };
  try { FOL.state = JSON.parse(localStorage.getItem(FOL_KEY) || '{}') || {}; } catch (e) { FOL.state = {}; }
  const FOL_PLAT = { twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube' };
  const FOL_T = {
    follow: {
      on: 'Follow {n} on {p}', doing: 'Following {n} on {p}…', done: 'Following {n} on {p}', already: 'Already following {n} on {p}',
      state: 'Following {n} on {p}', off: 'Unfollow', offQ: 'Unfollow {n}?', undoing: 'Unfollowing {n} on {p}…', undone: 'Unfollowed {n} on {p}',
      unchanged: 'Not following {n} on {p}', arm: 'Click again to unfollow {n} on {p}', clickOff: 'click to unfollow',
      why: ' Unfollowing resets your follow age there.', noun: 'follow', nounOff: 'unfollow', menuOff: 'Unfollow {n} on {p}…'
    },
    sub: {
      on: 'Subscribe to {n} on {p}', doing: 'Subscribing to {n}…', done: 'Subscribed to {n} on {p}', already: 'Already subscribed to {n}',
      state: 'Subscribed to {n} on {p}', off: 'Unsubscribe', offQ: 'Unsubscribe from {n}?', undoing: 'Unsubscribing from {n}…', undone: 'Unsubscribed from {n} on {p}',
      unchanged: 'Not subscribed to {n}', arm: 'Click again to unsubscribe from {n}', clickOff: 'click to unsubscribe',
      why: '', noun: 'subscription', nounOff: 'unsubscribe', menuOff: 'Unsubscribe from {n}…'
    }
  };
  function folT(ch, key, name) {
    return FOL_T[ch.platform === 'youtube' ? 'sub' : 'follow'][key].replace('{n}', name || '').replace('{p}', FOL_PLAT[ch.platform]);
  }
  const folKey = (ch) => ch.platform + ':' + String(ch.channel || '').toLowerCase();
  function folSave() {
    try {
      const ks = Object.keys(FOL.state);
      if (ks.length > 400) ks.sort((a, b) => (FOL.state[a].ts || 0) - (FOL.state[b].ts || 0)).slice(0, ks.length - 400).forEach(k => delete FOL.state[k]);
      localStorage.setItem(FOL_KEY, JSON.stringify(FOL.state));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:47', e); }
  }
  function folGet(ch) { return (ch && FOL.state[folKey(ch)]) || null; }
  // patch.cid (the channel's id) ties entries together: every video of a
  // YouTube channel shares its subscription state.
  function folSet(ch, patch) {
    const now = Date.now();
    const k = folKey(ch);
    FOL.state[k] = Object.assign({}, FOL.state[k] || {}, patch, { ts: now });
    const cid = FOL.state[k].cid;
    if (cid) {
      const shared = { f: FOL.state[k].f, nl: FOL.state[k].nl, since: FOL.state[k].since || null, ts: now };
      const ck = ch.platform + ':' + String(cid).toLowerCase();
      FOL.state[ck] = Object.assign({}, FOL.state[ck] || {}, { cid }, FOL.state[k].name ? { name: FOL.state[k].name } : {}, shared);
      if (!FOL.state[k].name && FOL.state[ck].name) FOL.state[k].name = FOL.state[ck].name;
      Object.keys(FOL.state).forEach((x) => { if (x.indexOf(ch.platform + ':') === 0 && FOL.state[x].cid === cid) Object.assign(FOL.state[x], shared); });
    }
    folSave();
    folPaint();
    try { window.dispatchEvent(new CustomEvent('deck-follow-state-changed', { detail: { platform: ch.platform } })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:66', e); }
  }
  function folFromReply(r) {
    const p = { f: !!r.following, nl: false, since: r.since || null };
    if (r.id) p.cid = r.id;
    if (r.name) p.name = r.name;
    return p;
  }
  function folChannelOfUrl(url) {
    try {
      const ch = deckChannelOf(url);
      if (ch && FOL_PLAT[ch.platform]) {
        if (ch.platform === 'youtube' && !ch.channel) {
          // Channel not known yet: the video id is enough for the API.
          const p = parseUrl(String(url || ''));
          return p && p.kind === 'youtube' && p.id ? Object.assign({}, ch, { channel: 'video:' + p.id }) : null;
        }
        if (ch.channel) return ch;
      }
      const p = parseUrl(String(url || ''));
      if (p && (p.kind === 'kick' || p.kind === 'kick-vod')) {
        const slug = p.channel || (p.video && typeof kickChatMeta !== 'undefined' && kickChatMeta[p.video] && kickChatMeta[p.video].channelSlug) || null;
        if (slug) return { platform: 'kick', channel: String(slug).toLowerCase(), name: slug };
      }
      return null;
    } catch (e) { return null; }
  }
  function folChannel(i) { const s = slots[i]; return s && s.url ? folChannelOfUrl(s.url) : null; }
  function folSlotOf(url) {
    const i = slots.findIndex(s => s && s.url === url);
    return i >= 0 ? i : (typeof activeSlot === 'number' ? activeSlot : 0);
  }
  // Cookie containers: follow as the account signed in for that slot.
  function folPart(ch, i) {
    try { return typeof lfContainerPartition === 'function' ? lfContainerPartition(ch.platform, i) : null; } catch (e) { return null; }
  }
  function folReq(ch, i, action, fast) {
    const o = { platform: ch.platform, channel: ch.channel, action };
    if (fast) o.fast = true;
    const p = folPart(ch, i);
    if (p) o.partition = p;
    return window.deck.webFollow(o);
  }
  // A learned channel title beats a raw id / "video:…" placeholder.
  function folName(ch) {
    const e = folGet(ch);
    if (e && e.name) return String(e.name);
    if (ch.name && !/^UC[\w-]{22}$/.test(ch.name)) return String(ch.name);
    return /^video:/.test(ch.channel) ? 'this channel' : String(ch.channel);
  }
  const folOAuthYt = (ch) => { try { return ch.platform === 'youtube' && deckOAuthConnected && deckOAuthConnected.youtube && /^UC/.test(ch.channel); } catch (e) { return false; } };

  function folFavUrl(ch) {
    if (!ch) return null;
    const e = folGet(ch) || {};
    if (ch.platform === 'twitch') return 'https://www.twitch.tv/' + ch.channel.toLowerCase();
    if (ch.platform === 'kick') return 'https://kick.com/' + ch.channel.toLowerCase();
    const cid = e.cid || (/^UC[\w-]{22}$/.test(ch.channel) ? ch.channel : null);
    if (cid) return 'https://www.youtube.com/channel/' + cid;
    if (/^@/.test(ch.channel)) return 'https://www.youtube.com/' + ch.channel;
    return null;
  }
  function folHasFavorite(ch) {
    try {
      const url = folFavUrl(ch);
      if (!url) return false;
      return !!((typeof deckFindFavorite === 'function') ? deckFindFavorite(url) : favorites.some(f => f && f.url && f.url.toLowerCase() === url.toLowerCase()));
    } catch (e) { return false; }
  }
  function folRemoveFavorite(ch) {
    try {
      const url = folFavUrl(ch);
      if (!url) return false;
      const before = favorites.length;
      const next = favorites.filter(f => !(f && f.url && f.url.toLowerCase() === url.toLowerCase()));
      if (next.length === before) return false;
      favorites.length = 0;
      next.forEach(f => favorites.push(f));
      saveFavorites(); renderFavorites(); renderChips(); refreshLiveBadges();
      return true;
    } catch (e) { return false; }
  }

  async function folRefresh(i, force) {
    const ch = folChannel(i);
    if (!ch || !window.deck || !window.deck.webFollow) return null;
    const k = folKey(ch), e = folGet(ch);
    if (!force && e && Date.now() - e.ts < FOL_TTL) return e;
    if (FOL.inflight[k]) return FOL.inflight[k];
    FOL.inflight[k] = (async () => {
      try {
        const r = await folReq(ch, i, 'status', true);
        if (r && r.ok) folSet(ch, folFromReply(r));
        else if (r && r.needLogin) {
          if (ch.platform === 'kick') folSet(ch, { f: folHasFavorite(ch), nl: false });
          else folSet(ch, { f: false, nl: true });
        }
        return folGet(ch);
      } catch (err) { return null; }
      finally { delete FOL.inflight[k]; }
    })();
    return FOL.inflight[k];
  }

  function folAddFavorite(ch) {
    try {
      const url = folFavUrl(ch);
      if (!url) return false;
      const kind = ch.platform === 'youtube' ? 'youtube-channel' : ch.platform;
      const have = (typeof deckFindFavorite === 'function') ? deckFindFavorite(url) : favorites.some(f => f.url === url);
      if (have) return false;
      favorites.unshift({ url, label: folName(ch), kind });
      saveFavorites(); renderFavorites(); renderChips(); refreshLiveBadges();
      return true;
    } catch (e) { return false; }
  }
  function folSay(ch, text, kind) {
    errorLine.textContent = '';
    try { deckToast(text, kind || 'ok', { platform: ch.platform }); } catch (e) { errorLine.textContent = text; }
  }

  // The follow / unfollow itself, with the sign-in detour when needed.
  async function folDo(ch, i, action) {
    const k = folKey(ch), P = FOL_PLAT[ch.platform];
    if (FOL.busy[k]) return null;
    FOL.busy[k] = true;
    folPaint();
    const working = () => { errorLine.textContent = action === 'unfollow' ? folT(ch, 'undoing', folName(ch)) : folT(ch, 'doing', folName(ch)); };
    working();
    let r = null;
    try {
      r = await folReq(ch, i, action);
      if (r && r.needLogin && ch.platform === 'kick') {
        const followNow = action === 'unfollow' ? false : action === 'follow' ? true : !folHasFavorite(ch);
        if (followNow) folAddFavorite(ch); else folRemoveFavorite(ch);
        r = { ok: true, following: followNow, unchanged: false, localFav: true };
      } else if (r && r.needLogin) {
        FOL.busy[k] = false; folPaint();
        const go = await deckConfirm('Sign in to ' + P + '?',
          'Sign in once in the window that opens (the same sign-in Deck’s ' + (ch.platform === 'youtube' ? 'YouTube player' : 'chat') + ' uses). Close it when you are done and Deck finishes the ' +
          (action === 'unfollow' ? folT(ch, 'nounOff') : folT(ch, 'noun')) + '.', 'Sign in');
        if (!go) { errorLine.textContent = 'Not signed in to ' + P + ' — nothing changed.'; folSet(ch, { f: false, nl: true }); return r; }
        const part = folPart(ch, i);
        await window.deck.webLogin(part ? { platform: ch.platform, partition: part } : ch.platform);
        FOL.busy[k] = true; folPaint();
        working();
        r = await folReq(ch, i, action);
      }
    } catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    FOL.busy[k] = false;
    if (r && r.ok) {
      folSet(ch, folFromReply(r));
      const name = folName(ch);
      if (r.following) {
        const fav = folAddFavorite(ch);
        folSay(ch, folT(ch, r.unchanged ? 'already' : 'done', name) + (fav || r.localFav ? ' · added to favorites.' : '.'));
      } else {
        if (ch.platform === 'kick') folRemoveFavorite(ch);
        folSay(ch, folT(ch, r.unchanged ? 'unchanged' : 'undone', name) + '.');
      }
    } else {
      if (r && r.needLogin) folSet(ch, { f: false, nl: true });
      folPaint();
      folSay(ch, P + ': ' + ((r && r.error) || 'no answer'), 'err');
    }
    return r;
  }

  async function folClick(i) {
    const ch = folChannel(i);
    if (!ch) return;
    const k = folKey(ch), e = folGet(ch);
    if (FOL.busy[k]) return;
    if (e && e.nl && folOAuthYt(ch)) return deckFollowFlow(slots[i].url);
    if (e && e.f && !e.nl) {
      if (!(FOL.arm[k] && Date.now() - FOL.arm[k] < FOL_ARM_MS)) {
        const at = FOL.arm[k] = Date.now();
        folPaint();
        errorLine.textContent = folT(ch, 'arm', folName(ch)) + '.';
        setTimeout(() => { if (FOL.arm[k] === at) { delete FOL.arm[k]; folPaint(); } }, FOL_ARM_MS + 50);
        return;
      }
      delete FOL.arm[k];
      return folDo(ch, i, 'unfollow');
    }
    return folDo(ch, i, 'follow');
  }

  // ——— The slot button ———
  function folPaint() {
    try {
      document.querySelectorAll('.slot-controls').forEach((bar) => {
        const fr = bar.closest('.screen-frame');
        const i = fr ? +fr.getAttribute('data-slot') : -1;
        if (i < 0) return;
        const ch = folChannel(i);
        let b = bar.querySelector('.follow-slot-btn');
        if (!ch) { if (b) b.style.display = 'none'; return; }
        if (!b) {
          b = document.createElement('button');
          b.type = 'button';
          b.className = 'follow-slot-btn';
          b.setAttribute('data-slot', String(i));
          b.addEventListener('click', (ev) => { ev.stopPropagation(); folClick(+b.getAttribute('data-slot')); });
          const gear = bar.querySelector('.slot-settings-btn');
          if (gear) bar.insertBefore(b, gear); else bar.appendChild(b);
        }
        b.style.display = '';
        const k = folKey(ch), e = folGet(ch), name = folName(ch);
        const on = !!(e && e.f && !e.nl), busy = !!FOL.busy[k];
        const armed = on && FOL.arm[k] && Date.now() - FOL.arm[k] < FOL_ARM_MS;
        const mode = ch.platform + ':' + (busy ? 'busy' : armed ? 'armed' : on ? 'on' : (e && e.nl) ? 'login' : e ? 'off' : 'unknown');
        if (b._folMode !== mode) {
          b._folMode = mode;
          b.innerHTML = deckIcon(ch.platform === 'youtube' ? 'bell' : armed ? 'unfollow' : 'follow');
          b.classList.toggle('on', on && !armed);
          b.classList.toggle('armed', !!armed);
          b.classList.toggle('busy', busy);
          b.classList.toggle('kick', ch.platform === 'kick');
          b.classList.toggle('yt', ch.platform === 'youtube');
        }
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.title = busy ? 'Working…' :
          armed ? folT(ch, 'arm', name) :
          on ? folT(ch, 'state', name) + (e.since ? ' since ' + deckDate(new Date(e.since)) : '') + ' — ' + folT(ch, 'clickOff') :
          (e && e.nl) ? folT(ch, 'on', name) + ' (sign in first)' :
          folT(ch, 'on', name);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:254', e); }
  }
  let folRefreshT = null;
  function folRefreshSoon() {
    clearTimeout(folRefreshT);
    folRefreshT = setTimeout(() => {
      for (let i = 0; i < MAX_SLOTS; i++) { if (folChannel(i)) folRefresh(i, false).then(folPaint); }
    }, 400);
  }
  try {
    const __uscFol = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return;
      const out = __uscFol.apply(this, arguments);
      folPaint();
      folRefreshSoon();
      return out;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:271', e); }
  // Follows made on the website (or another device) show up within the TTL;
  // coming back to Deck re-checks the slots (at most every 2 minutes).
  let folFocusAt = 0;
  window.addEventListener('focus', () => {
    if (Date.now() - folFocusAt < 120000) return;
    folFocusAt = Date.now();
    for (let i = 0; i < MAX_SLOTS; i++) { if (folChannel(i)) folRefresh(i, true).then(folPaint); }
  });

  // ——— Menus, palette, chat card: same path ———
  try {
    const __followFlowFol = deckFollowFlow;
    deckFollowFlow = async function(url) {
      const ch = folChannelOfUrl(url);
      if (!ch) return __followFlowFol.apply(this, arguments);
      const i = folSlotOf(url), P = FOL_PLAT[ch.platform];
      let e = folGet(ch);
      if (!e || e.nl || Date.now() - e.ts > 60000) {
        errorLine.textContent = 'Checking ' + P + ' for ' + folName(ch) + '…';
        const r = await folReq(ch, i, 'status', true).catch(() => null);
        if (r && r.ok) { folSet(ch, folFromReply(r)); e = folGet(ch); }
        else if (r && r.needLogin) e = { f: false, nl: true };
        else e = null;
        errorLine.textContent = '';
      }
      // Browser not signed in but a Google account is connected: its API.
      if (e && e.nl && folOAuthYt(ch)) return __followFlowFol.apply(this, arguments);
      const name = folName(ch);
      if (e && e.f && !e.nl) {
        const ok = await deckConfirm(folT(ch, 'offQ', name), folT(ch, 'state', name) + (e.since ? ' since ' + deckDate(new Date(e.since)) : '') + '.' + folT(ch, 'why'), folT(ch, 'off'));
        if (!ok) { errorLine.textContent = 'Nothing changed.'; return; }
        return folDo(ch, i, 'unfollow');
      }
      // Unknown state (API unavailable): toggle lets the page decide.
      return folDo(ch, i, e ? 'follow' : 'toggle');
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:308', e); }
  // Right-click menu label with the known state ("Unfollow xQc on Twitch…").
  function deckFollowMenuLabel(url, fallback) {
    const ch = folChannelOfUrl(url);
    const e = ch && folGet(ch);
    if (!ch || !e || e.nl) return fallback;
    return folT(ch, e.f ? 'menuOff' : 'on', folName(ch));
  }
  try {
    Object.assign(window.__deck25, {
      followState: (url) => { const ch = folChannelOfUrl(url); return ch ? Object.assign({ key: folKey(ch) }, folGet(ch) || {}) : null; },
      followRefresh: (i) => folRefresh(i, true),
      followClick: (i) => folClick(i),
      followPaint: () => folPaint(),
      followSeed: (url, st) => { const ch = folChannelOfUrl(url); if (ch) folSet(ch, st); return !!ch; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('164-follow-button:324', e); }
