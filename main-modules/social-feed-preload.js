'use strict';
// Runs in the isolated Reddit/Bluesky guest world; no privileged API exposed.
const { ipcRenderer } = require('electron');
let panel = false;
ipcRenderer.on('deck-social-context', (_event, where) => { panel = where === 'panel'; });
document.addEventListener('keydown', event => {
  if (!panel || event.isComposing) return;
  let command = '';
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 'f') command = 'find';
    else if (['+', '='].includes(key)) command = 'zoom-in';
    else if (key === '-') command = 'zoom-out';
    else if (key === '0') command = 'zoom-reset';
  } else if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.key === 'ArrowLeft') command = 'back';
    else if (event.key === 'ArrowRight') command = 'forward';
  } else if (event.key === 'F3') command = event.shiftKey ? 'find-prev' : 'find-next';
  if (!command) return;
  event.preventDefault(); event.stopImmediatePropagation();
  ipcRenderer.sendToHost('deck-social-command', command);
}, true);
