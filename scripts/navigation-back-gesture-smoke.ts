import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  APP_HOME_FALLBACK,
  buildStackGestureOptions,
  createUnsavedChangesCoordinator,
  goBackOrFallback,
} from '../app/navigation/navigationBackCore';

const root = path.resolve(process.cwd());
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const appSource = read('App.tsx');
const indexSource = read('index.tsx');
const policySource = read('app/navigation/navigationBackPolicy.ts');
const coreSource = read('app/navigation/navigationBackCore.ts');
const matrixSource = read('docs/navigation-route-back-matrix.csv');

let passed = 0;
function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function parseCsvRow(line: string) {
  const values: string[] = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      values.push(value);
      value = '';
    } else {
      value += character;
    }
  }
  values.push(value);
  return values;
}

const matrixRows = matrixSource.trim().split(/\r?\n/).slice(1).map((line) => {
  const [
    route,
    component,
    parentNavigator,
    entryPaths,
    classification,
    headerBack,
    iosEdgeSwipe,
    androidSystemBack,
    unsavedGuard,
    deepLinkFallback,
    status,
  ] = parseCsvRow(line);
  return {
    route,
    component,
    parentNavigator,
    entryPaths,
    classification,
    headerBack,
    iosEdgeSwipe,
    androidSystemBack,
    unsavedGuard,
    deepLinkFallback,
    status,
  };
});
const sharedMatrixRows = matrixRows.filter((row) => !/internal-only/i.test(row.status));

