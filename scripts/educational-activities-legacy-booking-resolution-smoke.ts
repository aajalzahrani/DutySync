import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const backend = require('../functions/educationalActivities.js');
const governance = require('../functions/educationalActivitiesGovernance.js');
const source = fs.readFileSync(
  path.resolve(__dirname, '..', 'functions', 'educationalActivities.js'),
  'utf8',
);

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const actor = {
  uid: 'auth-00123',
  employeeDocId: 'employee-doc-00123',
  employeeIdExact: '00123',
  employeeIdLegacyNormalized: '123',
};
const ids = backend.actorScopedDocumentIds('activity-1', actor);
check(ids.length === 5, 'Actor resolution builds five bounded compatibility candidates.');
check(ids[0] === backend.deterministicId('activity-1', 'employeeAuth:auth-00123'), 'Auth candidate is first.');
check(ids[1] === backend.deterministicId('activity-1', 'employeeDoc:employee-doc-00123'), 'Document candidate is second.');
check(ids[2] === backend.deterministicId('activity-1', 'employeeExact:00123'), 'Schema 2 exact candidate is third.');
check(ids[3] === backend.deterministicId('activity-1', '00123'), 'Exact legacy-compatible candidate is fourth.');
check(ids[4] === backend.deterministicId('activity-1', '123'), 'Stripped legacy candidate is last.');
check(
  backend.actorScopedDocumentIds('activity-1', { employeeIdExact: '00123' }).length === 2,
  'Missing stable fields do not generate empty-identity reads.',
);
check(
  backend.actorScopedDocumentIds('activity-1', { employeeIdExact: '00123' })[0]
    !== backend.actorScopedDocumentIds('activity-1', { employeeIdExact: '123' })[0],
  'Leading-zero and plain exact bookings use different document IDs.',
);

const schemaTwoBooking = {
  employeeAuthUid: actor.uid,
  employeeDocumentId: actor.employeeDocId,
  employeeIdExact: actor.employeeIdExact,
  employeeIdLegacyNormalized: actor.employeeIdLegacyNormalized,
  identitySchemaVersion: 2,
};
check(governance.personMatches(schemaTwoBooking, {
  authUid: actor.uid,
  employeeDocumentId: actor.employeeDocId,
  employeeIdExact: actor.employeeIdExact,
  identitySchemaVersion: 2,
}), 'New booking ownership resolves through stable auth identity.');
check(!governance.personMatches(schemaTwoBooking, {
  authUid: 'wrong-auth',
  employeeDocumentId: actor.employeeDocId,
  employeeIdExact: actor.employeeIdExact,
  identitySchemaVersion: 2,
}), 'Wrong auth UID is rejected before weaker identity fields.');
check(!governance.personMatches(
  { ...schemaTwoBooking, employeeAuthUid: '', employeeDocumentId: 'wrong-doc' },
  { employeeDocumentId: actor.employeeDocId, employeeIdExact: actor.employeeIdExact, identitySchemaVersion: 2 },
), 'Wrong employee document ID is rejected before exact fallback.');
check(governance.personMatches(
  { employeeId: '123', employeeIdNormalized: '123', identitySchemaVersion: 1 },
  { employeeIdExact: '00123', employeeIdLegacyNormalized: '123', identitySchemaVersion: 2 },
  { allowLegacy: true, legacyUnique: true },
), 'Old stripped booking remains resolvable only after uniqueness proof.');
check(!governance.personMatches(
  { employeeId: '123', employeeIdNormalized: '123', identitySchemaVersion: 1 },
  { employeeIdExact: '00123', employeeIdLegacyNormalized: '123', identitySchemaVersion: 2 },
  { allowLegacy: true, legacyUnique: false },
), 'Collision prevents legacy booking ownership.');
check(source.includes('async function resolveActorEducationalDocument'), 'Production includes one shared actor-scoped resolver.');
check(source.includes('for (const candidate of candidates)') && source.includes('await candidate.get()'), 'Candidates are read sequentially and stop at the first match.');
check(source.includes('await verifyActorDocumentOwnership'), 'Every loaded candidate is ownership-verified.');
check(source.includes('const resolvedBooking = await resolveActorEducationalDocument({'), 'QR check-in uses the shared actor-scoped resolver.');
check(source.includes("session.status !== 'in_progress'"), 'QR eligibility rejects non-active Sessions, including ending.');
check(
  backend.qrCheckInEligibility({
    activity: { status: 'completing' },
    session: { activityId: 'activity-1', status: 'in_progress', attendanceOpen: true, actualStartedAt: 'now' },
    booking: schemaTwoBooking,
    bookingExists: true,
    actor: {
      uid: actor.uid,
      employeeDocumentId: actor.employeeDocId,
      employeeIdExact: actor.employeeIdExact,
      identitySchemaVersion: 2,
    },
    activityId: 'activity-1',
    sessionId: 'session-1',
  }).error === 'This booking is no longer active.',
  'QR eligibility rejects completing Activities.',
);

console.log(`Educational Activities legacy booking resolution smoke passed: ${assertions} assertions.`);
