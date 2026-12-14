'use strict';
// AI artwork context: channel bio in the media context + thumbnail images in the
// request, opt-out, and text-only fallback when a model rejects image input.
// Runs silently against a local mock OpenAI-compatible endpoint.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-artwork-context');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');

function startMock() {
  const state = { requests: [], visionFails: 0 };
  const server = http.createServer((req, res) => {
    if (req.url === '/img.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PNG.length });
      res.end(PNG);
      return;
    }
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw || '{}'); } catch (_) { body = null; }
      state.requests.push({ method: req.method, url: req.url, body });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') {
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'test-model', object: 'model' }] }));
        return;
      }
      const msgs = (body && body.messages) || [];
      const hasImages = msgs.some(m => Array.isArray(m.content) && m.content.some(p => p && p.type === 'image_url'));
      if (hasImages && state.visionFails > 0) {
        state.visionFails--;
        res.writeHead(400);
        res.end(JSON.stringify({ error: { message: 'This model does not support image input.' } }));
        return;
      }
      res.end(JSON.stringify({
        id: 'mock-chat', object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: '{"keep":[0],"why":"mock"}' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      }));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, state, port: server.address().port })));
}

const posts = state => state.requests.filter(r => r.method === 'POST');
const contentOf = req => (req.body.messages || [])[1] && req.body.messages[1].content;
const textOf = req => {
  const c = contentOf(req);
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter(p => p && p.type === 'text').map(p => String(p.text || '')).join('\n');
  return '';
};
const imageParts = req => {
  const c = contentOf(req);
  return Array.isArray(c) ? c.filter(p => p && p.type === 'image_url') : [];
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { server, state, port } = await startMock();
  const base = 'http://127.0.0.1:' + port + '/v1';
  const img = 'http://127.0.0.1:' + port + '/img.png';
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.evaluate(({ base }) => {
      localStorage.setItem('deck_ai_provider', 'custom');
      localStorage.setItem('deck_ai_base', base);
      localStorage.setItem('deck_ai_model', 'test-model');
      localStorage.setItem('deck_ai_key', 'test-key');
      localStorage.setItem('deck_ai_features', '1');
      localStorage.setItem('deck_ai_f_queue', '1');
      localStorage.setItem('deck_ai_vision', '1');
      localStorage.removeItem('deck_ai_cache_v1');
    }, { base });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    const seed = (id, label, extra = {}) => page.evaluate(({ id, label, img, extra }) => {
      window.__deck25.qaVinfoSeed('https://www.youtube.com/watch?v=' + id, Object.assign({
        title: label, channel: 'Test Channel', channelDesc: 'A channel about rust and systems programming.', thumb: img
      }, extra));
    }, { id, label, img, extra });

    await seed('art00000001', 'Rust Ownership Explained');
    await seed('art00000002', 'Async Rust Cancellation');

    await check('Media context carries the channel bio', async () => {
      const ctx = await page.evaluate(() => window.__deck25.aiMediaContext({ url: 'https://www.youtube.com/watch?v=art00000001' }));
      assert.match(String(ctx.channelDescription || ''), /rust and systems programming/i);
      assert.equal(ctx.channel, 'Test Channel');
    });

    const filter = () => page.evaluate(({ img }) => window.__deck25.aiUploadFilter('https://www.youtube.com/@test', [
      { id: 'art00000001', title: 'Rust Ownership Explained', url: 'https://www.youtube.com/watch?v=art00000001' },
      { id: 'art00000002', title: 'Async Rust Cancellation', url: 'https://www.youtube.com/watch?v=art00000002' }
    ], { picks: true, memory: false }), { img });

    await check('Upload filter attaches thumbnail images to the request', async () => {
      await filter();
      const req = posts(state).at(-1);
      assert.ok(req, 'no request captured');
      const parts = imageParts(req);
      assert.ok(parts.length >= 1, 'expected image parts');
      assert.ok(parts.every(p => /^data:image\/png;base64,/.test(String(p.image_url && p.image_url.url || ''))), 'image parts must be data URLs');
      assert.match(textOf(req), /channelDescription/i);
      assert.match(textOf(req), /rust and systems programming/i);
    });

    await check('Turning artwork off sends text only', async () => {
      await page.evaluate(() => localStorage.setItem('deck_ai_vision', '0'));
      await filter();
      const req = posts(state).at(-1);
      assert.equal(typeof contentOf(req), 'string');
      assert.equal(imageParts(req).length, 0);
    });

    await check('A model without image input retries text-only', async () => {
      await page.evaluate(() => localStorage.setItem('deck_ai_vision', '1'));
      state.visionFails = 1;
      const before = posts(state).length;
      await filter();
      const batch = posts(state).slice(before);
      assert.equal(batch.length, 2, 'expected an image attempt then a text retry');
      assert.ok(imageParts(batch[0]).length >= 1);
      assert.equal(imageParts(batch[1]).length, 0);
      assert.match(textOf(batch[1]), /channelDescription/i);
    });

    await check('Artwork setting row exists and is checked', async () => {
      await page.evaluate(() => document.getElementById('settingsBtn').click());
      await page.waitForFunction(() => document.getElementById('settingsModal')?.classList.contains('open'));
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        const ai = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(s => /^AI\b/.test((s.textContent || '').trim()));
        if (!ai) throw new Error('AI section missing');
        window.deckSettingsSelect(ai);
      });
      await page.waitForTimeout(120);
      const row = page.locator('#setAiVision');
      assert.equal(await row.count(), 1);
      assert.equal(await row.isVisible(), true);
      assert.equal(await row.isChecked(), true);
      assert.match(await page.locator('label[for=setAiVision]').innerText(), /artwork/i);
      await page.locator('#setAiVision').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, 'settings-ai-artwork.png'), animations: 'disabled' });
      await page.evaluate(() => document.getElementById('settingsCancel').click());
      await page.waitForFunction(() => !document.getElementById('settingsModal')?.classList.contains('open'));
    });

    await check('No page errors', async () => {
      assert.deepEqual(errors, []);
    });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, requests: state.requests.length, errors }, null, 2));
    console.log('AI artwork context QA passed ' + checks.length + ' checks.');
  } finally {
    await app.close().catch(() => {});
    await new Promise(resolve => server.close(resolve));
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
