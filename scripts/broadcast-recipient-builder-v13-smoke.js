'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MAX_SPECIFIC_EMPLOYEES,
  currentOperationalSlot,
  nextOperationalSlot,
  normalizeAudience,
  searchEmployeeRecords,
  effectiveOperationalMembers,
  resolveRecipientsFromLoaded,
  resolveBroadcastAudience,
} = require('../functions/broadcastAudience');
const { periodLabelForDate } = require('../functions/shiftEventMutation');

let checks = 0;
function check(condition, message) {
  assert.ok(condition, message);
  checks += 1;
  console.log(`PASS ${message}`);
}
function equal(actual, expected, message) {
  assert.equal(actual, expected, message);
  checks += 1;
  console.log(`PASS ${message}`);
}
function deepEqual(actual, expected, message) {
  assert.deepEqual(actual, expected, message);
  checks += 1;
  console.log(`PASS ${message}`);
}

// -----------------------------------------------------------------------------
// Operational shift clock: Asia/Riyadh, Day 07:00-19:00, Night 19:00-07:00.
// -----------------------------------------------------------------------------
deepEqual(
  currentOperationalSlot(new Date('2026-08-19T03:59:00.000Z')),
  { serviceDate: '2026-08-18', shift: 'night', window: 'current' },
  '06:59 Riyadh belongs to the previous service-date Night shift',
);
deepEqual(
  nextOperationalSlot(new Date('2026-08-31T03:30:00.000Z')),
  { serviceDate: '2026-08-31', shift: 'day', window: 'next' },
  '06:30 Riyadh on 31 Aug resolves Next Shift to Day 31 Aug only',
);
deepEqual(
  nextOperationalSlot(new Date('2026-08-19T03:59:00.000Z')),
  { serviceDate: '2026-08-19', shift: 'day', window: 'next' },
  '06:59 Riyadh resolves the next operational shift to the current-date Day shift',
);
deepEqual(
  currentOperationalSlot(new Date('2026-08-19T04:00:00.000Z')),
  { serviceDate: '2026-08-19', shift: 'day', window: 'current' },
  '07:00 Riyadh starts the Day shift exactly',
);
deepEqual(
  nextOperationalSlot(new Date('2026-08-19T04:00:00.000Z')),
  { serviceDate: '2026-08-19', shift: 'night', window: 'next' },
  'Day shift resolves the same-date Night shift as next',
);
deepEqual(
  currentOperationalSlot(new Date('2026-08-19T15:59:00.000Z')),
  { serviceDate: '2026-08-19', shift: 'day', window: 'current' },
  '18:59 Riyadh remains inside the Day shift',
);
deepEqual(
  nextOperationalSlot(new Date('2026-08-19T15:59:00.000Z')),
  { serviceDate: '2026-08-19', shift: 'night', window: 'next' },
  '18:59 Riyadh resolves Next Shift to same-date Night only',
);
deepEqual(
  currentOperationalSlot(new Date('2026-08-19T16:00:00.000Z')),
  { serviceDate: '2026-08-19', shift: 'night', window: 'current' },
  '19:00 Riyadh starts the Night shift exactly',
);
deepEqual(
  nextOperationalSlot(new Date('2026-08-19T16:00:00.000Z')),
  { serviceDate: '2026-08-20', shift: 'day', window: 'next' },
  'Night shift resolves the next-date Day shift as next',
);

