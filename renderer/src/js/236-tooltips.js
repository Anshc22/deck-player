  const deckTooltips=window.DeckTooltips.install(document,{render:false});
  Object.assign(window.__deck25,{tooltipsRefresh:()=>deckTooltips.refresh()});
