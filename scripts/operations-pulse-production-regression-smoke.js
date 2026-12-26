const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const files = {
  data: read('app/operationsPulse/operationsPulseData.ts'),
  selectors: read('app/operationsPulse/operationsPulseSelectors.ts'),
  ui: read('app/operationsPulse/OperationsPulseContent.tsx'),
  manager: read('app/operationsPulse/PlanCapacityManager.tsx'),
  reports: read('app/ReportsScreen.tsx'),
  profile: read('app/ProfileScreen.tsx'),
  group: read('app/ProfileGroupDetailScreen.tsx'),
  guarded: read('app/viewAs/guardedFunctions.ts'),
};
let failures = 0;
function assert(condition, message) { if (condition) console.log(`PASS: ${message}`); else { failures += 1; console.error(`FAIL: ${message}`); } }
function includes(text, value, message) { assert(text.includes(value), message); }
function excludes(text, value, message) { assert(!text.includes(value), message); }

includes(files.reports, 'OperationsPulseContent', 'Reports route delegates to Operations Pulse');
includes(files.profile, "profileView === 'pulse'", 'Profile exposes Pulse');
includes(files.profile, "['owner', 'operation'].includes(normalizedRole)", 'Pulse access remains Owner + Operation');
excludes(files.group, "navigation.navigate('Reports'", 'Legacy Reports row remains removed');
includes(files.group, "title: 'Upload Schedule'", 'Existing Upload Schedule remains present');
includes(files.group, '<RosterImport visible={rosterModal}', 'RosterImport remains independently mounted');
excludes(files.manager, '<Modal', 'Plan/Capacity manager does not add a nested modal surface');
includes(files.ui, "onManagePlan={roleKey(user?.role) === 'owner'", 'Owner-only Plan/Capacity control is surfaced inside Pulse without touching Upload Schedule');

includes(files.data, "from '../viewAs/guardedFunctions'", 'Pulse uses guarded callables');
includes(files.data, "from './operationsPulseSelectors'", 'Pulse data contract re-exports the pure production selectors used by the UI');
excludes(files.selectors, 'firebase', 'Production selectors are independently testable without Firebase or React Native imports');
includes(files.data, "'loadOperationsPulseReadModel'", 'Pulse loads the materialized read model');
includes(files.data, 'clientSchemaVersion: READ_MODEL_SCHEMA_VERSION', 'Pulse requests its materialized schema explicitly for rolling compatibility');
includes(files.data, 'READ_MODEL_SCHEMA_VERSION = 5', 'Pulse client remains compatible with the schema v5 callable contract');
includes(files.guarded, "'loadOperationsPulseReadModel'", 'View As allows Pulse read');
for (const name of ['loadPlanBaselineControl','stagePlanBaselineOverride','activatePlanBaselineDraft','saveOperationsCapacityPeriod']) excludes(files.guarded, `'${name}'`, `View As does not whitelist ${name}`);
excludes(files.data, 'firebase/firestore', 'Pulse client has no raw Firestore import');
for (const api of ['getDocs(', 'getDoc(', 'collection(db', 'doc(db', 'addDoc(', 'setDoc(', 'updateDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(']) excludes(files.data, api, `Pulse client does not call ${api}`);
includes(files.data, 'const periodCache = new Map', 'Pulse uses an in-session period cache');
includes(files.data, 'const inFlightPeriodLoads = new Map', 'Pulse deduplicates concurrent period loads');
includes(files.data, 'isPulseRangeCached', 'Cached ranges avoid blocking reloads');

