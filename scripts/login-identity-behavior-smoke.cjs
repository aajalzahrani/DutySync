'use strict';
const assert = require('node:assert/strict');
require('tsx/cjs');
const { productionModule } = require('./helpers/production-source-harness.cjs');
const employeeAccess = require('../app/employeeAccess.ts');
const routing = require('../app/auth/loginRouting.ts');
let checks = 0;
function check(value, label) { assert.ok(value, label); checks++; }
async function login(rows) {
  const queries = [], sessions = [], routes = [], alerts = [];
  let signouts = 0, stateIndex = 0, bindingCalls = 0;
  const auth = { currentUser: { uid: 'fixture-auth' } };
  const states = ['employee@example.test', 'fixture-password', false, false];
  const deps = {
    react: { useState: () => [states[stateIndex++], () => {}] },
    'react-native': { Platform: { OS: 'android' }, Alert: { alert: (...args) => alerts.push(args) } },
    'firebase/firestore': {
      collection: (_db, name) => ({ collection: name }),
      where: (field, operator, value) => ({ field, operator, value }),
      limit: (value) => ({ limit: value }),
      query: (...parts) => parts,
      getDocs: async (q) => { queries.push(q); return { size: rows.length, docs: rows.map(row => ({ id: row.id, data: () => row })) }; },
    },
    'firebase/auth': { signInWithEmailAndPassword: async () => ({ user: auth.currentUser }), onAuthStateChanged: () => { throw new Error('Unexpected observer'); } },
    '../firebaseConfig': { auth, db: {} },
    '../policy': { hasAcceptedCurrentPolicy: () => true },
    '../demoData': { DEMO_USER: {} },
    '../employeeAccess': employeeAccess,
    '../session/AppSessionContext': { useAppSession: () => ({ setSessionUser: async (...args) => sessions.push(args), signOutSafely: async () => { signouts++; } }) },
    '../security/deviceAccountBinding': {
      ensureCurrentDeviceAccountBinding: async () => { bindingCalls++; },
      deviceAccountBindingMessage: () => '', isDeviceAccountBindingConflict: () => false, isDeviceIdentityUnavailable: () => false,
    },
    './loginRouting': routing,
  };
  const controller = productionModule('app/auth/useLoginController.ts', deps).useLoginController({ reset: (value) => routes.push(value) });
  await controller.handleLogin();
  return { queries, sessions, routes, alerts, signouts, bindingCalls };
}
async function main() {
  for (const [raw, canonical] of [['001306', '1306'], ['a001306', 'A001306']]) {
    const r = await login([{ id: raw, employeeId: raw, isActive: true, accessApproved: true, role: 'employee' }]);
    check(r.sessions.length === 1 && r.sessions[0][0].employeeId === canonical && r.sessions[0][0].employeeIdNormalized === canonical, 'Actual login sets canonical numeric/alphanumeric schedule identity');
    check(r.queries.length === 1 && r.queries[0][0].collection === 'employees' && r.queries[0][1].field === 'authUid' && r.queries[0][1].value === 'fixture-auth' && r.queries[0][2].limit === 2, 'Identity is bound to authenticated UID with duplicate detection, without email fallback');
    check(r.bindingCalls === 1 && r.routes.length === 1 && r.sessions[0][1] === 'verified', 'Verified device binding precedes completed session navigation');
  }
  for (const rows of [[], [{ id: 'a', employeeId: '1' }, { id: 'b', employeeId: '2' }], [{ id: 'a', employeeId: '1', manuallyDisabled: true }]]) {
    const r = await login(rows);
    check(r.sessions.length === 0 && r.routes.length === 0 && r.signouts === 1 && r.bindingCalls === 0, 'Missing, ambiguous or disabled employee cannot become a verified session');
  }
  const expired = await login([{ id: 'expired', employeeId: '123', identitySyncVersion: 1, staffProfile: { status: 'Active', lastWorkingDate: '2000-01-01' } }]);
  check(expired.sessions.length === 0 && expired.signouts === 1, 'Expired imported access is checked at actual login');
  console.log(`Login identity behavior: ${checks}/${checks} PASS`);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { main };
