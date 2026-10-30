import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  notificationMatchesCurrentEntity,
  resolveNotificationRoute,
  type PendingNotificationResponse,
} from '../app/notifications/notificationRouting';

const ROOT = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

const app = read('App.tsx');
const home = read('app/HomeScreen.tsx');
const requests = read('app/RequestsScreen.tsx');
const profile = read('app/ProfileScreen.tsx');
const educatorHub = read('app/EducatorHubScreen.tsx');
const service = read('app/educationalActivities/educationalActivityService.ts');
const authCoordinator = read('app/educationalActivities/educationalActivityAuth.ts');
const domain = read('app/educationalActivities/educationalActivityDomain.ts');
const attendanceQr = read('app/educationalActivities/educationalAttendanceQr.ts');
const backend = read('functions/educationalActivities.js');
const functionsIndex = read('functions/index.js');
const routing = read('app/notifications/notificationRouting.ts');
const responseCoordinator = read('app/notifications/NotificationResponseCoordinator.tsx');
const targetValidation = read('app/notifications/notificationTargetValidation.ts');
const qrDisplay = read('app/EducationalActivityQrDisplayScreen.tsx');
const activityDetails = read('app/EducationalActivityDetailsScreen.tsx');
const managementDetails = read('app/EducationalActivityManagementDetailsScreen.tsx');
const educationalUi = read('app/educationalActivities/EducationalActivitiesUI.tsx');
const rules = read('firestore.rules');
const indexes = JSON.parse(read('firestore.indexes.json').replace(/^\uFEFF/, ''));
const pkg = JSON.parse(read('package.json'));

check(app.includes('EducationalActivitiesScreen'), 'Educational Activities employee page is registered.');
check(app.includes('EducationalActivityManagementScreen'), 'Educational Activities management page is registered.');
check(app.includes('EducationalActivityQrScannerScreen'), 'QR scanner is registered.');
check(app.includes('EducationalActivityQrDisplayScreen'), 'Speaker QR display is registered.');
check(
  home.includes('<EducationalHomeCard')
    && home.includes("navigation.navigate('EducationalActivities'")
    && home.includes("initialTab: educationalSummary?.recommendedTab || 'available'"),
  'Home contains the smart Educational Activities card and routes to the recommended hub tab.',
);
check(!home.includes('title="Shift Swap"'), 'Shift Swap is removed from Home only.');
check(requests.includes("navigation.navigate('SwapInbox'"), 'Shift Swap remains reachable inside Requests.');
check(!profile.includes("key: 'education'"), 'Profile no longer contains the Education Activities management row.');
check(!profile.includes("navigation.navigate('EducationalActivityManagement'"), 'Profile no longer opens Education Activities management.');
check(educatorHub.includes("['owner', 'education_9d', 'employee_8994'].includes(accessReason)"), 'Educator Hub exposes management only to Owner, Education 9D, and employee 8994.');
check(educatorHub.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'educator_hub' })"), 'Educator Hub is the primary Education Activities management destination.');

check(backend.includes("where('audienceKeys', 'array-contains-any', audienceKeys)"), 'Home and Available use a server-authoritative targeted audience query.');
check(!backend.includes("sessionQuery.where('hasRegularSeat', '==', true)"), 'Home keeps fully booked Request Attendance Activities visible.');
check(backend.includes('const candidates = new Map()') && backend.includes('candidates.set(activityId, current)'), 'Home and Available deduplicate Sessions to unique Activities.');
check(activityDetails.includes('fullFutureSessions.length > 0'), 'Attendance Request requires at least one full registration-open future Session.');
check(activityDetails.includes('!regularSessionAvailable'), 'Attendance Request appears only when no regular booking remains available.');
check(activityDetails.includes("? 'Booking Closed'"), 'Expired booking deadlines disable the booking action with a clear label.');
check(managementDetails.includes('formatEducationalDateTime(session.startsAt)'), 'Management Session selectors distinguish date and time.');
check(
  educationalUi.includes("availabilityState === 'all_full'")
    && educationalUi.includes('All regular seats are full.')
    && educationalUi.includes('All sessions are currently full.'),
  'Full Activity cards remain visible and present the correct waitlist, extra-capacity, or closed state.',
);
check(backend.includes('.limit(AVAILABLE_PAGE_SIZE)'), 'Available session pages are bounded.');
check(indexes.indexes.some((index: any) => index.collectionGroup === 'educationalActivitySessions'
  && index.fields.some((field: any) => field.fieldPath === 'audienceKeys' && field.arrayConfig === 'CONTAINS')
  && index.fields.some((field: any) => field.fieldPath === 'activityStatus')
  && index.fields.some((field: any) => field.fieldPath === 'status')
  && index.fields.some((field: any) => field.fieldPath === 'startsAt')
  && !index.fields.some((field: any) => field.fieldPath === 'hasRegularSeat')), 'Available list has a full-Activity composite index without hasRegularSeat.');
