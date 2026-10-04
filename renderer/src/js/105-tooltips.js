  // ═══ Tooltips for the compact controls that had none ═══
  // The slot popup is rows of terse buttons (+, −, ←, 15, 1.25×, fill…) and
  // the layout picker is bare digits. Each gets a tooltip built from its
  // row's label; anything not special-cased reads "Row: value".
  (function() {
    const ARROW = { '←': 'Pan left', '→': 'Pan right', '↑': 'Pan up', '↓': 'Pan down' };
    function tipFor(row, txt, popupTitle) {
      const r = String(row || '').trim(), t = String(txt || '').trim();
      const rl = r.toLowerCase();
      if (/^\d$/.test(t) && (!r || /slot|stream|layout/i.test(r + ' ' + popupTitle))) return t + (t === '1' ? ' stream' : ' streams side by side');
      switch (rl) {
        case 'quality': return t === 'Auto' ? 'Quality: automatic (adapts to your connection)' : 'Quality: ' + t;
        case 'speed': return 'Playback speed ' + t;
        case 'captions': return /on/i.test(t) ? 'Captions on' : 'Captions off';
        case 'up-next':
          if (t === 'Auto') return 'Up next: decide automatically when this ends';
          if (t === 'On') return 'Up next: always continue with the next suggestion';
          if (t === 'Off') return 'Up next: stop when this ends';
          if (/next/i.test(t)) return 'Play the next suggestion now';
          break;
        case 'sleep':
          if (t === 'Off') return 'Sleep timer off';
          if (/^\d+$/.test(t)) return 'Stop this slot in ' + t + ' minutes';
          if (t === '…') return 'Custom sleep time…';
          break;
        case 'extras':
          if (/like/i.test(t)) return 'Like this video on YouTube';
          if (/chapters/i.test(t)) return 'Show this video’s chapters';
          if (/details/i.test(t)) return 'Video details: description, stats, links';
          if (/subscribe/i.test(t)) return 'Subscribe / unsubscribe to this channel';
          if (/recap/i.test(t)) return 'Recap: jump to the moments chat went wild';
          break;
        case 'zoom':
          if (t === 'fit') return 'Fit: show the whole picture';
          if (t === 'fill') return 'Fill: crop to fill the slot';
          if (t === 'stretch') return 'Stretch to the slot’s shape';
          if (t === '+') return 'Zoom in';
          if (t === '−' || t === '-') return 'Zoom out';
          if (t === '1:1') return 'Reset zoom';
          break;
        case 'pan': if (ARROW[t]) return ARROW[t]; if (t === '×' || t === '0') return 'Reset pan'; break;
        case 'name': return 'Give this slot a custom name';
        case 'color': if (t === '×') return 'Remove the slot colour'; break;
        case 'duck':
          if (t === 'Auto') return 'Ducking: automatic level';
          if (/%$/.test(t)) return 'While another slot speaks, lower this one to ' + t;
          break;
      }
      if (ARROW[t]) return ARROW[t];
      if (!r) return '';
      return r + ': ' + t;
    }
    function decorate(popup) {
      try {
        const head = popup.querySelector('.slot-popup-title');
        const pt = head ? head.textContent : '';
        popup.querySelectorAll('.slot-popup-opts').forEach((opts) => {
          let lab = opts.previousElementSibling ? opts.previousElementSibling.textContent : '';
          if (!lab.trim() && opts.classList.contains('dk-speeds')) lab = 'Speed';
          opts.querySelectorAll('button').forEach((b) => {
            if (b.hasAttribute('title') || b.hasAttribute('data-tip') || b.hasAttribute('aria-label')) return;
            const tip = tipFor(lab, b.textContent, pt);
            if (tip) b.title = tip;
          });
        });
      } catch (e) {}
    }
    let t = 0;
    new MutationObserver((muts) => {
      if (t) return;
      const hit = muts.some(m => m.addedNodes.length && ((m.target.closest && m.target.closest('.slot-popup, .set-nav, #favChips')) || Array.from(m.addedNodes).some(n => n.classList && (n.classList.contains('slot-popup') || n.classList.contains('set-nav')))));
      if (!hit) return;
      t = requestAnimationFrame(() => { t = 0; document.querySelectorAll('.slot-popup').forEach(decorate); settingsNav(); favRemove(); });
    }).observe(document.body, { childList: true, subtree: true });
    // Settings sidebar: short tab names ("AI") get their full section name.
    function settingsNav() {
      document.querySelectorAll('.set-nav-item:not([title])').forEach((b) => {
        const n = b.textContent.trim();
        b.title = n === 'AI' ? 'AI features' : 'Jump to ' + n;
      });
    }
    // Favorite chips: hovering opens the inspector (visible tips are stripped
    // there on purpose), so the × is labelled for screen readers.
    function favRemove() {
      document.querySelectorAll('#favChips .chip > .remove:not([aria-label])').forEach((b) => b.setAttribute('aria-label', 'Remove from favorites'));
    }
  })();
