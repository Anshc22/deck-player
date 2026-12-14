  window.DeckChapterWindow=(()=>{
    let current=null,requesting=false;
    function attach(state){
      current=state;state.remoteId=crypto.randomUUID();const panel=state.bd,modal=panel.querySelector('.cp-modal'),header=panel.querySelector('.cp-header'),list=panel.querySelector('.cp-list'),search=panel.querySelector('#chaptersSearch');
      const abort=new AbortController(),signal=abort.signal;let timer=0,last='',drag=null;
      function place(value){const rect=modal.getBoundingClientRect(),point=DeckChapterPosition.clamp(value,rect.width,rect.height,{width:innerWidth,height:innerHeight});Object.assign(panel.style,{left:point.x+'px',top:point.y+'px',bottom:'auto',transform:'none'});return point;}
      const saved=fxRead('deck_chapter_position_v1',null);if(saved)place(saved);
      header.addEventListener('pointerdown',event=>{if(event.button!==0||event.target.closest('button,input,select,a,.cp-toolbar'))return;event.preventDefault();const rect=modal.getBoundingClientRect();drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};header.setPointerCapture(event.pointerId);header.classList.add('cp-dragging');},{signal});
      header.addEventListener('pointermove',event=>{if(drag?.id===event.pointerId)place({x:drag.left+event.clientX-drag.x,y:drag.top+event.clientY-drag.y});},{signal});
      const finish=()=>{if(!drag)return;drag=null;header.classList.remove('cp-dragging');const rect=modal.getBoundingClientRect();fxSave('deck_chapter_position_v1',{x:rect.left,y:rect.top});};for(const name of ['pointerup','pointercancel','lostpointercapture'])header.addEventListener(name,finish,{signal});
      window.addEventListener('resize',()=>{const rect=modal.getBoundingClientRect();place({x:rect.left,y:rect.top});},{signal});
      const button=chapterElement('button','cp-pop-out');button.type='button';button.id='chaptersPopOut';button.title='Pop out chapters — drag to another display';button.setAttribute('aria-label','Pop out chapters');button.setAttribute('data-no-action-icon','');button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7M21 3l-9 9M10 5H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';header.append(button);
      const token=()=>state.remoteId+':'+state.binding;
      function publish(reveal){if(!state.detached||state.closed)return;const theme={},style=getComputedStyle(document.documentElement),body=getComputedStyle(document.body);for(const key of ['--bg','--bg-raised','--bg-inset','--line','--text','--text-dim','--focus','--focus-ink','--font-ui','--font-mono','--font-scale','--ui-scale',...Array.from({length:12},(_,i)=>'--fs-'+(i+9))])theme[key]=body.getPropertyValue(key).trim()||style.getPropertyValue(key).trim();
        let listHtml = state.buttons?.size ? [...state.buttons.values()].map(row => row.closest('li').outerHTML).join('') : list.innerHTML;
        if (listHtml.length > 3000000) listHtml = listHtml.replace(/<img\b[^>]*src="data:image\/[^"]+"[^>]*>/gi, '');
        const snapshot={token:token(),theme,title:panel.querySelector('.cp-video-title').textContent,meta:panel.querySelector('.cp-video-meta').textContent,count:panel.querySelector('.cp-count').textContent,status:panel.querySelector('.cp-status').textContent,search:search.value,copyText:state.rows.map(row=>fmtTime(row.t)+' - '+row.title).join('\n'),list:listHtml,actions:panel.querySelector('.actions').innerHTML,...(reveal!=null?{reveal}:{})};const signature=JSON.stringify(snapshot);if(signature===last)return;last=signature;window.deck.chapterWindowPublish(snapshot);
      }
      state.publish=publish;
      state.resetPublish=()=>{last='';};
      state.setDetached=value=>{state.detached=value;panel.classList.toggle('cp-detached',value);panel.inert=value;if(value)panel.setAttribute('aria-hidden','true');else{panel.removeAttribute('aria-hidden');last='';const rect=modal.getBoundingClientRect();place({x:rect.left,y:rect.top});search.focus({preventScroll:true});}publish();};
      state.popOut=async()=>{button.disabled=true;state.setDetached(true);const rect=modal.getBoundingClientRect();try{const result=await window.deck.chapterWindowOpen({x:rect.left,y:rect.top});if(!result?.ok)throw Error(result?.error||'Could not open the chapter window.');}catch(error){state.setDetached(false);panel.querySelector('.cp-status').textContent=error.message;}finally{button.disabled=false;}};button.hidden=!window.deck?.chapterWindowOpen;button.onclick=state.popOut;
      const observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>publish(),120);});observer.observe(modal,{childList:true,subtree:true,attributes:true,characterData:true});const tick=setInterval(()=>{if(state.detached&&!state.closed)publish();},2500);
      const close=state.close;state.close=options=>{observer.disconnect();clearTimeout(timer);clearInterval(tick);abort.abort();if(current===state)current=null;if(state.detached&&!options?.replacement)window.deck.chapterWindowClose();close();};
      window.deck?.chapterWindowStatus?.().then(result=>{if(result?.open&&!state.closed)state.setDetached(true);});return state;
    }
    window.deck?.onChapterWindow?.((channel,value)=>{
      if(channel==='chapter-window-request'){if(!current&&!requesting){requesting=true;try{chapterBrowserOpenForSlot();}finally{requesting=false;}}if(current){current.resetPublish?.();current.setDetached(true);current.publish();}return;}
      if(channel==='chapter-window-closed'){if(!current)return;if(value?.reason==='dock')current.setDetached(false);else current.close();return;}
      const state=current;if(!state||!state.detached||value?.token!==state.remoteId+':'+state.binding||!state.current()||activeSlot!==state.i)return;const list=state.bd.querySelector('.cp-list'),search=state.bd.querySelector('#chaptersSearch');
      if(value.action==='seek'){const row=state.buttons?.get(Number(value.t));if(row&&!row.disabled)row.click();}
      else if(value.action==='search'){search.value=String(value.value||'').slice(0,1000);search.dispatchEvent(new Event('input'));}
      else if(value.action==='scroll'){
        const maxScroll=Math.max(0,list.scrollHeight-list.clientHeight);
        if(typeof value.ratio==='number'&&Number.isFinite(value.ratio)&&maxScroll>0)list.scrollTop=Math.round(Math.max(0,Math.min(1,value.ratio))*maxScroll);
        else list.scrollTop=Math.max(0,Math.min(list.scrollHeight,Number(value.top)||0));
        list.dispatchEvent(new Event('scroll'));
        if(Array.isArray(value.visible)&&typeof state.queuePreviewForTime==='function')value.visible.slice(0,24).forEach(t=>state.queuePreviewForTime(t));
      }
      else{state.bd.querySelector('[data-cp-action="'+value.action+'"]')?.click();if(value.action==='current')state.publish(state.rows[state.active]?.t);}
      state.publish();
    });
    window.deck?.chapterWindowStatus?.().then(result=>{if(result?.open&&!current)chapterBrowserOpenForSlot();});
    Object.assign(window.__deck25,{chapterPopOut:()=>current?.popOut(),chapterDock:()=>window.deck.chapterWindowClose('dock')});
    return {attach};
  })();
