const fs = require('fs');
const path = require('path');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const backendText = read('functions/planBaselineService.js');
const pulseText = read('functions/operationsPulseReadModel.js');
const managerText = read('app/operationsPulse/PlanCapacityManager.tsx');
const uiText = read('app/operationsPulse/OperationsPulseContent.tsx');
const rosterImportText = read('app/components/RosterImport.tsx');
const rosterSyncText = read('functions/rosterSync.js');

let failures = 0;
function assert(condition, message) {
  if (condition) console.log(`PASS: ${message}`);
  else { failures += 1; console.error(`FAIL: ${message}`); }
}
function includes(text, value, message) { assert(text.includes(value), message); }
function excludes(text, value, message) { assert(!text.includes(value), message); }

for (const collection of ['rosterPlanBaselinePeriods', 'rosterPlanBaselineVersions', 'rosterPlanBaselineDays', 'operationsCapacityPeriods']) {
  includes(backendText, `"${collection}"`, `Plan/Capacity defines isolated collection ${collection}`);
}
includes(backendText, 'rosterDailyCoverage/{coverageId}', 'Auto baseline listens to coverage snapshots without changing upload flow');
includes(backendText, '.onCreate(onCoverageCreate)', 'Auto baseline stages only newly created coverage snapshots');
includes(backendText, 'rosterUploads/{uploadId}', 'Auto baseline separately observes the existing completed-upload marker');
includes(backendText, '.onWrite(confirmCompletedAutoImport)', 'Auto baseline confirms a source only after the existing import reports completion');
includes(backendText, 'currentPhase).toLowerCase() !== "completed"', 'Partial or failed imports cannot become an automatic Plan Baseline');
includes(backendText, 'loadCompletedCoverageSnapshot', 'Auto baseline verifies a complete successful coverage snapshot before capture');
includes(backendText, 'backfillAutoSourceDays', 'A successful clean import can replace unconfirmed partial capture data');
includes(backendText, 'activeVersionId: ready ? versionId : ""', 'Auto baseline activates only after all source types are ready');
includes(backendText, 'status: "superseded"', 'Manual activation preserves version history instead of overwriting silently');
includes(backendText, 'manualDraftVersionId', 'Manual override stages a draft before activation');
includes(backendText, 'parseWorkbookToCoverage', 'Manual override reuses the existing roster parser contract');
includes(backendText, 'rosterSync.__debug.parseWorkbook', 'Manual override uses the exact existing roster parser');
includes(backendText, 'rosterSync.__debug.saveCoverageSummaries', 'Manual override uses the exact existing coverage summarizer');
includes(backendText, 'createCoverageCaptureDb', 'Manual parser runs against an in-memory coverage capture adapter');
excludes(backendText, 'importScheduleManually', 'Plan Baseline never calls the operational manual import function');
excludes(backendText, 'requestOneDriveScheduleSync', 'Plan Baseline never calls OneDrive schedule sync');
excludes(backendText, 'employeeRosters', 'Plan Baseline never writes employeeRosters');
excludes(backendText, 'db.collection("rosterUploads")', 'Plan Baseline never writes or reads rosterUploads through application writes; it only observes the trigger snapshot');
excludes(managerText, '<Modal', 'Plan/Capacity manager does not add a nested React Native Modal surface');
includes(uiText, "onManagePlan={roleKey(user?.role) === 'owner'", 'Owner-only Plan/Capacity control lives inside Pulse, isolated from Upload Schedule');
includes(managerText, 'The operational roster, OneDrive sync, Power Automate, and Upload Schedule stay unchanged.', 'Manual activation explicitly confirms operational upload isolation');

includes(backendText, 'profile.nineCodeAssignments / profile.workingAssignments > 0.70', '9-code exclusion threshold is strictly greater than 70%');
includes(backendText, 'codes.every((code) => code.startsWith("9"))', 'One employee-day is classified as 9-code only when all observed work codes start with 9');
includes(backendText, 'if (total < 5) return 0', 'Leave totals under five days are excluded');
includes(backendText, 'fullWeeks * 4 + (remainder >= 5 ? 4 : 0)', 'Leave shifts follow the approved 7-day/4-shift rule');

includes(backendText, 'groups: [normalizeCapacityGroup(value?.groups?.[0], "A"), normalizeCapacityGroup(value?.groups?.[1], "B")]', 'Capacity supports generic Group A and Group B');
includes(backendText, 'dayRequired = safeNumber(input.dayNeed) * safeNumber(config.scheduleDays)', 'Day required shifts equal daily Day need times schedule days');
includes(backendText, 'nightRequired = safeNumber(input.nightNeed) * safeNumber(config.scheduleDays)', 'Night required shifts equal daily Night need times schedule days');
includes(backendText, 'capacity: safeNumber(group.staffCount) * safeNumber(group.shiftsPerEmployee)', 'Group capacity equals staff count times shifts per employee');
includes(backendText, 'balance: availableStaffShifts - requiredOperationalShifts', 'Staffing balance is Available minus Required');
includes(backendText, 'status: "inherited"', 'A new period can inherit prior period capacity as an unconfirmed default');
includes(backendText, 'scheduleDays: previousConfig.scheduleDays', 'Inherited capacity preserves the prior period schedule-day default');
includes(managerText, 'Previous period defaults loaded', 'UI labels inherited capacity as requiring review');
includes(managerText, 'Group A', 'UI exposes Group A');
includes(managerText, "{ key: 'B', staffCount: 0, shiftsPerEmployee: 0 }", 'UI exposes Group B');
includes(managerText, 'Confirm period capacity', 'Inherited capacity requires explicit confirmation');

