'use strict';
// OpenRouter through the API keys.
//  - the OpenCode CLI import brings the OpenRouter key across (and skips
//    signed-in sessions that are not API keys),
//  - the provider lists its models and says which efforts a model takes,
//  - a request uses OpenRouter's unified reasoning shape (reasoning.effort).
// Runs against the source app with a local mock OpenRouter-compatible
// endpoint, so no provider account and no real key are needed. Silent.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-openrouter');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));

const MODELS = [
  { id: 'openai/gpt-5.4', name: 'GPT-5.4', reasoning: { supported_efforts: ['xhigh', 'high', 'medium', 'low'], default_effort: 'medium', default_enabled: true } },
  { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5', reasoning: { supported_efforts: ['high', 'medium', 'low'], default_effort: 'high' } },
  { id: 'vendor/plain-model', name: 'Plain Model' }
];
const CLI_FIXTURE = {
  ok: true,
  accounts: [
    { id: 'openrouter', type: 'api', hasKey: true, len: 25 },
    { id: 'opencode-go', type: 'api', hasKey: true, len: 12 },
    { id: 'opencode', type: 'api', hasKey: true, len: 12 },
    { id: 'anthropic', type: 'oauth', hasKey: false, oauth: true }
  ],
  keys: { openrouter: 'sk-or-fixture-openrouter', 'opencode-go': 'oc_fixture_go', opencode: 'oc_fixture_go' }
};

function startMock() {
  const state = { requests: [] };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw || '{}'); } catch (_) { body = null; }
      state.requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') { res.end(JSON.stringify({ data: MODELS })); return; }
      res.end(JSON.stringify({
        id: 'mock-chat', object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: '0.0002' }
      }));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, state, port: server.address().port })));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { server, state, port } = await startMock();
  const base = 'http://127.0.0.1:' + port + '/api/v1';
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const posts = () => state.requests.filter(r => r.method === 'POST' && /chat\/completions/.test(r.url || ''));
  const openSettingsAi = async () => {
    await page.evaluate(() => { if (!document.getElementById('settingsModal')?.classList.contains('open')) document.getElementById('settingsBtn').click(); });
    await page.waitForFunction(() => document.getElementById('settingsModal')?.classList.contains('open'));
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const ai = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(s => /^AI\b/.test((s.textContent || '').trim()));
      if (!ai) throw new Error('AI settings section missing');
      window.deckSettingsSelect(ai);
    });
    await page.waitForTimeout(150);
  };
  const providerOptions = () => page.evaluate(() => Array.from(document.getElementById('aiProvider').options).map(o => ({ value: o.value, text: o.textContent })));
  const draft = () => page.evaluate(() => window.__deck25.aiDraft());
  const vault = () => page.evaluate(async () => { try { const s = await window.deck.getSettings(); return s && s.aiVaultJson ? JSON.parse(s.aiVaultJson) : {}; } catch (_) { return {}; } });

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(({ base }) => {
      localStorage.setItem('deck_ai_provider', 'openrouter');
      localStorage.setItem('deck_ai_base', base);
      localStorage.setItem('deck_ai_key', 'seed-key');
      localStorage.removeItem('deck_ai_model');
      localStorage.removeItem('deck_ai_vault_v1');
    }, { base });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    await check('The provider list offers OpenRouter', async () => {
      await openSettingsAi();
      const options = await providerOptions();
      const hit = options.find(o => o.value === 'openrouter');
      assert.ok(hit, 'OpenRouter is missing from the provider dropdown');
      assert.match(hit.text, /OpenRouter/);
    });

    await check('The CLI import stores the OpenRouter key next to the OpenCode key', async () => {
      const ok = await page.evaluate(payload => window.__deck25.aiImportCliAuth(payload), CLI_FIXTURE);
      assert.equal(ok, true);
      const state = await draft();
      assert.ok(state.keys.includes('openrouter'), 'the OpenRouter key was not stored: ' + JSON.stringify(state.keys));
      assert.ok(state.keys.includes('opencode'), 'the OpenCode key was not stored: ' + JSON.stringify(state.keys));
      assert.ok(!state.keys.includes('anthropic'), 'a signed-in session was imported as an API key');
    });

    await check('The dropdown and the saved-keys row show OpenRouter', async () => {
      const options = await providerOptions();
      const hit = options.find(o => o.value === 'openrouter');
      assert.match(hit.text, /key saved/);
      assert.match(await page.locator('#aiSavedKeys').innerText(), /OpenRouter/);
      assert.match(await page.locator('#aiCliStatus').innerText(), /OpenRouter/);
      assert.match(await page.locator('#aiProviderHint').innerText(), /OpenRouter|model ids/i);
    });

    await check('Both imported keys survive a provider switch', async () => {
      // OpenCode Go is the shown provider with an empty key field, and the CLI
      // offers only the Zen account plus OpenRouter. Leaving OpenCode Go
      // stashes an empty draft, and both imported keys must still be there.
      await page.evaluate(() => {
        window.__deck25.aiProviderSwitch('opencode-go');
        const key = document.getElementById('aiKey');
        key.value = '';
        key.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForTimeout(150);
      const ok = await page.evaluate(payload => window.__deck25.aiImportCliAuth(payload), {
        ok: true,
        accounts: [{ id: 'opencode', type: 'api', hasKey: true }, { id: 'openrouter', type: 'api', hasKey: true }],
        keys: { opencode: 'oc_fixture_zen', openrouter: 'sk-or-fixture-openrouter-2' }
      });
      assert.equal(ok, true);
      const state = await draft();
      assert.ok(state.keys.includes('opencode'), 'the Zen key was lost: ' + JSON.stringify(state.keys));
      assert.ok(state.keys.includes('openrouter'), 'the OpenRouter key was lost: ' + JSON.stringify(state.keys));
      assert.equal(await page.evaluate(() => document.getElementById('aiKey').value), 'oc_fixture_zen');
      // Back to OpenRouter for the remaining checks.
      await page.evaluate(() => window.__deck25.aiProviderSwitch('openrouter'));
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => document.getElementById('aiBase').value), base);
      assert.equal(await page.evaluate(() => document.getElementById('aiKey').value), 'sk-or-fixture-openrouter-2');
    });

    await check('The OpenRouter model list loads and says which efforts a model takes', async () => {
      // The panel also refreshes on its own; let that land, then ask again.
      await page.waitForTimeout(900);
      await page.evaluate(() => window.__deck25.aiModelsRefresh());
      await page.waitForFunction(() => document.getElementById('aiModel').options.length > 1, null, { timeout: 30000 });
      const models = await page.evaluate(() => Array.from(document.getElementById('aiModel').options).map(o => o.value));
      assert.ok(models.includes('openai/gpt-5.4'), 'the model list is missing the mock models: ' + models.join(', '));
      assert.ok(models.includes('anthropic/claude-sonnet-4.5'));
      assert.ok(!models.includes('gpt-4o-mini'), 'a generic fallback model leaked into the list');
      await page.evaluate(() => {
        const sel = document.getElementById('aiModel');
        sel.value = 'anthropic/claude-sonnet-4.5';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(120);
      const hint = await page.locator('#aiReasonHint').innerText();
      assert.match(hint, /high, medium, low/);
    });

    await check('An effort the model does not take is clamped to one it does', async () => {
      const clamped = await page.evaluate(() => ({
        high: window.__deck25.aiReasonClamp('anthropic/claude-sonnet-4.5', 'xhigh'),
        keeps: window.__deck25.aiReasonClamp('openai/gpt-5.4', 'xhigh'),
        unknown: window.__deck25.aiReasonClamp('vendor/plain-model', 'xhigh')
      }));
      assert.equal(clamped.high, 'high');
      assert.equal(clamped.keeps, 'xhigh');
      assert.equal(clamped.unknown, 'xhigh');
    });

    await check('A request uses OpenRouter\'s reasoning shape', async () => {
      await page.evaluate(() => {
        const sel = document.getElementById('aiModel');
        sel.value = 'openai/gpt-5.4';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        const reason = document.getElementById('aiReason');
        reason.value = 'xhigh';
        reason.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitForTimeout(150);
      const before = posts().length;
      const worked = await page.evaluate(() => window.__deck25.aiTestNow());
      assert.equal(worked, true, await page.locator('#aiTestStatus').innerText());
      const sent = posts().slice(before);
      assert.equal(sent.length, 1, 'the test sent ' + sent.length + ' chat requests');
      const body = sent[0].body || {};
      assert.equal(body.model, 'openai/gpt-5.4');
      assert.deepEqual(body.reasoning, { effort: 'xhigh' }, 'OpenRouter expects reasoning.effort, got ' + JSON.stringify(body.reasoning));
      assert.equal(body.reasoning_effort, undefined, 'reasoning_effort is not OpenRouter\'s shape');
      assert.equal(body.temperature, undefined, 'a reasoning model keeps its default temperature');
      assert.match(await page.locator('#aiTestStatus').innerText(), /Works/);
    });

    await check('Saving keeps the OpenRouter key with the provider', async () => {
      await page.evaluate(() => document.getElementById('settingsSave').click());
      await page.waitForFunction(() => { const s = document.getElementById('settingsSave'); return s && !s.disabled; }, null, { timeout: 15000 });
      await page.waitForFunction(async () => { try { const s = await window.deck.getSettings(); return !!(s && s.aiVaultJson && s.aiVaultJson.includes('sk-or-fixture')); } catch (_) { return false; } }, null, { timeout: 15000 });
      const stored = await vault();
      assert.equal(stored.keys.openrouter, 'sk-or-fixture-openrouter-2');
      assert.equal(stored.keys.opencode, 'oc_fixture_zen');
      assert.equal(stored.prov.openrouter.base, base);
      await openSettingsAi();
      await page.locator('#aiProvider').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, 'settings-ai-openrouter.png'), animations: 'disabled' });
    });

    await check('No page errors', async () => { assert.deepEqual(errors, []); });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
      passed: checks.length, checks, errors,
      requests: state.requests.map(r => ({ method: r.method, url: r.url, body: r.body }))
    }, null, 2));
    console.log('AI OpenRouter QA passed ' + checks.length + ' checks.');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors, requests: state.requests }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => app.isQuitting = true).catch(() => {});
    await app.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
