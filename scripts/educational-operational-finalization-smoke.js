const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let assertions = 0;
function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8').replace(/^\uFEFF/, '');
}
function check(value, message) {
  assertions += 1;
  if (!value) throw new Error(message);
}

const educatorHub = read('app/EducatorHubScreen.tsx');
const home = read('app/HomeScreen.tsx');
const management = read('app/EducationalActivityManagementDetailsScreen.tsx');
const service = read('app/educationalActivities/educationalActivityService.ts');
const types = read('app/educationalActivities/educationalActivityTypes.ts');
const backend = read('functions/educationalActivities.js');
const indexes = JSON.parse(read('firestore.indexes.json'));

check(educatorHub.includes("['owner', 'education_9d', 'employee_8994'].includes(accessReason)"), 'Educator Hub exposes global Activity management only to the intended non-weekend access reasons.');
check(!home.includes("navigation.navigate('EducationalActivityManagement'"), 'Home no longer exposes a parallel Activity management path.');
check(backend.includes("new Set(['owner', 'employee_8994', 'education_9d'])"), 'Backend management authority matches the Educator Hub access contract without Weekend Duty.');
check(home.includes('<EducationalHomeCard'), 'The premium Educational Home card remains mounted.');
check(home.includes("initialTab: educationalSummary?.recommendedTab || 'available'"), 'Home routes to the recommended Educational tab.');

check(management.includes('<RegistrationCoverageCard'), 'Management renders the premium registration coverage card.');
check(management.includes('Not Registered Employees'), 'Not Registered opens a dedicated employee review experience.');
check(management.includes('Tap to review names and employee IDs'), 'The Not Registered metric is explicitly actionable.');
check(management.includes('Waiting for a seat'), 'Waitlisted employees are nested under Not Registered.');
check(!management.includes('Outside Target'), 'Outside Target is intentionally excluded from the management summary.');
check(management.includes('<EducationalOperationalStatusCard'), 'Management renders delivery health for notifications and reminders.');
check(management.includes('30-minute reminders'), 'Reminder health is visible in the management dashboard.');
check(management.includes('onSubmitEditing={onApplySearch}'), 'Employee search runs only on explicit submission.');
check(management.includes('Load More Employees'), 'The Not Registered list is paginated.');

check(service.includes('loadEducationalOperationalOverview'), 'Client service exposes the operational overview callable.');
check(service.includes('loadEducationalNotRegisteredEmployees'), 'Client service loads Not Registered employees only on demand.');
check(types.includes('EducationalOperationalOverview'), 'Operational overview has a typed client contract.');
check(types.includes('EducationalNotRegisteredPage'), 'Not Registered pagination has a typed client contract.');

check(backend.includes("const loadEducationalOperationalOverview = onEducationalCall"), 'Backend exposes an authenticated operational overview.');
check(backend.includes("const loadEducationalNotRegisteredEmployees = onEducationalCall"), 'Backend exposes an authenticated Not Registered list.');
check(backend.includes("if (!await canManageActivitySafe(actor))"), 'Operational data remains manager-scoped.');
check(backend.includes('.count().get()'), 'Operational counters use Firestore aggregation reads instead of document scans.');
check(backend.includes(".where('reminderState', '==', state)"), 'Reminder health uses indexed state counts.');
check(backend.includes(".where('requestType', '==', 'waitlist')"), 'Waitlist counts are isolated from extra-attendance requests.');
check(backend.includes('loadAudienceSnapshotMembers(activity, revision)'), 'Not Registered is based on the authoritative audience revision.');
check(backend.includes(".where('status', 'in', Array.from(ACTIVE_BOOKING_STATUSES))"), 'Not Registered excludes employees with active registration only.');
check(backend.includes('operationalCoverageCache'), 'Short-lived server cache avoids repeated page scans without persistent writes.');

function hasIndex(collectionGroup, fields) {
  return indexes.indexes.some((index) => index.collectionGroup === collectionGroup
    && fields.every(([fieldPath, mode]) => index.fields.some((field) => (
      field.fieldPath === fieldPath && (field.order === mode || field.arrayConfig === mode)
    ))));
}
check(hasIndex('educationalActivityBookings', [['activityId', 'ASCENDING'], ['status', 'ASCENDING']]), 'Active registration coverage index exists.');
check(hasIndex('educationalActivityBookings', [['activityId', 'ASCENDING'], ['reminderState', 'ASCENDING']]), 'Reminder health index exists.');
check(hasIndex('educationalActivityAttendanceRequests', [['activityId', 'ASCENDING'], ['requestType', 'ASCENDING'], ['status', 'ASCENDING']]), 'Waitlist coverage index exists.');

console.log(`Educational operational finalization smoke passed: ${assertions} assertions.`);
