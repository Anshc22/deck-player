  // Shared bulk actions, persistent queue pins, cross-list consolidation and playlist exchange.
  (function() {
    const canonical = u => String(deckCanonUrl(u) || u || '');
    const states = new Map(); let undoMerge = null;
    const say = s => { errorLine.textContent = s; };
    const button = (text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', fn); return b; };
    function itemOf(el) {
      const url = el._qurl || el._it?.url || el.dataset.tipUrl || el.dataset.dragUrl || el.dataset.url || el.dataset.u || el.getAttribute('data-drag-url') || '';
      return { el, url: /^yt:/.test(url) ? 'https://www.youtube.com/watch?v=' + url.slice(3) : url, label: el._it?.title || el.dataset.t || el.querySelector('.cc-label, .q-label, .hs-title, .vb-title, .cat-title, .label')?.textContent?.replace(/^\d+\. /, '') || el.getAttribute('data-tip')?.split('\n')[0] || '' };
    }
    function rowsFor(id, box, ordered=true) {
      const L = LGRP.lists[id];
      const rows = L ? L.items(box) : DeckWindowedList.query(box,'.chip[data-url], .hs-row, .vb-card, .cat-card[data-u], .lp-row, .pl-item, .pl-row, [data-drag-url]').filter(el => !el.parentElement?.closest('.hs-row, .vb-card, .cat-card, .lp-row, .pl-item, .pl-row')).map(itemOf);
      // Read layout once per row, before sorting; comparator reads multiplied
      // expensive style work across every bulk-toolbar refresh/window.
      const items=rows.filter(x=>x.url);
      return ordered?items.map(row=>({row,order:Number(row.el.style?.order||getComputedStyle(row.el).order)})).sort((a,b)=>a.order-b.order).map(x=>x.row):items;
    }
    function visible(x) { const owner=DeckWindowedList.owner(x.el);return !x.el.hidden&&!x.el.classList.contains('lg-hidden')&&(owner?owner.getClientRects().length>0:window.DeckRangeSelection.visible(x.el)); }
    async function action(kind, items, name) {
      if (!items.length) return 0;
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) { say('Use bulk library actions in the main Deck window.'); return 0; }
      let count = 0;
      if (kind === 'playlist') {
        if (!name) name = await askText('Add selected to playlist', '', 'Existing playlist name, or a new name.');
        if (!name?.trim()) return 0;
        count = deckPlAddItems(name.trim().slice(0,60), items);
      } else if (kind === 'queue') { for (const x of items) if (deckQueueAddItem(x.url, x.label) === 'added') count++; }
      else if (kind === 'playQueue') {
        if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
          const before = window.DeckPlayQueue.list ? window.DeckPlayQueue.list().length : 0;
          window.DeckPlayQueue.addMany(items.map(x => ({ url: x.url, label: x.label })));
          count = window.DeckPlayQueue.list ? Math.max(0, window.DeckPlayQueue.list().length - before) : items.length;
        }
      }
      else if (kind === 'watchlater') {
        // Apply once so a large selection does not redraw the entire reel per item.
        for (const x of items) if (!deckWLHas(x.url) && watchLater.length < 300) { watchLater.unshift({ url:x.url, label:x.label || x.url, addedAt:Date.now(), done:false }); count++; }
        deckWLSave(); renderWL();
      } else if (kind === 'block') {
        const bl = deckBlocked();
        for (const x of items) { const k = deckBlockedVideoKey(x.url, x.label); if (!bl.videos.some(v => v.u && v.u === k.u)) { bl.videos.push({ ...k, label:x.label || x.url, at:Date.now() }); count++; } }
        deckBlockedSave(bl); deckBlockRefreshViews();
      }
      say(count + ' of ' + items.length + ' items ' + ({queue:'added to Media library',playQueue:'added to Media queue',watchlater:'added to Watch Later',playlist:'added to playlist',block:'blocked'}[kind]) + '.');
      return count;
    }
    function attach(id, box) {
      let s = states.get(id);
      if (!s || s.box !== box) {
        if (s?.bar?.isConnected) s.bar.remove();
        s = { box, on:false, selected:new Map(), range:window.DeckRangeSelection.create(), bar:document.createElement('div') };
        states.set(id,s); s.bar.className = 'deck-bulk-bar'; s.bar.dataset.bulkList = id;
        s.bar.append(button('Bulk select', () => { s.on = !s.on; if (!s.on) { s.selected.clear(); s.range.reset(); } paint(id); }));
        const acts = document.createElement('span'); acts.className = 'deck-bulk-acts';
        acts.append(button('All shown', () => { for (const x of rowsFor(id,box).filter(visible)) s.selected.set(canonical(x.url),x); s.range.reset(); paint(id); }), button('Clear', () => { s.selected.clear(); s.range.reset(); paint(id); }));
        for (const [k,t] of [['playQueue','Media queue'],['queue','Media library'],['watchlater','Watch Later'],['playlist','Playlist…'],['block','Block']]) acts.append(button(t, async () => { await action(k,[...s.selected.values()]); paint(id); }));
        const count = document.createElement('span'); count.className = 'deck-bulk-count'; count.setAttribute('aria-live','polite'); acts.append(count); s.bar.append(acts);
        box.before(s.bar);
        box.addEventListener('click', e => {
          const cb = e.target.closest('.deck-bulk-box'); if (!cb || !s.on) return;
          e.stopImmediatePropagation();
          const rows = rowsFor(id,box).filter(visible), key = cb.dataset.key;
          const result = s.range.apply(rows.map(x => canonical(x.url)), new Set(s.selected.keys()), key, cb.checked, e.shiftKey);
          for (const k of [...s.selected.keys()]) if (!result.selected.has(k)) s.selected.delete(k);
          for (const x of rows) if (result.selected.has(canonical(x.url))) s.selected.set(canonical(x.url),x);
          paint(id);
        },true);
        box.addEventListener('dblclick',e=>{if(e.target.closest('.deck-bulk-box'))e.stopImmediatePropagation();},true);
      }
      paint(id);
    }
    function paint(id) {
      const s = states.get(id); if (!s?.box.isConnected) return;
      if (!s.on && s.selected.size === 0 && !s.hadBoxes) {
        const L = LGRP.lists[id];
        const hasAny = L ? DeckWindowedList.children(s.box).some(el => el.matches('.queue-item,.rel-item,.continue-card')) : !!s.box.querySelector('.chip[data-url], .hs-row, .vb-card, .cat-card[data-u], .lp-row, .pl-item, .pl-row, [data-drag-url]');
        if (s.bar.hidden !== !hasAny) s.bar.hidden = !hasAny;
        if (s.box.classList.contains('deck-bulk-on')) s.box.classList.remove('deck-bulk-on');
        deckAttr(s.bar.firstChild, 'aria-pressed', false);
        const acts = s.bar.querySelector('.deck-bulk-acts'); if (acts && !acts.hidden) acts.hidden = true;
        return;
      }
      // Checkbox reconciliation does not depend on visual order. Sorting is
      // reserved for range selection and explicit "All shown" actions.
      const rows = rowsFor(id,s.box,false), present = new Set(rows.map(x=>canonical(x.url)));
      if(s.bar.hidden!==(rows.length===0))s.bar.hidden=rows.length===0;
      for (const k of s.selected.keys()) if (!present.has(k)) s.selected.delete(k);
      if (s.box.classList.contains('deck-bulk-on') !== !!s.on) s.box.classList.toggle('deck-bulk-on', s.on);
      deckAttr(s.bar.firstChild,'aria-pressed',s.on);
      const acts=s.bar.querySelector('.deck-bulk-acts');if(acts.hidden!==!s.on)acts.hidden=!s.on;
      const count=s.bar.querySelector('.deck-bulk-count'),text=s.selected.size+' selected';if(count.textContent!==text)count.textContent=text;
      let anyBox = false;
      for (const x of rows) {
        let cb = x.el.querySelector(':scope > .deck-bulk-box');
        if (s.on && !cb) { cb = document.createElement('input'); cb.type='checkbox'; cb.className='deck-bulk-box'; x.el.prepend(cb); }
        if (cb) { anyBox = true; cb.dataset.key=canonical(x.url); cb.setAttribute('aria-label','Select ' + (x.label || 'item')); cb.checked=s.selected.has(canonical(x.url)); cb.hidden=!s.on; }
      }
      s.hadBoxes = !!s.on || anyBox;
    }
    let sweepPending=false;
    function sweep() {
      sweepPending=false;
      for (const [id,L] of Object.entries(LGRP.lists)) { if(!DeckPanelRuntime.owns(id))continue;const box=L.container(); if(box) attach(id,box); }
      for (const [id,sel] of [['favorites','#favChips'],['recent','#chips'],['history','#histSearchModal .hs-list'],['vod','#vodBrowser .vb-grid'],['clips','#cbGrid'],['kickclips','#kcGrid'],['discovery','#catGrid'],['live-search','#nlGrid'],['search','#nlList'],['playlist','.pl-items']]) { if(['favorites','recent'].includes(id)&&!DeckPanelRuntime.owns(id))continue;const box=document.querySelector(sel); if(box) attach(id,box); }
      for (const [id,s] of states) if(!s.box.isConnected){s.bar.remove();states.delete(id);}
      pinButtons();
    }
    function schedule() { if(!sweepPending){sweepPending=true;requestAnimationFrame(sweep);} }
    deckBodyObserve(muts => { if(muts.some(m=>!(m.target?.closest?.('#moreMenu,#settingsModal,#palette,#deckFloatTip,#deckToasts'))&&[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&!n.matches('.deck-bulk-box,.deck-bulk-bar,.q-pin')))) schedule(); });
    function orderPins() {
      const current=ytQueue[ytQueueIndex];
      ytQueue.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
      if(current)ytQueueIndex=Math.max(0,ytQueue.indexOf(current));
    }
    function setPin(url,on) {
      if(typeof deckSecondaryAll==='function'&&deckSecondaryAll()){deckPanelRemote({type:'queue-pin',url,pinned:!!on});return;}
      const item=ytQueue.find(x=>canonical(x.url)===canonical(url)); if(!item)return;
      item.pinned=!!on;orderPins();saveQueue();renderQueue();
    }
    function pinButtons() {
      const rows = deckQueueRows();
      if (!rows.length) return;
      let byUrl = null;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.querySelector('.q-pin')) continue;
        let it = ytQueue[i];
        if (!it || it.url !== row._qurl) {
          if (!byUrl) { byUrl = new Map(); for (const x of ytQueue) byUrl.set(x.url, x); }
          it = byUrl.get(row._qurl);
        }
        if (!it) continue;
        const b = button(it.pinned ? '◆' : '◇', e => { e.stopPropagation(); setPin(it.url, !it.pinned); });
        b.className = 'q-pin';
        b.title = it.pinned ? 'Unpin from top of queue' : 'Pin to top of queue';
        b.setAttribute('aria-pressed', String(!!it.pinned));
        (row.querySelector('.q2-acts') || row).append(b);
      }
    }
    deckHook('saveQueue','217-pins-before-save',(next,args)=>{orderPins();return next(args);},{order:-100000});
    deckHook('renderQueue','217-pin-buttons',(next,args)=>{const r=next(args);pinButtons();return r;},{order:-100000});
    function duplicates() {
      const map=new Map();
      for(const [name,list] of [['Queue',ytQueue],['Watch Later',watchLater],...Object.entries(deckPlaylists).map(([n,l])=>['Playlist: '+n,l])])
        for(const item of list) {const k=canonical(item.url);if(!k)continue;if(!map.has(k))map.set(k,{key:k,item:{...item},copies:[]});const g=map.get(k);g.copies.push(name);if((!g.item.label||g.item.label===g.item.url)&&item.label)g.item.label=item.label;}
      return [...map.values()].filter(g=>g.copies.length>1);
    }
    function merge(keys,target,move) {
      const groups=duplicates().filter(g=>keys.includes(g.key));if(!groups.length)return 0;
      if(deckPlRuleOf(target)){say('Choose an editable playlist for merging.');return 0;}
      undoMerge={queue:JSON.stringify(ytQueue),index:ytQueueIndex,wl:JSON.stringify(watchLater),pls:JSON.stringify(deckPlaylists)};
      const kill=new Set(groups.map(g=>g.key)),cur=ytQueue[ytQueueIndex];
      if(move){ytQueue=ytQueue.filter(x=>!kill.has(canonical(x.url))||x===cur);watchLater=watchLater.filter(x=>!kill.has(canonical(x.url)));for(const n of Object.keys(deckPlaylists))if(!deckPlRuleOf(n))deckPlaylists[n]=deckPlaylists[n].filter(x=>!kill.has(canonical(x.url)));}
      const dest=deckPlaylists[target]||(deckPlaylists[target]=[]);
      for(const g of groups){const at=dest.findIndex(x=>canonical(x.url)===g.key);if(at<0)dest.push(deckPlNormalize(g.item));else dest[at]={...g.item,...dest[at]};}
      if(cur)ytQueueIndex=Math.max(0,ytQueue.indexOf(cur));saveQueue();deckWLSave();deckPlChanged();renderQueue();renderWL();
      undoMerge.after=JSON.stringify([ytQueue,watchLater,deckPlaylists]);
      say('Merged '+groups.length+' duplicate groups into “'+target+'”.'+(move?' The playing item and smart playlists were kept.':''));return groups.length;
    }
    function undo() {if(!undoMerge)return false;if(undoMerge.after!==JSON.stringify([ytQueue,watchLater,deckPlaylists])){say('Lists changed after the merge. Undo is no longer available.');return false;}ytQueue=JSON.parse(undoMerge.queue);ytQueueIndex=undoMerge.index;watchLater=JSON.parse(undoMerge.wl);deckPlaylists=JSON.parse(undoMerge.pls);undoMerge=null;saveQueue();deckWLSave();deckPlChanged();renderQueue();renderWL();return true;}
    function duplicateOpen() {
      const groups=duplicates(),bd=msModal('crossListMerge','<h2>Duplicates across your lists</h2><p class="hint">Merge selected groups into one playlist. Moving keeps the playing queue item and memberships in smart playlists.</p><div class="ev-list" id="mergeGroups"></div><label>Destination playlist <input id="mergeName" value="Merged items" maxlength="60"></label><label><input type="checkbox" id="mergeMove"> Move copies out of source lists</label><div class="actions"><button id="mergeUndo" type="button">Undo last merge</button><button id="mergeRun" type="button" class="primary">Merge selected</button><button id="mergeClose" type="button">Done</button></div>','ms-modal');
      bd.querySelector('#mergeGroups').innerHTML=groups.length?groups.map((g,i)=>'<label class="deck-merge-row"><input type="checkbox" checked data-group="'+i+'"><span><b>'+escHtml(g.item.label||g.item.url)+'</b><small>'+escHtml(g.copies.join(' · '))+'</small></span></label>').join(''):'<p class="ms-empty">No duplicates across Queue, Watch Later and playlists.</p>';
      bd.querySelector('#mergeClose').onclick=()=>bd.remove();bd.querySelector('#mergeUndo').onclick=()=>{if(undo()){bd.remove();duplicateOpen();}};
      bd.querySelector('#mergeRun').onclick=()=>{const name=bd.querySelector('#mergeName').value.trim();if(!name)return;const n=merge([...bd.querySelectorAll('[data-group]:checked')].map(x=>groups[+x.dataset.group].key),name,bd.querySelector('#mergeMove').checked);if(n){bd.remove();duplicateOpen();}};
    }
    function download(name,text,type) {const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:type||'text/plain;charset=utf-8'}));a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1000);}
    async function exchange(name) {
      const names=Object.keys(deckPlaylists),bd=msModal('playlistExchange','<h2>Import / export playlists</h2><label>Playlist <select id="exchangeName">'+names.map(n=>'<option>'+escHtml(n)+'</option>').join('')+'</select></label><div class="actions"><button id="exchangeM3u" type="button">Export M3U</button><button id="exchangeCsv" type="button">Export CSV</button><button id="exchangeYoutube" type="button">Export to YouTube…</button></div><hr><label>Import into <input id="exchangeTarget" maxlength="60" value="Imported playlist"></label><input id="exchangeFile" type="file" accept=".m3u,.m3u8,.csv,.json,.deckpl"><textarea id="exchangeText" rows="5" placeholder="Paste M3U, CSV, share code, or a YouTube playlist URL"></textarea><p class="hint" id="exchangeStatus">Imports add unique items to the chosen playlist.</p><div class="actions"><button id="exchangeImport" type="button" class="primary">Import</button><button id="exchangeClose" type="button">Done</button></div>','ms-modal');
      if(names.includes(name))bd.querySelector('#exchangeName').value=name;
      const status=bd.querySelector('#exchangeStatus');
      for(const f of ['M3u','Csv'])bd.querySelector('#exchange'+f).onclick=()=>{const n=bd.querySelector('#exchangeName').value;if(!n)return;download(n.replace(/[<>:"/\\|?*]/g,'_')+'.'+f.toLowerCase(),window.DeckPlaylistFormats.stringify(deckPlaylists[n]||[],f.toLowerCase()));};
      bd.querySelector('#exchangeFile').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(file.size>10*1024*1024){status.textContent='Choose a playlist smaller than 10 MB.';return;}bd.querySelector('#exchangeText').value=await file.text();};
      bd.querySelector('#exchangeImport').onclick=async()=>{try{const raw=bd.querySelector('#exchangeText').value.trim(),target=bd.querySelector('#exchangeTarget').value.trim();if(!raw||!target)return;let items,note='';const yt=raw.match(/^https:\/\/(?:www\.)?youtube\.com\/.*[?&]list=([\w-]+)/i);if(yt){status.textContent='Reading YouTube playlist…';let r=await window.deck.playlistImportYoutube(yt[1]);if(r?.needAuth){r=await window.deck.ytPlaylist(yt[1]);if(!r?.ok)throw Error('Connect YouTube in Settings for private playlists. '+(r?.error||''));if(r.items?.length>=150)note=' Public import may be incomplete; connect YouTube to import a larger playlist.';}if(!r?.ok)throw Error(r?.error||'Playlist unavailable');items=r.items;if(r.truncated)note=' Import stopped at the 2,000-item limit.';if(r.partial)note=' Partial import: '+r.error;}else{let decoded;try{decoded=deckPlDecode(raw);} catch (_e) { deckDebugCatch('217-library-workflows', _e); }items=decoded?.items||window.DeckPlaylistFormats.parse(raw);}
        items=items.map(x=>({...x,url:/^[A-Za-z]:[\\/]/.test(x.url)?pathToFileUrl(x.url):x.url})).filter(x=>!!deckPlNormalize(x));if(!items.length)throw Error('No playable items found');const n=deckPlAddItems(target,items);status.textContent=n+' items imported.'+note;}catch(e){status.textContent=e.message;}};
      bd.querySelector('#exchangeYoutube').onclick=()=>youtubeExport(bd.querySelector('#exchangeName').value,status);
      bd.querySelector('#exchangeClose').onclick=()=>bd.remove();
    }
    async function youtubeExport(name,status) {
      const items=deckPlaylists[name]||[],videoIds=[...new Set(items.map(x=>parseUrl(x.url)).filter(p=>p?.kind==='youtube'&&p.id).map(p=>p.id))];
      if(!videoIds.length){status.textContent='This playlist has no YouTube videos.';return;}
      const bd=msModal('youtubeExportReview','<h2>Export playlist to YouTube</h2><p>'+videoIds.length+' YouTube videos will be added to a new private playlist named “'+escHtml(name)+'”. '+(items.length-videoIds.length)+' other or duplicate entries will be skipped.</p><p class="hint">Uses the YouTube account connected in Settings. Large playlists use YouTube API quota.</p><div class="actions"><button id="ytExportGo" type="button" class="primary">Create private playlist</button><button id="ytExportCancel" type="button">Cancel</button></div>','ms-modal');
      bd.querySelector('#ytExportCancel').onclick=()=>bd.remove();bd.querySelector('#ytExportGo').onclick=async e=>{e.target.disabled=true;status.textContent='Exporting…';try{const r=await window.deck.playlistExportYoutube({title:name,videoIds});if(!r?.ok)throw Error(r?.error||'Export failed');status.textContent='Added '+r.added+' of '+videoIds.length+' videos. '+(r.error||'');const a=document.createElement('a');a.textContent='Open YouTube playlist';a.href=r.url;a.onclick=ev=>{ev.preventDefault();window.deck.openExternal(r.url);};status.append(' ',a);bd.remove();}catch(err){status.textContent=err.message;e.target.disabled=false;}};
    }
    deckPaletteExtra.push({label:'Duplicates across Queue, Watch Later and playlists…',run:duplicateOpen,hay:'merge duplicate consolidate library'},{label:'Import / export playlists (M3U, CSV, YouTube)…',run:()=>exchange(),hay:'playlist export import m3u csv youtube'},{label:'Undo last duplicate merge',run:undo,hay:'undo library merge'});
    deckBodyObserve(()=>{const head=document.querySelector('.pl-win-tools');if(head&&!head.querySelector('.pl-w-exchange')){const b=button('Import / export…',()=>exchange(deckPlWin.name));b.className='fx-modal-btn pl-w-exchange';head.append(b);}},{subtree:false});
    window.DeckLibraryWorkflows={action,duplicates,merge,undo,setPin,exchange,download,itemOf};
    Object.assign(window.__deck25,{libraryBulkAction:action,crossListDuplicates:duplicates,crossListMerge:merge,crossListUndo:undo,queuePin:setPin,playlistExchange:exchange,bulkSweep:sweep});
    orderPins();sweep();
  })();
