  // Public YouTube collections are browsable entities, separate from videos.
  function deckYouTubePlaylistId(raw){try{const url=new URL(raw);return /^(www\.|m\.)?youtube\.com$/.test(url.hostname)&&url.pathname==='/playlist'&&/^[\w-]{12,}$/.test(url.searchParams.get('list')||'')?url.searchParams.get('list'):null;}catch(_){return null;}}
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
  async function deckYouTubePlaylistRead(url){const id=deckYouTubePlaylistId(url);if(!id)throw Error('This is not a YouTube playlist link.');const cached=vbPlaylistCache.get(id);if(cached&&Date.now()-cached.at<300000)return cached.result;const result=await window.deck.ytPlaylist(id);if(!result?.ok)throw Error(result?.error||'Playlist unavailable.');vbPlaylistCache.set(id,{at:Date.now(),result});return result;}
  async function deckYouTubePlaylistOpen(url,label){
    vbBuild();vbSearchCancel();vbResShow(false);deckVB.el.classList.add('open');
    const gen=++deckVB.gen;deckVB.searchState=null;deckVB.playlistSource={url,label};
    Object.assign(deckVB,{platform:'youtube',channel:'playlist:'+deckYouTubePlaylistId(url),tab:'playlist-items',info:{title:label||'YouTube playlist',url},items:[],cont:null,done:true,loading:true,err:'',page:0});vbRender();
    try{const result=await deckYouTubePlaylistRead(url);if(gen!==deckVB.gen||deckVB.playlistSource?.url!==url)return;
      deckVB.items=result.items.map(video=>({...video,plat:'youtube',dur:video.dur||null,ts:video.ts||null}));deckVB.info.title=result.title||label||'YouTube playlist';deckVB.playlistSource.label=deckVB.info.title;
      if(result.partial||result.truncated)deckVB.err='Only part of this playlist was loaded. '+(result.error||'');
      vbBrowseRemember({platform:'youtube',channel:deckVB.channel,tab:'playlist-items',url,label:deckVB.info.title,playlist:true});
    }catch(error){if(gen===deckVB.gen)deckVB.err=String(error.message||error);}finally{if(gen===deckVB.gen){deckVB.loading=false;vbRender();}}
  }
  async function deckYouTubePlaylistAction(url,action,label,slot=activeSlot){
    if(deckSecondaryAll()){deckPanelRemote({type:'youtube-playlist-action',url,action,title:label,slot});deckSecondarySay('Playlist action sent to the main window.');return true;}
    try{const result=await deckYouTubePlaylistRead(url),items=result.items.map(video=>({url:video.url,label:video.title||video.label||video.url}));if(!items.length)throw Error('This playlist has no available videos.');
      if(action==='save'){let name=result.title||label||'YouTube playlist',suffix=2,base=name;while(deckPlaylists[name])name=base+' ('+(suffix++)+')';deckPlAddItems(name,items);errorLine.textContent='Saved '+items.length+' videos as “'+name+'”.';}
      else if(action==='playQueue'){if(window.DeckPlayQueue&&typeof window.DeckPlayQueue.addMany==='function')window.DeckPlayQueue.addMany(items);}
      else{const added=items.map(item=>deckQueueAddItem(item.url,item.label));deckQueueReport(added,'playlist');if(action==='play'){ytQueueIndex=deckInQueue(items[0].url);saveQueue();renderQueue();input.value=items[0].url;loadUrl(items[0].url,slot);wireYouTubeEnd(slot);if(queueAutoplay)queueAutoplay.checked=true;}}
      if(result.partial||result.truncated)errorLine.textContent+=' Only the available part of this playlist was included.';
      return items.length;
    }catch(error){errorLine.textContent='Playlist: '+String(error.message||error);return false;}
  }
  const vbPlaylistTabs=vbTabs;vbTabs=function(){return deckVB.playlistSource?[['playlist-items','Playlist videos']]:vbPlaylistTabs.apply(this,arguments);};
  const vbPlaylistReload=vbReload;vbReload=function(){if(deckVB.playlistSource)return deckYouTubePlaylistOpen(deckVB.playlistSource.url,deckVB.playlistSource.label);return vbPlaylistReload.apply(this,arguments);};
  const vbPlaylistChannel=vbOpenChannel;vbOpenChannel=function(platform,channel,tab){deckVB.playlistSource=null;const value=vbPlaylistChannel.apply(this,arguments);if(['youtube','twitch','kick'].includes(platform))vbBrowseRemember({platform,channel:String(channel),tab:deckVB.tab,label:deckVB.info?.title||String(channel),url:vbChanUrl(platform,channel)});return value;};
  const vbPlaylistSearch=vbSearch;vbSearch=function(query){if(deckYouTubePlaylistId(query))return deckYouTubePlaylistOpen(String(query));return vbPlaylistSearch.apply(this,arguments);};
  const vbPlaylistLoad=loadUrl;loadUrl=function(raw,slot){if(deckYouTubePlaylistId(raw))return deckYouTubePlaylistAction(String(raw),'play','',Number.isInteger(slot)?slot:activeSlot);return vbPlaylistLoad.apply(this,arguments);};
  const vbPlaylistParse=parseUrl;parseUrl=function(raw){const id=deckYouTubePlaylistId(raw);return id?{kind:'youtube-playlist',id,url:String(raw),label:'YouTube playlist'}:vbPlaylistParse.apply(this,arguments);};
  const vbPlaylistBuild=vbBuild;vbBuild=function(){const value=vbPlaylistBuild.apply(this,arguments);if(!deckVB.el.querySelector('.vb-history')){const history=document.createElement('details');history.className='vb-history';history.innerHTML='<summary title="Recently browsed channels and playlists">'+deckIcon('history')+'<span>Recent</span></summary><div class="vb-history-list"></div>';const head=deckVB.el.querySelector('.vb-head');head.insertBefore(history,head.querySelector('.vb-refresh')||head.querySelector('.vb-close'));history.addEventListener('toggle',()=>{if(history.open)vbBrowseHistoryPaint();});vbBrowseHistoryPaint();}return value;};
  Object.assign(window.__deck25,{vodOpen:opts=>deckVodBrowserOpen(opts),youtubePlaylistOpen:(...args)=>deckYouTubePlaylistOpen(...args),youtubePlaylistAction:deckYouTubePlaylistAction,vodBrowseHistory:vbBrowseHistory});