includes(files.ui, "{ key: 'period', label: 'Period' }", 'Duration includes Period');
includes(files.ui, "{ key: 'custom', label: 'Custom Range' }", 'Duration includes Custom Range');
excludes(files.ui, "label: '7 Days'", '7 Days is removed');
excludes(files.ui, "label: '30 Days'", '30 Days is removed');
includes(files.ui, "const GROUP_OPTIONS: readonly PulseGroupFilter[] = ['all', 'cc', 'gc', 'er']", 'Area filter is All/CC/GC/ER');
includes(files.ui, "const SHIFT_OPTIONS: readonly PulseShiftFilter[] = ['all', 'day', 'night']", 'Shift filter is All/Day/Night');
includes(files.data, "status: singlePeriod ? String(anchorBundle.capacity?.status || 'missing') : 'multiple_periods'", 'Cross-period custom ranges do not present one period capacity as authoritative');
includes(files.data, 'summarizeLeaveBundles(bundles)', 'Cross-period leave remains period-bounded and aggregates every touched period');
for (const section of ['Operational Pulse','Operational Map','Staffing & Load','Why It Changed','Event Report','People Movement','Educational Activities','Clinical Load']) includes(files.ui, section, `UI includes ${section}`);
for (const tag of ['<RangeBrief','<CoverageStory','<RequestsFlow','<EventsImpact','<LeaveOutlook','<DataReliability']) excludes(files.ui, tag, `Duplicate legacy section is not rendered: ${tag}`);
includes(files.ui, 'SourceHealthStrip', 'Source health is compact');
includes(files.ui, 'Load Stats could not be loaded. Coverage and Plan remain available.', 'Load Stats failure does not block Plan/Actual');
includes(files.data, 'const target = daysByEmployee.get(id) || new Set<string>()', 'Leave items aggregate by employee within the Period before shift conversion');
includes(files.data, 'days.forEach((day) => target.add(day))', 'Separate leave ranges contribute unique days to the same employee Period total');
excludes(files.manager, 'Alert.alert', 'Plan/Capacity uses inline feedback instead of native alert modals');
includes(files.ui, '`Show all ${rows.length} events`', 'Event Report can expand to every filtered event');
includes(files.ui, 'NON-HEADCOUNT', 'Event Report distinguishes non-headcount events');
includes(files.ui, 'eventTypes.map', 'Event Report includes a filtered event-type breakdown');
includes(files.ui, 'data.periodLabel.toUpperCase()', 'Capacity card names the actual selected Period');
includes(files.ui, 'requestSequence = useRef(0)', 'Requests are generation guarded');
includes(files.ui, 'requestId !== requestSequence.current', 'Stale results cannot overwrite filters');
includes(files.ui, 'eventShiftIdentityColors', 'Pulse uses Events Day/Night tokens');
includes(files.ui, 'riyadhOperationalContext(new Date()).serviceDate', 'Pulse starts on operational service date');
includes(files.ui, "useState<PulseShiftFilter>('all')", 'Pulse starts with the approved All-shifts filter');
includes(files.ui, 'PulseConstellation', 'Hero uses custom data graphics');
includes(files.ui, 'useReducedMotion()', 'Animations respect Reduce Motion');
includes(files.ui, 'withTiming(target', 'Real values drive animation');
includes(files.ui, 'width: 44, height: 44', 'Navigation touch target is 44pt');
includes(files.ui, "width >= 900 || presentation === 'web'", 'Pulse preserves responsive layout');
includes(files.ui, 'Missing source data is not treated as zero.', 'Missing source data is not shown as zero');
includes(files.ui, 'Staffing information is unavailable for this date.', 'Missing staffing has a concise unavailable state');
includes(files.selectors, 'const need = available ?', 'Operational need requires complete trusted inputs');
includes(files.selectors, ': null;', 'Missing operational metrics retain null instead of Profile or zero');
includes(files.ui, 'Load Stats not submitted', 'Missing Load Stats differs from zero load');
excludes(files.ui, '<PremiumCard style={[', 'PremiumCard does not receive unsafe style arrays');

includes(files.data, 'buildLeaveDaysByEmployee', 'Leave is consolidated per employee/period');
includes(files.data, 'if (total < 5) return 0', 'Leave totals below five days are excluded');
includes(files.data, 'fullWeeks * 4 + (remainder >= 5 ? 4 : 0)', 'Leave uses approved 7-day/4-shift conversion');
includes(files.data, 'eligibleOperationalEmployeeIds', 'Leave uses baseline eligibility');
includes(files.data, 'bookedLeaveShifts / requiredOperationalShifts', 'Leave utilization uses booked shifts over required shifts');

includes(files.manager, "'loadPlanBaselineControl'", 'Manager loads Plan Baseline control');
includes(files.manager, "'stagePlanBaselineOverride'", 'Manager stages baseline override');
includes(files.manager, "'activatePlanBaselineDraft'", 'Manager activates baseline explicitly');
includes(files.manager, "'saveOperationsCapacityPeriod'", 'Manager saves capacity independently');
excludes(files.manager, 'importScheduleManually', 'Manager never calls operational manual import');
excludes(files.manager, 'requestOneDriveScheduleSync', 'Manager never calls OneDrive sync');
includes(files.manager, "{ key: 'A', staffCount: 0, shiftsPerEmployee: 0 }", 'Capacity supports Group A');
includes(files.manager, "{ key: 'B', staffCount: 0, shiftsPerEmployee: 0 }", 'Capacity supports Group B');
includes(files.manager, 'Previous period defaults loaded', 'Previous period values are only defaults');
includes(files.manager, 'Confirm period capacity', 'Inherited capacity requires confirmation');
includes(files.manager, 'Available staff shifts', 'Capacity shows available staff shifts');
includes(files.manager, 'TOTAL REQUIRED', 'Capacity shows total required shifts');

const visibleStrings = [...files.ui.matchAll(/["'`]([^"'`]{4,})["'`]/g)].map((m) => m[1]).join('\n');
for (const term of ['Firebase','Firestore','Cloud Function','collection name','stack trace']) assert(!new RegExp(term, 'i').test(visibleStrings), `Visible Pulse copy hides internal term ${term}`);

if (failures) { console.error(`\nOPERATIONS PULSE REGRESSION: ${failures} failure(s)`); process.exit(1); }
console.log('\nOPERATIONS PULSE REGRESSION: PASS');
