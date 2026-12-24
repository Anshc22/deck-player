(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckListMotion=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const EASE='cubic-bezier(.2,.75,.25,1)',LIMIT=24,GHOST_LIMIT=6;
  // A transient picture needs its painted layout, not every CSS property
  // supported by Chromium (hundreds per descendant, including SVG masks).
  const PICTURE_STYLE=('display position box-sizing width height min-width min-height max-width max-height inset z-index flex flex-direction flex-wrap flex-basis flex-grow flex-shrink align-items align-self justify-content justify-self gap grid-template-columns grid-template-rows grid-auto-flow grid-auto-rows grid-column grid-row padding margin border-top border-right border-bottom border-left border-radius box-shadow color background background-size background-position background-repeat font-family font-size font-weight font-style font-variant line-height letter-spacing text-align text-decoration text-transform text-overflow white-space word-break overflow opacity visibility object-fit object-position aspect-ratio vertical-align fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-opacity filter clip-path').split(' ');
  // Object identity handles duplicate URLs and reorder. URL reconciliation also
  // preserves identities when another window reloads the saved collection.
  function identities(){
    const known=new WeakMap();let previous=[],serial=0;
    return {update(items){
      const occurrences=new WeakMap(),remembered=items.map(item=>{const at=occurrences.get(item)||0;occurrences.set(item,at+1);return known.get(item)?.[at];});
      const reserved=new Set(remembered.filter(Boolean)),used=new Set(),assigned=new WeakMap();
      const next=items.map((item,i)=>{
        let id=remembered[i];
        if(!id||used.has(id)){
          const matches=previous.filter(p=>p.url===item.url&&!reserved.has(p.id)&&!used.has(p.id));
          const match=matches.find(p=>p.label===item.label)||matches[0];id=match?.id||'item-'+(++serial);
        }
        const ids=assigned.get(item)||[];ids.push(id);assigned.set(item,ids);used.add(id);return {id,url:item.url,label:item.label};
      });for(const item of items)known.set(item,assigned.get(item));previous=next;return next.map(p=>p.id);
    }};
  }
  function changes(before,after){return {added:new Set([...after].filter(k=>!before.has(k))),removed:new Set([...before].filter(k=>!after.has(k)))};}
  function createList({container,selector,key,keys,name='list',isActive=()=>true}){
    const doc=container.ownerDocument,win=doc.defaultView,reduce=win.matchMedia('(prefers-reduced-motion: reduce)');
    const motion=()=>win.__deckMotion||null,style=()=>motion()?motion().style():'slide';
    const allowed=()=>active()&&typeof container.animate==='function'&&(motion()?!motion().off():!reduce.matches);
    let before=null,frame=0,disposed=false,layer=null,dragging=false,failed=false,model=new Set(keys());
    let layerTimer=0;
    const running=new Set(),ghosts=new Set(),primedEls=new Set(),stats={entered:0,removed:0,moved:0,current:0};
    // Electron keeps document.hidden false for media windows that disable
    // renderer throttling. The host still knows when its window is hidden.
    const active=()=>!disposed&&!doc.hidden&&isActive();
    const isGrouped=()=>container.classList.contains('lg-on')||!!container.querySelector(':scope > .lg-head, :scope > .fav-group');
    function clip(){
      let r={left:0,top:0,right:win.innerWidth,bottom:win.innerHeight};
      for(let el=container;el&&el!==doc.body;el=el.parentElement){
        const s=win.getComputedStyle(el),b=el.getBoundingClientRect();
        if(el===container||/(auto|scroll|hidden|clip)/.test(s.overflowX)){r.left=Math.max(r.left,b.left);r.right=Math.min(r.right,b.right);}
        if(el===container||/(auto|scroll|hidden|clip)/.test(s.overflowY)){r.top=Math.max(r.top,b.top);r.bottom=Math.min(r.bottom,b.bottom);}
      }return r;
    }
    function snapshot(){
      const bounds=clip(),rows=new Map(),all=[...container.querySelectorAll(selector)];
      for(const el of all){
        const id=key(el);if(!id)continue;const r=el.getBoundingClientRect();
        if(!r.width||!r.height||r.bottom<=bounds.top||r.top>=bounds.bottom||r.right<=bounds.left||r.left>=bounds.right)continue;
        rows.set(id,{el,id,rect:{left:r.left,top:r.top,width:r.width,height:r.height},current:el.classList.contains('current'),index:all.indexOf(el)});
      }
      const active=doc.activeElement,row=all.find(el=>el===active||el.contains(active));
      const focus=row?{id:key(row),index:all.indexOf(row),control:active===row?-1:[...row.querySelectorAll('button,input,a,[tabindex]')].indexOf(active),role:['du-row-remove','du-row-play','du-grip','q-sel','cc-x','wl-check','remove','star'].find(c=>active.classList.contains(c))}:null;
      return {rows,keys:new Set(keys()),bounds,focus};
    }
    // Ghosts live in an inert shadow tree: no queue selectors, observers, drag
    // handlers, media previews, or keyboard actions can mistake them for rows.
    function picture(el){
      const clone=el.cloneNode(true),original=[el,...el.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];
      for(let i=0;i<original.length;i++){
        const source=original[i],copy=copies[i],s=win.getComputedStyle(source);
        for(const prop of PICTURE_STYLE){const value=s.getPropertyValue(prop);if(value)copy.style.setProperty(prop,value);}
        for(const attr of [...copy.attributes])if(/^on/i.test(attr.name))copy.removeAttribute(attr.name);
        copy.removeAttribute('autofocus');copy.setAttribute('tabindex','-1');
        copy.style.setProperty('animation','none','important');copy.style.setProperty('transition','none','important');
      }
      clone.querySelectorAll('iframe,webview,video,audio,script,canvas').forEach(el=>el.remove());
      clone.style.position='absolute';clone.style.margin='0';clone.style.transform='none';clone.style.translate='none';
      return clone;
    }
    function collectPictures(){
      if(!before||!allowed())return;
      const live=new Map([...container.querySelectorAll(selector)].map(el=>[key(el),el])),current=new Set(keys());
      for(const [id,row]of before.rows){
        if(before.pictures.size>=GHOST_LIMIT)break;
        if(current.has(id)||before.pictures.has(id)||!live.get(id)?.isConnected)continue;
        before.pictures.set(id,picture(live.get(id)));
      }
    }
    function run(el,frames,duration,type,done,clearTransform){
      const a=el.animate(frames,{duration:motion()?motion().ms(duration):duration,easing:EASE,fill:'both'});a.id='deck-list-'+type;running.add(a);
      let ended=false;const finish=()=>{if(ended)return;ended=true;running.delete(a);if(clearTransform){try{el.style.removeProperty('transform');}catch(_){}}done?.();};
      a.onfinish=finish;a.oncancel=finish;return a;
    }
    function exit(row,picture,bounds){
      if(!layer){layer=doc.createElement('div');layer.dataset.deckMotionLayer=name;layer.setAttribute('aria-hidden','true');layer.inert=true;layer.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:45;contain:strict;';(doc.fullscreenElement||doc.body).append(layer);layer.attachShadow({mode:'open'});const style=doc.createElement('style');style.textContent='*{pointer-events:none!important}';layer.shadowRoot.append(style);}
      const crop=doc.createElement('div');crop.style.cssText='position:absolute;pointer-events:none;overflow:hidden;';
      Object.assign(crop.style,{left:bounds.left+'px',top:bounds.top+'px',width:Math.max(0,bounds.right-bounds.left)+'px',height:Math.max(0,bounds.bottom-bounds.top)+'px'});
      Object.assign(picture.style,{left:row.rect.left-bounds.left+'px',top:row.rect.top-bounds.top+'px',width:row.rect.width+'px',height:row.rect.height+'px',pointerEvents:'none'});
      crop.append(picture);layer.shadowRoot.append(crop);ghosts.add(crop);stats.removed++;
      const st=style();
      const frames=st==='fade'?[{opacity:1},{opacity:0}]:st==='scale'?[{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.97)'}]:[{opacity:1,transform:'translateX(0)'},{opacity:0,transform:'translateX(-14px)'}];
      run(picture,frames,180,'exit',()=>{crop.remove();ghosts.delete(crop);if(!ghosts.size){clearTimeout(layerTimer);layerTimer=win.setTimeout(()=>{if(!ghosts.size){layer?.remove();layer=null;}},150);}});
    }
    function restoreFocus(old,after){
      const f=old.focus;if(!f)return;
      // A re-render detaches the focused row before this runs; only skip when
      // focus has genuinely moved somewhere else in the app.
      const ae=doc.activeElement;
      if(ae&&ae!==doc.body&&ae.isConnected&&container.contains(ae))return;
      const visible=[...after.rows.values()],row=after.rows.get(f.id)||visible.reduce((best,r)=>!best||Math.abs(r.index-f.index)<Math.abs(best.index-f.index)?r:best,null);
      if(!row)return;
      const controls=[...row.el.querySelectorAll('button,input,a,[tabindex]')];
      const target=(f.role&&row.el.querySelector('.'+f.role))||(f.control>=0&&controls[f.control])||row.el;
      if(!target.disabled&&target.getClientRects().length)target.focus({preventScroll:true});
    }
    function clearPrimed(){
      for(const el of primedEls){try{el.style.removeProperty('transform');}catch(_){}}
      primedEls.clear();
    }
    // Pin rows at their old positions in the same task as the render. Without
    // this, the collapsed layout paints once, then the move transform jumps
    // them back and animates — a visible double movement.
    function primeMoves(){
      if(!before||!allowed()||style()==='fade'||isGrouped())return;
      const after=snapshot();
      for(const [id,row]of after.rows){
        const prior=before.rows.get(id);if(!prior)continue;
        const x=prior.rect.left-row.rect.left,y=prior.rect.top-row.rect.top;
        if(Math.abs(x)>.75||Math.abs(y)>.75){
          row.el.style.transform='translate('+x+'px,'+y+'px)';
          primedEls.add(row.el);
        }
      }
    }
    function paint(){
      if(!active()){cancel();return;}
      frame=0;const old=before;before=null;if(!old){clearPrimed();return;}
      // Measure the real final layout, then animate from the old positions.
      clearPrimed();
      const after=snapshot();model=after.keys;restoreFocus(old,after);
      if(!allowed()||dragging)return;
      const diff=changes(old.keys,after.keys),grouped=isGrouped();let count=0;
      if(!grouped)for(const [id,row]of old.rows)if(diff.removed.has(id)&&old.pictures.has(id))exit(row,old.pictures.get(id),old.bounds);
      for(const [id,row]of after.rows){
        if(count>=LIMIT)break;
        const prior=old.rows.get(id);
        if(diff.added.has(id)&&!grouped){
          const st=style();
          const frames=st==='fade'?[{opacity:0},{opacity:1}]:st==='scale'?[{opacity:0,transform:'scale(.97)'},{opacity:1,transform:'scale(1)'}]:[{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}];
          run(row.el,frames,210,'enter');stats.entered++;count++;
        }else if(prior){
          const x=prior.rect.left-row.rect.left,y=prior.rect.top-row.rect.top;
          if(!grouped&&style()!=='fade'&&(Math.abs(x)>.75||Math.abs(y)>.75)){
            // Put the row at its old position before the next paint; WAAPI's
            // first frame alone is not guaranteed to apply that soon.
            row.el.style.transform='translate('+x+'px,'+y+'px)';
            primedEls.add(row.el);
            run(row.el,[{transform:'translate('+x+'px,'+y+'px)'},{transform:'translate(0,0)'}],210,'move',null,true);stats.moved++;count++;
          }
          if(row.current&&!prior.current){run(row.el,[{boxShadow:'inset 3px 0 var(--focus)'},{boxShadow:'inset 0 0 transparent'}],260,'current');stats.current++;}
        }
      }
    }
    function cancel(){
      const pending=!!before;
      if(frame)win.cancelAnimationFrame(frame);frame=0;before=null;
      // Scroll fires each frame. The model already describes the settled
      // list; only an interrupted render needs to reconcile it again.
      if(pending)try{model=new Set(keys());}catch(_){model=new Set();}
      for(const a of [...running]){try{if(a.id==='deck-list-move'&&a.effect?.target)a.effect.target.style.removeProperty('transform');}catch(_){}a.cancel();}running.clear();ghosts.clear();clearPrimed();clearTimeout(layerTimer);layer?.remove();layer=null;
    }
    function prepare({layout=false}={}){
      if(disposed)return;
      if(!active()){cancel();return;}
      if(!before&&!layout){
        const next=[...keys()],prior=[...model];
        if(next.length===prior.length&&next.every((id,i)=>id===prior[i]))return;
      }
      // Any transform left by an un-painted previous render would skew this
      // snapshot; clear it before measuring.
      clearPrimed();
      if(!before){const next=snapshot();for(const a of [...running])a.cancel();before={...next,keys:model,pictures:new Map()};}
      collectPictures();
    }
    function safe(fn){if(failed)return;try{return fn();}catch(error){failed=true;cancel();win.console.warn('[Deck list motion] '+name,error);}}
    function finish(){
      if(disposed)return;
      if(!before){model=new Set(keys());return;}
      safe(primeMoves);
      if(!frame)frame=win.requestAnimationFrame(()=>safe(paint));
    }
    const resize=()=>cancel(),visibility=()=>{if(doc.hidden)cancel();},scroll=e=>{if(e.target===doc||e.target===container||e.target?.contains?.(container))cancel();},dragStart=()=>{dragging=true;cancel();},dragEnd=()=>{dragging=false;},motionChange=()=>cancel();
    win.addEventListener('resize',resize);doc.addEventListener('visibilitychange',visibility);doc.addEventListener('scroll',scroll,true);doc.addEventListener('dragstart',dragStart,true);doc.addEventListener('dragend',dragEnd,true);win.addEventListener('deck-motion-change',motionChange);reduce.addEventListener('change',cancel);
    return {prepare:options=>safe(()=>prepare(options)),finish:()=>safe(finish),cancel,stats:()=>({...stats,running:running.size,ghosts:ghosts.size,disabled:failed}),dispose(){cancel();disposed=true;win.removeEventListener('resize',resize);doc.removeEventListener('visibilitychange',visibility);doc.removeEventListener('scroll',scroll,true);doc.removeEventListener('dragstart',dragStart,true);doc.removeEventListener('dragend',dragEnd,true);win.removeEventListener('deck-motion-change',motionChange);reduce.removeEventListener('change',cancel);}};
  }
  return {identities,changes,createList};
});