// -----------------------------------------------------------------------------
// Audience normalization: new contract plus legacy role-scope compatibility.
// -----------------------------------------------------------------------------
deepEqual(normalizeAudience(null, 'all'), { kind: 'all' }, 'legacy all scope maps to the v2 all audience');
deepEqual(normalizeAudience(null, 'supervisor'), { kind: 'role_group', role: 'supervisor' }, 'legacy Supervisor scope maps to role_group');
deepEqual(normalizeAudience({ kind: 'next_shift' }), { kind: 'next_shift', includeOrientees: true }, 'legacy Next Shift keeps Orientees included by default');
deepEqual(normalizeAudience({ kind: 'next_shift', includeOrientees: false }), { kind: 'next_shift', includeOrientees: false }, 'Next Shift supports explicit Staff-only scope');
deepEqual(normalizeAudience({ kind: 'on_duty_now' }), { kind: 'on_duty_now', includeOrientees: true }, 'legacy On Duty Now keeps Orientees included by default');
deepEqual(normalizeAudience({ kind: 'on_duty_now', includeOrientees: false }), { kind: 'on_duty_now', includeOrientees: false }, 'On Duty Now supports explicit Staff-only scope');
deepEqual(
  normalizeAudience({ kind: 'specific_employee', employeeId: '000123', employeeDocumentId: 'employee-doc' }),
  { kind: 'specific_employee', employees: [{ employeeDocumentId: 'employee-doc', employeeId: '123' }] },
  'legacy Specific Employee audience canonicalizes into the multi-recipient target list without losing document identity',
);
deepEqual(
  normalizeAudience({
    kind: 'specific_employee',
    employeeDocumentId: 'employee-doc-1',
    employeeId: '000123',
    employees: [
      { employeeDocumentId: 'employee-doc-1', employeeId: '123' },
      { employeeDocumentId: 'employee-doc-2', employeeId: '000456' },
      { employeeDocumentId: 'employee-doc-2', employeeId: '456' },
    ],
  }),
  {
    kind: 'specific_employee',
    employees: [
      { employeeDocumentId: 'employee-doc-1', employeeId: '123' },
      { employeeDocumentId: 'employee-doc-2', employeeId: '456' },
    ],
  },
  'Specific Employees accepts multiple exact targets and de-duplicates legacy/scalar overlap',
);
equal(
  normalizeAudience({ kind: 'specific_employee', employees: Array.from({ length: MAX_SPECIFIC_EMPLOYEES + 1 }, (_, index) => ({ employeeId: String(index + 1) })) }),
  null,
  'Specific Employees rejects oversized target payloads server-side',
);
deepEqual(
  normalizeAudience({ kind: 'operational_group', group: 'CCTT + Bronch', slot: 'next' }),
  { kind: 'operational_group', group: 'er', slot: 'next' },
  'CCTT + Bronch group semantics normalize to the existing ER operational group',
);
deepEqual(
  normalizeAudience({ kind: 'role_group', role: 'line manager' }),
  { kind: 'role_group', role: 'line_manager' },
  'Line Manager role scope normalizes without changing the legacy business role',
);
equal(normalizeAudience({ kind: 'operational_group', group: 'invented' }), null, 'invented operational groups are rejected');

// -----------------------------------------------------------------------------
// Specific-employee search covers top-level + Staff + Orientee source profiles.
// -----------------------------------------------------------------------------
const searchRecords = [
  {
    id: 'employee-101',
    data: {
      employeeId: '101',
      role: 'employee',
      staffProfile: {
        fullName: 'Noura Staff Profile',
        email: 'noura.staff@example.org',
        department: 'Respiratory Care',
        status: 'active',
      },
    },
  },
  {
    id: 'employee-202',
    data: {
      employeeId: '202',
      role: 'orientee',
      orienteeProfileSummary: {
        fullName: 'Faisal Orientee Source',
        kfmcEmail: 'faisal.orientee@example.org',
        department: 'Training',
        startDate: '2026-08-01',
        finishDate: '2026-12-31',
      },
    },
  },
  {
    id: 'employee-303',
    data: {
      employeeId: '303',
      fullName: 'Disabled Employee',
      role: 'employee',
      isActive: false,
    },
  },
];
const searchNow = new Date('2026-08-19T10:00:00.000Z');
let matches = searchEmployeeRecords(searchRecords, 'Noura Staff', searchNow);
equal(matches.length, 1, 'Staff source-profile name is searchable');
equal(matches[0].employeeId, '101', 'Staff source-profile search returns the canonical employee ID');
equal(matches[0].sourceLabel, 'Staff', 'Staff source-profile search identifies the Staff source');
matches = searchEmployeeRecords(searchRecords, 'faisal.orientee@example.org', searchNow);
equal(matches.length, 1, 'Orientee source-profile email is searchable');
equal(matches[0].employeeId, '202', 'Orientee source-profile search returns the expected employee');
equal(matches[0].sourceLabel, 'Orientee', 'Orientee source-profile search identifies the Orientee source');
matches = searchEmployeeRecords(searchRecords, 'Training', searchNow);
equal(matches.length, 1, 'Orientee source department is searchable');
matches = searchEmployeeRecords(searchRecords, '303', searchNow);
equal(matches.length, 1, 'inactive employee documents remain discoverable by employee ID');
equal(matches[0].accessAllowed, false, 'inactive employee search result remains visibly unavailable instead of gaining access');

