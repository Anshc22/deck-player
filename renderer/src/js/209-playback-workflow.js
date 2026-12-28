  // Queue, slot, chat and library controls built on the shared UI primitives.
  let duQueueRevealSequence=0;
  function duQueueMove(from,to) {
    if(from<0 || to<0 || from>=ytQueue.length || to>=ytQueue.length || from===to) return false;
    const current=ytQueue[ytQueueIndex], item=ytQueue.splice(from,1)[0]; ytQueue.splice(to,0,item);
    ytQueueIndex=Math.max(0,ytQueue.indexOf(current)); saveQueue(); renderQueue();
    const sequence=++duQueueRevealSequence,inputRevision=duLibraryInputRevision;
    // Render reconciliation restores the old list scroll on the next frame.
    // Reveal the moved row afterwards, unless a newer input has taken over.
    requestAnimationFrame(()=>{
      if(sequence!==duQueueRevealSequence||inputRevision!==duLibraryInputRevision)return;
      const at=ytQueue.indexOf(item);if(at<0)return;
      const row=deckQueueRows()[at];
      row?.querySelector('.du-grip')?.focus({preventScroll:true});deckScrollRowWithin(queueList,row);
    });
    return true;
  }
  function duQueuePaint() {
    if(!ytQueue.length) {
      if(!queueList.querySelector('.du-empty')) { queueList.replaceChildren(duEmpty('☷','Queue empty — add a video, audio file, or channel.','Add current',() => document.getElementById('queueAddBtn').click())); }
      return;
    }
    const watchSnapshot=deckWatchSnapshot();
    deckQueueRows().forEach((row,i) => {
      if(!row.querySelector('.du-grip')) {
        const grip=duButton('⠿','Move item '+(i+1)+' · Alt+Up or Alt+Down',() => row.focus()); grip.classList.add('du-grip'); grip.draggable=true; row.appendChild(grip);
        grip.addEventListener('dragstart',e => { e.stopImmediatePropagation(); e.dataTransfer.setData('application/x-deck-qreorder',String(i)); e.dataTransfer.setData('application/x-deck-du-order',String(i)); e.dataTransfer.setData('text/plain',ytQueue[i]?.url || ''); e.dataTransfer.effectAllowed='copyMove'; },true);
        row.tabIndex=0;
        row.addEventListener('keydown',e => {
          if(e.altKey && ['ArrowUp','ArrowDown'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); duQueueMove(i,i+(e.key==='ArrowUp'?-1:1)); }
          else if(e.key==='Enter' && e.target===row) { e.preventDefault(); playQueueIndex(i); }
        });
        row.addEventListener('dragover',e => { if(!Array.from(e.dataTransfer.types).includes('application/x-deck-du-order'))return; e.preventDefault(); e.stopImmediatePropagation(); const after=e.clientY>row.getBoundingClientRect().top+row.offsetHeight/2; document.querySelectorAll('.du-drop-before,.du-drop-after').forEach(el => el.classList.remove('du-drop-before','du-drop-after')); row.classList.add(after?'du-drop-after':'du-drop-before'); },true);
        row.addEventListener('drop',e => {
          if(!Array.from(e.dataTransfer.types).includes('application/x-deck-du-order'))return;
          e.preventDefault(); e.stopImmediatePropagation(); const from=Number(e.dataTransfer.getData('application/x-deck-du-order')),after=row.classList.contains('du-drop-after');
          const to=Math.max(0,Math.min(ytQueue.length-1,i+(after?1:0)-(from<i || from===i&&after?1:0))); duQueueMove(from,to);
        },true);
      }
      const acts=row.querySelector('.q2-acts') || row;
      acts.querySelectorAll('button').forEach(b => { if(b.title==='Play')b.classList.add('du-row-play'); if(b.title==='Remove')b.classList.add('du-row-remove'); });
      if(!acts.querySelector('.du-row-more')) { const more=duButton('⋯','Actions for '+(ytQueue[i]?.label || 'queue item'),() => duMenuOpen(more,Array.from(acts.querySelectorAll('button')).filter(b => b!==more && !b.matches('.du-row-play,.du-row-remove,.du-grip,.lt-transcribe')))); more.classList.add('du-row-more'); acts.appendChild(more); }
      const media=row.querySelector('.q2-media');
      if(media && !media.querySelector('.watched-bar')) { const html=deckWatchedBar(ytQueue[i]?.url,watchSnapshot); if(html)media.insertAdjacentHTML('beforeend',html); }
      if(row.classList.contains('current') && !row.querySelector('.du-playing')) { const p=document.createElement('span'); p.className='du-playing'; p.textContent='▶'; p.title='Playing'; p.setAttribute('aria-label','Playing'); row.querySelector('.q-label')?.prepend(p); }
      const item=ytQueue[i], title=deckVinfoGet(item.url)?.title; row.classList.toggle('du-meta-pending',!title && /^https?:/.test(item.label || '') && !/channel/.test(item.kind || ''));
    });
  }
  deckHookAfter('renderQueue','209-accessible-queue',duQueuePaint,{order:deckWrapperOrder()});
  document.addEventListener('dragend',() => { document.querySelectorAll('.du-drop-before,.du-drop-after').forEach(el => el.classList.remove('du-drop-before','du-drop-after')); document.querySelectorAll('[data-du-drop]').forEach(el => el.removeAttribute('data-du-drop')); });
  // Card actions occupy real layout space. In particular, a floating button
  // at the top-right must not sit over Continue's Remove/Finished controls.
  // Native button cards keep the shared external button, over an empty slot,
  // so adding More does not introduce another nested button.
  let duCardMore=null,duCardTarget=null;
  const duCardMoreSize=new ResizeObserver(() => {if(duCardMore && !duCardMore.hidden)duCardMorePlace();});
  function duCardUrl(card) {return card?.dataset.url || card?.dataset.tipUrl || card?.dataset.dragUrl || card?.dataset.ckey || card?._it?.url;}
  function duCardMenu(card,url,more) {
    if(!card?.isConnected || !url)return;
    // Keyboard on a pill without a visible More: open under the pill itself.
    const r=(more.hidden || !more.getClientRects().length ? card : more).getBoundingClientRect();
    deckCtxOpen(r.left,r.bottom,{url,title:card.querySelector('.cc-label,.label,.rel-title')?.textContent || card.title || url});
  }
  // Pills (favorites, recent) reserve no space for More: a spacer left blank
  // gaps in every hovered pill and, in width-capped pills, pushed More past
  // the pill onto its neighbour. More overlays the label's tail instead (the
  // label fades under it), just before the pill's trailing controls.
  function duChipSlot(card) {
    return { isConnected:true, getBoundingClientRect() {
      const r=card.getBoundingClientRect(),size=Math.max(18,Math.min(r.height-6,28));
      const label=card.querySelector(':scope > .label'),lr=label?.getBoundingClientRect();
      let edge=r.right-6;
      if(lr) for(const k of card.children) {
        if(k===label)continue;const kr=k.getBoundingClientRect();
        if(kr.width && kr.left>lr.left+1)edge=Math.min(edge,kr.left);
      }
      const left=Math.max(r.left+4,edge-size-2),top=r.top+(r.height-size)/2;
      // Never over the pill's middle (where clicks play it): short pills get
      // no hover More — right-click / Shift+F10 open the same menu.
      if(!lr || left<=r.left+r.width/2 || left<lr.left+Math.min(lr.width/2,size))return {left:0,top:0,width:0,height:0,right:0,bottom:0,x:0,y:0};
      return {left,top,width:size,height:size,right:left+size,bottom:top+size,x:left,y:top};
    } };
  }
  function duCardOver(card) {document.querySelectorAll('.du-more-over').forEach(c => {if(c!==card)c.classList.remove('du-more-over');});card?.classList.add('du-more-over');}
  function duCardMorePlace() {
    const t=duCardTarget;
    if(!duCardMore || !t?.card.isConnected || !t.anchor.isConnected) {if(duCardMore)duCardMore.hidden=true;duCardOver(null);return;}
    const r=t.anchor.getBoundingClientRect();
    if(!r.width || !r.height || r.bottom<=0 || r.top>=innerHeight || r.right<=0 || r.left>=innerWidth) {duCardMore.hidden=true;duCardOver(null);return;}
    duCardMore.style.left=r.left+'px'; duCardMore.style.top=r.top+'px';
    duCardMore.style.width=r.width+'px'; duCardMore.style.height=r.height+'px';
  }
  function duCardActions(card) {
    if(!card || card.closest('#queueList') || card.classList.contains('du-btn'))return;
    const url=duCardUrl(card);
    if(!url)return;
    const label='Actions for '+(card.querySelector('.cc-label,.label,.rel-title')?.textContent || card.title || 'item').slice(0,100);
    if(card.matches('.continue-card,.rel-item') && card.tagName!=='BUTTON') {
      let acts=card.querySelector(':scope > .du-card-actions,:scope > .rel-acts');
      if(!acts) {acts=document.createElement('div');acts.className='du-card-actions';card.appendChild(acts);}
      else acts.classList.add('du-card-actions');
      card.querySelectorAll(':scope > .cc-done,:scope > .cc-reveal,:scope > .cc-x,:scope > .wl-check').forEach(b => acts.appendChild(b));
      let more=acts.querySelector('.du-card-more');
      if(!more) {more=duButton('⋯',label,e => {
        // Renderer reconciliation can keep a control while replacing its
        // containing card. Resolve the live card when activated.
        const b=e.currentTarget,live=b.closest('.continue-card,.rel-item');duCardMenu(live,duCardUrl(live),b);
      });more.classList.add('du-card-more');acts.appendChild(more);}
      // Late decorators can add controls; keep More last without replacing
      // their nodes or losing the existing click handlers.
      if(acts.lastElementChild!==more)acts.appendChild(more);
      return more;
    }
    let anchor;
    if(card.matches('.chip')) anchor=duCardTarget?.card===card?duCardTarget.anchor:duChipSlot(card);
    else {
      anchor=card.querySelector(':scope > .du-card-anchor');
      if(!anchor) {anchor=document.createElement('span');anchor.className='du-card-anchor';anchor.setAttribute('aria-hidden','true');card.appendChild(anchor);}
    }
    if(duCardTarget?.card!==card) {duCardMoreSize.disconnect();duCardMoreSize.observe(card);if(anchor instanceof Element)duCardMoreSize.observe(anchor);}
    duCardTarget={card,url,anchor};duCardOver(card.matches('.chip')?card:null);
    if(!duCardMore) {duCardMore=duButton('⋯','Item actions',() => {const t=duCardTarget;if(t)duCardMenu(t.card,t.url,duCardMore);});duCardMore.classList.add('du-card-more','du-card-floating');document.body.appendChild(duCardMore);}
    if(card.closest('#favChips'))duCardMore.dataset.favPreviewUrl=url;else duCardMore.removeAttribute('data-fav-preview-url');
    duCardMore.hidden=false;duCardMore.setAttribute('aria-label',label);duCardMorePlace();return duCardMore;
  }
  function duContinueActions() {document.querySelectorAll('#continueList .continue-card,#wlList .continue-card,#relatedList .rel-item').forEach(duCardActions);}
  renderContinue=deckHookable('renderContinue',renderContinue);
  renderWL=deckHookable('renderWL',renderWL);
  renderRelated=deckHookable('renderRelated',renderRelated);
  deckHookAfter('renderContinue','209-continue-actions',duContinueActions,{order:deckWrapperOrder()});
  deckHookAfter('renderWL','209-watch-later-actions',duContinueActions,{order:deckWrapperOrder()});
  deckHookAfter('renderRelated','209-related-actions',duContinueActions,{order:deckWrapperOrder()});
  duContinueActions();
  document.addEventListener('focusin',e => { const card=e.target.closest('.continue-card,.chip,.rel-item'); if(card) {if(card.matches('.continue-card,.rel-item') && duCardMore)duCardMore.hidden=true;duCardActions(card);} });
  document.addEventListener('pointerover',e => { const card=e.target.closest('.continue-card,.chip,.rel-item'); if(card)duCardActions(card); });
  document.addEventListener('scroll',() => {
    if(!duCardMore)return;
    const card=duCardTarget?.card;
    // A live preview can change height and trigger scroll anchoring while
    // the pointer remains on its favorite. Keep More attached to that card.
    const keep=duCardMore.matches(':hover') || duCardMore.matches(':focus-visible') || card?.matches(':hover') || card?.contains(document.activeElement);
    duCardMore.hidden=!keep;if(keep)duCardMorePlace();else duCardOver(null);
  },true);
  window.addEventListener('resize',duCardMorePlace);
  const duCardHide = () => { if (duCardMore && !duCardMore.hidden) { duCardMore.hidden = true; duCardOver(null); } };
  document.addEventListener('mouseleave', duCardHide);
  window.addEventListener('blur', duCardHide);
  document.addEventListener('pointerover',e => {
    if (!duCardMore) return;
    if (e.target && (e.target.tagName === 'IFRAME' || e.target.tagName === 'WEBVIEW')) { duCardHide(); return; }
    if (!e.target.closest('.chip,.du-card-floating') && !duCardMore.matches(':focus-visible')) { duCardHide(); }
  });
  document.addEventListener('keydown',e => { if((e.key==='F10'&&e.shiftKey)||e.key==='ContextMenu') { const card=e.target.closest('.queue-item,.continue-card,.chip,.rel-item'); if(card) { e.preventDefault(); if(card.matches('.queue-item'))card.querySelector('.du-row-more')?.click(); else duCardActions(card)?.click(); } } },true);

  function duSlotDropTargets() {
    frames.forEach((frame,i) => {
      if(!frame)return;
      frame.addEventListener('dragover',e => { if(!e.dataTransfer || !Array.from(e.dataTransfer.types).some(t => /deck|text\/plain|Files/.test(t)))return; const message=slots[i]?'Replace slot '+(i+1):'Add to slot '+(i+1); if(frame.dataset.duDrop!==message)frame.dataset.duDrop=message; });
      frame.addEventListener('dragleave',e => { if(!frame.contains(e.relatedTarget))frame.removeAttribute('data-du-drop'); }); frame.addEventListener('drop',() => frame.removeAttribute('data-du-drop'));
      frame.addEventListener('pointerenter',() => { if(localStorage.getItem('deck_mouse_audio_focus')==='1' && slots[i]) { setActiveSlot(i); } });
    });
  }
  function duSlotPaint() {
    const n = typeof layoutCount === 'number' ? layoutCount : frames.length;
    for (let i = 0; i < n; i++) {
      if (slots[i]) continue;
      const box=screens[i]?.querySelector('.dk-empty');if(!box)continue;
      if (box.querySelector('.dk-home') || !homeOn()) { box.querySelector('.du-mini-popular')?.remove(); continue; }
      const scale = duScale(), cw = box.clientWidth, ch = box.clientHeight;
      const width = cw / scale, height = ch / scale;
      const key = Math.round(cw) + 'x' + Math.round(ch);
      if(width>=200 && width<560 && height>=230 && box.dataset.duMiniSkip!==key) {
        homePopularFetch(); const item=HOME.popular[0]; let mini=box.querySelector('.du-mini-popular');
        if(item) { if(!mini) {mini=document.createElement('div');mini.className='du-mini-popular';box.appendChild(mini);} mini.removeAttribute('aria-label'); if(mini.dataset.url!==item.url){mini.dataset.url=item.url;mini.innerHTML=homeCard(item);} }
        else if(HOME.popularBusy && !mini) {mini=document.createElement('div');mini.className='du-mini-popular';mini.setAttribute('aria-label','Loading popular live stream');deck191SkelCards(mini,1);box.appendChild(mini);}
        else if(!HOME.popularBusy) mini?.remove();
        // The single card is only an extra: if the empty state (title, four
        // actions, hint) plus the card no longer fits, drop it rather than
        // clipping the slot. Remember the size so a repaint does not loop.
        if(mini && box.scrollHeight>box.clientHeight+1) { mini.remove(); box.dataset.duMiniSkip=key; }
      } else box.querySelector('.du-mini-popular')?.remove();
    }
  }
  duSlotDropTargets();
  // FLIP only changes the presentation. Slot swaps still use the existing
  // snapshot/teardown/restore path, including resume positions and audio state.
  function duFlipWrap(fn) {
    return function() {
      const before=frames.map(f => f?.getBoundingClientRect()); const result=fn.apply(this,arguments);
      const mo=window.__deckMotion,anim=mo?!mo.off():!matchMedia('(prefers-reduced-motion: reduce)').matches,st=mo?mo.style():'slide';
      if(anim&&st!=='fade')requestAnimationFrame(() => { frames.forEach((f,i) => { const a=before[i],b=f?.getBoundingClientRect();if(!a?.width || !b?.width || !b.height || !a.height)return; const x=a.left-b.left,y=a.top-b.top;if(Math.abs(x)+Math.abs(y)+Math.abs(a.width-b.width)+Math.abs(a.height-b.height)<2)return; f.getAnimations().forEach(a => a.cancel());f.animate([{transform:'translate('+x+'px,'+y+'px) scale('+a.width/b.width+','+a.height/b.height+')',transformOrigin:'top left'},{transform:'none',transformOrigin:'top left'}],{duration:mo?mo.ms(160):160,easing:'ease-out'}); }); });
      duSchedule(); return result;
    };
  }
  applyLayout=duFlipWrap(applyLayout); deckSwapSlots=duFlipWrap(deckSwapSlots); deckMoveSlot=duFlipWrap(deckMoveSlot);
  playersEl.addEventListener('pointerdown',e => {if(e.target.closest('.grid-handle,.slot-dock-handle'))frames.forEach(f => f?.getAnimations().forEach(a => a.cancel()));},true);

  // Chat font/density controls and a stable jump-to-latest button.
  deckSettingsSelect({id:'setChatFontSize',key:'deck_chat_font_px',def:'13',section:'Chat',label:'Chat font size',options:[['11','Small · 11'],['13','Default · 13'],['15','Large · 15'],['18','Extra large · 18']],onChange:() => duChatStyle()});
  deckSettingsSelect({id:'setChatDensity',key:'deck_chat_density',def:'comfortable',section:'Chat',label:'Chat spacing',options:[['compact','Compact'],['comfortable','Comfortable'],['relaxed','Relaxed']],onChange:() => duChatStyle()});
  deckSettingsToggle({id:'setMouseAudioFocus',key:'deck_mouse_audio_focus',def:false,section:'Audio',label:'Audio focus follows the mouse',hint:'Hover a loaded slot to hear its audio. Manual mutes remain in effect.',onChange:on => {if(on)deckSetAudioFocus('solo');}});
  function duChatStyle() { const p=document.getElementById('chatPanel'); if(!p)return; const font=Number(localStorage.getItem('deck_chat_font_px'))||13,density=localStorage.getItem('deck_chat_density')||'comfortable'; p.style.setProperty('--du-chat-font',Math.max(11,Math.min(18,font))+'px');p.style.setProperty('--du-chat-pad',density==='compact'?'1px':density==='relaxed'?'8px':'4px');p.style.setProperty('--du-chat-leading',density==='compact'?'1.3':'1.55'); }
  const duChatPanel=document.getElementById('chatPanel') || document.createElement('div');let duChatExpanded=false;
  window.__deckChatExpand = () => { duChatExpanded = true; duChatPanel.classList.remove('du-chat-empty'); duSchedule(); };
  const duExpand=duButton('Chat ›','Expand empty chat',() => {duChatExpanded=true;duChatPanel.classList.remove('du-chat-empty');duSchedule();});duExpand.classList.add('du-chat-expand');duChatPanel.querySelector('.chat-header')?.appendChild(duExpand);
  const duLatest=duButton('↓ Latest','Jump to latest chat messages',() => { deckChatResume(deckChatScroller());duLatest.hidden=true; });duLatest.classList.add('du-chat-latest');duLatest.hidden=true;duChatPanel.appendChild(duLatest);
  function duChatLatest() { const sc=deckChatScroller(),hidden=!sc || sc.scrollHeight-sc.scrollTop-sc.clientHeight<120;if(duLatest.hidden!==hidden)duLatest.hidden=hidden; }
  duChatPanel.addEventListener('scroll',duChatLatest,true);
  duChatPanel.addEventListener('keydown',e => { if(e.key==='End' && !/INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();duLatest.click();} });
  function duChatPaint() {
    const readable=slots.some(s => s && /^(twitch|twitch-vod|youtube|youtube-channel|kick|kick-vod|dgg)$/.test(s.parsed?.kind || s.kind || ''));
    if(readable)duChatExpanded=false;
    const isEmpty=!readable&&!duChatExpanded&&DU.drawer!=='chat';
    if(duChatPanel.classList.contains('du-chat-empty')!==isEmpty)duChatPanel.classList.toggle('du-chat-empty',isEmpty);
    if(isEmpty||(typeof chatVisible!=='undefined'&&!chatVisible&&DU.drawer!=='chat')) { if(!duLatest.hidden)duLatest.hidden=true; return; }
    duChatLatest();
  }
  duChatStyle();

  // Shared library tools apply to each reel while preserving its source order.
  const duLibrary=document.getElementById('library') || document.createElement('div');duLibrary.classList.add('du-library-shared');
  // A saved/workspace scroll belongs to the request that scheduled it. Input
  // arriving before its deferred write makes the reader's new position win.
  let duLibraryInputRevision=0;
  const duLibraryInput=()=>{duLibraryInputRevision++;};
  for(const type of ['wheel','touchstart','touchmove','pointerdown','keydown'])window.addEventListener(type,duLibraryInput,{capture:true,passive:true});
  window.addEventListener('pointermove',e=>{if(e.buttons)duLibraryInput();},{capture:true,passive:true});
  const duLibTools=document.createElement('div');duLibTools.className='du-library-tools';duLibTools.innerHTML='<label>Sort <select id="duLibrarySort" aria-label="Sort library"><option value="default">Original order</option><option value="added-newest">Newest added</option><option value="added-oldest">Earliest added</option><option value="newest">Newest uploaded</option><option value="oldest">Oldest uploaded</option><option value="title">A → Z</option><option value="title-desc">Z → A</option><option value="duration">Duration</option></select></label><label>Group <select id="duLibraryGroup" aria-label="Group library"><option value="platform">Platform / channel</option><option value="off">None</option><option value="ai">AI topic tree</option><option value="ai-format">AI format / topic</option></select></label><label>View <select id="duLibraryView" aria-label="Library view"><option value="reels">Reels</option><option value="grid">Cards</option></select></label><button type="button" id="duLibraryGroupsToggle">Collapse all sections</button><button type="button" id="duLibraryRefine" hidden>Re-sort with AI</button>';
  duLibrary.querySelector('.library-head')?.insertAdjacentElement('afterend',duLibTools);
  function duLibraryGroupControls(){
    const toggle=document.getElementById('duLibraryGroupsToggle'),refine=document.getElementById('duLibraryRefine');if(!toggle||!refine)return;
    const heads=[...document.querySelectorAll('#continueList > .lg-head,#wlList > .lg-head')],visible=heads.filter(h=>!h.classList.contains('lg-hidden')&&h.style.display!=='none');
    toggle.hidden=!heads.length;const label=visible.some(h=>h.getAttribute('aria-expanded')==='true')?'Collapse all sections':'Expand all sections';if(toggle.textContent!==label)toggle.textContent=label;
    refine.hidden=!['continue','watchlater'].some(id=>lgMode(id).startsWith('ai'));refine.disabled=LGRP.aiBusy;
  }
  duLibTools.querySelector('#duLibraryGroupsToggle').addEventListener('click',()=>{
    const heads=[...document.querySelectorAll('#continueList > .lg-head,#wlList > .lg-head')],closed=heads.filter(h=>!h.classList.contains('lg-hidden')&&h.style.display!=='none').some(h=>h.getAttribute('aria-expanded')==='true');
    for(const id of ['continue','watchlater']){const box=LGRP.lists[id]?.container();if(box){lgSetCollapsed(id,[...box.querySelectorAll(':scope > .lg-head')].map(h=>h.dataset.lgKey),closed);lgApply(id);}}
    duLibraryGroupControls();
  });
  duLibTools.querySelector('#duLibraryRefine').addEventListener('click',()=>{
    if(LGRP.aiBusy)return;const ids=['continue','watchlater'].filter(id=>lgMode(id).startsWith('ai'));
    hsAiCategoriesClear([...new Set(ids.flatMap(id=>(LGRP.lists[id]?.lastIds||[]).map(hsAiEntryKey)).filter(Boolean))]);LGRP.aiNext=0;LGRP.aiDone.clear();ids.forEach(lgApply);
  });
  let duLastSort = 'default', duLastView = '';
  function duLibraryApply() {
    if(!duLibrary.isConnected)return;
    const sort=document.getElementById('duLibrarySort').value,view=document.getElementById('duLibraryView').value;
    duLibrary.dataset.duGroup=document.getElementById('duLibraryGroup').value;
    const viewChanged = view !== duLastView;
    duLastView = view;
    duLibrary.classList.toggle('du-library-grid',view==='grid');
    if (sort === 'default' && duLastSort === 'default' && !viewChanged) {
      duLibraryGroupControls();
      return;
    }
    duLastSort = sort;
    document.querySelectorAll('#library .continue-list,#library .reel-list,#library .fav-group-items,#library .fav-group').forEach(list => {
      const cards=Array.from(list.children).filter(e => e.matches('.continue-card,.chip'));
      if(!cards.length)return;
      if(sort==='default') {if(!Object.values(LGRP.lists).some(l => l.container()===list))cards.forEach(c => c.style.removeProperty('order'));return;}
      // Group headers already define contiguous runs through CSS order. Sort
      // within each run so the shared sort cannot detach a card from its group.
      const ordered=Array.from(list.children).sort((a,b) => (+a.style.order||0)-(+b.style.order||0));let run=[];
      function flush() { if(sort!=='default') {const positions=run.map(c => c.style.order);const u=e => e.dataset.tipUrl||e.dataset.dragUrl||e.dataset.ckey||e.dataset.url;const pub=e => {const v=deckVinfoGet(u(e));return Number(v?.pubMs||v?.dateMs)||0;};const idxMap=new Map(run.map((c,i)=>[c,i]));run.sort((a,b) => { if(sort==='added-newest'){return idxMap.get(b)-idxMap.get(a);}if(sort==='added-oldest'){return idxMap.get(a)-idxMap.get(b);}if(sort==='newest'){return (pub(b)-pub(a))||(a.querySelector('.cc-label,.label')?.textContent||a.title).localeCompare(b.querySelector('.cc-label,.label')?.textContent||b.title,undefined,{sensitivity:'base',numeric:true});}if(sort==='oldest'){return ((pub(a)||Number.MAX_SAFE_INTEGER)-(pub(b)||Number.MAX_SAFE_INTEGER))||(a.querySelector('.cc-label,.label')?.textContent||a.title).localeCompare(b.querySelector('.cc-label,.label')?.textContent||b.title,undefined,{sensitivity:'base',numeric:true});}if(sort==='duration'){const duration=e => {const v=deckVinfoGet(u(e));return Number(v?.durSec||v?.dur)||0;};return duration(a)-duration(b);}if(sort==='title-desc'){return(b.querySelector('.cc-label,.label')?.textContent||b.title).localeCompare(a.querySelector('.cc-label,.label')?.textContent||a.title,undefined,{sensitivity:'base',numeric:true});}return(a.querySelector('.cc-label,.label')?.textContent||a.title).localeCompare(b.querySelector('.cc-label,.label')?.textContent||b.title,undefined,{sensitivity:'base',numeric:true});});run.forEach((c,i) => c.style.order=positions[i]||String(i));}run=[]; }
      ordered.forEach(c => {if(cards.includes(c))run.push(c);else flush();});flush();lgAcceptLayout(list);
    });
    duLibraryGroupControls();layReelSizeSoon();
  }
  duLibTools.addEventListener('change',e => { if(e.target.id==='duLibraryGroup') {['continue','watchlater'].forEach(id => lgSetMode(id,e.target.value));}else if(e.target.id==='duLibrarySort'){const lgMap={default:'default','added-newest':'added-newest','added-oldest':'added-oldest',newest:'newest',oldest:'oldest',title:'alpha','title-desc':'alpha-desc'};const mapped=lgMap[e.target.value]||'default';if(typeof lgSetSort==='function')['continue','watchlater'].forEach(id => lgSetSort(id,mapped));else if(e.target.value==='default')['continue','watchlater'].forEach(lgApply);}duLibraryApply();duLibraryPersist(); });
  let duLibPaintT=0;const duLibBody=document.getElementById('libraryBody');if(duLibBody)new MutationObserver((recs) => {if(document.getElementById('duLibrarySort')?.value==='default'&&!recs.some(r=>r.target.id==='continueList'||r.target.id==='wlList'))return;clearTimeout(duLibPaintT);duLibPaintT=setTimeout(duLibraryApply,100);}).observe(duLibBody,{childList:true,subtree:true});
  function duLibrarySnapshot() { const scroll={};document.querySelectorAll('#library,#libraryBody,#library .continue-list,#library .reel-list').forEach(el => {if(el.id)scroll[el.id]=[el.scrollLeft,el.scrollTop];});return {collapsed:lcAll(),fav:localStorage.getItem(LG_FAV_KEY),groups:lgStore(),scroll,sort:document.getElementById('duLibrarySort')?.value||'default',group:document.getElementById('duLibraryGroup')?.value||'platform',view:document.getElementById('duLibraryView')?.value||'reels',search:document.getElementById('librarySearch')?.value||''}; }
  function duLibraryRestore(state) {
    if(!state || !duLibrary.isConnected)return; DU.restoring=true;const sequence=DU.libraryRestoreSeq=(DU.libraryRestoreSeq||0)+1,inputRevision=duLibraryInputRevision;
    try {lcSave(state.collapsed||{});lcWire();if(state.fav)localStorage.setItem(LG_FAV_KEY,state.fav);else localStorage.removeItem(LG_FAV_KEY);lgFavPaint();if(state.groups)lgSave(state.groups);lgApplyAllSoon();
      ['Sort','Group','View'].forEach(s => {const el=document.getElementById('duLibrary'+s),value=state[s.toLowerCase()];if(value&&Array.from(el.options).some(o => o.value===value))el.value=value;});
      const search=document.getElementById('librarySearch');if(search){search.value=state.search||'';search.dispatchEvent(new Event('input',{bubbles:true}));}
      duLibraryApply();
      requestAnimationFrame(() => {
        if(sequence!==DU.libraryRestoreSeq)return;
        if(inputRevision===duLibraryInputRevision)Object.entries(state.scroll||{}).forEach(([id,pos]) => {
          const el=document.getElementById(id);
          if(el&&Array.isArray(pos)){el.scrollLeft=Number(pos[0])||0;el.scrollTop=Number(pos[1])||0;}
        });
        DU.restoring=false;
      });
    }catch(e){DU.restoring=false;deckWarn('library.restore',e);}
  }
  function duLibraryStates() {
    if (typeof deckJsonCacheGet === 'function') {
      return Object.assign({}, deckJsonCacheGet('deck_library_workspaces_v1', raw => { try { return JSON.parse(raw || '{}') || {}; } catch (_) { return {}; } }));
    }
    try{return JSON.parse(localStorage.getItem('deck_library_workspaces_v1')||'{}')||{};}catch(e){return {};}
  }
  let duLastSavedRaw = '';
  function duLibraryPersist(force) {if(!duLibrary.isConnected || DU.restoring&&force!==true)return;const states=duLibraryStates();states[DU.workspace]=duLibrarySnapshot();const keys=Object.keys(states);keys.slice(0,Math.max(0,keys.length-50)).forEach(k => delete states[k]);try{const raw=JSON.stringify(states);if(raw===duLastSavedRaw)return;duLastSavedRaw=raw;localStorage.setItem('deck_library_workspaces_v1',raw);}catch(e){deckWarn('library.save',e);}}
  let duLibSaveT=0;function duLibrarySaveSoon(){clearTimeout(duLibSaveT);duLibSaveT=setTimeout(duLibraryPersist,200);}
  duLibrary.addEventListener('scroll',duLibrarySaveSoon,true);duLibrary.addEventListener('click',duLibrarySaveSoon);duLibrary.addEventListener('input',duLibrarySaveSoon);
  const duWorkspaceState=deckWorkspaceState;deckWorkspaceState=function(){return Object.assign(duWorkspaceState(),{library:duLibrarySnapshot()});};
  const duWorkspaceApply=deckWorkspaceApply;deckWorkspaceApply=function(ws){const r=duWorkspaceApply.apply(this,arguments);if(ws?.library)duLibraryRestore(ws.library);return r;};
  const duLoadPreset=loadPreset;loadPreset=function(pr){duLibraryPersist(true);const name=String(pr.id||pr.name||'default');DU.workspace=name;localStorage.setItem('deck_library_workspace',name);const r=duLoadPreset.apply(this,arguments);Promise.resolve(r).then(() => {if(DU.workspace===name)duLibraryRestore(duLibraryStates()[name]||pr.ws?.library||{collapsed:{},groups:{},scroll:{},view:'reels',sort:'default',group:'platform',search:''});});return r;};
  DU.workspace=localStorage.getItem('deck_library_workspace')||'default';duLibraryRestore(duLibraryStates()[DU.workspace]);window.addEventListener('pagehide',duLibraryPersist);

  // Slot failures remain in the slot. Resolver/watchdog paths already share
  // wdMarkProblem; native media errors now use the same Retry card immediately.
  const duLoadAttempts=new Map();
  function duSlotLoadFailure(i,url,message) {
    i=Number.isFinite(i)?i:activeSlot;if(!frames[i] || duLoadAttempts.has(i)&&duLoadAttempts.get(i)!==String(url))return;
    frames[i].querySelector('.du-load-failure')?.remove();deck191OverlayHide(i);
    const el=duEmpty('⚠',message,'Retry',() => loadUrl(url,i));el.classList.add('du-load-failure');el.setAttribute('role','alert');el.appendChild(duButton('Dismiss','Dismiss load error',() => el.remove()));frames[i].appendChild(el);
  }
  deckHook('loadUrl','209-slot-errors',(next,args) => {
    const i=Number.isFinite(args[1])?args[1]:activeSlot,url=String(args[0]||'');duLoadAttempts.set(i,url);frames[i]?.querySelector('.du-load-failure')?.remove();
    const failed=e => {deckWarn('slot.load',e);duSlotLoadFailure(i,url,'This item could not load. Check your connection and retry.');return null;};
    try{const result=next(args);return result&&typeof result.catch==='function'?result.catch(failed):result;}catch(e){return failed(e);}
  },{order:deckWrapperOrder()});
  document.addEventListener('error',e => {if(!e.target.matches?.('video,audio'))return;const f=e.target.closest('.screen-frame'),i=Number(f?.dataset.slot);if(f&&slots[i]){deck191OverlayHide(i);wdMarkProblem(i,'error',navigator.onLine?'Playback failed. Retry this item or choose another source.':'You are offline. Reconnect, then retry this item.');}},true);
  const duOffline=document.createElement('div');duOffline.className='du-offline';duOffline.id='duOfflineBanner';duOffline.setAttribute('role','status');duOffline.hidden=navigator.onLine;duOffline.append(document.createTextNode('You are offline · local files remain available.'),duButton('Network details','Open network health',() => deckNetOpen()));document.querySelector('.stage-wrap')?.before(duOffline);
  window.addEventListener('offline',() => {duOffline.hidden=false;});window.addEventListener('online',() => {duOffline.hidden=true;});
  // One queue result owns the named summary, partial skips and the batch Undo.
  let duAdded=[],duAddedT=0,duAddedDuplicates=0,duAddedBad=0,duAddedWhat='',duAddedNotice=null;
  const duQueueAdd=deckQueueAddItem,duQueueReportBase=deckQueueReport;
  function duAddedVisible() { return !!(duAddedNotice?.element?.isConnected && !duAddedNotice.element.classList.contains('out')); }
  function duAddedFlush() {
    const previous=duAddedVisible()?duAddedNotice:null;
    const items=Array.from(new Set([...(previous?.items || []),...duAdded])).filter(it => ytQueue.includes(it));
    const duplicates=(previous?.duplicates || 0)+duAddedDuplicates,bad=(previous?.bad || 0)+duAddedBad,what=duAddedWhat;
    duAdded=[];duAddedDuplicates=0;duAddedBad=0;duAddedWhat='';
    if(!items.length)return;
    const name=String(items[0].label || items[0].url).slice(0,90);
    let text=items.length===1?(what?'Queued '+what:'Added “'+name+'” to queue'):items.length+' items added to queue';
    if(duplicates)text+=' · '+duplicates+' already in the queue';
    if(bad)text+=' · '+bad+' not playable';
    const notice={items,duplicates,bad,element:null};duAddedNotice=notice;
    deckToast(text,'ok',{group:'queue-add',action:{label:'Undo',run:() => {
      const current=ytQueue[ytQueueIndex],restoring=UNDO.restoring;
      deckSmartFillExcludeItems(ytQueue.filter(it => notice.items.includes(it)));
      ytQueue=ytQueue.filter(it => !notice.items.includes(it));
      ytQueueIndex=ytQueue.length?Math.max(0,ytQueue.indexOf(current)):-1;
      // Undoing an addition must not create a second "queue cleared" Undo.
      UNDO.restoring=true;
      try { saveQueue();renderQueue(); } finally { UNDO.restoring=restoring; }
    }}});
    notice.element=document.querySelector('#deckToasts [data-toast-group="queue-add"]:not(.out)');
  }
  function duAddedSoon() { clearTimeout(duAddedT);duAddedT=setTimeout(duAddedFlush,350); }
  deckQueueAddItem=function(){const r=duQueueAdd.apply(this,arguments);if(r==='added'){duAdded.push(ytQueue[ytQueue.length-1]);duAddedSoon();}return r;};
  deckQueueReport=function(res,what){
    const result=duQueueReportBase.apply(this,arguments);
    if(duAdded.length || duAddedVisible() && res.some(r => r==='dup' || r==='bad')) {
      duAddedDuplicates+=res.filter(r => r==='dup').length;duAddedBad+=res.filter(r => r==='bad').length;
      if(what && res.includes('added'))duAddedWhat=String(what);
      errorLine._deckToastShown=errorLine.textContent.trim();duAddedSoon();
    }
    return result;
  };
  deckEvery(1000,() => {duSlotPaint();duChatPaint();},{when:() => !deckAppHidden&&!deckPipModePage()});
  deckHookAfter('homePaint','209-compact-home',duSlotPaint,{order:deckWrapperOrder()});
  duQueuePaint();duSlotPaint();duChatPaint();
  Object.assign(window.__deck25,{queueMove:duQueueMove,librarySnapshot:duLibrarySnapshot,libraryRestore:duLibraryRestore,libraryWorkspace:(name) => {duLibraryPersist(true);DU.workspace=name;duLibraryRestore(duLibraryStates()[name]||{collapsed:{},scroll:{}});},chatAdaptivePaint:duChatPaint});
