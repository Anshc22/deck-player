'use strict';
// Regression for queue/list AI sorting. The provider accepted a text-only
// connection test but rejected "Topic organization" with HTTP 400 because the
// classifier attached up to six artwork images to a six-item batch. Bulk
// classification must stay text-first and use small batches.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-sort');
const PROFILE = path.join(OUT, 'profile');
fs.mkdirSync(OUT, { recursive: true });

function startMock() {
  const state = { requests: [], imageRequests: 0, maxItems: 0, rejectBatches: false };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw || '{}'); } catch (_) {}
      state.requests.push(body);
      const text = JSON.stringify(body || {});
      const hasImages = /"type":"(?:image_url|input_image)"/.test(text);
      if (hasImages) {
        state.imageRequests++;
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: 'image input is not supported for this model' } }));
        return;
      }
      let items = 0;
      try {
        const user = String((((body || {}).messages || []).find(m => m.role === 'user') || {}).content || '');
        const at = user.lastIndexOf('Items: ');
        if (at >= 0) items = (JSON.parse(user.slice(at + 7)) || []).length;
        const input = JSON.stringify((body || {}).input || '');
        const at2 = input.lastIndexOf('Items: ');
        if (!items && at2 >= 0) items = (JSON.parse(input.slice(at2 + 7).replace(/\\"/g, '"')) || []).length;
      } catch (_) {}
      state.maxItems = Math.max(state.maxItems, items);
      if (state.rejectBatches && items > 1) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: 'batch too large for this model' } }));
        return;
      }
      const row = n => ({ category: 'Test Topic', path: ['Test Topic'], summary: 'mock', confidence: 'high', format: 'Videos' });
      const reply = JSON.stringify({ 0: row(), 1: row(), 2: row() });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        id: 'mock-sort', object: 'chat.completion', status: 'completed',
        choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
        output: [{ type: 'message', content: [{ type: 'output_text', text: reply }] }],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }
      }));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, state, port: server.address().port })));
}

(async () => {
  const mock = await startMock();
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    const result = await page.evaluate(async ({ port }) => {
      window.DeckStartup.all();
      localStorage.setItem('deck_ai_key', 'local');
      localStorage.setItem('deck_ai_model', 'test-sort-model');
      localStorage.setItem('deck_ai_base', 'http://127.0.0.1:' + port + '/v1');
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const entries = Array.from({ length: 6 }, (_, i) => ({
        mediaKey: 'local:sort-test-' + i,
        url: 'file:///C:/fake/sort-test-' + i + '.mp4',
        title: 'Sort test ' + i,
        name: 'Local',
        plat: 'local',
        platform: 'local',
        type: 'video',
        thumb: png
      }));
      const out = await window.__deck25.aiClassify(entries, { detail: false });
      return { out, categories: window.__deck25.aiCategories() };
    }, { port: mock.port });
    assert.equal(errors.length, 0);
    assert.equal(mock.state.imageRequests, 0, 'bulk classification must not send artwork');
    assert.ok(mock.state.requests.length >= 2, 'six items should be split into small batches');
    assert.ok(mock.state.maxItems <= 3, 'batch size must stay at three items or fewer');
    assert.equal(result.out.error, '', 'classifier must recover instead of reporting AI unavailable');
    assert.equal(result.out.changed, true);
    assert.ok(result.categories.includes('Test Topic'), 'mock categories must be stored');
    const firstRequests = mock.state.requests.length;
    mock.state.rejectBatches = true;
    const second = await page.evaluate(async () => {
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const entries = Array.from({ length: 6 }, (_, i) => ({
        mediaKey: 'local:sort-retry-' + i,
        url: 'file:///C:/fake/sort-retry-' + i + '.mp4',
        title: 'Retry test ' + i,
        name: 'Local',
        plat: 'local',
        platform: 'local',
        type: 'video',
        thumb: png
      }));
      return window.__deck25.aiClassify(entries, { detail: false });
    });
    assert.equal(second.error, '', 'a batch rejection must recover through single-item retries');
    assert.equal(second.changed, true);
    assert.equal(mock.state.imageRequests, 0, 'no phase may send artwork');
    assert.ok(mock.state.requests.length > firstRequests + 2, 'the classifier retried items individually');
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
      passed: 6, requests: mock.state.requests.length, imageRequests: mock.state.imageRequests,
      maxItems: mock.state.maxItems, first: result, second, errors
    }, null, 2));
    passed = true;
    console.log('PASS 6 AI sort checks');
  } finally {
    await app.close();
    mock.server.close();
    if (passed) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => {
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