check(backend.includes('scanned < scanLimit') && backend.includes('MAX_AVAILABLE_SESSION_SCAN'), 'Available filtering uses a bounded paged scan.');
check(!service.includes('getCountFromServer'), 'Home uses no count query.');
check(!service.includes('onSnapshot'), 'Educational Activities adds no listeners.');
check(!service.includes('setInterval'), 'Educational Activities adds no polling.');
check(service.includes('invokeAuthenticatedEducationalCallable'), 'Every Educational Activities callable uses the centralized Auth-ready coordinator.');
check(authCoordinator.includes('await auth.authStateReady()'), 'The coordinator waits for Firebase Auth initialization.');
check(authCoordinator.includes('await refreshUser.getIdToken(true)') && authCoordinator.includes('return invoke();'), 'A stale authenticated token receives exactly one refresh and retry.');
check(!service.includes('idToken }),'), 'Educational Activities uses the normal authenticated callable transport.');
check(authCoordinator.includes("'Unable to load Educational Activities.'"), 'Unknown load failures use a production-safe message.');
check(authCoordinator.includes("'Could not save activity.'") && authCoordinator.includes("'Could not publish activity.'"), 'Save and publish failures use operation-specific messages.');
check(service.includes('memoryCache'), 'Home and employee page share the session cache.');
check(service.includes('singleFlight'), 'Identical client loads are deduplicated.');
check(
  service.includes("singleFlight(`activity:${authUid}:${cleanId}:${mode}${previewCacheSuffix}`")
    && service.includes('options.force === true, true'),
  'Activity bundles use a short account, mode, and preview-scoped cache with explicit force refresh.',
);
check(!service.includes('(result.sessions || []).slice(0, max)'), 'Client does not truncate grouped availability back to the first 30 sessions.');
check(read('app/EducationalActivityManagementScreen.tsx').includes('loadMore'), 'Management activity list is paginated.');
check(read('app/EducationalActivitiesScreen.tsx').includes("['bookings', 'completed'].includes(activeTab)"), 'My Bookings and Completed data load on demand.');
check(
  read('app/EducationalActivitiesScreen.tsx').includes("activeTab !== 'speaker' || speakerLoaded")
    && read('app/EducationalActivitiesScreen.tsx').includes('loadSpeakerForTab'),
  'Speaker Activities load only when the Speaker tab is opened.',
);
check(read('app/EducationalActivitiesScreen.tsx').includes("availableState === 'error'"), 'Available failure renders an explicit error state.');
check(read('app/EducationalActivitiesScreen.tsx').includes("availableState === 'empty'"), 'Available empty response renders only the empty state.');
check(
  backend.includes("where('speakerAssignmentKeys', 'array-contains', stableKey)")
    && backend.includes("where('speakerEmployeeIdsNormalized', 'array-contains', actor.employeeIdLegacyNormalized)"),
  'Speaker visibility prefers stable identity and retains a bounded legacy adapter.',
);
check(backend.includes("['published', 'booking_closed', 'in_progress', 'completed'].includes(value.status)"), 'Speaker visibility excludes draft and cancelled activities.');
check(service.includes("'loadMyEducationalBookings'"), 'My Bookings use the authenticated callable DTO path.');
check(!service.includes('firebase/firestore'), 'Employee screens do not map raw booking Firestore documents.');
check(backend.includes("where('employeeAuthUid', '==', actor.uid)"), 'My Bookings callable is scoped to the authenticated account.');

