import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'functions', 'educationalActivities.js'), 'utf8').replace(/\r\n/g, '\n');
const service = fs.readFileSync(
  path.join(root, 'app', 'educationalActivities', 'educationalActivityService.ts'),
  'utf8',
);
const backendModule = require(path.join(root, 'functions', 'educationalActivities.js'));
const governance = require(path.join(root, 'functions', 'educationalActivitiesGovernance.js'));
const recipientLoader = backend.slice(
  backend.indexOf('async function notificationRecipients'),
  backend.indexOf('async function writeOperationalNotifications'),
);

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(backendModule.normalizeEmployeeId('001306') === '1306', 'Notification compatibility keeps the legacy ID adapter.');
check(backend.includes('recipientEmployeeId: recipientIdentity.employeeIdExact'), 'Notifications write the exact recipient field.');
check(backend.includes('recipientAuthUid: recipientIdentity.authUid || null'), 'Notifications write stable auth identity.');
check(backend.includes('recipientEmployeeDocumentId: recipientIdentity.employeeDocumentId || null'), 'Notifications write stable document identity.');
check(backend.includes('recipientEmployeeIdExact: recipientIdentity.employeeIdExact'), 'Notifications preserve the exact Employee ID.');
check(backend.includes('recipientIdentitySchemaVersion: IDENTITY_SCHEMA_VERSION'), 'New notifications use identity schema version 2.');
check(backend.includes('const recipients = new Map()'), 'Operational recipients are deduplicated by stable identity.');
check(
  governance.personDedupeKey(governance.personIdentity({
    authUid: 'auth-zero',
    employeeDocumentId: 'doc-zero',
    employeeIdExact: '00123',
    identitySchemaVersion: 2,
  }, { forWrite: false }))
    !== governance.personDedupeKey(governance.personIdentity({
      authUid: 'auth-plain',
      employeeDocumentId: 'doc-plain',
      employeeIdExact: '123',
      identitySchemaVersion: 2,
    }, { forWrite: false })),
  'Recipients 00123 and 123 remain distinct.',
);
check(
  recipientLoader.includes("where(sessionId ? 'sessionId' : 'activityId'")
    && !recipientLoader.includes(".where('status', 'in'"),
  'Operational notification recipient loading includes active regular and Extra records without a type-only filter.',
);
check(
  backend.includes('ACTIVE_BOOKING_STATUSES.has(value.status)')
    && backend.includes('addRecipient(value)'),
  'Only active booking recipients are selected through the stable identity adapter.',
);
check(backend.includes('normalizePeople(activityData.speakers)'), 'Internal Speakers receive operational notifications.');
check(backend.includes('addRecipient(activityData.organizer || {})'), 'Organizer receives operational notifications.');
check(!backend.includes('normalizeExternalSpeakers(activityData.externalSpeakers)'), 'External Speaker metadata is never a notification recipient.');
check(backend.includes("type: 'educational_attendance_request'"), 'Attendance Request decisions notify the employee.');
check(backend.includes("'Your Attendance Request was approved.'"), 'Approval has an employee notification.');
check(backend.includes("'Your Attendance Request was not approved.'"), 'Rejection has an employee notification.');
check(backend.includes("type: 'educational_session_cancelled'"), 'Session cancellation has a notification type.');
check(backend.includes("type: 'educational_activity_cancelled'"), 'Activity cancellation has a notification type.');
check(backend.includes("eventType: 'educational_activity_updated'"), 'Delivery changes have an operational notification.');
check(
  backend.includes("const deliveryChanged = ['deliveryMode', 'location', 'meetingLink'].some"),
  'Delivery Mode, Location, and Meeting Link share the update notification rule.',
);
check(
  backend.includes("deterministicId(\n        eventType,")
    && backend.includes("deterministicId(\n          'educational_session_cancelled'"),
  'Operational notification IDs are deterministic across retries.',
);
check(backend.includes('.orderBy(admin.firestore.FieldPath.documentId(), \'asc\')') && backend.includes('scanned < 10000'), 'Notification recipient reads are paginated and bounded.');
check(!recipientLoader.includes('.limit(500)'), 'Operational notifications have no silent 500-recipient truncation.');
check(service.includes('if (isEducationalDemoUser(user)) return recordDemoEducationalAction'), 'Demo notification actions remain local.');
check(
  service.indexOf('if (isEducationalDemoUser(user)) return recordDemoEducationalAction')
    < service.indexOf("return callEducational('sendEducationalMandatoryAnnouncement'"),
  'Demo notification branch exits before the production callable.',
);

console.log(`Educational Activities notification smoke passed: ${assertions} assertions.`);
