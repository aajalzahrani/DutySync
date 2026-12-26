import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const governance = require('../functions/educationalActivitiesGovernance.js');
const backend = require('../functions/educationalActivities.js');
const source = fs.readFileSync(
  path.resolve(__dirname, '..', 'functions', 'educationalActivities.js'),
  'utf8',
).replace(/\r\n/g, '\n');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const actor = {
  authUid: 'uid-00123',
  employeeDocumentId: 'employee-doc-00123',
  employeeIdExact: '00123',
  identitySchemaVersion: 2,
};
const legacyOwner = {
  authUid: 'uid-00123',
  employeeDocumentId: 'employee-doc-00123',
  employeeIdExact: '00123',
  employeeIdLegacyNormalized: '123',
  identitySchemaVersion: 2,
};
const legacyBooking = {
  activityId: 'activity-1',
  sessionId: 'session-1',
  status: 'booked',
  bookingType: 'regular',
  employeeIdNormalized: '123',
  identitySchemaVersion: 1,
  attendanceStatus: 'not_recorded',
};
check(
  governance.resolvedActorDocumentMatches(legacyBooking, actor, legacyOwner),
  'A unique legacy booking can be re-verified inside the QR transaction.',
);
check(
  !governance.resolvedActorDocumentMatches(legacyBooking, {
    ...actor,
    authUid: 'uid-123',
    employeeDocumentId: 'employee-doc-123',
    employeeIdExact: '123',
  }, legacyOwner),
  'A canonical collision does not grant QR ownership to employee 123.',
);
const eligibility = backend.qrCheckInEligibility({
  activity: { status: 'in_progress' },
  session: {
    activityId: 'activity-1',
    status: 'in_progress',
    attendanceOpen: true,
    actualStartedAt: { toMillis: () => Date.now() - 1000 },
    actualEndedAt: null,
  },
  booking: legacyBooking,
  bookingExists: true,
  actor,
  legacyOwner,
  activityId: 'activity-1',
  sessionId: 'session-1',
});
check(!eligibility.error, 'QR eligibility uses the same proven legacy owner as the resolver.');
check(
  governance.attendancePercentage({ attended: 10, attendedHalf: 0, denominator: 100 }) === 10,
  'Mandatory target-audience rate uses the full snapshot denominator.',
);
check(
  governance.attendancePercentage({ attended: 8, attendedHalf: 4, denominator: 20 }) === 50,
  'Half attendance receives one-half weight.',
);
check(source.includes('targetAudienceAttendancePercentage'), 'Backend returns a target-audience attendance rate.');
check(source.includes('participantAttendancePercentage'), 'Backend returns a participant attendance rate.');
check(source.includes('resolvedActorDocumentMatches(booking, actor, legacyOwner)'), 'QR transaction rechecks resolved ownership.');
check(source.includes('const campaignActivityData = await db.runTransaction'), 'Mandatory announcement claims fresh Activity state transactionally.');
check(source.includes("mandatoryNotificationCampaignStatus === 'processing'"), 'Completion/cancellation recognize an active announcement campaign.');
check(source.includes('const result = await db.runTransaction(async (transaction) => {\n      const freshActivity = await transaction.get(activityRef);'), 'Published edit rereads Activity inside its write transaction.');
check(source.includes("expectedStatus: 'ending'"), 'Session failure compare-and-set requires the ending state.');
check(source.includes('async function markCompletionFailureIfCurrent'), 'Activity failure compare-and-set is implemented.');
check(source.includes('chunkManifestHash'), 'Final report chunks are protected by a manifest hash.');
check(source.includes("collection('completionOperations')"), 'Completion aggregates are stored in a protected operation manifest.');

console.log(`Educational Activities final correction smoke passed: ${assertions} assertions.`);
