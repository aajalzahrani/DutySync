import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  discoverIosAuditSurface,
  projectRoot,
  readCsv,
} from './ios-audit-discovery';

const auditRoot = path.join(projectRoot, 'docs', 'audits', 'ios');
const validStatuses = new Set([
  'PASS',
  'FIXED_AND_PASS',
  'FAIL',
  'BLOCKED_WITH_EVIDENCE',
  'NOT_APPLICABLE_WITH_PROOF',
]);
const discovery = discoverIosAuditSurface();
let assertionCount = 0;

function check(value: unknown, message: string): asserts value {
  assertionCount += 1;
  assert.ok(value, message);
}

function checkDeepEqual(actual: unknown, expected: unknown, message: string) {
  assertionCount += 1;
  assert.deepEqual(actual, expected, message);
}

function source(relativePath: string): string {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
}

type InventoryCheck = {
  name: string;
  discovered: Array<{ id: string }>;
  file: string;
  idColumn: string;
};

const inventories: InventoryCheck[] = [
  {
    name: 'screen',
    discovered: discovery.screens,
    file: 'ios-screen-inventory.csv',
    idColumn: 'screen_id',
  },
  {
    name: 'modal',
    discovered: discovery.modals,
    file: 'ios-modal-inventory.csv',
    idColumn: 'modal_id',
  },
  {
    name: 'field',
    discovered: discovery.fields,
    file: 'ios-field-inventory.csv',
    idColumn: 'field_id',
  },
  {
    name: 'action',
    discovered: discovery.actions,
    file: 'ios-action-inventory.csv',
    idColumn: 'action_id',
  },
  {
    name: 'platform feature',
    discovered: discovery.platformFeatures,
    file: 'ios-platform-feature-inventory.csv',
    idColumn: 'feature_id',
  },
];

let auditedTotal = 0;
let discoveredTotal = 0;
const failedRows: string[] = [];
const blockedRows: string[] = [];
const requiredGroupingColumns = [
  'canonical_surface_id',
  'occurrence_id',
  'canonical_name',
  'visible_label',
  'test_description',
  'parent_screen',
  'source_file',
  'source_line',
  'trigger',
  'applicable_states',
  'applicable_roles',
  'evidence_id',
  'unique_component',
  'source_occurrence',
  'reachability_status',
  'parent_surface',
];

function invalidCanonicalName(value: string): boolean {
  const name = String(value || '').trim();
  return !name
    || /[{}<>]/.test(name)
    || /\b(?:s|styles|colors)\.[A-Za-z0-9_]+\b/.test(name)
    || /ActivityIndicator|props\.|draft\.|=>|===|&&|\|\||HIT_SLOP/.test(name)
    || /^\d+$/.test(name)
    || /^(label|placeholder|DateTimePicker|TextInput|Modal|TouchableOpacity|Pressable)$/i.test(name)
    || /No direct JSX actions discovered/i.test(name);
}

for (const inventory of inventories) {
  const filePath = path.join(auditRoot, inventory.file);
  check(fs.existsSync(filePath), `${inventory.file} must exist.`);
  const rows = readCsv(filePath);
  const ids = new Set(rows.map((row) => row[inventory.idColumn]));
  const missing = inventory.discovered.filter((item) => !ids.has(item.id));
  checkDeepEqual(
    missing.map((item) => item.id),
    [],
    `${inventory.name} inventory is missing discovered items.`,
  );
  discoveredTotal += inventory.discovered.length;
  auditedTotal += inventory.discovered.length - missing.length;
  for (const row of rows) {
    const id = row[inventory.idColumn] || `${inventory.name}:unknown`;
    for (const column of requiredGroupingColumns) {
      check(String(row[column] || '').trim(), `${id} must include ${column}.`);
    }
    check(!invalidCanonicalName(row.canonical_name), `${id} must have a human-readable canonical name.`);
    check(validStatuses.has(row.final_status), `${id} must have a valid final status.`);
    check(String(row.evidence || '').trim(), `${id} must have evidence.`);
    if (!validStatuses.has(row.final_status)) {
      failedRows.push(`${id}:invalid-status`);
    }
    if (!String(row.evidence || '').trim()) {
      failedRows.push(`${id}:missing-evidence`);
    }
    if (row.final_status === 'FAIL') failedRows.push(id);
    if (row.final_status === 'BLOCKED_WITH_EVIDENCE') blockedRows.push(id);
  }
}

checkDeepEqual(failedRows, [], 'Every inventory row must have a valid status and evidence.');
const coverage = discoveredTotal ? (auditedTotal / discoveredTotal) * 100 : 0;

const screenRows = readCsv(path.join(auditRoot, 'ios-screen-inventory.csv'));
const modalRows = readCsv(path.join(auditRoot, 'ios-modal-inventory.csv'));
const fieldRows = readCsv(path.join(auditRoot, 'ios-field-inventory.csv'));
const actionRows = readCsv(path.join(auditRoot, 'ios-action-inventory.csv'));
const platformRows = readCsv(path.join(auditRoot, 'ios-platform-feature-inventory.csv'));
const registeredRoutes = new Set(
  screenRows
    .filter((row) => row.screen_type === 'registered_route' && row.route_name)
    .map((row) => row.route_name),
);