// -----------------------------------------------------------------------------
// Effective roster: base assignments + active Events + Booking leave precedence.
// -----------------------------------------------------------------------------
const serviceDate = '2026-08-19';
const slot = { serviceDate, shift: 'day', window: 'current' };
const coverageDocuments = [
  {
    id: `${serviceDate}_cc`,
    onDutyStaffDay: [
      { employeeIdNormalized: '101', employeeName: 'Leave Employee', area: 'cc', shiftCode: 'D1' },
      { employeeIdNormalized: '102', employeeName: 'Move Employee', area: 'gc', shiftCode: 'D10' },
      { employeeIdNormalized: '103', employeeName: 'ER Employee', area: 'er', shiftCode: 'D40' },
    ],
    orienteeStaff: [
      {
        employeeIdNormalized: '104',
        employeeName: 'Active Orientee',
        orienteeCode: 'O1',
        targetArea: 'cc',
        targetShift: 'day',
        orienteeResolutionValid: true,
      },
    ],
  },
];
const events = [
  {
    id: 'leave-101', employeeIdNormalized: '101', employeeId: '101', employeeName: 'Leave Employee',
    eventType: 'annual_leave', status: 'operation_closed', scheduleImpactStatus: 'active',
    startDate: serviceDate, endDate: serviceDate, affectedDates: [serviceDate], shift: 'day',
  },
  {
    id: 'move-102', employeeIdNormalized: '102', employeeId: '102', employeeName: 'Move Employee',
    eventType: 'code_change', status: 'approved_schedule_pending_update', scheduleImpactStatus: 'active',
    startDate: serviceDate, endDate: serviceDate, affectedDates: [serviceDate], shift: 'day', area: 'er', newShiftCode: 'D50',
  },
  {
    id: 'add-105', employeeIdNormalized: '105', employeeId: '105', employeeName: 'Overtime Employee',
    eventType: 'overtime', status: 'operation_closed', scheduleImpactStatus: 'active',
    startDate: serviceDate, endDate: serviceDate, affectedDates: [serviceDate], shift: 'day', area: 'cc', code: 'D5',
  },
  {
    id: 'inactive-leave-103', employeeIdNormalized: '103', employeeId: '103', employeeName: 'ER Employee',
    eventType: 'annual_leave', status: 'rejected_by_operation', scheduleImpactStatus: 'active',
    startDate: serviceDate, endDate: serviceDate, affectedDates: [serviceDate], shift: 'day',
  },
];
const effective = effectiveOperationalMembers({ coverageDocuments, events, slot });
check(!effective.has('101'), 'active Leave/Absence removes the employee from the effective on-duty audience');
equal(effective.get('102')?.group, 'er', 'Code Change moves the employee into the effective ER group');
equal(effective.get('102')?.shiftCode, 'D50', 'D50 remains the effective ER/CCTT+Bronch shift code');
equal(effective.get('103')?.group, 'er', 'inactive/rejected Events do not remove an otherwise on-duty employee');
equal(effective.get('104')?.group, 'cc', 'resolved orientee target assignment remains part of the effective on-duty group');
equal(effective.get('104')?.isOrientee, true, 'effective roster preserves Orientee identity');
equal(effective.get('105')?.group, 'cc', 'active Overtime can add an employee to the effective on-duty audience');
equal(effective.get('105')?.shiftCode, 'D5', 'active Overtime preserves its approved operational code');

// Legacy coverageStaff rows can lack an explicit shift even though shiftCode is
// authoritative. Next Shift must remain one operational slot, never same-date Day+Night.
const mixedCoverageWithoutExplicitShift = [{
  id: `${serviceDate}_cc`,
  onDutyStaffDay: [],
  onDutyStaffNight: [],
  coverageStaff: [
    { employeeIdNormalized: '201', employeeName: 'Day Coverage', area: 'cc', shiftCode: 'D6' },
    { employeeIdNormalized: '202', employeeName: 'Night Coverage', area: 'cc', shiftCode: 'N6' },
    { employeeIdNormalized: '203', employeeName: 'Day Clinic', category: 'pft', rosterType: 'ambulatory', shiftCode: 'P1' },
    { employeeIdNormalized: '204', employeeName: 'Night Supervisor', category: 'supervisorNight', rosterType: 'cc', shiftCode: 'NS' },
  ],
  orienteeStaff: [],
}];
const dayOnlyFromShiftCode = effectiveOperationalMembers({
  coverageDocuments: mixedCoverageWithoutExplicitShift,
  events: [],
  slot: { serviceDate, shift: 'day', window: 'next' },
});
check(dayOnlyFromShiftCode.has('201'), 'Next Day includes legacy coverageStaff whose schedule code classifies as Day');
check(dayOnlyFromShiftCode.has('203'), 'Next Day keeps daytime clinic coverage inferred from the schedule code');
check(!dayOnlyFromShiftCode.has('202'), 'Next Day excludes Night coverage when the legacy row has no explicit shift');
check(!dayOnlyFromShiftCode.has('204'), 'Next Day excludes Night supervisor coverage inferred from the schedule code');
check(Array.from(dayOnlyFromShiftCode.values()).every((member) => member.shift === 'day'), 'Next Shift resolves one Day operational slot, not a same-date Day+Night union');

