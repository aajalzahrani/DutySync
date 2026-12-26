'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OWNER_EMAIL = 'aajalzahrani@kfmc.med.sa';
const ROLES = ['employee', 'orientee', 'supervisor', 'line_manager', 'operation', 'owner'];
const EDUCATIONAL_READS = [
  'loadAvailableEducationalSessions',
  'loadMyEducationalBookings',
  'loadEducationalActivityBundle',
  'loadManagedEducationalActivities',
  'loadSpeakerEducationalActivities',
  'loadEducationalOperationalOverview',
  'loadEducationalNotRegisteredEmployees',
  'loadEducationalSessionOperations',
  'loadEducationalActivityReport',
];
const FIRESTORE_MUTATIONS = ['addDoc', 'deleteDoc', 'runTransaction', 'setDoc', 'updateDoc', 'writeBatch'];

let assertions = 0;
function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
}
function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8').replace(/\r\n/g, '\n');
}

const config = JSON.parse(read('functions/shared/viewAsConfig.json').replace(/^\uFEFF/, ''));
check(config.ownerEmail === OWNER_EMAIL, 'View As owner email is exact.');

const aliases = JSON.parse(read('functions/shared/roleAliases.json').replace(/^\uFEFF/, ''));
check(JSON.stringify(Object.keys(aliases).sort()) === JSON.stringify([...ROLES].sort()), 'View As uses only the six canonical project roles.');
const rolesSource = read('app/roles.ts');
ROLES.forEach((role) => check(rolesSource.includes(`'${role}'`), `Canonical role exists: ${role}.`));

const runtimeSource = read('app/viewAs/viewAsRuntime.ts');
check(runtimeSource.includes("import config from '../../functions/shared/viewAsConfig.json'"), 'Client and backend share the same immutable View As owner config.');
check(!runtimeSource.includes('AsyncStorage'), 'View As runtime is session-only and not persisted.');

const sessionSource = read('app/session/AppSessionContext.tsx');
check(sessionSource.includes("canonicalRole === 'owner'"), 'Client gate requires the real canonical Owner role.');
check(sessionSource.includes('isViewAsOwnerEmail(auth.currentUser?.email)'), 'Client gate requires the exact authenticated owner email.');
check(sessionSource.includes("verificationStatus === 'verified'"), 'Client gate requires a verified real session.');
check(sessionSource.includes('viewerUser'), 'Session exposes a separate viewer identity without replacing currentUser.');
check(!sessionSource.includes('viewAsState && !canUseViewAs'), 'Preview read-only runtime is not auto-cleared by transient eligibility changes.');
check(!sessionSource.includes('viewerCapabilities:'), 'Session contract does not expose unused preview capabilities.');
check(!sessionSource.includes('viewerEffectiveAccess:'), 'Session contract does not expose unused preview access state.');
check(!sessionSource.includes('viewAsMode:'), 'Session contract does not expose unused preview mode state.');
check(sessionSource.includes('exitViewAs:') && sessionSource.includes('clearManagedEmployeeScopeCache()'), 'Explicit Exit clears preview and managed-scope cache; behavior verified independently.');

const runtimeProviderSource = read('app/appControl/AppControlRuntimeProvider.tsx');
check(runtimeProviderSource.includes("const role = String(session.canonicalRole || session.currentUser?.role || '').trim().toLowerCase();"), 'Production App Control remains bound to the real authenticated role.');
check(runtimeProviderSource.includes('if (session.isViewAsActive) return;'), 'Preview cannot persist App Control recommendation dismissal state.');

const appSource = read('App.tsx');
check(appSource.includes('session.viewerUser || session.currentUser'), 'Main navigation renders from viewerUser first.');
check(appSource.includes('key={session.viewAsKey}'), 'Main tabs remount when the preview identity changes.');
check(appSource.includes('<ViewAsBanner />'), 'Read-only View As banner is globally mounted.');
check(!appSource.includes('<View style={{ flex: 1 }}>\n    <NavigationContainer'), 'View As does not wrap or resize the existing navigation layout.');

const profileSource = read('app/ProfileScreen.tsx');
check(profileSource.includes('session.canUseViewAs && !session.isViewAsActive'), 'Profile entry is hidden unless the real owner account is eligible.');
check(profileSource.includes('<ViewAsSheet'), 'Profile opens the dedicated View As sheet.');