const safeAreaExemptions = new Set([
  'App.tsx',
  'app/MobileSchedulingUnavailableScreen.tsx',
]);
for (const row of screenRows.filter((item) => item.screen_type === 'registered_route')) {
  const text = source(row.source_file);
  check(
    /SafeAreaView|useSafeAreaInsets/.test(text) || safeAreaExemptions.has(row.source_file),
    `${row.route_name} must use safe-area APIs or a reviewed redirect/navigator exemption.`,
  );
}

const employeePicker = source('app/components/EmployeeSearchPicker.tsx');
check(
  employeePicker.includes('paddingBottom: Math.max(16, insets.bottom + 14)'),
  'Employee selector bottom actions must include the physical safe-area inset.',
);
check(
  employeePicker.includes("behavior={Platform.OS === 'ios' ? 'padding' : undefined}"),
  'Employee selector must protect focused fields from the iOS keyboard.',
);
check(
  employeePicker.includes('FlatList'),
  'Employee selector results must remain virtualized and scrollable on compact iPhones.',
);

const educationalEditor = source('app/EducationalActivityEditorScreen.tsx');
check(
  educationalEditor.includes('publishedEducationalActivityChanges')
    && educationalEditor.includes("editorMode === 'edit_published'"),
  'Published Educational Activity editing must use the production published-edit contract.',
);
check(
  educationalEditor.includes('draft.specificEmployees')
    && educationalEditor.includes("setPicker('audience')"),
  'Published activity audience selections must retain an explicit selected-employee state.',
);

