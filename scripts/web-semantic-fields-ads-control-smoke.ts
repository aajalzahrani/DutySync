import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
let assertions = 0;

function read(relative: string) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function pass(message: string) {
  assertions += 1;
  console.log(`PASS: ${message}`);
}

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  pass(message);
}

const pickerFiles = [
  'app/BookingsScreen.tsx',
  'app/EducationalActivityEditorScreen.tsx',
  'app/EmployeeManagementScreen.tsx',
  'app/EventsScreen.tsx',
  'app/HelpfulToolsScreen.tsx',
  'app/NewRequestScreen.tsx',
  'app/OfficialScheduleExportModal.tsx',
  'app/RequestSettingsScreen.tsx',
  'app/ScheduleBuilderScreen.tsx',
  'app/SchedulingEmployeeProfileEditorScreen.tsx',
  'app/SchedulingEmployeeProfilesReadinessScreen.tsx',
  'app/SwapRequestScreen.tsx',
];

for (const file of pickerFiles) {
  assert(read(file).includes("from './components/SemanticDateTimePicker'"), `${file} uses the cross-platform semantic picker`);
}

const directPickerImports = fs.readdirSync(path.join(root, 'app'), { recursive: true })
  .filter((entry) => typeof entry === 'string' && /\.(ts|tsx)$/.test(entry))
  .map((entry) => `app/${String(entry).split(path.sep).join('/')}`)
  .filter((file) => read(file).includes("@react-native-community/datetimepicker"));
assert(
  directPickerImports.length === 1 && directPickerImports[0] === 'app/components/SemanticDateTimePicker.tsx',
  'the native DateTimePicker package is isolated behind one adapter',
);

const pickerWeb = read('app/components/SemanticDateTimePicker.web.tsx');
assert(pickerWeb.includes("'datetime-local'") && pickerWeb.includes("type: inputType"), 'web date/time adapter uses native browser input types');
assert(pickerWeb.includes('getFullYear()') && !pickerWeb.includes('toISOString().slice(0, 16)'), 'web date/time adapter preserves local date and time');

const semanticWeb = read('app/components/SemanticTextInput.web.tsx');
assert(semanticWeb.includes("React.createElement('input'") && semanticWeb.includes("'select'") && semanticWeb.includes("React.createElement('textarea'"), 'semantic text adapter supports input, select, and textarea');

const primitives = read('app/portal/ui/PortalPrimitives.tsx');
assert(primitives.includes("from '../../components/SemanticTextInput'"), 'PortalField is backed by the shared semantic input layer');

const appControlWeb = read('app/appControl/AppControlScreen.web.tsx');
assert(appControlWeb.includes("key: 'mobile-ads'") && appControlWeb.includes('<MobileAdsPanel'), 'App Control exposes a dedicated Mobile Ads tab');
assert(appControlWeb.includes('semanticType="datetime-local"'), 'App Control datetime values use datetime-local inputs');
assert(appControlWeb.includes('semanticType="number"'), 'App Control numeric values use number inputs');
assert(appControlWeb.includes('semanticType="url"'), 'App Control URLs use URL inputs');
assert(appControlWeb.includes('options={[{ label: \'Android\''), 'Known Release platform uses a select control');
assert(appControlWeb.includes('updateAdsSettings(value, Number(current.revision || 0))'), 'Mobile Ads changes use revision-safe App Control service wiring');

const service = read('app/appControl/appControlService.ts');
assert(service.includes("'updateAdsSettings'") && service.includes('adsSettings: data.adsSettings'), 'client service loads and updates Mobile Ads settings');

const types = read('app/appControl/appControlTypes.ts');
assert(types.includes('export type AppControlAdsSettings') && types.includes('adsSettings: AppControlAdsSettings'), 'App Control snapshot has a typed Mobile Ads contract');

const functionSource = read('functions/appControl.js');
assert(functionSource.includes('db.collection("appSettings").doc("ads")') && functionSource.includes('async function updateAdsSettings'), 'App Control backend reads and writes appSettings/ads');
assert(functionSource.includes('update_mobile_ads_settings'), 'Mobile Ads updates are audit logged');

const indexSource = read('functions/index.js');
assert(indexSource.includes('updateAdsSettings: appControlHandlers.updateAdsSettings'), 'updateAdsSettings callable is exported');

const scheduling = read('app/SchedulingOwnerWorkflowScreen.tsx');
assert(scheduling.includes('semanticType="date"') && scheduling.includes('semanticType="number"'), 'manual scheduling web fields use semantic date and number controls');

const iconSource = read('app/icons/DutySyncIonicons.web.tsx');
assert(iconSource.includes("has('phone-portrait'"), 'Mobile Ads tab has a dedicated SVG device icon');


const legacyPortal = read('app/OperationsPortalScreen.tsx');
assert(legacyPortal.includes("from './components/SemanticTextInput'"), 'legacy portal date and select fields use the central semantic input layer');
assert(legacyPortal.includes('semanticType="date"') && legacyPortal.includes('options={normalizedOptions}'), 'legacy portal uses browser date and select controls without local raw HTML patches');
assert(!legacyPortal.includes('<input') && !legacyPortal.includes('<select'), 'legacy portal contains no one-off raw HTML form controls');

const numericSemanticFiles = [
  'app/EducationalActivityEditorScreen.tsx',
  'app/EventsScreen.tsx',
  'app/HelpfulToolsScreen.tsx',
  'app/IdealSettingsScreen.tsx',
  'app/LoadStatsScreen.tsx',
  'app/ScheduleBuilderScreen.tsx',
  'app/RespiratoryEquipmentAdminScreen.tsx',
];
for (const file of numericSemanticFiles) {
  assert(read(file).includes('semanticType="number"'), `${file} uses semantic number inputs for true numeric values`);
}

assert(
  read('app/OperationsDashboardScreen.tsx').includes('placeholder="Employee ID"') &&
  !read('app/OperationsDashboardScreen.tsx').includes('semanticType="number" value={manualId}'),
  'employee identifiers remain text and preserve leading zeros',
);

console.log(`Web semantic fields and Ads Control smoke passed: ${assertions} assertions.`);
