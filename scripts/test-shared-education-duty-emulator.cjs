'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const load = file => require(path.resolve(process.argv[2], file));
const admin = createRequire(require.resolve('../functions/package.json'))('firebase-admin');
const project = 'demo-dutysync-education-duty';
assert.equal(process.env.GCLOUD_PROJECT, project);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
admin.initializeApp({ projectId: project });
const db = admin.firestore();
const { createEducatorHubHandler } = load('educatorHub.js');
const { createEducationalActivitiesFunctions } = load('educationalActivities.js');
const { createEducationCoverageCallable } = load('educationCoverageCallable.js');
const { canonicalEmployeeId, evaluateEmployeeAccess } = load('employeeIdentity.js');
const { isEducation9DCode } = load('shared/domain/scheduleCodes.js');

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function run() {
  const employeeId = '90052';
  const uid = 'fixture-education-uid';
  const date = '2026-12-18';
  const slot = { employeeId, employeeIdNormalized: employeeId, employeeName: 'Synthetic', shiftCode: '9D1' };
  const actor = { employeeId, employeeIdNormalized: employeeId, authUid: uid, role: 'employee', isActive: true };
  const version = randomUUID();
  const dataset = db.doc('scheduleDatasets/' + version);
  const control = db.doc('scheduleImportCutover/current');
  const gateway = db.doc('scheduleImportManifests/current');
  const employee = db.doc('employees/' + employeeId);
  const days = ['2026-12-13', '2026-12-14', '2026-12-15'];
  const day = (onDutyStaffDay = []) => ({
    onDutyStaffDay, onDutyStaffNight: [], coverageStaff: [], orienteeStaff: [],
  });
  const batch = db.batch();
  batch.set(employee, actor);
  batch.set(dataset, { status: 'committed', family: 'roster' });
  batch.set(control, { mode: 'versioned', revision: 1 });
  batch.set(gateway, { schema: 1, sequence: 1, families: { roster: { version } } });
  batch.set(dataset.collection('rosterDailyCoverage').doc(date + '_cc'), day());
  for (const dateKey of days) batch.set(dataset.collection('rosterDailyCoverage').doc(dateKey + '_cc'), day([slot]));
  await batch.commit();
  const options = { admin, db, HttpsError, canonicalEmployeeId, normalizeRole: value => value,
    todayIsoRiyadh: () => date, evaluateEmployeeAccess, isEducation9DCode };
  const hub = createEducatorHubHandler(options);
  const context = { auth: { uid, token: {} } };
  const access = await hub({ action: 'access' }, context);
  assert.equal(access.reason, 'education_9d');
  assert.equal(access.weekendEducationEligibility.education9DDays, 3);
  await hub({ action: 'education_coverage' }, context);
  const coverage = createEducationCoverageCallable({ ...options,
    normalizeCallableInvocation: (payload, context) => ({ payload, context }) });
  await coverage({}, context);
  const functions = { https: { HttpsError, onCall: handler => handler } };
  const builder = {
    https: functions.https, tasks: { taskQueue: () => ({ onDispatch: h => h }) },
    pubsub: { schedule: () => ({ timeZone: () => ({ onRun: h => h }) }) },
  };
  const education = createEducationalActivitiesFunctions({ ...options, functions,
    functionsV1: { ...builder, runWith: () => builder },
    resolveEducatorHubAccess: (ctx, payload) => hub({ ...payload, action: 'access' }, ctx),
  });
  const managed = await education.loadManagedEducationalActivities({ data: {}, auth: context.auth });
  assert.ok(Array.isArray(managed.activities));
  await dataset.collection('rosterDailyCoverage').doc(days[1] + '_cc').set(day());
  await assert.rejects(() => education.loadManagedEducationalActivities({ data: {}, auth: context.auth }), { code: 'permission-denied' });
  await dataset.update({ status: 'building' });
  await assert.rejects(() => hub({ action: 'access' }, context), { code: 'SCHEDULE_GENERATION_UNAVAILABLE' });
  await control.set({ mode: 'legacy', revision: 2 });
  await db.collection('rosterDailyCoverage').doc(date + '_cc').set(day([slot]));
  assert.equal((await hub({ action: 'access' }, context)).reason, 'education_9d');
  await employee.update({ isActive: false });
  await assert.rejects(() => hub({ action: 'access' }, context), { code: 'permission-denied' });
  console.log(JSON.stringify({ status: 'PASS', exactServingSourceOverlay: true, educationHub: true,
    managementCallable: true, coverageAction: true, dedicatedPinnedCoverageCallable: true, weekendThreeDayRule: true,
    incompleteGenerationRejected: true, inactiveAccountDenied: true, legacyFallback: true }));
}

run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.terminate());
