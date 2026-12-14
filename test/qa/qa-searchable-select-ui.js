'use strict';
// Searchable dropdowns: a long list gets a search field in front of it, the
// filter narrows the native options, and a short list keeps its plain look.
// Runs against the source app with a local mock OpenRouter-compatible model
// list. Silent by default.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/searchable-select');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MODELS = [];
for (let i = 0; i < 60; i++) MODELS.push({ id: 'vendor/model-' + String(i).padStart(2, '0'), name: 'Model ' + i });
MODELS.push({ id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5' });

function startMock() {
  const state = { requests: [] };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      state.requests.push({ method: req.method, url: req.url });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') { res.end(JSON.stringify({ data: MODELS })); return; }
      res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }));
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
  // What the user can actually pick right now: options the filter left visible.
  const visibleModels = () => page.evaluate(() => Array.from(document.getElementById('aiModel').options).filter(o => !o.hidden).map(o => o.value));
  const searchField = (id) => page.evaluate(sel => {
    const node = document.getElementById(sel);
    const wrap = node?.previousElementSibling;
    if (!wrap || !wrap.classList.contains('deck-select-search-wrap')) return null;
    const input = wrap.querySelector('.deck-select-search');
    const count = wrap.querySelector('.deck-select-search-count');
    return { hidden: wrap.hidden, placeholder: input?.value === undefined ? null : input.placeholder, count: count?.textContent || '', label: input?.getAttribute('aria-label') || '' };
  }, id);

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(({ base }) => {
      localStorage.setItem('deck_ai_provider', 'openrouter');
      localStorage.setItem('deck_ai_base', base);
      localStorage.setItem('deck_ai_key', 'test-key');
      localStorage.removeItem('deck_ai_model');
    }, { base });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    await check('A long model list gets a search field', async () => {
      await openSettingsAi();
      await page.waitForTimeout(1200);
      await page.evaluate(() => window.__deck25.aiModelsRefresh());
      await page.waitForFunction(() => document.getElementById('aiModel').options.length > 10, null, { timeout: 30000 });
      const field = await searchField('aiModel');
      assert.ok(field, 'the model list has no search field');
      assert.equal(field.hidden, false, 'the search field is hidden for a long list');
      assert.match(field.placeholder, /search models/i);
      assert.ok((await visibleModels()).length > 10, 'the model list did not load');
    });

    await check('Typing narrows the options and the chosen one stays', async () => {
      await page.evaluate(() => {
        const node = document.getElementById('aiModel');
        const input = node.previousElementSibling.querySelector('.deck-select-search');
        input.value = 'claude';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForTimeout(150);
      const visible = await visibleModels();
      assert.deepEqual(visible, ['anthropic/claude-sonnet-4.5']);
      const field = await searchField('aiModel');
      assert.match(field.count, /1 of 61/);
      assert.match(field.label, /1 of 61/);
    });

    await check('A search with no match says so and keeps the current choice', async () => {
      const before = await page.evaluate(() => document.getElementById('aiModel').value);
      await page.evaluate(() => {
        const node = document.getElementById('aiModel');
        const input = node.previousElementSibling.querySelector('.deck-select-search');
        input.value = 'zzz-nothing';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForTimeout(150);
      const field = await searchField('aiModel');
      assert.match(field.count, /No match/);
      assert.equal(await page.evaluate(() => document.getElementById('aiModel').value), before, 'the chosen model changed');
    });

    await check('Escape clears the filter and restores every option', async () => {
      await page.evaluate(() => {
        const node = document.getElementById('aiModel');
        const input = node.previousElementSibling.querySelector('.deck-select-search');
        input.focus();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => document.getElementById('aiModel').previousElementSibling.querySelector('.deck-select-search').value), '');
      assert.equal((await visibleModels()).length, 61);
    });

    await check('Enter takes the first option the filter left', async () => {
      await page.evaluate(() => {
        const node = document.getElementById('aiModel');
        const input = node.previousElementSibling.querySelector('.deck-select-search');
        input.value = 'model-0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        const input = document.getElementById('aiModel').previousElementSibling.querySelector('.deck-select-search');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      await page.waitForTimeout(150);
      const value = await page.evaluate(() => document.getElementById('aiModel').value);
      assert.ok(/model-0/.test(value), 'the pick was not applied: ' + value);
    });

    await check('The provider list has a search field too', async () => {
      const field = await searchField('aiProvider');
      assert.ok(field, 'the provider list has no search field');
      assert.equal(field.hidden, false);
      const shown = await page.evaluate(() => {
        const node = document.getElementById('aiProvider');
        const input = node.previousElementSibling.querySelector('.deck-select-search');
        input.value = 'openrouter';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return Array.from(node.options).filter(o => !o.hidden).map(o => o.value);
      });
      assert.deepEqual(shown, ['openrouter']);
      await page.evaluate(() => {
        const input = document.getElementById('aiProvider').previousElementSibling.querySelector('.deck-select-search');
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    await check('A short list keeps its plain look', async () => {
      const field = await searchField('aiReason');
      assert.equal(field, null, 'a seven-option list should not grow a search field');
      const hidden = await page.evaluate(() => {
        const node = document.getElementById('aiReason');
        return node.previousElementSibling?.classList.contains('deck-select-search-wrap');
      });
      assert.equal(hidden, false, 'the reasoning effort list has no search field');
    });

    await check('The search field survives a rebuilt list', async () => {
      await page.evaluate(() => {
        const node = document.getElementById('aiModel');
        const input = node.previousElementSibling.querySelector('.deck-select-search');
        input.value = 'model-1';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForTimeout(150);
      await page.evaluate(() => window.__deck25.aiModelsRefresh());
      await page.waitForTimeout(800);
      const visible = await visibleModels();
      const selected = await page.evaluate(() => document.getElementById('aiModel').value);
      assert.ok(visible.length < 61 && visible.length > 0, 'the filter was lost when the list was rebuilt: ' + visible.length);
      // The chosen model stays visible even when the filter misses it.
      assert.ok(visible.every(id => /model-1/.test(id) || id === selected), 'the filter did not survive the rebuild: ' + visible.join(', '));
    });

    await check('The model routing dialog gives its provider list a search field', async () => {
      await page.evaluate(() => {
        const row = Array.from(document.querySelectorAll('#settingsModal .row, #settingsModal .wu-routing-entry')).find(node => /Model routing/.test(node.textContent || ''));
        const button = row?.querySelector('button');
        if (!button) throw new Error('the Model routing button is missing');
        button.click();
      });
      await page.waitForSelector('#wuRoutes', { timeout: 10000 });
      const field = await page.evaluate(() => {
        const select = Array.from(document.querySelectorAll('#wuRoutes select')).find(node => Array.from(node.options).some(option => option.value === 'openrouter'));
        const wrap = select?.previousElementSibling;
        if (!wrap || !wrap.classList.contains('deck-select-search-wrap')) return null;
        return { hidden: wrap.hidden, count: wrap.querySelectorAll('select').length };
      });
      assert.ok(field, 'the routing provider list has no search field');
      assert.equal(field.hidden, false);
      await page.screenshot({ path: path.join(OUT, 'model-routing-search.png'), animations: 'disabled' });
      await page.evaluate(() => document.getElementById('wuRoutes')?.remove());
    });

    await check('The AI usage filters get a search field', async () => {
      await page.evaluate(() => window.__deck25.aiUsageOpen());
      await page.waitForSelector('.aiu-filters', { timeout: 10000 });
      const fields = await page.evaluate(() => Array.from(document.querySelectorAll('.aiu-filters select')).map(select => {
        const wrap = select.previousElementSibling;
        return { name: select.name, hasField: !!wrap && wrap.classList.contains('deck-select-search-wrap') };
      }));
      assert.ok(fields.length >= 4, 'the usage filters are missing');
      assert.ok(fields.filter(f => f.hasField).length >= 2, 'the usage filters have no search fields: ' + JSON.stringify(fields));
      await page.evaluate(() => document.getElementById('fxModal')?.remove());
    });

    await check('No page errors', async () => { assert.deepEqual(errors, []); });

    await openSettingsAi();
    await page.evaluate(() => {
      const node = document.getElementById('aiModel');
      const input = node.previousElementSibling.querySelector('.deck-select-search');
      input.value = 'model-0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(200);
    await page.locator('#aiModel').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, 'settings-ai-searchable-select.png'), animations: 'disabled' });
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors }, null, 2));
    console.log('Searchable select QA passed ' + checks.length + ' checks.');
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
