'use strict';
// Core checks for DeckStateMachines + the machine catalog. Pure Node, no
// Electron: the kernel is the only dependency a new machine should need.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const machines = require('../../renderer/shared/state-machine');
const catalog = require('../../renderer/shared/state-machine-catalog');

function fakeClock() {
  let time = 0, seq = 0;
  const timers = new Map();
  return {
    now: () => time,
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { fn, at: time + Number(ms || 0) }); return id; },
    clearTimeout(id) { timers.delete(id); },
    tick(ms) {
      const end = time + Number(ms || 0);
      for (;;) {
        let next = null;
        for (const entry of timers) if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
        if (!next) break;
        timers.delete(next[0]);
        time = next[1].at;
        try { next[1].fn(); } catch (_) {}
      }
      time = end;
    },
    pending: () => timers.size
  };
}

function counter(clock, extra = {}) {
  return machines.create({
    id: 'test.counter.' + Math.random().toString(36).slice(2),
    label: 'Counter',
    initial: 'idle',
    context: () => ({ count: 0, note: '' }),
    clock,
    states: {
      idle: { on: { START: 'running' } },
      running: { on: { FINISH: { to: 'done', assign: (ctx, p) => ({ ...ctx, count: ctx.count + 1, note: p?.note || '' }) }, STOP: 'idle' } },
      done: { final: true, on: { RESET: 'idle' } }
    },
    ...extra
  });
}

test('a declared transition changes state and runs its assignment once', () => {
  const machine = counter();
  const seen = [];
  const off = machine.on(snapshot => seen.push(snapshot.state));
  assert.deepEqual(machine.send('START'), { ok: true, changed: true, state: 'running', previous: 'idle', context: { count: 0, note: '' }, event: 'START' });
  const result = machine.send('FINISH', { note: 'ok' });
  assert.equal(result.ok, true);
  assert.equal(machine.state, 'done');
  assert.equal(machine.context.count, 1);
  assert.equal(machine.context.note, 'ok');
  assert.deepEqual(seen, ['running', 'done']);
  off();
  machine.destroy();
});

test('an undeclared event is refused and recorded, never thrown', () => {
  const machine = counter();
  const result = machine.send('FINISH');
  assert.equal(result.ok, false);
  assert.equal(result.illegal, true);
  assert.equal(machine.state, 'idle');
  assert.ok(machines.log(20).some(row => row.machine === machine.id && row.type === 'illegal'));
  machine.destroy();
});

test('final states reject every transition except a declared reset', () => {
  const machine = counter();
  machine.send('START'); machine.send('FINISH');
  assert.equal(machine.final, true);
  assert.equal(machine.send('STOP').ok, false);
  assert.equal(machine.send('RESET').ok, true);
  assert.equal(machine.state, 'idle');
  machine.destroy();
});

test('guards choose the first legal row and can veto a transition', () => {
  const machine = machines.create({
    id: 'test.guard.' + Math.random().toString(36).slice(2),
    initial: 'idle',
    context: () => ({ allowed: false }),
    states: {
      idle: { on: { GO: [{ to: 'blocked', guard: () => true }, { to: 'ready' }] } },
      blocked: { on: { ALLOW: { to: 'ready', guard: ctx => ctx.allowed } } },
      ready: { final: true }
    }
  });
  assert.equal(machine.send('GO').state, 'blocked');
  assert.equal(machine.send('ALLOW').ok, false);
  machine.context.allowed = true;
  assert.equal(machine.send('ALLOW').state, 'ready');
  machine.destroy();
});

test('state-owned timers fire once and are cleared by any transition', () => {
  const clock = fakeClock();
  const machine = machines.create({
    id: 'test.timer.' + Math.random().toString(36).slice(2),
    initial: 'idle',
    clock,
    context: () => ({ fired: 0 }),
    states: {
      idle: { on: { ARM: 'armed' } },
      armed: { on: { CANCEL: 'idle' }, after: { delay: 200, to: 'fired', run: ctx => { ctx.fired++; } } },
      fired: { final: true }
    }
  });
  assert.equal(clock.pending(), 0);
  machine.send('ARM');
  assert.equal(clock.pending(), 1);
  machine.send('CANCEL');
  assert.equal(clock.pending(), 0);
  clock.tick(500);
  assert.equal(machine.state, 'idle');
  machine.send('ARM');
  clock.tick(199);
  assert.equal(machine.state, 'armed');
  clock.tick(1);
  assert.equal(machine.state, 'fired');
  assert.equal(machine.context.fired, 1);
  machine.destroy();
});

test('destroy clears timers and removes the machine from the registry', () => {
  const clock = fakeClock();
  const machine = counter(clock);
  const armed = machines.create({
    id: 'test.destroy.' + Math.random().toString(36).slice(2), initial: 'waiting', clock,
    states: { waiting: { on: {}, after: { delay: 1000, to: 'waiting' } } }
  });
  assert.ok(machines.get(armed.id));
  clock.tick(0);
  assert.equal(clock.pending(), 1);
  armed.destroy();
  assert.equal(clock.pending(), 0);
  assert.equal(machines.get(armed.id), null);
  assert.equal(armed.send('ANY').ok, false);
  machine.destroy();
});

test('the default clock arms and fires a timer without a custom clock', async () => {
  const machine = machines.create({
    id: 'test.default-clock.' + Math.random().toString(36).slice(2),
    initial: 'waiting',
    states: { waiting: { on: {}, after: { delay: 20, to: 'done' } }, done: { final: true } }
  });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(machine.state, 'done');
  machine.destroy();
});