check(routing.includes("['educational_activity', 'educational_session_reminder', 'attendance'].includes(canonicalType)"), 'Mandatory activity and session notifications share the canonical deep-link contract.');
check(routing.includes("canonicalType === 'event'"), 'Existing Events notification routing remains present.');
check(routing.includes("canonicalType === 'swap'"), 'Existing Shift Swap notification routing remains present.');
check(functionsIndex.includes('activityId: String(notification.activityId || "")'), 'Expo push payload includes Activity ID.');
check(functionsIndex.includes('sessionId: String(notification.sessionId || "")'), 'Expo push payload includes Session ID.');
const notificationBase: PendingNotificationResponse = {
  responseId: 'response',
  notificationId: 'notification',
  recipientEmployeeId: 'employee',
  recipientAuthUid: '',
  recipientEmployeeDocumentId: '',
  recipientEmployeeIdExact: '',
  recipientIdentitySchemaVersion: 1,
  userId: 'employee',
  employeeId: 'employee',
  type: '',
  eventType: '',
  entityType: '',
  entityId: '',
  targetType: '',
  requestId: '',
  bookingId: '',
  swapId: '',
  eventId: '',
  activityId: 'activity-exact',
  sessionId: 'session-exact',
  targetId: '',
  targetRoute: '',
  relatedId: '',
  status: '',
  hidden: false,
  createdAt: Date.now(),
  expiresAt: Date.now() + 1000,
};
const mandatoryTarget = resolveNotificationRoute(
  { ...notificationBase, type: 'educational_activity', sessionId: '' },
  'employee',
  'employee',
);
check(
  mandatoryTarget.route === 'EducationalActivityDetails'
    && mandatoryTarget.params.activityId === 'activity-exact',
  'Mandatory notification opens the exact Activity.',
);
check(
  !mandatoryTarget.entityCollection && !mandatoryTarget.entityId,
  'Educational Activity navigation does not request a forbidden direct Firestore read.',
);
const reminderTarget = resolveNotificationRoute(
  { ...notificationBase, type: 'educational_session_reminder' },
  'employee',
  'employee',
);
check(
  reminderTarget.params.activityId === 'activity-exact'
    && reminderTarget.params.sessionId === 'session-exact',
  'Session reminder opens the exact Activity and Session.',
);
check(
  !reminderTarget.entityCollection && !reminderTarget.entityId,
  'Session reminder relies on the authenticated Activity bundle callable for eligibility.',
);
check(
  notificationMatchesCurrentEntity(
    { type: 'educational_session_reminder', activityId: 'activity-exact', sessionId: 'session-exact' },
    'EducationalActivityDetails',
    'activity-exact',
  ),
  'Foreground reminder matching uses the Activity route parameter without a Firestore entity read.',
);
const eventTarget = resolveNotificationRoute(
  { ...notificationBase, type: 'event', eventId: 'event-exact', activityId: '', sessionId: '' },
  'employee',
  'employee',
);
check(eventTarget.entityCollection === 'shiftEvents', 'Legacy Event entity validation remains unchanged.');
check(
  responseCoordinator.includes('validateNotificationTarget')
    && targetValidation.includes('getDoc(doc(db, target.entityCollection, target.entityId))'),
  'Legacy notification routes retain direct entity validation.',
);

