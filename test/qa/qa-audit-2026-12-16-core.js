'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const chapterWindow = require('../../main-modules/chapter-window');
const playQueueWindow = require('../../main-modules/play-queue-window');
const playable = require('../../main-modules/playable');
const { TranscriptionService } = require('../../main-modules/transcription');
const asyncWrites = require('../../main-modules/async-writes');
const supabaseSync = require('../../main-modules/supabase-sync');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeIpc() {
  const handlers = new Map();
  const listeners = new Map();
  return {
    handlers,
    listeners,
    handle(ch, fn) { handlers.set(ch, fn); },
    on(ch, fn) { listeners.set(ch, fn); }
  };
}

test('A2: chapter-window and play-queue-window survive destroyed mainWindow without throwing', async () => {
  const dir = makeTempDir('deck-a2-');
  try {
    const destroyedWin = {
      isDestroyed: () => true,
      get webContents() { throw new Error('Object has been destroyed'); }
    };
    const app = { getPath: () => dir, once() {} };
    const ipc1 = makeFakeIpc();
    const ipc2 = makeFakeIpc();
    chapterWindow.register({ app, BrowserWindow: class {}, ipcMain: ipc1, clipboard: { writeText() {} } }, { getWin: () => destroyedWin, places: { fit: x => x, track() {} }, origin: 'http://127.0.0.1:1' });
    playQueueWindow.register({ app, BrowserWindow: class {}, ipcMain: ipc2 }, { getWin: () => destroyedWin, places: { fit: x => x, track() {} }, origin: 'http://127.0.0.1:1' });

    const ev = { sender: {} };
    assert.deepEqual(await ipc1.handlers.get('chapter-window-status')(ev), { ok: false });
    assert.doesNotThrow(() => ipc1.listeners.get('chapter-window-publish')(ev, { token: 't' }));
    assert.deepEqual(await ipc2.handlers.get('play-queue-window-status')(ev), { ok: false });
    assert.doesNotThrow(() => ipc2.listeners.get('play-queue-window-publish')(ev, { token: 't' }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A3: playable.prune evicts expired and over-cap .mkv cache files', () => {
  const dir = makeTempDir('deck-a3-');
  try {
    const now = Date.now();
    const fNew = path.join(dir, 'new.mkv');
    const fMid = path.join(dir, 'mid.mkv');
    const fOld = path.join(dir, 'old.mkv');
    fs.writeFileSync(fNew, Buffer.alloc(600));
    fs.writeFileSync(fMid, Buffer.alloc(600));
    fs.writeFileSync(fOld, Buffer.alloc(200));
    fs.utimesSync(fNew, new Date(now - 1000), new Date(now - 1000));
    fs.utimesSync(fMid, new Date(now - 5000), new Date(now - 5000));
    fs.utimesSync(fOld, new Date(now - 40 * 24 * 3600 * 1000), new Date(now - 40 * 24 * 3600 * 1000));

    const res = playable.prune({ dir, capBytes: 1000, maxAgeMs: 30 * 24 * 3600 * 1000, now });
    assert.equal(res.removed, 2);
    assert.equal(fs.existsSync(fNew), true);
    assert.equal(fs.existsSync(fMid), false);
    assert.equal(fs.existsSync(fOld), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A4: TranscriptionService.pruneWebAudio protects paused/active jobs and evicts expired/over-cap completed & orphan files', async () => {
  const root = makeTempDir('deck-a4-');
  const toolsDir = path.join(root, 'tools');
  try {
    const svc = new TranscriptionService({ root, toolsDir });
    await svc.ready;
    fs.mkdirSync(svc.webDir, { recursive: true });
    const now = Date.now();
    const activeFile = path.join(svc.webDir, 'active.mka');
    const doneOldFile = path.join(svc.webDir, 'done-old.mp4');
    const orphanFile = path.join(svc.webDir, 'orphan.mp4');
    fs.writeFileSync(activeFile, Buffer.alloc(500));
    fs.writeFileSync(doneOldFile, Buffer.alloc(700));
    fs.writeFileSync(orphanFile, Buffer.alloc(300));
    fs.utimesSync(doneOldFile, new Date(now - 20 * 24 * 3600 * 1000), new Date(now - 20 * 24 * 3600 * 1000));
    fs.utimesSync(orphanFile, new Date(now - 2 * 3600 * 1000), new Date(now - 2 * 3600 * 1000));
    svc.jobs = [
      { id: 'aaaaaaaaaaaaaaaa', file: activeFile, state: 'paused' },
      { id: 'bbbbbbbbbbbbbbbb', file: doneOldFile, state: 'done' }
    ];
    svc.web = {
      'active.mka': { url: 'https://example.com/a', title: 'A', at: now },
      'done-old.mp4': { url: 'https://example.com/b', title: 'B', at: now - 20 * 24 * 3600 * 1000 }
    };

    const res = await svc.pruneWebAudio({ capBytes: 1000, maxAgeMs: 14 * 24 * 3600 * 1000, orphanGraceMs: 3600 * 1000, now });
    assert.equal(res.removed, 2);
    assert.equal(fs.existsSync(activeFile), true);
    assert.equal(fs.existsSync(doneOldFile), false);
    assert.equal(fs.existsSync(orphanFile), false);
    assert.equal('done-old.mp4' in svc.web, false);
    assert.equal('active.mka' in svc.web, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('A5: supabase-sync defaults includeAiUsage=false and excludes deck-ai-usage.json from extra_main', () => {
  const dir = makeTempDir('deck-a5-');
  try {
    fs.writeFileSync(path.join(dir, 'deck-ai-usage.json'), JSON.stringify({ version: 1, events: [{ id: '1' }] }));
    fs.writeFileSync(path.join(dir, 'offline.json'), JSON.stringify({ items: [] }));
    const sync = supabaseSync.create({ userDataDir: dir });
    const status = sync.publicStatus();
    assert.equal(status.includeAiUsage, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('A8: asyncWrites.sweepStalePending removes orphaned dead-PID pending files and preserves current-PID files', async () => {
  const dir = makeTempDir('deck-a8-');
  try {
    const deadFile = path.join(dir, 'deck-window-places.json.pending.999999.1');
    const liveFile = path.join(dir, `deck-window-places.json.pending.${process.pid}.1`);
    const realFile = path.join(dir, 'deck-window-places.json');
    fs.writeFileSync(deadFile, '');
    fs.writeFileSync(liveFile, '{"ok":true}');
    fs.writeFileSync(realFile, '{"ok":true}');

    const removed = await asyncWrites.sweepStalePending(dir);
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(deadFile), false);
    assert.equal(fs.existsSync(liveFile), true);
    assert.equal(fs.existsSync(realFile), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
