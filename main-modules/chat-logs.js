'use strict';
// Disk access and JSON/regex scans run in a disposable worker. Its command
// queue preserves append/read/delete order, including concurrent IPC calls.
const { Worker } = require('node:worker_threads');
const path = require('node:path');
const fs = require('node:fs/promises');
function create({ app, ipcMain, shell }) {
  let worker, idle, seq = 0, closing = false;
  const pending = new Map();
  const directory = path.join(app.getPath('userData'), 'chatlogs');
  function fail(error) {
    for (const task of pending.values()) { clearTimeout(task.timer); task.resolve({ ok: false, error: error.message }); }
    pending.clear();
  }
  function ensure() {
    if (worker) return worker;
    const w = worker = new Worker(path.join(__dirname, 'chat-log-worker.js'), { workerData: { directory } });
    w.on('message', ({ id, result }) => {
      const task = pending.get(id);
      if (!task) return;
      clearTimeout(task.timer); pending.delete(id); task.resolve(result);
      if (!pending.size) {
        idle = setTimeout(() => { if (worker === w && !pending.size) { worker = null; w.terminate(); } }, 30000);
        idle.unref();
      }
    });
    w.on('error', e => { if (worker === w) { worker = null; fail(e); } });
    w.on('exit', code => { if (worker === w) { worker = null; fail(new Error('Chat log worker stopped (' + code + ')')); } });
    return w;
  }
  function call(command, payload) {
    clearTimeout(idle);
    return new Promise(resolve => {
      const id = ++seq;
      const timer = setTimeout(() => {
        const w = worker; worker = null;
        fail(new Error('Chat log operation timed out')); if (w) w.terminate();
      }, 30000);
      pending.set(id, { resolve, timer });
      try { ensure().postMessage({ id, command, payload }); }
      catch (e) { clearTimeout(timer); pending.delete(id); resolve({ ok: false, error: e.message }); }
    });
  }
  async function close() {
    clearTimeout(idle);
    if (worker && pending.size) await call('flush');
    clearTimeout(idle);
    const w = worker; worker = null;
    if (w) await w.terminate();
  }
  let closed = false;
  if (typeof app.on === 'function') app.on('before-quit', e => {
    if (closed) return;
    if (!pending.size && !worker) { closed = true; return; }
    e.preventDefault();
    if (closing) return;
    closing = true;
    Promise.race([close(), new Promise(r => setTimeout(r, 4000))]).finally(() => { closed = true; app.quit(); });
  });
  function register() {
    for (const command of ['append', 'days', 'read', 'search', 'delete', 'prune'])
      ipcMain.handle('chatlog-' + command, (_e, payload) => call(command, payload));
    ipcMain.handle('chatlog-reveal', async (_e, day) => {
      const file = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? path.join(directory, day + '.jsonl') : directory;
      try {
        await fs.mkdir(directory, { recursive: true });
        if (file !== directory && await fs.stat(file).then(s => s.isFile(), () => false)) shell.showItemInFolder(file);
        else { const error = await shell.openPath(directory); if (error) throw new Error(error); }
        return { ok: true };
      }
      catch (e) { return { ok: false, error: e.message }; }
    });
  }
  return { register, dir: () => directory, readDay: day => call('read', { day }), close };
}
module.exports = { create };
