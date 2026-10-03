'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let assertions = 0;
function check(condition, message) {
  assert.ok(condition, message);
  assertions += 1;
}

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const home = read('app/HomeScreen.tsx');
const hub = read('app/EducationalActivitiesScreen.tsx');
const details = read('app/EducationalActivityDetailsScreen.tsx');
const editor = read('app/EducationalActivityEditorScreen.tsx');
const managementList = read('app/EducationalActivityManagementScreen.tsx');
const managementDetails = read('app/EducationalActivityManagementDetailsScreen.tsx');
const ui = read('app/educationalActivities/EducationalActivitiesUI.tsx');
const service = read('app/educationalActivities/educationalActivityService.ts');
const backendSource = read('functions/educationalActivities.js');
const backend = require(path.join(root, 'functions/educationalActivities.js'));

// Home -> Hub handoff uses data already loaded for the Home card.
check(home.includes('availablePreview: educationalHomePreview'), 'Home passes available activity preview to the Educational Hub.');
check(home.includes('bookingPreview: educationalSummary?.nextBooking || null'), 'Home passes the next booking preview to the Educational Hub.');
check(home.includes('prefetchBookings: true'), 'Home primes My Bookings and Completed after first paint without an extra Home request.');
check(!home.includes('setInterval('), 'Home does not introduce polling for Educational Activities.');

// Hub opens progressively and shares in-flight/cache state rather than blocking every tab.
check(hub.includes("import { InteractionManager"), 'Hub defers non-critical requests until navigation interactions complete.');
check(hub.includes('routeAvailablePreview'), 'Hub consumes the Home available preview.');
check(hub.includes('routeBookingPreview'), 'Hub consumes the Home booking preview.');
check(hub.includes('peekEducationalActivitiesCache(user)'), 'Hub displays memory-cached data immediately.');
check(hub.includes('loadInFlightRef.current'), 'Hub prevents duplicate visible Available loads.');
check(hub.includes('InteractionManager.runAfterInteractions'), 'Hub performs authoritative background refresh after first paint.');
check(hub.includes('EducationalHubSkeleton'), 'Hub uses premium skeletons rather than an empty full-screen spinner.');
check(hub.includes("activeTab !== 'speaker' || speakerLoaded"), 'Speaker activities remain lazy-loaded.');
check(hub.includes("['bookings', 'completed'].includes(activeTab)"), 'My Bookings and Completed share the booking source.');
check(!hub.includes('Promise.allSettled([\n      loadAvailableEducationalSessions'), 'Hub does not eagerly request every tab at entry.');
check(!hub.includes('setInterval('), 'Hub does not introduce polling.');

// Preview data reaches both employee and management details.
check(hub.includes('activityPreview:'), 'Hub passes activity preview into employee details.');
check(hub.includes('sessionPreview: item.nextSession'), 'Hub passes session preview into employee details.');
check(hub.includes('bookingPreview: item'), 'Hub passes booking preview into employee details.');
check(managementList.includes('activityPreview: item'), 'Management list passes activity preview into management details.');
check(details.includes('useState<EducationalActivity | null>(activityPreview)'), 'Employee details render the activity preview immediately.');
check(managementDetails.includes('routeActivityPreview') && managementDetails.includes('useState<EducationalActivity | null>(routeActivityPreview)'), 'Management details render the activity preview immediately.');
check(details.includes('Refreshing activity details'), 'Employee details communicates background reconciliation without blocking content.');

// Cache is account/mode scoped and mutations invalidate only affected data families.
check(service.includes('activity:${authUid}:${cleanId}:${mode}'), 'Activity bundle cache is scoped by account, activity, and view mode.');
check(service.includes("{ activityId: cleanId, mode }"), 'Client sends management/employee bundle mode to the server.');
check(service.includes('invalidateEducationalActivityCaches'), 'Service uses targeted cache invalidation.');
check(service.includes("key.startsWith(`activity:${authUid}:${cleanActivityId}:`)"), 'Targeted invalidation clears only the affected activity bundle.');
check(service.includes("key === `bookings:${identityKey}`"), 'Targeted invalidation clears only the affected user booking cache.');
const broadClearCalls = (service.match(/clearEducationalActivitiesCache\(\)/g) || []).length;
check(broadClearCalls === 1, 'Mutations no longer broadly clear the entire Educational cache.');