// -----------------------------------------------------------------------------
// Notification recipient eligibility remains the same production contract.
// -----------------------------------------------------------------------------
const recipientEmployees = [
  { id: 'doc-101', data: { employeeId: '101', fullName: 'Supervisor Ready', role: 'supervisor' } },
  { id: 'doc-102', data: { employeeId: '102', fullName: 'Manager Ready', role: 'line_manager' } },
  { id: 'doc-103', data: { employeeId: '103', fullName: 'Employee Legacy Push', role: 'employee', pushToken: 'ExpoPushToken[legacy103]' } },
  { id: 'doc-104', data: { employeeId: '104', fullName: 'Orientee Ready', role: 'orientee' } },
  { id: 'doc-105', data: { employeeId: '105', fullName: 'Overtime No Device', role: 'employee' } },
  { id: 'doc-106', data: { employeeId: '106', fullName: 'Disabled Account', role: 'employee', isActive: false } },
];
const activeDeviceEmployees = new Set(['101', '102', '104', '106']);
let resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'all' }, recipientEmployees,
  employees: recipientEmployees,
  activeDeviceEmployees,
  now: searchNow,
});
equal(resolved.eligibleCount, 4, 'All Eligible Staff preserves device/legacy-token notification eligibility');
equal(resolved.excludedReasons.no_active_device, 1, 'All Eligible Staff reports missing active notification devices');
equal(resolved.excludedReasons.manual_disabled, 1, 'All Eligible Staff reports disabled-account exclusion');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'role_group', role: 'supervisor' },
  employees: recipientEmployees,
  activeDeviceEmployees,
  now: searchNow,
});
deepEqual(resolved.recipients.map((row) => row.employeeId), ['101'], 'legacy Supervisor targeting remains available inside Role Group');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'specific_employee', employeeDocumentId: 'doc-103', employeeId: '103' },
  employees: recipientEmployees,
  activeDeviceEmployees,
  now: searchNow,
});
deepEqual(resolved.recipients.map((row) => row.employeeId), ['103'], 'Specific Employee can use the existing valid legacy push-token fallback');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'specific_employee', employeeDocumentId: 'doc-106', employeeId: '106' },
  employees: recipientEmployees,
  activeDeviceEmployees,
  now: searchNow,
});
equal(resolved.eligibleCount, 0, 'Specific Employee does not bypass current employee-access eligibility');
equal(resolved.excludedReasons.manual_disabled, 1, 'Specific Employee explains an access-blocked recipient instead of silently sending');

resolved = resolveRecipientsFromLoaded({
  audience: normalizeAudience({
    kind: 'specific_employee',
    employees: [
      { employeeDocumentId: 'doc-101', employeeId: '101' },
      { employeeDocumentId: 'doc-102', employeeId: '102' },
      { employeeDocumentId: 'missing-doc', employeeId: '9999' },
    ],
  }),
  employees: recipientEmployees,
  activeDeviceEmployees,
  now: searchNow,
});
deepEqual(resolved.recipients.map((row) => row.employeeId).sort(), ['101', '102'], 'Specific Employees resolves every selected eligible employee into one verified audience');
equal(resolved.excludedReasons.employee_not_found, 1, 'Specific Employees reports a selected employee record that disappeared before verification');
equal(new Set(resolved.recipients.map((row) => row.employeeId)).size, resolved.recipients.length, 'Specific Employees recipient resolution remains de-duplicated');

const operationalMembers = new Map([
  ['101', { employeeId: '101', employeeName: 'Supervisor Ready', group: 'cc', shift: 'day', shiftCode: 'D1' }],
  ['102', { employeeId: '102', employeeName: 'Manager Ready', group: 'er', shift: 'day', shiftCode: 'D50' }],
  ['104', { employeeId: '104', employeeName: 'Orientee Ready', group: 'cc', shift: 'day', shiftCode: 'O1', isOrientee: true }],
  ['105', { employeeId: '105', employeeName: 'Overtime No Device', group: 'gc', shift: 'day', shiftCode: 'D9' }],
  ['999', { employeeId: '999', employeeName: 'Missing Profile', group: 'cc', shift: 'day', shiftCode: 'D2' }],
]);
resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'on_duty_now' },
  employees: recipientEmployees,
  activeDeviceEmployees,
  operational: { members: operationalMembers },
  now: searchNow,
});
deepEqual(resolved.recipients.map((row) => row.employeeId), ['102', '104', '101'].sort((a, b) => {
  const names = { '101': 'Supervisor Ready', '102': 'Manager Ready', '104': 'Orientee Ready' };
  return names[a].localeCompare(names[b], 'en');
}), 'On Duty Now intersects effective roster membership with notification eligibility');
equal(resolved.excludedReasons.no_active_device, 1, 'On Duty Now reports an on-duty employee who lacks an active notification device');
equal(resolved.excludedReasons.missing_employee_profile, 1, 'On Duty Now reports schedule members missing an employee profile');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'on_duty_now', includeOrientees: false },
  employees: recipientEmployees,
  activeDeviceEmployees,
  operational: { members: operationalMembers },
  now: searchNow,
});
check(!resolved.recipients.some((row) => row.employeeId === '104'), 'On Duty Now Staff-only scope excludes active Orientees');
check(resolved.recipients.some((row) => row.employeeId === '101') && resolved.recipients.some((row) => row.employeeId === '102'), 'On Duty Now Staff-only scope preserves eligible scheduled Staff');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'next_shift', includeOrientees: true },
  employees: recipientEmployees,
  activeDeviceEmployees,
  operational: { members: operationalMembers },
  now: searchNow,
});
check(resolved.recipients.some((row) => row.employeeId === '104'), 'Next Shift Staff + Orientees scope includes active Orientees');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'next_shift', includeOrientees: false },
  employees: recipientEmployees,
  activeDeviceEmployees,
  operational: { members: operationalMembers },
  now: searchNow,
});
check(!resolved.recipients.some((row) => row.employeeId === '104'), 'Next Shift Staff-only scope excludes active Orientees');

