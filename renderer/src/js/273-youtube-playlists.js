  // Public YouTube collections are browsable entities, separate from videos.
  function deckYouTubePlaylistId(raw){try{const url=new URL(String(raw||'').trim());return /^(www\.|m\.)?youtube\.com$/.test(url.hostname)&&url.pathname==='/playlist'&&/^[\w-]{12,}$/.test(url.searchParams.get('list')||'')?url.searchParams.get('list'):null;}catch(_){return null;}}
  function deckYouTubeWatchListId(raw){try{const url=new URL(String(raw||'').trim());if(!/^(www\.|m\.)?youtube\.com$/.test(url.hostname))return null;const list=url.searchParams.get('list')||'';if(!/^(?:PL|UU|OLAK|FL)[\w-]{10,}$/.test(list))return null;if(url.pathname==='/watch'||url.pathname==='/playlist')return list;return null;}catch(_){return null;}}
  function deckYouTubePlaylistAnyId(raw){return deckYouTubePlaylistId(raw)||deckYouTubeWatchListId(raw);}
  function deckYouTubeWatchVideoId(raw){try{const url=new URL(String(raw||'').trim());const v=url.searchParams.get('v')||'';return /^[A-Za-z0-9_-]{11}$/.test(v)?v:null;}catch(_){return null;}}
  const deckPlProg = { el: null, timer: 0 };
  function deckPlaylistProgress(opts){
    try{
      if(deckPlProg.timer){clearTimeout(deckPlProg.timer);deckPlProg.timer=0;}
      let el=deckPlProg.el||document.getElementById('deckPlaylistProgress');
      if(!el){
        el=document.createElement('div');
        el.id='deckPlaylistProgress';
        el.className='dk-pl-prog';
        el.setAttribute('role','status');
        el.setAttribute('aria-live','polite');
        el.innerHTML='<div class="dk-pl-prog-top"><span class="dk-pl-prog-title"></span><span class="dk-pl-prog-count"></span><button type="button" class="dk-pl-prog-x" aria-label="Dismiss">&times;</button></div><div class="dk-pl-prog-sub"></div><div class="dk-pl-prog-track"><i class="dk-pl-prog-fill"></i></div><div class="dk-pl-prog-act" hidden></div>';
        el.querySelector('.dk-pl-prog-x').addEventListener('click',()=>{el.classList.remove('open');});
        document.body.appendChild(el);
        deckPlProg.el=el;
      }
      const o=opts||{};
      el.classList.remove('is-ok','is-err','is-indet');
      if(o.state==='ok')el.classList.add('is-ok');
      else if(o.state==='err')el.classList.add('is-err');
      else if(o.indeterminate)el.classList.add('is-indet');
      el.querySelector('.dk-pl-prog-title').textContent=String(o.title||'YouTube playlist');
      const countEl=el.querySelector('.dk-pl-prog-count');
      countEl.textContent=o.total>0?(Math.min(o.done||0,o.total)+' / '+o.total):(o.countText||'');
      const subEl=el.querySelector('.dk-pl-prog-sub');
      subEl.textContent=String(o.sub||'');
      subEl.hidden=!o.sub;
      const fill=el.querySelector('.dk-pl-prog-fill');
      const pct=o.state==='ok'?100:(o.total>0?Math.max(0,Math.min(100,Math.round(((o.done||0)/o.total)*100))):0);
      fill.style.width=o.indeterminate?'38%':(pct+'%');
      const actEl=el.querySelector('.dk-pl-prog-act');
      actEl.replaceChildren();
      if(o.actionLabel&&typeof o.onAction==='function'){
        const btn=document.createElement('button');btn.type='button';btn.className='dk-pl-prog-btn';btn.textContent=o.actionLabel;
        btn.addEventListener('click',()=>{try{o.onAction();}catch(_e){}el.classList.remove('open');});
        actEl.appendChild(btn);actEl.hidden=false;
      }else{actEl.hidden=true;}
      el.classList.add('open');
      if(o.autoHideMs>0){deckPlProg.timer=setTimeout(()=>{el.classList.remove('open');deckPlProg.timer=0;},o.autoHideMs);}
      return el;
    }catch(_){return null;}
  }
  const vbPlaylistCache=new Map(),VB_HISTORY_KEY='deck_vod_browse_history_v1';
  function vbBrowseHistory(){try{const rows=JSON.parse(localStorage.getItem(VB_HISTORY_KEY)||'[]');return Array.isArray(rows)?rows.filter(row=>row&&['youtube','twitch','kick','all'].includes(row.platform)&&typeof row.channel==='string').slice(0,30):[];}catch(_){return [];}}
  function vbBrowseRemember(row){const key=JSON.stringify([row.platform,row.channel,row.tab,row.url]);const rows=vbBrowseHistory().filter(old=>JSON.stringify([old.platform,old.channel,old.tab,old.url])!==key);rows.unshift({...row,at:Date.now()});localStorage.setItem(VB_HISTORY_KEY,JSON.stringify(rows.slice(0,30)));vbBrowseHistoryPaint();}
  function vbBrowseHistoryPaint(){
    const host=deckVB.el?.querySelector('.vb-history-list');if(!host)return;host.replaceChildren();
    for(const row of vbBrowseHistory()){
      const button=document.createElement('button');button.type='button';button.className='vb-history-row';
      button.dataset.url=row.url||vbChanUrl(row.platform,row.channel)||'';
      button.innerHTML=(typeof deckAvatarTag==='function'&&button.dataset.url?deckAvatarTag(button.dataset.url,20):deckPlatSvg(row.platform))+'<span></span><small></small>';
      button.querySelector('span').textContent=row.label||row.channel;
      button.querySelector('small').textContent=row.playlist?'Playlist':row.tab==='playlists'?'Channel playlists':row.platform;
      button.addEventListener('click',()=>{host.parentElement.open=false;if(row.playlist)deckYouTubePlaylistOpen(row.url,row.label);else deckVodBrowserOpen({platform:row.platform,channel:row.channel,tab:row.tab});});host.append(button);
    }
    if(!host.children.length){const empty=document.createElement('p');empty.className='hint';empty.textContent='Channels and playlists you browse appear here.';host.append(empty);}
  }
  async function deckYouTubePlaylistRead(url){const id=deckYouTubePlaylistAnyId(url);if(!id)throw Error('This is not a YouTube playlist link.');const cached=vbPlaylistCache.get(id);if(cached&&Date.now()-cached.at<300000)return cached.result;const result=await window.deck.ytPlaylist(id);if(!result?.ok)throw Error(result?.error||'Playlist unavailable.');vbPlaylistCache.set(id,{at:Date.now(),result});return result;}
  async function deckYouTubePlaylistOpen(url,label){
    vbBuild();vbSearchCancel();vbResShow(false);deckVB.el.classList.add('open');
    const id=deckYouTubePlaylistAnyId(url);
    const canonUrl=id?'https://www.youtube.com/playlist?list='+id:url;
    const gen=++deckVB.gen;deckVB.searchState=null;deckVB.playlistSource={url:canonUrl,label};
    Object.assign(deckVB,{platform:'youtube',channel:'playlist:'+id,tab:'playlist-items',info:{title:label||'YouTube playlist',url:canonUrl},items:[],cont:null,done:true,loading:true,err:'',page:0});vbRender();
    try{const result=await deckYouTubePlaylistRead(canonUrl);if(gen!==deckVB.gen||deckVB.playlistSource?.url!==canonUrl)return;
      deckVB.items=result.items.map(video=>({...video,plat:'youtube',dur:video.dur||null,ts:video.ts||null}));deckVB.info.title=result.title||label||'YouTube playlist';deckVB.playlistSource.label=deckVB.info.title;
      if(result.partial||result.truncated)deckVB.err='Only part of this playlist was loaded. '+(result.error||'');
      vbBrowseRemember({platform:'youtube',channel:deckVB.channel,tab:'playlist-items',url:canonUrl,label:deckVB.info.title,playlist:true});
    }catch(error){if(gen===deckVB.gen)deckVB.err=String(error.message||error);}finally{if(gen===deckVB.gen){deckVB.loading=false;vbRender();}}
  }
  async function deckYouTubePlaylistAction(url,action,label,slot=activeSlot){
    if(deckSecondaryAll()){deckPanelRemote({type:'youtube-playlist-action',url,action,title:label,slot});deckSecondarySay('Playlist action sent to the main window.');return true;}
    const actionVerb=action==='save'?'Saving playlist':action==='playQueue'?'Adding to Media queue':action==='play'?'Loading playlist':'Adding to Media library';
    const nextTick=()=>new Promise(r=>setTimeout(r,16));
    deckPlaylistProgress({title:'Fetching YouTube playlist…',sub:label||'',indeterminate:true});
    try{
      const result=await deckYouTubePlaylistRead(url),items=result.items.map(video=>({url:video.url,label:video.title||video.label||video.url}));
      if(!items.length)throw Error('This playlist has no available videos.');
      const plTitle=result.title||label||'YouTube playlist';
      const total=items.length;
      const chunk=total>24?10:6;
      if(action==='save'){
        let name=plTitle,suffix=2,base=name;while(deckPlaylists[name])name=base+' ('+(suffix++)+')';
        deckPlaylistProgress({title:actionVerb+'…',sub:name,done:0,total});
        for(let i=0;i<total;i+=chunk){
          deckPlAddItems(name,items.slice(i,i+chunk));
          deckPlaylistProgress({title:actionVerb+'…',sub:name,done:Math.min(i+chunk,total),total});
          if(i+chunk<total)await nextTick();
        }
        errorLine.textContent='Saved '+total+' videos as “'+name+'”.';
        deckPlaylistProgress({title:'Saved '+total+' videos as playlist',sub:name,done:total,total,state:'ok',actionLabel:'Open playlist',onAction:()=>{if(typeof deckPlOpen==='function')deckPlOpen(name);},autoHideMs:5000});
      }else if(action==='playQueue'){
        deckPlaylistProgress({title:actionVerb+'…',sub:plTitle,done:0,total});
        if(window.DeckPlayQueue&&typeof window.DeckPlayQueue.addMany==='function'){
          for(let i=0;i<total;i+=chunk){
            window.DeckPlayQueue.addMany(items.slice(i,i+chunk));
            deckPlaylistProgress({title:actionVerb+'…',sub:plTitle,done:Math.min(i+chunk,total),total});
            if(i+chunk<total)await nextTick();
          }
        }
        deckPlaylistProgress({title:'Added '+total+' videos to Media queue',sub:plTitle,done:total,total,state:'ok',autoHideMs:4200});
      }else{
        const added=[];
        deckPlaylistProgress({title:actionVerb+'…',sub:plTitle,done:0,total});
        for(let i=0;i<total;i+=chunk){
          const slice=items.slice(i,i+chunk);
          for(const item of slice)added.push(deckQueueAddItem(item.url,item.label));
          try{saveQueue();renderQueue();}catch(_e){}
          deckPlaylistProgress({title:actionVerb+'…',sub:plTitle,done:Math.min(i+chunk,total),total});
          if(i+chunk<total)await nextTick();
        }
        deckQueueReport(added,'playlist');
        const newCount=added.filter(r=>r==='added').length;
        const dupCount=added.filter(r=>r==='dup').length;
        if(action==='play'){
          const startVid=deckYouTubeWatchVideoId(url);
          const startItem=(startVid&&items.find(it=>deckYouTubeWatchVideoId(it.url)===startVid))||items[0];
          ytQueueIndex=deckInQueue(startItem.url);saveQueue();renderQueue();input.value=startItem.url;
          vbPlaylistLoad(startItem.url,slot);wireYouTubeEnd(slot);if(queueAutoplay)queueAutoplay.checked=true;
        }
        const summary=newCount?(action==='play'?'Playing & queued ':'Added ')+newCount+' video'+(newCount===1?'':'s')+' to Media library'+(dupCount?' ('+dupCount+' already in library)':''):(dupCount?'All '+dupCount+' videos already in Media library':'Playlist processed');
        deckPlaylistProgress({title:summary,sub:plTitle,done:total,total,state:'ok',autoHideMs:4500});
      }
      if(result.partial||result.truncated)errorLine.textContent+=' Only the available part of this playlist was included.';
      return items.length;
    }catch(error){
      const msg=String(error.message||error);
      errorLine.textContent='Playlist: '+msg;
      deckPlaylistProgress({title:'Playlist import failed',sub:msg,state:'err',autoHideMs:5500});
      return false;
    }
  }
  const vbPlaylistTabs=vbTabs;vbTabs=function(){return deckVB.playlistSource?[['playlist-items','Playlist videos']]:vbPlaylistTabs.apply(this,arguments);};
  const vbPlaylistReload=vbReload;vbReload=function(){if(deckVB.playlistSource)return deckYouTubePlaylistOpen(deckVB.playlistSource.url,deckVB.playlistSource.label);return vbPlaylistReload.apply(this,arguments);};
  const vbPlaylistChannel=vbOpenChannel;vbOpenChannel=function(platform,channel,tab){deckVB.playlistSource=null;const value=vbPlaylistChannel.apply(this,arguments);if(['youtube','twitch','kick'].includes(platform))vbBrowseRemember({platform,channel:String(channel),tab:deckVB.tab,label:deckVB.info?.title||String(channel),url:vbChanUrl(platform,channel)});return value;};
  const vbPlaylistSearch=vbSearch;vbSearch=function(query){if(deckYouTubePlaylistAnyId(query))return deckYouTubePlaylistOpen(String(query));return vbPlaylistSearch.apply(this,arguments);};
  const vbPlaylistLoad=loadUrl;loadUrl=function(raw,slot){if(deckYouTubePlaylistAnyId(raw))return deckYouTubePlaylistAction(String(raw),'play','',Number.isInteger(slot)?slot:activeSlot);return vbPlaylistLoad.apply(this,arguments);};
  const vbPlaylistParse=parseUrl;parseUrl=function(raw){const id=deckYouTubePlaylistId(raw);return id?{kind:'youtube-playlist',id,url:String(raw),label:'YouTube playlist'}:vbPlaylistParse.apply(this,arguments);};
  const vbPlaylistBuild=vbBuild;vbBuild=function(){const value=vbPlaylistBuild.apply(this,arguments);if(!deckVB.el.querySelector('.vb-history')){const history=document.createElement('details');history.className='vb-history';history.innerHTML='<summary title="Recently browsed channels and playlists">'+deckIcon('history')+'<span>Recent</span></summary><div class="vb-history-list"></div>';const head=deckVB.el.querySelector('.vb-head');head.insertBefore(history,head.querySelector('.vb-refresh')||head.querySelector('.vb-close'));history.addEventListener('toggle',()=>{if(history.open)vbBrowseHistoryPaint();});vbBrowseHistoryPaint();}return value;};
  Object.assign(window.__deck25,{vodOpen:opts=>deckVodBrowserOpen(opts),youtubePlaylistOpen:(...args)=>deckYouTubePlaylistOpen(...args),youtubePlaylistAction:deckYouTubePlaylistAction,playlistProgress:deckPlaylistProgress,vodBrowseHistory:vbBrowseHistory});
