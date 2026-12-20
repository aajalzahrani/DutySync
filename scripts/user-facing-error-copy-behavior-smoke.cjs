#!/usr/bin/env node
/**
 * user-facing-error-copy-behavior-smoke.cjs
 *
 * Exercise the pure user-facing-error helper against realistic error
 * shapes from React Native, Firebase callables, raw JS errors and
 * adversarial inputs. The helper must either map a known code, pass
 * through a short plain message, or hand back the fallback — never leak
 * a technical token, stack line, or long raw text.
 */
'use strict';
const { pickUserFacingErrorCopy } = require('../app/ui/userFacingError.cjs');

const FALLBACK = 'Could not complete this action.';
const cases = [
  // Friendly code mappings win over message content.
  { name: 'firebase functions/permission-denied', input: { code: 'functions/permission-denied', message: 'raw FirebaseError: permission' }, expect: 'You do not have permission for this action.' },
  { name: 'bare permission-denied code', input: { code: 'permission-denied', message: '' }, expect: 'You do not have permission for this action.' },
  { name: 'uppercase code normalized', input: { code: 'FUNCTIONS/PERMISSION-DENIED' }, expect: 'You do not have permission for this action.' },
  { name: 'unauthenticated code', input: { code: 'unauthenticated' }, expect: 'Please sign in again to continue.' },
  { name: 'unavailable code', input: { code: 'unavailable' }, expect: 'The service is temporarily unavailable. Please try again shortly.' },

  // Technical message must fall back.
  { name: 'FirebaseError in message', input: { message: 'FirebaseError: Missing or insufficient permissions.' }, expect: FALLBACK },
  { name: 'raw Firestore call stack', input: { message: 'at Firestore.foo (firebase.js:1234)' }, expect: FALLBACK },
  { name: 'TypeError leak', input: { message: 'TypeError: undefined is not an object' }, expect: FALLBACK },
  { name: 'node_modules path leak', input: { message: 'Error from node_modules/firebase/auth' }, expect: FALLBACK },
  { name: 'NSURLErrorDomain leak', input: { message: 'NSURLErrorDomain code -1009' }, expect: FALLBACK },
  { name: 'long message truncated to fallback', input: { message: 'x'.repeat(200) }, expect: FALLBACK },
  { name: 'newline in message', input: { message: 'short line\nsecond line' }, expect: FALLBACK },
  { name: 'JSON-ish message', input: { message: '{"ok":false}' }, expect: FALLBACK },
  { name: 'method-chain looking message', input: { message: 'User.sync() refused' }, expect: FALLBACK },
  { name: 'file:line leak', input: { message: 'failed at EventsScreen.tsx:2355' }, expect: FALLBACK },
  { name: 'all-caps enum', input: { message: 'UNKNOWN_ERROR' }, expect: FALLBACK },

  // Plain short message passes through.
  { name: 'short operational message', input: { message: 'This employee is outside your current Event access scope.' }, expect: 'This employee is outside your current Event access scope.' },
  { name: 'short plain message passthrough', input: { message: 'Please try a different code.' }, expect: 'Please try a different code.' },

  // Non-object inputs.
  { name: 'null input', input: null, expect: FALLBACK },
  { name: 'string input (not object)', input: 'something broke', expect: FALLBACK },
  { name: 'undefined input', input: undefined, expect: FALLBACK },

  // Missing message and no code -> fallback.
  { name: 'no message no code', input: {}, expect: FALLBACK },

  // Both code and message: code wins when known.
  { name: 'code wins over message when both present', input: { code: 'not-found', message: 'at Firestore.foo' }, expect: 'This item was not found.' },

  // Unknown code and unapproved message -> fallback.
  { name: 'unknown code with plain message', input: { code: 'xyz', message: 'Please retry.' }, expect: FALLBACK },
  { name: 'unknown sensitive text', input: { message: 'Employee 123 private record' }, expect: FALLBACK },
  { name: 'unknown internal URL', input: { message: 'https://internal.example/token=secret' }, expect: FALLBACK },
  { name: 'unknown plain technical text', input: { message: 'Query cursor mismatch' }, expect: FALLBACK },
];

let failed = 0;
for (const c of cases) {
  const actual = pickUserFacingErrorCopy(c.input, FALLBACK);
  if (actual !== c.expect) {
    console.error('FAIL: ' + c.name);
    console.error('  expected: ' + JSON.stringify(c.expect));
    console.error('  actual:   ' + JSON.stringify(actual));
    failed += 1;
  } else {
    console.log('PASS: ' + c.name);
  }
}

if (failed) {
  console.error('USER_FACING_ERROR_COPY_BEHAVIOR_SMOKE=FAIL ' + failed + ' case(s)');
  process.exit(1);
}
console.log('USER_FACING_ERROR_COPY_BEHAVIOR_SMOKE=PASS ' + cases.length + ' cases');
