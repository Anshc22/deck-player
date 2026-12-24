(function(root){
  'use strict';
  const lists=new Map(),owners=new WeakMap();let scanning=false;
  const children=host=>lists.get(host)?.nodes||Array.from(host.children);
  function owner(node){for(let current=node;current;current=current.parentElement){const record=owners.get(current);if(record&&record.host.isConnected&&lists.get(record.host)===record.state)return record.host;}return null;}
  function query(host,selector){const found=[];const visit=node=>{if(node.matches?.(selector))found.push(node);for(const child of children(node))visit(child);};for(const child of children(host))visit(child);return found;}
  function restore(host){const state=lists.get(host);if(!state)return;const active=document.activeElement,focus=host.contains(active),selection=getSelection(),range=selection&&!selection.isCollapsed&&host.contains(selection.anchorNode)?{anchor:selection.anchorNode,anchorOffset:selection.anchorOffset,focus:selection.focusNode,focusOffset:selection.focusOffset}:null;state.dispose();lists.delete(host);const fragment=host.ownerDocument.createDocumentFragment();for(const node of state.nodes)fragment.append(node);host.replaceChildren(fragment);delete host.dataset.windowed;if(focus&&active.isConnected)active.focus({preventScroll:true});if(range&&range.anchor.isConnected&&range.focus.isConnected)selection.setBaseAndExtent(range.anchor,range.anchorOffset,range.focus,range.focusOffset);}
  function scrollRoot(host){for(let p=host;p&&p!==document.body;p=p.parentElement)if(/auto|scroll/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight+1)return p;return document.scrollingElement;}
  function mount(host,{threshold=120}={}){
    if(lists.has(host)||!host.isConnected||host.classList?.contains('q-search-active'))return;const nodes=Array.from(host.children);if(nodes.length<60)return;
    const hostRect=host.getBoundingClientRect();if(!hostRect.width||!hostRect.height)return;
    // Keep the original nodes and their listeners/selection. Geometry is read
    // in one batch, then only visible bands remain in the live document.
    const placed=[];
    for(let index=0;index<nodes.length;index++){
      const node=nodes[index];
      if(node.hidden||node.classList.contains('lg-hidden'))continue;
      const rect=node.getBoundingClientRect();
      if(rect.height&&rect.width)placed.push({node,index,rect});
    }
    const hiddenCount=nodes.length-placed.length;
    const collapsedOnly=placed.length>0&&hiddenCount>=30&&(placed.length<threshold||placed.length<12);
    if(!collapsedOnly&&placed.length<threshold)return;
    placed.sort((a,b)=>a.rect.top-b.rect.top||a.rect.left-b.rect.left);
    const bands=[];for(const item of placed){let band=bands.at(-1);if(!band||Math.abs(item.rect.top-band.top)>2){band={top:item.rect.top,bottom:item.rect.bottom,items:[]};bands.push(band);}band.bottom=Math.max(band.bottom,item.rect.bottom);band.items.push(item);}
    const useCollapsedOnly=collapsedOnly||bands.length<12;
    if(!useCollapsedOnly&&bands.length<12)return; // Single-row carousels keep their native geometry.
    if(useCollapsedOnly){
      if(hiddenCount<30)return;
      const keep=new Set(placed.map(x=>x.node));
      const state={nodes,collapsedOnly:true,scrollTo(){},dispose(){},stats:()=>({total:nodes.length,mounted:host.children.length,bands:bands.length,start:0,end:bands.length,collapsedOnly:true})};
      lists.set(host,state);for(const node of nodes)owners.set(node,{host,state});host.dataset.windowed='true';
      for(const node of Array.from(host.children))if(!keep.has(node))node.remove();
      return;
    }
    const first=bands[0].top,total=bands.at(-1).bottom-first,rootEl=scrollRoot(host),gap=Number.parseFloat(getComputedStyle(host).rowGap)||0;
    const spacer=()=>{const n=document.createElement('div');n.className='deck-window-spacer';n.setAttribute('aria-hidden','true');n.style.cssText='flex:0 0 auto;width:100%;grid-column:1 / -1;pointer-events:none;margin:0;padding:0;border:0;';return n;};
    const spacers=new Map();
    let frame=0,start=-1,end=-1,frozen=false,disposed=false,rangeKey='',menuOwner=null;
    function paint(){frame=0;if(disposed||!host.isConnected||frozen||document.hidden)return;
      const rect=host.getBoundingClientRect(),view=rootEl===document.scrollingElement?{top:0,bottom:innerHeight}:rootEl.getBoundingClientRect(),offset=rootEl===host?host.scrollTop:view.top-rect.top,low=offset-700,high=offset+(view.bottom-view.top)+700;
      let lo=0,hi=bands.length;while(lo<hi){const mid=(lo+hi)>>1;if(bands[mid].bottom-first<low)lo=mid+1;else hi=mid;}let a=Math.min(lo,bands.length-1),b=a;while(b<bands.length&&bands[b].top-first<high)b++;b=Math.min(bands.length,Math.max(a+1,b));
      // Keep focused/menu-owned bands attached even when scrolled offscreen.
      const active=document.activeElement,selection=getSelection(),ranges=[[a,b]],bandOf=node=>node?bands.findIndex(band=>band.items.some(item=>item.node===node||item.node.contains(node))):-1;
      for(const owner of [active,menuOwner]){const pinned=bandOf(owner);if(pinned>=0)ranges.push([pinned,pinned+1]);}
      if(selection&&!selection.isCollapsed){const left=bandOf(selection.anchorNode),right=bandOf(selection.focusNode);if(left>=0&&right>=0)ranges.push([Math.min(left,right),Math.max(left,right)+1]);}
      ranges.sort((x,y)=>x[0]-y[0]);const merged=[];for(const range of ranges){const last=merged.at(-1);if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push(range);}
      const nextKey=JSON.stringify(merged);if(nextKey===rangeKey)return;rangeKey=nextKey;start=a;end=b;
      const desired=[],used=new Set();let previousEnd=0,previousItem=null;
      const gapNode=(from,to,height)=>{const key=from+':'+to;let node=spacers.get(key);if(!node){node=spacer();spacers.set(key,node);}node.style.height=Math.max(0,height)+'px';node.style.order=previousItem?(previousItem.style.order||'0'):'-2147483647';used.add(key);desired.push(node);};
      for(const [from,to]of merged){if(from>previousEnd){const prior=previousEnd?bands[previousEnd-1].bottom-first:0;gapNode(previousEnd,from,bands[from].top-first-prior-(previousEnd?2*gap:gap));}for(const band of bands.slice(from,to))for(const item of band.items){desired.push(item.node);previousItem=item.node;}previousEnd=to;}
      if(previousEnd<bands.length)gapNode(previousEnd,bands.length,total-(bands[previousEnd-1].bottom-first)-gap);
      const keep=new Set(desired);for(const node of Array.from(host.children))if(!keep.has(node))node.remove();
      const mounted=[];let cursor=host.firstChild;for(const node of desired){if(!node.isConnected&&!node.classList.contains('deck-window-spacer'))mounted.push(node);if(cursor!==node)host.insertBefore(node,cursor);cursor=node.nextSibling;}
      for(const [key,node]of spacers)if(!used.has(key)){node.remove();spacers.delete(key);}
      if(active&&host.contains(active)&&document.activeElement!==active)active.focus({preventScroll:true});
      if(mounted.length)document.dispatchEvent(new CustomEvent('deck-windowed-mounted',{detail:{host,nodes:mounted}}));
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(paint);};
    const pointer=()=>{frozen=true;},release=()=>{frozen=false;schedule();};
    const menu=event=>{if(host.contains(event.target))menuOwner=event.target;},clearMenu=event=>{if(event.type==='keydown'&&event.key!=='Escape')return;menuOwner=null;schedule();};
    const key=event=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||event.ctrlKey||event.metaKey||event.altKey)return;const active=document.activeElement;if(active?.matches('input,textarea,select')||active?.isContentEditable)return;const index=placed.findIndex(x=>x.node===active||x.node.contains(active));if(index<0||active!==placed[index].node)return;let next=event.key==='Home'?0:event.key==='End'?placed.length-1:index+(event.key==='ArrowDown'?1:-1);next=Math.max(0,Math.min(placed.length-1,next));const target=placed[next].node;if(target.tabIndex<0)target.tabIndex=0;event.preventDefault();event.stopImmediatePropagation();if(!target.isConnected){restore(host);target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});requestAnimationFrame(()=>mount(host));}else{target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});}};
    const resize=new ResizeObserver(()=>{if(disposed)return;if(Math.abs(host.getBoundingClientRect().width-hostRect.width)>1){restore(host);requestAnimationFrame(()=>mount(host));}else schedule();});resize.observe(host);
    const eventRoot=rootEl===document.scrollingElement?root:rootEl;eventRoot.addEventListener('scroll',schedule,{passive:true});host.addEventListener('pointerdown',pointer,{passive:true});root.addEventListener('pointerup',release,{passive:true});root.addEventListener('pointercancel',release,{passive:true});host.addEventListener('keydown',key,true);
    document.addEventListener('contextmenu',menu,true);document.addEventListener('pointerdown',clearMenu,true);document.addEventListener('keydown',clearMenu,true);
    const state={nodes,scrollTo(index){const band=bands.find(b=>b.items.some(item=>item.index===index));if(!band)return;const delta=band.top-first;if(rootEl===host)host.scrollTop=delta;else if(rootEl===document.scrollingElement)root.scrollBy(0,host.getBoundingClientRect().top+delta);else rootEl.scrollTop+=host.getBoundingClientRect().top-rootEl.getBoundingClientRect().top+delta;schedule();},dispose(){disposed=true;cancelAnimationFrame(frame);resize.disconnect();eventRoot.removeEventListener('scroll',schedule);host.removeEventListener('pointerdown',pointer);root.removeEventListener('pointerup',release);root.removeEventListener('pointercancel',release);host.removeEventListener('keydown',key,true);document.removeEventListener('contextmenu',menu,true);document.removeEventListener('pointerdown',clearMenu,true);document.removeEventListener('keydown',clearMenu,true);for(const node of spacers.values())node.remove();spacers.clear();},stats:()=>({total:nodes.length,mounted:host.children.length,bands:bands.length,start,end})};
    lists.set(host,state);for(const node of nodes)owners.set(node,{host,state});host.dataset.windowed='true';paint();
  }
  function sync(host){
    const state=lists.get(host);if(!state)return;
    if(state.collapsedOnly){
      const nodes=state.nodes;
      for(let i=0;i<nodes.length;i++){
        const node=nodes[i],want=!node.hidden&&!node.classList.contains('lg-hidden');
        if(!want&&node.parentElement===host)node.remove();
      }
      let nextConnected=null;
      for(let i=nodes.length-1;i>=0;i--){
        const node=nodes[i],want=!node.hidden&&!node.classList.contains('lg-hidden');
        if(!want)continue;
        if(node.parentElement!==host)host.insertBefore(node,nextConnected);
        nextConnected=node;
      }
      return;
    }
    restore(host);mount(host);
  }
  function scan(scope=document){if(scanning)return;scanning=true;try{for(const host of [...lists.keys()])if(!host.isConnected&&!owner(host))restore(host);scope.querySelectorAll('#queueList,#relatedList,#favChips .fav-group > .chips,.hs-channel-detail,.hs-channel-section,.hs-ai-children,.section-preview-items,.deck-virtual-preview').forEach(host=>mount(host));}finally{scanning=false;}}
  function restoreWithin(scope){for(const host of [...lists.keys()])if(host===scope||scope?.contains(host))restore(host);}
  root.DeckWindowedList={mount,sync,scan,restore,restoreWithin,children,owner,query,contains:node=>!!node&&(node.isConnected||!!owner(node)),scrollTo:(host,index)=>lists.get(host)?.scrollTo(index),stats:()=>[...lists].map(([host,state])=>({id:host.id||host.className,...state.stats()}))};
  document.addEventListener('dragstart',()=>{for(const host of [...lists.keys()])restore(host);},true);
  document.addEventListener('dragend',()=>requestAnimationFrame(()=>scan()),true);
  root.addEventListener('pagehide',()=>{for(const state of lists.values())state.dispose();lists.clear();},{once:true});
})(window);
