'use strict';
// Regression checks for the Deck pop-up stack: the live count carried to every
// popup, the one-click "Close all" path, and expiry of notices that sat in the
// queue while Deck was away.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { create } = require('../../main-modules/notification-windows');

function harness() {
  const windows = [], handlers = new Map(), app = new EventEmitter(), owner = new EventEmitter();
  const state = { focused: true, visible: true, minimized: false };
  app.isQuitting = false;
  owner.isFocused = () => state.focused;
  owner.isVisible = () => state.visible;
  owner.isMinimized = () => state.minimized;
  owner.isDestroyed = () => false;
  owner.isFullScreen = () => false;
  owner.getBounds = () => ({ x: 0, y: 0, width: 1280, height: 800 });
  owner.getNormalBounds = () => owner.getBounds();

  class FakeWindow {
    constructor(options = {}) {
      this.options = options;
      this.destroyed = false;
      this.visible = false;
      this.events = new EventEmitter();
      this.webContents = {
        id: ++FakeWindow.nextId,
        mainFrame: {},
        sent: [],
        send(channel, payload) { this.sent.push([channel, payload]); },
        setWindowOpenHandler() {},
        on() {}
      };
      windows.push(this);
    }
    isDestroyed() { return this.destroyed; }
    loadFile() { return Promise.resolve(); }
    showInactive() { this.visible = true; }
    hide() { this.visible = false; }
    isVisible() { return this.visible; }
    setBounds(bounds) { this.bounds = bounds; }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.events.emit('closed'); } }
    on(event, fn) { this.events.on(event, fn); }
    once(event, fn) { this.events.once(event, fn); }
  }
  FakeWindow.nextId = 100;
  FakeWindow.getFocusedWindow = () => state.focused ? owner : null;

  const screen = {
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    getDisplayMatching: () => ({ workArea: screen.workArea, bounds: screen.workArea }),
    getPrimaryDisplay: () => ({ workArea: screen.workArea, bounds: screen.workArea }),
    on() {}, removeListener() {}
  };
  const api = create({
    app, BrowserWindow: FakeWindow, screen,
    ipcMain: { on: (channel, handler) => handlers.set(channel, handler) },
    getMainWindow: () => owner,
    getSettings: () => ({ notifPopupSecs: 10, notifPosition: 'bottom-right' })
  });
  return { api, app, owner, state, windows, handlers };
}

const notice = title => ({ title, body: '', icon: '', actions: [] });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
const counts = win => win.webContents.sent.filter(([channel]) => channel === 'deck-alert-count').map(([, value]) => value);

test('a single popup starts at one and stacked popups receive the live total', async () => {
  const h = harness();
  await h.api.show(notice('one'), () => {}, () => {});
  assert.equal(h.api.count, 1);
  assert.deepEqual(counts(h.windows[0]).at(-1), 1);
  await h.api.show(notice('two'), () => {}, () => {});
  await h.api.show(notice('three'), () => {}, () => {});
  assert.equal(h.api.count, 3);
  assert.deepEqual(counts(h.windows[0]), [1, 2, 3]);
  assert.deepEqual(counts(h.windows[2]).at(-1), 3);
  h.api.closeAll();
  assert.equal(h.api.count, 0);
  assert.ok(h.windows.every(win => win.isDestroyed()));
});

test('notices queued while Deck is away do not replay after the stale window', async () => {
  const h = harness();
  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  try {
    h.state.focused = false;
    await h.api.show(notice('old one'), () => {}, () => {});
    await h.api.show(notice('old two'), () => {}, () => {});
    assert.equal(h.api.count, 2);
    assert.equal(h.windows.length, 0);
    offset = 5 * 60 * 1000 + 1;
    h.state.focused = true;
    h.owner.emit('focus');
    await settle();
    assert.equal(h.api.count, 0);
    assert.equal(h.windows.length, 0);
  } finally { Date.now = realNow; }
});

test('fresh queued notices appear on return and Close all clears the visible stack and backlog', async () => {
  const h = harness();
  h.state.focused = false;
  for (let i = 0; i < 4; i++) await h.api.show(notice('fresh ' + i), () => {}, () => {});
  assert.equal(h.api.count, 4);
  h.state.focused = true;
  h.owner.emit('focus');
  await settle();
  assert.equal(h.api.count, 4);
  assert.equal(h.windows.filter(win => !win.isDestroyed()).length, 3);
  const top = h.windows.find(win => !win.isDestroyed());
  assert.deepEqual(counts(top).at(-1), 4);
  h.handlers.get('deck-alert-action')({ sender: top.webContents, senderFrame: top.webContents.mainFrame }, 'close-all');
  assert.equal(h.api.count, 0);
  assert.equal(h.windows.filter(win => !win.isDestroyed()).length, 0);
  await settle();
  assert.equal(h.api.count, 0);
  assert.equal(h.windows.filter(win => !win.isDestroyed()).length, 0);
});

test('only a presented popup may close the stack', async () => {
  const h = harness();
  h.state.focused = false;
  await h.api.show(notice('hidden'), () => {}, () => {});
  h.state.focused = true;
  h.owner.emit('focus');
  await settle();
  // Simulate a stale/hidden sender: no entry is registered for it.
  const ghost = { sender: { id: 999 }, senderFrame: {} };
  h.handlers.get('deck-alert-action')(ghost, 'close-all');
  assert.equal(h.api.count, 1);
  h.api.closeAll();
});