includes(pulseText, 'PULSE_SCHEMA_VERSION = 6', 'Pulse read model schema is version 6');
includes(pulseText, 'clean(group).toUpperCase()', 'Load Stats document ID uses the production uppercase group identity');
includes(pulseText, 'plan_baseline_managed', 'Daily operational roster updates never change Plan');
excludes(pulseText, 'db.collection("rosterDailyCoverage").doc(`${date}_${rosterType}`)', 'Pulse roster-upload trigger no longer rereads mutable operational coverage');
includes(pulseText, 'loadActiveBaselineForPeriod', 'Pulse Plan reads the active isolated baseline');
includes(pulseText, 'syncOperationsPulseOnPlanBaselineWrite', 'Pulse rebuilds when a new baseline version becomes active');
includes(pulseText, 'syncOperationsPulseOnCapacityWrite', 'Pulse rebuilds when capacity is confirmed or edited');
excludes(pulseText.match(/UNAVAILABLE_EVENT_TYPES = new Set\(\[[\s\S]*?\]\);/)?.[0] || '', 'early_leave', 'Early Leave does not reduce Actual');
excludes(pulseText.match(/UNAVAILABLE_EVENT_TYPES = new Set\(\[[\s\S]*?\]\);/)?.[0] || '', 'late_coming', 'Late Coming does not reduce Actual');
includes(pulseText, 'eventReport: compactEventReport', 'Pulse materializes detailed Event Report data');

includes(uiText, "{ key: 'period', label: 'Period' }", 'Pulse offers Period duration');
includes(uiText, "{ key: 'custom', label: 'Custom Range' }", 'Pulse offers Custom Range duration');
excludes(uiText, "label: '7 Days'", 'Pulse no longer exposes 7 Days duration');
excludes(uiText, "label: '30 Days'", 'Pulse no longer exposes 30 Days duration');
includes(uiText, 'Event Report', 'Pulse includes a filtered Event Report');
includes(uiText, 'Staffing & Load', 'Pulse includes combined staffing and Load intelligence');
includes(uiText, 'People Movement', 'Pulse consolidates leave and request movement without duplicate Leave cards');
includes(uiText, 'selectPulseEventReport', 'Event Report follows Pulse area/shift/range filters');
includes(uiText, 'PlanCapacityManager', 'Owner can open Plan/Capacity controls from Pulse');
includes(uiText, 'Coverage and Plan remain available.', 'Load Stats failure does not block Plan/Actual reporting');

// Load pure Plan Baseline helpers without installing production dependencies in this smoke environment.
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'xlsx') return {};
  if (request === './rosterSync' && parent?.filename?.endsWith('planBaselineService.js')) return { __debug: {} };
  if (request === './rosterImportBatchWriter' && parent?.filename?.endsWith('planBaselineService.js')) return { createBoundedBatchWriter: () => ({ set: async () => {}, flush: async () => {} }) };
  return originalLoad.apply(this, arguments);
};
let plan;
try { plan = require(path.join(root, 'functions', 'planBaselineService.js')); }
finally { Module._load = originalLoad; }

const debug = plan.__debug;
assert(debug.leaveShiftsFromDays(0) === 0 && debug.leaveShiftsFromDays(4) === 0, 'Executable leave rule excludes totals below 5 days');
assert(debug.leaveShiftsFromDays(5) === 4 && debug.leaveShiftsFromDays(7) === 4, 'Executable leave rule maps 5-7 days to 4 shifts');
assert(debug.leaveShiftsFromDays(10) === 4 && debug.leaveShiftsFromDays(12) === 8 && debug.leaveShiftsFromDays(14) === 8, 'Executable leave rule handles longer period totals correctly');

const capacity = debug.calculateCapacity({
  scheduleDays: 42,
  areas: {
    cc: { dayNeed: 20, nightNeed: 18, groups: [{ key: 'A', staffCount: 25, shiftsPerEmployee: 36 }, { key: 'B', staffCount: 20, shiftsPerEmployee: 30 }] },
    gc: { dayNeed: 0, nightNeed: 0, groups: [{ key: 'A', staffCount: 0, shiftsPerEmployee: 0 }, { key: 'B', staffCount: 0, shiftsPerEmployee: 0 }] },
    er: { dayNeed: 0, nightNeed: 0, groups: [{ key: 'A', staffCount: 0, shiftsPerEmployee: 0 }, { key: 'B', staffCount: 0, shiftsPerEmployee: 0 }] },
  },
});
assert(capacity.areas.cc.requiredOperationalShifts === 1596, 'Executable CC required shifts are Day+Night daily need × 42');
assert(capacity.areas.cc.availableStaffShifts === 1500, 'Executable Group A+B capacity totals 1500 shifts');
assert(capacity.areas.cc.balance === -96, 'Executable capacity balance reports a 96-shift shortage');
assert(capacity.areas.cc.requiredStaffEquivalent === null, 'Incompatible Group A/B shift assumptions do not invent a staff equivalent');

