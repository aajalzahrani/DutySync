import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { resolveStaffDirectoryRows } from '../app/demo/demoDirectoryBoundary';
import { createDemoState, searchDemoDirectory } from '../app/demo/demoRepository';

const root = path.resolve(process.cwd());
const screenSource = fs.readFileSync(path.join(root, 'app/StaffDirectoryScreen.tsx'), 'utf8');
const boundarySource = fs.readFileSync(path.join(root, 'app/demo/demoDirectoryBoundary.ts'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'App.tsx'), 'utf8');
const resourceSource = fs.readFileSync(path.join(root, 'app/ResourceTableScreen.tsx'), 'utf8');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

async function run() {
  let demoCalls = 0;
  let productionCalls = 0;
  const demoRows = await resolveStaffDirectoryRows({
    isDemoMode: true,
    input: 'Demo',
    maxResults: 25,
    searchDemo: () => {
      demoCalls += 1;
      return [{ id: 'DEMO-0001' }];
    },
    searchProduction: async () => {
      productionCalls += 1;
      return [{ id: 'PRODUCTION' }];
    },
  });
  check(demoCalls === 1, 'Demo Directory invokes the Demo repository exactly once.');
  check(productionCalls === 0, 'Demo Directory invokes the production Directory service zero times.');
  check(demoRows.length === 1 && demoRows[0].id === 'DEMO-0001', 'Demo Directory returns only Demo rows.');

  demoCalls = 0;
  productionCalls = 0;
  const productionRows = await resolveStaffDirectoryRows({
    isDemoMode: false,
    input: 'Employee',
    maxResults: 25,
    searchDemo: () => {
      demoCalls += 1;
      return [{ id: 'DEMO-0001' }];
    },
    searchProduction: async () => {
      productionCalls += 1;
      return [{ id: 'PRODUCTION' }];
    },
  });
  check(demoCalls === 0, 'Production Directory does not invoke Demo search.');
  check(productionCalls === 1, 'Production Directory keeps its existing service.');
  check(productionRows[0].id === 'PRODUCTION', 'Production mode selects production results.');

  const state = createDemoState('2026-07-27T09:00:00+03:00');
  const searched = searchDemoDirectory(state, 'Respiratory Care');
  check(searched.length >= 2, 'Demo Directory searches department fields.');
  check(searched.every((item) => item.fullName.startsWith('Demo ')), 'Demo Directory search returns only fictional names.');
  check(searched.every((item) => item.email.endsWith('@example.invalid')), 'Demo Directory search cannot return a production email.');
  check(
    state.employees.some((item) => item.employeeId === '00123')
      && state.employees.some((item) => item.employeeId === '123'),
    'Demo Directory keeps both exact collision fixtures as synthetic records.',
  );

  check(
    boundarySource.indexOf('if (isDemoMode) return searchDemo')
      < boundarySource.indexOf('return searchProduction(input, maxResults)'),
    'The source boundary returns Demo data before production invocation.',
  );
  check(screenSource.includes('resolveStaffDirectoryRows<StaffDirectoryRecord>'), 'Rendered Staff Directory uses the tested source boundary.');
  check(screenSource.includes('searchDemo:') && screenSource.includes('searchProduction: searchStaffDirectory'), 'Rendered Staff Directory provides separate source implementations.');
  check(screenSource.includes("demo ? Alert.alert('Demo contact action') : Linking.openURL"), 'Demo contact actions do not launch tel or mailto.');
  check(!screenSource.includes('AsyncStorage'), 'Staff Directory cannot merge a persisted production cache.');
  check(appSource.includes('<Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />'), 'Demo and production register the same Staff Directory component.');
  check(!appSource.includes('DemoStaffDirectory') && !appSource.includes('DemoScreens'), 'No replacement Demo Directory is registered.');
  check(
    resourceSource.includes('const user = session.viewerUser || session.currentUser || route?.params?.user || {}'),
    'RCA Directory prioritizes the active Demo/View As identity from the session.',
  );
  check(
    resourceSource.indexOf('if (demo) {')
      < resourceSource.indexOf('AsyncStorage.getItem(cacheKey)'),
    'Demo RCA Directory returns before reading the production resource cache.',
  );
  check(
    resourceSource.indexOf('if (demo) {')
      < resourceSource.indexOf("getDoc(doc(db, 'settings'"),
    'Demo RCA Directory returns before Firestore resource reads.',
  );
  check(resourceSource.includes("['Section', 'Contact Person', 'Extension No.', 'Pager', 'Mobile']"), 'Demo RCA Directory uses the production structured table contract.');
  check(resourceSource.includes("'Demo Critical Care Contact'") && resourceSource.includes("'Demo General Care Contact'"), 'Demo RCA Directory contains fictional local contacts.');
  check(!/\b(?:\+?966|05)\d{8}\b/.test(resourceSource), 'Demo RCA Directory source contains no Saudi mobile-like number.');
  check(resourceSource.includes("demo ? Alert.alert('Demo contact action') : Linking.openURL"), 'Demo RCA Directory call actions remain simulated.');

  console.log(`Demo Directory isolation smoke passed: ${assertions} assertions.`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
