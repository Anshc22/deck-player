  // ═══ Scrub bar jump points (native player) ═══
  // One list for the native seek bar: chapters, saved video markers, A-B loop
  // points and SponsorBlock edges. The bar's hover and drag (23-kick-vod-copy-
  // native-player) snap to the nearest point and name the chapter under the
  // pointer. Chapters that only exist as the strip under the player get ticks
  // here; file and podcast chapters keep their dm-tick marks.
  const SCRUB_CACHE = new Map();
  function deckScrubChapters(i) {
    const m = pbMedia(i);
    // Chapter files are separate queue items: their times are not positions.
    if (m && m._chapters && m._chapters.length) return m._chapterFiles ? [] : m._chapters.map(c => ({ t: +c.t, title: String(c.title || '') }));
    const nodes = frames[i] ? frames[i].querySelectorAll('.deck-chapters button[data-t]') : [];
    return Array.from(nodes, b => ({ t: +b.dataset.t, title: (b.querySelector('.chap-name') || b).textContent.trim() }));
  }
  function deckScrubMarkers(i) {
    const s = slots[i];
    if (!s) return [];
    const hit = SCRUB_CACHE.get(i);
    if (hit && hit.slot === s && Date.now() - hit.at < 1000) return hit.list;
    const list = [];
    const add = (t, title, kind) => { if (Number.isFinite(t) && t >= 0) list.push({ t, title, kind }); };
    try { deckScrubChapters(i).forEach((c, k) => add(c.t, c.title || 'Chapter ' + (k + 1), 'chapter')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('230-scrub-bar:chapters', e); }
    try { const target = videoMarkerTarget(i); if (target) videoMarkersList(target.key).forEach(m => add(m.t, '★ ' + m.title, 'marker')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('230-scrub-bar:markers', e); }
    if (s._ab && s._ab.a != null) { add(s._ab.a, 'Loop start (A)', 'loop'); if (s._ab.b != null) add(s._ab.b, 'Loop end (B)', 'loop'); }
    try { (sbActive(i) || []).forEach(g => { const name = SB_CATS[g.cat] || g.cat; add(g.a, name + ' start', 'sponsor'); add(g.b, name + ' end', 'sponsor'); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('230-scrub-bar:sponsor', e); }
    list.sort((a, b) => a.t - b.t);
    SCRUB_CACHE.set(i, { slot: s, at: Date.now(), list });
    return list;
  }
  function deckScrubSnap(i, t, tol) {
    let best = null;
    for (const m of deckScrubMarkers(i)) {
      const d = Math.abs(m.t - t);
      if (d <= tol && (!best || d < best.d)) best = { t: m.t, title: m.title, kind: m.kind, d };
    }
    return best;
  }
  function deckScrubChapterAt(i, t) {
    let name = '';
    for (const m of deckScrubMarkers(i)) { if (m.t > t + 0.01) break; if (m.kind === 'chapter') name = m.title; }
    return name;
  }
  function deckScrubPaintTicks(i) {
    const m = pbMedia(i), track = m && m.closest('.nv-wrap') && m.closest('.nv-wrap').querySelector('.nv-track');
    if (!track) return;
    const dur = m.duration, own = m._chapters && m._chapters.length;
    const list = own || !(dur > 0) || !isFinite(dur) ? [] : deckScrubChapters(i).filter(c => c.t > 0 && c.t < dur);
    const sig = JSON.stringify([list, Math.round(dur || 0)]);
    if (track._scSig === sig) return;
    track._scSig = sig;
    track.querySelectorAll('.sc-tick').forEach(x => x.remove());
    list.forEach(c => {
      const d = document.createElement('div');
      d.className = 'sc-tick'; d.style.left = (c.t / dur * 100) + '%'; d.setAttribute('aria-label', c.title + ' · ' + fmtTime(c.t));
      track.appendChild(d);
    });
  }
  deckEvery(1000, () => { for (let i = 0; i < layoutCount; i++) { try { deckScrubPaintTicks(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('230-scrub-bar:ticks', e); } } });
  Object.assign(window.__deck25, { scrubMarkers: i => deckScrubMarkers(i == null ? activeSlot : i).map(m => ({ ...m })), scrubSnap: deckScrubSnap });
