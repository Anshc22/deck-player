'use strict';
// Runs in the isolated X guest world; no privileged API is exposed to X.
const { ipcRenderer } = require('electron');
let panel = false;
let expanded = false;
ipcRenderer.on('deck-x-context', (_event, where) => { panel = where === 'panel'; });
ipcRenderer.on('deck-x-expanded', (_event, value) => { expanded = !!value; });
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
  else if (event.key === 'Escape' && expanded && !document.querySelector('[role="dialog"],[aria-modal="true"]')) command = 'collapse';
  if (!command) return;
  event.preventDefault(); event.stopImmediatePropagation();
  ipcRenderer.sendToHost('deck-x-command', command);
}, true);
const photoSelector = '[data-testid="tweetPhoto"] img, a[href*="/photo/"] img';
function photoUrl(image) {
  try {
    const url = new URL(image.currentSrc || image.src);
    return url.protocol === 'https:' && url.hostname === 'pbs.twimg.com' && url.pathname.startsWith('/media/') ? url.href : '';
  } catch (_) { return ''; }
}
document.addEventListener('click', event => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (!/^(?:[a-z0-9-]+\.)?(?:x|twitter)\.com$/i.test(location.hostname)) return;
  const target = event.target.closest?.('[data-testid="tweetPhoto"], a[href*="/photo/"]');
  if (!target) return;
  const image = event.target.matches?.('img') ? event.target : target.querySelector('img');
  if (!image || !photoUrl(image)) return;
  const scope = target.closest('[data-testid="tweet"], article, [role="dialog"]') || target;
  const images = [...scope.querySelectorAll(photoSelector)].filter(img => photoUrl(img));
  let unique = [...new Map(images.map(img => [photoUrl(img), img])).values()].slice(0, 4);
  // A quoted post can add a fifth image to the outer article. Its clicked
  // photo must still open even when it is outside the first gallery.
  if (!unique.some(img => photoUrl(img) === photoUrl(image))) unique = [image];
  const index = unique.findIndex(img => photoUrl(img) === photoUrl(image));
  if (index < 0) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  ipcRenderer.sendToHost('deck-x-images', { images: unique.map(img => ({ url: photoUrl(img), alt: String(img.alt || '').slice(0, 1000) })), index });
}, true);
