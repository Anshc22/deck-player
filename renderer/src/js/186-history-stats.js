  function hsClosedTopics(){try{const v=JSON.parse(localStorage.getItem('deck_hist_ai_closed_v1')||'[]');return new Set(Array.isArray(v)?v.filter(k=>typeof k==='string'):[]);}catch(_){return new Set();}}
  function hsSortSaved(){try{const v=localStorage.getItem('deck_hist_sort_v2');return ['viewed','uploaded','time','streams','name'].includes(v)?v:'viewed';}catch(_){return 'viewed';}}
  const HSTAT={range:'all',plat:'all',q:'',sort:hsSortSaved(),from:'',to:'',shown:40,expanded:new Set(),aiClosed:hsClosedTopics(),digestOpen:new Set(),calendar:false,insights:false,resolving:false,aiDone:new Set(),aiNext:0,dragging:false,pending:false,timer:0,model:null};
  let hsReaderRevision=0,hsReaderFrame=0,hsReaderPending=null;
  for(const type of ['wheel','touchstart','pointerdown','keydown'])document.addEventListener(type,e=>{if(e.target.closest?.('#histStatsScroll'))hsReaderRevision++;},{capture:true,passive:true});
  function hsReaderCapture(pane,preferred){
    const bounds=pane.getBoundingClientRect();let anchor=preferred;
    if(!anchor&&!HSTAT.keepOffset){const hit=document.elementFromPoint(bounds.left+Math.min(80,bounds.width/2),bounds.top+12);anchor=hit?.closest('.hs-stream,.hist-channel,.hs-ai-branch,.hs-digest-group');if(anchor&&!pane.contains(anchor))anchor=null;}
    if(anchor?.matches('.hist-channel,.hs-ai-branch,.hs-digest-group'))anchor=anchor.querySelector(':scope > summary')||anchor;
    const row=anchor?.closest('.hs-stream'),channel=anchor?.closest('.hist-channel'),topic=anchor?.closest('.hs-ai-branch');
    return {pane,top:pane.scrollTop,revision:hsReaderRevision,stream:row?.dataset.stream,channel:channel?.dataset.channel,topic:topic?.dataset.topic,digest:anchor?.closest('.hs-digest-group')?.dataset.digest,summary:preferred?.tagName==='SUMMARY'||!row,offset:anchor?anchor.getBoundingClientRect().top-bounds.top:null};
  }
  function hsReaderRestoreSoon(read){
    hsReaderPending=read;const ticket=++hsReaderFrame;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(ticket!==hsReaderFrame)return;hsReaderPending=null;
      if(!read.pane.isConnected||read.revision!==hsReaderRevision)return;
      let anchor=null;
      if(read.channel){const channel=read.pane.querySelector('.hist-channel[data-channel="'+CSS.escape(read.channel)+'"]');anchor=read.stream?channel?.querySelector('.hs-stream[data-stream="'+CSS.escape(read.stream)+'"]'):channel?.querySelector(':scope > summary');}
      else if(read.topic)anchor=read.pane.querySelector('.hs-ai-branch[data-topic="'+CSS.escape(read.topic)+'"] > summary');
      else if(read.digest)anchor=read.pane.querySelector('.hs-digest-group[data-digest="'+CSS.escape(read.digest)+'"] > summary');
      if(anchor&&read.offset!=null)read.pane.scrollTop+=anchor.getBoundingClientRect().top-read.pane.getBoundingClientRect().top-read.offset;
      else read.pane.scrollTop=read.top;
      hsScrollPaint();
    }));
  }
  document.addEventListener('click',e=>{const summary=e.target.closest?.('#histStatsScroll .hist-channel > summary,#histStatsScroll .hs-ai-branch > summary,#histStatsScroll .hs-digest-group > summary');if(!summary||e.defaultPrevented||e.target.closest('button,a,input,select'))return;const row=summary.parentElement;if(row.dataset.channel){if(!row.open)HSTAT.expanded.add(row.dataset.channel);else HSTAT.expanded.delete(row.dataset.channel);}if(row.dataset.topic){if(!row.open)HSTAT.aiClosed.delete(row.dataset.topic);else HSTAT.aiClosed.add(row.dataset.topic);}if(row.dataset.digest){if(!row.open)HSTAT.digestOpen.add(row.dataset.digest);else HSTAT.digestOpen.delete(row.dataset.digest);}hsReaderRestoreSoon(hsReaderCapture(summary.closest('#histStatsScroll'),summary));});
  const HS_ACCOUNTING={all:'All-playing stream time',active:'Active-slot estimate',audible:'Audible-slot estimate'};
  const HS_PLAT={youtube:'YouTube',twitch:'Twitch',kick:'Kick',local:'Local files',spotify:'Spotify',mixed:'Several platforms',other:'Other / unidentified'};
  function hsEl(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=String(text);return e;}
  function hsOptions(){
    const now=new Date(),today=hsDay(now.getTime()),o={plat:HSTAT.plat,q:HSTAT.q,to:today,mode:localStorage.getItem('deck_hist_accounting')||'all'};
    if(deckHistSel?.length)o.days=deckHistSel.slice();
    else if(HSTAT.range==='custom'){o.from=HSTAT.from||today;o.to=HSTAT.to||today;}
    else if(HSTAT.range!=='all'){now.setDate(now.getDate()-(Number(HSTAT.range)-1));o.from=hsDay(now.getTime());}
    return o;
  }
  function hsButton(text,run,cls){const b=hsEl('button',cls,text);b.type='button';b.addEventListener('click',run);return b;}
  function hsMetric(label,value,note){const e=hsEl('div','hs-metric');e.append(hsEl('span','hs-metric-label',label),hsEl('strong','',value));if(note)e.append(hsEl('small','',note));return e;}
  function hsBar(label,ms,max,note){const r=hsEl('div','hs-stat-bar');r.append(hsEl('span','',label));const track=hsEl('span','hs-stat-track'),fill=hsEl('span','hs-stat-fill');fill.style.width=Math.max(0,Math.min(100,ms/(max||1)*100))+'%';track.append(fill);r.append(track,hsEl('strong','',hsTime(ms)));r.setAttribute('role','img');r.setAttribute('aria-label',label+': '+hsTime(ms)+(note?'. '+note:''));if(note)r.title=note;return r;}
  function hsSection(title,cls){const s=hsEl('section',cls||'');s.append(hsEl('h3','',title));return s;}
  function hsPlayButton(url,label){const b=hsButton(label||'Play',()=>deckHistPlay(url),'hs-play');b.setAttribute('data-no-action-icon','');if(typeof deckIcon==='function')b.innerHTML=deckIcon('play')+'<span>'+escHtml(label||'Play')+'</span>';return b;}
  function hsChannelMedia(g){
    const media=hsEl('span','hb-media');
    if(g.ai){media.classList.add('hs-topic-media');media.innerHTML=hsTopicIconHtml(g.path||[g.name],[...g.streams.values()].map(s=>s.aiKey||s.key));return media;}
    const u=g.url||g.streams.values().next().value?.url;
    if(u){try{const th=deckHistThumb(u);if(th.thumb){const im=hsEl('img','hist-thumb');im.src=th.thumb;im.alt='';im.loading='lazy';media.append(im);}else if(th.avatar)media.innerHTML=th.avatar;}catch(e){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:19', e); }}
    try{if(!media.querySelector('.dk-plat-badge')){const icon=hsEl('span','hist-plat');icon.innerHTML=deckPlatSvg(g.plat)||'';media.append(icon);}}catch(e){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:20', e); }
    return media;
  }
  window.addEventListener('deck-media-info',event=>{
    const urls=event.detail?.urls||[];
    document.querySelectorAll('.hs-stream-media[data-history-media]').forEach(picture=>{
      const target=picture.dataset.historyMedia;if(urls.length&&!urls.includes(target))return;
      const thumb=deckHistThumb(target).thumb;if(!thumb)return;
      let image=picture.querySelector('img.hist-thumb');if(!image){[...picture.children].filter(el=>!el.matches('.hist-plat,.dk-plat-badge')).forEach(el=>el.remove());image=hsEl('img','hist-thumb');image.alt='';image.loading='lazy';picture.prepend(image);image.addEventListener('error',()=>{image.remove();picture.classList.add('hs-thumb-missing');},{once:true});}
      if(image.getAttribute('src')!==thumb)image.src=thumb;picture.classList.remove('hs-thumb-missing');
    });
  });
  function hsChannelRow(g,m){
    const d=hsEl('details','hist-channel');d.dataset.channel=g.key;d.open=HSTAT.expanded.has(g.key);
    d._deckInspectItems=[...g.streams.values()];d._deckInspectPath=g.path;
    if(g.ai&&g.path?.length){if(localStorage.getItem('deck_hist_ai_level')!=='format')d.dataset.groupPath=JSON.stringify(g.path);else d.dataset.groupFormat='true';}
    const summary=hsEl('summary','hist-bar-row'),name=hsEl('span','hb-label'),sub=hsEl('span','hs-channel-sub');
    const cleanChanName = (g.plat === 'local' && typeof deckCleanLocalTitle === 'function') ? deckCleanLocalTitle(g.name) : g.name;
    name.append(hsEl('strong','',cleanChanName));
    const childCount=g.streams.size;
    sub.textContent=(HS_PLAT[g.plat]||g.plat)+' · '+childCount+' '+(childCount===1?'stream / entry':'streams / entries')+' · '+g.days.size+' active '+(g.days.size===1?'day':'days')+(g.ai?' · AI category':g.known?'':' · channel not identified');name.append(sub);
    const share=m.total?g.ms/m.total*100:0,bar=hsEl('span','hb-track'),fill=hsEl('span','hb-fill');fill.style.width=share+'%';bar.append(fill);
    summary.append(hsChannelMedia(g),name,bar,hsEl('span','hs-share',share.toFixed(1)+'%'),hsEl('strong','hb-val',hsTime(g.ms)));
    summary.title='Expand to see individual streams and their watch times';d.append(summary);
    let populated=false;
    d.addEventListener('toggle',()=>{if(!d.isConnected)return;if(d.open){HSTAT.expanded.add(g.key);populate();}else HSTAT.expanded.delete(g.key);hsScrollPaint(true);});
    function populate(){
    if(populated)return;populated=true;
    const detail=hsEl('div','hs-channel-detail');
    const info=hsEl('div','hs-channel-info');info.append(hsEl('span','',deckDate(g.first)+' → '+deckDate(g.last)),hsEl('span','',hsTime(g.ms/Math.max(1,g.days.size))+' stream time / active day'));
    if(g.plat==='local'&&g.folderPath){
      const firstStream=Array.from(g.streams.values()).sort((a,b)=>b.ms-a.ms)[0];
      info.append(hsButton('Open folder',()=>{try{window.deck&&window.deck.localReveal&&window.deck.localReveal(firstStream&&firstStream.url?firstStream.url:g.folderPath);}catch(e){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:40', e); }},'hs-open'));}
    else if(g.url){info.append(hsPlayButton(g.url,'Play channel'),hsButton('Open channel',()=>deckHistOpenLink(g.url),'hs-open'));}detail.append(info);
    DeckHistoryOrder.sort(Array.from(g.streams.values()),HSTAT.sort).forEach(s=>{
      const row=hsEl('div','hs-stream');row.dataset.stream=s.key;row.dataset.groupKey=s.aiKey||s.key;row.dataset.dragUrl=s.url||'';row.draggable=!!s.url;
      row._deckInspectItem=s;
      const copy=hsEl('div','hs-stream-copy');let title=s.title||(s.url&&typeof deckFriendlyLabel==='function'?deckFriendlyLabel(s.url,''):'')||(s.url&&typeof deckWebsiteLabel==='function'?deckWebsiteLabel(s.url):'')||s.url||'Older entry';
      if(s.plat==='local'&&typeof deckCleanLocalTitle==='function')title=deckCleanLocalTitle(title);
      if(s.broadcastAt)title+=' · '+deckDateTime(s.broadcastAt);
      else if(s.channelOnly)title=s.legacyMs===s.ms?'Older combined channel history':'Live channel viewing session';
      copy.append(hsEl('strong','',title));
      // Inside an AI category, each item says which channel / platform it's from.
      let note=(g.ai?(s.channel?s.channel+' · ':'')+(HS_PLAT[s.plat]||s.plat||'')+' · ':'')+deckDate(s.first)+(s.last!==s.first?' → '+deckDate(s.last):'')+' · '+s.days.size+' active '+(s.days.size===1?'day':'days')+' · '+s.type;
      if(s.legacyMs)note+=' · '+hsTime(s.legacyMs)+' from older entries';
      if(HSTAT.sort==='uploaded')note+=' · '+(s.uploadedAt?'Uploaded '+deckDateTime(s.uploadedAt):'Upload date not available');
      else if(s.viewedAt)note+=' · Viewed '+deckDateTime(s.viewedAt);
      try{const w=s.url&&s.type!=='live'&&deckWatchInfo(s.url,m.watchSnapshot);if(w)note+=' · '+(w.done?'Finished':w.pct!=null?w.pct+'% progress':'In progress');}catch(e){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:51', e); }
      copy.append(hsEl('small','',note));const actions=hsEl('div','hs-stream-actions');
      if(s.url){const uBtn=typeof deckUrlIconEl==='function'?deckUrlIconEl(s.url,{cls:'hstat-url-ic'}):null;if(uBtn)actions.append(uBtn);actions.append(hsPlayButton(s.url),hsButton('Open',()=>deckHistOpenLink(s.url),'hs-open'));}
      const picture=hsChannelMedia({url:s.url,plat:s.plat,streams:new Map()});picture.classList.add('hs-stream-media');picture.setAttribute('aria-hidden','true');picture.dataset.historyMedia=s.url||'';picture.dataset.tipUrl=s.url||'';deckVideoFactsObserve(picture);picture.querySelectorAll('img').forEach(im=>im.addEventListener('error',()=>{im.remove();picture.classList.add('hs-thumb-missing');},{once:true}));row.append(picture,copy,hsEl('strong','hs-stream-time',hsTime(s.ms)),hsEl('span','hs-share',(g.ms?s.ms/g.ms*100:0).toFixed(1)+'%'),actions);detail.append(row);
    });
    d.append(detail);
    }
    if(d.open)populate();return d;
  }
  function hsTopicRows(host,groups,model){
    const tree=hsAiTree(groups,g=>g.path||[g.name]);
    const paint=(node,parent)=>{
      if(!node.children.size&&node.direct.length===1){const g=node.direct[0];parent.append(hsChannelRow({...g,name:node.label},model));return;}
      const key='tree:'+JSON.stringify(node.path.map(v=>v.toLowerCase())),d=hsEl('details','hs-ai-branch');d.dataset.topic=key;d.open=!HSTAT.aiClosed.has(key);
      d._deckInspectItems=node.items.flatMap(group=>[...group.streams.values()]);d._deckInspectPath=node.path;
      if(localStorage.getItem('deck_hist_ai_level')!=='format')d.dataset.groupPath=JSON.stringify(node.path);else d.dataset.groupFormat='true';
      const ms=node.items.reduce((n,g)=>n+g.ms,0),count=node.items.reduce((n,g)=>n+g.streams.size,0),summary=hsEl('summary');
      const icon=hsEl('span','hs-topic-symbol');icon.innerHTML=hsTopicIconHtml(node.path,node.items.flatMap(g=>[...g.streams.values()].map(s=>s.aiKey||s.key)));summary.append(icon,hsEl('strong','',node.label),hsEl('small','',count+' '+(count===1?'entry':'entries')),hsEl('span','',hsTime(ms)));summary.title=node.path.join(' › ');
      // AI topic branches can be removed (channel-name groups cannot).
      if(node.items.some(g=>g.path?.length)){const x=hsButton('×',e=>{e.preventDefault();e.stopPropagation();hsTopicRemove(node.path);window.dispatchEvent(new CustomEvent('deck-topics-changed'));},'hs-topic-remove');x.title='Remove the “'+node.label+'” grouping · restore in Settings ▸ AI';x.setAttribute('aria-label','Remove grouping '+node.path.join(' › '));summary.append(x);}
      d.append(summary);
      const children=hsEl('div','hs-ai-children');node.direct.forEach(g=>children.append(hsChannelRow({...g,name:'Videos in '+node.label},model)));node.children.forEach(c=>paint(c,children));d.append(children);
      d.addEventListener('toggle',()=>{if(!d.isConnected)return;if(d.open)HSTAT.aiClosed.delete(key);else HSTAT.aiClosed.add(key);try{localStorage.setItem('deck_hist_ai_closed_v1',JSON.stringify([...HSTAT.aiClosed].slice(-1500)));} catch (_e) { deckDebugCatch('186-history-stats', _e); }hsScrollPaint(true);});parent.append(d);
    };
    tree.children.forEach(node=>paint(node,host));
  }
  window.addEventListener('deck-topics-changed',()=>hsRefresh());
  function hsCalendar(m){
    const details=hsEl('details','hs-calendar-section');details.open=HSTAT.calendar;details.append(hsEl('summary','','Daily calendar · click or drag days to filter'));
    const cal=hsEl('div','hist-cal');cal.append(hsEl('span'));['Mo','Tu','We','Th','Fr','Sa','Su'].forEach(n=>cal.append(hsEl('span','hc-head',n)));
    const monday=new Date();monday.setHours(12,0,0,0);monday.setDate(monday.getDate()-(monday.getDay()+6)%7);const order=[],selected=new Set(deckHistSel||[]);
    for(let w=9;w>=0;w--){const start=new Date(monday);start.setDate(start.getDate()-w*7);cal.append(hsEl('span','',(start.getMonth()+1)+'/'+start.getDate()));
      for(let j=0;j<7;j++){const day=new Date(start);day.setDate(day.getDate()+j);const key=hsDay(day.getTime()),cell=hsEl('button','hc-day'+(selected.has(key)?' sel':''));cell.type='button';cell.dataset.day=key;order.push(key);cell.setAttribute('aria-pressed',String(selected.has(key)));cell.setAttribute('aria-label',key+', '+hsTime(deckHist.days[key]?.ms||0));cell.title=key+': '+hsTime(deckHist.days[key]?.ms||0);const minutes=hsMs(deckHist.days[key]?.ms)/60000;if(minutes)cell.style.background='color-mix(in srgb,var(--focus) '+Math.min(100,25+minutes/3)+'%,var(--bg-raised))';cal.append(cell);}
    }
    cal.addEventListener('mousedown',e=>{const c=e.target.closest?.('.hc-day');if(!c||e.button!==0)return;e.preventDefault();deckHistDrag={cal,order,anchor:c.dataset.day,cur:c.dataset.day,moved:false,prevSingle:deckHistSel?.length===1?deckHistSel[0]:null};cal.classList.add('selecting');deckHistSelPaint(cal,order,c.dataset.day,c.dataset.day);});
    cal.addEventListener('mouseover',e=>{const c=e.target.closest?.('.hc-day');if(!deckHistDrag||!c)return;deckHistDrag.cur=c.dataset.day;deckHistDrag.moved=deckHistDrag.anchor!==c.dataset.day;deckHistSelPaint(cal,order,deckHistDrag.anchor,c.dataset.day);});
    cal.addEventListener('keydown',e=>{if(!['Enter',' '].includes(e.key))return;const c=e.target.closest?.('.hc-day');if(!c)return;e.preventDefault();deckHistSel=deckHistSel?.length===1&&deckHistSel[0]===c.dataset.day?null:[c.dataset.day];hsRefresh();document.querySelector('.hc-day[data-day="'+c.dataset.day+'"]')?.focus();});
    details.append(cal,hsEl('p','hint','Calendar shading uses all recorded stream time. Statistics below use your selected dates and filters.'));
    details.addEventListener('toggle',()=>{HSTAT.calendar=details.open;hsScrollPaint(true);});return details;
  }
  function hsInsights(m){
    const d=hsEl('details','hs-insights');d.open=HSTAT.insights;d.append(hsEl('summary','','More viewing stats and patterns'));
    const grid=hsEl('div','hs-metrics hs-secondary');
    const top=m.groups[0],topPlat=Object.entries(m.byPlat).sort((a,b)=>b[1]-a[1])[0];
    grid.append(hsMetric('Average / calendar day',hsTime(m.avgDay)),hsMetric('Average / stream or entry',hsTime(m.avgStream)),
      hsMetric('Current streak',m.currentStreak+(m.currentStreak===1?' day':' days'),'Within the selected dates'),hsMetric('Longest streak',m.longestStreak+(m.longestStreak===1?' day':' days')),
      hsMetric('Active-day rate',(m.calendarDays?m.activeDays/m.calendarDays*100:0).toFixed(1)+'%',m.activeDays+' of '+m.calendarDays+(m.calendarDays===1?' calendar day':' calendar days')),
      hsMetric('Top channel',top?.name||'—',top?(top.ms/(m.total||1)*100).toFixed(1)+'% · '+hsTime(top.ms):''),
      hsMetric('Top platform',topPlat?HS_PLAT[topPlat[0]]||topPlat[0]:'—',topPlat?(topPlat[1]/(m.total||1)*100).toFixed(1)+'%':''),
      hsMetric('Tracked sessions',m.sessionCount,'A new session starts after 5 minutes away'),hsMetric('Average session',m.sessionCount?hsTime(m.avgSession):'—'),hsMetric('Longest session',m.sessionCount?hsTime(m.longestSession):'—'),
      hsMetric('Recorded elapsed viewing',m.wallMs?hsTime(m.wallMs):'—','Simultaneous streams count once. '+Object.keys(m.wallDays||{}).length+' tracked dates; older or filtered elapsed time may be unavailable.'),hsMetric('Finished videos',m.finished,'Known completed videos in this selection'),
      hsMetric('First / last viewing day',m.first?deckDate(m.first):'—',m.last?deckDate(m.last):''),hsMetric('Earlier equal period',m.previousMs==null?'—':hsTime(m.previousMs),m.previousMs?((m.total-m.previousMs)/m.previousMs*100>=0?'+':'')+((m.total-m.previousMs)/m.previousMs*100).toFixed(1)+'% change':'No earlier recorded time'),
      hsMetric('Older combined history',hsTime(m.legacyMs),'Original totals retained; stream/session details may be unavailable'),hsMetric('Estimated player time',hsTime(m.estimatedMs),'Players without a playback clock are marked as estimates'));
    d.append(grid);
    const patterns=hsEl('div','hs-patterns');
    const plats=hsSection('By platform');Object.entries(m.byPlat).sort((a,b)=>b[1]-a[1]).forEach(([p,ms])=>plats.append(hsBar(HS_PLAT[p]||p,ms,m.total,(ms/(m.total||1)*100).toFixed(1)+'% of stream time')));patterns.append(plats);
    const week=hsSection('By weekday'),max=Math.max(1,...m.weekday);[1,2,3,4,5,6,0].forEach(i=>week.append(hsBar(['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][i],m.weekday[i],max)));patterns.append(week);
    const hours=hsSection('Time of day');if(!m.trackedMs)hours.append(hsEl('p','hint','Hourly patterns and session lengths appear as new watch time is recorded. Older history did not store them.'));
    else{const hgrid=hsEl('div','hs-hours');m.hours.forEach((ms,i)=>{const cell=hsEl('div','hs-hour');cell.style.setProperty('--amount',String(ms/Math.max(1,...m.hours)));cell.setAttribute('role','img');cell.setAttribute('aria-label',String(i).padStart(2,'0')+':00, '+hsTime(ms));cell.title=String(i).padStart(2,'0')+':00 · '+hsTime(ms);cell.append(hsEl('span','',String(i).padStart(2,'0')),hsEl('strong','',hsTime(ms)));hgrid.append(cell);});hours.append(hgrid,hsEl('p','hint','Recorded hourly coverage: '+hsTime(m.trackedMs)+'. Local time; older entries are excluded.'));}patterns.append(hours);
    const types=hsSection('Content type');Object.entries(m.byType).sort((a,b)=>b[1]-a[1]).forEach(([t,ms])=>types.append(hsBar(({live:'Live streams',vod:'Recorded streams',video:'Videos',local:'Local media'})[t]||t,ms,m.total)));patterns.append(types);
    const busy=hsSection('Busiest days · '+(m.mode==='all'?'stream-hours':'selected estimate'));busy.append(hsEl('p','hint',m.mode==='all'?'Simultaneous streams accumulate separately: two streams for one hour = two stream-hours. Daily totals can exceed 24 hours.':'Daily totals use the selected estimate. Older unclassified time is excluded.'));Object.entries(m.days).sort((a,b)=>b[1]-a[1]).slice(0,10).forEach(([day,ms])=>busy.append(hsBar(deckDate(day),ms,m.busiestMs,'Accumulated stream time; not elapsed time')));patterns.append(busy);
    if(Object.keys(m.wallDays||{}).length){const elapsed=hsSection('Elapsed viewing by day'),max=Math.max(1,...Object.values(m.wallDays));elapsed.append(hsEl('p','hint','Overlap counts once. Only newly recorded elapsed time is available.'));Object.entries(m.wallDays).sort(([a],[b])=>b.localeCompare(a)).slice(0,10).forEach(([day,ms])=>elapsed.append(hsBar(deckDate(day),ms,max)));patterns.append(elapsed);}
    if(Object.keys(m.categories).length){const cats=hsSection('Recorded categories');Object.entries(m.categories).sort((a,b)=>b[1]-a[1]).slice(0,12).forEach(([c,ms])=>cats.append(hsBar(c,ms,m.total)));patterns.append(cats);}
    d.append(patterns);d.addEventListener('toggle',()=>{HSTAT.insights=d.open;hsScrollPaint(true);});return d;
  }
  function hsRefresh(force,preparedModel){
    const pane=document.querySelector('#fxModal.history-stats-dialog .hist-stats');if(!pane)return;
    if(HSTAT.dragging||deckHistDrag){HSTAT.pending=true;return;}HSTAT.pending=false;
    const rev = k => typeof deckStoreRev === 'function' ? deckStoreRev(k) : (localStorage.getItem(k) || '').length;
    const watchKey = rev(WATCHLOG_KEY) + '|' + rev(FINISH_OVR_KEY) + '|' + deckWatchedPct();
    const histDayCount = deckHist && deckHist.days ? Object.keys(deckHist.days).length : 0;
    const vinfoCount = typeof deckVinfo === 'object' && deckVinfo ? Object.keys(deckVinfo).length : 0;
    const sourceKey = JSON.stringify([
      typeof deckHistRev === 'number' ? deckHistRev : histDayCount,
      histDayCount, vinfoCount, rev('deck_vinfo_v1'),
      favorites.length, rev('deck_favorites_v1'),
      hsOptions(), HSTAT.sort, HSTAT.shown, [...HSTAT.expanded], [...HSTAT.aiClosed],
      HSTAT.calendar, HSTAT.insights, hsAiMode(), aiModelConfigured(),
      rev(HS_AI_CATS_KEY), rev('deck_hist_ai_profiles_v1'), rev('deck_topic_removed_v1'),
      hsTopicDepth(), localStorage.getItem('deck_hist_ai_level'), localStorage.getItem('deck_ai_features')
    ]);
    if(!force&&pane._hsSourceKey===sourceKey&&pane._hsWatchKey===watchKey&&pane.hasChildNodes()){hsScrollPaint();return;}
    pane._hsWatchKey=watchKey;
    pane._hsSourceKey=sourceKey;
    const top=pane.scrollTop,rect=pane.getBoundingClientRect(),anchor=top>0?Array.from(pane.querySelectorAll('.hist-channel')).find(e=>{const r=e.getBoundingClientRect();return r.bottom>rect.top&&r.top<rect.bottom;}):null,anchorKey=anchor?.dataset.channel,anchorY=anchor?anchor.getBoundingClientRect().top-rect.top:0;
    const focused=document.activeElement?.closest?.('.hist-channel')?.dataset.channel,focusedTopic=document.activeElement?.closest?.('.hs-ai-branch')?.dataset.topic,focusedDay=document.activeElement?.closest?.('.hc-day')?.dataset.day,focusedDigest=document.activeElement?.closest?.('.hs-digest-group')?.dataset.digest,model=preparedModel||hsModel(hsOptions());HSTAT.model=model;
    // Expanded channels, the calendar and the insights section are already in
    // the DOM and toggle themselves, so they are not part of the paint key.
    // Rebuilding the whole report to reveal one row cost ~180 ms and forced a
    // full re-raster while the list was being scrolled.
    const paintKey=JSON.stringify([model,HSTAT.sort,HSTAT.shown,aiModelConfigured()],(key,value)=>key==='watchSnapshot'?undefined:value instanceof Map?[...value]:value instanceof Set?[...value]:value);
    if(!force&&pane._hsPaintKey===paintKey&&pane.hasChildNodes()){hsScrollPaint();return;}
    pane._hsPaintKey=paintKey;
    // The reader anchor is captured only when a repaint is actually needed:
    // hit-testing the pane forces a layout flush, and a no-op refresh used to
    // pay for it on every timer tick.
    const reading=hsReaderPending?.pane===pane&&hsReaderPending.revision===hsReaderRevision?hsReaderPending:hsReaderCapture(pane);
    pane.replaceChildren();
    const primary=hsEl('div','hs-metrics');primary.append(hsMetric(HS_ACCOUNTING[model.mode],hsTime(model.total),'Selected accounting mode; duplicate sources count once'),(model.ai?hsMetric('Categories',model.aiCategories,model.aiWaiting?model.aiWaiting+' items not sorted yet':'every item sorted'):hsMetric('Channels',model.knownChannels,model.unidentified?'Named channels · '+model.unidentified+' local or unnamed groups':'Named channels')),hsMetric('Streams / video entries',model.streams.length,model.distinctStreams+' individually identified'),hsMetric('Active days',model.activeDays,model.calendarDays+(model.calendarDays===1?' calendar day':' calendar days')+' in selection'),hsMetric('Selected time / active day',hsTime(model.avgActive),model.mode==='all'?'Includes overlapping streams':'Classified time only'),hsMetric('Busiest day · selected time',hsTime(model.busiestMs),model.busiestDay?deckDate(model.busiestDay):'No viewing yet'));pane.append(primary);
    const accounting=hsEl('div','hs-metrics hs-accounting');accounting.append(hsMetric('All playing',hsTime(model.attention.allMs),'Different simultaneous sources add together'),hsMetric('Active-slot estimate',hsTime(model.attention.activeMs),'Playing active slot while Deck is visible and focused'),hsMetric('Audible-slot estimate',hsTime(model.attention.audibleMs),'Playing with Deck audio enabled; silence and system volume are unknown'),hsMetric('Unclassified older time',hsTime(model.attention.unclassifiedMs),'Excluded from active and audible estimates'));pane.append(accounting);
    pane.append(hsEl('p','hint','These are playback estimates, not measurements of attention. Active/audible classification starts with this update and samples both ends of each interval. Filters and exports use the selected mode.'));
    pane.append(hsEl('p','hs-time-explanation hint','Stream-hours add across players and can exceed 24 hours per day. Elapsed viewing counts overlap once; older history does not contain enough information to recover it.'));
    const note=hsEl('p','hist-summary');note.textContent=model.total?HS_ACCOUNTING[model.mode]+': '+hsTime(model.total)+' · '+deckDate(model.from)+' → '+deckDate(model.to)+'. Expand a channel for each stream’s watch time.':'No watch history yet for this selection. Watch a stream, or change the date, platform or search filter.';pane.append(note);
    pane.append(hsCalendar(model),hsInsights(model));
    const ordered=DeckHistoryOrder.sort(model.groups,HSTAT.sort);
    const channels=hsSection(model.ai?'By category':'By channel','hs-channel-section'),tools=hsEl('div','hs-channel-tools');tools.append(hsEl('span','hint','Watch time · share of selected time'),hsButton('Expand all',()=>{ordered.slice(0,HSTAT.shown).forEach(g=>HSTAT.expanded.add(g.key));HSTAT.aiClosed.clear();localStorage.setItem('deck_hist_ai_closed_v1','[]');hsRefresh(true);}),hsButton('Collapse all',()=>{HSTAT.expanded.clear();channels.querySelectorAll('.hs-ai-branch').forEach(d=>HSTAT.aiClosed.add(d.dataset.topic));localStorage.setItem('deck_hist_ai_closed_v1',JSON.stringify([...HSTAT.aiClosed]));hsRefresh(true);}));
    {
      const aiOn=hsAiMode();
      const ai=hsEl('button','hs-ai-toggle');ai.type='button';ai.setAttribute('aria-pressed',String(aiOn));ai.textContent='Categories';
      ai.title='Show shared topic categories, manual locks and aliases. Automatic classification runs when an AI model is configured and categories are enabled.';ai.classList.toggle('on',aiOn);
      ai.addEventListener('click',()=>{hsAiModeSet(!hsAiMode());HSTAT.aiDone.clear();HSTAT.aiNext=0;HSTAT.expanded.clear();hsRefresh(true);});
      tools.append(ai);
      if(aiOn){const level=hsEl('select','hs-ai-level');level.setAttribute('aria-label','Category grouping detail');for(const [value,text]of [['subtopic','Topic tree'],['topic','Broad topics'],['format','AI format › topic']]){const option=hsEl('option','',text);option.value=value;level.append(option);}level.value=localStorage.getItem('deck_hist_ai_level')||'subtopic';level.onchange=()=>{localStorage.setItem('deck_hist_ai_level',level.value);HSTAT.keepOffset=true;hsRefresh();};tools.append(level);}
      if(aiOn&&aiModelConfigured())tools.append(hsButton('Re-sort with AI',()=>{hsAiCategoriesClear(model.streams.map(hsAiEntryKey).filter(Boolean));HSTAT.aiDone.clear();HSTAT.aiNext=0;HSTAT.expanded.clear();hsRefresh();},'hs-ai-resort'));
    }channels.append(tools);
    if(model.ai)hsTopicRows(channels,ordered.slice(0,HSTAT.shown),model);else ordered.slice(0,HSTAT.shown).forEach(g=>channels.append(hsChannelRow(g,model)));
    if(ordered.length>HSTAT.shown)channels.append(hsButton('Show more '+(model.ai?'topics':'channels')+' ('+(ordered.length-HSTAT.shown)+' remaining)',()=>{HSTAT.shown+=40;hsRefresh();},'hs-more'));
    if(!ordered.length)channels.append(hsEl('p','hint','No matching channels or streams.'));pane.append(channels);
    const caveat=hsEl('p','hint hs-data-note');caveat.textContent='Older history was saved under labels. Its totals are preserved, but overwritten URLs and individual past sessions cannot be reconstructed. Channel IDs are used when known; unrelated channels with the same display name stay separate. Local files group by their containing folder. With Categories on, shared manual choices, aliases and available AI classifications determine grouping. Unclassified items stay in their channel until assigned. History retains up to 400 recorded days.';pane.append(caveat);
    pane.scrollTop=top;
    if(anchorKey&&!HSTAT.keepOffset){const next=Array.from(pane.querySelectorAll('.hist-channel')).find(e=>e.dataset.channel===anchorKey);if(next)pane.scrollTop+=next.getBoundingClientRect().top-pane.getBoundingClientRect().top-anchorY;}
    if(focused){const next=Array.from(pane.querySelectorAll('.hist-channel')).find(e=>e.dataset.channel===focused);next?.querySelector('summary')?.focus({preventScroll:true});}
    else if(focusedTopic){const next=Array.from(pane.querySelectorAll('.hs-ai-branch')).find(e=>e.dataset.topic===focusedTopic);next?.querySelector(':scope > summary')?.focus({preventScroll:true});}
    // A background repaint (timer, resolved channels) must not drop keyboard
    // focus from the calendar either.
    if(focusedDigest)requestAnimationFrame(()=>{const next=pane.querySelector('.hs-digest-group[data-digest="'+CSS.escape(focusedDigest)+'"] > summary');if(next&&(!document.activeElement||document.activeElement===document.body))next.focus({preventScroll:true});});
    if(focusedDay){pane.querySelector('.hc-day[data-day="'+focusedDay+'"]')?.focus({preventScroll:true});}
    const activeDayChip=document.getElementById('hsActiveDayChip');
    if(activeDayChip){
      if(deckHistSel&&deckHistSel.length){
        const label=deckHistSel.length===1?deckDate(deckHistSel[0]):(deckHistSel.length+' selected days');
        activeDayChip.hidden=false;
        const sp=activeDayChip.querySelector('span');
        if(sp)sp.textContent='Day filter: '+label;
      }else{
        activeDayChip.hidden=true;
      }
    }
    const status=document.querySelector('#fxModal .hs-status');if(status)status.textContent=(model.ai?model.aiCategories+' categories'+(model.aiWaiting?' · sorting '+model.aiWaiting+' more…':''):model.groups.length+(model.groups.length===1?' channel group':' channel groups'))+' · '+hsTime(model.total)+' watched';
    HSTAT.keepOffset=false;pane._hsMetrics=null;hsScrollPaint();hsEnrich(model);hsReaderRestoreSoon(reading);
  }
  try { hsRefresh = deckHookable('hsRefresh', hsRefresh); } catch (e) { if (typeof deckWarn === 'function') deckWarn('186-history-stats:129', e); }   // hooks: 01a
  function hsScrollPaint(force){
    const pane=document.querySelector('#fxModal.history-stats-dialog .hist-stats'),rail=document.querySelector('#fxModal .hs-scroll-rail'),thumb=rail?.querySelector('.hs-scroll-thumb');if(!pane||!rail||!thumb)return;
    // Layout metrics come from a cache: the scroll handler used to read
    // scrollHeight/clientHeight every frame, and the thumb write made that read
    // flush style and layout again. Only a rebuild, resize or expand/collapse
    // can change them, and those paths pass force (or clear the cache).
    let m=pane._hsMetrics;
    if(force||!m){m=pane._hsMetrics={sh:pane.scrollHeight,ch:pane.clientHeight,railH:rail.clientHeight};}
    const max=Math.max(0,m.sh-m.ch),height=m.railH,th=Math.min(height,Math.max(32,height*m.ch/Math.max(1,m.sh)));
    // Written only when the value changes: a scroll frame then touches just the
    // thumb transform instead of re-styling and re-flushing the whole pane.
    if(thumb._hsHeight!==th){thumb._hsHeight=th;thumb.style.height=th+'px';}
    const y=max?(height-th)*pane.scrollTop/max:0;
    if(thumb._hsY!==y){thumb._hsY=y;thumb.style.transform='translateY('+y+'px)';}
    const arMax=String(Math.round(max)),arNowVal=Math.round(pane.scrollTop);
    if(rail._hsMax!==arMax){rail._hsMax=arMax;rail.setAttribute('aria-valuemax',arMax);}
    if(force||rail._hsNowNum==null||Math.abs(arNowVal-rail._hsNowNum)>=80||arNowVal===0||arNowVal>=Math.round(max)){rail._hsNowNum=arNowVal;rail.setAttribute('aria-valuenow',String(arNowVal));}
    const disabled=!max?'true':'false';
    if(rail._hsDisabled!==disabled){rail._hsDisabled=disabled;rail.setAttribute('aria-disabled',disabled);rail.classList.toggle('no-scroll',!max);}
  }
  function hsScrollWire(pane,rail){
    let startY=0,startTop=0;const thumb=rail.firstElementChild;
    window.DeckDragControls.bind(rail,{start:e=>{
      if(pane.scrollHeight<=pane.clientHeight)return false;HSTAT.dragging=true;
      if(e.target!==thumb){const r=rail.getBoundingClientRect(),th=thumb.offsetHeight;pane.scrollTop=Math.max(0,Math.min(r.height-th,e.clientY-r.top-th/2))/(r.height-th)*(pane.scrollHeight-pane.clientHeight);}
      startY=e.clientY;startTop=pane.scrollTop;hsScrollPaint();
    },move:(_context,e)=>{if(!HSTAT.dragging)return;const travel=rail.clientHeight-thumb.offsetHeight;if(travel>0)pane.scrollTop=startTop+(e.clientY-startY)*(pane.scrollHeight-pane.clientHeight)/travel;hsScrollPaint();},end:()=>{HSTAT.dragging=false;if(HSTAT.pending)hsRefresh();}});
    rail.addEventListener('keydown',e=>{const moves={ArrowDown:40,ArrowUp:-40,PageDown:pane.clientHeight*.9,PageUp:-pane.clientHeight*.9};if(e.key==='Home')pane.scrollTop=0;else if(e.key==='End')pane.scrollTop=pane.scrollHeight;else if(e.key in moves)pane.scrollTop+=moves[e.key];else return;e.preventDefault();hsScrollPaint();});
    let paintFrame=0;
    pane.addEventListener('scroll',()=>{if(!paintFrame)paintFrame=requestAnimationFrame(()=>{paintFrame=0;if(pane.isConnected)hsScrollPaint();});},{passive:true});
    const ro=new ResizeObserver(()=>hsScrollPaint(true));ro.observe(pane);
    const onClose=new MutationObserver(()=>{if(!document.getElementById('fxModal')?.classList.contains('open')||!pane.isConnected){ro.disconnect();onClose.disconnect();HSTAT.dragging=false;try{if(pane.isConnected&&!document.getElementById('fxModal')?.classList.contains('open')){pane.replaceChildren();pane._hsPaintKey='';}}catch(_){}}});onClose.observe(document.getElementById('fxModal'),{attributes:true,attributeFilter:['class']});
  }
  async function hsEnrich(model){
    if(HSTAT.resolving)return;
    const todo=model.streams.filter(e=>e.plat==='youtube'&&e.url&&!e.id&&deckVinfoCanTry(e.url)).slice(0,30);
    // Items only wait for AI while AI categories are on, a model is set up
    // and the retry cool-down has passed. Otherwise nothing would ever mark
    // them done, and the refresh at the end would re-enter this function
    // synchronously forever (stack overflow). One request per media item,
    // even when it has several live sessions.
    const aiWanted=hsAiMode()&&typeof aiModelConfigured==='function'&&aiModelConfigured()&&Date.now()>HSTAT.aiNext;
    const aiSeen=new Set(),aiPending=aiWanted?model.streams.filter(e=>{const key=hsAiEntryKey(e);if(!key||aiSeen.has(key)||!hsAiNeeds(e))return false;aiSeen.add(key);return true;}).slice(0,120):[];
    if(!todo.length&&!aiPending.length)return;HSTAT.resolving=true;
    let changed=false;
    for(let i=0;i<todo.length;i+=3){
      if(!document.querySelector('#fxModal.history-stats-dialog.open'))break;
      await Promise.allSettled(todo.slice(i,i+3).map(async e=>{
        const before=deckVinfoGet(e.url)||{},identity=v=>JSON.stringify([v.channelId,v.channelHandle,v.channel,v.title]);
        const previous=identity(before);
        await deckVinfoFetch(e.url);
        try{if(previous!==identity(deckVinfoGet(e.url)||{}))changed=true;}catch(err){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:163', err); }
      }));
    }
    if(aiPending.length){
      const r=await hsAiClassify(aiPending,{alive:()=>!!document.querySelector('#fxModal.history-stats-dialog.open'),done:HSTAT.aiDone,detail:true});
      if(r.changed)changed=true;
      if(r.error){HSTAT.aiNext=Date.now()+60000;const st=document.querySelector('#fxModal .hs-status');if(st)st.textContent='AI categories unavailable: '+r.error;}
      else HSTAT.aiNext=Date.now()+2000;
    }
    HSTAT.resolving=false;
    // Repaint only when a channel resolved or categories arrived; always
    // after an await, never re-entering from inside hsRefresh.
    if(changed&&document.querySelector('#fxModal.history-stats-dialog.open'))hsRefreshSoon();
  }
  function hsExportRows(model){
    const rows=[['Level','Channel','Platform','Title','URL','Watch milliseconds','Watch hours','Active days','First day','Last day','Share percent']];
    DeckHistoryOrder.sort(model.groups,HSTAT.sort).forEach(g=>{rows.push([g.ai?'category':'channel',g.name,g.plat,'',g.url||'',g.ms,(g.ms/3600000).toFixed(4),g.days.size,g.first,g.last,(g.ms/(model.total||1)*100).toFixed(3)]);DeckHistoryOrder.sort(Array.from(g.streams.values()),HSTAT.sort).forEach(s=>rows.push(['stream',g.name,g.plat,s.title,s.url||'',s.ms,(s.ms/3600000).toFixed(4),s.days.size,s.first,s.last,(s.ms/(model.total||1)*100).toFixed(3)]));});
    Object.entries(model.days).sort(([a],[b])=>a.localeCompare(b)).forEach(([day,ms])=>rows.push(['day','','','','',ms,(ms/3600000).toFixed(4),1,day,day,(ms/(model.total||1)*100).toFixed(3)]));rows[0].push('Accounting mode');for(const row of rows.slice(1))row.push(model.mode||'all');return rows;
  }
  async function hsExport(kind){
    const m=HSTAT.model||hsModel(hsOptions());let text,type;
    if(kind==='csv'){text='\uFEFF'+hsExportRows(m).map(row=>row.map(x=>{let s=String(x??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');type='text/csv;charset=utf-8';}
    else{text=JSON.stringify({exportedAt:new Date().toISOString(),filters:hsOptions(),summary:{accountingMode:m.mode,attentionEstimates:m.attention,totalMs:m.total,activeDays:m.activeDays,calendarDays:m.calendarDays,channels:m.knownChannels,streams:m.streams.length,sessionCount:m.sessionCount,avgSessionMs:m.avgSession,longestSessionMs:m.longestSession,longestStreak:m.longestStreak,legacyMs:m.legacyMs,estimatedMs:m.estimatedMs},daily:m.days,platforms:m.byPlat,weekdays:m.weekday,hours:m.hours,categories:m.categories,rows:hsExportRows(m)},null,2);type='application/json';}
    const status=document.querySelector('#fxModal .hs-status'),buttons=Array.from(document.querySelectorAll('#fxModal .hs-csv,#fxModal .hs-json'));
    buttons.forEach(b=>b.disabled=true);
    try{
      if(window.deck?.saveHistoryStats){const r=await window.deck.saveHistoryStats({kind,text});if(status)status.textContent=r?.ok?'Saved '+r.file:r?.cancelled?'Export cancelled':'Export failed: '+(r?.error||'Could not save file');}
      else{const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download='deck-watch-stats-'+hsDay(Date.now())+'.'+kind;document.body.append(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(url);},4000);}
    }catch(e){if(status)status.textContent='Export failed: '+String(e.message||e);}
    finally{buttons.forEach(b=>b.disabled=false);}
  }
  let hsBackgroundPaint=0,hsReadingUntil=0;
  document.addEventListener('scroll',()=>{hsReadingUntil=Date.now()+800;},true);
  function hsRefreshSoon(){
    clearTimeout(hsBackgroundPaint);
    const paint=()=>{
      const wait=hsReadingUntil-Date.now();
      if(wait>0){hsBackgroundPaint=setTimeout(paint,wait);return;}
      hsBackgroundPaint=0;hsRefresh();
    };
    hsBackgroundPaint=setTimeout(paint,180);
  }
  function hsOpen(){
    if(document.querySelector('#fxModal.history-stats-dialog.open .hist-stats')){hsRefresh();return;}
    const body=deck26Modal('History & stats',1100),back=document.getElementById('fxModal');back.classList.add('history-stats-dialog');deckVideoFactsWatch(back);back.querySelector('.modal').setAttribute('aria-label','History and viewing statistics');
    HSTAT.shown=40;HSTAT.dragging=false;HSTAT.aiDone.clear();HSTAT.aiNext=0;
    body.innerHTML='<div class="hs-stats-controls"><label>Period<select id="histRange"><option value="all">All recorded time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="custom">Custom dates</option></select></label><label>Count<select id="histAccounting"><option value="all">All playing</option><option value="active">Active slot (estimate)</option><option value="audible">Audible slots (estimate)</option></select></label><label>Platform<select id="histPlatform"><option value="all">All platforms</option></select></label><label class="hs-query">Search<input id="histStatsSearch" type="search" placeholder="Channel or stream title" autocomplete="off"></label><label>Sort<select id="histSort"><option value="viewed">Viewed date (newest)</option><option value="uploaded">Uploaded date (newest)</option><option value="time">Watch time</option><option value="streams">Stream count</option><option value="name">Channel name</option></select></label><span class="hs-day-chip" id="hsActiveDayChip" hidden><span></span><button type="button" id="hsClearDayBtn" title="Clear calendar day filter">Clear ×</button></span></div><div class="hs-date-range" hidden><label>From<input id="histFrom" type="date"></label><label>To<input id="histTo" type="date"></label><span class="hs-date-error" role="status"></span></div><div class="hs-scroll-shell"><div class="hist-stats" id="histStatsScroll" tabindex="0" role="region" aria-label="Viewing statistics"></div><div class="hs-scroll-rail" role="scrollbar" tabindex="0" aria-label="Scroll viewing statistics" aria-orientation="vertical" aria-controls="histStatsScroll" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><div class="hs-scroll-thumb"></div></div></div><div class="hs-stats-footer"><button type="button" class="danger hs-clear">Clear history…</button><span class="hs-status" role="status" aria-live="polite"></span><button type="button" class="hs-csv">Export CSV</button><button type="button" class="hs-json">Export JSON</button></div>';
    const $=s=>body.querySelector(s),platforms=Object.assign({},HS_PLAT);
    Object.values(deckHist.days||{}).forEach(d=>Object.keys(d.byPlat||{}).forEach(k=>{if(!Object.hasOwn(platforms,k))platforms[k]=k.charAt(0).toUpperCase()+k.slice(1);}));
    Object.entries(platforms).forEach(([k,n])=>{const o=document.createElement('option');o.value=k;o.textContent=n;$('#histPlatform').append(o);});
    $('#histAccounting').value=hsOptions().mode;$('#histAccounting').onchange=e=>{localStorage.setItem('deck_hist_accounting',e.target.value);changed();};
    $('#histRange').value=HSTAT.range;$('#histPlatform').value=HSTAT.plat;$('#histStatsSearch').value=HSTAT.q;$('#histSort').value=HSTAT.sort;$('#histFrom').value=HSTAT.from;$('#histTo').value=HSTAT.to;$('.hs-date-range').hidden=HSTAT.range!=='custom';
    const changed=()=>{hsReaderRevision++;hsReaderPending=null;HSTAT.shown=40;$('.hist-stats').scrollTop=0;hsRefresh();};
    $('#hsClearDayBtn')?.addEventListener('click',()=>{deckHistSel=null;changed();});
    $('#histRange').addEventListener('change',e=>{HSTAT.range=e.target.value;deckHistSel=null;$('.hs-date-range').hidden=HSTAT.range!=='custom';changed();});
    $('#histPlatform').addEventListener('change',e=>{HSTAT.plat=e.target.value;changed();});$('#histSort').addEventListener('change',e=>{hsReaderRevision++;hsReaderPending=null;HSTAT.sort=e.target.value;localStorage.setItem('deck_hist_sort_v2',HSTAT.sort);HSTAT.keepOffset=true;hsRefresh();});
    let hsSearchTimer=0;
    $('#histStatsSearch').addEventListener('input',e=>{HSTAT.q=e.target.value;clearTimeout(hsSearchTimer);hsSearchTimer=setTimeout(changed,180);});
    const dates=()=>{const from=$('#histFrom').value,to=$('#histTo').value;if(from&&to&&from>to){$('.hs-date-error').textContent='The end date must be on or after the start date.';return;}$('.hs-date-error').textContent='';HSTAT.from=from;HSTAT.to=to;changed();};$('#histFrom').addEventListener('change',dates);$('#histTo').addEventListener('change',dates);
    $('.hs-clear').addEventListener('click',async()=>{if(await deckConfirm('Clear all watch history?','Calendar totals, per-stream watch time and viewing statistics will be deleted. This cannot be undone.','Clear history')){deckHist={days:{}};deckHistSel=null;HSTAT.expanded.clear();HST.players.clear();HST.sessions.clear();deckHistSave();changed();}});
    $('.hs-csv').addEventListener('click',()=>hsExport('csv'));$('.hs-json').addEventListener('click',()=>hsExport('json'));
    hsScrollWire($('.hist-stats'),$('.hs-scroll-rail'));hsRefresh();
    if(typeof HSTAT.timer==='function')HSTAT.timer();else clearInterval(HSTAT.timer);
    HSTAT.timer=deckEvery(10000,()=>{if(!document.querySelector('#fxModal.history-stats-dialog.open')){HSTAT.timer();HSTAT.timer=null;return;}hsRefreshSoon();});
  }
  window.addEventListener('beforeunload',()=>{try{hsTick();if(HST.dirty)deckHistSave();}catch(e){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:211', e); }});
  // Clear from a detached History window must also clear the main recorder's
  // in-memory copy, otherwise its next checkpoint would restore deleted totals.
  window.addEventListener('storage',e=>{
    if(e.key==='deck_hist_sort_v2'){HSTAT.sort=hsSortSaved();const select=document.getElementById('histSort');if(select)select.value=HSTAT.sort;hsRefreshSoon();return;}
    if(e.key!==HIST_KEY&&e.key!==null)return;
    try{const fresh=JSON.parse(e.newValue||'{"days":{}}');if(fresh&&fresh.days){deckHist=fresh;HST.players.clear();HST.sessions.clear();HST.last=0;HST.dirty=false;hsRefreshSoon();}}catch(err){ if (typeof deckWarn === 'function') deckWarn('186-history-stats:216', err); }
  });
  Object.assign(window.__deck25,{historyModel:hsModel,historyAttention:hsAttention,historyStats:()=>hsModel(hsOptions()),historyStatsOpen:hsOpen,historyStatsRefresh:hsRefresh,historyRecord:hsRecord,historyTick:hsTick,historyExportRows:hsExportRows,historyIdentity:hsIdentity});
  deckHistUIReady=true;
