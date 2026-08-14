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
  const match = source.match(new RegExp(`const\\s+${name}\\s*=\\s*['\"](#[0-9A-Fa-f]{6})['\"]`));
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

console.log('');
console.log('=== Bookings production regression smoke ===');

expectText(bookings, "const FILTERS = ['All', 'Confirmation Sent', 'Confirmed', 'Cancelled'];", 'booking lifecycle statuses remain intact');
expectText(bookings, "const canManageBookings = ['owner', 'operation', 'line_manager'].includes(currentRole);", 'Owner, Operation and Line Manager management scope remains intact');
expectText(bookings, 'const personalBookingsOnly = !canManageBookings;', 'personal read-only scope remains intact');
expectText(bookings, 'session.viewerUser || session.currentUser', 'View As viewer remains the effective Bookings identity');
expectText(bookings, "loadManagedEmployeeIds(user, true)", 'Line Manager direct and second-level managed scope remains intact');
expectText(bookings, "collection(db, 'bookings')", 'Bookings continues to use the bookings collection');

expectText(bookings, "getDocs(query(collection(db, 'employees'), where('isActive', '==', true), limit(700)))", 'Owner/Operation active-employee read limit remains 700');
expectText(bookings, "getDocs(query(collection(db, 'bookings'), limit(120)))", 'Owner/Operation booking read limit remains 120');
expectText(bookings, "where('employeeId', 'in', ids), limit(40)", 'Line Manager employee chunk read limit remains 40');
expectText(bookings, "where('employeeId', 'in', ids), limit(80)", 'Line Manager booking chunk read limit remains 80');
expectText(bookings, '.slice(0, 160)', 'Line Manager booking presentation cap remains 160');
expectText(bookings, "where('employeeId', '==', ownEmployeeId), limit(40)", 'personal booking read limit remains 40');
expectText(bookings, "where('employeeId', '==', ownEmployeeId), limit(1)", 'personal employee lookup limit remains 1');
expectAbsent(bookings, 'onSnapshot(', 'Bookings redesign does not introduce new realtime listeners');
expectAbsent(bookings, 'httpsCallable(', 'Bookings redesign does not introduce new callable backend behavior');

expectText(bookings, "from './viewAs/guardedFirestore'", 'Bookings mutations remain protected by guardedFirestore');
expectText(bookings, "periodLabels: getSegmentPeriodLabels(segments, requestPolicy)", 'booking period labels are preserved on create');

expectText(bookings, "createdBy: user?.employeeId || user?.id || ''", 'booking creator identity contract remains intact');
expectText(bookings, "status: 'Confirmation Sent'", 'new booking status remains Confirmation Sent');
expectText(bookings, 'batch.set(bookingRef, bookingData);', 'new booking write remains in the atomic batch');
expectText(bookings, 'await batch.commit();', 'booking create/cancel atomic commits remain present');

expectText(bookings, "officialSystemEntryDeadline", 'RMS/Mawared deadline contract remains present');
expectText(bookings, "relatedId: bookingRef.id", 'initial booking notification preserves legacy relatedId contract');
expectText(bookings, "bookingId: item.id", 'booking action notifications preserve bookingId routing');
expectText(bookings, "status: 'Confirmed'", 'Mark as Confirmed still writes Confirmed');
expectText(bookings, "status: 'Cancelled'", 'Cancel still writes Cancelled');
expectText(bookings, "batch.update(bookingRef", 'Cancel remains a batched booking update');
expectText(bookings, "batch.set(doc(collection(db, 'notifications'))", 'Cancel remains batched with employee notification');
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
expectText(resendBody, 'buildClientNotificationDocument', 'Resend continues to use the canonical client notification builder');
expectText(resendBody, 'bookingId: item.id', 'Resend preserves bookingId notification routing');
expectText(resendBody, "type: 'booking'", 'Resend preserves canonical booking notification type');

const confirmBody = functionBody(bookings, 'markAsConfirmed', 'cancelConfirmation');
expectAbsent(confirmBody, "collection(db, 'notifications')", 'BookingsScreen confirm behavior does not silently add a new notification');
expectAbsent(confirmBody, 'buildClientNotificationDocument', 'BookingsScreen confirm behavior remains distinct from Operations Portal behavior');

const cancelBody = functionBody(bookings, 'cancelConfirmation', 'createConfirmation');
expectText(cancelBody, 'buildClientNotificationDocument', 'Cancel continues to use the canonical client notification builder');
expectText(cancelBody, 'bookingId: item.id', 'Cancel preserves bookingId notification routing');
expectText(cancelBody, "type: 'booking'", 'Cancel preserves canonical booking notification type');

const createBody = sliceBetween(bookings, 'async function createConfirmation', 'const availablePeriods');
expectText(createBody, "const employeeNotificationRef = doc(collection(db, 'notifications'));", 'Create keeps the audited notification document in the same atomic batch');
expectText(createBody, 'batch.set(employeeNotificationRef, {', 'Create preserves the audited legacy initial notification shape');
expectText(createBody, 'userId: employee.employeeId', 'Initial booking notification preserves employee routing identity');
expectText(createBody, 'relatedId: bookingRef.id', 'Initial booking notification preserves legacy relatedId routing');
expectText(createBody, "type: 'booking'", 'Initial booking notification preserves booking type');
expectText(createBody, 'message:', 'Initial booking notification preserves the existing legacy message field');
expectAbsent(createBody, 'buildClientNotificationDocument(', 'Initial booking notification is not silently migrated during a visual redesign');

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
expectText(rules, 'match /{collectionId}/{document=**}', 'Firestore rules baseline remains present');
expectText(functions, 'notifications/{id}', 'notification backend trigger remains present');

console.log('');
if (failures) {
  console.error(`BOOKINGS PRODUCTION REGRESSION: FAIL (${failures} failure${failures === 1 ? '' : 's'})`);
  process.exit(1);
}
console.log('BOOKINGS PRODUCTION REGRESSION: PASS');
