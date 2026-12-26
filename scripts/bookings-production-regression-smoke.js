const fs = require('fs');
const path = require('path');

const root = process.cwd();
let failures = 0;

function read(relative) {
  const filePath = path.join(root, relative);
  if (!fs.existsSync(filePath)) {
    fail(`${relative} is missing`);
    return '';
  }
  return fs.readFileSync(filePath, 'utf8');
}

function pass(message) {
  console.log(`PASS: ${message}`);
}

function fail(message) {
  failures += 1;
  console.error(`FAIL: ${message}`);
}

function expectText(source, pattern, message) {
  if (pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern)) pass(message);
  else fail(message);
}

function expectAbsent(source, pattern, message) {
  if (pattern instanceof RegExp ? !pattern.test(source) : !source.includes(pattern)) pass(message);
  else fail(message);
}


function hexConstant(source, name) {
  const match = source.match(new RegExp(`const\\s+${name}\\s*=\\s*['"](#[0-9A-Fa-f]{6})['"]`));
  return match ? match[1] : '';
}

function relativeLuminance(hex) {
  const parts = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255);
  const linear = parts.map((value) => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function expectContrast(foreground, background, minimum, message) {
  if (foreground && contrastRatio(foreground, background) >= minimum) pass(message);
  else fail(`${message} (${foreground || 'missing'} on ${background})`);
}

function functionBody(source, functionName, nextFunctionName) {
  const start = source.indexOf(`async function ${functionName}`);
  const end = source.indexOf(`async function ${nextFunctionName}`, start + 1);
  if (start < 0 || end < 0) return '';
  return source.slice(start, end);
}

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + 1);
  if (start < 0 || end < 0) return '';
  return source.slice(start, end);
}

const bookings = read('app/BookingsScreen.tsx');
const impact = read('app/bookingScheduleImpact.ts');
const roster = read('app/useRoster.ts');
const officialExport = read('app/officialScheduleExport.ts');
const eventContext = read('app/events/eventScheduleContext.ts');
const routing = read('app/notifications/notificationRouting.ts');
const app = read('App.tsx');
const rules = read('firestore.rules');
const functions = read('functions/index.js');
const trustedWorkflow = read('functions/r3TrustedWorkflow.js');

console.log('');
console.log('=== Bookings production regression smoke ===');

expectText(bookings, "const FILTERS = ['All', 'Confirmation Sent', 'Confirmed', 'Cancelled'];", 'booking lifecycle statuses remain intact');
expectText(bookings, "const canManageBookings = ['owner', 'operation', 'line_manager'].includes(currentRole);", 'Owner, Operation and Line Manager management scope remains intact');
expectText(bookings, 'const personalBookingsOnly = !canManageBookings;', 'personal read-only scope remains intact');
expectText(bookings, 'session.viewerUser || session.currentUser', 'View As viewer remains the effective Bookings identity');
expectText(bookings, "loadManagedEmployeeIds(user, true)", 'Line Manager direct and second-level managed scope remains intact');
expectText(bookings, "collection(db, 'bookings')", 'Bookings continues to use the bookings collection');

require('child_process').execFileSync(process.execPath, [path.join(root, 'scripts/bookings-directory-behavior-smoke.cjs')], { cwd: root, stdio: 'pipe' });
pass('Production loader behavior proves projection reads, manager scope and session-only personal identity');
expectText(bookings, "getDocs(query(collection(db, 'bookings'), limit(120)))", 'Owner/Operation booking read limit remains 120');
expectText(bookings, "where('employeeId', 'in', ids), limit(80)", 'Line Manager booking chunk read limit remains 80');
expectText(bookings, '.slice(0, 160)', 'Line Manager booking presentation cap remains 160');
expectText(bookings, "where('employeeId', '==', ownEmployeeId), limit(40)", 'personal booking read limit remains 40');
expectAbsent(bookings, 'onSnapshot(', 'Bookings redesign does not introduce new realtime listeners');
expectAbsent(bookings, 'httpsCallable(', 'Bookings redesign does not introduce new callable backend behavior');

expectText(bookings, "from './notifications/trustedWorkflowService'", 'Bookings mutations use the authenticated trusted workflow');
expectText(bookings, 'periodLabels:getSegmentPeriodLabels(segments,requestPolicy)', 'booking period labels are preserved on create');
expectText(trustedWorkflow, 'periodLabels:p.periodLabels', 'server preserves validated booking period labels');

expectText(trustedWorkflow, 'createdBy:actor.employeeId,createdByAuthUid:uid', 'booking creator identity is server-authoritative');
expectText(bookings, "status: 'Confirmation Sent'", 'new booking status remains Confirmation Sent');
expectText(trustedWorkflow, "if (creating) tx.create(entityRef,patch); else if (!managed) tx.update(entityRef,patch);", 'booking mutation remains in the server transaction');
expectText(trustedWorkflow, 'tx.create(outboxRef,intent);', 'booking mutation and outbox remain atomic');
expectText(trustedWorkflow, 'if (document) tx.create(notificationRef,document);', 'booking notification remains in the same server transaction');

