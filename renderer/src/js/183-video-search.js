  // Global video search shares the key-free discovery providers. It stays
  // independent of the channel feed's range, watched filter and paging.
  function vbSearchTimestamp(v, now = Date.now()) {
    if (Number(v && v.ts) > 0) return Number(v.ts);
    const text = String((v && v.ago) || '').trim().replace(/\s+/g, ' '), lower = text.toLowerCase();
    if (!lower) return 0;
    if (/just now/.test(lower)) return now;
    const direct = Date.parse(text);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const shortUnits = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000, w: 7 * 24 * 60 * 60 * 1000, y: 365 * 24 * 60 * 60 * 1000 };
    const short = lower.match(/(\d+)\s*([smhdwy])\s+ago/);
    if (short) return now - Number(short[1]) * shortUnits[short[2]];
    const units = { second: 1000, minute: 60 * 1000, hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000, week: 7 * 24 * 60 * 60 * 1000, month: 30 * 24 * 60 * 60 * 1000, year: 365 * 24 * 60 * 60 * 1000 };
    const m = lower.match(/(\d+|a|an)\s+(second|minute|hour|day|week|month|year)s?\s+ago/);
    return m ? now - (m[1] === 'a' || m[1] === 'an' ? 1 : Number(m[1])) * units[m[2]] : 0;
  }
  async function vbVideoSearch(q, platform, cursors) {
    const prefix = platform === 'auto' && typeof deckChannelQueryPlat === 'function' ? deckChannelQueryPlat(q) : null;
    if (prefix) { platform = prefix.plat; q = prefix.q; }
    const names = { youtube: 'YouTube', twitch: 'Twitch' };
    const providers = ['youtube', 'twitch'].filter(p => (platform === 'auto' || platform === p) && (!cursors || cursors[p]));
    const next = {}, errors = [], lists = [];
    if (platform === 'kick') return { items: [], next, errors: ['For Kick videos, search Channels and open a channel’s VODs. Global video search is available on YouTube and Twitch.'] };
    const results = await Promise.allSettled(providers.map(async p => {
      if (!window.deck || typeof window.deck[p === 'youtube' ? 'gsYtSearch' : 'twBrowse'] !== 'function') throw new Error('Video search is unavailable. Restart Deck and try again.');
      const token = cursors && cursors[p];
      const r = p === 'youtube'
        ? await window.deck.gsYtSearch({ q, live: false, all: true, ...(token ? { continuation: token } : {}) })
        : await window.deck.twBrowse({ op: 'videos', q, first: 24, ...(token ? { cursor: token } : {}) });
      if (!r || !r.ok) throw new Error((r && r.error) || 'Search unavailable. Try again.');
      const items = (Array.isArray(r.items) ? r.items : []).filter(v => v && (p === 'youtube' ? /^[\w-]{11}$/.test(String(v.id || '')) : /^\d+$/.test(String(v.id || '')))).map(v => ({
        url: p === 'youtube' ? 'https://www.youtube.com/watch?v=' + v.id : 'https://www.twitch.tv/videos/' + v.id,
        title: String(v.title || 'Untitled video'), thumb: v.thumb || '', dur: Math.max(0, Number(v.dur) || 0),
        views: v.views == null ? null : Number(v.views), ts: vbSearchTimestamp(v), ago: v.ago || '',
        chName: v.channel || '', chId: v.channelId || '', plat: p, live: !!v.live, searchResult: true
      }));
      return { items, next: typeof r.next === 'string' && r.next !== token ? r.next : null };
    }));
    results.forEach((r, i) => {
      const p = providers[i];
      if (r.status === 'fulfilled') { lists.push(r.value.items); if (r.value.next) next[p] = r.value.next; }
      else {
        errors.push(names[p] + ': ' + String(r.reason && r.reason.message || 'Search unavailable. Try again.').slice(0, 180));
        if (cursors && cursors[p]) next[p] = cursors[p];
      }
    });
    // Keep each provider's relevance order, with both platforms represented.
    const items = [];
    for (let n = 0; n < Math.max(0, ...lists.map(l => l.length)); n++) lists.forEach(l => { if (l[n]) items.push(l[n]); });
    return { items, next, errors };
  }