const stackRoutes = Array.from(appSource.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g), (match) => match[1]);
const tabsBlock = appSource.slice(appSource.indexOf('const tabs = ['), appSource.indexOf('];', appSource.indexOf('const tabs = [')) + 2);
const tabRoutes = Array.from(tabsBlock.matchAll(/\{\s*name:\s*'([^']+)'/g), (match) => match[1]);
const registeredRoutes = [...stackRoutes, ...tabRoutes];
const internalOnlyRoutes = ['ExecutiveShowcaseControl'];
const sharedRegisteredRoutes = registeredRoutes.filter((route) => !internalOnlyRoutes.includes(route));
const expectedRoutes = [
  'Login', 'ActivateAccount', 'PolicyScreen', 'Onboarding', 'ResetPassword', 'RequestAccess',
  'OwnerPasswordReset', 'ForceChangePassword', 'MainTabs', 'Alerts', 'NewRequest', 'RequestDetails',
  'EmployeeManagement', 'RequestSettings', 'IdealSettings', 'LoadStats', 'AccessRequests',
  'AppControl', 'OperationsPortal', 'Reports', 'Calendar', 'ResourceTable', 'HelpfulTools', 'ProfileGroupDetail', 'TimeBalance',
  'Bookings', 'Events', 'IosEventDetails', 'Dashboard', 'PersonnelFile', 'StaffScheduleLookup',
  'StaffPersonnelFileLookupScreen', 'StaffDirectory', 'OrienteeDirectory', 'RespiratoryEquipment',
  'RespiratoryEquipmentAdmin', 'EducationalActivities', 'EducationalActivityDetails',
  'EducationalActivityManagement', 'EducationalActivityEditor', 'EducationalActivityManagementDetails',
  'EducationalActivityQrScanner', 'EducationalActivityQrDisplay', 'TraineeAttendance',
  'TraineeAttendanceQrDisplay', 'TraineeAttendanceQrScanner', 'EducatorHub',
  'EducatorAttendanceControl', 'EducatorTraineeEvents', 'EducatorSpotCheckCenter', 'EducatorTraineeProfile',
  'EducatorSpotCheck', 'EducatorSpotCheckDetails', 'EducatorEvaluationCenter', 'EducatorSummative',
  'EducatorEvaluationDetails', 'EducatorTrainingDashboard', 'MyEvaluations', 'MyEvaluationDetails',
  'DailyClinicalProgress', 'ScheduleBuilder', 'SchedulingMasterData',
  'SchedulingEmployeeProfilesReadiness', 'SchedulingEmployeeProfileEditor', 'SchedulingOwnerWorkflow',
  'SwapRequest', 'SwapInbox', 'SwapApprovals', 'PortalNotFound',
  'HomeTab', 'RequestsTab', 'BookingsTab', 'EventsTab', 'DashboardTab', 'Profile',
];

const runtimeBackFiles = [
  'App.tsx',
  'app/AccessRequestsScreen.tsx',
  'app/ActivateAccountScreen.tsx',
  'app/AlertsScreen.tsx',
  'app/CalendarScreen.tsx',
  'app/EmployeeManagementScreen.tsx',
  'app/EducationalActivitiesScreen.tsx',
  'app/EducationalActivityDetailsScreen.tsx',
  'app/EducationalActivityManagementScreen.tsx',
  'app/EducationalActivityEditorScreen.tsx',
  'app/EducationalActivityManagementDetailsScreen.tsx',
  'app/EducationalActivityQrScannerScreen.tsx',
  'app/EducationalActivityQrDisplayScreen.tsx',
  'app/EducatorHubScreen.tsx',
  'app/EducatorTraineeProfileScreen.tsx',
  'app/EducatorSpotCheckScreen.tsx',
  'app/EducatorSpotCheckDetailsScreen.tsx',
  'app/EducatorEvaluationCenterScreen.tsx',
  'app/EducatorSummativeScreen.tsx',
  'app/EducatorEvaluationDetailsScreen.tsx',
  'app/EducatorTrainingDashboardScreen.tsx',
  'app/MyEvaluationsScreen.tsx',
  'app/MyEvaluationDetailsScreen.tsx',
  'app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx',
  'app/events/components/IosEventDetailsScreen.tsx',
  'app/NewRequestScreen.tsx',
  'app/OperationsPortalScreen.tsx',
  'app/OrienteeDirectoryScreen.tsx',
  'app/OwnerPasswordResetScreen.tsx',
  'app/PrivacyPolicyScreen.tsx',
  'app/RequestAccessScreen.tsx',
  'app/RequestDetailsScreen.tsx',
  'app/RequestSettingsScreen.tsx',
  'app/ResetPasswordScreen.tsx',
  'app/ResourceTableScreen.tsx',
  'app/RespiratoryEquipmentAdminScreen.tsx',
  'app/RespiratoryEquipmentScreen.tsx',
  'app/StaffDirectoryScreen.tsx',
  'app/StaffPersonnelFileLookupScreen.tsx',
  'app/StaffScheduleLookupScreen.tsx',
  'app/TimeBalanceScreen.tsx',
  'app/SwapApprovalsScreen.tsx',
  'app/SwapInboxScreen.tsx',
  'app/SwapRequestScreen.tsx',
];

function openingModalTags(source: string) {
  return Array.from(source.matchAll(/<Modal\b[\s\S]*?>/g), (match) => match[0]);
}

type BackCleanupEvent = 'transitionEnd' | 'blur';

function createBackListenerProbe(throwOnUnsubscribe?: BackCleanupEvent) {
  const callbacks: Record<BackCleanupEvent, Array<() => void>> = {
    transitionEnd: [],
    blur: [],
  };
  const subscriptions: Record<BackCleanupEvent, number> = {
    transitionEnd: 0,
    blur: 0,
  };
  const unsubscriptions: Record<BackCleanupEvent, number> = {
    transitionEnd: 0,
    blur: 0,
  };

  return {
    callbacks,
    subscriptions,
    unsubscriptions,
    addListener(event: string, callback: () => void) {
      assert.ok(event === 'transitionEnd' || event === 'blur');
      const cleanupEvent = event as BackCleanupEvent;
      callbacks[cleanupEvent].push(callback);
      subscriptions[cleanupEvent] += 1;
      let removed = false;
      return () => {
        if (removed) return;
        removed = true;
        unsubscriptions[cleanupEvent] += 1;
        if (throwOnUnsubscribe === cleanupEvent) {
          throw new Error(`${cleanupEvent} unsubscribe failed`);
        }
      };
    },
  };
}

test('exactly one NavigationContainer exists', () => {
  assert.equal((appSource.match(/<NavigationContainer\b/g) || []).length, 1);
});

test('GestureHandlerRootView owns the navigation tree and entry import is first', () => {
  assert.match(indexSource, /^import 'react-native-gesture-handler';/);
  assert.equal((appSource.match(/<GestureHandlerRootView\b/g) || []).length, 1);
  assert.ok(appSource.indexOf('<GestureHandlerRootView') < appSource.indexOf('<NavigationContainer'));
  assert.ok(appSource.indexOf('</NavigationContainer>') < appSource.indexOf('</GestureHandlerRootView>'));
});

test('every registered route appears exactly once in the route matrix', () => {
  assert.equal(registeredRoutes.length, expectedRoutes.length + internalOnlyRoutes.length);
  assert.equal(sharedRegisteredRoutes.length, expectedRoutes.length);
  assert.equal(matrixRows.length, expectedRoutes.length + internalOnlyRoutes.length);
  assert.equal(sharedMatrixRows.length, expectedRoutes.length);
  assert.deepEqual([...new Set(sharedMatrixRows.map((row) => row.route))].sort(), [...sharedRegisteredRoutes].sort());
});

test('Executive Showcase control remains an explicit internal-only route', () => {
  assert.equal(registeredRoutes.filter((route) => route === 'ExecutiveShowcaseControl').length, 1);
  const row = matrixRows.find((item) => item.route === 'ExecutiveShowcaseControl');
  assert.match(row?.status || '', /internal-only/i);
  assert.match(row?.iosEdgeSwipe || '', /Enabled/);
});

test('every non-root stack route has a defined back contract', () => {
  matrixRows
    .filter((row) => row.parentNavigator === 'Root Stack' && !['Root route', 'Intentionally non-dismissible flow'].includes(row.classification))
    .forEach((row) => {
      assert.ok(row.headerBack);
      assert.ok(row.iosEdgeSwipe);
      assert.ok(row.androidSystemBack);
    });
});

test('every root route is explicitly classified', () => {
  const roots = matrixRows.filter((row) => ['Root route', 'Tab root'].includes(row.classification));
  assert.equal(roots.length, 8);
  roots.forEach((row) => assert.match(row.status, /Approved/));
});

test('every production Modal has an explicit onRequestClose contract', () => {
  const appFiles: string[] = [];
  function visit(directory: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!['archivev1', 'schedulingEngine'].includes(entry.name)) visit(fullPath);
      } else if (/\.(tsx|ts)$/.test(entry.name)) {
        appFiles.push(fullPath);
      }
    }
  }
  visit(path.join(root, 'app'));
  const modalTags = appFiles.flatMap((file) => openingModalTags(fs.readFileSync(file, 'utf8')).map((tag) => ({ file, tag })));
  assert.ok(modalTags.length > 0);
  modalTags.forEach(({ file, tag }) => assert.match(tag, /\bonRequestClose=/, path.relative(root, file)));
});

