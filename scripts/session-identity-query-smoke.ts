import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const activate = read('app/ActivateAccountScreen.tsx');
const login = read('app/LoginScreen.tsx');
const session = read('app/session/AppSessionContext.tsx');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

for (const [name, source] of [['Activate Account', activate], ['Login', login]] as const) {
  check(source.includes("where('authUid', '==', authUid)"), `${name} resolves the employee through the authenticated Firebase UID.`);
  check(source.includes('auth.currentUser?.uid'), `${name} requires a current Firebase Auth user before the employee query.`);
  check(source.includes('limit(2)'), `${name} detects duplicate UID-linked employee documents.`);
  check(source.includes("String(employee.email || '').trim().toLowerCase()"), `${name} verifies that the resolved employee email matches the submitted email.`);
  check(!source.includes("where('email', '==', workEmail"), `${name} does not use an email-only employee query.`);
}

check(session.includes("where('authUid', '==', authUid)"), 'Cached-session revalidation uses the authenticated Firebase UID.');
check(!session.includes("where('email', '==', email)"), 'Cached-session revalidation has no email-only fallback query.');
check(session.includes('cachedAuthUid !== authUid'), 'Direct document fallback cannot use another account\'s cached employee IDs.');
check(session.includes("cachedAuthUid === authenticatedUid"), 'Offline cache fallback is limited to the same authenticated UID.');
check(session.includes('latestUserRef.current = null'), 'A failed account switch clears the previous in-memory identity.');

console.log(`Session identity query smoke passed: ${assertions} assertions.`);
