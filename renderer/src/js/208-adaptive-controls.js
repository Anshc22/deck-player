  // Shared controls stay in their original DOM positions: overflow uses proxies,
  // so panel modules and embedded chat keep their event bindings and lifetimes.
  const DU = { heads:new Set(), panels:new Set(), raf:0, menu:null, drawer:'', focus:null, modalStack:[], settings:new WeakMap(), workspace:'default', restoring:false };
  function duButton(text, label, run, size) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'du-btn'; b.dataset.size = size || 'sm';
    b.textContent = text; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', e => { e.stopPropagation(); run(e); }); return b;
  }
  function duEmpty(icon, message, action, run) {
    const e = document.createElement('div'); e.className = 'du-empty';
    const mark = document.createElement('span'); mark.className = 'du-empty-mark'; mark.textContent = icon; mark.setAttribute('aria-hidden','true');
    const p = document.createElement('p'); p.textContent = message; e.append(mark,p);
    if (action) e.appendChild(duButton(action,action,run,'md')); return e;
  }
  function duScale() { return Math.max(.6,Math.min(2,parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale')) || 1)); }
  function duLabel(el) { return el.getAttribute('aria-label') || el.title || el.textContent.trim() || String(el.id || '').replace(/([a-z])([A-Z])/g,'$1 $2'); }
  function duMenuClose() {
    if (!DU.menu) return;
    const { el, opener } = DU.menu; DU.menu = null; el.remove(); opener?.setAttribute('aria-expanded','false');
    if (opener?.isConnected) opener.focus({preventScroll:true});
  }
  function duMenuOpen(opener, controls) {
    duMenuClose(); const el = document.createElement('div'); el.className = 'du-menu'; el.setAttribute('role','dialog'); el.setAttribute('aria-label',duLabel(opener));
    controls.forEach(source => {
      if (source.matches('button')) {
        const proxy = duButton(duLabel(source),duLabel(source),() => { duMenuClose(); source.click(); }); proxy.disabled = source.disabled; el.appendChild(proxy);
      } else if (source.matches('select,input')) {
        const lab = document.createElement('label'); const name = document.createElement('span'); name.textContent = duLabel(source);
        const copy = source.cloneNode(true); copy.removeAttribute('id'); copy.removeAttribute('data-du-hidden'); copy.value = source.value;
        if ('checked' in source) copy.checked = source.checked;
        copy.setAttribute('aria-label',duLabel(source)); copy.addEventListener('input',() => { source.value = copy.value; if ('checked' in source) source.checked = copy.checked; source.dispatchEvent(new Event('input',{bubbles:true})); });
        copy.addEventListener('change',() => { source.value = copy.value; if ('checked' in source) source.checked = copy.checked; source.dispatchEvent(new Event('change',{bubbles:true})); });
        lab.append(name,copy); el.appendChild(lab);
      } else {
        // Groups may contain labels, saved-view controls, or grouping selectors.
        Array.from(source.querySelectorAll('button,select,input')).forEach(child => {
          if(child.hidden||child.closest('[hidden]'))return;
          if (child.matches('button')) { const b = duButton(duLabel(child),duLabel(child),() => { duMenuClose(); child.click(); }); b.disabled = child.disabled; el.appendChild(b); }
          else {
            const label = document.createElement('label'); label.textContent = duLabel(child);
            const copy = child.cloneNode(true); copy.removeAttribute('id'); copy.value = child.value; copy.checked = child.checked; copy.setAttribute('aria-label',duLabel(child));
            copy.addEventListener('change',() => { child.value = copy.value; child.checked = copy.checked; child.dispatchEvent(new Event('change',{bubbles:true})); }); label.appendChild(copy); el.appendChild(label);
          }
        });
      }
    });
    el.appendChild(duButton('Close menu','Close menu',duMenuClose)); document.body.appendChild(el);
    const r = opener.getBoundingClientRect(); el.style.left = Math.max(8,Math.min(innerWidth-el.offsetWidth-8,r.left))+'px';
    el.style.top = Math.max(8,Math.min(innerHeight-el.offsetHeight-8,r.bottom+4))+'px';
    DU.menu = {el,opener}; opener.setAttribute('aria-expanded','true'); el.querySelector('button,select,input')?.focus();
  }
  document.addEventListener('pointerdown',e => { if (DU.menu && !DU.menu.el.contains(e.target) && !DU.menu.opener.contains(e.target)) duMenuClose(); },true);
  document.addEventListener('keydown',e => { if (e.key === 'Escape' && DU.menu) { e.preventDefault(); e.stopImmediatePropagation(); duMenuClose(); } },true);
  function duToolbar(head) {
    if (!head || DU.heads.has(head)) return;
    DU.heads.add(head); head.classList.add('du-head','du-toolbar');
    const b = duButton('⋯','More '+(head.closest('#queuePanel')?'queue':head.closest('#chatPanel')?'chat':head.closest('#relatedPanel')?'Up next':'library')+' actions',() => duMenuOpen(b,Array.from(head.children).filter(c => c.hasAttribute('data-du-hidden'))));
    b.classList.add('du-overflow'); b.setAttribute('aria-haspopup','dialog'); b.setAttribute('aria-expanded','false'); b.hidden = true; head.appendChild(b);
    DU.resize.observe(head); duSchedule();
  }
  function duSchedule() { if (!DU.raf) DU.raf = requestAnimationFrame(duMeasure); }
  // The drawer tabs are fixed to the viewport but belong to the stage: keep
  // them on its vertical centre so they never sit on the link row or library.
  function duPlaceEdges() {
    // Native panels and PiP have their own controls. Scrolling them must not
    // force layout of the hidden main-window stage or its drawer tabs.
    if (DECK25_SECONDARY || deckPipModePage()) return;
    const stage = document.getElementById('stage');
    const r = stage && stage.getBoundingClientRect();
    const center = r && r.height > 0 ? r.top + r.height / 2 : innerHeight * 0.42;
    // The tabs follow the stage, but scrolling the library can put its centre
    // above the viewport. Clamp them below the titlebar so they stay reachable.
    for (const id of ['duQueueEdge','duChatEdge']) {
      const b = document.getElementById(id);
      if (!b) continue;
      const h = b.offsetHeight || 72;
      const top = Math.round(Math.max(48 + h / 2, Math.min(innerHeight - 8 - h / 2, center)));
      b.style.top = top + 'px';
    }
  }
  let duEdgeRaf = 0;
  function duEdgesSoon() { if (!duEdgeRaf) duEdgeRaf = requestAnimationFrame(() => { duEdgeRaf = 0; duPlaceEdges(); }); }
  function duMeasure() {
    DU.raf = 0; const scale = duScale();
    duPlaceEdges();
    const narrow = innerWidth / scale < 840 && !document.body.classList.contains('mini-mode') && !deckPipModePage();
    document.body.classList.toggle('du-window-narrow',narrow);
    if (!narrow && DU.drawer) duDrawer('');
    // Reset our own hiding before collecting natural widths, then write once.
    const heads = Array.from(DU.heads).filter(h => h.isConnected && h.getClientRects().length);
    heads.forEach(h => { Array.from(h.children).forEach(c => c.removeAttribute('data-du-hidden')); });
    const plans = heads.map(h => {
      const b = h.querySelector(':scope > .du-overflow'); const width = h.clientWidth;
      // Section headers wrap their hint under the title by design; measuring
      // them as a single row would hide their controls for no reason.
      if(h.closest('.du-chat-empty') || h.matches('.reel-label,#queuePanel > .q-head'))return {b,hide:[]};
      const controls = Array.from(h.children).filter(c => c !== b && getComputedStyle(c).display !== 'none' && !c.matches('.du-drawer-close,.du-drawer-title') && !(h.matches('.chat-header') && c.matches('.chat-tabs,.lay-grip')));
      const sizes = controls.map(c => Math.ceil(c.getBoundingClientRect().width));
      const css = getComputedStyle(h); const available = width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const gap = parseFloat(css.columnGap) || 8; let total = sizes.reduce((a,v) => a+v,0)+gap*Math.max(0,controls.length-1);
      const hide = [];
      if (total > available) {
        total += 28*scale+gap;
        for (let i=controls.length-1;i>=0 && total>available;i--) {
          if (!controls[i].matches('button,select,input,label,.lg-ctl,.lg-controls,.deck189-views,.du-library-actions,.lib-view-controls')) continue;
          hide.push(controls[i]); total -= sizes[i]+gap;
        }
      }
      return {b,hide};
    });
    const panelPlans = Array.from(DU.panels).filter(p => p.isConnected).map(p => ({p,width:p.getBoundingClientRect().width/scale}));
    plans.forEach(({b,hide}) => { hide.forEach(c => c.setAttribute('data-du-hidden','')); if(b) b.hidden = !hide.length; });
    heads.forEach(h => h.querySelectorAll('.lg-mode').forEach(s => {if(!s.closest('[data-du-hidden]'))lgFitControl(s);}));
    panelPlans.forEach(({p,width}) => { const size = width < 220 ? 'tiny' : width < (p.matches('.screen-frame')?360:300) ? 'narrow' : 'wide'; if(p.dataset.duWidth !== size) p.dataset.duWidth = size; });
    layReelSizeSoon();
    duPlaceEdges();
  }
  DU.resize = new ResizeObserver(entries => { if (entries.some(e => { const w = e.contentRect.width; if(e.target._duWidth === w) return false; e.target._duWidth = w; return true; })) duSchedule(); });
  // The queue normally folds to a rail when it is empty. A drawer is an
  // explicit "show me the queue", so lift that state while it is open and put
  // it back on close (the rail class would otherwise hide the whole list).
  function duDrawerRestore() {
    const st = DU.railState; if (!st) return; DU.railState = null;
    document.body.classList.toggle('queue-rail',st.rail);
    document.body.classList.toggle('queue-hidden',st.hidden);
  }
  function duDrawer(which) {
    if (which === DU.drawer) which = '';
    duDrawerRestore();
    DU.drawer = which; document.body.classList.toggle('du-drawer-queue',which==='queue'); document.body.classList.toggle('du-drawer-chat',which==='chat');
    document.getElementById('duQueueEdge')?.setAttribute('aria-expanded',String(which==='queue')); document.getElementById('duChatEdge')?.setAttribute('aria-expanded',String(which==='chat'));
    document.querySelector('.du-drawer-scrim')?.remove();
    document.querySelectorAll('.du-drawer-close').forEach(b => b.remove());
    if (which) {
      const p = document.getElementById(which==='queue'?'queuePanel':'chatPanel');
      if (!p) { DU.drawer = ''; document.body.classList.remove('du-drawer-queue','du-drawer-chat'); return; }
      DU.focus = document.activeElement;
      const scrim = duButton('','Close panel drawer',() => duDrawer('')); scrim.className = 'du-drawer-scrim'; document.body.appendChild(scrim);
      if (which === 'queue') { DU.railState = {rail:document.body.classList.contains('queue-rail'),hidden:document.body.classList.contains('queue-hidden')}; document.body.classList.remove('queue-rail','queue-hidden'); }
      if (which === 'chat') p.classList.remove('du-chat-empty');
      const head = p.querySelector('.q-head, .chat-header');
      if (head) {
        if (which === 'chat' && !head.querySelector('.du-drawer-title')) { const t = document.createElement('span'); t.className = 'du-drawer-title'; t.textContent = 'Chat'; head.appendChild(t); }
        const x = duButton('✕','Close '+(which==='queue'?'queue':'chat')+' panel',() => duDrawer('')); x.classList.add('du-drawer-close'); head.appendChild(x);
        x.focus({preventScroll:true});
      }
    }
    else if (DU.focus?.isConnected) { DU.focus.focus({preventScroll:true}); DU.focus = null; }
    duSchedule();
  }
  if (!(typeof DeckPanelRuntime !== 'undefined' && DeckPanelRuntime && DeckPanelRuntime.secondary)) {
    for (const [kind,id,name] of [['queue','duQueueEdge','Library'],['chat','duChatEdge','Chat']]) {
      const b = duButton(name,'Open '+name.toLowerCase()+' drawer',() => duDrawer(kind)); b.id=id; b.classList.add('du-edge'); b.setAttribute('aria-expanded','false'); b.setAttribute('aria-controls',kind==='queue'?'queuePanel':'chatPanel'); document.body.appendChild(b);
    }
  }
  window.addEventListener('resize',duSchedule);
  window.addEventListener('scroll',duEdgesSoon,{passive:true});
  new MutationObserver(duSchedule).observe(document.documentElement,{attributes:true,attributeFilter:['style','class']});
  document.addEventListener('keydown',e => { if(e.key==='Escape' && DU.drawer && !uaTopDialog()) { e.preventDefault(); duDrawer(''); } },true);

  // Modal focus ownership covers static dialogs and dynamically mounted sheets.
  const duModalRecords = new WeakMap(); let duLastOpener = null;
  document.addEventListener('pointerdown',e => { if(e.target.closest('button,a,[role=button]')) duLastOpener=e.target.closest('button,a,[role=button]'); },true);
  function duFocusable(box) { return Array.from(box.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])')).filter(e => e.getClientRects().length && !e.closest('[inert]')); }
  function duModalSync() {
    const open = Array.from(document.querySelectorAll('.modal-backdrop.open,dialog[open]')).filter(el => el.getClientRects().length);
    const removed = DU.modalStack.filter(el => !open.includes(el));
    removed.reverse().forEach(el => { const r = duModalRecords.get(el); if(r?.opener?.isConnected && r.opener.getClientRects().length) r.opener.focus({preventScroll:true}); duModalRecords.delete(el); });
    DU.modalStack = DU.modalStack.filter(el => open.includes(el));
    open.forEach(el => {
      if (duModalRecords.has(el)) return;
      const box = el.querySelector(':scope > .set-shell, :scope > .modal') || el;
      if (box !== el && el.getAttribute('role') === 'dialog') {
        el.removeAttribute('role'); el.removeAttribute('aria-modal'); el.removeAttribute('aria-labelledby');
      }
      const opener = !el.contains(document.activeElement) && document.activeElement !== document.body ? document.activeElement : duLastOpener;
      duModalRecords.set(el,{opener}); DU.modalStack.push(el);
      box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true');
      const title = box.querySelector('h1,h2,h3');
      if(!box.hasAttribute('aria-label') && !box.hasAttribute('aria-labelledby')) { if(title) { if(!title.id) title.id='du-dialog-title-'+DU.modalStack.length+'-'+Date.now(); box.setAttribute('aria-labelledby',title.id); } else box.setAttribute('aria-label','Deck dialog'); }
      setTimeout(() => { if(el.isConnected && !el.contains(document.activeElement)) (duFocusable(box)[0] || box).focus({preventScroll:true}); },0);
      if(el.id==='settingsModal') setTimeout(duSettingsSnapshot,160);
    });
  }
  document.addEventListener('keydown',e => {
    if(e.isComposing || e.keyCode===229) return;
    if(e.key==='Escape' && !e._deckDialogClosing && !DU.menu) { const top=uaTopDialog(); if(top) {
      // A search field in front of a long list clears itself first, and active inline
      // rename forms / open context menus own Escape before the outer dialog closes.
      const field=e.target?.closest?.('.deck-select-search-wrap');
      if(field && field.querySelector('.deck-select-search')?.value) return;
      if(e.target?.closest?.('#tvRenameForm') || top.querySelector('#tvRenameInput')) return;
      if(e.target?.id==='trQ' && e.target.value) return;
      if(document.querySelector('.deck-ctx-menu')) return;
      e.preventDefault();e.stopImmediatePropagation();uaClose(top);return;} }
    if(e.key!=='Tab') return;
    if(e.defaultPrevented) return;
    // The cached stack owns opener restoration; continuous updates can delay
    // its maintenance. Only a currently open dialog may own a keyboard event.
    const modal = DU.menu?.el?.isConnected ? DU.menu.el : uaTopDialog(); if(!modal) return;
    const focus = duFocusable(modal); if(!focus.length) { e.preventDefault(); return; }
    const at = focus.indexOf(document.activeElement);
    if(at<0 || (!e.shiftKey && at===focus.length-1) || (e.shiftKey && at===0)) { e.preventDefault(); focus[e.shiftKey?focus.length-1:0].focus(); }
  },true);
  // Name late-created icon buttons without replacing explicit accessible names.
  function duNames(root) {
    const glyph = {'×':'Close','✕':'Close','▶':'Play','⏵':'Play','⏸':'Pause','⋯':'More actions','…':'More actions','+':'Add','−':'Decrease','↑':'Move up','↓':'Move down','⧉':'Copy','★':'Favorite','☆':'Favorite','↻':'Reload','⚙':'Settings','◀':'Previous','›':'Next','‹':'Previous'};
    const nodes = (root.matches?.('button,[role="button"]')?[root]:[]).concat(Array.from(root.querySelectorAll?.('button,[role="button"]') || []));
    nodes.forEach(b => {
      if(b.hasAttribute('aria-label') && !b.dataset.duNamed) return;
      const text = b.textContent.trim();
      if(!/[\p{L}\p{N}]{2}/u.test(text)) {
        const name = b.title || b.getAttribute('data-tip') || glyph[text] || b.id.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/Btn$|Toggle$/,'') || 'Options';
        if(b.getAttribute('aria-label')!==name) b.setAttribute('aria-label',name);
        if(b.dataset.duNamed!=='1') b.dataset.duNamed='1';
      }
    });
  }
  function duSettingValue(el) { return /^(checkbox|radio)$/.test(el.type)?el.checked:el.value; }
  function duSettingDefault(el) {
    const registered = DECK_SET_ROWS.find(o => o.id===el.id);
    return registered ? registered.def : el.tagName==='SELECT' ? Array.from(el.options).find(o => o.defaultSelected)?.value || el.options[0]?.value : /^(checkbox|radio)$/.test(el.type) ? el.defaultChecked : el.defaultValue;
  }
  function duSettingReset(el) {
    const value = duSettingDefault(el);
    if(/^(checkbox|radio)$/.test(el.type)) el.checked=!!value; else el.value=value??'';
    el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function duResetButton(label, run) {
    const b = duButton('', label, run);
    b.setAttribute('data-no-action-icon', '');
    b.innerHTML = typeof deckIcon === 'function' ? deckIcon('undo') : '\u21ba';
    b.classList.add('du-setting-reset'); b.dataset.iconOnly='1';
    return b;
  }
  function duSettingsSnapshot() {
    const rows = new Map();
    document.querySelectorAll('#settingsModal :is(input,select,textarea)[id]').forEach(el => {
      if(el.type==='hidden') return;
      const row = el.closest('.row'); if(!row) return;
      // Rule-builder inputs are a temporary form, not persisted settings.
      if (row.classList.contains('rule-builder')) return;
      DU.settings.set(el,duSettingValue(el)); row.classList.remove('du-setting-changed');
      if(!rows.has(row)) rows.set(row,[]);
      rows.get(row).push(el);
    });
    rows.forEach((fields,row) => {
      // One reset for a multi-control row (quiet hours, paired limits), not
      // one icon per input. Single-control rows keep their per-field reset
      // and its data-du-reset hook.
      if (fields.length > 1) {
        row.querySelectorAll('[data-du-reset]').forEach(b => b.remove());
        if (row.querySelector('[data-du-reset-row]')) return;
        const name = row.querySelector(':scope > label')?.childNodes[0]?.textContent?.trim() || 'this row';
        const b = duResetButton('Reset ' + name + ' to defaults', () => fields.forEach(duSettingReset));
        b.dataset.duResetRow = '1'; row.appendChild(b);
        return;
      }
      const el = fields[0];
      if (row.querySelector('[data-du-reset="'+el.id+'"]')) return;
      const label = 'Reset ' + (document.querySelector('label[for="' + el.id + '"]')?.childNodes[0]?.textContent?.trim() || el.id) + ' to default';
      const b = duResetButton(label, () => duSettingReset(el));
      b.dataset.duReset=el.id; row.appendChild(b);
    });
    duSchedule();
  }
  function duSettingsChanged(e) { const el=e.target; if(el.closest?.('#settingsModal') && DU.settings.has(el)) el.closest('.row')?.classList.toggle('du-setting-changed',duSettingValue(el)!==DU.settings.get(el)); }
  document.addEventListener('input',duSettingsChanged); document.addEventListener('change',duSettingsChanged);
  deckSettingsOnCommit(document.getElementById('settingsSave'), duSettingsSnapshot);

  // Contextual shortcut guide is shown only for the duration of the key hold.
  let duHelpKey = false;
  function duHelpClose() { duHelpKey=false; document.getElementById('duShortcutHold')?.remove(); }
  document.addEventListener('keydown',e => {
    if(!(e.key==='?' || e.code==='Slash'&&e.shiftKey) || e.ctrlKey || e.altKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable || e.target.closest?.('.lg-head')) return;
    e.preventDefault(); e.stopImmediatePropagation(); if(duHelpKey) return; duHelpKey=true;
    const region = e.target.closest('#queuePanel,#library,#chatPanel,.screen-frame');
    const kind = region?.id==='queuePanel'?'Queue':region?.id==='library'?'Library':region?.id==='chatPanel'?'Chat':'Player';
    const el=document.createElement('aside'); el.id='duShortcutHold'; el.className='du-shortcuts'; el.setAttribute('role','status');
    const h=document.createElement('h3'); h.textContent=kind+' shortcuts · release ? to close'; el.appendChild(h);
    const dl=document.createElement('dl'); const rows = kind==='Queue' ? [['Alt + ↑ / ↓','Move focused item'],['Enter','Play focused item'],['Shift + F10','Item actions']] : kind==='Chat' ? [['End','Jump to latest'],['Ctrl + K','Search commands and saved content']] : [['Alt + 1 … 9','Focus slot'],['Space','Play / pause'],['Ctrl + K','Commands and saved content'],['Ctrl + Alt + G','Cycle smart grid']];
    rows.forEach(([key,label]) => { const dt=document.createElement('dt'),dd=document.createElement('dd'); dt.textContent=key; dd.textContent=label; dl.append(dt,dd); }); el.appendChild(dl); document.body.appendChild(el);
  },true);
  document.addEventListener('keyup',e => { if(e.code==='Slash' || e.key==='?' || e.key==='Shift') duHelpClose(); },true); window.addEventListener('blur',duHelpClose);

  let duInitialNamed = false;
  let duModalDirty = true;
  const duPendingNameRoots = new Set();
  const DU_TOOLBAR_SEL = '.q-head,.chat-header,.library-head,.reel-label';
  const DU_ICON_BTN_SEL = 'button[title]:not([aria-label]),[role="button"][title]:not([aria-label])';
  const DU_BADGE_SEL = '.q-count:not(.du-badge),.q2-live:not(.du-badge),.watched-badge:not(.du-badge),.content-tag:not(.du-badge),.dk-ac-src em:not(.du-badge),.lg-count:not(.du-badge)';
  const DU_RELEVANT_SEL = '.q-head,.chat-header,.library-head,.reel-label,.screen-frame,.modal,.modal-backdrop,.set-shell,dialog,#queuePanel,#relatedPanel,#chatPanel,#library,.q-count,.q2-live,.watched-badge,.content-tag,.lg-count,.dk-ac-src';
  function duRelevantNode(n) { try { return !!(n.matches?.(DU_RELEVANT_SEL) || n.querySelector?.(DU_RELEVANT_SEL)); } catch (e) { return true; } }
  function duAddPendingRoot(n) {
    if (duPendingNameRoots.size > 200) {
      for (const el of duPendingNameRoots) { if (!el.isConnected) duPendingNameRoots.delete(el); }
      while (duPendingNameRoots.size > 200) duPendingNameRoots.delete(duPendingNameRoots.values().next().value);
    }
    duPendingNameRoots.add(n);
  }
  function duApplyBadges(root) {
    if (root.matches?.(DU_BADGE_SEL)) root.classList.add('du-badge');
    root.querySelectorAll?.(DU_BADGE_SEL).forEach(el => el.classList.add('du-badge'));
  }
  function duWire() {
    // Dynamic dialogs leave the DOM on close. The shared observer and Sets
    // must release them rather than retaining each old dialog and its contents.
    for(const set of [DU.heads,DU.panels]) for(const el of set) if(!el.isConnected) { DU.resize.unobserve(el); set.delete(el); }
    document.querySelectorAll('#queuePanel > .q-head,#relatedPanel > .q-head,#chatPanel > .chat-header,#library > .library-head,#library .reel-label').forEach(duToolbar);
    document.querySelectorAll('#queuePanel,#relatedPanel,#chatPanel,#library,.screen-frame,.modal,.set-shell').forEach(p => { if(!DU.panels.has(p)) { DU.panels.add(p); p.classList.add('du-panel'); DU.resize.observe(p); } });
    const duBoot = !duInitialNamed;
    const nameRoots = Array.from(duPendingNameRoots);
    if (!duInitialNamed) {
      duInitialNamed = true;
      duPendingNameRoots.clear();
      duNames(document);
    } else if (duPendingNameRoots.size) {
      for (const root of duPendingNameRoots) { if (root.isConnected) duNames(root); }
      duPendingNameRoots.clear();
    }
    if (duBoot || duModalDirty) { duModalSync(); duModalDirty = false; }
    if (nameRoots.length) {
      for (const root of nameRoots) {
        if (!root.isConnected) continue;
        duApplyBadges(root);
      }
    } else {
      document.querySelectorAll(DU_BADGE_SEL).forEach(el => el.classList.add('du-badge'));
    }
  }
  let duWireT=0;
  deckBodyObserve(records => {
    let needWire = false;
    const targetCache = new Map();
    for (const r of records) {
      if (r.type === 'attributes') {
        if (r.attributeName === 'title') duNames(r.target);
        else if (!duModalDirty && (r.target.tagName === 'DIALOG' || r.target.classList?.contains('modal-backdrop'))) { needWire = true; duModalDirty = true; }
      } else if (r.type === 'childList') {
        let tc = targetCache.get(r.target);
        if (!tc) {
          const inVodList = !!r.target.closest?.('#vodBrowser .vb-grid, #vodBrowser .vb-pager, #vodBrowser .vb-picks, #vodBrowser .vb-live');
          const inVod = !inVodList && !!r.target.closest?.('#vodMerged');
          const inToolbar = !inVodList && !inVod && !!r.target.matches?.(DU_TOOLBAR_SEL);
          tc = { inVodList, inVod, inToolbar };
          targetCache.set(r.target, tc);
        }
        const { inVodList, inVod, inToolbar } = tc;
        if (inVodList) continue;
        let relevant = inToolbar;
        const candidates = [];
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (inVod) { duNames(n); continue; }
          if (duRelevantNode(n)) {
            relevant = true;
            candidates.push(n);
          } else if (inToolbar) {
            candidates.push(n);
          } else {
            try {
              if (n.matches?.(DU_ICON_BTN_SEL) || n.querySelector?.(DU_ICON_BTN_SEL) || (n.tagName === 'BUTTON' && !n.hasAttribute('aria-label'))) duNames(n);
              if (n.matches?.(DU_BADGE_SEL) || n.querySelector?.(DU_BADGE_SEL)) duApplyBadges(n);
            } catch (_) { /* naming/badge only */ }
          }
          if (!duModalDirty) {
            try { if (n.matches?.('.modal,.modal-backdrop,dialog,.set-shell') || n.querySelector?.('.modal,.modal-backdrop,dialog')) duModalDirty = true; } catch (e) { /* naming only */ }
          }
        }
        if (!inVod && !relevant) for (const n of r.removedNodes) { if (n.nodeType === 1 && duRelevantNode(n)) { relevant = true; break; } }
        if (!inVod && relevant) {
          needWire = true;
          for (const n of candidates) duAddPendingRoot(n);
        }
      }
    }
    if (needWire) { clearTimeout(duWireT); duWireT = setTimeout(duWire, 80); }
  },{attributes:['class','title','open']});
  duWire(); duSchedule();
  Object.assign(window.__deck25 || (window.__deck25={}),{ adaptiveMeasure:duMeasure, adaptiveDrawer:duDrawer, adaptiveState:() => ({drawer:DU.drawer,narrow:document.body.classList.contains('du-window-narrow'),panels:Array.from(DU.panels).map(p => [p.id || p.dataset.slot,p.dataset.duWidth])}) });
