  // One filter state and toolbar for provider search and saved channel feeds.
  function vbUnifiedSync() {
    Object.assign(deckVB, {searchRange:deckVB.range, searchDur:deckVB.durFilter, searchViews:deckVB.viewsMin,
      searchFav:deckVB.favOnly, searchUnwatched:vbHideWatched(), searchFilter:deckVB.q,
      searchSort:({date:'newest',shortest:'duration-asc'}[deckVB.sort]||deckVB.sort)});
  }
  function vbDisplayedVideos(){
    if(deckVB.searchState&&!deckVB.el?.querySelector('.vb-res-wrap')?.hidden)return [...deckVB.el.querySelectorAll('.vb-video-result')].filter(card=>card.style.display!=='none').map(card=>card._vbVideo).filter(Boolean);
    return vbVisible().slice(deckVB.page*VB_PAGE,(deckVB.page+1)*VB_PAGE);
  }
  // A channel is not a video: upload range, length, views, watch state and
  // "only new" describe the videos inside it, so they never remove the
  // channel itself from the channel results. Only channel-level filters
  // (the text filter and favorites) narrow the list.
  function vbFilterChannels() {
    const state=deckVB.searchState,box=deckVB.el?.querySelector('.vb-results');if(!box||!state)return;
    const q=String(deckVB.searchFilter||'').trim().toLowerCase(),favs=vbFavChannelSet();
    for(const card of box.querySelectorAll('.vb-channel-result')){
      const channel=card._vbChannel;if(!channel)continue;
      const ok=(!q||String(card.dataset.vbText||'').indexOf(q)>=0)&&(!deckVB.favOnly||favs.has(vbSelKey(channel.platform,channel.channel)));
      card.style.display=ok?'':'none';
      card.querySelector('em').textContent=(channel.live?'LIVE · ':'')+(channel.sub||'');
    }
    const head=box.querySelector('.vb-search-channel-heading');
    if(head)head.style.display=[...box.querySelectorAll('.vb-channel-result')].some(card=>card.style.display!=='none')?'':'none';
    vbResHead();
  }
  function vbUnifiedBuild(){
    const el=deckVB.el;if(!el||el.classList.contains('vb-unified'))return;
    el.classList.add('vb-unified');
    // Undo the old nested disclosures, keeping their actual input nodes.
    for(const details of el.querySelectorAll('#deckVodFilters,#deckVodSearchFilters,#deckVodSearchScope')){const body=details.querySelector('.deck-controls-body');details.replaceWith(...body.children);}
    const search=el.querySelector('.vb-search'),filters=el.querySelector('.vb-filters');
    const channels=document.createElement('details');channels.className='vb-channel-picker';
    channels.open=false;
    channels.addEventListener('toggle',()=>{deckVB.channelsOpen=channels.open;vbSavePrefs();});
    const summary=document.createElement('summary');summary.textContent='Channels';channels.append(summary);el.querySelector('.vb-picks').before(channels);channels.append(el.querySelector('.vb-picks'));
    search.after(filters);
    filters.querySelector('.vb-range option[value=all]').defaultSelected=true;
    const group=deckControlsGroup(filters,'deckVodFilters','Filters',[...filters.children].filter(node=>!node.matches('.vb-filter')&&!node.querySelector('.vb-sort')));
    group.open=false;
    group.addEventListener('toggle',()=>{deckVB.filtersOpen=group.open;vbSavePrefs();});
    const reset=document.createElement('button');reset.type='button';reset.className='vb-unified-reset';reset.dataset.keepActionLabel='';reset.title='Reset all VOD filters';reset.setAttribute('aria-label',reset.title);reset.textContent='Reset';
    const updateSummaryLabels=()=>{
      try {
        const defaultHideWatched = typeof deckHideWatchedVod === 'function' ? !!deckHideWatchedVod() : true;
        const activeFilters=[
          deckVB.range && deckVB.range !== 'all' && deckVB.range !== '30d',
          deckVB.durFilter && deckVB.durFilter !== 'all',
          Number(deckVB.viewsMin) > 0,
          !!deckVB.favOnly,
          !!vbHideWatched() !== defaultHideWatched,
          !!deckVB.onlyNew,
          !!VB3.quick,
          !!VB3.mode
        ].filter(Boolean).length;
        const fSum=group.querySelector(':scope > summary');
        if(fSum) fSum.textContent=activeFilters ? 'Filters ('+activeFilters+' active)' : 'Filters';
        const selCount=vbSelList().length;
        const totalChans=el.querySelectorAll('.vb-pick:not(.vb-pick-all)').length;
        summary.textContent=selCount ? 'Channels ('+selCount+' selected'+(totalChans?' of '+totalChans:'')+')' : (totalChans ? 'Channels ('+totalChans+')' : 'Channels');
      } catch(_) {}
    };
    el._vbUpdateSummaries=updateSummaryLabels;
    filters.append(reset);reset.addEventListener('click',()=>{Object.assign(deckVB,{range:'all',customFrom:'',customTo:'',sort:'date',durFilter:'all',viewsMin:0,favOnly:false,hideWatched:false,onlyNew:false,quick:false,q:''});VB3.quick=false;VB3.mode=false;VB3.sel.clear();el.querySelector('.vb-filter').value='';vbUnifiedSync();vbSavePrefs();vbRender();vbResApply();filters.dispatchEvent(new Event('change'));});
    // Existing listeners commit values first; this listener mirrors them to
    // search and applies the same restrictions to channel-result video lists.
    const changed=()=>{vbUnifiedSync();vbSavePrefs();vbResApply();};
    filters.addEventListener('change',changed);
    filters.addEventListener('click',event=>{
      if(!deckVB.searchState||el.querySelector('.vb-res-wrap').hidden||!event.target.closest('.vb-shuffle'))return;
      event.preventDefault();event.stopImmediatePropagation();
      const box=el.querySelector('.vb-results'),cards=[...box.querySelectorAll('.vb-video-result')].filter(card=>card.style.display!=='none');
      for(let index=cards.length-1;index>0;index--){const other=Math.floor(Math.random()*(index+1));[cards[index],cards[other]]=[cards[other],cards[index]];}
      const anchor=box.querySelector('.vb-search-channel-heading');for(const card of cards)box.insertBefore(card,anchor);
    },true);
    el.querySelector('.vb-filter').addEventListener('input',()=>setTimeout(changed,220));
    el.querySelector('.vb-plat').addEventListener('change',event=>{if(!el.querySelector('.vb-q').value.trim()&&deckVB.platform==='all'){deckVB.tab=event.target.value==='auto'?'all':event.target.value;vbRender();}});
    vbUnifiedSync();
  }
  const vbUnifiedOriginalBuild=vbBuild;vbBuild=function(){const value=vbUnifiedOriginalBuild.apply(this,arguments);vbUnifiedBuild();return value;};
  const vbUnifiedApply=vbResApply;vbResApply=function(){vbUnifiedSync();const value=vbUnifiedApply.apply(this,arguments);vbFilterChannels();if(deckVB.searchState&&deckVB.el){const count=vbDisplayedVideos().length;deckVB.el.querySelector('.vb-shuffle').hidden=count<2;}return value;};
  const vbUnifiedShow=vbResShow;vbResShow=function(on){const value=vbUnifiedShow.apply(this,arguments);deckVB.el?.classList.toggle('vb-search-active',!!on);return value;};
  const vbUnifiedRender=vbRender;vbRender=function(){const value=vbUnifiedRender.apply(this,arguments);if(deckVB.el){deckVB.el.dataset.vbPlatform=deckVB.platform;if(typeof deckVB.el._vbUpdateSummaries==='function')deckVB.el._vbUpdateSummaries();}return value;};
  const vbUnifiedPicks=vbPicks;vbPicks=function(){const value=vbUnifiedPicks.apply(this,arguments);if(deckVB.el&&typeof deckVB.el._vbUpdateSummaries==='function')deckVB.el._vbUpdateSummaries();return value;};
  Object.assign(window.__deck25,{vbFilterRefresh:()=>{vbRender();vbResApply();}});
