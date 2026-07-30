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
const stackRoutes = Array.from(appSource.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g), (match) => match[1]);
const tabsStart = appSource.indexOf('const tabs = [');
const tabsBlock = appSource.slice(tabsStart, appSource.indexOf('];', tabsStart) + 2);
const tabRoutes = Array.from(tabsBlock.matchAll(/\{\s*name:\s*'([^']+)'/g), (match) => match[1]);
const registered = [...stackRoutes, ...tabRoutes];

check(registered.length === 54, 'All 54 shared production routes are inventoried.');
check(matrixRows.length === 54, 'Gesture matrix has one row per registered route.');
check(new Set(registered).size === registered.length, 'No registered route name is duplicated.');
check(new Set(matrixRows.map((row) => row.route)).size === matrixRows.length, 'No matrix route is duplicated.');
check([...registered].sort().join('|') === matrixRows.map((row) => row.route).sort().join('|'), 'Registered routes and matrix match.');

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
  'EducationalActivityEditor',
  'StaffDirectory',
  'RequestDetails',
  'Events',
  'Dashboard',
  'EmployeeManagement',
  'ScheduleBuilder',
].forEach((route) => check(matrixRows.some((row) => row.route === route), `${route} has a shared route contract.`));

['NewRequest', 'RequestSettings', 'IdealSettings', 'SwapRequest', 'EducationalActivityEditor'].forEach((route) => {
  check(matrixRows.find((row) => row.route === route)?.unsaved === 'Yes', `${route} protects unsaved changes.`);
});

check(!appSource.includes('DemoControlCenter'), 'No parallel Demo Control Center route remains.');
check(!appSource.includes('DemoScreens'), 'No replacement Demo screen bundle is imported.');
check(!/gestureEnabled\s*:\s*false/.test(appSource), 'App registration adds no accidental gesture override.');
registered.forEach((route) => check(auditSource.includes(`| ${route} |`), `${route} is documented in the audit.`));

console.log(`Navigation route coverage smoke passed: ${assertions} assertions across ${registered.length} routes.`);
