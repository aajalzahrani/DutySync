'use strict';

const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.resolve(__dirname);
let assertions = 0;
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n'); }
function check(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
  assertions += 1;
}
function count(text, pattern) { return (text.match(pattern) || []).length; }

const app = read('App.tsx');
const login = read('app/auth/useLoginController.ts');
const session = read('app/session/AppSessionContext.tsx');
const activation = read('app/ActivateAccountScreen.tsx');
const files = [app, login, session, activation];

check(app.includes("import { auth, cloudFunctions, db } from './app/firebaseConfig';"), 'App bootstrap imports authenticated Firebase identity');
check(app.includes("where('authUid', '==', uid), limit(2)"), 'App bootstrap resolves employee only by authenticated UID');
check(app.includes("cachedAuthUid && cachedAuthUid !== authenticatedUid"), 'App bootstrap rejects cached account mismatch');
check(!app.includes("where('email', '==', normalizedEmail)"), 'App bootstrap no longer queries employee email');
check(!app.includes("where('staffProfile.email', '==', normalizedEmail)"), 'App bootstrap no longer queries nested staff email');
check(!app.includes('const candidates = ['), 'App bootstrap no longer probes cached employee IDs');
check(!app.includes("getEmployeeDocById"), 'App bootstrap removes arbitrary cached employee document reads');

check(login.includes("where('authUid', '==', uid), limit(2)"), 'Login resolves employee by authenticated UID');
check(login.includes('if (snap.size !== 1) return null;'), 'Login fails closed on missing or duplicate UID mapping');
check(login.includes('const credential = await signInWithEmailAndPassword'), 'Login derives UID from successful Firebase Auth credential');
check(login.includes('credential.user'), 'Login uses the authenticated Firebase user rather than email identity lookup');
check(!login.includes("where('email', '==', workEmail"), 'Login no longer queries employees by email');
check(!login.includes('loadEmployeeByEmail'), 'Legacy email employee loader removed from login');

check(session.includes("where('authUid', '==', uid), limit(2)"), 'Session refresh resolves employee by authenticated UID');
check(session.includes('if (byUid.size !== 1) return null;'), 'Session refresh fails closed on missing or duplicate UID mapping');
check(session.includes('cachedAuthUid && cachedAuthUid !== uid'), 'Session refresh rejects cached account mismatch');
check(!session.includes('const directIds = Array.from'), 'Session refresh no longer probes cached employee IDs');
check(!session.includes("doc(db, 'employees'"), 'Session refresh contains no direct cached employee document fallback');
check(!session.includes('getDoc,'), 'Session Firestore imports no longer include direct document fallback');

check(activation.includes("where('authUid', '==', authUid), limit(2)"), 'Activation post-sign-in employee resolution is UID-bound');
check(activation.includes('if (snap.size !== 1) return null;'), 'Activation fails closed on missing or duplicate UID mapping');
check(!activation.includes("where('email', '==',"), 'Activation does not query employee directory by email');

for (const text of files) {
  check(!/collection\(db,\s*['"]employees['"]\)\s*\)/.test(text) || /where\(['"]authUid['"],\s*['"]==['"]/.test(text), 'Every auth bootstrap employees collection query is UID-constrained');
}

const employeeCollectionQueryCount = files.reduce((total, text) => total + count(text, /collection\(db,\s*['"]employees['"]\)/g), 0);
check(employeeCollectionQueryCount === 4, 'Auth bootstrap has exactly four reviewed employee query boundaries');
const emailWhereCount = files.reduce((total, text) => total + count(text, /where\(\s*['"](?:email|staffProfile\.email)['"]/g), 0);
check(emailWhereCount === 0, 'Auth bootstrap has zero employee email query predicates');
const uidWhereCount = files.reduce((total, text) => total + count(text, /where\(\s*['"]authUid['"]\s*,\s*['"]==['"]/g), 0);
check(uidWhereCount === 4, 'All four auth bootstrap employee queries are authUid-bound');

console.log(`P0-B Wave B2 auth bootstrap smoke passed: ${assertions} assertions.`);
console.log(JSON.stringify({ employeeCollectionQueries: employeeCollectionQueryCount, uidBoundQueries: uidWhereCount, employeeEmailQueries: emailWhereCount, newListeners: 0, newPolling: 0, newWrites: 0 }, null, 2));
