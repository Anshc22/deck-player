'use strict';
// Network health ▸ Download speed: one 1.5 Gbps burst must not flatten the
// 50–250 Mbps band. The filter hides high spikes only (slow dips are symptoms
// and stay), the stats row follows the filtered series, the raw count/peak
// stay visible, and the choice survives closing the window.
require('./lib/silent-electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { checks: assertLog } = require('./lib/assert-checks');
const { launch } = require('./lib/audit-app');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/net-outliers');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  let passed = false;
  try {
    const result = await page.evaluate(async () => {
      window.DeckStartup.all();
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      // 3,486 ordinary samples over 24 h plus one 1.5 Gbps burst, matching the
      // reported range: average ~128 Mbps, median ~124, p95 ~237.
      const now = Date.now(), span = 24 * 3600000, n = 3486;
      const rows = [];
      let seed = 1234567;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const start = now - span + 120000;
      for (let k = 0; k < n; k++) {
        const t = start + Math.round(k * (span - 240000) / n);
        const wave = 120 + 55 * Math.sin(k / 37) + 40 * Math.sin(k / 11) + (rnd() - 0.5) * 30;
        rows.push({ t, bps: Math.max(31e3, Math.round(wave * 1e6)), rtt: 18 + Math.round(rnd() * 20), src: 'probe' });
      }
      rows[Math.floor(n / 2)].bps = 1496e6;
      localStorage.setItem('deck_net_hist_v1', JSON.stringify(rows));
      localStorage.setItem('deck_net_log_v1', '[]');
      localStorage.setItem('deck_net_range', String(span));
      localStorage.setItem('deck_net_outlier_v1', 'all');
      localStorage.removeItem('deck_net_chart_style');

      const statsAll = window.__deck25.netStats(24);
      const modes = {};
      for (const mode of ['all', 'tukey', 'p99', 'p95']) {
        localStorage.setItem('deck_net_outlier_v1', mode);
        modes[mode] = window.__deck25.netSeries(span);
      }
      localStorage.setItem('deck_net_outlier_v1', 'all');

      window.__deck25.netOpen();
      for (let k = 0; k < 60 && !document.getElementById('netModal'); k++) await sleep(100);
      const modal = document.getElementById('netModal');
      const cv = document.getElementById('netSpark');
      const pick = async (value) => {
        const sel = document.getElementById('netOutlier');
        sel.value = value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(140);
        return { yMax: cv._deckChartLayout ? cv._deckChartLayout.yMax : null, agg: document.getElementById('netAgg').textContent, select: sel.value };
      };
      const all = await pick('all');
      const tukey = await pick('tukey');
      const p99 = await pick('p99');
      const p95 = await pick('p95');
      const stored = localStorage.getItem('deck_net_outlier_v1');
      const note = modal.querySelector('.net-out-note');
      const noteTitle = note ? note.title : '';
      const opts = Array.from(document.getElementById('netOutlier').options).map(o => [o.value, o.textContent]);

      // Close and reopen as the user would: choice and filtered chart return.
      document.getElementById('netClose').click();
      for (let k = 0; k < 60 && document.getElementById('netModal'); k++) await sleep(100);
      localStorage.setItem('deck_net_outlier_v1', 'tukey');
      window.__deck25.netOpen();
      for (let k = 0; k < 60 && !document.getElementById('netModal'); k++) await sleep(100);
      await sleep(250);
      const reopened = {
        select: document.getElementById('netOutlier').value,
        yMax: document.getElementById('netSpark')._deckChartLayout ? document.getElementById('netSpark')._deckChartLayout.yMax : null,
        agg: document.getElementById('netAgg').textContent
      };
      return { statsAll, modes, all, tukey, p99, p95, note: note ? note.textContent : '', noteTitle, stored, reopened, opts };
    });

    await page.mouse.move(4, 4);
    await page.waitForTimeout(1200);
    await page.locator('#netModal').screenshot({ path: path.join(OUT, 'network-health-filtered.png'), animations: 'disabled' });
    await page.selectOption('#netOutlier', 'all');
    await page.waitForTimeout(250);
    await page.mouse.move(4, 4);
    await page.waitForTimeout(1200);
    await page.locator('#netModal').screenshot({ path: path.join(OUT, 'network-health-all.png'), animations: 'disabled' });
    await page.selectOption('#netOutlier', 'tukey');
    await page.waitForTimeout(250);
    const afterUi = await page.evaluate(() => ({
      select: document.getElementById('netOutlier').value,
      yMax: document.getElementById('netSpark')._deckChartLayout ? document.getElementById('netSpark')._deckChartLayout.yMax : null,
      stored: localStorage.getItem('deck_net_outlier_v1')
    }));

    assert.equal(errors.length, 0, errors.join('\n'));
    // Raw series is intact; the default filters nothing.
    assert.equal(result.statsAll.n, 3486);
    assert.equal(result.statsAll.rawN, 3486);
    assert.equal(result.statsAll.max, 1496e6);
    assert.equal(result.statsAll.rawMax, 1496e6);
    assert.equal(result.statsAll.hidden, 0);
    assert.equal(result.statsAll.mode, 'all');
    // Every mode is offered, in order, with the default selected.
    assert.deepEqual(result.opts, [
      ['all', 'All samples'],
      ['tukey', 'Hide outliers'],
      ['p99', 'Hide top 1%'],
      ['p95', 'Hide top 5%']
    ]);
    assert.equal(result.all.select, 'all');
    // The spike is what the fence removes; slow dips are untouched.
    for (const mode of ['tukey', 'p99', 'p95']) {
      assert.equal(result.modes[mode].mode, mode);
      assert.ok(result.modes[mode].hidden >= 1, mode + ' must hide the spike');
      assert.ok(result.modes[mode].limit < 1496e6, mode + ' fence must sit below the spike');
      assert.equal(result.modes[mode].plotted, result.modes[mode].total - result.modes[mode].hidden);
    }
    assert.equal(result.modes.tukey.hidden, 1, 'Tukey only trips on the 1.5 Gbps burst');
    assert.ok(result.modes.p99.hidden >= 20 && result.modes.p99.hidden <= 60, 'top 1% ≈ 35 of 3,486');
    assert.ok(result.modes.p95.hidden > result.modes.p99.hidden, 'top 5% hides more than top 1%');
    assert.ok(result.modes.p95.hidden >= 130 && result.modes.p95.hidden <= 220, 'top 5% ≈ 174 of 3,486');
    // Chart y-max now shows the band instead of the spike.
    assert.ok(result.all.yMax >= 1.4e9, 'default chart keeps the 1.5 Gbps spike, got ' + result.all.yMax);
    assert.ok(result.tukey.yMax <= 3.5e8, 'Tukey chart must scale to the band, got ' + result.tukey.yMax);
    assert.ok(result.p99.yMax <= result.tukey.yMax * 1.01, 'p99 is at least as tight as Tukey');
    assert.ok(result.p95.yMax <= result.p99.yMax, 'p95 is the tightest');
    // Stats row follows the same series; raw totals stay visible.
    const maxOf = (agg) => { const m = agg.match(/Maximum(\d+) Mbps/); return m ? +m[1] : null; };
    assert.equal(maxOf(result.all.agg), 1496);
    assert.ok(maxOf(result.tukey.agg) <= 300, 'filtered maximum must be the band, got ' + maxOf(result.tukey.agg));
    assert.match(result.tukey.agg, /1 hidden above/);
    assert.match(result.tukey.agg, /3486 recorded · peak 1496 Mbps/);
    assert.match(result.note, /174 hidden above/);
    assert.match(result.noteTitle, /Raw samples stay in exports/);
    // Choice persists across a close/reopen and keeps filtering.
    assert.equal(result.stored, 'p95');
    assert.equal(result.reopened.select, 'tukey');
    assert.ok(result.reopened.yMax <= 3.5e8, 'reopened chart stays filtered, got ' + result.reopened.yMax);
    assert.match(result.reopened.agg, /hidden above/);
    // The select itself drives the modal, not just the debug hook.
    assert.equal(afterUi.select, 'tukey');
    assert.equal(afterUi.stored, 'tukey');
    assert.ok(afterUi.yMax <= 3.5e8, 'UI selection redraws the filtered chart, got ' + afterUi.yMax);

    // Expanded preset intervals + custom interval UI and persistence.
    const rangeKeys = await page.evaluate(() => Array.from(document.querySelectorAll('#netRange button[data-r]')).map(b => b.textContent));
    for (const k of ['1m', '5m', '15m', '30m', '1h', '3h', '6h', '12h', '24h', '3d', '1w', '15d', '1mo', '3mo', '6mo', '1y']) {
      assert.ok(rangeKeys.includes(k), 'missing preset interval ' + k);
    }
    // Select a newly added preset (3h) and verify active pill + stored ms.
    await page.locator('#netRange button[data-r="' + (3 * 3600000) + '"]').click();
    await page.waitForTimeout(150);
    const after3h = await page.evaluate(() => ({
      stored: +localStorage.getItem('deck_net_range'),
      on3h: document.querySelector('#netRange button[data-r="' + (3 * 3600000) + '"]').classList.contains('on')
    }));
    assert.equal(after3h.stored, 3 * 3600000);
    assert.equal(after3h.on3h, true);

    // Open Custom interval bar, enter 45 minutes, screenshot open bar, apply, and verify persistence across reopen.
    await page.locator('#netCustomBtn').click();
    await page.waitForTimeout(150);
    await page.fill('#netCustomVal', '45');
    await page.selectOption('#netCustomUnit', 'm');
    await page.locator('#netModal').screenshot({ path: path.join(OUT, 'network-health-custom-bar.png'), animations: 'disabled' });
    await page.locator('#netCustomApply').click();
    await page.waitForTimeout(200);
    const afterCustom = await page.evaluate(() => ({
      stored: +localStorage.getItem('deck_net_range'),
      btnText: document.getElementById('netCustomBtn').textContent,
      btnOn: document.getElementById('netCustomBtn').classList.contains('on'),
      barHidden: document.getElementById('netCustomBar').hidden
    }));
    assert.equal(afterCustom.stored, 45 * 60000);
    assert.match(afterCustom.btnText, /45m/);
    assert.equal(afterCustom.btnOn, true);
    assert.equal(afterCustom.barHidden, true);

    // Close and reopen modal: custom 45m interval must persist and stay active.
    await page.locator('#netClose').click();
    await page.waitForTimeout(150);
    await page.evaluate(() => { window.__deck25.netOpen(); });
    await page.waitForSelector('#netModal');
    await page.waitForTimeout(200);
    const reopenedCustom = await page.evaluate(() => ({
      stored: +localStorage.getItem('deck_net_range'),
      btnText: document.getElementById('netCustomBtn').textContent,
      btnOn: document.getElementById('netCustomBtn').classList.contains('on')
    }));
    assert.equal(reopenedCustom.stored, 45 * 60000);
    assert.match(reopenedCustom.btnText, /45m/);
    assert.equal(reopenedCustom.btnOn, true);
    await page.locator('#netModal').screenshot({ path: path.join(OUT, 'network-health-custom-applied.png'), animations: 'disabled' });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ passed: 33, assertLog, ...result, afterUi, after3h, afterCustom, reopenedCustom }, null, 2));
    passed = true;
    console.log('PASS 33 network outlier-filter & custom-interval checks');
  } finally {
    await app.close();
    if (passed) fs.rmSync(PROFILE, { recursive: true, force: true });
  }
})().catch(error => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack }, null, 2));
  console.error(error);
  process.exitCode = 1;
});
