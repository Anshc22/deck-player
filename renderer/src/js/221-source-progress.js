  // Download coverage on torrent players, Reddit media and saved Twitch clips collections.
  (function(){
    const pending=new WeakSet();
    function streamUrl(i,v){return [slots[i]?.url,v?._nvSrc,v?.currentSrc].find(u=>/^http:\/\/127\.0\.0\.1:\d+\/stream\/[a-f\d]{40,64}\/\d+\?token=/.test(u||''));}
    async function progressTick(){
      if(document.hidden||!window.deck.torrentStreamCoverage)return;
      for(let i=0;i<MAX_SLOTS;i++){
        const v=screens[i]?.querySelector('video'),url=streamUrl(i,v);if(!v||!url||pending.has(v))continue;const track=v.closest('.nv-wrap')?.querySelector('.nv-track');if(!track)continue;pending.add(v);
        try{const r=await window.deck.torrentStreamCoverage(url);if(!v.isConnected||url!==streamUrl(i,v))continue;let layer=track.querySelector('.torrent-coverage');if(!layer){layer=document.createElement('canvas');layer.width=1024;layer.height=4;layer.className='torrent-coverage';track.prepend(layer);}const ctx=layer.getContext('2d');ctx.clearRect(0,0,1024,4);
          const prog=track.closest('.nv-progress');if(!r?.ok){prog.dataset.downloadCoverage='';prog.setAttribute('aria-description','Seek · '+(r?.error||'Download status unavailable'));continue;}
          // A single canvas remains cheap even for a highly fragmented torrent.
          ctx.fillStyle=getComputedStyle(track).getPropertyValue('--focus').trim()||'#69b5ff';for(const [a,b] of r.ranges)ctx.fillRect(a*1024,0,Math.max(.5,(b-a)*1024),4);
          const pct=Math.floor(r.progress*100);prog.dataset.downloadCoverage=pct+'% downloaded';prog.setAttribute('aria-description',pct+'% of this file downloaded · shaded seek-bar areas show available bytes (approximate timeline positions)');
          if(typeof fxRunwayPaint==='function')fxRunwayPaint(i,v,r);
          window.DeckDownloadContinuity?.coverage(i,v,url,r);
        }catch(e){deckWarn('221-stream-coverage',e);}finally{pending.delete(v);}
      }
    }
    setInterval(progressTick,3000);
    const parse=parseUrl;parseUrl=function(raw){try{const u=new URL(String(raw).trim()),host=u.hostname.toLowerCase().replace(/^(www\.|old\.|new\.)/,'');if((host==='reddit.com'&&/\/comments\/[a-z0-9]+/i.test(u.pathname))||host==='redd.it'||host==='v.redd.it')return {kind:'webvideo',url:u.href,label:'Reddit video',source:'reddit'};} catch (_e) { deckDebugCatch('221-source-progress', _e); }return parse.apply(this,arguments);};
    const plat=deckPlatOf;deckPlatOf=function(url){try{const host=new URL(url).hostname;if(/(^|\.)(reddit\.com|redd\.it)$/.test(host))return 'reddit';} catch (_e) { deckDebugCatch('221-source-progress', _e); }return plat.apply(this,arguments);};
    const resolve=deckUniversalResolve;deckUniversalResolve=async function(url,opts){let u;try{u=new URL(url);} catch (_e) { deckDebugCatch('221-source-progress', _e); }if(u&&/(^|\.)reddit\.com$/.test(u.hostname)&&/\/comments\//.test(u.pathname)){
      try{const path=u.pathname.replace(/\/$/,'')+'.json',r=await window.deck.fetchJson('https://www.reddit.com'+path+'?raw_json=1'),post=r?.data?.[0]?.data?.children?.[0]?.data,media=(post?.secure_media||post?.media)?.reddit_video||post?.crosspost_parent_list?.[0]?.secure_media?.reddit_video;
        const manifest=media?.hls_url||media?.dash_url;if(manifest&&/^https:\/\/v\.redd\.it\//.test(manifest))return {ok:true,t:'direct',url:manifest,ext:/\.mpd(?:\?|$)/.test(manifest)?'mpd':'m3u8',title:post.title,thumb:post.thumbnail,headers:{Referer:'https://www.reddit.com/'},via:'Reddit'};
        const linked=post?.url_overridden_by_dest;if(linked&&/^https?:/.test(linked)&&!/(^|\.)reddit\.com$/.test(new URL(linked).hostname))return resolve.call(this,linked,opts);
      }catch(e){deckWarn('221-reddit-resolve',e);}
    }return resolve.apply(this,arguments);};
    // Rumble watch-page resolution and retry UI live in 237-media-convenience.
    function saveCollection(){const selected=CB.items.filter(x=>CB.sel.has(x.url));if(!selected.length){errorLine.textContent='Select Twitch clips first.';return;}askText('Save Twitch clips collection','Twitch clips','Saved as a regular playlist; clips keep their original links.').then(name=>{if(name?.trim())deckPlAddItems(name.trim().slice(0,60),selected.map(x=>({url:x.url,label:x.title})));});}
    function decorate(){const actions=document.querySelector('#cbModal .actions');if(actions&&!actions.querySelector('.save-clip-collection')){const b=document.createElement('button');b.type='button';b.className='save-clip-collection';b.textContent='Save collection…';b.onclick=saveCollection;actions.prepend(b);}}
    function sourceHub(){const bd=msModal('sourceHub','<h2>More video sources</h2><p class="hint">Open Rumble, Odysee, Vimeo or Reddit video links in a slot, or add them to your Media queue or Media library. Availability depends on the source’s public player. Reddit uses its audio/video manifest when available.</p><input id="sourceUrl" type="url" placeholder="Paste a video URL"><div class="actions"><button id="sourcePlay" type="button" class="primary">Play</button><button id="sourceQueue" type="button" title="Add to Media library or Media queue">＋ Add…</button><button id="sourceClips" type="button">Twitch clips / collections</button><button id="sourceClose" type="button">Done</button></div>','ms-modal');const url=()=>bd.querySelector('#sourceUrl').value.trim();bd.querySelector('#sourcePlay').onclick=()=>{if(url())loadUrl(url(),activeSlot);};bd.querySelector('#sourceQueue').onclick=(e)=>{e.stopPropagation();const u=url();if(!u)return;if(typeof deckAddMenuOpen==='function')deckAddMenuOpen(e.currentTarget,u,u);else deckQueueAddItem(u);};bd.querySelector('#sourceClips').onclick=()=>{bd.remove();cbOpen();};bd.querySelector('#sourceClose').onclick=()=>bd.remove();}
    deckBodyObserve(decorate);deckPaletteExtra.push({label:'More sources: Rumble, Odysee, Vimeo, Reddit, Twitch clips…',run:sourceHub,hay:'sources platforms reddit rumble odysee vimeo collection twitch clips'});
    Object.assign(window.__deck25,{torrentCoverageTick:progressTick,sourceHub,clipCollectionSave:saveCollection});
  })();