test('a machine can adopt a persisted state without replaying history', () => {
  const machine = counter(fakeClock(), { state: 'running' });
  assert.equal(machine.state, 'running');
  assert.equal(machine.transitions, 0);
  assert.equal(machine.send('FINISH').ok, true);
  machine.destroy();
});

test('the DOM mirror publishes state, finality and busy in one write path', () => {
  const machine = counter();
  const element = { attrs: {}, textContent: '', setAttribute(key, value) { this.attrs[key] = String(value); }, removeAttribute(key) { delete this.attrs[key]; } };
  const off = machines.mirror(machine, element, { busy: ['running'], title: snapshot => 'Counter is ' + snapshot.state });
  assert.equal(element.attrs['data-state'], 'idle');
  assert.equal(element.attrs['aria-busy'], 'false');
  machine.send('START');
  assert.equal(element.attrs['data-state'], 'running');
  assert.equal(element.attrs['aria-busy'], 'true');
  assert.equal(element.attrs.title, 'Counter is running');
  machine.send('FINISH');
  assert.equal(element.attrs['data-final'], 'true');
  off();
  assert.equal(element.attrs['data-state'], undefined);
  machine.destroy();
});

test('the registry exposes stable snapshots and a bounded event log', () => {
  const machine = counter();
  machine.send('START');
  const row = machines.list().find(item => item.id === machine.id);
  assert.ok(row);
  assert.equal(row.state, 'running');
  assert.equal(typeof row.context.count, 'number');
  assert.ok(machines.report().events.length >= 1);
  machine.destroy();
});

test('youtube.embed bounds retries, keeps context across successful retries and resets cleanly', () => {
  const clock = fakeClock();
  let machine = machines.create({ ...catalog.machines.youtubeEmbed, id: 'test.youtube.' + Math.random().toString(36).slice(2), clock });
  machine.send('RETRY', { code: 150, reason: 'owner-blocked', frame: 'frame-1', slot: 0, id: 'abc' });
  assert.equal(machine.state, 'retrying');
  assert.equal(machine.context.attempts, 1);
  assert.equal(clock.pending(), 1);
  clock.tick(800);
  assert.equal(machine.state, 'embed');
  machine.send('RETRY', { code: 5, reason: 'youtube-error', frame: 'frame-2', slot: 0, id: 'abc' });
  clock.tick(2000);
  assert.equal(machine.state, 'embed');
  assert.equal(machine.context.attempts, 2);
  assert.equal(machine.send('RETRY', { code: 5 }).ok, true);
  machine.send('BLOCK', { code: 5, reason: 'youtube-error', frame: 'frame-3' });
  assert.equal(machine.state, 'blocked');
  assert.equal(machine.final, true);
  assert.equal(machine.send('RESET').state, 'embed');
  assert.equal(machine.context.attempts, 0);
  machine.destroy();
});

test('transcription.job keeps complete terminal and pause/cancel recoverable', () => {
  const machine = machines.create({ ...catalog.machines.transcriptionJob, id: 'test.transcription.' + Math.random().toString(36).slice(2) });
  assert.equal(machine.send('BEGIN').state, 'preparing');
  assert.equal(machine.send('TRANSCRIBE').state, 'transcribing');
  assert.equal(machine.send('COMPLETE').state, 'complete');
  assert.equal(machine.send('RESUME').ok, false);
  assert.equal(machine.state, 'complete');
  machine.destroy();
  const paused = machines.create({ ...catalog.machines.transcriptionJob, id: 'test.transcription.' + Math.random().toString(36).slice(2) });
  paused.send('BEGIN'); paused.send('PAUSE');
  assert.equal(paused.state, 'paused');
  assert.equal(paused.send('RESUME').state, 'queued');
  paused.send('BEGIN'); paused.send('CANCEL');
  assert.equal(paused.state, 'canceled');
  assert.equal(paused.send('RECOVER').state, 'queued');
  paused.destroy();
});

test('the catalog inventory is complete, unique and honest about explicit machines', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '../..');
  const ids = new Set();
  for (const row of catalog.inventory) {
    assert.ok(row.id && row.label && row.area && row.risk && row.status && row.owner && row.note, 'incomplete inventory row: ' + JSON.stringify(row));
    assert.equal(ids.has(row.id), false, 'duplicate inventory id: ' + row.id);
    ids.add(row.id);
    assert.ok(['critical', 'high', 'medium', 'low'].includes(row.risk), 'bad risk: ' + row.id);
    assert.ok(['explicit', 'implicit'].includes(row.status), 'bad status: ' + row.id);
    const file = row.owner.replace(/:\d+$/, '');
    assert.ok(fs.existsSync(path.join(root, file)), 'inventory owner no longer exists: ' + row.id + ' -> ' + file);
  }
  for (const id of ['youtube.embed', 'transcription.job']) {
    const row = catalog.find(id);
    assert.equal(row.status, 'explicit', id + ' must be explicit once adopted');
    assert.ok(catalog.machines[id === 'youtube.embed' ? 'youtubeEmbed' : 'transcriptionJob']);
  }
  assert.equal(catalog.normalizeTranscriptionState('done'), 'complete');
  assert.equal(catalog.normalizeTranscriptionState('error'), 'failed');
  assert.equal(catalog.normalizeTranscriptionState('cancelled'), 'canceled');
  assert.equal(catalog.normalizeTranscriptionState('unknown-state'), 'paused');
});
