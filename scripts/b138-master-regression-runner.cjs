#!/usr/bin/env node
'use strict';
// B138 replaces seven historical B137 assertions with current-source behavior
// checks. The original tests remain untouched for historical inverse review.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const tests = [
  'events-diagnostics-gate-smoke.cjs',
  'events-diagnostics-runtime-gate-behavior-smoke.cjs',
  'user-facing-error-copy-behavior-smoke.cjs',
  'portal-handler-negative-auth-isolated-smoke.cjs',
  'drive-schedule-sync-api-auth-shape-smoke.cjs',
  'firebase-release-gate-exit-integrity-smoke.cjs',
  'events-premium-r2-bulk-smoke.cjs',
  'events-premium-r3-invalidation-smoke.cjs',
  'events-premium-r4-cross-page-smoke.cjs',
  'events-directory-search-dedupe-smoke.cjs',
  'events-directory-search-generation-smoke.cjs',
  'events-globalread-b138-compat-smoke.cjs',
  'events-shift-mutation-b138-lineage-smoke.cjs',
  'events-trainee-stale-response-smoke.cjs',
  'event-dashboard-atomic-ack-smoke.cjs',
  'event-create-authority-contract-smoke.cjs',
  'events-workflow-smoke.ts',
  'events-operational-mutation-transaction-smoke.js',
  'events-role-scope-ux-smoke.ts',
  'events-data-source-pagination-smoke.ts',
  'events-review-visibility-b138-smoke.ts',
  'events-firestore-operation-budget-smoke.ts',
  'events-operational-assignment-smoke.ts',
];
if (tests.length !== 23 || new Set(tests).size !== 23) throw Error('Expected 23 unique B138 suites');
let failed = 0;
for (const name of tests) {
  const command = process.execPath;
  const args = name.endsWith('.ts')
    ? [path.join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(__dirname, name)]
    : [path.join(__dirname, name)];
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 240000 });
  const ok = result.status === 0;
  if (!ok) failed += 1;
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name} exit=${result.status}\n`);
  if (!ok) process.stdout.write((result.stdout || '') + (result.stderr || '') + String(result.error || ''));
}
process.stdout.write(`B138_MASTER_REGRESSION ${failed ? 'FAIL' : 'PASS'} 23 suites; failed=${failed}\n`);
process.exit(failed ? 1 : 0);