// Server remains authoritative: all state mutations await callable completion first.
check(details.includes('const result = await bookEducationalSession'), 'Booking waits for the server result before local confirmation.');
check(details.includes('await registerEducationalCourse'), 'Course registration waits for the server result.');
check(details.includes('await cancelEducationalEnrollment'), 'Course cancellation waits for the server result.');
check(details.includes('void load(true)'), 'Employee actions reconcile authoritatively in the background.');
check(managementDetails.includes('const result = await action();'), 'Management actions wait for the secure server operation.');
check(managementDetails.includes('options.apply?.(result);'), 'Management applies confirmed local state only after server success.');
check(managementDetails.includes('void Promise.allSettled(tasks);'), 'Management reconciliation runs in the background after success.');
check(managementDetails.includes('busyRef.current'), 'Management prevents duplicate action submissions.');
check(managementDetails.includes('This update is still being completed'), 'Management shows human-readable progress feedback for long operations.');
check(managementDetails.includes('Checking attendance before closing the Session'), 'End Session opens immediately and checks attendance inside the modal.');
check(managementDetails.includes('void Promise.allSettled([load(true), loadOperational(true)])'), 'Participant assignment reconciles in the background after server confirmation.');
check(editor.includes("busyAction === 'publishing' ? 'Publishing Activity...'"), 'Publish provides immediate action-specific feedback.');
check(ui.includes('loading?: boolean'), 'Shared Educational button supports loading feedback.');
check(ui.includes('<ActivityIndicator'), 'Shared Educational button renders a progress indicator.');

// Not Registered uses all stable employee identities, not one preferred identity.
check(typeof backend.educationalIdentityAliases === 'function', 'Backend exports identity alias logic for regression testing.');
const targetAliases = new Set(backend.educationalIdentityAliases({
  employeeAuthUid: 'auth-123',
  employeeDocumentId: 'doc-456',
  employeeIdExact: '00123',
}));
check(targetAliases.has('employeeAuth:auth-123'), 'Audience identity includes Auth UID.');
check(targetAliases.has('employeeDoc:doc-456'), 'Audience identity includes employee document ID.');
check(targetAliases.has('employeeExact:00123'), 'Audience identity preserves exact employee ID and leading zeros.');
const oldDocBooking = backend.educationalIdentityAliases({ employeeDocumentId: 'doc-456' });
check(oldDocBooking.some((alias) => targetAliases.has(alias)), 'Legacy document-ID booking matches the same target employee.');
const oldEmployeeBooking = backend.educationalIdentityAliases({ employeeIdNormalized: '00123' });
check(oldEmployeeBooking.some((alias) => targetAliases.has(alias)), 'Legacy employee-ID booking matches the same target employee.');
const unrelated = backend.educationalIdentityAliases({ employeeDocumentId: 'doc-other', employeeIdExact: '00999' });
check(!unrelated.some((alias) => targetAliases.has(alias)), 'Unrelated employee does not match the target member.');
check(backendSource.includes('aliases.some((alias) => registeredAliases.has(alias))'), 'Not Registered exclusion uses any matching identity alias.');
check(backendSource.includes('aliases.some((alias) => seenTargetAliases.has(alias))'), 'Target Audience deduplication uses all identity aliases.');
check(backendSource.includes('registeredCount: registeredTargetMembers.length'), 'Coverage count uses unique matched target members.');
check(backendSource.includes('targetLegacyCounts.get(legacyId) === 1'), 'Legacy employee-ID fallback is accepted only when unique in the target audience.');
check(backendSource.includes('registeredLegacyIds'), 'Coverage supports safe legacy booking reconciliation without collapsing exact IDs.');
check(backendSource.includes('notRegisteredCount: employees.length'), 'Not Registered count comes from the same employee list shown to managers.');

// Management bundle avoids employee-only reads but preserves server permission checks.
check(backendSource.includes("const mode = clean(data?.mode, 30) === 'management' ? 'management' : 'employee'"), 'Backend recognizes the management bundle mode.');
check(backendSource.includes("if (mode !== 'management')"), 'Management bundle skips employee booking/request reads.');
check(backendSource.includes("mode === 'management' && !managerAccess && !speakerVisible && !organizerVisible"), 'Management mode still enforces server authorization.');

// Atomic registration/capacity safeguards remain in the backend.
check(backendSource.includes('async function createCourseEnrollment({'), 'Atomic course enrollment engine remains present.');
check(backendSource.includes('const result = await db.runTransaction(async (transaction) =>'), 'Course enrollment remains transaction-backed.');
check(backendSource.includes('const bookEducationalSession = onEducationalCall'), 'Single-session booking callable remains server controlled.');
check(backendSource.includes('const reminder = await db.runTransaction(async (transaction) =>'), 'Single-session booking still performs transactional booking/reminder state.');

console.log(`Educational Hub performance and correctness smoke passed: ${assertions} assertions.`);
