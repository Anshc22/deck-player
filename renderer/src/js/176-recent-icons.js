  // Recent chips always show which site (or local file) they came from.
  // Earlier layers painted icons before a chip carried its URL (leaving a
  // generic globe) and the shared site-icon helper only marks live or
  // favorited channels, so most recent chips lost their platform mark.
  // This last pass resolves the mark from each chip's own URL.
  function deckRecentMark(url, kind) {
    let key = 'other', plat = '', html = '';
    try { key = deckSiteKey(url, kind); } catch (e) { if (typeof deckWarn === 'function') deckWarn('176-recent-icons:8', e); }
    try { plat = (key === 'local-video' || key === 'local-audio') ? key : deckPlatOf(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('176-recent-icons:9', e); }
    try { if (plat) html = deckPlatSvg(plat, 'dk-site-mark'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('176-recent-icons:10', e); }
    if (!html) {
      html = DeckActionIcons.svg('globe','dk-site-mark');
    }
    return { key, html };
  }
  function deckPaintRecentMarks() {
    try {
      chips.querySelectorAll('.chip').forEach((chip, idx) => {
        const item = deckRecentItemOf(chip, idx);
        if (!item || !item.url) return;
        const { key, html } = deckRecentMark(item.url, item.kind);
        const tmp = document.createElement('span');
        tmp.innerHTML = html;
        const node = tmp.firstElementChild;
        if (!node) return;
        node.classList.add('dk-plat', 'platform-ico');
        node.setAttribute('aria-hidden', 'true');
        const old = chip.querySelectorAll('.platform-ico');
        if (old.length) { old[0].replaceWith(node); for (let i = 1; i < old.length; i++) old[i].remove(); }
        else chip.insertBefore(node, chip.querySelector('.avatar') || chip.querySelector('.label'));
        // Earlier layers tagged URL-less chips as kind-other.
        if (key !== 'other') chip.classList.remove('kind-other');
        chip.classList.add('kind-' + key);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('176-recent-icons:36', e); }
  }
  try {
    const __rcMarks = renderChips;
    renderChips = function() { if(!DeckPanelRuntime.owns('recent'))return; const r = __rcMarks.apply(this, arguments); deckPaintRecentMarks(); return r; };
    renderChips();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('176-recent-icons:42', e); }
