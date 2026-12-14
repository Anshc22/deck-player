(function(root) {
  'use strict';
  const controls='input,select,textarea,button,[contenteditable="true"],[role="slider"],[role="separator"],.pt-panel,.nv-progress,.pl-menu,.slot-popup,.resizer,.v-resizer,.grid-handle,.slot-dock-handle,.lay-grip,.lay-vrz,.xf-resizer,.hs-scroll-rail,.vf-gut,.vb-head';
  function isControl(target) {
    // Favorite chips and queue grips are buttons whose explicit purpose is
    // dragging. Controls nested inside a draggable row remain protected.
    if(!target?.closest||target.closest('button[draggable="true"],[data-allow-drag]'))return false;
    return !!target.closest(controls);
  }
  function install(document) {
    const win=document.defaultView;let held=null;
    const restore=()=>{
      const old=held;held=null;
      for(const [el,value]of old?.elements||[])if(el.getAttribute('draggable')==='false')el.setAttribute('draggable',value);
    };
    const down=e=>{
      if(e.button!==0||e.isPrimary===false||!isControl(e.target))return;
      restore();const elements=[];
      // Chromium otherwise starts dragging the ancestor slot/row after the
      // thumb moves a few pixels and cancels the range's native pointer drag.
      for(let el=e.target;el?.nodeType===1;el=el.parentElement)if(el.getAttribute('draggable')==='true'){
        elements.push([el,el.getAttribute('draggable')]);el.draggable=false;
      }
      if(elements.length)held={id:e.pointerId,elements};
    };
    const up=e=>{if(held&&e.pointerId===held.id)restore();};
    const move=e=>{if(held&&e.pointerId===held.id&&e.pointerType==='mouse'&&!e.buttons)restore();};
    const drag=e=>{if(held||isControl(e.target)){e.preventDefault();e.stopImmediatePropagation();}};
    const hidden=()=>{if(document.hidden)restore();};
    win.addEventListener('pointerdown',down,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',up,true);
    win.addEventListener('pointermove',move,true);win.addEventListener('blur',restore);win.addEventListener('dragstart',drag,true);document.addEventListener('visibilitychange',hidden);
    return {dispose(){restore();win.removeEventListener('pointerdown',down,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',up,true);win.removeEventListener('pointermove',move,true);win.removeEventListener('blur',restore);win.removeEventListener('dragstart',drag,true);document.removeEventListener('visibilitychange',hidden);}};
  }
  const bindings=new WeakMap(),active=new WeakMap();
  function bind(handle, callbacks) {
    if(bindings.has(handle))return bindings.get(handle);
    const document=handle.ownerDocument,win=document.defaultView;let state=null;
    handle.style.touchAction='none';
    const finish=(event,reason='up')=>{
      if(!state||event?.pointerId!=null&&event.pointerId!==state.id)return;
      const old=state;state=null;
      if(active.get(document)===binding)active.delete(document);
      win.removeEventListener('pointermove',move,true);win.removeEventListener('pointerup',up,true);win.removeEventListener('pointercancel',cancel,true);
      win.removeEventListener('blur',blur);win.removeEventListener('keydown',key,true);document.removeEventListener('visibilitychange',hidden);
      handle.removeEventListener('lostpointercapture',lost);old.observer.disconnect();
      try{if(handle.hasPointerCapture(old.id))handle.releasePointerCapture(old.id);}catch(_){}
      document.body.classList.remove('deck-pointer-dragging');
      try{callbacks.end?.(old.context,event||old.start,reason);}
      finally{document.body.style.userSelect=old.select;}
    };
    const move=e=>{
      if(!state||e.pointerId!==state.id)return;
      if(!handle.isConnected){finish(e,'removed');return;}
      if(e.pointerType==='mouse'&&!e.buttons){finish(e,'released');return;}
      callbacks.move?.(state.context,e,e.clientX-state.start.clientX,e.clientY-state.start.clientY);
    };
    const up=e=>finish(e,'up'),cancel=e=>finish(e,'cancel'),lost=e=>finish(e,'capture'),blur=()=>finish(null,'blur');
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish(null,'escape');}};
    const hidden=()=>{if(document.hidden)finish(null,'hidden');};
    const down=e=>{
      if(e.button!==0||e.isPrimary===false||state)return;
      active.get(document)?.cancel();
      const select=document.body.style.userSelect;
      const context=callbacks.start?.(e);if(context===false)return;
      e.preventDefault();e.stopPropagation();
      const observer=new win.MutationObserver(()=>{if(!handle.isConnected)finish(null,'removed');});
      observer.observe(document.body,{childList:true,subtree:true});
      state={id:e.pointerId,start:e,context,observer,select};
      active.set(document,binding);
      document.body.style.userSelect='none';document.body.classList.add('deck-pointer-dragging');
      win.addEventListener('pointermove',move,true);win.addEventListener('pointerup',up,true);win.addEventListener('pointercancel',cancel,true);
      win.addEventListener('blur',blur);win.addEventListener('keydown',key,true);document.addEventListener('visibilitychange',hidden);handle.addEventListener('lostpointercapture',lost);
      try{handle.setPointerCapture(e.pointerId);}catch(_){}
    };
    handle.addEventListener('pointerdown',down);
    const binding={cancel:()=>finish(null,'cancel'),dispose:()=>{finish(null,'removed');handle.removeEventListener('pointerdown',down);bindings.delete(handle);}};
    bindings.set(handle,binding);return binding;
  }
  const api={isControl,install,bind};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDragControls=api;
})(typeof window==='object'?window:globalThis);
