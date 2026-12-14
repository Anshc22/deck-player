'use strict';
// Packaged release gate for the chat/CSP regression: runs the Twitch native
// chat suite against both ARM64 runtimes and aggregates every recorded
// assertion into the results.json layout promote-verified-unpacked.ps1 reads.
//
// Usage:
//   node scripts/qa-chat-csp-release.js [--stage=<dir>] [--evidence=<dir>] [--edition=standard|torrents|both] [--final]
//   --stage    runtime root (default dist/.staging/chat-csp)
//   --evidence evidence root (default test/output/chat-csp-release)
//   --final    run the promoted dist/ runtimes instead of the stage
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT = path.resolve(__dirname, '..');
const SUITE = 'qa-chat-csp-ui.js';
const EDITIONS = { standard: 'standard-arm64', torrents: 'arm64' };
const EXE_NAMES = { standard: 'Deck-Standard-arm64.exe', torrents: 'Deck-Torrents-arm64.exe' };
const SUITE_TIMEOUT = 15 * 60 * 1000;

const arg = (name) => {
  const hit = process.argv.find((value) => value.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : '';
};
const final = process.argv.includes('--final');
const stageRoot = path.resolve(PROJECT, arg('stage') || (final ? 'dist' : 'dist/.staging/chat-csp'));
const evidenceRoot = path.resolve(PROJECT, arg('evidence') || path.join('test', 'output', 'chat-csp-release'));
const evidence = final ? path.join(evidenceRoot, 'final') : evidenceRoot;
const requested = arg('edition') || 'both';
const editions = requested === 'both' ? Object.keys(EDITIONS) : [requested];
if (editions.some((name) => !EDITIONS[name])) throw new Error('Unknown edition: ' + requested);

const stamp = () => new Date().toISOString();
let failed = false;

for (const edition of editions) {
  const packageDir = path.join(stageRoot, EDITIONS[edition], 'win-arm64-unpacked');
  const exe = path.join(packageDir, EXE_NAMES[edition]);
  if (!fs.existsSync(exe)) throw new Error('Missing packaged runtime: ' + exe);
  const editionEvidence = path.join(evidence, edition);
  const out = path.join(editionEvidence, 'suite');
  fs.mkdirSync(out, { recursive: true });
  const startedAt = Date.now();
  const run = spawnSync(process.execPath, [path.join(PROJECT, 'test', 'qa', SUITE)], {
    cwd: PROJECT,
    env: {
      ...process.env,
      DECK_EXE: exe,
      DECK_EDITION: edition,
      DECK_AUDIT_OUTPUT: out,
      DECK_TEST_PROFILE: path.join(out, 'profile'),
      DECK_SKIP_UPDATE: '1'
    },
    encoding: 'utf8',
    timeout: SUITE_TIMEOUT,
    maxBuffer: 32 * 1024 * 1024
  });
  const seconds = Math.round((Date.now() - startedAt) / 1000);
  const verificationFile = path.join(out, 'verification.json');
  let verification = null;
  try { verification = JSON.parse(fs.readFileSync(verificationFile, 'utf8')); }
  catch (error) { verification = null; }
  const assertLog = Array.isArray(verification && verification.assertLog) ? verification.assertLog : [];
  const checks = assertLog.map((entry) => ({ name: entry.name, ok: entry.ok !== false }));
  const errors = [];
  if (run.error && run.error.code === 'ETIMEDOUT') errors.push(`${SUITE}: timed out after ${seconds}s`);
  else if (run.error) errors.push(`${SUITE}: ${run.error.message}`);
  else if (run.status !== 0) errors.push(`${SUITE}: exit ${run.status}`);
  if (!verification) errors.push(`${SUITE}: no verification.json written`);
  else {
    if (!assertLog.length) errors.push(`${SUITE}: no assertions recorded`);
    if (!checks.length) errors.push(`${SUITE}: empty assertion log`);
    if (checks.some((check) => !check.ok)) errors.push(`${SUITE}: ${checks.filter((check) => !check.ok).length} failed assertion(s)`);
    if (!verification.passed) errors.push(`${SUITE}: suite reported passed=${verification.passed}`);
    if (Array.isArray(verification.errors) && verification.errors.length) errors.push(`${SUITE}: ${verification.errors.length} renderer error(s)`);
    if (Array.isArray(verification.csp) && verification.csp.length) errors.push(`${SUITE}: ${verification.csp.length} CSP violation(s)`);
  }
  const results = {
    release: path.basename(stageRoot),
    edition,
    runtime: exe,
    runtimeIdentity: (verification && verification.runtime) || null,
    startedAt,
    finishedAt: stamp(),
    seconds,
    checks,
    errors,
    output: run.stdout ? run.stdout.split('\n').filter(Boolean).slice(-14) : [],
    view: (verification && verification.view) || null
  };
  fs.writeFileSync(path.join(editionEvidence, 'results.json'), JSON.stringify(results, null, 2));
  const passed = checks.filter((check) => check.ok).length;
  console.log(`${errors.length ? 'FAIL' : 'PASS'} ${edition}: ${passed}/${checks.length} recorded checks (${seconds}s)`);
  if (errors.length) {
    failed = true;
    for (const error of errors) console.error('  ' + error);
  }
}

if (failed) process.exitCode = 1;