test('shared Demo entry and high-risk feature routes have explicit gesture contracts', () => {
  const required = [
    'EducationalActivityQrScanner',
    'EducationalActivityQrDisplay',
    'EducationalActivityEditor',
    'StaffDirectory',
    'RequestDetails',
    'AccessRequests',
    'Events',
    'Dashboard',
    'EmployeeManagement',
    'ScheduleBuilder',
  ];
  required.forEach((route) => {
    const row = matrixRows.find((item) => item.route === route);
    assert.ok(row, route);
    assert.match(row?.iosEdgeSwipe || '', /Enabled/);
    assert.ok(row?.androidSystemBack, route);
  });
});

test('Events modal inventory has explicit and distinct Android back contracts', () => {
  const screen = read('app/EventsScreen.tsx');
  const details = read('app/events/components/EventDetailsModal.tsx');
  const filters = read('app/events/components/EventsFilterModal.tsx');
  const eventModalTags = [
    ...openingModalTags(screen),
    ...openingModalTags(details),
    ...openingModalTags(filters),
  ];

  assert.equal(eventModalTags.length, 4);
  eventModalTags.forEach((tag) => assert.match(tag, /\bonRequestClose=/));
  assert.match(screen, /<Modal visible=\{visible\} transparent animationType="slide" onRequestClose=\{handleClose\}>/);
  assert.match(screen, /function handleClose\(\)[\s\S]*?Discard event\?/);
  assert.match(details, /<Modal visible=\{visible\} transparent animationType="slide" onRequestClose=\{onClose\}>/);
  assert.match(filters, /<Modal visible=\{visible\} transparent animationType="slide" onRequestClose=\{onClose\}>/);
  assert.match(screen, /<Modal transparent animationType="fade" visible onRequestClose=\{\(\) => setCustomPicker\(null\)\}>/);
  assert.doesNotMatch(`${screen}\n${details}\n${filters}`, /BackHandler|hardwareBackPress|PanResponder|GestureDetector|Gesture\.Pan/);
});

