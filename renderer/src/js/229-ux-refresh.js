  // ═══ UX refresh (Oct 2026 audit) ═══

  // Audio-only hides empty slots. A slot that is loaded after the mode was
  // switched on (or restored with it at launch) must show its card again —
  // before this the class was only refreshed when the mode itself toggled.
  function deckUxSyncAudioHidden() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      if (frames[i]) frames[i].classList.toggle('audio-hidden', !!audioOnly && !slots[i]);
    }
  }
  try {
    const __uxChrome = updateSlotChrome;
    updateSlotChrome = function() { if(!DeckPanelRuntime.owns('players'))return;
      const r = __uxChrome.apply(this, arguments);
      try { deckUxSyncAudioHidden(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:audioHidden', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:chrome', e); }

  // An empty queue showed its whole toolbox (Clean, Play 30m, Bulk select,
  // a "0:00 left" estimate and view filters) above the empty message. Tag the
  // panel while the queue truly has no items — a view filter that hides every
  // row keeps its controls so it can be cleared.
  function deckUxQueueEmptyMark() {
    const p = document.getElementById('queuePanel');
    if (p) p.classList.toggle('q-is-empty', !ytQueue.length);
  }
  try {
    deckHookAfter('renderQueue', '229-ux-refresh-queue-empty', () => { try { deckUxQueueEmptyMark(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:queueEmpty', e); } }, { order: 900 });
    deckUxQueueEmptyMark();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:queueHook', e); }

  // Queue toolbox in one row: Clean · Play 30m · Bulk select · Queue rules…
  // (they were three stacked rows above the list), the time estimate as a
  // quiet line under it. Bulk select keeps working: its bar is only moved.
  function deckUxArrangeQueueTools() {
    const panel=document.getElementById('queuePanel'),pop=document.querySelector('.queue-tools-pop');if(!panel||!pop)return;
    const section=(id,title)=>{let el=pop.querySelector('[data-queue-section="'+id+'"]');if(!el){el=document.createElement('section');el.className='q-options-section';el.dataset.queueSection=id;const h=document.createElement('h3');h.textContent=title;el.append(h);pop.insertBefore(el,pop.querySelector('[data-queue-section="playlists"]'));}return el;};
    const move=(el,host)=>{if(el&&el.parentElement!==host){const active=el.contains(document.activeElement)?document.activeElement:null;host.append(el);active?.focus({preventScroll:true});}};
    const actions=section('actions','Actions & tools'),filters=section('filters','Filter library');
    const grouping=section('grouping','Group & organize');
    panel.querySelectorAll(':scope > .q-head > .lg-ctl').forEach(el=>move(el,grouping));
    move(panel.querySelector(':scope > .q-head > .slot-dock-btn'),grouping);
    panel.querySelector(':scope > .q-head > #queueToolsBtn')?.removeAttribute('data-du-hidden');
    move(panel.querySelector(':scope > .du-queue-summary'),actions);
    move(document.getElementById('queueClearBtn'),actions);
    const est=panel.querySelector(':scope > .fx-queue-estimate');est?.querySelectorAll('button:not(.fx-deadline-btn)').forEach(button=>move(button,actions));
    move(document.getElementById('deck189Views-queue'),filters);
    const bulk=document.querySelector('.deck-bulk-bar[data-bulk-list="queue"]');
    if(bulk){const on=document.getElementById('queueList')?.classList.contains('deck-bulk-on');move(bulk,on?panel:actions);if(on&&bulk.nextElementSibling!==queueList)queueList.before(bulk);}
    const button=document.getElementById('queueToolsBtn'),view=typeof deck189ViewActive==='function'?deck189ViewActive('queue'):'',enabled=!!view;
    button?.classList.toggle('q-options-filtered',enabled);const aria='Library options'+(enabled?' \u00b7 filter active':'');if(button&&button.getAttribute('aria-label')!==aria)button.setAttribute('aria-label',aria);
    let status=panel.querySelector('.q-filter-status');if(!status){status=document.createElement('button');status.type='button';status.className='q-filter-status';status.title='Clear the Library view filter';status.addEventListener('click',()=>{deck189SetViewActive('queue','');deck189ViewsApply('queue');deckUxArrangeQueueTools();});queueList.before(status);}
    status.hidden=!enabled;const text='Filtered library \u00b7 clear';if(status.textContent!==text)status.textContent=text;
  }

  try {
    deckHookAfter('renderQueue', '229-ux-refresh-queue-tools', () => { try { deckUxArrangeQueueTools(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:queueTools', e); } }, { order: 910 });
    [0, 1500, 4000, 9000].forEach(ms => setTimeout(() => { try { deckUxArrangeQueueTools(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:queueToolsBoot', e); } }, ms));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:queueToolsHook', e); }

  document.addEventListener('click',e=>{if(!e.target.closest?.('.queue-tools-pop,#queuePanel>.deck-bulk-bar,.q-filter-status'))return;const bulk=e.target.closest('.deck-bulk-bar'),docking=!!e.target.closest('.slot-dock-btn');setTimeout(()=>{deckUxArrangeQueueTools();if(docking)deckCloseQueueTools();if(bulk&&queueList.classList.contains('deck-bulk-on')){deckCloseQueueTools();bulk.querySelector('button')?.focus({preventScroll:true});}},0);},true);
  document.addEventListener('change',e=>{if(e.target.closest?.('.queue-tools-pop'))queueMicrotask(deckUxArrangeQueueTools);});

  // Per-row Reset restored the HTML attribute value, which for many rows is
  // not the app's default (script sets the real one on load): resetting
  // "Resume last URL on launch" switched it off, UI scale went to 0.9.
  // Registered rows keep their declared default; others use the value a
  // brand-new profile shows (228-settings-defaults.js).
  try {
    const __uxDef = duSettingDefault;
    duSettingDefault = function(el) {
      if (el && !DECK_SET_ROWS.some(o => o.id === el.id) && Object.prototype.hasOwnProperty.call(DECK_SETTINGS_FRESH, el.id)) return DECK_SETTINGS_FRESH[el.id];
      return __uxDef.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:defaults', e); }

  // Settings: every row carried a reset icon, so nothing showed which
  // settings were actually changed. The icon now appears only on rows that
  // differ from their default (and doubles as the "customised" marker).
  function deckUxSetDiffers(el) {
    const v = duSettingValue(el), d = duSettingDefault(el);
    if (/^(checkbox|radio)$/.test(el.type)) {
      if (d === undefined || d === null) return false;
      return !!v !== (d === true || d === 1 || d === '1' || d === 'true' || d === 'on');
    }
    if (d === undefined || d === null) return false;
    return String(v) !== String(d);
  }
  function deckUxSetMark(row) {
    if (!row || !row.querySelector('.du-setting-reset')) return;
    const fields = [...row.querySelectorAll(':is(input,select,textarea)[id]')].filter(el => el.type !== 'hidden');
    let custom = false;
    try { custom = fields.some(deckUxSetDiffers); } catch (e) { custom = true; }
    row.classList.toggle('ux-set-custom', custom);
  }
  function deckUxSetMarkAll() {
    document.querySelectorAll('#settingsModal .row').forEach(row => { try { deckUxSetMark(row); } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:setMark', e); } });
  }
  try {
    const __uxSnap = duSettingsSnapshot;
    duSettingsSnapshot = function() {
      const r = __uxSnap.apply(this, arguments);
      // A hidden file picker (Backups ▸ Import) is not a setting: no reset row for it.
      document.querySelectorAll('#settingsModal [data-du-reset]').forEach(b => { const el = document.getElementById(b.dataset.duReset); if (el && el.type === 'file') b.remove(); });
      deckUxSetMarkAll();
      return r;
    };
    const onSet = (e) => { const t = e.target; if (t && t.closest && t.closest('#settingsModal')) deckUxSetMark(t.closest('.row')); };
    document.addEventListener('input', onSet); document.addEventListener('change', onSet);
    document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#settingsModal .du-setting-reset')) setTimeout(() => deckUxSetMark(e.target.closest('.row')), 0); });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:settingsReset', e); }
  try {
    Object.assign(window.__deck25, {
      uxSettingsCustom: () => [...document.querySelectorAll('#settingsModal .row.ux-set-custom')].map(r => [...r.querySelectorAll(':is(input,select,textarea)[id]')].map(el => ({ id: el.id, value: duSettingValue(el), def: duSettingDefault(el) })))
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:api', e); }

  // Local files: the slot picker and other "Slot N · …" labels showed the raw
  // file name ("Big.Buck.Bunny.2008.1080p.mp4") while the card, queue and
  // Continue watching show the cleaned title. Use the same friendly title.
  try {
    const __uxSdl = slotDisplayLabel;
    slotDisplayLabel = function(i) {
      const r = __uxSdl.apply(this, arguments);
      try {
        const st = slots[i];
        if (st && !st.customLabel && /^file:/i.test(String(st.url || '')) && typeof deckFriendlyLabel === 'function') {
          const f = deckFriendlyLabel(st.url, st.label || r);
          if (f) return String(f).slice(0, 60);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:slotLabel', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:slotLabelHook', e); }

  // Library sections spent a whole row on a lone "Bulk select" button under
  // their title. It now sits in the section's title row (after Resume all /
  // Clear …); switching it on still opens the full action row underneath.
  function deckUxBulkIntoTitles() {
    document.querySelectorAll('#libraryBody .reel > .deck-bulk-bar[data-bulk-list]').forEach(bar => {
      const label = bar.parentElement.querySelector(':scope > .reel-label');
      if (label) { bar.classList.add('ux-in-title'); label.append(bar); }
    });
  }
  try {
    let pend = 0;
    const kick = () => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; try { deckUxBulkIntoTitles(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:bulkTitles', e); } }); };
    if (typeof deckBodyObserve === 'function') deckBodyObserve(muts => { if (muts.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && n.classList && n.classList.contains('deck-bulk-bar')))) kick(); });
    [500, 2000, 6000].forEach(ms => setTimeout(kick, ms));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('229-ux-refresh:bulkTitlesHook', e); }
