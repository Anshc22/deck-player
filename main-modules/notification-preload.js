'use strict';
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', () => {
  const reportSize = () => ipcRenderer.send('deck-alert-size', Math.ceil(document.body.getBoundingClientRect().height));
  new ResizeObserver(reportSize).observe(document.body);
  const action = command => ipcRenderer.send('deck-alert-action', command);
  let hovering = false;
  const pause = () => action('pause');
  const maybeResume = () => { if (!hovering && !document.hasFocus()) action('resume'); };
  document.addEventListener('mouseenter', () => { hovering = true; pause(); });
  document.addEventListener('mouseleave', () => { hovering = false; maybeResume(); });
  window.addEventListener('focus', pause);
  window.addEventListener('blur', maybeResume);
  const closeAll = document.getElementById('closeAll');
  closeAll.addEventListener('click', () => action('close-all'));
  // "Close all" only makes sense while a stack or backlog exists; the main
  // process pushes the live total as notices arrive, expire or are dismissed.
  const paintCount = total => {
    const n = Math.max(0, Math.floor(Number(total) || 0));
    closeAll.hidden = n < 2;
    closeAll.textContent = 'Close all (' + n + ')';
    closeAll.title = 'Close all ' + n + ' Deck notifications';
    closeAll.setAttribute('aria-label', 'Close all ' + n + ' Deck notifications');
  };
  ipcRenderer.on('deck-alert-count', (_event, total) => paintCount(total));
  document.getElementById('dismiss').addEventListener('click', () => action('close'));
  document.getElementById('notice').addEventListener('click', () => action('open'));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') action('close'); });
  ipcRenderer.on('deck-alert-data', (_event, data) => {
    document.documentElement.dataset.theme = data && data.lightTheme ? 'light' : 'dark';
    document.getElementById('title').textContent = data.title;
    document.getElementById('body').textContent = data.body;
    const icon = document.getElementById('icon');
    if (/^data:image\//.test(data.icon || '')) { icon.src = data.icon; icon.hidden = false; }
    const actions = document.getElementById('actions');
    actions.replaceChildren();
    data.actions.forEach((a, i) => {
      const button = document.createElement('button'); button.textContent = a.title; button.title = a.title;
      button.addEventListener('click', () => action(i)); actions.appendChild(button);
    });
    actions.hidden = !data.actions.length;
    document.getElementById('body').hidden = !data.body;
    paintCount(data.total);
    requestAnimationFrame(reportSize);
  });
});