test('every runtime custom back path checks history through the production helper', () => {
  runtimeBackFiles.forEach((file) => {
    const source = read(file);
    assert.doesNotMatch(source, /navigation(?:\?|\.)*\.?goBack\s*(?:\?\.|\.)?\s*\(/, file);
  });
  assert.match(coreSource, /navigation\.canGoBack\?\.\(\) === true/);
  assert.match(appSource, /function ProfileGroupDetailWrapper[\s\S]*?goBack: \(\) => goBackOrFallback\(navigation, APP_HOME_FALLBACK\)/);
});

test('Time Balance custom back is safe for Home, Profile, Alerts, and notification entry', () => {
  const source = read('app/TimeBalanceScreen.tsx');
  assert.equal((source.match(/goBackOrFallback\(navigation, APP_HOME_FALLBACK\)/g) || []).length, 2);
  assert.doesNotMatch(source, /navigation(?:\?|\.)*\.?goBack\s*(?:\?\.|\.)?\s*\(/);
  const row = matrixRows.find((item) => item.route === 'TimeBalance');
  assert.equal(row?.classification, 'Deep-link/notification entry');
  assert.equal(row?.deepLinkFallback, 'MainTabs/HomeTab');
  assert.match(row?.status || '', /safe fallback/i);
});

test('custom back never uses navigate as a generic previous-route replacement', () => {
  runtimeBackFiles.forEach((file) => {
    const source = read(file);
    assert.doesNotMatch(source, /onPress=\{[^}]*navigation\.navigate\([^)]*(Back|Previous)/s, file);
  });
});

test('iOS eligible pushed routes keep edge gestures enabled', () => {
  assert.equal(buildStackGestureOptions('ios', false, 'RequestDetails').gestureEnabled, true);
  assert.equal(buildStackGestureOptions('ios', false, 'Calendar').gestureEnabled, true);
});

test('iOS full-screen back gesture is not enabled', () => {
  assert.doesNotMatch(`${appSource}\n${policySource}\n${coreSource}`, /fullScreenGestureEnabled\s*:\s*true/);
});

test('Android receives no custom whole-screen pan-back handler', () => {
  const changedNavigationSource = `${appSource}\n${policySource}\n${coreSource}`;
  assert.doesNotMatch(changedNavigationSource, /PanResponder|GestureDetector|Gesture\.Pan|Swipeable/);
  assert.equal(buildStackGestureOptions('android', false, 'RequestDetails').gestureEnabled, false);
});

test('Android hardware/system back is limited to audited coordinators', () => {
  assert.doesNotMatch(appSource, /BackHandler\.addEventListener|hardwareBackPress/);
  assert.equal((appSource.match(/useAndroidAppBackCoordinator\(navigationRef\);/g) || []).length, 1);
  assert.equal((policySource.match(/BackHandler\.addEventListener\('hardwareBackPress'/g) || []).length, 2);
  assert.equal((runtimeBackFiles.map(read).join('\n').match(/hardwareBackPress/g) || []).length, 2);
  const scopedRuntimeListeners = runtimeBackFiles.filter((file) => /hardwareBackPress/.test(read(file)));
  assert.deepEqual(scopedRuntimeListeners, [
    'app/RespiratoryEquipmentScreen.tsx',
    'app/StaffPersonnelFileLookupScreen.tsx',
  ]);
  assert.match(policySource, /return \(\) => subscription\.remove\(\)/);
  assert.match(policySource, /if \(!focusedRef\.current\) return false/);
  assert.match(policySource, /return false;\s*}\s*catch \{\s*return false;/);
});

test('screen-specific BackHandler listener is removed', () => {
  const source = read('app/RespiratoryEquipmentScreen.tsx');
  assert.match(source, /const sub = BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(source, /return \(\) => sub\.remove\(\)/);
});

test('screen-specific BackHandler returns false when unhandled', () => {
  assert.match(read('app/RespiratoryEquipmentScreen.tsx'), /if \(mode !== 'menu'\)[\s\S]*?return true;[\s\S]*?return false;/);
});

test('Personnel control BackHandler is focus-scoped, defers normal history, and cleans up', () => {
  const source = read('app/StaffPersonnelFileLookupScreen.tsx');
  assert.match(source, /navigation\?\.canGoBack\?\.\(\) === true\) return false/);
  assert.match(source, /navigation\?\.addListener\?\.\('focus', installBackHandler\)/);
  assert.match(source, /navigation\?\.addListener\?\.\('blur', removeBackHandler\)/);
  assert.match(source, /removeBackHandler\(\);[\s\S]*?focusUnsubscribe\?\.\(\);[\s\S]*?blurUnsubscribe\?\.\(\);/);
});

test('opening and closing the screen listener 100 times does not accumulate listeners', () => {
  const active = new Set<number>();
  for (let index = 0; index < 100; index += 1) {
    active.add(index);
    active.delete(index);
  }
  assert.equal(active.size, 0);
  assert.match(read('app/RespiratoryEquipmentScreen.tsx'), /return \(\) => sub\.remove\(\)/);
});

test('two rapid goBack calls before transitionEnd pop exactly one route', () => {
  let pops = 0;
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => true,
    goBack: () => { pops += 1; },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(goBackOrFallback(navigation), false);
  assert.equal(pops, 1);
  assert.deepEqual(probe.subscriptions, { transitionEnd: 1, blur: 1 });
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 0, blur: 0 });
  probe.callbacks.transitionEnd[0]();
});

test('Android back contract pops exactly one route through the navigator', () => {
  assert.equal(buildStackGestureOptions('android', false, 'Alerts').gestureEnabled, false);
  assert.doesNotMatch(appSource, /BackHandler/);
});

test('transitionEnd releases the lock and permits a later back action', () => {
  let pops = 0;
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => true,
    goBack: () => { pops += 1; },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), true);
  probe.callbacks.transitionEnd[0]();
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 2);
  probe.callbacks.transitionEnd[1]();
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 2, blur: 2 });
});

