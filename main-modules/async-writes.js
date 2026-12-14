'use strict';
const fs = require('node:fs');
const path = require('node:path');
const tails = new Map(), apps = new WeakSet();
let seq = 0;
function keyFor(file) {
  const resolved = path.resolve(String(file || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
async function renameRetry(tmp, file) {
  for (let i = 0; i < 4; i++) {
    try { await fs.promises.rename(tmp, file); return; }
    catch (err) {
      if (!err || (err.code !== 'EPERM' && err.code !== 'EBUSY') || i === 3) throw err;
      await new Promise(r => setTimeout(r, 40 * (i + 1)));
    }
  }
}
function write(file, text) {
  const key = keyFor(file);
  const prior = tails.get(key) || Promise.resolve();
  const next = prior.catch(() => {}).then(async () => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.pending.' + process.pid + '.' + (++seq);
    try {
      await fs.promises.writeFile(tmp, text, 'utf8');
      await renameRetry(tmp, file);
    } catch (error) {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  });
  tails.set(key, next);
  next.finally(() => { if (tails.get(key) === next) tails.delete(key); }).catch(() => {});
  return next;
}
async function flush() { while (tails.size) await Promise.allSettled([...tails.values()]); }
function attach(app) {
  if (!app || apps.has(app) || typeof app.on !== 'function') return;
  apps.add(app);
  let firstPass = false, flushing = false;
  app.on('before-quit', event => {
    if (!event || typeof event.preventDefault !== 'function' || typeof app.quit !== 'function') return;
    if (flushing) { event.preventDefault(); return; }
    // Always run once on the first quit pass so sibling before-quit handlers can
    // queue snapshots, and also guard any later quit pass if new writes arrived.
    if (firstPass && !tails.size) return;
    event.preventDefault();
    firstPass = true;
    flushing = true;
    Promise.resolve().then(flush).finally(() => { flushing = false; app.quit(); });
  });
}
module.exports = { write, flush, attach };
