'use strict';
// AI queue memory: two Settings switches — record deliberate queue removals,
// and decide whether queueing acts on that list. Runs against the source app
// with a local mock OpenAI-compatible endpoint so prompts can be inspected and
// replies are deterministic. Silent by default.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/ai-queue-memory');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const MEM_KEY = 'deck_ai_queue_removed_v1';
const vid = id => 'https://www.youtube.com/watch?v=' + id;

function startMock() {
  const state = { requests: [], filterReply: '{"keep":[],"why":"same kind as a removed video"}' };
  const server = http.createServer((req, res) => {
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
      const system = String(((body && body.messages) || [])[0] && body.messages[0].content || '');
      let reply = '{"keep":[0],"why":"mock"}';
      if (/pick what plays next/i.test(system)) reply = '{"picks":[0],"why":"mock pick"}';
      else if (/uploads/i.test(system)) reply = state.filterReply;
      res.end(JSON.stringify({
        id: 'mock-chat', object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      }));
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, state, port: server.address().port })));
}

const filterPrompts = state => state.requests
  .filter(r => r.method === 'POST' && Array.isArray(r.body && r.body.messages) && /uploads/i.test(String(r.body.messages[0].content || '')))
  .map(r => ({ system: String(r.body.messages[0].content || ''), user: String((r.body.messages[1] || {}).content || '') }));