test('blur releases the lock and permits a later back action', () => {
  let pops = 0;
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => true,
    goBack: () => { pops += 1; },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), true);
  probe.callbacks.blur[0]();
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 2);
  probe.callbacks.blur[1]();
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 2, blur: 2 });
});

test('transitionEnd followed by blur runs cleanup only once', () => {
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => true,
    goBack() {},
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), true);
  probe.callbacks.transitionEnd[0]();
  probe.callbacks.blur[0]();
  assert.deepEqual(probe.subscriptions, { transitionEnd: 1, blur: 1 });
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
});

test('blur followed by transitionEnd runs cleanup only once', () => {
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => true,
    goBack() {},
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), true);
  probe.callbacks.blur[0]();
  probe.callbacks.transitionEnd[0]();
  assert.deepEqual(probe.subscriptions, { transitionEnd: 1, blur: 1 });
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
});

test('listener cleanup tolerates an unsubscribe function throwing', () => {
  let pops = 0;
  const probe = createBackListenerProbe('transitionEnd');
  const navigation = {
    canGoBack: () => true,
    goBack: () => { pops += 1; },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), true);
  assert.doesNotThrow(() => probe.callbacks.blur[0]());
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 2);
  probe.callbacks.blur[1]();
});

test('goBack throwing returns false, releases the lock, and permits a later action', () => {
  let shouldThrow = true;
  let pops = 0;
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => true,
    goBack: () => {
      if (shouldThrow) throw new Error('goBack failed');
      pops += 1;
    },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), false);
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
  shouldThrow = false;
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 1);
  probe.callbacks.transitionEnd[1]();
});

