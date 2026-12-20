#!/usr/bin/env node
/**
 * firebase-release-gate-exit-integrity-smoke.cjs
 *
 * Provable integrity: the Firebase production release gate MUST exit
 * non-zero whenever it prints a BLOCKED verdict, and MUST exit zero when
 * it prints PASS. A silent exit 0 on BLOCKED would let a broken gate
 * slip through CI/automation.
 *
 * Strategy: run the gate twice as a subprocess in --offline mode on a
 * copy of the B138 contract. The first run is on the real contract
 * (expected PASS, exit 0). The second run swaps the pinned SHA256 for
 * app/EventsScreen.tsx to a sentinel value (expected BLOCKED, exit 1).
 * The temporary edit is reverted before this smoke ends, and the gate
 * script itself is not modified. The real contract file is restored
 * even if the smoke is interrupted.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CONTRACT = path.join(
  ROOT,
  'scripts',
  'b138-protection',
  'firebase-production-release-gate.b138.contract.json'
);
const GATE = path.join(ROOT, 'scripts', 'firebase-production-release-gate.js');

const SENTINEL =
  'DEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEFDEADBEEF';

function runGate(label) {
  // --mode offline matches `npm run firebase:release-gate:offline`; it is
  // the local-contract-only mode. Any other mode would read live production
  // and introduce non-source failures outside the scope of this smoke.
  const result = spawnSync(
    process.execPath,
    [GATE, '--mode', 'offline'],
    { cwd: ROOT, encoding: 'utf8', env: process.env }
  );
  return {
    label,
    status: result.status,
    tail: String(result.stdout || '').trim().split('\n').slice(-6),
    stderrTail: String(result.stderr || '').trim().split('\n').slice(-3),
  };
}

const originalBytes = fs.readFileSync(CONTRACT);
let revertedCleanly = false;

function restore() {
  if (revertedCleanly) return;
  fs.writeFileSync(CONTRACT, originalBytes);
  revertedCleanly = true;
}
process.on('exit', restore);
process.on('SIGINT', () => {
  restore();
  process.exit(130);
});

function must(condition, name, extra) {
  if (!condition) {
    console.error('FAIL: ' + name + (extra ? ' | ' + extra : ''));
    restore();
    process.exit(1);
  }
  console.log('PASS: ' + name + (extra ? ' | ' + extra : ''));
}

// 1 Baseline run: real contract, must PASS with exit 0.
const passRun = runGate('baseline');
must(
  passRun.status === 0,
  'Baseline gate exits 0 when nothing is blocking',
  'status=' + passRun.status
);
must(
  passRun.tail.some((line) => /GATE: PASS/.test(line)),
  'Baseline run prints PASS verdict'
);

// 2 Tampered run: inject a sentinel SHA, must BLOCK with exit 1.
const original = fs.readFileSync(CONTRACT, 'utf8');
const broken = original.replace(
  /("app\/EventsScreen.tsx":\s*")([^"]+)(")/,
  `$1${SENTINEL}$3`
);
if (broken === original) {
  must(
    false,
    'Could not locate pin to tamper for negative test',
    'contract may have moved; update this script'
  );
}
fs.writeFileSync(CONTRACT, broken);
try {
  const blockRun = runGate('tampered');
  must(
    blockRun.status === 1,
    'Tampered gate exits 1 on protected-file SHA mismatch',
    'status=' + blockRun.status
  );
  must(
    blockRun.stderrTail.concat(blockRun.tail).some((l) => /GATE: BLOCKED/.test(l)),
    'Tampered run prints BLOCKED verdict'
  );
  must(
    blockRun.stderrTail
      .concat(blockRun.tail)
      .some((l) => /app\/EventsScreen.tsx/.test(l) && /SHA256 changed/.test(l)),
    'Tampered run names the specific protected-file blocker'
  );
} finally {
  fs.writeFileSync(CONTRACT, originalBytes);
  revertedCleanly = true;
}

// 3 Verify restore actually matched the original bytes.
const afterBytes = fs.readFileSync(CONTRACT);
must(
  afterBytes.equals(originalBytes),
  'Contract restored byte-for-byte after tampered test'
);

console.log('FIREBASE_RELEASE_GATE_EXIT_INTEGRITY_SMOKE=PASS');
