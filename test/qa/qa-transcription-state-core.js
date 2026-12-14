'use strict';
// The transcription service persists job.state strings for older UI code, but
// every write now goes through transcription.job. These checks cover the
// public methods that used to be able to overwrite a paused or complete job.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TranscriptionService } = require('../../main-modules/transcription');

function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-transcription-state-'));
  const file = path.join(root, 'audio.mp4');
  fs.writeFileSync(file, 'not real media');
  const service = new TranscriptionService({
    root,
    toolsDir: root,
    resolveTarget: value => value,
    chunkSeconds: 1,
    tools: { ensure: async () => ({ cli: '', model: '' }), info: async () => ({ ready: true }) },
    cloud: async () => ({ segments: [], language: 'en' }),
    translator: async segments => segments,
    concurrency: 1
  });
  service.ready = service.ready.then(() => {});
  service.persist = async () => {};
  service.pump = () => {};
  service.inspect = async () => ({
    file,
    name: 'audio.mp4',
    duration: 20,
    audio: [{ index: 0 }],
    fingerprint: 'fingerprint',
    size: 15,
    mtime: 1,
    key: 'source-key'
  });
  return {
    service,
    cleanup() { try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) {} }
  };
}

test('start creates a queued job and pause/resume move it through the declared states', async () => {
  const h = harness();
  try {
    await h.service.ready;
    const started = await h.service.start({ target: 'audio.mp4', engine: 'offline' }, null);
    assert.equal(started.job.state, 'queued');
    assert.equal(h.service.machines().length, 0, 'a machine is created on the first transition, not on every list call');
    await h.service.stop(started.job.id);
    assert.equal(h.service.jobs[0].state, 'paused');
    const paused = h.service.machines().find(row => row.state === 'paused');
    assert.ok(paused, 'pause is recorded by the machine');
    await h.service.resume(started.job.id);
    assert.equal(h.service.jobs[0].state, 'queued');
    assert.equal(h.service.machines()[0].state, 'queued');
  } finally { h.cleanup(); }
});

test('complete is terminal; an illegal transition leaves the persisted state untouched', async () => {
  const h = harness();
  try {
    await h.service.ready;
    const started = await h.service.start({ target: 'audio.mp4', engine: 'offline' }, null);
    const job = h.service.jobs[0];
    assert.equal(h.service.transition(job, 'COMPLETE'), false, 'queued -> complete is not a legal shortcut');
    assert.equal(job.state, 'queued');
    assert.equal(h.service.transition(job, 'BEGIN', { phase: 'Preparing audio' }), true);
    assert.equal(job.state, 'preparing');
    assert.equal(h.service.transition(job, 'TRANSCRIBE', { phase: 'Transcribing' }), true);
    assert.equal(h.service.transition(job, 'COMPLETE', { phase: 'Transcript ready', progress: 100 }), true);
    assert.equal(job.state, 'complete');
    assert.equal(job.progress, 100);
    assert.equal(h.service.transition(job, 'RESUME'), false);
    assert.equal(job.state, 'complete');
    assert.equal(h.service.machines()[0].final, true);
    assert.ok(started.job.id);
  } finally { h.cleanup(); }
});

test('cancel stays resumable, matching the existing Cancel label in the dialog', async () => {
  const h = harness();
  try {
    await h.service.ready;
    const started = await h.service.start({ target: 'audio.mp4', engine: 'offline' }, null);
    const job = h.service.jobs[0];
    h.service.transition(job, 'BEGIN');
    await h.service.stop(started.job.id, 'canceled');
    assert.equal(job.state, 'canceled');
    assert.equal(h.service.transition(job, 'RESUME'), true);
    assert.equal(job.state, 'queued');
  } finally { h.cleanup(); }
});

test('an adopted persisted job starts at its persisted state without replaying old work', async () => {
  const h = harness();
  try {
    await h.service.ready;
    const job = { id: 'persistedjob', state: 'paused', engine: 'offline', phase: 'Paused', createdAt: 1, updatedAt: 1 };
    h.service.jobs.push(job);
    const machine = h.service.jobMachine(job);
    assert.equal(machine.state, 'paused');
    assert.equal(machine.transitions, 0);
    assert.equal(h.service.transition(job, 'RESUME'), true);
    assert.equal(job.state, 'queued');
    machine.destroy();
  } finally { h.cleanup(); }
});