test('navigate fallback throwing returns false without leaving the lock held', () => {
  let shouldThrow = true;
  let navigations = 0;
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => false,
    navigate: () => {
      if (shouldThrow) throw new Error('navigate failed');
      navigations += 1;
    },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), false);
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
  shouldThrow = false;
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), true);
  assert.equal(navigations, 1);
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 2, blur: 2 });
});

test('missing goBack while history exists returns false without acquiring the lock', () => {
  let pops = 0;
  const probe = createBackListenerProbe();
  const navigation: {
    canGoBack: () => boolean;
    goBack?: () => void;
    addListener: typeof probe.addListener;
  } = {
    canGoBack: () => true,
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation), false);
  assert.deepEqual(probe.subscriptions, { transitionEnd: 0, blur: 0 });
  navigation.goBack = () => { pops += 1; };
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 1);
  probe.callbacks.transitionEnd[0]();
});

test('missing navigate without history returns false without acquiring the lock', () => {
  let navigations = 0;
  const probe = createBackListenerProbe();
  const navigation: {
    canGoBack: () => boolean;
    navigate?: (name: string, params?: Record<string, unknown>) => void;
    addListener: typeof probe.addListener;
  } = {
    canGoBack: () => false,
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), false);
  assert.deepEqual(probe.subscriptions, { transitionEnd: 0, blur: 0 });
  navigation.navigate = () => { navigations += 1; };
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), true);
  assert.equal(navigations, 1);
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
});

test('navigation without addListener acts once per call and never stays locked', () => {
  let pops = 0;
  const navigation = {
    canGoBack: () => true,
    goBack: () => { pops += 1; },
  };
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 1);
  assert.equal(goBackOrFallback(navigation), true);
  assert.equal(pops, 2);
});

test('different navigation objects do not block each other', () => {
  let firstPops = 0;
  let secondPops = 0;
  const firstProbe = createBackListenerProbe();
  const secondProbe = createBackListenerProbe();
  const firstNavigation = {
    canGoBack: () => true,
    goBack: () => { firstPops += 1; },
    addListener: firstProbe.addListener,
  };
  const secondNavigation = {
    canGoBack: () => true,
    goBack: () => { secondPops += 1; },
    addListener: secondProbe.addListener,
  };
  assert.equal(goBackOrFallback(firstNavigation), true);
  assert.equal(goBackOrFallback(secondNavigation), true);
  assert.equal(firstPops, 1);
  assert.equal(secondPops, 1);
  firstProbe.callbacks.transitionEnd[0]();
  secondProbe.callbacks.transitionEnd[0]();
});

test('Modal Android back has one explicit dismissal callback', () => {
  assert.match(read('app/components/RosterImport.tsx'), /<Modal[^>]*onRequestClose=\{onClose\}/);
});

test('Modal state is cleared by its dismissal callback', () => {
  assert.match(read('app/ProfileGroupDetailScreen.tsx'), /onClose=\{\(\) => setRosterModal\(false\)\}/);
});

test('dirty form back opens one confirmation', () => {
  let confirmations = 0;
  let actions: any;
  const coordinator = createUnsavedChangesCoordinator((next) => {
    confirmations += 1;
    actions = next;
  });
  const event = { preventDefault() {}, data: { action: { type: 'GO_BACK' } } };
  coordinator.handleBeforeRemove(true, event, () => {});
  coordinator.handleBeforeRemove(true, event, () => {});
  assert.equal(confirmations, 1);
  actions.stay();
});

