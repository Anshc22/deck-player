  // Torrent management lives in a native window; the main page only opens it.
  try {
    if (!DECK25_SECONDARY && window.deck?.features) window.deck.features().then(feature => {
      if (!feature.torrents) return;
      const open = () => window.deck.openTorrentBrowser().then(r => { if (!r.ok) errorLine.textContent = r.error; });
      const menu = document.getElementById('moreMenu');
      if (menu && !document.getElementById('torrentBrowserBtn')) {
        const button = document.createElement('button'); button.type = 'button'; button.id = 'torrentBrowserBtn';
        button.textContent = 'Torrent Browser…'; button.title = 'Search torrent sites and manage qBittorrent in a separate window'; button.addEventListener('click', open);
        const vod = document.getElementById('vodBrowserBtn'); if (vod) vod.insertAdjacentElement('afterend', button); else menu.appendChild(button);
      }
      if (typeof deckPaletteExtra !== 'undefined') deckPaletteExtra.push({ label: 'Open Torrent Browser', icon: 'search', hay: 'torrent magnet qbittorrent download search ext browser', run: open });
      // Torrent auto-pause asks whether any slot is actively playing.
      const anyPlaying = () => { for (let i = 0; i < layoutCount; i++) { try { const p = pbPos(i); if (p && !p.paused) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('175-torrent-entry:14', e); } } return false; };
      // Slot picker in Torrent Browser: layout size, active slot and what each slot holds.
      const slotsInfo = () => {
        const max = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 9, list = [];
        for (let i = 0; i < max; i++) {
          let label = '', playing = false;
          try { label = slots[i] ? String((typeof slotDisplayLabel === 'function' ? slotDisplayLabel(i) : '') || slots[i].label || '').slice(0, 120) : ''; } catch (e) { label = (slots[i] && slots[i].label) || ''; }
          try { const p = slots[i] ? pbPos(i) : null; playing = !!(p && !p.paused); } catch (e) { if (typeof deckWarn === 'function') deckWarn('175-torrent-entry:21', e); }
          list.push({ label, busy: !!slots[i], playing });
        }
        return { max, layout: layoutCount, active: activeSlot, slots: list };
      };
      Object.assign(window.__deck25 || (window.__deck25 = {}), { openTorrents: open, anyPlaying, slotsInfo });
    }).catch(() => {});
  } catch (_) { if (typeof deckWarn === 'function') deckWarn('175-torrent-entry:28', _); }
