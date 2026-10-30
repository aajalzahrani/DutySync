const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = process.cwd();
const equipmentPath = path.join(root, 'app', 'RespiratoryEquipmentScreen.tsx');
const loadStatsPath = path.join(root, 'app', 'LoadStatsScreen.tsx');
const visualsPath = path.join(root, 'app', 'components', 'OperationalPremiumVisuals.tsx');
const equipment = canonical(fs.readFileSync(equipmentPath, 'utf8'));
const loadStats = canonical(fs.readFileSync(loadStatsPath, 'utf8'));
const visuals = canonical(fs.readFileSync(visualsPath, 'utf8'));
let passed = 0;

function canonical(value) { return value.replace(/\r\n/g, '\n'); }
function sha(value) { return crypto.createHash('sha256').update(value).digest('hex').toUpperCase(); }
function segment(source, start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, `Missing protected start marker: ${start.slice(0, 48)}`);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `Missing protected end marker: ${end.slice(0, 48)}`);
  return source.slice(a, b);
}
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${passed}: ${label}`);
}

check('Equipment uses the dedicated premium hero with current end-user copy.', () => {
  assert.match(equipment, /EquipmentHero/);
  assert.match(visuals, /EQUIPMENT/);
  assert.match(visuals, /Respiratory Equipment/);
  assert.match(visuals, /Find, scan and act/);
});
check('Equipment hero integrates Back without changing menu versus workspace behavior.', () => {
  assert.match(visuals, /menu \? goBackOrFallback\(navigation, APP_HOME_FALLBACK\) : setMode\('menu'\)/);
  assert.match(equipment, /gestureEnabled: Platform\.OS === 'ios' && mode === 'menu'/);
  assert.match(equipment, /if \(mode !== 'menu'\) \{\s*setMode\('menu'\);\s*return true;/);
});
check('Equipment tool menu is adaptive and intentionally limited to two columns.', () => {
  assert.match(equipment, /testID="equipment-tool-grid"/);
  assert.match(equipment, /minItemWidth=\{148\} maxColumns=\{2\}/);
});
check('Equipment preserves all four real workflows.', () => {
  for (const text of ['Update Device', 'Search Device', 'Current Report', 'Readiness']) assert.ok(equipment.includes(text));
  assert.match(equipment, /onPress=\{\(\) => setMode\('update'\)\}/);
  assert.match(equipment, /onPress=\{\(\) => setMode\('search'\)\}/);
  assert.match(equipment, /onPress=\{loadReport\}/);
  assert.match(equipment, /onPress=\{openReadiness\}/);
});
check('Equipment paginated report shows actual loaded rows and their status, not an invented global status aggregate.', () => {
  assert.match(equipment, /Showing \{reportRows\.length\} loaded device/);
  assert.match(equipment, /reportRows\.map\(\(row\) => \([\s\S]*?row\.statusName \|\| 'Not Set'/);
  assert.match(equipment, /hasMoreReport \? \([\s\S]*?onPress=\{loadMoreReport\}[\s\S]*?disabled=\{loadingMoreReport\}/);
});
check('Equipment readiness uses a 3-column-capable real-data grid.', () => {
  assert.match(equipment, /testID=\{`equipment-readiness-\$\{row\.deviceTypeId\}`\}/);
  assert.match(equipment, /minItemWidth=\{92\} maxColumns=\{3\}/);
  for (const field of ['row.available', 'row.inUse', 'row.soiledCleaning', 'row.maintenance', 'row.missing']) assert.ok(equipment.includes(field));
});
check('Equipment keeps view/update/export role contracts.', () => {
  assert.match(equipment, /const canView = canViewRespiratoryEquipment\(user\?\.role\)/);
  assert.match(equipment, /const canUpdate = canUpdateRespiratoryEquipment\(user\?\.role\)/);
  assert.match(equipment, /const canExport = canExportRespiratoryReport\(user\?\.role\)/);
  assert.match(equipment, /const canMutate = canUpdate && !session\.isViewAsActive/);
  assert.match(equipment, /!canMutate \? <EmptyBox title="View only"/);
});
check('Equipment keeps local lookup filtering and OCR boundaries.', () => {
  assert.doesNotMatch(equipment, /searchRespiratoryLookupItems/);
  assert.match(equipment, /EquipmentPlateScannerModal/);
  assert.match(equipment, /handleOcrConfirm/);
});
check('Equipment keeps scan, lookup, search, report, readiness and update service calls.', () => {
  for (const token of [
    'lookupRespiratoryDevices(',
    'searchRespiratoryDevices(',
    'loadRespiratoryReportPage(',
    'loadRespiratoryReadiness(',
    'loadRespiratoryReadinessDevices(',
    'updateRespiratoryDeviceStatus(',
    'loadRespiratoryLogs(',
  ]) assert.ok(equipment.includes(token), token);
});
check('Equipment redesign adds no direct Firestore API surface.', () => {
  assert.doesNotMatch(equipment, /firebase\/firestore/);
  assert.doesNotMatch(visuals, /firebase|firestore|onSnapshot|collection\(|getDoc\(|setDoc\(|updateDoc\(/i);
});
check('Equipment premium graphics do not introduce fake readiness numbers.', () => {
  assert.doesNotMatch(visuals, /\b(?:5 Shifts|Balanced|All checked|95%|100%)\b/);
});
check('Equipment reviewed lazy lookup lifecycle is frozen and actual production behavior is mandatory.', () => {
  const contract=require('./fixtures/equipment-lookup-v2.contract.json');
  const value = segment(equipment, '  async function loadEquipmentLookups()', '\n\n  function hydrateForm');
  assert.equal(sha(value), contract.lookupSha256);
  const env={...process.env};delete env.DUTYSYNC_EQUIPMENT_BEHAVIOR_SOURCE;
  const run=require('node:child_process').spawnSync(process.execPath,[contract.requiredBehaviorSuite],{cwd:root,env,encoding:'utf8',windowsHide:true});
  assert.equal(run.status,0,run.stdout+run.stderr);process.stdout.write(run.stdout);
});
check('Equipment reviewed loadDevice function stays frozen after stale-rejection repair.', () => {
  const value = segment(equipment, '  async function loadDevice', '\n\n  async function handleScan');
  assert.equal(sha(value), require('./fixtures/equipment-lookup-v2.contract.json').loadDeviceSha256);
});

check('Load Stats uses the dedicated Working Hours Pulse premium hero.', () => {
  assert.match(loadStats, /LoadStatsHero/);
  assert.match(visuals, /WORKING HOURS PULSE/);
});
check('Load Stats hero receives the exact current selection context.', () => {
  assert.match(loadStats, /dateLabel=\{formatShortDate\(shiftInfo\.date\)\}/);
  assert.match(loadStats, /shiftLabel=\{shiftLabel\}/);
  assert.match(loadStats, /groupLabel=\{groupLabel\}/);
});
check('Load Stats has a real 3-column-capable signal layer.', () => {
  assert.match(loadStats, /testID="load-stats-signal-grid"/);
  assert.match(loadStats, /minItemWidth=\{104\} maxColumns=\{3\}/);
  assert.match(loadStats, /readyAreaCount/);
  assert.match(loadStats, /activeAreaCount/);
  assert.match(loadStats, /inactiveAreaCount/);
});
check('Load Stats signal values are derived from the existing form only.', () => {
  assert.match(loadStats, /findIncompleteLoadStatsAreas\(\{ areas, values: hours, operationalStates \}\)/);
  assert.match(loadStats, /operationalStates\[area\] === 'active'/);
  assert.match(loadStats, /Number\(hours\[area\] \|\| 0\) > 0/);
});
check('Load Stats keeps content-heavy area cards at a maximum of two columns.', () => {
  assert.match(loadStats, /<AdaptiveGrid minItemWidth=\{134\} maxColumns=\{2\}/);
});
check('Load Stats period and area selectors meet the approximately 44pt target.', () => {
  assert.match(loadStats, /chip: \{ minHeight: 44,/);
  assert.match(loadStats, /accessibilityState=\{\{ selected: active \}\}/);
});
check('Load Stats route binding remains authoritative.', () => {
  assert.match(loadStats, /readLoadStatsSelectionFromRouteParams\(route\?\.params\)/);
  assert.match(loadStats, /routeContextActive && routeInitialDate && routeInitialShift/);
  assert.match(loadStats, /\{ date: routeInitialDate, shift: routeInitialShift \}/);
});
check('Load Stats Acting Supervisor scope remains intact.', () => {
  assert.match(loadStats, /useActingSupervisorAccess/);
  assert.match(loadStats, /isActingSupervisorSlotAllowed/);
  assert.match(loadStats, /validateActingSupervisorWrite/);
  assert.match(loadStats, /purpose: 'load_stats'/);
  assert.match(loadStats, /actingSupervisorAccess\.nextSlot/);
});
check('Load Stats keeps exact read and write services.', () => {
  assert.equal((loadStats.match(/readLoadStats\(/g) || []).length, 1);
  assert.equal((loadStats.match(/saveLoadStats\(/g) || []).length, 1);
  assert.equal((loadStats.match(/getDoc\(doc\(db, 'settings', 'coverage'\)\)/g) || []).length, 1);
});
check('Load Stats keeps Demo read and write isolation.', () => {
  assert.match(loadStats, /demoMode\.isDemoMode/);
  assert.match(loadStats, /readDemoLoadStats/);
  assert.match(loadStats, /type: 'save_load_stats'/);
});
check('Load Stats keeps dashboard freshness notification after save.', () => {
  assert.match(loadStats, /notifyDashboardLoadStatsSaved\(selectionAtSave\)/);
});
check('Load Stats uses real validation state and introduces no fake concept metrics.', () => {
  assert.match(loadStats, /findIncompleteLoadStatsAreas/);
  assert.doesNotMatch(loadStats, /5 Shifts|Balanced|All checked|fake|mock metric/i);
});
check('Load Stats visuals add no backend work.', () => {
  assert.doesNotMatch(visuals, /firebase|firestore|onSnapshot|collection\(|query\(|getDoc\(|setDoc\(|updateDoc\(|httpsCallable/i);
});
check('Load Stats read lifecycle still uses concurrent coverage plus exact stats read.', () => {
  assert.match(loadStats, /const \[coverageSnap, liveStatsResult\] = await Promise\.all\(\[/);
  assert.match(loadStats, /getDoc\(doc\(db, 'settings', 'coverage'\)\)/);
  assert.match(loadStats, /readLoadStats\(selection\)/);
});
check('Load Stats area state contract is unchanged.', () => {
  for (const state of ["'active'", "'no_patients'", "'closed'"]) assert.ok(loadStats.includes(state));
  assert.match(loadStats, /Active areas need working hours above zero/);
  assert.match(loadStats, /const completedAreaCount = Math\.max\(0, areas\.length - incompleteAreas\.length\)/);
  assert.match(loadStats, /if \(completedAreaCount === 0\) \{[\s\S]*?'Nothing to save yet'[\s\S]*?return;/);
  assert.match(loadStats, /Reminders continue until every area is complete/);
});
check('Load Stats preserves exact selection before save to prevent context drift.', () => {
  assert.match(loadStats, /const selectionAtSave = loadStatsSelection/);
  assert.match(loadStats, /const valuesAtSave = Object\.freeze\(\{ \.\.\.hours \}\)/);
  assert.match(loadStats, /const operationalStatesAtSave = Object\.freeze\(\{ \.\.\.operationalStates \}\)/);
});
check('Load Stats keeps the original Save CTA semantics.', () => {
  assert.match(loadStats, /Complete Shift Load Stats/);
  assert.match(loadStats, /Save Clinic Needs/);
});

console.log(`PASS: Equipment + Load Stats Premium Pack B smoke (${passed}/${passed}).`);