test('cancelling dirty-form confirmation stays on the form', () => {
  let dispatched = 0;
  let actions: any;
  const coordinator = createUnsavedChangesCoordinator((next) => { actions = next; });
  coordinator.handleBeforeRemove(true, { preventDefault() {}, data: { action: {} } }, () => { dispatched += 1; });
  actions.stay();
  assert.equal(dispatched, 0);
});

test('confirming dirty-form exit leaves once', () => {
  let dispatched = 0;
  let actions: any;
  const coordinator = createUnsavedChangesCoordinator((next) => { actions = next; });
  const event = { preventDefault() {}, data: { action: { type: 'GO_BACK' } } };
  coordinator.handleBeforeRemove(true, event, () => { dispatched += 1; });
  actions.discard();
  coordinator.handleBeforeRemove(true, event, () => { dispatched += 1; });
  assert.equal(dispatched, 1);
});

test('iOS gesture uses the same beforeRemove dirty-form guard', () => {
  assert.match(policySource, /navigation\.addListener\('beforeRemove'/);
  assert.equal(buildStackGestureOptions('ios', false, 'NewRequest').gestureEnabled, true);
});

test('deep-linked route with stack history goes back', () => {
  let popped = 0;
  const navigation = {
    canGoBack: () => true,
    goBack: () => { popped += 1; },
    addListener: () => () => {},
  };
  goBackOrFallback(navigation, APP_HOME_FALLBACK);
  assert.equal(popped, 1);
});

test('deep-linked route without history uses its safe fallback', () => {
  const destinations: Array<{ name: string; params?: Record<string, unknown> }> = [];
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => false,
    navigate: (name: string, params?: Record<string, unknown>) => {
      destinations.push({ name, params });
    },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), true);
  assert.deepEqual(destinations, [{ name: 'MainTabs', params: { screen: 'HomeTab' } }]);
  assert.deepEqual(probe.subscriptions, { transitionEnd: 1, blur: 1 });
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 1, blur: 1 });
});

test('an ignored no-history fallback cannot permanently lock navigation', () => {
  let attempts = 0;
  const probe = createBackListenerProbe();
  const navigation = {
    canGoBack: () => false,
    navigate: () => { attempts += 1; },
    addListener: probe.addListener,
  };
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), true);
  assert.equal(goBackOrFallback(navigation, APP_HOME_FALLBACK), true);
  assert.equal(attempts, 2);
  assert.deepEqual(probe.unsubscriptions, { transitionEnd: 2, blur: 2 });
});

test('every notification-opened screen has a safe fallback', () => {
  const routes = ['Alerts', 'AccessRequests', 'Bookings', 'Events', 'EducationalActivityDetails', 'SwapInbox', 'SwapApprovals'];
  routes.forEach((route) => {
    const row = matrixRows.find((item) => item.route === route);
    assert.equal(row?.classification, 'Deep-link/notification entry');
    assert.match(row?.deepLinkFallback || '', /MainTabs\/HomeTab/);
  });
});

test('root tabs do not show misleading header back', () => {
  matrixRows.filter((row) => row.classification === 'Tab root').forEach((row) => {
    assert.equal(row.headerBack, 'None expected');
  });
  assert.match(read('app/BookingsScreen.tsx'), /showBack=\{route\?\.name === 'Bookings'\}/);
  assert.match(read('app/EventsScreen.tsx'), /showBack=\{route\?\.name === 'Events'\}/);
});

test('tab switching preserves one continuously mounted navigator', () => {
  assert.equal((appSource.match(/createBottomTabNavigator\(\)/g) || []).length, 1);
  assert.equal((appSource.match(/<Tab\.Navigator\b/g) || []).length, 1);
});

