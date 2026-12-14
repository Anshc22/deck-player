'use strict';
// Signing verification (item 82): reports whether Windows code signing is
// configured (WIN_PUBLISHER_NAME + CSC_LINK/WIN_CSC_LINK) and, for any
// executables given (defaults: the two canonical ARM64 exes when present),
// their Authenticode status + signer subject. Exits 1 only when
// DECK_REQUIRE_SIGNING=1 and configuration or a signature is missing/wrong;
// otherwise unsigned/missing is a warning so unsigned workflows keep working.
const fs = require('fs'), path = require('path'), cp = require('child_process');

const publisher = String(process.env.WIN_PUBLISHER_NAME || '').trim();
const cert = String(process.env.CSC_LINK || process.env.WIN_CSC_LINK || '').trim();
const required = process.env.DECK_REQUIRE_SIGNING === '1';
const configured = !!(publisher && cert);
console.log('publisherName (WIN_PUBLISHER_NAME): ' + (publisher || '(unset)'));
console.log('certificate (CSC_LINK/WIN_CSC_LINK): ' + (cert ? 'set' : '(unset)'));

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const defaults = [
  'dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe',
  'dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe'
];
const exes = args.length ? args : defaults.filter(p => fs.existsSync(p));
let bad = false;
if (required && !configured) { console.error('FAIL: signing required but not configured.'); bad = true; }
if (!exes.length) {
  console.error('FAIL: No executables found to inspect (pass exe paths as arguments).');
  process.exit(1);
}

function extractSubjectCN(subject) {
  const s = String(subject || '').trim();
  const m = /(?:^|,\s*)CN=(?:"((?:[^"\\]|\\.|"")*)"|([^,]*))/i.exec(s);
  if (!m) return '';
  if (m[1] !== undefined) return m[1].replace(/""/g, '"').replace(/\\(.)/g, '$1').trim();
  return String(m[2] || '').trim();
}
function publisherMatchesSubject(subject, pub) {
  if (!pub) return true;
  const normSub = String(subject || '').trim().replace(/\s*,\s*/g, ', ');
  const normPub = String(pub || '').trim().replace(/\s*,\s*/g, ', ');
  if (!normSub) return false;
  if (normSub === normPub) return true;
  const cn = extractSubjectCN(normSub);
  return !!cn && cn === String(pub || '').trim();
}

for (const exe of exes) {
  let status = 'unknown', subject = '';
  try {
    const out = cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$s=Get-AuthenticodeSignature -FilePath $env:DECK_VERIFY_EXE; $s.Status; if($s.SignerCertificate){$s.SignerCertificate.Subject}'],
      { encoding: 'utf8', env: { ...process.env, DECK_VERIFY_EXE: path.resolve(exe) } });
    const lines = out.trim().split(/\r?\n/).filter(Boolean);
    status = lines[0] || status;
    subject = lines.slice(1).join(' ');
  } catch (e) { status = 'check-failed'; }
  const publisherOk = publisherMatchesSubject(subject, publisher);
  console.log(exe + ': signature=' + status + (subject ? ' signer=' + subject : '') + (publisherOk ? '' : ' PUBLISHER MISMATCH'));
  if (required && (status !== 'Valid' || !publisherOk)) bad = true;
}

if (bad) { console.error('Signing verification FAILED.'); process.exit(1); }
console.log(required ? 'Signing verification PASS.' : 'Signing verification done (not required; unsigned/missing cert is a warning only). Set DECK_REQUIRE_SIGNING=1 to enforce.');
