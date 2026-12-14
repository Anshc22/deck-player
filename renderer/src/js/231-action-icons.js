  // The same decorative icon vocabulary serves main, panel and helper windows.
  const deckActionIcons = window.DeckActionIcons.install(document, { icon: deckIcon,shouldDecorate:el=>{
    if(!DeckPanelRuntime.secondary)return true;
    if(el.closest('.screen-frame,#moreMenu,#loadForm,.deck-controls,footer,.live-dash'))return false;
    if(el.closest('#settingsModal')&&!settingsModal.classList.contains('open'))return false;
    for(const [selector,surface]of [['#library','favorites'],['#queuePanel','queue'],['#relatedPanel','upnext']])if(el.closest(selector)&&!DeckPanelRuntime.owns(surface))return false;
    return true;
  },onCompactChange:()=>{duSchedule();if(typeof hdrFitSoon==='function')hdrFitSoon();} });
  if(DeckPanelRuntime.secondary)new MutationObserver(()=>{if(settingsModal.classList.contains('open'))deckActionIcons.refresh(settingsModal);}).observe(settingsModal,{attributes:true,attributeFilter:['class']});
  Object.assign(window.__deck25, { actionIconsRefresh: () => deckActionIcons.refresh() });
