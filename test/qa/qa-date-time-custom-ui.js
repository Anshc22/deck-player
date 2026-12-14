'use strict';
// Date & time: the two format fields take any pattern (presets stay in the
// datalist), the verbose token glossary is gone and the section copy is short.
// Silent by default.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/date-time-custom');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  const openSection = async () => {
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    await page.waitForFunction(() => document.getElementById('settingsModal')?.classList.contains('open'));
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const sec = Array.from(document.querySelectorAll('#settingsModal .settings-section')).find(s => /^Date & time$/i.test((s.textContent || '').trim()));
      if (!sec) throw new Error('Date & time section missing');
      window.deckSettingsSelect(sec);
    });
    await page.waitForTimeout(150);
  };
  const setField = async (id, value) => {
    await page.evaluate(({ id, value }) => {
      const node = document.getElementById(id);
      node.focus();
      node.value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
      node.dispatchEvent(new Event('change', { bubbles: true }));
    }, { id, value });
    await page.waitForTimeout(250);
  };
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('deck_date_time_v1') || '{}'));
  const text = (sel) => page.evaluate(s => document.querySelector(s)?.textContent || '', sel);
  const shoot = async (name) => {
    await page.evaluate(() => {
      document.dispatchEvent(new Event('deck-hide-tooltip'));
      document.querySelectorAll('.deck-float-tip.show').forEach(node => node.classList.remove('show'));
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    });
    await page.mouse.move(1360, 935);
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  };
  try {
    await page.setViewportSize({ width: 1400, height: 950 });
    await page.reload();
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 60000 });

    await check('The section explains itself in one short line', async () => {
      await openSection();
      const hint = await page.evaluate(() => document.querySelector('.dt-settings .hint')?.textContent || '');
      assert.ok(hint.length > 0 && hint.length <= 60, 'the section hint is not short: ' + hint);
      assert.equal(await page.evaluate(() => !!document.querySelector('.dt-settings .dt-help')), false, 'the token glossary is still there');
      const body = await text('.dt-settings');
      assert.doesNotMatch(body, /ISO week|Recorded calendar days|yyyy-DDD/);
    });

    await check('Rows keep clear of the focus highlight', async () => {
      await page.evaluate(() => document.getElementById('setDateFormat')?.focus());
      await page.waitForTimeout(120);
      const gap = await page.evaluate(() => {
        const box = document.querySelector('.dt-settings');
        const label = box?.querySelector(':scope > .row > label');
        const hint = box?.querySelector(':scope > .hint');
        if (!box || !label || !hint) return null;
        const b = box.getBoundingClientRect(), l = label.getBoundingClientRect(), h = hint.getBoundingClientRect();
        return {
          highlighted: box.classList.contains('kb-row'),
          left: +(l.left - b.left).toFixed(1),
          top: +(h.top - b.top).toFixed(1),
          bar: getComputedStyle(box).boxShadow
        };
      });
      assert.ok(gap, 'the date & time rows are missing');
      assert.ok(gap.highlighted, 'focusing a field did not mark the section');
      assert.ok(gap.left >= 12, 'labels sit only ' + gap.left + 'px from the gold focus bar');
      assert.ok(gap.top >= 10, 'the hint sits only ' + gap.top + 'px from the top edge');
      assert.match(gap.bar, /rgb\(255, 182, 74\).*inset/);
    });

    await check('The date field is an editable pattern with presets in a datalist', async () => {
      const field = await page.evaluate(() => {
        const node = document.getElementById('setDateFormat');
        const list = document.getElementById('setDateFormatPresets');
        return { tag: node.tagName, list: node.getAttribute('list'), options: list ? list.options.length : 0, hasPreset: list ? Array.from(list.options).some(o => o.value === 'dd-MM-yyyy') : false, label: document.querySelector('label[for="setDateFormat"]')?.textContent || '' };
      });
      assert.equal(field.tag, 'INPUT');
      assert.equal(field.list, 'setDateFormatPresets');
      assert.ok(field.options > 20, 'the presets are missing from the datalist: ' + field.options);
      assert.ok(field.hasPreset, 'dd-MM-yyyy is not offered');
      assert.match(field.label, /Date format/);
    });

    await check('A custom date pattern applies everywhere', async () => {
      await page.evaluate(() => {
        const node = document.createElement('span');
        node.id = 'qaStamp';
        node.dataset.deckTimestamp = new Date().toISOString();
        node.dataset.deckTimeKind = 'date';
        document.body.append(node);
      });
      await setField('setDateFormat', 'yyyy MMM d');
      const saved = await stored();
      assert.equal(saved.dateFormat, 'yyyy MMM d');
      const expected = await page.evaluate(() => DeckDateTime.format(Date.now(), 'yyyy MMM d', window.__deck25.dateSettings(), 'date'));
      assert.equal(await text('#dateTimePreview'), 'Preview: ' + expected + ' ' + await page.evaluate(() => window.__deck25.dateFormat(Date.now(), 'time')));
      assert.equal(await page.evaluate(() => window.__deck25.dateFormat(Date.now(), 'date')), expected);
      assert.equal(await page.evaluate(() => document.getElementById('qaStamp')?.textContent || ''), expected, 'an on-screen timestamp kept the old pattern');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.waitForTimeout(120);
      await shoot('custom-date.png');
    });

    await check('A custom time pattern saves and previews', async () => {
      await setField('setTimeFormat', 'HH.mm');
      assert.equal((await stored()).timeFormat, 'HH.mm');
      const expected = await page.evaluate(() => DeckDateTime.format(Date.now(), 'HH.mm', window.__deck25.dateSettings(), 'time'));
      assert.equal(await page.evaluate(() => window.__deck25.dateFormat(Date.now(), 'time')), expected);
      assert.match(await text('#dateTimePreview'), new RegExp('Preview: .*' + expected.replace('.', '\\.')));
    });

    await check('An invalid pattern is rejected with one short line', async () => {
      await setField('setDateFormat', 'abc');
      const error = await text('#dateTimeError');
      assert.equal(error, 'Use a date pattern such as dd-MM-yy.');
      assert.equal((await stored()).dateFormat, 'yyyy MMM d', 'the invalid pattern was saved');
      const saved = await stored();
      await setField('setDateFormat', saved.dateFormat);
      assert.equal(await text('#dateTimeError'), '');
    });

    await check('Restore defaults puts the preset patterns back', async () => {
      await page.evaluate(() => document.getElementById('dateTimeReset').click());
      await page.waitForTimeout(300);
      const saved = await stored();
      assert.equal(saved.dateFormat, 'dd-MM-yy');
      assert.equal(saved.timeFormat, 'h:mm A');
      assert.equal(await page.evaluate(() => document.getElementById('setDateFormat').value), 'dd-MM-yy');
      assert.equal(await page.evaluate(() => document.getElementById('setTimeFormat').value), 'h:mm A');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.waitForTimeout(120);
      await shoot('defaults.png');
    });

    assert.deepEqual(errors, [], 'page errors: ' + errors.join('\n'));
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ checks, errors }, null, 2));
    console.log('ALL PASS ' + checks.length);
  } catch (error) {
    fs.mkdirSync(OUT, { recursive: true });
    try { await page.screenshot({ path: path.join(OUT, 'failure.png'), fullPage: false }); } catch (_) {}
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ checks, error: String(error && error.stack || error), section: await text('.dt-settings').catch(() => ''), errors }, null, 2));
    console.error('FAIL ' + (error && error.message || error));
    process.exitCode = 1;
  } finally {
    await app.close();
  }
})();