expectText(bookings, "officialSystemEntryDeadline", 'RMS/Mawared deadline contract remains present');
expectText(trustedWorkflow, 'relatedId:intent.entityId', 'booking notification preserves relatedId routing');
expectText(trustedWorkflow, "[isRequest ? 'requestId' : 'bookingId']:intent.entityId", 'booking actions preserve bookingId routing');
expectText(bookings, "status: 'Confirmed'", 'Mark as Confirmed still writes Confirmed');
expectText(bookings, "status: 'Cancelled'", 'Cancel still writes Cancelled');
expectText(trustedWorkflow, "p.action === 'booking.cancel'", 'Cancel remains a server-authorized booking update');
expectText(trustedWorkflow, "type:intent.entityType", 'Cancel notification type remains derived from the trusted booking intent');
expectText(bookings, "Alert.alert('Mark as Confirmed', 'Use this only after HR/RMS/Mawared approval is confirmed.'", 'confirmation safety prompt remains intact');
expectText(bookings, "Alert.alert('Cancel Confirmation', 'Cancel this vacation confirmation and notify the employee only?'", 'cancellation confirmation prompt remains intact');
expectText(bookings, 'getSegmentMinimumFromDate(segments, index)', 'multi-segment sequencing protections remain connected');
expectText(bookings, "from './components/DutySyncDateRangeCalendar'", 'Bookings uses the shared React Native range calendar');
expectAbsent(bookings, "from './components/SemanticDateTimePicker'", 'Bookings vacation confirmation no longer depends on the native DateTimePicker wrapper');
expectText(bookings, 'pendingConfirmationAlertRef', 'booking success feedback is queued until the confirmation sheet finishes dismissing');
expectText(bookings, 'onDismiss={flushPendingConfirmationAlert}', 'Bookings receives the confirmation sheet dismissal completion event');
expectAbsent(bookings, "setModalVisible(false);\n      Alert.alert('Confirmation sent'", 'successful booking submission does not stack the success alert modal during page-sheet dismissal');
expectText(bookings, 'validateVacationSegments(prepared)', 'vacation segment validation remains enforced');
expectText(bookings, 'getSegmentDurationDays(last)', 'auto-next-segment duration behavior remains intact');

const resendBody = functionBody(bookings, 'resendConfirmation', 'markAsConfirmed');
expectText(resendBody, "action:'booking.resend'", 'Resend uses the trusted booking action');
expectText(resendBody, 'entityId:item.id', 'Resend preserves the booking record identifier');
expectAbsent(resendBody, "collection(db, 'notifications')", 'Resend performs no direct notification write');

const confirmBody = functionBody(bookings, 'markAsConfirmed', 'cancelConfirmation');
expectAbsent(confirmBody, "collection(db, 'notifications')", 'BookingsScreen confirm behavior does not silently add a new notification');
expectAbsent(confirmBody, 'buildClientNotificationDocument', 'BookingsScreen confirm behavior remains distinct from Operations Portal behavior');

const cancelBody = functionBody(bookings, 'cancelConfirmation', 'createConfirmation');
expectText(cancelBody, "action:'booking.cancel'", 'Cancel uses the trusted booking action');
expectText(cancelBody, 'entityId:item.id', 'Cancel preserves the booking record identifier');
expectAbsent(cancelBody, "collection(db, 'notifications')", 'Cancel performs no direct notification write');

const createBody = sliceBetween(bookings, 'async function createConfirmation', 'const availablePeriods');
expectText(createBody, "action:'booking.create'", 'Create uses the trusted booking action');
expectText(createBody, 'employeeDocumentId:employee.id', 'Create preserves the exact employee document target');
expectAbsent(createBody, "collection(db, 'notifications')", 'Create performs no direct notification write');
expectText(trustedWorkflow, 'resolveNotificationRecipientAuthority', 'Initial notification uses server recipient authority');
expectText(trustedWorkflow, "entityType:intent.entityType,entityId:intent.entityId", 'Initial notification preserves booking entity identity');
expectText(trustedWorkflow, "type:intent.entityType", 'Initial notification preserves booking type');
expectText(trustedWorkflow, 'body:isRequest ?', 'Initial notification preserves a canonical message body');