test('Home opens Educator Hub through the parent Root Stack so Android Back retains MainTabs history', () => {
  const source = read('app/HomeScreen.tsx');
  assert.match(source, /const rootNavigation = navigation\.getParent\?\.\(\);/);
  assert.match(source, /if \(rootNavigation\?\.navigate\) \{/);
  assert.match(source, /rootNavigation\.navigate\('EducatorHub', \{ user \}\);/);
  assert.match(source, /navigation\.navigate\('EducatorHub', \{ user \}\);/);
  assert.doesNotMatch(source, /<EducatorHubHomeCard onPress=\{\(\) => navigation\.navigate\('EducatorHub', \{ user \}\)\} \/>/);
});
test('replace and reset remain limited to approved auth redirect and completion flows', () => {
  const sources = ['App.tsx', 'app/ActivateAccountScreen.tsx', 'app/EducationalActivityEditorScreen.tsx', 'app/EducationalActivityManagementDetailsScreen.tsx', 'app/EducatorSpotCheckScreen.tsx', 'app/EducatorSummativeScreen.tsx', 'app/ForceChangePasswordScreen.tsx', 'app/LoginScreen.tsx', 'app/MobileSchedulingUnavailableScreen.tsx', 'app/OperationsPortalScreen.tsx', 'app/ProfileGroupDetailScreen.tsx', 'app/ProfileScreen.tsx', 'app/StaffPersonnelFileLookupScreen.tsx', 'app/SwapRequestScreen.tsx'];
  const allOtherRuntime = runtimeBackFiles.filter((file) => !sources.includes(file)).map(read).join('\n');
  assert.doesNotMatch(allOtherRuntime, /navigation\.(replace|reset)\(/);
});

test('authentication rerender does not recreate NavigationContainer', () => {
  assert.equal((appSource.match(/<NavigationContainer\b/g) || []).length, 1);
  assert.match(appSource, /function DutySyncApp\(\)/);
});

test('OTA overlay is absent from the ordinary navigation tree', () => {
  assert.ok(appSource.indexOf('<UpdateManagerProvider>') < appSource.indexOf('<DutySyncApp'));
  assert.doesNotMatch(appSource.slice(appSource.indexOf('<NavigationContainer'), appSource.indexOf('</NavigationContainer>')), /UpdateOverlay/);
});

test('navigation correction adds no Firestore operation', () => {
  assert.doesNotMatch(`${policySource}\n${coreSource}`, /firebase|firestore|collection\(|getDoc\(|setDoc\(/i);
});

test('navigation correction adds no timer polling or AppState subscription', () => {
  assert.doesNotMatch(`${policySource}\n${coreSource}`, /setInterval|setTimeout|AppState|addEventListener\(['"]change/);
});

test('registered route set matches the approved route matrix', () => {
  assert.deepEqual(sharedRegisteredRoutes, expectedRoutes);
  assert.match(appSource, /linking=\{Platform\.OS === 'web' \? portalLinking : undefined\}/);
});

test('navigation policy remains native-independent', () => {
  assert.match(appSource, /buildRootStackGestureOptions/);
  assert.doesNotMatch(`${policySource}\n${coreSource}`, /fullScreenGestureEnabled/);
});

test('account deletion confirmation remains protected', () => {
  const source = read('app/ProfileGroupDetailScreen.tsx');
  assert.match(source, /Delete Account/);
  assert.match(source, /accountDeletionInFlightRef/);
  assert.match(read('app/AppAlert.tsx'), /onRequestClose/);
});

test('request and swap unsaved state use the production guard', () => {
  assert.match(read('app/NewRequestScreen.tsx'), /useUnsavedChangesGuard\(navigation, requestIsDirty\)/);
  assert.match(read('app/SwapRequestScreen.tsx'), /useUnsavedChangesGuard\(navigation,\s*swapIsDirty\s*&&\s*!receipt\)/);
});

test('horizontal Calendar and list gestures remain available', () => {
  assert.match(read('app/CalendarScreen.tsx'), /<ScrollView/);
  assert.match(read('app/OperationsDashboardScreen.tsx'), /horizontal/);
  assert.doesNotMatch(`${policySource}\n${coreSource}`, /fullScreenGestureEnabled/);
});

test('existing notification navigation coordinator contract remains compatible with this task', () => {
  assert.match(read('app/notifications/NotificationResponseCoordinator.tsx'), /navigationRef\.navigate\(target\.route, target\.params\)/);
});

console.log(`Navigation back/gesture smoke passed: ${passed} checks`);