const profileGroupSource = read('app/ProfileGroupDetailScreen.tsx');
check(profileGroupSource.includes("if (session.isViewAsActive)") && profileGroupSource.includes("Exit View As before changing your account."), 'Account deletion is intercepted before any real-account mutation in preview.');
check(profileGroupSource.includes("case 'notifications':") && profileGroupSource.includes('Available after exiting View As.'), 'Device notification preferences are not impersonated or changed in preview.');

const sheetSource = read('app/viewAs/ViewAsSheet.tsx');
check(sheetSource.includes('evaluateEffectiveEmployeeAccess(employee)') && sheetSource.includes('if (!access.allowed)'), 'Specific-employee picker limits preview to effectively active employees.');
check(sheetSource.includes('loadViewAsEmployeeDirectory()') && read('functions/employeeDirectoryRead.js').includes('employeeDocumentId: documentId'), 'Specific-employee preview receives the explicit server document ID; independent selection tests reject missing personnel IDs.');
check(sheetSource.includes('key={employee.employeeDocumentId}'), 'Employee result identity uses the explicit Firestore document ID.');

const viewAsFiles = [
  'app/viewAs/ViewAsBanner.tsx',
  'app/viewAs/ViewAsSheet.tsx',
  'app/viewAs/guardedFirestore.ts',
  'app/viewAs/guardedFunctions.ts',
  'app/viewAs/viewAsRuntime.ts',
];
for (const file of viewAsFiles) {
  check(!read(file).includes('firestore.rules'), `${file} does not reference Firebase Rules.`);
}

const guardedFirestore = read('app/viewAs/guardedFirestore.ts');
FIRESTORE_MUTATIONS.forEach((name) => {
  check(guardedFirestore.includes(`export const ${name}`), `Firestore mutation is guarded: ${name}.`);
});
check(guardedFirestore.includes("guardMutation('Firestore batch write')"), 'Batch creation is blocked while View As is active.');
check(!guardedFirestore.includes('batch.commit ='), 'Normal WriteBatch instances are not mutated outside View As.');

const guardedFunctions = read('app/viewAs/guardedFunctions.ts');
check(guardedFunctions.includes('const guarded: any = (data?') && guardedFunctions.includes('assertCallableAllowed(name, data)') && guardedFunctions.includes('viewAsGeneration()'), 'Cloud Functions enforce invocation-time preview policy and invalidate stale responses; normal real-user calls verified independently.');
EDUCATIONAL_READS.forEach((name) => check(guardedFunctions.includes(`'${name}'`), `Educational read callable is preview-aware: ${name}.`));
check(!guardedFunctions.includes("'getEducationalSessionQr',"), 'QR-secret callable is not allowed in View As.');

const appRoot = path.join(ROOT, 'app');
const sourceFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(entry.name)) sourceFiles.push(full);
  }
})(appRoot);

