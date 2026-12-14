'use strict';
// Packaged release gate for the chapter-length, skip-markers, AI-chapter retry,
// transcript-window, network-outlier and video-details-refresh features. Runs the
// six feature suites against ARM64 runtimes and aggregates every recorded
// assertion into the results.json layout promote-verified-unpacked.ps1 reads.
//
// Usage:
//   node scripts/qa-chapter-transcript-release.js [--stage=<dir>] [--evidence=<dir>] [--edition=standard|torrents|both] [--final]
//   --stage    runtime root (default dist/.staging/chapter-transcript-release)
//   --evidence evidence root (default test/output/chapter-transcript-release)
//   --final    run the promoted dist/ runtimes instead of the stage; evidence
//              lands under <evidence>/final so staged results stay intact
//
// The suites record each assertion through test/qa/lib/assert-checks.js, so a
// suite that dies halfway reports the checks it actually completed.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT = path.resolve(__dirname, '..');
const SUITES = [
  'qa-skip-markers-ui.js',
  'qa-ai-chapters-retry-ui.js',
  'qa-net-outliers-ui.js',
  'qa-transcript-window-ui.js',
  'qa-chapter-length-ui.js',
  'qa-video-details-refresh-ui.js'
];
const EDITIONS = { standard: 'standard-arm64', torrents: 'arm64' };
const EXE_NAMES = { standard: 'Deck-Standard-arm64.exe', torrents: 'Deck-Torrents-arm64.exe' };
const SUITE_TIMEOUT = 15 * 60 * 1000;

const arg = name => {
  const hit = process.argv.find(value => value.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : '';
};
const final = process.argv.includes('--final');
const stageRoot = path.resolve(PROJECT, arg('stage') || (final ? 'dist' : 'dist/.staging/chapter-transcript-release'));
const evidenceRoot = path.resolve(PROJECT, arg('evidence') || path.join('test', 'output', 'chapter-transcript-release'));
const evidence = final ? path.join(evidenceRoot, 'final') : evidenceRoot;
const requested = arg('edition') || 'both';
const editions = requested === 'both' ? Object.keys(EDITIONS) : [requested];
if (editions.some(name => !EDITIONS[name])) throw new Error('Unknown edition: ' + requested);

const stamp = () => new Date().toISOString();
// Editions run concurrently (QA_CHAPTER_JOBS not needed: 2 editions max). Each
// edition/suite already gets its own evidence dir + DECK_TEST_PROFILE, so
// parallel packaged boots cannot collide. Suites stay sequential per edition.
function runSpawn(file, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file], { cwd: PROJECT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    let out = '', settled = false, timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { if (process.platform === 'win32') require('node:child_process').execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else process.kill(-child.pid, 'SIGKILL'); } catch (_) {} }, SUITE_TIMEOUT);
    const cap = (d) => { out = (out + d).slice(-32 * 1024 * 1024); };
    child.stdout.on('data', cap); child.stderr.on('data', cap);
    const finish = (status, error) => { if (settled) return; settled = true; clearTimeout(timer); resolve({ status, error: timedOut ? Object.assign(new Error('suite timed out'), { code: 'ETIMEDOUT' }) : error, stdout: out }); };
    child.once('error', (e) => finish(null, e));
    child.once('close', (code) => finish(code, null));
  });
}

async function runEdition(edition) {
  const packageDir = path.join(stageRoot, EDITIONS[edition], 'win-arm64-unpacked');
  const exe = path.join(packageDir, EXE_NAMES[edition]);
  if (!fs.existsSync(exe)) throw new Error('Missing packaged runtime: ' + exe);
  const editionEvidence = path.join(evidence, edition);
  fs.mkdirSync(editionEvidence, { recursive: true });
  const summary = { edition, runtime: exe, startedAt: stamp(), suites: [], checks: [], errors: [] };

  for (const suite of SUITES) {
    const name = suite.replace(/^qa-|\.js$/g, '');
    const out = path.join(editionEvidence, 'suites', name);
    fs.mkdirSync(out, { recursive: true });
    const env = {
      ...process.env,
      DECK_EXE: exe,
      DECK_EDITION: edition,
      DECK_AUDIT_OUTPUT: out,
      DECK_TEST_PROFILE: path.join(out, 'profile'),
      DECK_SKIP_UPDATE: '1'
    };
    delete env.ELECTRON_RUN_AS_NODE;
    // Fresh profile per suite run: evidence dirs persist across driver runs.
    fs.rmSync(path.join(out, 'profile'), { recursive: true, force: true });
    const startedAt = Date.now();
    const run = await runSpawn(path.join(PROJECT, 'test', 'qa', suite), env);
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    const verificationFile = path.join(out, 'verification.json');
    let verification = null;
    if (fs.existsSync(verificationFile)) {
      try { verification = JSON.parse(fs.readFileSync(verificationFile, 'utf8')); }
      catch (error) { summary.errors.push(`${name}: unreadable verification.json (${error.message})`); }
    }
    const assertLog = Array.isArray(verification && verification.assertLog) ? verification.assertLog : [];
    const checks = assertLog.map(entry => ({
      name: `${name}: ${entry.name}`,
      ok: entry.ok === true
    }));
    summary.checks.push(...checks);
    const timedOut = Boolean(run.error && run.error.code === 'ETIMEDOUT');
    if (timedOut) summary.errors.push(`${name}: timed out after ${seconds}s`);
    else if (run.error) summary.errors.push(`${name}: ${run.error.message}`);
    if (run.status !== 0 && !timedOut) summary.errors.push(`${name}: exit ${run.status}`);
    if (!verification) summary.errors.push(`${name}: no verification.json written`);
    else {
      if (!assertLog.length) summary.errors.push(`${name}: no assertions recorded`);
      if (checks.some(check => !check.ok)) summary.errors.push(`${name}: ${checks.filter(check => !check.ok).length} failed assertion(s)`);
      if (!verification.passed) summary.errors.push(`${name}: suite reported passed=${verification.passed}`);
    }
    const runtimeFile = path.join(out, 'runtime.json');
    const runtime = fs.existsSync(runtimeFile) ? JSON.parse(fs.readFileSync(runtimeFile, 'utf8')) : null;
    summary.suites.push({
      suite,
      seconds,
      exit: run.status,
      passed: verification ? verification.passed : null,
      assertions: assertLog.length,
      ok: !summary.errors.some(error => error.startsWith(name + ':'))
    });
    if (runtime) summary.runtimeIdentity = runtime;
    console.log(`${summary.suites[summary.suites.length - 1].ok && run.status === 0 ? 'PASS' : 'FAIL'} | ${edition} | ${seconds}s | ${suite} | replied=${verification ? verification.passed : '-'} assertions=${assertLog.length}`);
  }

  const results = { release: path.basename(stageRoot), edition, runtime: exe, runtimeIdentity: summary.runtimeIdentity || null, finishedAt: stamp(), checks: summary.checks, errors: summary.errors, suites: summary.suites };
  fs.writeFileSync(path.join(editionEvidence, 'results.json'), JSON.stringify(results, null, 2));
  const passed = summary.checks.filter(check => check.ok).length;
  console.log(`${summary.errors.length ? 'FAIL' : 'PASS'} ${edition}: ${passed}/${summary.checks.length} recorded checks`);
  if (summary.errors.length) { for (const error of summary.errors) console.error('  ' + error); }
  return summary.errors.length > 0;
}

(async () => {
  const failedEditions = await Promise.all(editions.map((edition) => runEdition(edition)));
  process.exit(failedEditions.some(Boolean) ? 1 : 0);
})().catch((error) => { console.error(error.stack); process.exit(1); });