const compatibleCapacity = debug.calculateCapacity({
  scheduleDays: 10,
  areas: {
    cc: { dayNeed: 3, nightNeed: 3, groups: [{ key: 'A', staffCount: 4, shiftsPerEmployee: 10 }, { key: 'B', staffCount: 2, shiftsPerEmployee: 10 }] },
    gc: { dayNeed: 0, nightNeed: 0, groups: [{ key: 'A', staffCount: 0, shiftsPerEmployee: 0 }, { key: 'B', staffCount: 0, shiftsPerEmployee: 0 }] },
    er: { dayNeed: 0, nightNeed: 0, groups: [{ key: 'A', staffCount: 0, shiftsPerEmployee: 0 }, { key: 'B', staffCount: 0, shiftsPerEmployee: 0 }] },
  },
});
assert(compatibleCapacity.areas.cc.balance === 0, 'Compatible A+B capacity can report exact balance');
assert(compatibleCapacity.areas.cc.requiredStaffEquivalent === 6, 'Required Staff Equivalent is calculated when active groups share one shifts-per-employee assumption');

const surplusCapacity = debug.calculateCapacity({
  scheduleDays: 10,
  areas: {
    cc: { dayNeed: 2, nightNeed: 2, groups: [{ key: 'A', staffCount: 5, shiftsPerEmployee: 10 }, { key: 'B', staffCount: 0, shiftsPerEmployee: 0 }] },
    gc: { dayNeed: 0, nightNeed: 0, groups: [] }, er: { dayNeed: 0, nightNeed: 0, groups: [] },
  },
});
assert(surplusCapacity.areas.cc.balance === 10, 'Group A-only capacity reports surplus correctly');
assert(surplusCapacity.areas.cc.requiredStaffEquivalent === 4, 'Group A-only capacity has a meaningful staff equivalent');

function staff(id, name, code) { return { employeeId: id, employeeIdNormalized: id, employeeName: name, shiftCode: code }; }
const byDate = {};
for (let day = 1; day <= 10; day += 1) {
  const date = `2026-08-${String(day).padStart(2, '0')}`;
  byDate[date] = {
    cc: { onDutyStaffDay: [staff('001', 'Nine Staff', day <= 8 ? '9B' : 'D'), staff('002', 'Seventy Staff', day <= 7 ? '9C' : 'D'), staff('003', 'Full Nine Staff', '9EM')], onDutyStaffNight: [], coverageStaff: [] },
    admin: { onDutyStaffDay: day === 1 ? [staff('001', 'Nine Staff', 'D')] : [], onDutyStaffNight: [], coverageStaff: [] },
  };
}
const profiles = debug.baselineEmployeeProfile(byDate);
const nine = profiles.get('id:1');
const seventy = profiles.get('id:2');
const fullNine = profiles.get('id:3');
assert(nine.workingAssignments === 10 && nine.nineCodeAssignments === 7 && nine.nineCodeRatio === 0.7 && nine.excludedFromOperationalLeave === false, 'Mixed same-day operational code prevents false 9-code exclusion and exactly 70% is retained');
assert(seventy.workingAssignments === 10 && seventy.nineCodeAssignments === 7 && seventy.excludedFromOperationalLeave === false, 'Exactly 70% 9-code staff are not excluded');
assert(fullNine.workingAssignments === 10 && fullNine.nineCodeAssignments === 10 && fullNine.excludedFromOperationalLeave === true, '100% 9-code staff are excluded');

// A true >70% example.
byDate['2026-08-01'].admin.onDutyStaffDay = [];
const profiles2 = debug.baselineEmployeeProfile(byDate);
const nine2 = profiles2.get('id:1');
assert(nine2.nineCodeAssignments === 8 && nine2.nineCodeRatio === 0.8 && nine2.excludedFromOperationalLeave === true, 'More than 70% 9-code working days are excluded from operational leave');

// Protected operational upload files must never be changed by this feature. The installer also verifies their SHA256.
assert(rosterImportText.includes("httpsCallable(cloudFunctions, 'importScheduleManually')"), 'Operational manual upload flow remains present in RosterImport');
assert(rosterSyncText.includes('saveCoverageSummaries'), 'Operational roster sync engine remains present and reusable without modification');

if (failures) {
  console.error(`\nPLAN BASELINE + CAPACITY SMOKE: ${failures} failure(s)`);
  process.exit(1);
}
console.log('\nPLAN BASELINE + CAPACITY SMOKE: PASS');
