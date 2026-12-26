'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let assertions = 0;

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function pass(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  assertions += 1;
  console.log(`PASS: ${label}`);
}

function filesUnder(relative) {
  const base = path.join(root, relative);
  const rows = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) rows.push(full);
    }
  }
  walk(base);
  return rows;
}

const types = read('app/showcase/executiveShowcaseTypes.ts');
const runtime = read('app/showcase/executiveShowcaseRuntime.ts');
const storage = read('app/showcase/executiveShowcaseStorage.ts');
const session = read('app/session/AppSessionContext.tsx');
const demoContext = read('app/demo/DemoModeContext.tsx');
const firestoreGuard = read('app/viewAs/guardedFirestore.ts');
const functionsGuard = read('app/viewAs/guardedFunctions.ts');
const app = read('App.tsx');
const profileDetail = read('app/ProfileGroupDetailScreen.tsx');
const bookings = read('app/BookingsScreen.tsx');
const events = read('app/EventsScreen.tsx');
const requests = read('app/RequestsScreen.tsx');

pass('Showcase duration is exactly 30 minutes', types.includes('30 * 60 * 1000'));
pass('Pulse is not enabled by default', /pulse:\s*false/.test(types));
pass('Showcase session is persisted per account with expiresAt', storage.includes('ACTIVE_SESSION_PREFIX') && storage.includes('activeSessionKey(accountKey)') && session.includes('expiresAt'));
pass('Showcase uses a per-session demo storage key', demoContext.includes('executiveShowcaseDemoStateKey(session.showcaseSessionId)'));
pass('Showcase viewer is a Demo persona, not the real Owner object', session.includes('DEMO_PERSONAS.line_manager') && session.includes('showcaseUser'));
pass('Real Owner currentUser remains separate from showcase viewerUser', session.includes('const viewerUser = showcaseUser || viewAsState?.user || currentUser'));
pass('Owner preview blocks accidental sign-out while assigned accounts can force a clean logout', session.includes("Executive Showcase is active") && read('app/ProfileScreen.tsx').includes('isAssignedShowcaseSession') && read('app/ProfileScreen.tsx').includes('signOutSafely({ force: true })'));
pass('Firestore mutations have a hard Executive Showcase guard', firestoreGuard.includes('assertExecutiveShowcaseProductionAllowed'));
pass('Showcase production guard stays closed until runtime cleanup', runtime.includes('return runtimeState.active;'));
pass('Cloud Functions have a hard Executive Showcase guard', functionsGuard.includes('assertExecutiveShowcaseProductionAllowed'));
pass('Executive Showcase has an Owner control route', app.includes('ExecutiveShowcaseControl'));
pass('Executive Showcase has a persistent top banner', app.includes('<ExecutiveShowcaseBanner'));
pass('Unsafe Employee Management route is showcase-gated', app.includes("blockedDuringExecutiveShowcase(EmployeeManagementScreenBase, 'Employee Management')"));
pass('Requests route is feature-gated', app.includes("withExecutiveShowcaseFeature(NewRequestScreenBase, 'requests'"));
pass('Bookings route is feature-gated', app.includes("withExecutiveShowcaseFeature(BookingsScreenBase, 'bookings'"));
pass('Events route is feature-gated', app.includes("withExecutiveShowcaseFeature(EventsScreenBase, 'events'"));
pass('Dashboard route is feature-gated', app.includes("withExecutiveShowcaseFeature(OperationsDashboardScreenBase, 'dashboard'"));
pass('Schedule route is feature-gated', app.includes("withExecutiveShowcaseFeature(CalendarScreenBase, 'schedule'"));
pass('Education routes are feature-gated', app.includes("withExecutiveShowcaseFeature(EducationalActivitiesScreenBase, 'education'"));
pass('Owner profile exposes Executive Showcase control', profileDetail.includes("key: 'executive-showcase'"));
pass('Demo booking create persists into demo repository', bookings.includes("type: 'create_vacation_booking'"));
pass('Demo booking status persists into demo repository', bookings.includes("type: 'set_vacation_booking_status'"));
pass('Demo shift events persist into demo repository', events.includes("type: 'upsert_shift_event'"));
pass('Showcase requests can approve/reject locally', requests.includes("type: 'set_request_status'"));
pass('Showcase swap approvals update local demo state', requests.includes("type: 'advance_swap'"));

const forbiddenFirestoreNames = ['addDoc', 'setDoc', 'updateDoc', 'deleteDoc', 'writeBatch', 'runTransaction'];
const directWriteImports = [];
for (const full of filesUnder('app')) {
  const relative = path.relative(root, full).replace(/\\/g, '/');
  if (relative === 'app/viewAs/guardedFirestore.ts') continue;
  const source = fs.readFileSync(full, 'utf8');
  for (const match of source.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*['"]firebase\/firestore['"]/g)) {
    const imported = match[1];
    if (forbiddenFirestoreNames.some((name) => new RegExp(`\\b${name}\\b`).test(imported))) {
      directWriteImports.push(relative);
      break;
    }
  }
}
pass('No app screen bypasses guardedFirestore for production mutations', directWriteImports.length === 0);

const directCallableImports = [];
for (const full of filesUnder('app')) {
  const relative = path.relative(root, full).replace(/\\/g, '/');
  if (relative === 'app/viewAs/guardedFunctions.ts') continue;
  const source = fs.readFileSync(full, 'utf8');
  if (/import\s*\{[^}]*\bhttpsCallable\b[^}]*\}\s*from\s*['"]firebase\/functions['"]/.test(source)) {
    directCallableImports.push(relative);
  }
}
pass('No app screen bypasses guardedFunctions for Cloud Functions', directCallableImports.length === 0);


const navigationCoverage = read('scripts/navigation-route-coverage-smoke.ts');
pass('Navigation coverage explicitly classifies Showcase control as internal-only', navigationCoverage.includes("internalOnlyRoutes = new Set(['ExecutiveShowcaseControl'])"));
pass('Shared production route inventory is derived from the navigation matrix', navigationCoverage.includes("sharedRegistered.length === sharedMatrixRows.length"));

console.log(`executive-showcase-safety-smoke: ${assertions} assertions passed`);
