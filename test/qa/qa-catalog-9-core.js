'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const nativeEngineMod = require('../../main-modules/native-engine');
const webBrowserMod = require('../../main-modules/website-browser');

test('#448 native-engine args include HDR passthrough, exclusive audio, and subtitle styling', () => {
  const aOn = nativeEngineMod.args('C:\\video.mkv', '\\\\.\\pipe\\test', {
    hdrPassthrough: 'on',
    audioExclusive: true,
    subScale: 1.4,
    subColor: '#ffee00',
    subBorderSize: 3,
    subPos: 92
  });
  assert.ok(aOn.includes('--target-colorspace-hint=yes'));
  assert.ok(aOn.includes('--hdr-compute-peak=no'));
  assert.ok(aOn.includes('--audio-exclusive=yes'));
  assert.ok(aOn.includes('--sub-scale=1.4'));
  assert.ok(aOn.includes('--sub-color=#ffee00'));
  assert.ok(aOn.includes('--sub-border-size=3'));
  assert.ok(aOn.includes('--sub-pos=92'));

  const aTone = nativeEngineMod.args('C:\\video.mkv', '\\\\.\\pipe\\test', {
    hdrPassthrough: 'tonemap',
    audioExclusive: true,
    silent: true
  });
  assert.ok(aTone.includes('--target-colorspace-hint=no'));
  assert.ok(aTone.includes('--tone-mapping=bt.2390'));
  assert.ok(!aTone.includes('--audio-exclusive=yes'), 'silent QA mode must not enable audio-exclusive');
});

test('#448 native-engine IPC control handles hdrPassthrough, audioExclusive, subStyle, and screenshot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-mpv-test-'));
  const fakeMpv = path.join(dir, 'mpv.exe');
  const fakeMedia = path.join(dir, 'clip.mkv');
  fs.writeFileSync(fakeMpv, '');
  fs.writeFileSync(fakeMedia, 'dummy');
  const sent = [];
  const fakeChild = new EventEmitter();
  fakeChild.killed = false;
  fakeChild.kill = () => { fakeChild.killed = true; fakeChild.emit('exit'); };
  const fakeSocket = new EventEmitter();
  fakeSocket.destroy = () => {};
  fakeSocket.write = (line) => {
    const req = JSON.parse(String(line).trim());
    sent.push(req.command);
    if (req.command[0] === 'screenshot-to-file') {
      fs.writeFileSync(req.command[1], Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
    if (req.request_id) {
      queueMicrotask(() => fakeSocket.emit('data', Buffer.from(JSON.stringify({ request_id: req.request_id, error: 'success', data: true }) + '\n')));
    }
  };
  const eng = nativeEngineMod.create({
    config: () => ({ path: fakeMpv }),
    spawn: () => fakeChild,
    connect: () => { queueMicrotask(() => fakeSocket.emit('connect')); return fakeSocket; },
    silent: false
  });
  try {
    const started = await eng.start('w:0', 0, 'file:///' + fakeMedia.replace(/\\/g, '/'), { hdrPassthrough: 'auto' });
    assert.equal(started.ok, true);
    const rHdr = await eng.control('w:0', started.session, 'hdrPassthrough', 'on');
    assert.equal(rHdr.hdrPassthrough, 'on');
    assert.ok(sent.some(c => c[0] === 'set_property' && c[1] === 'target-colorspace-hint' && c[2] === 'yes'));

    const rExcl = await eng.control('w:0', started.session, 'audioExclusive', true);
    assert.equal(rExcl.audioExclusive, true);
    assert.ok(sent.some(c => c[0] === 'set_property' && c[1] === 'audio-exclusive' && c[2] === 'yes'));

    const rSub = await eng.control('w:0', started.session, 'subStyle', { scale: 1.5, color: '#00ffcc', borderSize: 4, pos: 88 });
    assert.equal(rSub.subStyle.scale, 1.5);
    assert.equal(rSub.subStyle.color, '#00ffcc');
    assert.equal(rSub.subStyle.pos, 88);

    const shotPath = path.join(dir, 'frame.png');
    const rShot = await eng.control('w:0', started.session, 'screenshot', { mode: 'video', path: shotPath });
    assert.equal(rShot.ok, true);
    assert.equal(rShot.path, shotPath);
    assert.equal(rShot.mode, 'video');
    assert.ok(String(rShot.dataUrl || '').startsWith('data:image/png;base64,'));
  } finally {
    await eng.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#440 website-browser classifies third-party ads and trackers and respects same-party requests', () => {
  const ad = webBrowserMod.classifyAdTracker('https://securepubads.g.doubleclick.net/gampad/ads', 'https://news.example.com/article');
  assert.equal(ad.category, 'ad');
  assert.equal(ad.domain, 'doubleclick.net');

  const trk = webBrowserMod.classifyAdTracker('https://www.google-analytics.com/g/collect?v=2', 'https://news.example.com/article');
  assert.equal(trk.category, 'tracker');
  assert.equal(trk.domain, 'google-analytics.com');

  const clean = webBrowserMod.classifyAdTracker('https://cdn.example.com/app.js', 'https://news.example.com/article');
  assert.equal(clean, null);
});

test('#440 website-adblock IPC enforces per-slot switch, allowlist, and breakage reporting', async () => {
  const handlers = {};
  const fakeApp = new EventEmitter();
  const fakeIpc = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const fakeSes = { webRequest: { onBeforeRequest: () => {} } };
  webBrowserMod.create({
    app: fakeApp,
    session: { fromPartition: () => fakeSes },
    ipcMain: fakeIpc,
    BrowserWindow: { fromWebContents: () => null },
    Menu: { buildFromTemplate: () => ({ popup: () => {} }) },
    clipboard: { writeText: () => {} },
    shell: { openExternal: async () => {} },
    webContents: { fromId: () => null },
    dialog: {},
    nativeImage: {}
  });
  const call = (payload) => handlers['website-adblock']({ sender: { getType: () => 'window' } }, payload);
  assert.equal(handlers['website-adblock']({}, { action: 'status' }).ok, false, 'missing sender is unauthorized (fail-closed)');

  // Blocked by default on slot 0
  const r1 = call({ action: 'test-request', slot: 0, url: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', pageUrl: 'https://site.example.org/' });
  assert.equal(r1.result.blocked, true);
  assert.equal(r1.result.match.category, 'ad');

  // Turn off slot 0 -> allowed on slot 0, still blocked on slot 1
  call({ action: 'set-slot', slot: 0, enabled: false });
  const r2 = call({ action: 'test-request', slot: 0, url: 'https://www.google-analytics.com/analytics.js', pageUrl: 'https://site.example.org/' });
  assert.equal(r2.result.blocked, false);
  assert.equal(r2.result.reason, 'slot-disabled');

  const r3 = call({ action: 'test-request', slot: 1, url: 'https://www.google-analytics.com/analytics.js', pageUrl: 'https://site.example.org/' });
  assert.equal(r3.result.blocked, true);

  // Breakage report with autoAllowlist adds host to allowlist and unblocks slot 1
  const brk = call({ action: 'report-breakage', slot: 1, url: 'https://site.example.org/watch', symptom: 'media-blocked', note: 'Player failed', autoAllowlist: true });
  assert.equal(brk.ok, true);
  assert.equal(brk.report.host, 'site.example.org');
  assert.ok(brk.allowlist.includes('site.example.org'));

  const r4 = call({ action: 'test-request', slot: 1, url: 'https://www.google-analytics.com/analytics.js', pageUrl: 'https://site.example.org/watch' });
  assert.equal(r4.result.blocked, false);
  assert.equal(r4.result.reason, 'allowlisted');
});
