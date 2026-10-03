'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const backend = read('functions/educationalActivities.js');
const home = read('app/HomeScreen.tsx');
const hub = read('app/EducationalActivitiesScreen.tsx');
const educatorHub = read('app/EducatorHubScreen.tsx');
const cards = read('app/educationalActivities/EducationalActivitiesUI.tsx');
const details = read('app/EducationalActivityDetailsScreen.tsx');
const management = read('app/EducationalActivityManagementScreen.tsx');
const managementDetails = read('app/EducationalActivityManagementDetailsScreen.tsx');
const editor = read('app/EducationalActivityEditorScreen.tsx');
const qrDisplay = read('app/EducationalActivityQrDisplayScreen.tsx');
const qrScanner = read('app/EducationalActivityQrScannerScreen.tsx');
const linking = read('app/portal/portalLinking.ts');
const routing = read('app/notifications/notificationRouting.ts');
const indexes = JSON.parse(read('firestore.indexes.json').replace(/^\uFEFF/, ''));
const notificationContract = require('../functions/notificationContract.js');

let assertions = 0;
function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
}

check(home.includes('<EducationalHomeCard'), 'Home renders the premium Educational Activities card.');
check(home.includes("initialTab: educationalSummary?.recommendedTab || 'available'"), 'Home opens the recommended hub tab.');
check(!home.includes("navigation.navigate('EducationalActivityManagement'"), 'Home no longer exposes parallel Education management navigation.');
check(home.includes('ACTION REQUIRED') && home.includes('UP NEXT') && home.includes('MANAGED ENROLLMENT'), 'Home card has distinct action, booking, and managed states.');
check(!home.includes('onSnapshot(') && !home.includes('setInterval('), 'Home card adds no listener or polling loop.');
check((home.match(/loadAvailableEducationalSessions\(/g) || []).length === 1, 'Home summary reuses one existing available-activities request.');

const mainLoadStart = hub.indexOf('const load = useCallback');
const mainLoadEnd = hub.indexOf('const requestLoad = useCallback', mainLoadStart);
const mainLoad = hub.slice(mainLoadStart, mainLoadEnd);
check(!mainLoad.includes('loadSpeakerEducationalActivities'), 'Initial hub load does not read Speaker Activities.');
check(hub.includes("if (activeTab !== 'speaker' || speakerLoaded) return;"), 'Speaker Activities are lazy-loaded only when their tab opens.');
check(!hub.includes('EducationalStudioEntryCard'), 'Employee Education Activities no longer exposes a parallel Studio entry.');
check(educatorHub.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'educator_hub' })"), 'Educator Hub is the visible management entry.');
check(hub.includes('educationalInitialTab(route?.params?.initialTab)'), 'Hub supports smart tab routing.');
check(hub.includes('return rightTime - leftTime;'), 'Completed courses choose the latest representative session.');

check(cards.includes('Automatic enrollment'), 'Available cards identify automatic enrollment.');
check(cards.includes('Managed assignment'), 'Available cards identify manager assignment.');
check(cards.includes('Waitlist available'), 'Available cards identify waitlist capacity.');
check(cards.includes('One registration reserves every required course session.'), 'Course cards explain full-course registration.');
check(!cards.includes('Full Course Registration Available'), 'Cards no longer falsely advertise managed courses as self-bookable.');

check(backend.includes('const summary = home ? (() => {'), 'Backend returns a home summary from the existing availability callable.');
check(backend.includes("recommendedTab: selfBookableSessions.length"), 'Backend recommends Available only when employee action exists.');
check(backend.includes('const bookingScanCap = home ? 120 : MAX_ACTIVE_BOOKINGS_SCAN;'), 'Home booking scan is explicitly bounded.');
check(backend.includes('candidatePriority(left) - candidatePriority(right)'), 'Mandatory self-booking activities receive deterministic priority.');

