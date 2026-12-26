#!/usr/bin/env node
/**
 * claude-session-regression-runner.cjs
 *
 * Runs the regression set this review session depends on. Each named
 * script runs in its own node subprocess and the aggregate exit code is
 * 0 only if every subcall exits 0. Results are printed in order.
 *
 * This runner never touches the network, never deploys, and never writes
 * outside the session scratchpad.
 */
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const START = Date.now();

const scripts = [
  'events-diagnostics-gate-smoke.cjs',
  'events-diagnostics-runtime-gate-behavior-smoke.cjs',
  'user-facing-error-copy-behavior-smoke.cjs',
  'portal-handler-negative-auth-isolated-smoke.cjs',
  'drive-schedule-sync-api-auth-shape-smoke.cjs',
  'firebase-release-gate-exit-integrity-smoke.cjs',
  'events-premium-r1-contract-smoke.cjs',
  'events-premium-r1-operation-close-smoke.cjs',
  'events-premium-r2-bulk-smoke.cjs',
  'events-premium-r2-client-contract-smoke.cjs',
  'events-premium-r3-invalidation-smoke.cjs',
  'events-premium-r3-search-closure-smoke.cjs',
  'events-premium-r4-cross-page-smoke.cjs',
  'events-premium-r4-name-search-smoke.cjs',
  'events-directory-search-dedupe-smoke.cjs',
  'events-directory-search-generation-smoke.cjs',
  'events-globalread-b138-compat-smoke.cjs',
  'events-globalread-release-compat-smoke.cjs',
  'events-shift-mutation-b138-lineage-smoke.cjs',
  'events-r1-r2-shift-mutation-lineage-smoke.cjs',
  'events-trainee-stale-response-smoke.cjs',
  'event-dashboard-atomic-ack-smoke.cjs',
  'event-create-authority-contract-smoke.cjs',
];

const results = [];
for (const name of scripts) {
  const abs = path.join(__dirname, name);
  const start = Date.now();
  const r = spawnSync('node', [abs], { encoding: 'utf8', timeout: 180000 });
  const ms = Date.now() - start;
  const ok = r.status === 0;
  const stderrTail = (r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
  const stdoutTail = (r.stdout || '').split(/\r?\n/).filter(Boolean).slice(-2).join(' | ');
  results.push({ name, ok, ms, status: r.status, stdoutTail, stderrTail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (${ms}ms) status=${r.status}`);
  if (!ok) {
    console.log('  stdout tail:', stdoutTail);
    console.log('  stderr tail:', stderrTail);
  }
}

const failed = results.filter(r => !r.ok).length;
const total = Date.now() - START;
console.log('');
console.log(`CLAUDE_SESSION_REGRESSION ${failed === 0 ? 'PASS' : 'FAIL'} (${results.length} suites, ${failed} failed, ${total}ms)`);
process.exit(failed === 0 ? 0 : 1);
