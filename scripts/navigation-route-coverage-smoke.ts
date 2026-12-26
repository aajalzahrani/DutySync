import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { buildStackGestureOptions } from '../app/navigation/navigationBackCore';

const root = path.resolve(process.cwd());
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const appSource = read('App.tsx');
const matrixSource = read('docs/navigation-route-back-matrix.csv');
const auditSource = read('docs/navigation-gesture-audit.md');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

function parseCsvRow(line: string) {
  const values: string[] = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) {
      values.push(value);
      value = '';
    } else value += character;
  }
  values.push(value);
  return values;
}

const matrixRows = matrixSource.trim().split(/\r?\n/).slice(1).map((line) => {
  const [route, component, navigator, entry, classification, headerBack, iosSwipe, androidBack, unsaved, fallback, status] = parseCsvRow(line);
  return { route, component, navigator, entry, classification, headerBack, iosSwipe, androidBack, unsaved, fallback, status };
});
const sharedMatrixRows = matrixRows.filter((row) => !/internal-only/i.test(row.status));
const stackRoutes = Array.from(appSource.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g), (match) => match[1]);
const tabsStart = appSource.indexOf('const tabs = [');
const tabsBlock = appSource.slice(tabsStart, appSource.indexOf('];', tabsStart) + 2);
const tabRoutes = Array.from(tabsBlock.matchAll(/\{\s*name:\s*'([^']+)'/g), (match) => match[1]);
const registered = [...stackRoutes, ...tabRoutes];
const internalOnlyRoutes = new Set(['ExecutiveShowcaseControl']);
const sharedRegistered = registered.filter((route) => !internalOnlyRoutes.has(route));

check(registered.includes('ExecutiveShowcaseControl'), 'Executive Showcase control route is registered.');
check(internalOnlyRoutes.size === 1, 'Exactly one internal-only Showcase route is excluded from the shared production inventory.');
check(sharedRegistered.length === sharedMatrixRows.length, `Shared production route count matches matrix (${sharedRegistered.length}).`);
check(matrixRows.length === registered.length, `Gesture matrix covers every registered route (${registered.length}).`);
check(sharedMatrixRows.length === registered.length - internalOnlyRoutes.size, 'Gesture matrix has one shared row per non-internal registered route.');
check(new Set(registered).size === registered.length, 'No registered route name is duplicated.');
check(new Set(matrixRows.map((row) => row.route)).size === matrixRows.length, 'No matrix route is duplicated.');
check([...sharedRegistered].sort().join('|') === sharedMatrixRows.map((row) => row.route).sort().join('|'), 'Shared production routes and matrix match.');
check(buildStackGestureOptions('ios', false, 'ExecutiveShowcaseControl').gestureEnabled === true, 'Executive Showcase control preserves the normal iOS back gesture contract.');

const roots = matrixRows.filter((row) => ['Root route', 'Tab root'].includes(row.classification));
check(roots.length === 8, 'Eight legitimate roots are classified.');
roots.forEach((row) => check(row.headerBack === 'None expected', `${row.route} documents its root exception.`));

const nonDismissible = new Set(['PolicyScreen', 'ForceChangePassword']);
matrixRows
  .filter((row) => row.navigator === 'Root Stack' && row.classification !== 'Root route')
  .forEach((row) => {
    if (nonDismissible.has(row.route)) {
      check(row.classification === 'Intentionally non-dismissible flow', `${row.route} is an explicit exception.`);
    } else {
      check(/Enabled/.test(row.iosSwipe), `${row.route} supports iOS edge back.`);
      check(!!row.androidBack, `${row.route} has Android Back behavior.`);
      check(buildStackGestureOptions('ios', false, row.route).gestureEnabled === true, `${row.route} resolves iOS gestures.`);
    }
  });

[
  'EducationalActivityQrScanner',
  'EducationalActivityQrDisplay',
  'EducatorHub',
  'EducatorSpotCheckCenter',
  'EducatorTraineeProfile',
  'EducatorSpotCheck',
  'EducatorSpotCheckDetails',
  'EducatorEvaluationCenter',
  'EducatorSummative',
  'EducatorEvaluationDetails',
  'EducatorTrainingDashboard',
  'MyEvaluations',
  'MyEvaluationDetails',
  'EducationalActivityEditor',
  'StaffDirectory',
  'RequestDetails',
  'Events',
  'Dashboard',
  'EmployeeManagement',
  'ScheduleBuilder',
].forEach((route) => check(matrixRows.some((row) => row.route === route), `${route} has a shared route contract.`));

['NewRequest', 'RequestSettings', 'IdealSettings', 'SwapRequest', 'EducationalActivityEditor', 'EducatorSpotCheck', 'EducatorSummative', 'MyEvaluationDetails'].forEach((route) => {
  check(matrixRows.find((row) => row.route === route)?.unsaved === 'Yes', `${route} protects unsaved changes.`);
});

check(!appSource.includes('DemoControlCenter'), 'No parallel Demo Control Center route remains.');
check(!appSource.includes('DemoScreens'), 'No replacement Demo screen bundle is imported.');
check(!/gestureEnabled\s*:\s*false/.test(appSource), 'App registration adds no accidental gesture override.');
sharedRegistered.forEach((route) => check(auditSource.includes(`| ${route} |`), `${route} is documented in the shared production audit.`));

console.log(`Navigation route coverage smoke passed: ${assertions} assertions across ${sharedRegistered.length} shared routes + ${internalOnlyRoutes.size} internal Showcase route.`);
