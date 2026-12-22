  // Resolve Rumble watch pages to their real public player, never a slug
  // guessed as an embed ID. Every slot keeps its original URL for sharing.
  const mediaConvenienceEmbed=buildIframe;
  buildIframe=function(parsed,muted){
    if(parsed?.kind!=='rumble')return mediaConvenienceEmbed.apply(this,arguments);
    const wrap=document.createElement('div');wrap.className='rumble-player';
    const url=parsed.url||slots.find(s=>s?.parsed===parsed)?.url||'https://rumble.com/'+(/\.html$/i.test(parsed.id)?parsed.id:'embed/'+encodeURIComponent(parsed.id)+'/');
    let generation=0;
    async function load(){
      const request=++generation;wrap.textContent='Loading Rumble…';wrap.setAttribute('aria-busy','true');
      try{
        const result=await window.deck.rumbleResolve(url);if(!wrap.isConnected||request!==generation)return;
        if(!result?.ok||!result.embed)throw new Error(result?.error||'Rumble did not provide a public player.');
        const embed=new URL(result.embed);
        if(embed.protocol!=='https:'||embed.hostname!=='rumble.com'||!/^\/embed\/(?:[a-z0-9]+\.)?[a-z0-9]+\/?$/i.test(embed.pathname))throw new Error('Rumble returned an invalid player address.');
        const owner=slots.find(s=>s?.parsed===parsed);
        embed.searchParams.set('autoplay',(owner?.userPaused??parsed._startPaused)?'0':muted?'2':'1');
        const frame=document.createElement('iframe');frame.title=result.title||'Rumble video player';frame.src=embed.href;frame.allow='autoplay; fullscreen; picture-in-picture';frame.allowFullscreen=true;
        wrap.replaceChildren(frame);
        if(result.title||result.thumb)deckVinfoSet(url,{title:result.title||undefined,thumb:result.thumb||undefined,channel:result.author||undefined});
      }catch(error){
        if(!wrap.isConnected||request!==generation)return;
        const note=document.createElement('p');note.textContent=error.message;
        const retry=document.createElement('button');retry.type='button';retry.textContent='Retry Rumble';retry.onclick=load;
        const open=document.createElement('button');open.type='button';open.textContent='Open in browser';open.onclick=()=>window.deck.openExternal(url);
        wrap.replaceChildren(note,retry,open);
      }finally{if(request===generation)wrap.removeAttribute('aria-busy');}
    }
    setTimeout(load,0);return wrap;
  };

  // Hover is a temporary reveal, separate from the queue's manual open state.
  let queueHoverTimer=0,queueHoverLeave=0,queueHoverLeaveForce=false,queueHoverDragIdle=0,queueHoverIgnoreInside=0,queueHoverClickHold=0,queueHoverSession=null,queueHoverPointer=null,queueHoverDragging=false,queueHoverDragInside=false;
  const queueHoverEnabled=()=>localStorage.getItem('deck_queue_hover')==='1';
  const queueHoverPanel=document.getElementById('queuePanel');
  const queueHoverClasses=['queue-hidden','queue-rail','queue-rail-open','queue-menu-open'];
  const queueHoverInside=target=>!!target?.closest?.('#queuePanel,#duQueueEdge,.queue-tools-pop,#deckFloatTip,.deck-ctx-menu,#deckThumbWatchBtn,.deck-add-menu');
  function queueHoverMotion(){
    const m=window.__deckMotion;
    return {off:m?m.off():matchMedia('(prefers-reduced-motion: reduce)').matches,style:m?m.style():'slide',ms:v=>m?m.ms(v):v};
  }
  function queueHoverEnterFrames(){
    const mo=queueHoverMotion();
    return {mo,from:mo.style==='fade'?{opacity:0}:mo.style==='scale'?{opacity:0,transform:'scale(.97)'}:{opacity:0,transform:'translateX(-8px)'},to:{opacity:1,transform:'none'}};
  }
  function queueHoverCloseFrames(){
    const mo=queueHoverMotion();
    return {mo,to:mo.style==='fade'?{opacity:0}:mo.style==='scale'?{opacity:0,transform:'scale(.97)'}:{opacity:0,transform:'translateX(-8px)'}};
  }
  function queueHoverClose(animate){
    if(animate===true&&queueHoverSession&&!queueHoverMotion().off){
      const session=queueHoverSession;
      if(session.closing)return;
      const style=getComputedStyle(queueHoverPanel),from={opacity:style.opacity},frames=queueHoverCloseFrames();
      if(frames.mo.style!=='fade')from.transform=style.transform;
      session.animation?.cancel();session.closing=true;
      session.animation=queueHoverPanel.animate([from,frames.to],{duration:frames.mo.ms(150),easing:'ease-in',fill:'forwards'});
      session.animation.onfinish=()=>{if(queueHoverSession===session)queueHoverClose();};
      // A suspended animation must not strand the reveal in its closing
      // state; finish the close even if onfinish never fires.
      setTimeout(()=>{if(queueHoverSession===session&&session.closing)queueHoverClose();},frames.mo.ms(150)+150);
      return;
    }
    clearTimeout(queueHoverTimer);clearTimeout(queueHoverLeave);queueHoverLeave=0;queueHoverLeaveForce=false;
    clearTimeout(queueHoverDragIdle);queueHoverDragIdle=0;
    queueHoverDragging=false;document.body.classList.remove('queue-hover-dragging');
    if(!queueHoverSession)return;
    const session=queueHoverSession;queueHoverSession=null;
    session.animation?.cancel();
    document.body.classList.remove('queue-hover-open');session.spacer?.remove();session.guard?.remove();
    queueHoverClasses.forEach((name,i)=>document.body.classList.toggle(name,session.classes[i]));
    for(const name of ['left','top','height','width'])queueHoverPanel.style.removeProperty('--queue-hover-'+name);
    document.querySelectorAll('.q-hidden-handle,.q-rail,#duQueueEdge').forEach(el=>el.setAttribute('aria-expanded','false'));
    cvQueueRail();
  }
  function queueHoverOpen(){
    // Hovering a rail, edge handle or the panel is the intent to reveal it,
    // whether or not this is the foreground window; window blur still closes
    // the reveal so a background Deck never keeps a panel open.
    if(queueHoverSession||!queueHoverEnabled()||!queueHoverPanel||document.fullscreenElement)return;
    if(document.body.matches('.panelwin,.wall,.mini-mode')||queueHoverPanel.classList.contains('in-slot-dock')||DU.drawer||document.querySelector('.modal-backdrop.open,dialog[open]'))return;
    const narrow=document.body.classList.contains('du-window-narrow');
    if(!narrow&&!document.body.classList.contains('queue-hidden')&&!document.body.classList.contains('queue-rail'))return;
    const r=queueHoverPanel.getBoundingClientRect(),stage=document.getElementById('stage').getBoundingClientRect();
    const top=Math.max(0,narrow?stage.top:r.top),left=narrow?28:Math.max(0,r.left),stageBottom=stage.height>120?Math.min(innerHeight-12,stage.bottom):innerHeight-12,height=Math.max(120,(narrow?stageBottom:Math.min(stageBottom,r.bottom))-top);
    // Hover is a reveal of the docked queue, not a different-sized queue.
    // Keep the docked width so rows, grouping and wrapping do not reflow when
    // the pointer enters; a rail/hidden handle falls back to the usual width.
    const fontScale=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale'))||1;
    const dockWidth=parseFloat(getComputedStyle(document.body).getPropertyValue('--deck-queue-w'))||300;
    const naturalWidth=r.width>120?r.width:(dockWidth>120?dockWidth:320*fontScale);
    const width=Math.max(180,Math.min(innerWidth-56,naturalWidth));
    const session={classes:queueHoverClasses.map(name=>document.body.classList.contains(name)),spacer:null};
    if(!narrow){const spacer=document.createElement('div');spacer.className='queue-hover-spacer';spacer.style.flex='0 0 '+r.width+'px';queueHoverPanel.before(spacer);session.spacer=spacer;}
    queueHoverSession=session;
    queueHoverGuard();
    for(const [name,value]of Object.entries({left,top,height,width}))queueHoverPanel.style.setProperty('--queue-hover-'+name,value+'px');
    document.body.classList.remove('queue-hidden','queue-rail');document.body.classList.add('queue-menu-open','queue-hover-open');
    const enter=queueHoverEnterFrames();
    if(!enter.mo.off)session.animation=queueHoverPanel.animate([enter.from,enter.to],{duration:enter.mo.ms(180),easing:'cubic-bezier(.2,.8,.2,1)'});
    document.querySelectorAll('.q-hidden-handle,.q-rail,#duQueueEdge').forEach(el=>el.setAttribute('aria-expanded','true'));
  }
  function queueHoverGuard(){
    if(!queueHoverSession||queueHoverDragging||queueHoverSession.guard?.isConnected)return;
    // A one-event transparent guard catches crossing into an embedded
    // player, whose pointer events cannot bubble to this document. Remove
    // it immediately on exit so the player receives subsequent input.
    const guard=document.createElement('div');guard.className='queue-hover-guard';guard.setAttribute('aria-hidden','true');
    queueHoverSession.guard=guard;document.body.append(guard);
  }
  // A drag owns the pointer until it ends, and Chromium suppresses the
  // pointer events this guard reacts to for the whole drag. Leaving the
  // guard up would put it above every drop target (the per-slot catchers
  // sit at z-index 6, the guard at 43). Drop it as soon as any drag starts
  // or enters, keep it away until the drag is over, then restore it only
  // if the pointer is still inside the revealed queue.
  function queueHoverDragBegin(event){
    if(!queueHoverSession)return;
    // Drag events report no usable pointer coordinates here, so remember
    // what the drag is over instead: the last target decides whether the
    // reveal should stay open or fold away when the drag ends.
    if(event&&event.target)queueHoverDragInside=queueHoverInside(event.target);
    queueHoverDragging=true;
    clearTimeout(queueHoverLeave);queueHoverLeave=0;queueHoverLeaveForce=false;
    queueHoverSession.guard?.remove();
    document.body.classList.add('queue-hover-dragging');
    // A drag that leaves the window never sends dragend here. Every drag
    // event re-arms this, so a silent session clears itself shortly after.
    clearTimeout(queueHoverDragIdle);
    queueHoverDragIdle=setTimeout(queueHoverDragStop,1500);
  }
  function queueHoverDragEnd(){
    if(!queueHoverDragging)return;
    queueHoverDragging=false;
    clearTimeout(queueHoverDragIdle);queueHoverDragIdle=0;
    document.body.classList.remove('queue-hover-dragging');
    if(!queueHoverSession)return;
    if(queueHoverDragInside)queueHoverGuard();
    else{
      // Chromium re-hovers the drag source once the drop lands elsewhere,
      // which looks like the pointer returning to the queue. Ignore those
      // phantom inside events briefly so the forced close can finish.
      queueHoverIgnoreInside=Date.now()+700;
      queueHoverScheduleClose(true);
    }
  }
  function queueHoverDragStop(){
    // Let the drop's own handler run before any guard comes back.
    setTimeout(queueHoverDragEnd,0);
  }
  function queueHoverScheduleClose(force){
    if(!queueHoverSession||queueHoverDragging)return;
    // A forced close (the drag ended outside the queue) must win even if a
    // pointer/focus timer is already pending; upgrade that timer instead of
    // letting its stale pointer hit-test keep the reveal open.
    if(force)queueHoverLeaveForce=true;
    if(queueHoverLeave)return;
    queueHoverLeave=setTimeout(()=>{
      queueHoverLeave=0;
      const forced=queueHoverLeaveForce;queueHoverLeaveForce=false;
      if(!queueHoverSession)return;
      if(!forced){
        if(Date.now()<queueHoverClickHold){queueHoverScheduleClose();return;}
        // Chromium can leave :hover stale on the parent when the pointer
        // enters a cross-origin video iframe. Hit-test the last pointer point.
        const pointed=queueHoverPointer&&document.elementFromPoint(queueHoverPointer.x,queueHoverPointer.y);
        const focus=document.activeElement,holdsFocus=queueHoverInside(focus)&&!focus.closest('#duQueueEdge,.q-hidden-handle,.q-rail,#deckThumbWatchBtn,.section-video-preview');
        if(holdsFocus||queueHoverInside(pointed))return;
      }
      queueHoverClose(true);
    },350);
  }
  document.addEventListener('pointerover',event=>{
    queueHoverPointer={x:event.clientX,y:event.clientY};
    if(event.pointerType==='touch'||!queueHoverEnabled())return;
    if(queueHoverInside(event.target)){if(Date.now()<queueHoverIgnoreInside)return;clearTimeout(queueHoverLeave);queueHoverLeave=0;queueHoverLeaveForce=false;if(queueHoverSession){if(queueHoverSession.closing){const enter=queueHoverEnterFrames(),from={opacity:getComputedStyle(queueHoverPanel).opacity};if(enter.mo.style!=='fade')from.transform=getComputedStyle(queueHoverPanel).transform;queueHoverSession.animation?.cancel();queueHoverSession.closing=false;queueHoverSession.animation=queueHoverPanel.animate([from,enter.to],{duration:enter.mo.ms(150),easing:'ease-out'});}queueHoverGuard();}if(event.target.closest('#queuePanel,#duQueueEdge')&&!queueHoverSession){clearTimeout(queueHoverTimer);queueHoverTimer=setTimeout(queueHoverOpen,180);}}
    else{queueHoverSession?.guard?.remove();clearTimeout(queueHoverTimer);queueHoverScheduleClose();}
  },true);
  document.addEventListener('pointerout',event=>{queueHoverPointer={x:event.clientX,y:event.clientY};if(queueHoverInside(event.target)&&!queueHoverInside(event.relatedTarget)){clearTimeout(queueHoverTimer);queueHoverScheduleClose();}},true);
  document.addEventListener('pointermove',event=>{queueHoverPointer={x:event.clientX,y:event.clientY};if(queueHoverSession&&!queueHoverInside(event.target)){queueHoverSession.guard?.remove();queueHoverScheduleClose();}},{capture:true,passive:true});
  document.addEventListener('dragstart',queueHoverDragBegin,true);
  document.addEventListener('dragenter',queueHoverDragBegin,true);
  document.addEventListener('dragover',queueHoverDragBegin,true);
  document.addEventListener('dragend',queueHoverDragStop,true);
  document.addEventListener('drop',event=>{queueHoverDragBegin(event);queueHoverDragStop();},true);
  document.addEventListener('focusout',()=>{if(queueHoverSession)queueHoverScheduleClose();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&queueHoverSession){const focus=queueHoverPanel.contains(document.activeElement);queueHoverClose();if(focus)[...document.querySelectorAll('#duQueueEdge,.q-hidden-handle,.q-rail')].find(el=>el.getClientRects().length)?.focus();}},true);
  document.addEventListener('click',event=>{if(event.target.closest('#deckThumbWatchBtn')){queueHoverClickHold=Date.now()+900;clearTimeout(queueHoverLeave);queueHoverLeave=0;return;}if(queueHoverSession&&event.target.closest('#queueToggleBtn,#duQueueEdge,.du-drawer-close,.slot-dock-btn'))queueHoverClose();},true);
  window.addEventListener('resize',queueHoverClose);window.addEventListener('blur',queueHoverClose);window.addEventListener('pagehide',queueHoverClose);
  document.addEventListener('fullscreenchange',queueHoverClose);
  document.addEventListener('scroll',event=>{
    if(!queueHoverSession||queueHoverDragging||queueHoverInside(event.target)||Date.now()<queueHoverClickHold)return;
    // List reflows can scroll an ancestor without pointer input. Do not
    // dismiss a queue the reader is still using when that happens.
    const pointed=queueHoverPointer&&document.elementFromPoint(queueHoverPointer.x,queueHoverPointer.y);
    if(!queueHoverInside(pointed)&&!queueHoverInside(document.activeElement))queueHoverClose();
  },true);
  window.addEventListener('storage',event=>{if(event.key==='deck_queue_hover'&&!queueHoverEnabled())queueHoverClose();});
  deckSettingsToggle({id:'setQueueHover',key:'deck_queue_hover',def:false,section:'Layout & behavior',label:'Expand Media library on hover',hint:'Temporarily opens the Media library when hovering its header toggle or edge.',onChange:()=>queueHoverClose()});
  Object.assign(window.__deck25,{queueHoverState:()=>({enabled:queueHoverEnabled(),open:!!queueHoverSession})});
