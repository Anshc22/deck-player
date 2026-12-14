(function(root){
  'use strict';
  const selector='button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="tab"],[role="checkbox"],[role="switch"],[role="slider"],[role="separator"]';
  const skip='[data-no-tooltip],[role="tooltip"],#deckFloatTip,.deck-simple-tooltip,.website-menu,.website-menu *';
  const glyphs={'×':'Close','✕':'Close','✖':'Close','+':'Add','＋':'Add','−':'Decrease','-':'Decrease','…':'More actions','⋯':'More actions','↑':'Move up','↓':'Move down','←':'Previous','→':'Next','‹':'Previous','›':'Next','▶':'Play','⏵':'Play','⏸':'Pause','✓':'Selected','✔':'Selected','↻':'Refresh','⧉':'Copy','⚙':'Settings','★':'Favorite','☆':'Favorite','⠿':'Drag to reorder'};
  const ids={
    settingsSearch:'Search settings by name or description.',settingsSave:'Save the changes made in Settings.',settingsCancel:'Discard unsaved settings changes and close Settings.',
    hdrPick:'Choose a More-menu action to pin in the header.',hdrPinBtn:'Pin the selected action in the header.',hdrSepBtn:'Add a movable separator to the pinned actions.',hdrReset:'Remove every pinned action and separator from the header.',hdrDone:'Close the header editor. Changes to pins are saved immediately.',
    queueAutoplay:'Play the next queued item when the current video finishes.',queueAddBtn:'Add the link in the address field to the Media library.',queueClearBtn:'Remove all items from the Media library.',
    librarySearch:'Filter your library by title, channel or search operators.',moreSearch:'Find an action in the More menu.',
    setHideWatched:'Hide fully watched videos from Up Next recommendations.',setHideWatchedVod:'Hide fully watched videos from the VOD browser.',setQueueAutoRm:'Remove fully watched videos from the Media library after playback moves on.',setPlayQueueAutoRm:'Remove fully watched videos from the manual Media queue after playback moves on.',setTooltipAutoHide:'Automatically hide plain hover tooltips after this duration (rich preview panes stay open while hovered).',
    paletteSearch:'Search commands, videos and saved content.',setManualQueue:'Allow only manual additions to the Media library; blocks automatic upload, Binge and Smart fill additions.',
    setAutoQueueUploads:'Automatically add new uploads from favorite YouTube channels to the Media library. Manual library only must be off.',
    setAiQueueMem:'Remember videos you remove from the Media library before finishing them, so AI keeps them and similar new uploads out of auto-add.',
    setAiVision:'Attach video thumbnails and channel art to AI requests so the model can see what it is judging. Uses more tokens; models without image input fall back to text automatically.',
    setHeaderUsageSort:'Choose recent frequency, lifetime total uses, or manual pinned-action order. Dragging or reorder arrows returns to manual order.',
    setHeaderPinLimit:'Choose the maximum number of pinned actions shown in the header. Extra pins stay in More; 0 keeps every pin in More.',
    connectionShortcut:'Open torrent connection settings.',paletteBtn:'Find torrent actions with the command palette.',
    dismiss:'Dismiss this notification.',notice:'Open this notification in Deck.',
    duLibraryGroupsToggle:'Expand or collapse all library sections.',queueToggleBtn:'Show or hide the Media library.',playQueueOpenBtn:'Open or close the manual Media queue popup.',syncToggle:'Link playback so play and pause apply to the synchronized slots.',syncSeekBtn:'Apply the active slot’s seek position to synchronized recordings when supported.',
    dvrBtn:'Pause or resume the active live stream using its available DVR buffer.',shareTsBtn:'Copy a link to the active video at its current playback position.',switchDisplayBtn:'Move Deck to another connected display.',recordSlotBtn:'Start or stop recording the active slot.',mtRecBtn:'Record separate tracks for the loaded slots.',
    fullscreenSlotBtn:'Show the active slot in fullscreen.',slotTheaterBtn:'Expand the active slot into theater mode.',miniToggle:'Show or hide the compact player.',pipBtn:'Open the active slot in a picture-in-picture window.',pipCloseBtn:'Close all picture-in-picture windows.',
    itemMemClear:'Forget saved playback preferences for individual items.',chanMemClear:'Forget playback preferences learned for channels.',pbChanSpeedClear:'Forget saved channel playback speeds.',setCaptionStyle:'Open subtitle font, size, color and background settings.',
    xFeedOpenBtn:'Open the X feed using your current sign-in.',xFeedSignOutBtn:'Sign out of X in Deck.',dirHeaderTest:'Test custom request headers against a media URL.',ytdlpInstallBtn:'Install the yt-dlp helper used for media downloads.',ytdlpUpdateBtn:'Update the installed yt-dlp helper.',ytdlpRemoveBtn:'Remove the installed yt-dlp helper.',
    unReset:'Forget the preferences learned from Up Next selections.',setForgetChannels:'Forget remembered channel identities and preferences.',setSnapLeft:'Move Deck to the left half of the display.',setSnapRight:'Move Deck to the right half of the display.',setSnapCenter:'Center Deck at 80% of the available display area.',setSnapRemember:'Restore the saved window size and position.',setSnapSave:'Remember the current window size and position.',setAccentReset:'Restore the theme’s default accent color.',
    notifMutedBtn:'Review channels whose notifications are muted.',deck190RestToken:'Copy the local automation API token to the clipboard.',setAiTopicRestore:'Restore AI groupings that you previously removed.',mediaDirBtn:'Choose where screenshots, recordings and clips are saved.',ruleAddBtn:'Create an automation rule from the selected conditions and action.',rulesRunBtn:'Evaluate enabled automation rules now.',
    aiKeyShow:'Show or hide the API key field.',aiKeyClear:'Remove the saved API key for this provider.',
    pfDiagBtn:'Copy a diagnostics bundle for troubleshooting.',pfDiagDlBtn:'Save a diagnostics bundle to a file.',safeBtn:'Restart Deck with optional features disabled for troubleshooting.',deckErrorsBtn:'Review recently recorded application errors.',
    subPick:'Load a subtitle file from this computer.',subKeySave:'Save the OpenSubtitles API key.',subSearch:'Search for subtitles matching the selected language and media.',hlScan:'Check saved library links for missing or unavailable media.',hlAll:'Select all listed library issues.',
    catAccounts:'Open account settings for followed and subscribed channels.',catClear:'Clear the selected live streams.',catQueue:'Add the selected streams to the Media library.',catOpenGrid:'Open the selected streams together in a grid.',
    prfNetName:'Give the current network a recognizable name.',prfAddTime:'Create a profile that changes the video wall at a scheduled time.',prfAddNet:'Create a video-wall profile for the current network.',engAdd:'Add a search engine and its URL template.',obsTest:'Switch to the selected OBS scene now to test the connection.',
    comPerm:'Request permission to access the selected microphone.',comTest:'Check microphone signal level.',lfOffDl:'Download the entered media URL for offline playback.',lfOffSlot:'Download the active slot for offline playback.',lfOffReveal:'Open the offline media folder.',
    inboxReadAll:'Mark every mention in the inbox as read.',inboxExport:'Export the mention inbox as JSON.',inboxClear:'Remove all entries from the mention inbox.',ltBulkApply:'Apply these transcription settings to the selected files.',ltUseSelected:'Load the selected files into the transcription workflow.',ltExportSelected:'Export transcripts for the selected files.',ltFromHere:'Start transcription at the current playback position.',ltCaptions:'Show the generated transcript as subtitles.',ltCopy:'Copy the transcript text to the clipboard.',ltExport:'Export the transcript to a file.',
    intelIndex:'Index available captions from watched videos for searching.',intelCancel:'Stop the current indexing or search job.',intelChapters:'Generate chapters for the active video from its transcript.',qhSnap:'Save a snapshot of the current Media library.',
    'tab-search':'Search torrent sources.','tab-downloads':'View and manage torrent downloads.','tab-library':'Browse downloaded media.','tab-storage':'Review downloaded files and disk usage.','tab-sources':'Choose and configure torrent search sources.','tab-connections':'Configure and check the download client and search helper.',
    resetFilters:'Restore the torrent search filters to their defaults.',showAllResultSources:'Include every listed source in the search results.',hideAllResultSources:'Exclude all listed sources from the search results.',pasteMagnets:'Paste magnet links to add downloads.',selectResults:'Select all currently visible search results.',addSelectedResults:'Start downloads for the selected torrent results.',clearResultSelection:'Clear the selected search results.',
    addMagnet:'Add torrent downloads from magnet links.',addFile:'Choose a torrent file to add to the download client.',refreshDownloads:'Refresh download status from the client.',startDownloadClient:'Open the qBittorrent download client.',reconnectDownloads:'Reconnect to the configured download client.',refreshLibrary:'Refresh the downloaded-media library.',refreshStorage:'Refresh file sizes and disk-usage information.',deleteStorageSelected:'Delete the selected downloaded files after confirmation.',
    enableSources:'Enable all currently visible search sources.',disableSources:'Disable all currently visible search sources.',refreshHealth:'Refresh connection and source health results.',clearHealth:'Clear recorded connection-health history.',forgetQbit:'Forget the saved qBittorrent login.',resetColumns:'Restore default widths for the download table columns.',chooseDefaultFolder:'Choose the default folder for new downloads.',clearDefaultFolder:'Use the download client’s default save folder.'
  };
  const clean=value=>String(value||'').replace(/\s+/g,' ').trim();
  const words=value=>clean(String(value||'').replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/^(set|btn)\s+/i,'').replace(/\s+(btn|button|input|select|toggle)$/i,''));
  function text(el){
    if(!el)return '';
    const parts=[],stack=Array.from(el.childNodes).reverse();
    while(stack.length){const node=stack.pop();if(node.nodeType===3){parts.push(node.nodeValue||'');continue;}if(node.nodeType!==1||node.matches('svg,img,.dk-icon-glyph,.menu-pin,[aria-hidden="true"],input,select,textarea,.set-hint'))continue;for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i]);}
    return clean(parts.join(''));
  }
  function named(el, includeLabels){
    const doc=el.ownerDocument;
    const rawIds=el.getAttribute('aria-labelledby');
    const labelled=rawIds?clean(rawIds.split(/\s+/).map(id=>id?text(doc.getElementById(id)):'').join(' ')):'';
    const label=(includeLabels?el.labels?.[0]:null)||el.closest('label');
    return {name:labelled||text(label),hint:label?clean(label.querySelector('.set-hint')?.textContent):''};
  }
  function contextName(el){
    const row=el.closest('.slot-popup-row,.row,.fx-row,.sub-row,.hdr-row,.pl-row,.queue-item,.nch-row,tr');
    const label=row?.querySelector('label,.slot-popup-label,.hdr-name,.pl-r-main b,.q-title,.lp-m b');
    return text(label);
  }
  function infer(el){
    if(el.id&&ids[el.id])return ids[el.id];
    const tag=el.tagName.toLowerCase(),type=el.type||el.getAttribute('role');
    const aria=clean(el.getAttribute('aria-label'));
    const isField=tag==='input'||tag==='textarea'||tag==='select';
    if(isField||type==='checkbox'||type==='radio'||type==='switch'||type==='slider'||type==='separator'){
      const label=named(el,isField);
      const name=aria||label.name||el.getAttribute('placeholder')||words(el.name||el.id);
      const field=clean(name||contextName(el));if(!field)return '';
      const description=label.hint?field+'. '+label.hint:field;
      if(type==='password')return description+'. Enter the secret value; it stays hidden.';
      if(type==='checkbox'||type==='switch')return 'Toggle '+description;
      if(type==='radio')return 'Choose '+description;
      if(type==='range'||type==='slider')return description+'. Adjust with the arrow keys.';
      if(type==='color')return description+'. Choose a color.';
      if(type==='file')return description+'. Choose a file.';
      if(tag==='select')return description+'. Choose an option.';
      return description;
    }
    const own=text(el);
    if(tag==='summary')return 'Expand or collapse '+(own||aria||'these options')+'.';
    if(tag==='a')return own||aria?'Open link: '+(own||aria):'Open linked content.';
    if(el.matches('[data-rm],[data-del],.pl-r-x,.remove')){const row=contextName(el);return 'Remove'+(row?' '+row:' this item')+'.';}
    const glyph=glyphs[own];
    if(glyph){const row=contextName(el);return glyph+(row?' — '+row:'');}
    if(aria&&aria!=='Options')return aria;
    if(own&&/[\p{L}\p{N}]/u.test(own))return own;
    const label=named(el,false);
    const name=aria||label.name||el.getAttribute('placeholder')||words(el.name||el.id);
    if(name)return clean(name);
    const image=el.querySelector(':scope > [data-action-icon]'),icon=words(image?.getAttribute('data-action-icon'));
    return clean(icon);
  }
  function install(doc,options={}){
    const win=doc.defaultView,managed=new WeakMap();let disposed=false;
    function decorate(el){
      if(disposed||!el?.isConnected||!el.matches?.(selector))return;
      const previous=managed.get(el),title=el.getAttribute('title');
      // Authored tooltips, media cards and suppressed native titles belong
      // to their feature. Never replace one with generic generated help.
      if(el.hasAttribute('data-orig-title')||el.hasAttribute('data-deck-tip-title')||el.getAttribute('data-tip')||el.getAttribute('data-tip-url')||el.getAttribute('data-tip-img'))return;
      if(title&&(!previous||title!==previous)){managed.delete(el);return;}
      if(el.closest(skip))return;
      const tip=infer(el).slice(0,800);
      if(!tip)return;
      managed.set(el,tip);
      if(title!==tip)el.setAttribute('title',tip);
    }
    function scan(node){if(node?.nodeType!==1||node.closest(skip))return;decorate(node);node.querySelectorAll(selector).forEach(decorate);}
    // Decorate controls on demand when hovered or focused instead of walking
    // the entire DOM at boot and on every mutation. Callers that inspect
    // static DOM titles (e.g. audits) can still invoke refresh().
    const prepare=event=>{const el=event.target.closest?.(selector);if(el)decorate(el);};
    doc.addEventListener('pointerover',prepare,true);doc.addEventListener('focusin',prepare,true);
    // The main renderer owns rich media previews; helper windows use the
    // same descriptions with a small text-only hover/keyboard tooltip.
    const renderer=options.render===false||doc.getElementById('deckFloatTip')?null:render(doc);
    return {refresh:()=>scan(doc.body),infer,dispose(){disposed=true;doc.removeEventListener('pointerover',prepare,true);doc.removeEventListener('focusin',prepare,true);renderer?.dispose();}};
  }
  function render(doc){
    const win=doc.defaultView,bubble=doc.createElement('div');bubble.id='deckSimpleTooltip';bubble.className='deck-simple-tooltip';bubble.setAttribute('role','tooltip');bubble.hidden=true;doc.body.append(bubble);
    let current=null,timer=0,autoHide=0,ownedDescription=false;
    const hide=()=>{win.clearTimeout(timer);win.clearTimeout(autoHide);autoHide=0;if(current){if(current.hasAttribute('data-deck-tip-title')){if(!current.title)current.title=current.getAttribute('data-deck-tip-title');current.removeAttribute('data-deck-tip-title');}if(ownedDescription){const ids=(current.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!==bubble.id);if(ids.length)current.setAttribute('aria-describedby',ids.join(' '));else current.removeAttribute('aria-describedby');}}current=null;ownedDescription=false;bubble.hidden=true;};
    const place=()=>{if(!current)return;const r=current.getBoundingClientRect(),b=bubble.getBoundingClientRect();bubble.style.left=Math.max(6,Math.min(win.innerWidth-b.width-6,r.left+(r.width-b.width)/2))+'px';bubble.style.top=Math.max(6,r.top-b.height-7>=6?r.top-b.height-7:Math.min(win.innerHeight-b.height-6,r.bottom+7))+'px';};
    const show=event=>{
      const el=event.target.closest?.('[title],[data-tip]');if(!el||el.closest(skip)||el===current)return;
      if(event.type==='focusin'&&!el.matches(':focus-visible'))return;
      hide();const tip=el.getAttribute('data-tip')||el.title;if(!tip)return;current=el;
      // Native dialogs live in the browser's top layer. Keep their help in
      // that same layer so it cannot disappear behind the modal backdrop.
      const host=el.closest('dialog[open]')||doc.body;if(bubble.parentElement!==host)host.append(bubble);
      if(el.title){el.setAttribute('data-deck-tip-title',el.title);el.removeAttribute('title');}
      let delay=0,autoHideMs=1500,size='normal';
      try{delay=Math.max(0,Math.min(2000,Number(win.localStorage.getItem('deck_tooltip_delay'))||0));const rawAh=win.localStorage.getItem('deck_tooltip_autohide');autoHideMs=rawAh==null||rawAh===''?1500:Math.max(0,Math.min(30000,Number(rawAh)||0));size=win.localStorage.getItem('deck_tooltip_size')||'normal';}catch(_){}
      bubble.style.fontSize=size==='large'?'14px':size==='compact'?'11px':'12px';
      bubble.style.maxWidth='min('+(size==='large'?460:size==='compact'?280:360)+'px,calc(100vw - 12px))';
      timer=win.setTimeout(()=>{if(current!==el||!el.isConnected||!el.getClientRects().length)return hide();bubble.textContent=tip;bubble.hidden=false;const ids=(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);ownedDescription=!ids.includes(bubble.id);if(ownedDescription)el.setAttribute('aria-describedby',[...ids,bubble.id].join(' '));place();if(autoHideMs>0)autoHide=win.setTimeout(()=>{if(current===el&&!el.matches?.(':focus-visible'))hide();},autoHideMs);},event.type==='focusin'?0:delay);
    };
    const leave=event=>{if(!current||current.contains(event.relatedTarget)||(current.contains(doc.activeElement)&&doc.activeElement?.matches?.(':focus-visible')))return;hide();};
    const key=event=>{if(event.key==='Escape')hide();};
    const removed=new win.MutationObserver(()=>{if(current&&(!current.isConnected||!current.checkVisibility()||current.closest('[inert],[aria-hidden="true"]')))hide();});removed.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','class','style','open','inert','aria-hidden']});
    const bindings=[[doc,'mouseover',show],[doc,'focusin',show],[doc,'mouseout',leave],[doc,'focusout',leave],[doc,'mouseleave',hide],[doc,'pointerdown',hide,true],[doc,'input',hide,true],[doc,'keydown',key],[doc,'scroll',hide,true],[win,'resize',hide],[win,'blur',hide]];
    bindings.forEach(([target,event,fn,capture])=>target.addEventListener(event,fn,!!capture));
    return{dispose(){hide();removed.disconnect();bindings.forEach(([target,event,fn,capture])=>target.removeEventListener(event,fn,!!capture));bubble.remove();}};
  }
  const api={install,infer,selector};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckTooltips=api;
})(typeof window==='object'?window:globalThis);