check(backend.includes("const MANDATORY_ANNOUNCEMENT_TASK_QUEUE_NAME = 'educationalMandatoryAnnouncementTask';"), 'Mandatory publish notifications use a dedicated task queue.');
check(backend.includes('const educationalMandatoryAnnouncementTask = functionsV1.tasks.taskQueue'), 'Mandatory notification task handler is exported by the feature module.');
check(backend.includes("if (activity.data.activityType === 'mandatory'\n      && audienceRevision > notifiedRevision)"), 'Publishing a mandatory activity automatically queues its campaign.');
check(backend.includes("currentActivityData.activityType === 'mandatory' && audienceSnapshot.addedCount > 0"), 'Live-audience additions automatically notify only newly added employees.');
check(backend.includes("mandatoryNotificationStartedBy: actor ? personStableKey(actor) : 'system:mandatory-publish'"), 'Automatic campaigns are auditable as system-started.');
check(backend.includes('if (activeLease && !automatic)'), 'Automatic retries can safely resume the deterministic mandatory campaign.');
check(backend.includes("registrationMode === 'auto_enroll'"), 'Mandatory notification copy is registration-mode aware.');
check(managementDetails.includes('Retry Mandatory Notifications'), 'Manual notification action is clearly presented as retry, not the normal publish flow.');

check(backend.includes('const immediate = preferredScheduleTimeMs <= nowMs;'), 'Bookings made inside 30 minutes receive immediate reminder scheduling.');
check(backend.includes('const scheduleTimeMs = immediate ? nowMs + 1000 : preferredScheduleTimeMs;'), 'Immediate reminders are safely queued just after booking.');
check(backend.includes("|| booking.reminderState === 'completed'"), 'Reminder scheduling cannot overwrite an already completed immediate task.');
check(backend.includes('const remainingMinutes = Math.max('), 'Reminder text computes the true remaining minutes.');
check(backend.includes('STAGED_REMINDER_MAX_PER_RUN = 2000'), 'Long-range reminder staging supports large activities.');
check(backend.includes('.limit(STAGED_REMINDER_MAX_PER_RUN)'), 'The daily staged-reminder read is bounded.');
check(backend.includes('index += STAGED_REMINDER_CONCURRENCY'), 'Staged reminders are dispatched with bounded concurrency.');
check(!backend.includes("if (scheduleTimeMs <= Date.now()) return { state: 'past' };"), 'Late bookings are no longer silently excluded from reminders.');

check(notificationContract.normalizeNotificationType('educational_course_enrollment') === 'educational_activity', 'Course enrollment notifications normalize to the educational route.');
check(notificationContract.allowedTargetRoute('educational_course_enrollment', 'EducationalActivityDetails') === 'EducationalActivityDetails', 'Course enrollment push opens Activity Details.');
check(routing.includes("educational_course_enrollment: 'educational_activity'"), 'Client notification routing matches the backend contract.');

check(details.includes("name: 'EducationalActivities'"), 'Activity Details has a safe hub back fallback.');
check(management.includes("name: 'EducatorHub'"), 'Management list has a safe Educator Hub back fallback.');
check(managementDetails.includes("name: 'EducationalActivityManagement'"), 'Management details return safely to management list.');
check(editor.includes("name: 'EducationalActivityManagement'"), 'Activity editor has a safe management fallback.');
check(qrDisplay.includes("name: 'EducationalActivityManagementDetails'"), 'QR display returns safely to session management.');
check(qrScanner.includes("name: 'EducationalActivityDetails'"), 'QR scanner returns safely to the employee booking.');
check(linking.includes("EducationalActivities: 'education'"), 'Web linking exposes the Educational Activities hub.');
check(linking.includes("path: 'education/activity/:activityId'"), 'Web linking exposes stable Activity Details paths.');

const indexKey = (index) => `${index.collectionGroup}|${index.fields.map((field) => `${field.fieldPath}:${field.order || field.arrayConfig}`).join('|')}`;
const keys = new Set(indexes.indexes.map(indexKey));
const expectedIndexes = [
  'requests|employeeId:ASCENDING|createdAt:DESCENDING',
  'notifications|type:ASCENDING|userId:ASCENDING|createdAt:DESCENDING',
  'notifications|employeeId:ASCENDING|createdAt:DESCENDING',
  'swaps|fromUserId:ASCENDING|createdAt:DESCENDING',
  'swaps|toUserId:ASCENDING|createdAt:DESCENDING',
  'educationalActivityBookings|employeeIdNormalized:ASCENDING|startsAt:DESCENDING',
];
expectedIndexes.forEach((key) => check(keys.has(key), `Index manifest preserves deployed index: ${key}`));
check(!indexes.indexes.some((index) => index.fields.some((field) => field.fieldPath === 'hasRegularSeat')), 'Only the obsolete hasRegularSeat index remains absent locally.');

console.log(`Educational navigation and notification hotfix smoke passed: ${assertions} assertions.`);
