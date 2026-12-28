  // ═══ Library panel inline search filter ═══
  (function initLibrarySearch() {
    let query = '';
    let applying = false;

    function ensureBar() {
      const panel = document.getElementById('queuePanel');
      const list = document.getElementById('queueList');
      if (!panel || !list) return null;
      let wrap = document.getElementById('queueSearchWrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'queueSearchWrap';
        wrap.className = 'q-search-wrap';
        wrap.innerHTML =
          '<span class="q-search-ic" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
              '<circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>' +
            '</svg>' +
          '</span>' +
          '<input type="search" id="queueSearch" class="q-search" placeholder="Search library…" aria-label="Search library" autocomplete="off" spellcheck="false">' +
          '<span class="q-search-count" id="queueSearchCount" hidden></span>' +
          '<button type="button" class="q-search-clear" id="queueSearchClear" title="Clear search (Esc)" aria-label="Clear library search" hidden>×</button>';
        const input = wrap.querySelector('#queueSearch');
        const clearBtn = wrap.querySelector('#queueSearchClear');
        input.addEventListener('input', () => {
          query = input.value || '';
          applyFilter();
        });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && input.value) {
            e.preventDefault();
            e.stopPropagation();
            input.value = '';
            query = '';
            applyFilter();
          }
        });
        clearBtn.addEventListener('click', () => {
          input.value = '';
          query = '';
          applyFilter();
          input.focus({ preventScroll: true });
        });
      }
      // Keep directly above #queueNowPlaying / #queueList (below .fx-queue-estimate / .q-filter-status).
      const anchor = document.getElementById('queueSortBar') || document.getElementById('queueNowPlaying') || list;
      if (wrap.parentElement !== panel || wrap.nextElementSibling !== anchor) {
        const active = document.activeElement === wrap.querySelector('#queueSearch');
        const selStart = active ? document.activeElement.selectionStart : null;
        const selEnd = active ? document.activeElement.selectionEnd : null;
        anchor.before(wrap);
        if (active) {
          const inp = wrap.querySelector('#queueSearch');
          if (inp) {
            inp.focus({ preventScroll: true });
            if (selStart != null && selEnd != null) {
              try { inp.setSelectionRange(selStart, selEnd); } catch (_) {}
            }
          }
        }
      }
      // Inline sort bar directly under search, above #queueNowPlaying / #queueList.
      let sortBar = document.getElementById('queueSortBar');
      if (!sortBar) {
        sortBar = document.createElement('div');
        sortBar.id = 'queueSortBar';
        sortBar.className = 'q-sort-bar';
        sortBar.innerHTML =
          '<span class="q-sort-ic" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
              '<path d="M3 6h14M3 12h10M3 18h6M17 10v10M14 17l3 3 3-3"></path>' +
            '</svg>' +
          '</span>' +
          '<span class="q-sort-lbl">Sort</span>' +
          '<select id="queueInlineSort" class="q-sort-select" aria-label="Sort library and groups" title="Sort library items and groups">' +
            '<option value="default">Default order</option>' +
            '<option value="added-newest">Newest added</option>' +
            '<option value="added-oldest">Earliest added</option>' +
            '<option value="newest">Newest uploaded</option>' +
            '<option value="oldest">Oldest uploaded</option>' +
            '<option value="alpha">A → Z</option>' +
            '<option value="alpha-desc">Z → A</option>' +
          '</select>';
        const sel = sortBar.querySelector('#queueInlineSort');
        sel.addEventListener('change', () => {
          if (typeof lgSetSort === 'function') lgSetSort('queue', sel.value);
        });
        sel.addEventListener('click', (e) => e.stopPropagation());
      }
      const sortAnchor = document.getElementById('queueNowPlaying') || list;
      if (sortBar.parentElement !== panel || sortBar.nextElementSibling !== sortAnchor) {
        sortAnchor.before(sortBar);
      }
      const sortSel = sortBar.querySelector('#queueInlineSort');
      if (sortSel && typeof lgSort === 'function') {
        const cur = lgSort('queue');
        if (sortSel.value !== cur) sortSel.value = cur;
      }
      return wrap;
    }

    function buildGroupLabels(list) {
      const map = new WeakMap();
      const heads = list.querySelectorAll(':scope > .lg-head');
      heads.forEach((h) => {
        const label = (h.querySelector('.lg-name')?.textContent || h.textContent || '').trim().toLowerCase();
        if (!label || !Array.isArray(h._lgItems)) return;
        for (const row of h._lgItems) {
          const prev = map.get(row);
          map.set(row, prev ? prev + ' ' + label : label);
        }
      });
      return map;
    }

    function rowMatches(row, idx, terms, groupLabels, byUrl) {
      const rowUrl = row._qurl || '';
      const it = (rowUrl && byUrl && byUrl.get(rowUrl)) || (typeof ytQueue !== 'undefined' && ytQueue[idx]) || null;
      const url = rowUrl || (it && it.url) || '';
      let vinfo = null;
      try { if (url && typeof deckVinfoGet === 'function') vinfo = deckVinfoGet(url); } catch (_) {}
      const hay = [
        it && it.label,
        row.querySelector('.q-label')?.textContent,
        row.querySelector('.q-meta')?.textContent,
        vinfo && vinfo.title,
        vinfo && vinfo.channel,
        url,
        groupLabels.get(row)
      ].filter(Boolean).join(' ').toLowerCase();
      for (const term of terms) {
        if (!hay.includes(term)) return false;
      }
      return true;
    }

    function applyFilter() {
      if (applying) return;
      const wrap = ensureBar();
      const list = document.getElementById('queueList');
      if (!wrap || !list) return;
      try { if (typeof deckMotionLists !== 'undefined') deckMotionLists.get('queue')?.cancel?.(); } catch (_) {}
      applying = true;
      try {
        const trimmed = query.trim();
        const terms = trimmed ? trimmed.toLowerCase().split(/\s+/).filter(Boolean) : [];
        const active = terms.length > 0;
        const countEl = wrap.querySelector('#queueSearchCount');
        const clearBtn = wrap.querySelector('#queueSearchClear');

        if (!active) {
          const wasActive = list.classList.contains('q-search-active');
          const empty = list.querySelector(':scope > .q-search-empty');
          if (clearBtn) clearBtn.hidden = !query.length;
          if (countEl) countEl.hidden = true;
          if (!wasActive && !empty) return;
          list.classList.remove('q-search-active');
          const allRows = (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el && el.matches && el.matches('.queue-item'));
          allRows.forEach((row) => row.classList.remove('q-search-hide'));
          if (empty) empty.remove();
          if (typeof deck189HideEmptyGroups === 'function') deck189HideEmptyGroups(list);
          if (typeof perfScanSoon === 'function') perfScanSoon();
          return;
        }

        if (typeof DeckWindowedList !== 'undefined' && typeof DeckWindowedList.restoreWithin === 'function') {
          DeckWindowedList.restoreWithin(list);
        }

        const rows = (typeof DeckWindowedList !== 'undefined' ? DeckWindowedList.children(list) : Array.from(list.children)).filter(el => el && el.matches && el.matches('.queue-item'));
        const groupLabels = buildGroupLabels(list);
        const byUrl = new Map();
        if (typeof ytQueue !== 'undefined' && Array.isArray(ytQueue)) {
          for (const q of ytQueue) if (q && q.url && !byUrl.has(q.url)) byUrl.set(q.url, q);
        }
        let matched = 0;
        let total = 0;

        rows.forEach((row, idx) => {
          const viewHidden = row.style.display === 'none';
          if (!viewHidden) total++;
          const ok = !viewHidden && rowMatches(row, idx, terms, groupLabels, byUrl);
          row.classList.toggle('q-search-hide', !ok);
          if (ok) matched++;
        });

        list.classList.toggle('q-search-active', true);
        if (typeof deck189HideEmptyGroups === 'function') deck189HideEmptyGroups(list);

        if (clearBtn) clearBtn.hidden = false;
        if (countEl) {
          countEl.hidden = false;
          countEl.textContent = matched + '/' + total;
        }

        let empty = list.querySelector(':scope > .q-search-empty');
        if (matched === 0 && rows.length > 0) {
          if (!empty) {
            empty = document.createElement('div');
            empty.className = 'q-search-empty';
            const msg = document.createElement('span');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'Clear search';
            btn.addEventListener('click', () => {
              const inp = document.getElementById('queueSearch');
              if (inp) { inp.value = ''; inp.focus({ preventScroll: true }); }
              query = '';
              applyFilter();
            });
            empty.append(msg, btn);
            list.appendChild(empty);
          }
          const msg = empty.querySelector('span');
          if (msg) msg.textContent = 'No library items match "' + trimmed.slice(0, 60) + '".';
        } else if (empty) {
          empty.remove();
        }
      } catch (e) {
        if (typeof deckWarn === 'function') deckWarn('292-library-search', e);
      } finally {
        applying = false;
      }
    }

    window.deckLibrarySearchFilter = function(val) {
      const wrap = ensureBar();
      const inp = wrap && wrap.querySelector('#queueSearch');
      if (typeof val === 'string') {
        query = val;
        if (inp) inp.value = val;
      }
      applyFilter();
      return {
        query,
        active: !!query.trim(),
        visible: document.querySelectorAll('#queueList > .queue-item:not(.q-search-hide)').length
      };
    };

    try {
      if (typeof deckHookAfter === 'function') {
        deckHookAfter('renderQueue', '292-library-search', () => applyFilter(), { order: 950 });
      }
    } catch (e) {
      if (typeof deckWarn === 'function') deckWarn('292-library-search:hook', e);
    }

    // Re-apply after grouping updates or view-filter toggles.
    try {
      const origApply = typeof lgApply === 'function' ? lgApply : null;
      if (origApply) {
        lgApply = function(id) {
          const r = origApply.apply(this, arguments);
          if (id === 'queue') applyFilter();
          return r;
        };
      }
    } catch (_) {}

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => applyFilter(), { once: true });
    } else {
      ensureBar();
      [0, 500, 1800].forEach(ms => setTimeout(() => applyFilter(), ms));
    }
  })();
