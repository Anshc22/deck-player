'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('playQueueWindow', {
  state: () => ipcRenderer.invoke('play-queue-window-state'),
  action: value => ipcRenderer.send('play-queue-window-action', value),
  close: reason => ipcRenderer.invoke('play-queue-window-close', reason),
  setCollapsed: on => ipcRenderer.invoke('play-queue-window-collapse', !!on),
  onUpdate: callback => { ipcRenderer.on('play-queue-window-update', (_event, state) => callback(state)); },
  pathForFile: file => { try { return webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(file) : ''; } catch (_) { return ''; } }
});
