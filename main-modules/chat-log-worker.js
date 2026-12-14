'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const path = require('node:path');
const handlers = new Map();
require('./chat-log-store').create({
  app: { getPath: () => path.dirname(workerData.directory) },
  ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, shell: {}
}).register();
let tail = Promise.resolve();
parentPort.on('message', ({ id, command, payload }) => {
  tail = tail.then(async () => {
    let result;
    try { result = command === 'flush' ? { ok: true } : await handlers.get('chatlog-' + command)(null, payload); }
    catch (e) { result = { ok: false, error: String(e.message || e).slice(0, 160) }; }
    parentPort.postMessage({ id, result });
  });
});