resolved = resolveRecipientsFromLoaded({
  audience: { kind: 'operational_group', group: 'cc', slot: 'current' },
  employees: recipientEmployees,
  activeDeviceEmployees,
  operational: { members: operationalMembers },
  now: searchNow,
});
check(resolved.recipients.every((row) => row.operationalMember?.group === 'cc'), 'Specific Operational Group filters the effective roster before notification eligibility');
check(resolved.recipientPreview.some((row) => row.group === 'CC' && row.shiftCode), 'verified recipient preview preserves operational group and shift-code context');

// -----------------------------------------------------------------------------
// Static production contracts: legacy clients + verified exact snapshot + UI.
// -----------------------------------------------------------------------------
const root = path.resolve(__dirname, '..');
const functionsSource = fs.readFileSync(path.join(root, 'functions', 'index.js'), 'utf8');
const audienceSource = fs.readFileSync(path.join(root, 'functions', 'broadcastAudience.js'), 'utf8');
const profileSource = fs.readFileSync(path.join(root, 'app', 'ProfileGroupDetailScreen.tsx'), 'utf8');

check(functionsSource.includes("if (!payload.audience || typeof payload.audience !== 'object')"), 'preview callable keeps the legacy targetScope-only path for installed clients');
check(functionsSource.includes('const legacyAudience = await loadBroadcastAudience(targetScope);'), 'send callable keeps the legacy recipient resolver for installed clients without previewToken');
check(functionsSource.includes("db.collection('broadcastRecipientPreviews').doc(broadcastId)"), 'v2 preview stores a server-owned exact recipient snapshot');
check(functionsSource.includes('recipientEmployeeIds,'), 'v2 preview persists the exact verified employee-ID snapshot');
check(functionsSource.includes('messageHash,'), 'v2 preview binds verification to the exact title/body content');
check(functionsSource.includes('ownerUid: owner.callerUid'), 'v2 preview binds the snapshot to the authenticated Owner');
check(functionsSource.includes('expiresAtMs'), 'v2 preview has a bounded verification expiry');
check(functionsSource.includes("String(previewData.ownerUid || '') !== owner.callerUid"), 'send re-verifies snapshot ownership server-side');
check(functionsSource.includes("String(previewData.messageHash || '') !== broadcastMessageHash(title, body)"), 'send rejects message changes after verification');
check(functionsSource.includes('recipients = snapshotIds.map((employeeId) => ({ employeeId }));'), 'v2 send uses stored snapshot IDs instead of silently resolving a different audience');
check(functionsSource.includes('eventKey: `broadcast:${broadcastRef.id}:${employee.employeeId}`'), 'broadcast notification idempotency key remains unchanged');
check(functionsSource.includes("targetRoute: 'Alerts'"), 'broadcast notification route remains Alerts');
check(functionsSource.includes("if (!previewSnap.exists)"), 'send handles a missing temporary snapshot explicitly');
check(functionsSource.includes("existingBroadcast.verifiedPreviewUsed === true"), 'post-success retry can only replay a previously verified v2 broadcast');
check(functionsSource.includes("String(existingBroadcast.sentByUid || '') === owner.callerUid"), 'post-success retry remains bound to the authenticated Owner');
check(functionsSource.includes("String(existingBroadcast.title || '').trim() === title"), 'post-success retry requires the exact original broadcast content');
check(functionsSource.includes("replayed: true"), 'post-success network retries return the already-sent broadcast instead of resolving a new audience');
check(functionsSource.includes("if (Number(previewData.expiresAtMs || 0) <= Date.now())"), 'send fails safely when the verified snapshot expires');
check(functionsSource.includes("await previewRef.delete().catch"), 'successful v2 send removes its temporary recipient snapshot');
check(audienceSource.includes('db.collection("employees").limit(MAX_EMPLOYEE_DOCS).get()'), 'v2 recipient resolution reuses the bounded employees collection read');
check(audienceSource.includes('db.collection("notificationDevices").where("enabled", "==", true).limit(MAX_DEVICE_DOCS).get()'), 'v2 recipient resolution reuses the bounded enabled-device read contract');
check(audienceSource.includes('buildEmployeeSlotState'), 'current/next-shift audiences reuse the production Shift Event effective-assignment resolver');
check(audienceSource.includes('loadConfirmedBookingLeaveEvents'), 'current/next-shift audiences include confirmed Booking leave impact');
check(audienceSource.includes('audience.includeOrientees === false'), 'operational audience resolver enforces explicit Staff-only Orientee exclusion server-side');
check(audienceSource.includes('raw.includeOrientees !== false'), 'legacy operational audiences preserve the existing include-Orientees behavior when the new field is absent');
check(audienceSource.includes('rosterDailyCoverage'), 'current/next-shift audiences use production rosterDailyCoverage rather than invented schedule data');

