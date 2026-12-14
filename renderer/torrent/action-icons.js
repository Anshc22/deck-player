'use strict';
for(const [id,icon] of Object.entries({connectionShortcut:'wifi',paletteBtn:'keyboard',moreBtn:'more'}))document.getElementById(id)?.setAttribute('data-action-icon',icon);
window.DeckActionIcons.install(document);
window.DeckDragControls.install(document);
window.DeckTooltips.install(document);
