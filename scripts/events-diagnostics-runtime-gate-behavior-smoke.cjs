#!/usr/bin/env node
/**
 * events-diagnostics-runtime-gate-behavior-smoke.cjs
 *
 * BEHAVIORAL test for the Diagnostics-panel runtime gate. This is not a
 * source-shape pin: it exercises the pure resolver with controlled inputs
 * and asserts what the live app will actually decide at runtime.
 *
 * The gate rule: the panel may be activated only when the build itself is
 * a development or QA/internal build. Role is never consulted; owner or
 * operation users on a production channel must NOT be able to activate it.
 */
'use strict';
const gate = require('../app/events/diagnosticsRuntimeGate.cjs');

const cases = [
  // Dev builds always allow.
  { name: 'dev build', input: { dev: true, channel: null, extraFlag: undefined }, expected: true },
  { name: 'dev build even on production channel', input: { dev: true, channel: 'premium-store-candidate', extraFlag: undefined }, expected: true },

  // Production channels are denied regardless of role or long-press.
  { name: 'production channel premium-store-candidate', input: { dev: false, channel: 'premium-store-candidate', extraFlag: undefined }, expected: false },
  { name: 'production channel default', input: { dev: false, channel: 'default', extraFlag: undefined }, expected: false },
  { name: 'empty channel on release build', input: { dev: false, channel: '', extraFlag: undefined }, expected: false },
  { name: 'null channel on release build', input: { dev: false, channel: null, extraFlag: undefined }, expected: false },
  { name: 'undefined channel on release build', input: { dev: false, channel: undefined, extraFlag: undefined }, expected: false },

  // Explicit QA/internal channels allow.
  { name: 'qa channel bare', input: { dev: false, channel: 'qa', extraFlag: undefined }, expected: true },
  { name: 'qa-20261220 channel', input: { dev: false, channel: 'qa-20261220', extraFlag: undefined }, expected: true },
  { name: 'qa_internal channel', input: { dev: false, channel: 'qa_internal', extraFlag: undefined }, expected: true },
  { name: 'internal channel bare', input: { dev: false, channel: 'internal', extraFlag: undefined }, expected: true },
  { name: 'internal-release-candidate channel', input: { dev: false, channel: 'internal-release-candidate', extraFlag: undefined }, expected: true },
  { name: 'development channel bare', input: { dev: false, channel: 'development', extraFlag: undefined }, expected: true },
  { name: 'DEVELOPMENT channel case-insensitive', input: { dev: false, channel: 'DEVELOPMENT', extraFlag: undefined }, expected: true },
  { name: 'uppercase QA-BETA channel', input: { dev: false, channel: 'QA-BETA', extraFlag: undefined }, expected: true },

  // Channel names that LOOK QA-ish but are not an allowed prefix MUST deny.
  { name: 'channel qastage- (wrong prefix)', input: { dev: false, channel: 'qastage-release', extraFlag: undefined }, expected: false },
  { name: 'channel internalish-test', input: { dev: false, channel: 'internalish-test', extraFlag: undefined }, expected: false },

  // Expo config cannot override the production channel boundary.
  { name: 'extraFlag true true-bool on production', input: { dev: false, channel: 'premium-store-candidate', extraFlag: true }, expected: false },
  { name: 'extraFlag string "true" on production', input: { dev: false, channel: 'premium-store-candidate', extraFlag: 'true' }, expected: false },
  { name: 'extraFlag string "yes" is NOT allowed', input: { dev: false, channel: 'premium-store-candidate', extraFlag: 'yes' }, expected: false },
  { name: 'extraFlag 1 is NOT allowed', input: { dev: false, channel: 'premium-store-candidate', extraFlag: 1 }, expected: false },
  { name: 'extraFlag object is NOT allowed', input: { dev: false, channel: 'premium-store-candidate', extraFlag: { ok: true } }, expected: false },

  // Role is not an input. These simulate Owner and Operation on production.
  { name: 'owner-like with no runtime allow', input: { dev: false, channel: 'premium-store-candidate', extraFlag: false }, expected: false },
  { name: 'operation-like with no runtime allow', input: { dev: false, channel: 'premium-store-candidate', extraFlag: null }, expected: false },

  // Defensive: non-object input is false.
  { name: 'null input', input: null, expected: false },
  { name: 'empty input', input: {}, expected: false },
  { name: 'random extra bits', input: { dev: false, channel: 'production', extraFlag: 'false' }, expected: false },
];

let failed = 0;
for (const c of cases) {
  const actual = gate.resolveDiagnosticsRuntimeAllowed(c.input);
  if (actual !== c.expected) {
    console.error(
      'FAIL: ' + c.name + ' | expected=' + c.expected + ' actual=' + actual
    );
    failed += 1;
  } else {
    console.log('PASS: ' + c.name);
  }
}

if (failed) {
  console.error(
    'EVENTS_DIAGNOSTICS_RUNTIME_GATE_BEHAVIOR_SMOKE=FAIL ' + failed + ' case(s)'
  );
  process.exit(1);
}
console.log(
  'EVENTS_DIAGNOSTICS_RUNTIME_GATE_BEHAVIOR_SMOKE=PASS ' + cases.length + ' cases'
);