check(profileSource.includes('Staff only') && profileSource.includes('Staff + Orientees'), 'operational audience UI exposes a compact Staff-only versus Staff + Orientees selector');
check(profileSource.includes('broadcastIncludeOrientees'), 'operational audience selection is bound into the client audience state');
check(profileSource.includes("includeOrientees: broadcastIncludeOrientees"), 'verified preview payload includes the selected Orientee scope');
check(profileSource.includes("typeof audience.includeOrientees === 'boolean'"), 'preview cache key changes when Orientee scope changes');
for (const label of ['All Eligible', 'Specific Employees', 'On Duty Now', 'Next Shift', 'Operational Group', 'Role Group']) {
  check(profileSource.includes(label), `Broadcast Recipient Builder exposes ${label}`);
}
check(profileSource.includes("targetScope: broadcastTargetScope, idToken"), 'existing preview callable token/targetScope compatibility remains visible to legacy loading regression');
check(profileSource.includes("action: 'search_employee'"), 'Specific Employee search stays behind the Owner callable instead of adding client Firestore reads');
check(profileSource.includes('const [selectedBroadcastEmployees, setSelectedBroadcastEmployees] = useState<BroadcastEmployeeCandidate[]>([])'), 'Specific Employees uses explicit multi-selection state');
check(profileSource.includes('employees: selectedBroadcastEmployees.map((employee) => ({'), 'Specific Employees sends selected identities in the audience contract');
check(profileSource.includes('blurOnSubmit={false}') && profileSource.includes('broadcastEmployeeSearchInputRef.current?.focus()'), 'Specific Employees supports keyboard-first repeated entry without forcing dismissal after each add');
check(profileSource.includes('keyboardShouldPersistTaps="always"'), 'selected-recipient controls remain tappable while the keyboard is open');
check(profileSource.includes('Keyboard.dismiss();'), 'verify/send transitions dismiss the keyboard before downstream confirmation or preview');
check(audienceSource.includes('classifyScheduleCode(member.shiftCode || member.code'), 'operational audience infers missing coverageStaff shift from the canonical schedule-code classifier');
check(audienceSource.includes('specificEmployeeTargetsForAudience'), 'server recipient resolution accepts legacy scalar and multi-recipient Specific Employee contracts');
check(profileSource.includes('broadcastPreviewInFlight.get(previewKey)'), 'recipient preview keeps in-flight request coalescing');
check(profileSource.includes('broadcastPreviewCache.get(previewKey)'), 'recipient preview keeps bounded in-memory reuse for the same exact composition');
check(profileSource.includes('setBroadcastTitle(value);\n    invalidateBroadcastPreview();') && profileSource.includes('setBroadcastBody(value);\n    invalidateBroadcastPreview();'), 'changing title/body always invalidates recipient verification, including in-flight previews');
check(profileSource.includes('broadcastDraftRevisionRef.current += 1;') && profileSource.includes('requestRevision !== broadcastDraftRevisionRef.current'), 'stale in-flight preview responses cannot re-authorize a changed broadcast draft');
check(profileSource.includes('broadcastPreviewIsFresh(cachedPreview, 10_000)'), 'cached previews are reused only with a send-safety expiry margin');
check((profileSource.match(/broadcastPreviewIsFresh\(broadcastPreview\)/g) || []).length >= 2, 'confirmation and send both reject an expired recipient snapshot client-side');
check(profileSource.includes('Recipient Preview Expired'), 'expired recipient snapshots have explicit user-facing recovery');
check(profileSource.includes('previewToken: broadcastPreview.previewToken'), 'send uses the verified preview token');
check(profileSource.includes('const hasRecipients = Number(nextPreview.eligibleCount || 0) > 0;'), 'zero-recipient previews cannot become send-authorized');
check(profileSource.includes('disabled={broadcasting || !broadcastPreviewVerified}'), 'send keeps the established stale-preview lock while zero-recipient previews remain unverified');
check(profileSource.includes("const audienceTileWidth: '31.7%' | '48.5%' | '100%'"), 'audience cards use explicit adaptive 3/2/1 widths without unsafe string widening');
check(!profileSource.slice(profileSource.indexOf('async function searchBroadcastEmployeeDirectory'), profileSource.indexOf('async function verifyBroadcastRecipients')).match(/\b(getDoc|getDocs|onSnapshot|collection|query|where)\s*\(/), 'Specific Employee search introduces no direct client Firestore query');


// -----------------------------------------------------------------------------
// End-to-end resolver integration against a deterministic Firestore-shaped fake.
// This proves the actual read path, not only the pure selectors above.
// -----------------------------------------------------------------------------
class FakeSnap {
  constructor(id, data) {
    this.id = id;
    this._data = data;
    this.exists = data !== undefined;
  }
  data() { return this._data; }
}
class FakeQuery {
  constructor(db, name, filters = [], limitCount = null) {
    this.db = db;
    this.name = name;
    this.filters = filters;
    this.limitCount = limitCount;
  }
  where(field, op, value) { return new FakeQuery(this.db, this.name, [...this.filters, [field, op, value]], this.limitCount); }
  limit(count) { return new FakeQuery(this.db, this.name, this.filters, count); }
  doc(id) {
    return {
      get: async () => {
        this.db.reads.push(`doc:${this.name}/${id}`);
        return new FakeSnap(id, this.db.byId(this.name, id));
      },
    };
  }
  async get() {
    this.db.reads.push(`query:${this.name}:${JSON.stringify(this.filters)}:${this.limitCount || ''}`);
    let rows = [...(this.db.collections[this.name] || [])];
    for (const [field, op, expected] of this.filters) {
      rows = rows.filter((row) => {
        const actual = row.data[field];
        if (op === '==') return actual === expected;
        if (op === '<=') return actual <= expected;
        if (op === '>=') return actual >= expected;
        if (op === 'array-contains') return Array.isArray(actual) && actual.includes(expected);
        throw new Error(`unsupported fake query op ${op}`);
      });
    }
    if (this.limitCount != null) rows = rows.slice(0, this.limitCount);
    return { docs: rows.map((row) => new FakeSnap(row.id, row.data)), empty: rows.length === 0 };
  }
}
class FakeDb {
  constructor(collections) { this.collections = collections; this.reads = []; }
  collection(name) { return new FakeQuery(this, name); }
  byId(name, id) { return (this.collections[name] || []).find((row) => row.id === id)?.data; }
}

(async () => {
  const integrationDate = '2026-08-19';
  const integrationNow = new Date('2026-08-19T04:30:00.000Z'); // 07:30 Riyadh
  const fakeDb = new FakeDb({
    employees: [
      { id: 'e101', data: { employeeId: '101', fullName: 'Leave Staff', role: 'employee' } },
      { id: 'e102', data: { employeeId: '102', fullName: 'Moved ER Staff', role: 'employee' } },
      { id: 'e103', data: { employeeId: '103', fullName: 'Booking Leave Staff', role: 'employee' } },
      { id: 'e104', data: { employeeId: '104', fullName: 'Overtime Staff', role: 'employee' } },
      { id: 'e105', data: { employeeId: '105', fullName: 'PFT Coverage Staff', role: 'employee' } },
      { id: 'e106', data: { employeeId: '106', fullName: 'Active Orientee', role: 'orientee' } },
    ],
    notificationDevices: [
      ...['101', '102', '103', '104', '105', '106'].map((employeeId) => ({
        id: `device-${employeeId}`,
        data: { employeeId, enabled: true, registrationStatus: 'active', permissionStatus: 'granted', expoPushToken: `ExpoPushToken[token${employeeId}]` },
      })),
    ],
    rosterDailyCoverage: [
      {
        id: `${integrationDate}_cc`,
        data: {
          onDutyStaffDay: [
            { employeeIdNormalized: '101', employeeName: 'Leave Staff', area: 'cc', shiftCode: 'D1' },
            { employeeIdNormalized: '102', employeeName: 'Moved ER Staff', area: 'gc', shiftCode: 'D10' },
            { employeeIdNormalized: '103', employeeName: 'Booking Leave Staff', area: 'er', shiftCode: 'D40' },
          ],
          onDutyStaffNight: [],
          coverageStaff: [
            // 102 is intentionally duplicated here because production coverage documents
            // expose regular operational staff in both primary and coverage lists.
            { employeeIdNormalized: '102', employeeName: 'Moved ER Staff', category: 'gc', shift: 'day', shiftCode: 'D10' },
            { employeeIdNormalized: '105', employeeName: 'PFT Coverage Staff', category: 'pft', shift: 'day', shiftCode: 'PFT' },
          ],
          orienteeStaff: [
            { employeeIdNormalized: '106', employeeName: 'Active Orientee', targetArea: 'cc', orienteeCode: 'O1', orienteeUnassigned: false, orienteeResolutionValid: true },
          ],
        },
      },
    ],
    shiftEvents: [
      {
        id: 'leave-101',
        data: { employeeIdNormalized: '101', employeeId: '101', eventType: 'annual_leave', status: 'operation_closed', scheduleImpactStatus: 'active', affectedDates: [integrationDate], startDate: integrationDate, endDate: integrationDate, shift: 'day' },
      },
      {
        id: 'move-102',
        data: { employeeIdNormalized: '102', employeeId: '102', eventType: 'code_change', status: 'approved_schedule_pending_update', scheduleImpactStatus: 'active', affectedDates: [integrationDate], startDate: integrationDate, endDate: integrationDate, shift: 'day', area: 'er', newShiftCode: 'D50' },
      },
      {
        id: 'add-104',
        data: { employeeIdNormalized: '104', employeeId: '104', eventType: 'overtime', status: 'operation_closed', scheduleImpactStatus: 'active', affectedDates: [integrationDate], startDate: integrationDate, endDate: integrationDate, shift: 'day', area: 'cc', code: 'D5' },
      },
    ],
    bookings: [
      {
        id: 'booking-103',
        data: {
          employeeId: '103', employeeName: 'Booking Leave Staff', status: 'approved',
          periodLabels: [periodLabelForDate(integrationDate)],
          segments: [{ vacationType: 'Annual Leave', from: integrationDate, to: integrationDate, shift: 'day' }],
        },
      },
    ],
  });
  const integrationResolved = await resolveBroadcastAudience({ db: fakeDb, audience: { kind: 'on_duty_now' }, now: integrationNow });
  deepEqual(integrationResolved.context, { serviceDate: integrationDate, shift: 'day', window: 'current' }, 'end-to-end resolver uses the correct current Riyadh operational slot');
  deepEqual(integrationResolved.recipients.map((row) => row.employeeId), ['106', '102', '104', '105'], 'end-to-end resolver applies Shift Events and confirmed Booking leave while preserving active specialty coverage staff and Orientees by legacy default');
  check(!integrationResolved.recipients.some((row) => row.employeeId === '101'), 'active Shift Event leave is excluded from the operational broadcast audience');
  check(!integrationResolved.recipients.some((row) => row.employeeId === '103'), 'confirmed Booking leave is excluded from the operational broadcast audience');
  const integrationStaffOnly = await resolveBroadcastAudience({ db: fakeDb, audience: { kind: 'on_duty_now', includeOrientees: false }, now: integrationNow });
  check(!integrationStaffOnly.recipients.some((row) => row.employeeId === '106'), 'end-to-end Staff-only operational scope excludes the active Orientee');
  check(integrationStaffOnly.recipients.some((row) => row.employeeId === '102') && integrationStaffOnly.recipients.some((row) => row.employeeId === '104') && integrationStaffOnly.recipients.some((row) => row.employeeId === '105'), 'end-to-end Staff-only operational scope preserves eligible scheduled Staff and coverage assignments');
  equal(integrationResolved.recipientPreview.filter((row) => row.employeeId === '102').length, 1, 'end-to-end resolver de-duplicates staff exposed in both primary and coverage lists');
  equal(integrationResolved.recipientPreview.find((row) => row.employeeId === '105')?.group, 'PFT', 'On Duty Now includes production coverageStaff specialties without pretending they are CC/GC/ER');
  equal(integrationResolved.recipientPreview.find((row) => row.employeeId === '102')?.group, 'ER', 'end-to-end preview reflects a Code Change into ER');
  equal(integrationResolved.recipientPreview.find((row) => row.employeeId === '102')?.shiftCode, 'D50', 'end-to-end preview preserves D50 after Code Change');
  check(fakeDb.reads.some((entry) => entry.startsWith('doc:rosterDailyCoverage/2026-08-19_cc')), 'end-to-end resolver reads production rosterDailyCoverage');
  check(fakeDb.reads.some((entry) => entry.includes('query:shiftEvents')), 'end-to-end resolver reads Shift Events');
  check(fakeDb.reads.some((entry) => entry.includes('query:bookings')), 'end-to-end resolver reads Booking leave');
  check(fakeDb.reads.some((entry) => entry.includes('query:employees')), 'end-to-end resolver uses the existing bounded employee eligibility source');
  check(fakeDb.reads.some((entry) => entry.includes('query:notificationDevices')), 'end-to-end resolver uses the existing enabled-device eligibility source');

  console.log(`\nBroadcast Recipient Builder v1.5 smoke passed: ${checks} assertions.`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
