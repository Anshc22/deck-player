// Pack 10: AI insight guards + pure parts. Offline (no key configured).
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack10'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 220) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  check('No AI key in fresh profile', await D(() => window.__deck25.aiConfigured()) === false);

  // Pure paper refs.
  const refs = await D(() => window.__deck25.aiPaperRefs('see https://doi.org/10.1038/nature12373. and arXiv:1706.03762 for details', ''));
  check('DOI + arXiv extracted', refs.length === 2 && refs[0].kind === 'doi' && refs[1].kind === 'arxiv', JSON.stringify(refs));
  const urls = await D(() => {
    const rs = window.__deck25.aiPaperRefs('doi 10.1038/nature12373, arXiv:1706.03762', '');
    return rs.map(r => window.__deck25.aiPaperUrl(r));
  });
  check('Paper URLs resolve', urls[0] === 'https://doi.org/10.1038/nature12373' && urls[1] === 'https://arxiv.org/abs/1706.03762', JSON.stringify(urls));

  // All guards fail clean without key/video (none hang on askText).
  check('Insight guards fail clean', await D(async () => {
    const H = window.__deck25;
    const r = [];
    r.push(await H.aiTldr(0) === false);
    r.push(await H.aiQuotes(0) === false);
    r.push(await H.aiClickbait(0) === false);
    r.push(await H.aiStance(0) === false);
    r.push(await H.aiFactcheck(0) === false);
    r.push(await H.aiPaper(0) === false);
    r.push(await H.aiAutotag(0) === false);
    r.push(await H.aiPlaylistMeta('nope') === false);
    r.push(await H.aiResTriage() === false);
    r.push(await H.aiFinishDrop() === false);
    r.push(await H.aiMeaningDupes() === false);
    r.push(await H.aiSearchFollow('more like #1') === false);
    r.push(await H.aiRankWhy() === false);
    return r.every(Boolean);
  }));
  await D(() => { try { document.getElementById('settingsModal').classList.remove('open'); } catch (e) {} });

  // Palette registrations.
  const labels = await D(() => window.__deck25.paletteLabels());
  const need = ['AI verdict', 'AI quotable', 'AI clickbait', 'AI stance', 'AI checkable', 'AI papers', 'AI suggest tags',
    'AI name a playlist', 'AI keep-or-cut', 'AI finish-or-drop', 'AI meaning duplicates', 'AI refine last search', 'AI why-these'];
  const missing = need.filter(n => !labels.some(l => l.indexOf(n) >= 0));
  check('All pack10 palette entries registered', missing.length === 0, JSON.stringify(missing));

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nPACK10: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