check(rules.includes('match /educationalActivitySessionSecrets/{sessionId}'), 'Session secret rules are explicit.');
check(rules.includes('allow read, write: if false;'), 'Session secrets are not client-readable.');
check(rules.includes('match /educationalActivitySessions/{sessionId}') && rules.includes('allow read, write: if false;'), 'Session records are loaded through authorized callables.');
check(rules.includes('match /educationalActivityBookings/{bookingId}'), 'Booking rules are explicit.');
check(rules.includes('resource.data.employeeAuthUid == request.auth.uid'), 'Employees may read only their own bookings and requests.');
check(rules.includes('allow write: if false;'), 'Authoritative collection writes are denied to clients.');
const finalCatchAll = rules.slice(rules.lastIndexOf('match /{collectionId}/{document=**}'));
check(
  finalCatchAll.includes('allow read, write: if signedIn()')
    && finalCatchAll.includes("collectionId != 'educationalActivities'")
    && finalCatchAll.includes("collectionId != 'educationalActivitySessions'")
    && finalCatchAll.includes("collectionId != 'educationalActivityBookings'")
    && finalCatchAll.includes("collectionId != 'educationalActivityAttendanceRequests'")
    && finalCatchAll.includes("collectionId != 'educationalActivitySessionSecrets'"),
  'The restored signed-in fallback explicitly excludes every protected Educational Activities collection.',
);

const educationalIndexes = indexes.indexes.filter((index: any) => String(index.collectionGroup).startsWith('educational'));
check(educationalIndexes.length >= 17, 'The required Educational Activities composite indexes, including the course-booking index, are declared.');
check(educationalIndexes.some((index: any) =>
  index.collectionGroup === 'educationalActivities'
  && index.fields.some((field: any) => field.fieldPath === 'createdByAuthUid')
  && index.fields.some((field: any) => field.fieldPath === 'updatedAt' && field.order === 'DESCENDING'),
), 'Stable manager identity query index exists.');
check(educationalIndexes.some((index: any) =>
  index.collectionGroup === 'educationalActivityBookings'
  && index.fields.some((field: any) => field.fieldPath === 'employeeIdExact')
  && index.fields.some((field: any) => field.fieldPath === 'startsAt' && field.order === 'DESCENDING'),
), 'Exact booking identity query index exists.');
check(educationalIndexes.some((index: any) =>
  index.collectionGroup === 'educationalActivitySessions'
  && index.fields.some((field: any) => field.fieldPath === 'audienceKeys' && field.arrayConfig === 'CONTAINS')
  && index.fields.some((field: any) => field.fieldPath === 'startsAt' && field.order === 'ASCENDING'),
), 'Audience query index exists on Educational Activity sessions.');
check(educationalIndexes.some((index: any) =>
  index.fields.some((field: any) => field.fieldPath === 'speakerEmployeeIdsNormalized' && field.arrayConfig === 'CONTAINS')
  && index.fields.some((field: any) => field.fieldPath === 'status' && field.order === 'ASCENDING')
  && index.fields.some((field: any) => field.fieldPath === 'endDateKey' && field.order === 'DESCENDING'),
), 'Speaker query index matches normalized identity, visible statuses, and sort order.');
check(educationalIndexes.some((index: any) => index.fields.some((field: any) => field.fieldPath === 'reminderState')), 'Reminder staging index exists.');
check(educationalIndexes.some((index: any) =>
  index.collectionGroup === 'educationalActivityBookings'
  && index.fields.some((field: any) => field.fieldPath === 'reminderAt'),
), 'Per-booking reminder staging index uses reminderAt.');
check(educationalIndexes.some((index: any) =>
  index.collectionGroup === 'educationalActivityBookings'
  && index.fields.some((field: any) => field.fieldPath === 'sessionId')
  && index.fields.some((field: any) => field.fieldPath === 'bookedAt')
  && index.fields.some((field: any) => field.fieldPath === '__name__' && field.order === 'ASCENDING'),
), 'Attendee pagination index includes the document ID tie-breaker.');
check(educationalIndexes.some((index: any) =>
  index.collectionGroup === 'educationalActivityAttendanceRequests'
  && index.fields.some((field: any) => field.fieldPath === 'requestedSessionId')
  && index.fields.some((field: any) => field.fieldPath === 'requestedAt' && field.order === 'DESCENDING')
  && index.fields.some((field: any) => field.fieldPath === '__name__' && field.order === 'DESCENDING'),
), 'Request pagination index uses requested Session, newest-first order, and document ID tie-breaker.');