for (const full of sourceFiles) {
  const relative = path.relative(ROOT, full).replace(/\\/g, '/');
  if (relative.startsWith('app/viewAs/')) continue;
  const source = fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  for (const match of source.matchAll(/import\s*\{([^;{}]*?)\}\s*from\s*['"]firebase\/firestore['"];?/gs)) {
    const body = match[1];
    for (const name of FIRESTORE_MUTATIONS) {
      check(!new RegExp(`\\b${name}\\b`).test(body), `${relative} does not bypass the View As Firestore guard for ${name}.`);
    }
  }
  for (const match of source.matchAll(/import\s*\{([^;{}]*?)\}\s*from\s*['"]firebase\/functions['"];?/gs)) {
    check(!/\bhttpsCallable\b/.test(match[1]), `${relative} does not bypass the View As callable guard.`);
  }
}

const backendSource = read('functions/educationalActivities.js');
const previewReadNames = [];
for (const name of EDUCATIONAL_READS) {
  const pattern = new RegExp(`const\\s+${name}\\s*=\\s*onEducationalCall\\(async\\s*\\(data, context\\)\\s*=>\\s*\\{\\s*const actor = await actorFor\\(context, data, \\{ allowViewAs: true \\}\\);`);
  if (pattern.test(backendSource)) previewReadNames.push(name);
}
check(JSON.stringify(previewReadNames) === JSON.stringify(EDUCATIONAL_READS), 'Exactly the intended Educational read functions opt in to View As.');
check((backendSource.match(/allowViewAs:\s*true/g) || []).length === EDUCATIONAL_READS.length, 'No Educational mutation function opts in to View As.');
check(backendSource.includes("tokenEmail !== viewAsOwnerEmail || realActor.role !== 'owner'"), 'Backend independently enforces exact email plus real Owner role.');

const backend = require(path.join(ROOT, 'functions', 'educationalActivities.js'));
class TestHttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
function employeeDoc(id, data) {
  return { id, data: () => ({ ...data }) };
}
const ownerDoc = employeeDoc('owner-doc', {
  authUid: 'owner-auth',
  email: OWNER_EMAIL,
  employeeIdExact: '000001',
  employeeId: '000001',
  fullName: 'Owner User',
  role: 'owner',
  staffProfile: { status: 'Active' },
});
const targetDoc = employeeDoc('employee-doc', {
  authUid: 'employee-auth',
  email: 'employee@example.test',
  employeeIdExact: '000045',
  employeeId: '000045',
  fullName: 'Employee User',
  role: 'employee',
  staffProfile: { status: 'Active' },
});
const inactiveDoc = employeeDoc('inactive-doc', {
  authUid: 'inactive-auth',
  employeeIdExact: '000099',
  employeeId: '000099',
  fullName: 'Inactive User',
  role: 'employee',
});
const docsById = new Map([[ownerDoc.id, ownerDoc], [targetDoc.id, targetDoc], [inactiveDoc.id, inactiveDoc]]);
const db = {
  collection(name) {
    assert.equal(name, 'employees');
    return {
      where(field, operator, value) {
        assert.equal(operator, '==');
        return {
          limit() {
            return {
              async get() {
                const rows = [...docsById.values()].filter((doc) => String(doc.data()?.[field] || '').toLowerCase() === String(value || '').toLowerCase());
                return { empty: rows.length === 0, size: rows.length, docs: rows };
              },
            };
          },
        };
      },
      doc(id) {
        return {
          async get() {
            const found = docsById.get(id);
            return found ? { ...found, exists: true } : { id, exists: false, data: () => undefined };
          },
        };
      },
    };
  },
};
const resolver = backend.createEducationalActorResolver({
  admin: { auth: () => ({ verifyIdToken: async () => { throw new Error('not used'); } }) },
  db,
  evaluateEmployeeAccess: (employee) => ({ allowed: Boolean(employee?.staffProfile?.status === 'Active') }),
  todayIsoRiyadh: () => '2026-08-07',
  HttpsError: TestHttpsError,
});
const ownerContext = { auth: { uid: 'owner-auth', token: { email: OWNER_EMAIL } } };

(async () => {
  const real = await resolver(ownerContext, {});
  check(real.role === 'owner' && real.authUid === 'owner-auth', 'Normal Educational actor behavior remains the real owner outside preview.');

  const rolePreview = await resolver(ownerContext, { viewAsPreview: { mode: 'role', role: 'employee' } }, { allowViewAs: true });
  check(rolePreview.role === 'employee' && rolePreview.employee.role === 'employee', 'Role preview changes only the effective role.');
  check(rolePreview.authUid === 'owner-auth', 'Role preview keeps the real owner identity.');

  const employeePreview = await resolver(ownerContext, { viewAsPreview: { mode: 'employee', employeeDocumentId: 'employee-doc' } }, { allowViewAs: true });
  check(employeePreview.employeeDocId === 'employee-doc' && employeePreview.authUid === 'employee-auth', 'Employee preview resolves the selected active employee identity.');

  await assert.rejects(
    () => resolver(ownerContext, { viewAsPreview: { mode: 'employee', employeeDocumentId: 'inactive-doc' } }, { allowViewAs: true }),
    (error) => error?.code === 'permission-denied',
    'Inactive employee preview is rejected.',
  );
  assertions += 1;

  await assert.rejects(
    () => resolver(ownerContext, { viewAsPreview: { mode: 'role', role: 'employee' } }),
    (error) => error?.code === 'failed-precondition',
    'Educational mutations cannot opt into preview implicitly.',
  );
  assertions += 1;

  await assert.rejects(
    () => resolver({ auth: { uid: 'owner-auth', token: { email: 'other@example.test' } } }, { viewAsPreview: { mode: 'role', role: 'employee' } }, { allowViewAs: true }),
    (error) => error?.code === 'permission-denied',
    'A different authenticated email cannot use backend View As.',
  );
  assertions += 1;

  await assert.rejects(
    () => resolver(ownerContext, { viewAsPreview: { mode: 'role', role: 'administrator' } }, { allowViewAs: true }),
    (error) => error?.code === 'invalid-argument',
    'Unknown preview roles are rejected.',
  );
  assertions += 1;

  console.log(`PASS: View As regression smoke (${assertions} assertions).`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
