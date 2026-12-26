import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const activate = read('app/ActivateAccountScreen.tsx');
const login = read('app/LoginScreen.tsx');
const loginController = read('app/auth/useLoginController.ts');
const session = read('app/session/AppSessionContext.tsx');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(activate.includes("where('authUid', '==', authUid)"), 'Activate Account resolves the employee through the authenticated Firebase UID.');
check(activate.includes('auth.currentUser?.uid'), 'Activate Account requires a current Firebase Auth user before the employee query.');
check(activate.includes('limit(2)'), 'Activate Account detects duplicate UID-linked employee documents.');
check(activate.includes("String(employee.email || '').trim().toLowerCase()"), 'Activate Account verifies the resolved employee email.');
check(!activate.includes("where('email', '==', workEmail"), 'Activate Account does not use an email-only employee query.');

check(login.includes('useLoginController(navigation)'), 'Login presentation uses the shared production controller.');
check(loginController.includes('signInWithEmailAndPassword(auth, workEmail'), 'Login authenticates before employee resolution.');
check(loginController.includes("where('authUid', '==', uid)"), 'Login resolves the employee through the authenticated Firebase UID.');
check(loginController.includes('limit(2)'), 'Login detects duplicate UID-linked employee documents.');
check(loginController.includes('snap.size !== 1'), 'Login requires one unique UID-linked employee document.');
check(!loginController.includes("where('email', '==', workEmail"), 'Login does not perform an email-only employee query.');
check(loginController.includes('canonicalEmployeeId(user.employeeId || user.employeeIdNormalized || user.id)'), 'Login preserves canonical employee identity normalization.');
check(loginController.includes('evaluateEffectiveEmployeeAccess(user)'), 'Login preserves dynamic access validation.');

check(session.includes("where('authUid', '==', uid)"), 'Cached-session revalidation uses the authenticated Firebase UID.');
check(!session.includes("where('email', '==', email)"), 'Cached-session revalidation has no email-only fallback query.');
check(session.includes('cachedAuthUid !== uid'), 'Cached employee identity cannot be reused by another authenticated account.');
check(session.includes("cachedAuthUid === authenticatedUid"), 'Offline cache fallback is limited to the same authenticated UID.');
check(session.includes('latestUserRef.current = null'), 'A failed account switch clears the previous in-memory identity.');

console.log(`Session identity query smoke passed: ${assertions} assertions.`);