check(pkg.dependencies['expo-camera'] === '~17.0.10', 'Existing expo-camera dependency is reused.');
check(!pkg.dependencies['react-native-qrcode-svg'], 'No QR native dependency was added.');
check(app.includes("from './app/EventsScreen'"), 'Existing Events screen registration remains unchanged.');
check(app.includes('OperationsDashboardScreen'), 'Existing Dashboard registration remains unchanged.');
check(app.includes('MobileSchedulingUnavailableScreen'), 'Existing scheduling routes remain registered.');

const productionUiFiles = [
  'app/EducationalActivitiesScreen.tsx',
  'app/EducationalActivityDetailsScreen.tsx',
  'app/EducationalActivityManagementScreen.tsx',
  'app/EducationalActivityEditorScreen.tsx',
  'app/EducationalActivityManagementDetailsScreen.tsx',
  'app/EducationalActivityQrDisplayScreen.tsx',
  'app/EducationalActivityQrScannerScreen.tsx',
  'app/educationalActivities/EducationalActivitiesUI.tsx',
  'app/educationalActivities/EducationalPeoplePicker.tsx',
];
const forbiddenUiText = /\b(Codex|prototype|phase one|for testing|Firestore|Cloud Functions|implementation architecture|backend contract)\b/i;
productionUiFiles.forEach((file) => check(!forbiddenUiText.test(read(file)), `${file} contains no developer-facing UI commentary.`));