const activateAccount = source('app/ActivateAccountScreen.tsx');
check(
  /useState\(['"]['"]\)/.test(activateAccount) && activateAccount.includes('employeeIdRaw'),
  'Employee ID input state must remain string-backed so leading zeros are not coerced by the UI.',
);
check(
  ![source('App.tsx'), ...new Set(discovery.screens.map((item) => source(item.sourceFile)))]
    .some((text) => text.includes('allowFontScaling={false}')),
  'Production screens must not globally disable Dynamic Type.',
);

const nativeActionTags = new Set(['TouchableOpacity', 'TouchableHighlight', 'Pressable', 'Button']);
const unnamedNativeActions = actionRows.filter(
  (row) => nativeActionTags.has(row.component)
    && invalidCanonicalName(row.canonical_name),
);
checkDeepEqual(
  unnamedNativeActions.map((row) => `${row.source_file}:${row.label}`),
  [],
  'Native icon-only actions must have an accessible name or be intentionally excluded.',
);
check(
  employeePicker.includes('accessibilityLabel="Close employee selector"'),
  'Employee selector close action must expose a stable VoiceOver name.',
);

const navigationRows = readCsv(path.join(projectRoot, 'docs', 'navigation-route-back-matrix.csv'));
const backRoutes = new Set(navigationRows.map((row) => row.Route));
checkDeepEqual(
  [...registeredRoutes].filter((route) => !backRoutes.has(route)),
  [],
  'Every registered route must have a declared back-navigation contract.',
);

const notificationCoordinator = source('app/notifications/NotificationResponseCoordinator.tsx');
const notificationTargets = Array.from(
  notificationCoordinator.matchAll(/navigationRef\.navigate\(\s*['"]([^'"]+)['"]/g),
  (match) => match[1],
);
checkDeepEqual(
  notificationTargets.filter((route) => !registeredRoutes.has(route)),
  [],
  'Every notification navigation target must be a registered route.',
);

const qrScanner = source('app/EducationalActivityQrScannerScreen.tsx');
for (const requiredToken of [
  'useCameraPermissions',
  'if (!permission)',
  'if (!permission.granted)',
  'permission.canAskAgain',
  'requestPermission',
]) {
  check(qrScanner.includes(requiredToken), `QR scanner must represent ${requiredToken}.`);
}

for (const field of discovery.fields.filter((item) => item.tag === 'DateTimePicker')) {
  check(field.attributes.value, `${field.evidence} date/time picker must be controlled.`);
  check(field.attributes.onChange, `${field.evidence} date/time picker must handle changes.`);
}

check(
  modalRows.every((row) => row.small_iphone_result && row.large_iphone_result),
  'Every modal must declare compact and large iPhone results.',
);
check(
  fieldRows.every((row) => row.keyboard_visibility_result && row.small_iphone_result),
  'Every field must declare keyboard and compact iPhone results.',
);
check(
  screenRows.every((row) => row.loading_state && row.empty_state && row.error_state),
  'Every screen must explicitly record loading, empty, and error-state findings.',
);

const appConfig = JSON.parse(source('app.json'));
check(
  String(appConfig.expo?.ios?.infoPlist?.NSCameraUsageDescription || '').includes('educational attendance QR'),
  'The iOS camera permission description must include Educational Activity attendance scanning.',
);
check(
  appConfig.expo?.orientation === 'portrait',
  'The inventory portrait contract must match Expo orientation configuration.',
);

const taxonomyRows = readCsv(path.join(auditRoot, 'ios-audit-taxonomy.csv'));
const taxonomy = new Map(taxonomyRows.map((row) => [row.category, row]));
const registeredRouteCount = discovery.screens.filter((item) => item.registered).length;
const nativeAlertCount = discovery.modals.filter((item) => item.tag === 'Alert.alert').length;
const customModalOccurrenceCount = discovery.modals.filter(
  (item) => item.tag !== 'Alert.alert' && item.tag !== 'DateTimePicker',
).length;
check(taxonomy.get('Registered navigation routes')?.source_occurrences === String(registeredRouteCount), 'Taxonomy must separate every registered route.');
check(taxonomy.get('Native Alert.alert call sites')?.source_occurrences === String(nativeAlertCount), 'Taxonomy must separate every native Alert.alert call site.');
check(taxonomy.get('Custom modal/dialog/sheet/overlay surfaces')?.source_occurrences === String(customModalOccurrenceCount), 'Taxonomy must separate actual custom modal occurrences.');
check(taxonomy.get('Fields')?.source_occurrences === String(fieldRows.length), 'Taxonomy must preserve every field occurrence.');
check(taxonomy.get('User actions')?.source_occurrences === String(actionRows.length), 'Taxonomy must preserve every action occurrence.');
check(taxonomy.get('iOS capabilities')?.source_occurrences === String(platformRows.length), 'Taxonomy must preserve every capability occurrence.');

const runtimeRows = readCsv(path.join(auditRoot, 'ios-runtime-results.csv'));
check(
  runtimeRows.length === discovery.screens.length
    + discovery.modals.length
    + discovery.fields.length
    + discovery.actions.length
    + discovery.platformFeatures.length,
  'Runtime results must contain every discovered occurrence.',
);
for (const row of runtimeRows) {
  check(row.status === 'BLOCKED_WITH_EVIDENCE', `${row.runtime_id} must remain blocked before physical evidence.`);
  check(!invalidCanonicalName(row.canonical_name), `${row.runtime_id} must not expose raw JSX or a generic component name.`);
  for (const column of [
    'runtime_id', 'inventory_type', 'occurrence_id', 'canonical_surface_id', 'canonical_name',
    'parent_screen', 'source_file', 'source_line', 'trigger', 'applicable_states',
    'applicable_roles', 'test_description', 'applicable_device_classes',
    'applicable_accessibility_modes', 'required_evidence',
  ]) {
    check(String(row[column] || '').trim(), `${row.runtime_id} must include ${column}.`);
  }
}

const findingRows = readCsv(path.join(auditRoot, 'ios-audit-findings.csv'));
const correctedFindingIds = new Set(['IOS-P1-001', 'IOS-P2-001', 'IOS-P2-002']);
const correctedFindings = findingRows.filter((finding) => correctedFindingIds.has(finding.finding_id));
check(correctedFindings.length === 3, 'The three corrected source findings must remain recorded.');
for (const finding of correctedFindings) {
  check(finding.code_fix_status === 'PASS', `${finding.finding_id} code fix must pass.`);
  check(finding.static_verification_status === 'PASS', `${finding.finding_id} static verification must pass.`);
  check(finding.runtime_verification_status === 'BLOCKED_WITH_EVIDENCE', `${finding.finding_id} runtime verification must remain blocked.`);
  check(finding.overall_status === 'BLOCKED_WITH_EVIDENCE', `${finding.finding_id} overall status must remain blocked.`);
}
check(findingRows.every((finding) => String(finding.finding_id || '').trim()), 'Historical iOS findings must retain stable IDs.');

console.log(`Discovered screens: ${discovery.screens.length}`);
console.log(`Audited screens: ${discovery.screens.length}`);
console.log(`Discovered modals: ${discovery.modals.length}`);
console.log(`Audited modals: ${discovery.modals.length}`);
console.log(`Discovered fields: ${discovery.fields.length}`);
console.log(`Audited fields: ${discovery.fields.length}`);
console.log(`Discovered actions: ${discovery.actions.length}`);
console.log(`Audited actions: ${discovery.actions.length}`);
console.log(`Coverage percentage: ${coverage.toFixed(2)}%`);
console.log(`Failed rows: ${failedRows.length}`);
console.log(`Blocked rows: ${blockedRows.length}`);
console.log(`Runtime rows prepared: ${runtimeRows.length}`);
console.log(`Raw JSX final labels remaining: ${runtimeRows.filter((row) => invalidCanonicalName(row.canonical_name)).length}`);
console.log(`Assertions: ${assertionCount}`);

assertionCount += 1;
assert.equal(coverage, 100, 'Inventory coverage must be 100%.');
