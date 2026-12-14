  // ═══ YouTube schedule sources: Upcoming shelves ═══
  // Channels with no scheduled streams known to Deck get their Upcoming
  // shelves re-read: the channel's /streams tab (live + upcoming) and its
  // /videos tab (badge-marked upcoming) via window.deck.ytUpcomingChannel
  // (the shelf parser in main-modules/events-upcoming.js now reads YouTube's
  // current lockup renderers — the old videoRenderer walk found nothing).
  // Found streams merge into the events list (56), so countdowns, the
  // schedule view, hover cards and the AI estimate all follow them.
  // (Community schedule posts are not fetchable keyless — YouTube serves
  // bots a stub page and the browse endpoint needs auth — so posts are
  // deliberately not a source.)
  let ytSchedStubMap = null;
  async function ytSchedChannelFetch(target) {
    try {
      if (ytSchedStubMap && Object.prototype.hasOwnProperty.call(ytSchedStubMap, target)) return ytSchedStubMap[target];
      if (!window.deck || !window.deck.ytUpcomingChannel) return { ok: false, error: 'no bridge' };
      return await window.deck.ytUpcomingChannel(target);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 80) }; }
  }
  function ytSchedTargets() {
    const out = [];
    try {
      (favorites || []).forEach((f) => {
        if (!f || !f.url) return;
        let p = null;
        try { p = parseUrl(f.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:26', e); }
        if (!p || p.kind !== 'youtube-channel') return;
        out.push({ fav: f, target: p.channelId || (p.handle ? '@' + p.handle : f.url), channelId: p.channelId || '' });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:30', e); }
    return out;
  }
  function ytSchedMergeEvent(r, e, channelId) {
    try {
      if (typeof evYtEvent === 'function' && typeof evMerge === 'function') {
        // Attribute the video to its channel so schedule/hover/AI lookups
        // match it to this favorite.
        try {
          if (channelId && typeof deckVinfoSet === 'function') {
            deckVinfoSet('https://www.youtube.com/watch?v=' + e.id, { channelId, channel: r.channel || e.channel || '', title: e.title || '' });
          }
        } catch (e2) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:42', e2); }
        evMerge([evYtEvent(Object.assign({}, e, { channel: r.channel || e.channel, avatar: r.avatar || e.avatar }), e.id)], 'shelf');
        return true;
      }
    } catch (e2) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:46', e2); }
    return false;
  }
  // Re-read Upcoming shelves for YouTube favorites (cap 6 per pass).
  async function ytSchedScan() {
    const res = { scanned: 0, events: 0, errors: [] };
    try {
      for (const t of ytSchedTargets().slice(0, 6)) {
        res.scanned++;
        const r = await ytSchedChannelFetch(t.target);
        if (!r || !r.ok) { if (r && r.error) res.errors.push(t.target + ': ' + r.error); continue; }
        (r.events || []).forEach((e) => { if (e && e.id && e.start && ytSchedMergeEvent(r, e, t.channelId)) res.events++; });
      }
    } catch (e) { res.errors.push(String((e && e.message) || e).slice(0, 80)); }
    try { if (typeof evPaintChip === 'function') evPaintChip(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:60', e); }
    return res;
  }
  // Inject a "Re-check shelves" button into the schedule modal.
  try {
    if (typeof deckOpenLiveSchedule === 'function' && !deckOpenLiveSchedule._ysWrapped) {
      const __ysOpen = deckOpenLiveSchedule;
      const ysWrapped = function() {
        const bd = __ysOpen.apply(this, arguments);
        try {
          const acts = bd && bd.querySelector('.ls-modal .actions, .actions');
          if (acts && !acts.querySelector('#lsShelves')) {
            const b = document.createElement('button');
            b.type = 'button'; b.id = 'lsShelves'; b.textContent = 'Re-check YouTube shelves';
            b.addEventListener('click', async () => {
              b.disabled = true; b.textContent = 'Checking…';
              try {
                const r = await ytSchedScan();
                try { if (typeof lsPaint === 'function') lsPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:78', e); }
                b.textContent = r.events ? ('Found ' + r.events + ' upcoming') : 'No upcoming found';
              } catch (e) { b.textContent = 'Check failed'; }
              setTimeout(() => { b.disabled = false; b.textContent = 'Re-check YouTube shelves'; }, 4000);
            });
            acts.insertBefore(b, acts.firstChild);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:85', e); }
        return bd;
      };
      ysWrapped._ysWrapped = true;
      deckOpenLiveSchedule = ysWrapped;
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:91', e); }
  try {
    deckPaletteExtra.push({ label: 'Re-check YouTube upcoming shelves', run: async () => {
      try {
        const r = await ytSchedScan();
        try { errorLine.textContent = r.events ? ('YouTube shelves: ' + r.events + ' upcoming stream' + (r.events === 1 ? '' : 's') + '.') : 'YouTube shelves: nothing upcoming.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:96', e); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:97', e); }
    }, hay: 'youtube upcoming shelf schedule rescan community streams' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:99', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      ytSchedTargets: () => ytSchedTargets().map(t => t.target),
      ytSchedScan: () => ytSchedScan(),
      ytSchedStub: (m) => { ytSchedStubMap = m || null; return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('205-yt-sched:106', e); }