const employeeList = read('app/EducationalActivitiesScreen.tsx');
const details = read('app/EducationalActivityDetailsScreen.tsx');
const editor = read('app/EducationalActivityEditorScreen.tsx');
check(employeeList.includes('groupAvailableEducationalSessions(available)'), 'Available tab uses the production grouping helper.');
check(employeeList.includes('isEducationalBookingActive') && employeeList.includes('isEducationalBookingCompleted'), 'Booking tabs use authoritative status selectors.');
check(!employeeList.includes('toMillis(booking.startsAt)'), 'Completed classification no longer uses session start time.');
check(domain.includes("booking.status === 'cancelled'") && domain.includes("booking.sessionStatus === 'completed'"), 'Completed selector uses authoritative booking and session status.');
check(details.includes('bundle.myAttendanceRequest'), 'Employee details loads only the current employee attendance request.');
check(
  details.includes('void load(true);')
    && details.includes("policy.capacityPolicy === 'waitlist' ? 'Added to waitlist' : 'Request sent'"),
  'Attendance request and waitlist submission updates immediately and reconciles the bundle in the background.',
);
check(details.includes('fullFutureSessions') && details.includes('requestedSessionId'), 'Employee selects exactly one full future Session.');
check(details.includes('displayedSessions') && details.includes('Reminder Session'), 'Reminder deep-link places the exact Session first and identifies it.');
check(details.includes('Reason (Optional)') && details.includes('requestReason'), 'Employee can submit an optional Attendance Request Reason.');
check(details.includes('Selected Session') && details.includes('selectedRequestSession.id'), 'Employee sees the selected Session before submission.');
check(details.includes("attendanceRequest?.status === 'pending' || attendanceRequest?.status === 'approved'"), 'Pending and Approved requests block duplicate submission.');
check(details.includes('canRequestAttendance') && details.includes("attendanceRequest?.status === 'approved'"), 'Rejected and Cancelled requests can return to the request flow while approved status is displayed.');
check(
  attendanceQr.includes("session.status !== 'in_progress'")
    && attendanceQr.includes('!session.attendanceOpen')
    && attendanceQr.includes('session.actualEndedAt'),
  'Employee QR follows the manual Session lifecycle.',
);
check(!attendanceQr.includes('30 * 60 * 1000'), 'Employee QR has no automatic time-window closure.');
check(details.includes('EDUCATIONAL_INSTRUCTION_OPTIONS.find'), 'Activity Details displays selected instruction labels.');
check(details.includes('Booking Deadline'), 'Activity Details displays the booking deadline.');
check(managementDetails.includes("'no_show'") && managementDetails.includes('bookingTotals.noShow'), 'Management supports and summarizes No Show.');
check(managementDetails.includes('bundle.permissions'), 'Management UI uses callable permissions rather than exposed identity lists.');
check(managementDetails.includes('request.requestedSessionId') && managementDetails.includes('Reason: {request.reason}'), 'Management displays and approves only the requested Session with its Reason.');
check(managementDetails.includes('decisionHistory.map'), 'Management displays prior Attendance Request decisions.');
check(managementDetails.includes('Load More Attendees') && managementDetails.includes('Load More Requests'), 'Session operations expose independent Load More controls.');
check(
  managementDetails.includes('Showing {bookings.length} of {bookingTotals?.total')
    && managementDetails.includes('Attended {bookingTotals.attended}'),
  'Attendance summaries use authoritative totals while identifying the loaded page.',
);
check(editor.includes("setDatePicker('deadline_date')") && editor.includes("setDatePicker('deadline_time')"), 'Booking Deadline uses date and time pickers.');
check(!editor.includes('placeholder=\"YYYY-MM-DDTHH:MM:SS+03:00\"'), 'Raw Booking Deadline ISO input was removed.');
check(editor.includes("setDatePicker('custom_start')") && editor.includes("setDatePicker('custom_end')"), 'Custom Start and End Time open the production time picker.');
check(editor.includes('is24Hour'), 'Custom session time uses a 24-hour clock.');
check(!editor.includes('placeholder=\"Start HH:MM\"') && !editor.includes('placeholder=\"End HH:MM\"'), 'Free-text custom time fields were removed.');
check(editor.includes('validateCustomEducationalTimeSlot'), 'The Add Custom Time action uses the domain overlap and duplicate validator.');
check(editor.includes('accessibilityLabel=\"Decrease attendees\"') && editor.includes('accessibilityLabel=\"Increase attendees\"'), 'Capacity stepper buttons have concise accessibility labels.');
check(editor.includes('accessibilityLabel=\"Attendees per Session\"') && editor.includes('onBlur={() => commitCapacity(capacityInput)}'), 'Capacity remains directly editable and normalizes safely on blur.');
check(editor.includes('draft.capacity <= 1') && editor.includes('draft.capacity >= EDUCATIONAL_ACTIVITY_MAX_CAPACITY'), 'Capacity stepper enforces the shared minimum and backend maximum.');
check(editor.includes("editorMode === 'edit_published'"), 'Published Activities use the explicit edit_published mode.');
check(editor.includes("'Save Changes'") && editor.includes("busyAction === 'updating'"), 'Published Activities show a responsive Save Changes action.');
check(
  editor.indexOf("'Save Draft'") > editor.indexOf(") : review ? ("),
  'Save Draft remains confined to the Draft review path.',
);
check(
  editor.indexOf("'Publish Activity'") > editor.indexOf(") : review ? ("),
  'Publish Activity remains confined to the Draft review path.',
);
check(editor.includes('publishedEducationalActivityChanges(draft)'), 'Published save sends the dedicated safe edit payload.');
check(
  editor.includes("draft.audiencePolicy === 'live_until_registration_close'")
    && editor.includes("Target Audience can no longer be changed because registration is closed or the selected access settings are fixed.")
    && editor.includes('accessibilityLabel="Attendees per Session"')
    && editor.includes("setDatePicker('deadline_date')"),
  'Published editing gates Target Audience by policy and registration state while preserving capacity and Booking Deadline changes.',
);
check(service.includes("'updatePublishedEducationalActivity'"), 'Published safe edits use the dedicated backend callable.');
check(service.includes('invalidateEducationalActivityCaches({ activityId, user, available: true, managed: true, speaker: true, operational: true })'), 'Published updates invalidate only the affected Educational Activities caches.');
check(
  backend.includes('PUBLISHED_EDITABLE_FIELDS')
    && backend.includes('unexpectedFields')
    && backend.includes("'speakerType'"),
  'Backend accepts approved published fields and rejects immutable Speaker Type manipulation.',
);
check(backend.includes('timestampIso(data.startsAt)') && backend.includes('timestampIso(data.endsAt)'), 'Session DTO dates are JSON-safe ISO values.');
check(backend.includes("const loadSpeakerEducationalActivities = onEducationalCall(async (data, context)"), 'Speaker callable no longer references an undefined payload.');
check(managementDetails.includes('formatEducationalTimeRange(item.startsAt, item.endsAt)'), 'Management cards show a distinct start and end time.');
check(managementDetails.includes('<SessionStat label="Available"') && managementDetails.includes('<SessionStat label="Attendance"'), 'Management Session cards show the complete operational summary.');
check(managementDetails.includes('selected && !sessionReadOnly'), 'Session operations use progressive disclosure on the selected card.');
check(educationalUi.includes('presentationStyle="overFullScreen"') && educationalUi.includes('statusBarTranslucent'), 'Educational modal covers the full viewport.');
check(educationalUi.includes('onRequestClose={onSecondary || onPrimary}'), 'Educational modal handles Android hardware back.');
check(backend.includes('bookingResponse(item.id, item.data())'), 'My Bookings callable returns explicit booking DTOs.');
check(backend.includes('attendanceRequestResponse(requestSnap.id'), 'Activity bundle returns an explicit attendance request DTO.');
check(backend.includes('activityResponse(activity.id') && backend.includes('sessionResponse(item.id'), 'Activity bundle returns explicit activity and session DTOs.');
check(!backend.includes('myAttendanceRequest: requestSnap.exists\n        ? { id: requestSnap.id, ...requestSnap.data() }'), 'Activity bundle does not return raw request documents.');
check(backend.includes('MAX_SESSIONS_PER_ACTIVITY = 100'), 'The client/server contract enforces a 100-session maximum.');
check(
  backend.includes('bookedActivityIds.forEach((activityId) => candidates.delete(activityId));'),
  'Existing booking excludes the entire activity after independent Available scans complete.',
);
check(
  backend.includes('const candidates = new Map()')
    && backend.includes('excludedActivityIds.has(activityId)')
    && backend.includes('const nextCursor = !exhausted && lastScanned')
    && backend.includes('cursorStartsAtMillis: lastScanned.data()?.startsAt?.toMillis?.() || 0'),
  'Available pagination groups duplicate Sessions without permanently hiding later Activities.',
);
check(employeeList.includes('availableCursor') && employeeList.includes('Load More'), 'Available Activities uses the server cursor and Load More.');
check(backend.includes('updateRelatedBookings({'), 'Activity and session cancellations update related bookings.');
check(backend.includes("const loadMyEducationalBookings = onEducationalCall"), 'Sanitized My Bookings callable uses the production Gen 2 adapter.');
check(backend.includes('sessionCancellationBlockReason') && backend.includes('transaction.get(attendedBookedQuery)'), 'Session cancellation rechecks authoritative attendance state transactionally.');
check(qrDisplay.includes('Session Date') && qrDisplay.includes('Attendance') && qrDisplay.includes('shareEducationalSessionQr'), 'QR display shows Activity and Session metadata and uses the production share path.');
check(service.includes('educational-session-qr-${Date.now()}.svg'), 'Shared QR temporary filename contains no raw token.');
check(service.includes('deleteAsync(fileUri, { idempotent: true })'), 'Shared QR temporary file is cleaned up.');
const nativeSdkContract = JSON.parse(read('node_modules/expo/bundledNativeModules.json'));
check(pkg.dependencies['expo-sharing'] === nativeSdkContract['expo-sharing'] && pkg.dependencies['expo-file-system'] === nativeSdkContract['expo-file-system'], 'Sharing and FileSystem match the actual installed Expo SDK native contract.');
const shareProof = require('node:child_process').spawnSync(process.execPath, ['scripts/educational-qr-share-behavior-smoke.cjs'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
check(shareProof.status === 0, `Actual QR share success/failure cleanup behavior: ${shareProof.stderr}`);

console.log(`Educational activities integration smoke passed: ${assertions} assertions.`);
