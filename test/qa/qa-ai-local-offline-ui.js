'use strict';
// A local provider with no server running must say so: the reported symptom was
// the raw undici text "fetch failed" under the Model row, which tells nobody
// that Ollama simply is not running. This runs the source app against a closed
// port, then against a mock server on the same port. Silent by default.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), net = require('node:net'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-local-offline');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));

function closedPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startMock(port) {
  const state = { requests: [] };
  const server = http.createServer((req, res) => {
    state.requests.push({ method: req.method, url: req.url });
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') { res.end(JSON.stringify({ object: 'list', data: [{ id: 'llama3.2', object: 'model' }] })); return; }
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, state }));
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const port = await closedPort();
  const base = 'http://127.0.0.1:' + port + '/v1';
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const status = () => page.evaluate(() => document.getElementById('aiTestStatus')?.textContent || '');
  let mock = null;
  const openSettingsAi = async () => {
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    await page.waitForFunction(() => document.getElementById('settingsModal')?.classList.contains('open'));
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const ai = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(s => /^AI\b/.test((s.textContent || '').trim()));
      if (!ai) throw new Error('AI settings section missing');
      window.deckSettingsSelect(ai);
    });
    await page.waitForTimeout(150);
  };
  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(({ base }) => {
      localStorage.setItem('deck_ai_provider', 'ollama');
      localStorage.setItem('deck_ai_base', base);
      localStorage.removeItem('deck_ai_key');
      localStorage.removeItem('deck_ai_model');
    }, { base });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    await check('A stopped local server is named, not "fetch failed"', async () => {
      await openSettingsAi();
      await page.evaluate(() => window.__deck25.aiModelsRefresh());
      await page.waitForFunction(() => /Models failed/.test(document.getElementById('aiTestStatus')?.textContent || ''), null, { timeout: 30000 });
      const text = await status();
      assert.doesNotMatch(text, /fetch failed/i, 'the raw undici message is still shown: ' + text);
      assert.match(text, new RegExp('127\\.0\\.0\\.1:' + port + ' refused the connection'), 'the endpoint is not named: ' + text);
      assert.match(text, /Start Ollama, then Refresh models\./, 'no action for the local provider: ' + text);
      await page.screenshot({ path: path.join(OUT, 'ollama-offline.png'), fullPage: false });
    });

    await check('The Test button reports the same cause and action', async () => {
      // The list failed, so pick a model by hand: the Test path needs one.
      await page.evaluate(() => { const s = document.getElementById('aiModel'); const o = document.createElement('option'); o.value = 'llama3.2'; o.textContent = 'llama3.2'; s.appendChild(o); s.value = 'llama3.2'; });
      await page.evaluate(() => document.getElementById('aiTest').click());
      await page.waitForFunction(() => /Test failed/.test(document.getElementById('aiTestStatus')?.textContent || ''), null, { timeout: 30000 });
      const text = await status();
      assert.doesNotMatch(text, /fetch failed/i, 'the raw undici message is still shown: ' + text);
      assert.match(text, new RegExp('127\\.0\\.0\\.1:' + port + ' refused the connection'));
      assert.match(text, /Start Ollama and retry\./, 'no action in the test result: ' + text);
    });

    await check('Starting the server makes the same endpoint load models', async () => {
      mock = await startMock(port);
      await page.evaluate(() => window.__deck25.aiModelsRefresh());
      await page.waitForFunction(() => Array.from(document.getElementById('aiModel').options).some(o => o.value === 'llama3.2'), null, { timeout: 30000 });
      const text = await status();
      assert.match(text, /1 model\. Pick one, then Save\./, 'the loaded list is not reported: ' + text);
      assert.equal(await page.evaluate(() => document.getElementById('aiModel').value), 'llama3.2');
      assert.ok(mock.state.requests.some(r => r.method === 'GET' && /\/models$/.test(r.url)), 'the app never asked for /models');
      await page.screenshot({ path: path.join(OUT, 'ollama-online.png'), fullPage: false });
    });

    assert.deepEqual(errors, [], 'page errors: ' + errors.join('\n'));
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ checks, port, base, requests: mock && mock.state.requests, errors }, null, 2));
    console.log('ALL PASS ' + checks.length);
  } catch (error) {
    fs.mkdirSync(OUT, { recursive: true });
    try { await page.screenshot({ path: path.join(OUT, 'failure.png'), fullPage: false }); } catch (_) {}
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ checks, error: String(error && error.stack || error), status: await status().catch(() => ''), errors }, null, 2));
    console.error('FAIL ' + (error && error.message || error));
    process.exitCode = 1;
  } finally {
    if (mock) mock.server.close();
    await app.close();
  }
})();