expectText(bookings, '<BookingsHero', 'premium Bookings-specific hero is installed');
expectText(bookings, '<FlatList', 'Bookings list uses FlatList for scalable rendering');
expectText(bookings, '<RefreshControl', 'pull-to-refresh is available');
expectText(bookings, 'BookingErrorState', 'load failures have a dedicated human-readable error state');
expectText(bookings, 'BookingLoadingState', 'loading has an intentional skeleton state');
expectText(bookings, 'BookingDetailsModal', 'booking details use a dedicated readable surface instead of an alert');
expectText(bookings, 'PeriodPickerModal', 'period filtering uses a compact selector');
expectText(bookings, 'accessibilityState={{ selected }}', 'selected booking controls expose accessibility state');
expectText(bookings, 'minHeight: 46', 'primary booking actions meet the 44pt touch target floor');
expectText(bookings, "fontSize: 13.5", 'operational button and metadata typography is readable');
expectText(bookings, "statusBadgeText: { flexShrink: 1, fontSize: 11.5", 'decision-relevant status text meets the Bookings typography floor');
expectText(bookings, "scheduleImpactText: { flexShrink: 1, fontSize: 11.5", 'schedule-impact text meets the Bookings typography floor');
expectText(bookings, "clearFiltersButton: { minHeight: 44", 'clear-filters control meets the 44pt touch target floor');
expectText(bookings, "cardBodyGridWide: { flexDirection: 'row'", 'wide layouts use a compact two-column booking information grid');
expectText(bookings, "modalScroll: { width: '100%', maxWidth: 820", 'booking form width is bounded for web and tablet readability');
expectText(bookings, "detailsScroll: { width: '100%', maxWidth: 760", 'booking details width is bounded for web and tablet readability');
expectText(bookings, "filterSheet: { width: '100%', maxWidth: 540", 'period filter sheet is bounded on wide screens');
expectText(bookings, '`Showing ${visibleBookings.length} ${visibleBookings.length === 1 ? \'confirmation\' : \'confirmations\'}`', 'result count is explicitly a visible-result count, not a global booking total');
expectText(bookings, "loading ? 'Loading confirmations...' : loadError ? 'Confirmation list unavailable'", 'loading and error states do not masquerade as zero-result counts');
expectText(bookings, 'accessibilityState={{ disabled: saving, busy: saving }}', 'send action exposes busy and disabled accessibility state');

const bookingMuted = hexConstant(bookings, 'BOOKING_MUTED');
const bookingCoralText = hexConstant(bookings, 'BOOKING_CORAL_TEXT');
expectContrast(bookingMuted, '#FFFFFF', 4.5, 'small secondary text has at least 4.5:1 contrast on white');
expectContrast(bookingMuted, '#FFF9F2', 4.5, 'small secondary text has at least 4.5:1 contrast on the cream canvas');
expectContrast(bookingCoralText, '#FFE8E3', 4.5, 'coral action text has at least 4.5:1 contrast on coral-soft controls');
expectAbsent(bookings, 'EducationalActivity', 'Bookings UX has no Educational Activities dependency');
expectAbsent(bookings, 'educationalActivities', 'Bookings UX has no educationalActivities dependency');

expectText(impact, "eventType: 'booking_leave'", 'confirmed booking leave still becomes booking_leave schedule impact');
expectText(impact, "const APPROVED_BOOKING_STATUSES", 'booking schedule approval normalization remains intact');
expectText(impact, "const BLOCKED_BOOKING_STATUSES", 'pending/cancelled booking schedule blockers remain intact');
expectText(roster, "'booking_leave'", 'roster still treats booking_leave as unavailable');
expectText(officialExport, "loadConfirmedBookingLeaveImpactMap", 'official schedule export still loads booking leave impacts');
expectText(eventContext, "loadConfirmedBookingLeaveImpactMap", 'Events availability still loads booking leave impacts');
expectText(routing, "route: 'Bookings'", 'booking notifications still resolve to Bookings');
expectText(routing, 'bookingId', 'booking notification routing still carries bookingId');
expectText(app, "name: 'BookingsTab'", 'Bookings tab remains registered');
expectText(app, '<Stack.Screen name="Bookings" component={BookingsScreen} />', 'Bookings stack route remains registered for notification/deep-link presentation');
expectText(bookings, "showBack={route?.name === 'Bookings'}", 'Bookings only shows its back affordance when opened as the stack route');
expectText(bookings, 'goBackOrFallback(navigation, APP_HOME_FALLBACK)', 'Bookings stack back action still uses the production fallback policy');

const bookingModalTags = Array.from(bookings.matchAll(/<Modal\b[\s\S]*?>/g), (match) => match[0]);
if (bookingModalTags.length === 3) pass('Bookings keeps the reviewed three-modal inventory'); else fail(`Bookings modal inventory changed (expected 3, actual ${bookingModalTags.length})`);
bookingModalTags.forEach((tag, index) => {
  if (/\bonRequestClose=/.test(tag)) pass(`Bookings modal ${index + 1} has an explicit Android back dismissal contract`); else fail(`Bookings modal ${index + 1} is missing onRequestClose`);
});

expectAbsent(bookings, 'firebase deploy', 'Bookings UI contains no deployment behavior');
expectText(rules, 'match /{document=**}', 'Firestore rules retain a fail-closed catch-all');
expectText(functions, 'notifications/{id}', 'notification backend trigger remains present');

console.log('');
if (failures) {
  console.error(`BOOKINGS PRODUCTION REGRESSION: FAIL (${failures} failure${failures === 1 ? '' : 's'})`);
  process.exit(1);
}
console.log('BOOKINGS PRODUCTION REGRESSION: PASS');