const pickPrompts = state => state.requests
  .filter(r => r.method === 'POST' && Array.isArray(r.body && r.body.messages) && /pick what plays next/i.test(String(r.body.messages[0].content || '')))
  .map(r => ({ system: String(r.body.messages[0].content || ''), user: String((r.body.messages[1] || {}).content || '') }));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { server, state, port } = await startMock();
  const base = 'http://127.0.0.1:' + port + '/v1';
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const queue = () => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}').items || []; } catch (_) { return []; }
  });
  const memory = () => page.evaluate(() => window.__deck25.aiQueueRemoved());
  const openSettingsAi = async () => {
    await page.evaluate(() => { if (!document.getElementById('settingsModal')?.classList.contains('open')) document.getElementById('settingsBtn').click(); });
    await page.waitForFunction(() => document.getElementById('settingsModal')?.classList.contains('open'));
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const ai = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(s => /^AI\b/.test((s.textContent || '').trim()));
      if (!ai) throw new Error('AI settings section missing');
      window.deckSettingsSelect(ai);
    });
    await page.waitForTimeout(120);
  };
  const saveSettings = async () => {
    await page.evaluate(() => document.getElementById('settingsSave').click());
    await page.waitForFunction(() => { const s = document.getElementById('settingsSave'); return s && !s.disabled; }, null, { timeout: 15000 });
  };
  const removeOne = (id, label, opts = {}) => page.evaluate(({ id, label, opts }) => {
    const u = 'https://www.youtube.com/watch?v=' + id;
    if (opts.channel) window.__deck25.qaVinfoSeed(u, { channel: opts.channel, durSec: opts.durSec || 1200, title: label });
    if (opts.watchAt) window.__deck25.watchLog(u, opts.watchAt, opts.durSec || 1200, label);
    if (opts.done) window.__deck25.watchMarkDone(u, label);
    window.__deck25.queuePush(u, label);
    window.__deck25.queueRender();
    window.__deck25.queueToggle(u, label);
  }, { id, label, opts });
  // A manual removal also blocks the video for smart fill. That is a separate
  // mechanism; drop it when a test needs the AI memory switch to be the only
  // reason a video stays out.
  const allowSmartFill = id => page.evaluate(key => {
    try {
      const list = JSON.parse(localStorage.getItem('deck_smartfill_removed_v1') || '[]');
      localStorage.setItem('deck_smartfill_removed_v1', JSON.stringify(list.filter(k => k !== key)));
    } catch (_) {}
  }, 'yt:' + id);

  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    // Fresh profile state: mock AI endpoint configured, memory empty.
    await page.evaluate(({ base }) => {
      localStorage.setItem('deck_ai_provider', 'custom');
      localStorage.setItem('deck_ai_base', base);
      localStorage.setItem('deck_ai_key', 'test-key');
      localStorage.removeItem('deck_ai_model');
      localStorage.setItem('deck_ai_features', '1');
      localStorage.setItem('deck_ai_f_queuemem', '1');
      localStorage.setItem('deck_ai_f_queuememuse', '1');
      localStorage.setItem('deck_ai_f_queue', '0');
      localStorage.setItem('deck_autoqueue_uploads', '1');
      localStorage.setItem('deck_manual_queue', '0');
      ['deck_ai_queue_removed_v1', 'deck_smartfill_removed_v1', 'deck_watched_v1', 'deck_resume_v1', 'deck_uploads_v1', 'deck_yt_queue_v1'].forEach(k => localStorage.removeItem(k));
    }, { base });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    await check('AI section shows both queue-memory switches checked with their hints', async () => {
      await openSettingsAi();
      const row = page.locator('#setAiQueueMem');
      assert.equal(await row.count(), 1);
      assert.equal(await row.isVisible(), true);
      assert.equal(await row.isChecked(), true);
      assert.match(await page.locator('label[for=setAiQueueMem]').innerText(), /AI remembers library removals/i);
      assert.match(await page.locator('#setAiQueueMemHint').innerText(), /Media library/i);
      const use = page.locator('#setAiQueueMemUse');
      assert.equal(await use.count(), 1);
      assert.equal(await use.isVisible(), true);
      assert.equal(await use.isChecked(), true);
      assert.match(await page.locator('label[for=setAiQueueMemUse]').innerText(), /AI uses remembered removals when auto-adding/i);
      assert.match(await page.locator('#setAiQueueMemUseHint').innerText(), /Smart fill, auto-add and new uploads/i);
      assert.equal(await page.evaluate(() => {
        const ai = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(s => /^AI\b/.test((s.textContent || '').trim()));
        const nodes = [];
        for (let n = ai && ai.nextElementSibling; n && !n.classList.contains('settings-section'); n = n.nextElementSibling) nodes.push(n);
        const has = sel => nodes.some(n => n.querySelector && n.querySelector(sel));
        return has('#setAiQueueMem') && has('#setAiQueueMemUse');
      }), true);
      await page.locator('#setAiQueueMem').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, 'settings-ai-queue-memory.png'), animations: 'disabled' });
      await page.evaluate(() => document.getElementById('settingsCancel').click());
      await page.waitForFunction(() => !document.getElementById('settingsModal')?.classList.contains('open'));
    });

    await check('No configured model: a removal records no AI memory', async () => {
      await removeOne('gate0000001', 'Gated removal', { channel: 'Gate Channel' });
      assert.equal((await memory()).length, 0);
      assert.equal(await page.evaluate(u => window.__deck25.queueRemoved(u), vid('gate0000001')), true);
    });

    await page.evaluate(() => localStorage.setItem('deck_ai_model', 'test-model'));

    await check('A partly watched removal is remembered with title, channel and percent', async () => {
      await removeOne('mema0000001', 'Rust Ownership Explained', { channel: 'Ferris Channel', durSec: 1200, watchAt: 120 });
      const list = await memory();
      assert.equal(list.length, 1);
      assert.equal(list[0].u, 'yt:mema0000001');
      assert.match(list[0].t, /Rust Ownership Explained/);
      assert.equal(list[0].c, 'Ferris Channel');
      assert.equal(list[0].w, 10);
    });

    await check('A fully watched removal is not remembered as a rejection', async () => {
      await removeOne('memb0000001', 'Finished Video', { channel: 'Ferris Channel', done: true });
      assert.equal((await memory()).length, 1);
      assert.equal(await page.evaluate(u => window.__deck25.queueRemoved(u), vid('memb0000001')), true);
    });

    await check('Turning the setting off stops new removals from being remembered', async () => {
      await page.evaluate(() => localStorage.setItem('deck_ai_f_queuemem', '0'));
      await removeOne('memc0000001', 'Ignored While Off', { channel: 'Ferris Channel' });
      assert.equal((await memory()).length, 1);
      await page.evaluate(() => localStorage.setItem('deck_ai_f_queuemem', '1'));
    });

    await check('Recording off still applies the remembered list while use is on', async () => {
      await page.evaluate(() => { localStorage.setItem('deck_ai_f_queuemem', '0'); localStorage.setItem('deck_ai_f_queuememuse', '1'); });
      state.filterReply = '{"keep":[0],"why":"memory"}';
      const before = filterPrompts(state).length;
      const result = await page.evaluate(() => window.__deck25.aiUploadFilter('https://www.youtube.com/@ferris', [
        { id: 'sim20000001', title: 'Async From Scratch', url: 'https://www.youtube.com/watch?v=sim20000001' }
      ], { picks: false, memory: true }));
      const prompts = filterPrompts(state);
      assert.equal(prompts.length, before + 1, 'the remembered list is still sent');
      assert.match(prompts[prompts.length - 1].user, /Rust Ownership Explained/);
      assert.equal(result.keep.length, 1);
      await page.evaluate(() => localStorage.setItem('deck_ai_f_queuemem', '1'));
    });

    await check('Undo forgets the remembered removal and restores the item', async () => {
      await page.evaluate(() => {
        window.__deck25.queuePush('https://www.youtube.com/watch?v=mema0000001', 'Rust Ownership Explained');
        window.__deck25.queueRender();
        window.__deck25.queueToggle('https://www.youtube.com/watch?v=mema0000001', 'Rust Ownership Explained');
      });
      assert.equal((await memory()).length, 1);
      const undo = page.locator('.deck-toast.has-act .toast-act', { hasText: 'Undo' }).last();
      await undo.waitFor({ state: 'visible', timeout: 8000 });
      await undo.click();
      await page.waitForFunction(() => window.__deck25.aiQueueRemoved().length === 0);
      const items = await queue();
      assert.equal(items.some(q => q.url === vid('mema0000001')), true);
    });

    await check('The new-upload filter prompt carries remembered removals (memory-only mode)', async () => {
      await removeOne('memd0000001', 'Rust Ownership Explained', { channel: 'Ferris Channel', durSec: 1200, watchAt: 60 });
      assert.equal((await memory()).length, 1);
      state.filterReply = '{"keep":[0],"why":"close to a removed video"}';
      const before = filterPrompts(state).length;
      const result = await page.evaluate(() => window.__deck25.aiUploadFilter('https://www.youtube.com/@ferris', [
        { id: 'sim10000001', title: 'Borrow Checker Deep Dive', url: 'https://www.youtube.com/watch?v=sim10000001' }
      ], { picks: false, memory: true }));
      const prompts = filterPrompts(state);
      assert.equal(prompts.length, before + 1);
      const prompt = prompts[prompts.length - 1];
      assert.match(prompt.system, /Skip only uploads that are the same video as/i);
      assert.doesNotMatch(prompt.system, /given their history/i);
      assert.match(prompt.user, /Removed from the queue before finishing/i);
      assert.match(prompt.user, /Rust Ownership Explained/);
      assert.match(prompt.user, /Ferris Channel/);
      assert.equal(result.keep.length, 1);
      assert.equal(result.why, 'close to a removed video');
    });

    await check('Auto-queue keeps a remembered video out and honours an AI skip', async () => {
      const fav = 'https://www.youtube.com/@ferris';
      await page.evaluate(f => window.__deck25.favAdd(f, 'Ferris Channel'), fav);
      await page.evaluate(ids => ids.forEach(id => window.__deck25.liveProbeSeed('https://www.youtube.com/watch?v=' + id, false)), ['memd0000001', 'fres0000001', 'simi0000001']);
      state.filterReply = '{"keep":[0,1],"why":"kept"}';
      const added = await page.evaluate(f => window.__deck25.autoQueueOnce(f, [
        { id: 'memd0000001', title: 'Rust Ownership Explained', ts: Date.now() },
        { id: 'fres0000001', title: 'Ferris Weekly News', ts: Date.now() }
      ]), fav);
      assert.equal(added, 1);
      let items = await queue();
      assert.equal(items.some(q => q.url === vid('fres0000001')), true);
      assert.equal(items.some(q => q.url === vid('memd0000001')), false);
      state.filterReply = '{"keep":[],"why":"same kind as a removed video"}';
      const skipped = await page.evaluate(f => window.__deck25.autoQueueOnce(f, [
        { id: 'simi0000001', title: 'Borrow Checker Deep Dive', ts: Date.now() }
      ]), fav);
      assert.equal(skipped, 0);
      items = await queue();
      assert.equal(items.some(q => q.url === vid('simi0000001')), false);
      assert.match(await page.evaluate(() => document.getElementById('errorLine').textContent), /AI skipped 1 new upload/i);
      // deckUploadsSave debounces persistence by 1200ms (35-youtube-new-uploads.js);
      // poll until the skipped upload's queued mark is actually stored.
      await page.waitForFunction(f => {
        try { const u = JSON.parse(localStorage.getItem('deck_uploads_v1') || '{}'); return !!(u[f] && u[f].queued && u[f].queued.simi0000001); } catch (_) { return false; }
      }, fav, { timeout: 10000 });
      const uploads = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_uploads_v1') || '{}'));
      assert.equal(!!(uploads[fav] && uploads[fav].queued && uploads[fav].queued.simi0000001), true);
    });

    await check('Use off: a removal is recorded but queueing ignores it', async () => {
      const fav = 'https://www.youtube.com/@ferris';
      await page.evaluate(() => { localStorage.setItem('deck_ai_f_queuemem', '1'); localStorage.setItem('deck_ai_f_queuememuse', '0'); });
      await removeOne('memu0000001', 'Use Switch Test', { channel: 'Ferris Channel', durSec: 1200, watchAt: 60 });
      assert.equal((await memory()).some(v => v.u === 'yt:memu0000001'), true, 'the removal is still recorded');
      // The manual removal's smart-fill block is a separate mechanism; lift it
      // so only the AI memory use switch can keep the video out.
      await allowSmartFill('memu0000001');
      assert.equal(await page.evaluate(u => window.__deck25.queueRemoved(u), vid('memu0000001')), false);
      // Memory-only upload filtering makes no model call when the use switch is off.
      state.filterReply = '{"keep":[],"why":"should not be used"}';
      const beforeFilter = filterPrompts(state).length;
      const filtered = await page.evaluate(() => window.__deck25.aiUploadFilter('https://www.youtube.com/@ferris', [
        { id: 'sim20000002', title: 'Use Switch Upload', url: 'https://www.youtube.com/watch?v=sim20000002' }
      ], { picks: false, memory: true }));
      assert.equal(filterPrompts(state).length, beforeFilter, 'no memory-only filter call while use is off');
      assert.equal(filtered.keep.length, 1);
      // Queue picks must not carry the removed list either.
      const beforePick = pickPrompts(state).length;
      await page.evaluate(() => window.__deck25.aiPickQueue([
        { url: 'https://www.youtube.com/watch?v=sim20000003', title: 'Candidate A', channel: 'Ferris Channel' }
      ], 1));
      const picks = pickPrompts(state);
      assert.equal(picks.length, beforePick + 1);
      assert.doesNotMatch(picks[picks.length - 1].user, /Removed from the queue before finishing/i);
      // And automatic queueing adds the remembered video instead of skipping it.
      const added = await page.evaluate(f => window.__deck25.autoQueueOnce(f, [
        { id: 'memu0000001', title: 'Use Switch Test', ts: Date.now() }
      ]), fav);
      assert.equal(added, 1, 'the remembered video is queued while use is off');
      assert.equal((await queue()).some(q => q.url === vid('memu0000001')), true);
    });

    await check('Use on applies the list even while recording is off', async () => {
      const fav = 'https://www.youtube.com/@ferris';
      await page.evaluate(() => { localStorage.setItem('deck_ai_f_queuemem', '1'); localStorage.setItem('deck_ai_f_queuememuse', '1'); });
      await removeOne('memv0000001', 'Async Rust Patterns', { channel: 'Ferris Channel', durSec: 1200, watchAt: 45 });
      await allowSmartFill('memv0000001');
      await page.evaluate(() => localStorage.setItem('deck_ai_f_queuemem', '0'));
      const before = filterPrompts(state).length;
      await page.evaluate(() => window.__deck25.aiUploadFilter('https://www.youtube.com/@ferris', [
        { id: 'sim20000004', title: 'Async Patterns Upload', url: 'https://www.youtube.com/watch?v=sim20000004' }
      ], { picks: false, memory: true }));
      const prompts = filterPrompts(state);
      assert.equal(prompts.length, before + 1, 'the list is applied while recording is off');
      assert.match(prompts[prompts.length - 1].user, /Async Rust Patterns/);
      const added = await page.evaluate(f => window.__deck25.autoQueueOnce(f, [
        { id: 'memv0000001', title: 'Async Rust Patterns', ts: Date.now() }
      ]), fav);
      assert.equal(added, 0, 'a remembered video is kept out while use is on');
      assert.equal((await queue()).some(q => q.url === vid('memv0000001')), false);
      await page.evaluate(() => localStorage.setItem('deck_ai_f_queuemem', '1'));
    });
    await check('Clearing a short queue does not teach the model to reject it', async () => {
      await page.evaluate(() => {
        ['clear000001', 'clear000002', 'clear000003'].forEach((id, i) => window.__deck25.queuePush('https://www.youtube.com/watch?v=' + id, 'Clear test ' + (i + 1)));
        window.__deck25.queueRender();
        document.getElementById('queueClearBtn').click();
      });
      assert.equal((await queue()).length, 0);
      assert.equal((await memory()).length, 3);
      assert.equal((await memory()).some(v => v.u === 'yt:memd0000001'), true);
    });

    await check('Settings Save persists both toggles and the hint shows the remembered count', async () => {
      await openSettingsAi();
      assert.match(await page.locator('#setAiQueueMemHint').innerText(), /3 remembered removals/i);
      assert.equal(await page.locator('#setAiQueueMemUse').isChecked(), true);
      await page.locator('#setAiQueueMem').uncheck();
      await page.locator('#setAiQueueMemUse').uncheck();
      await saveSettings();
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_ai_f_queuemem')), '0');
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_ai_f_queuememuse')), '0');
      await openSettingsAi();
      assert.equal(await page.locator('#setAiQueueMem').isChecked(), false);
      assert.equal(await page.locator('#setAiQueueMemUse').isChecked(), false);
      assert.match(await page.locator('#setAiQueueMemHint').innerText(), /not applied/i);
      assert.match(await page.locator('#setAiQueueMemUseHint').innerText(), /not applied/i);
      await page.locator('#setAiQueueMem').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(OUT, 'settings-ai-queue-memory-saved-off.png'), animations: 'disabled' });
      await page.locator('#setAiQueueMem').check();
      await page.locator('#setAiQueueMemUse').check();
      await saveSettings();
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_ai_f_queuemem')), '1');
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_ai_f_queuememuse')), '1');
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_ai_model')), 'test-model');
    });

    await check('Manage lists remembered removals and forgets one by hand', async () => {
      await removeOne('meme0000001', 'Borrow Checker Deep Dive', { channel: 'Ferris Channel', durSec: 1200, watchAt: 90 });
      await removeOne('memf0000001', 'Async Runtimes Compared', { channel: 'Tokio Talks', durSec: 900, watchAt: 300 });
      assert.equal((await memory()).length, 5);
      await openSettingsAi();
      const btn = page.locator('#setAiQueueMemManage');
      assert.equal(await btn.isVisible(), true);
      assert.match(await btn.innerText(), /Manage 5…/);
      await btn.click();
      const modal = page.locator('#aiQueueMemModal');
      await modal.waitFor({ state: 'visible' });
      assert.match(await modal.locator('h2').innerText(), /Remembered library removals/i);
      const rows = modal.locator('.nch-row');
      const before = await rows.count();
      assert.equal(before, 5);
      assert.match(await rows.first().innerText(), /% watched/);
      assert.match(await rows.first().innerText(), /Tokio Talks/);
      await page.screenshot({ path: path.join(OUT, 'queue-memory-manage.png'), animations: 'disabled' });
      await modal.locator('[data-forget="yt:memf0000001"]').click();
      await page.waitForFunction(() => !window.__deck25.aiQueueRemoved().some(v => v.u === 'yt:memf0000001'));
      assert.equal(await rows.count(), 4);
      assert.match(await page.locator('#setAiQueueMemHint').innerText(), /4 remembered removals/i);
      assert.equal((await memory()).some(v => v.u === 'yt:memf0000001'), false, 'a forgotten video is allowed again');
      assert.equal((await memory()).length, 4);
      await page.screenshot({ path: path.join(OUT, 'queue-memory-manage-after-one.png'), animations: 'disabled' });
      await modal.locator('[data-done]').click();
      await page.waitForFunction(() => !document.getElementById('aiQueueMemModal'));
      await page.evaluate(() => document.getElementById('settingsCancel').click());
      await page.waitForFunction(() => !document.getElementById('settingsModal')?.classList.contains('open'));
    });

    await check('Forget all clears every remembered removal and the hint', async () => {
      await openSettingsAi();
      await page.locator('#setAiQueueMemManage').click();
      const modal = page.locator('#aiQueueMemModal');
      await modal.waitFor({ state: 'visible' });
      assert.equal(await modal.locator('.nch-row').count(), 4);
      await modal.locator('[data-forget-all]').click();
      await page.waitForFunction(() => window.__deck25.aiQueueRemoved().length === 0);
      assert.match(await modal.locator('.ms-empty').innerText(), /Nothing remembered/i);
      assert.match(await page.locator('#setAiQueueMemHint').innerText(), /Videos you take out of the Media library/i);
      assert.equal(await page.locator('#setAiQueueMemManage').isVisible(), false);
      assert.equal(await page.evaluate(() => localStorage.getItem('deck_ai_queue_removed_v1')), '[]');
      await modal.locator('[data-done]').click();
      await page.waitForFunction(() => !document.getElementById('aiQueueMemModal'));
      await page.evaluate(() => document.getElementById('settingsCancel').click());
      await page.waitForFunction(() => !document.getElementById('settingsModal')?.classList.contains('open'));
    });

    await check('No page errors', async () => { assert.deepEqual(errors, []); });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: checks.length, checks, errors, filterPrompts: filterPrompts(state).length }, null, 2));
    console.log('AI queue memory QA passed ' + checks.length + ' checks.');
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors, memory: await memory().catch(() => null) }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => app.isQuitting = true).catch(() => {});
    await app.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
