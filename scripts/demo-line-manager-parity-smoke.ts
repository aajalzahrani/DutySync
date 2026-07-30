import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DEMO_PERSONAS } from '../app/demo/demoRepository';

const root = path.resolve(process.cwd());
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('App.tsx');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

const tabStart = app.indexOf('const tabs = [');
const tabSource = app.slice(tabStart, app.indexOf('];', tabStart) + 2);
const expected = [
  { name: 'HomeTab', label: 'Home', component: 'HomeScreen', icons: ['home-outline', 'home'] },
  { name: 'RequestsTab', label: 'Requests', component: 'RequestsScreen', icons: ['document-text-outline', 'document-text'] },
  { name: 'BookingsTab', label: 'Bookings', component: 'BookingsScreen', icons: ['ticket-outline', 'ticket'] },
  { name: 'EventsTab', label: 'Events', component: 'EventsScreen', icons: ['calendar-number-outline', 'calendar-number'] },
  { name: 'DashboardTab', label: 'Dashboard', component: 'OperationsDashboardScreen', icons: ['grid-outline', 'grid'] },
  { name: 'Profile', label: 'Profile', component: 'ProfileScreen', icons: ['person-outline', 'person'] },
];

check(DEMO_PERSONAS.line_manager.role === 'line_manager', 'Demo role is Line Manager.');
check(app.includes('function MainTabs({ route, navigation }: any)'), 'One shared MainTabs exists.');
check((app.match(/function MainTabs\(/g) || []).length === 1, 'There is exactly one MainTabs implementation.');
check(app.includes("navigation.replace('MainTabs', { user: DEMO_USER, screen: 'HomeTab' })"), 'Explore Demo uses the production root and initial tab.');
check(!app.includes('DemoNavigator'), 'No parallel Demo navigator exists.');
check(!app.includes('DemoControlCenter'), 'No Demo Control Center route exists.');
check(!app.includes('DemoScreens'), 'No replacement Demo screens are imported.');
check(!app.includes('switchPersona'), 'No persona switcher is wired.');
check(!app.includes('switchRole'), 'No role switcher is wired.');

expected.forEach((tab) => {
  const expression = new RegExp(
    `name:\\s*'${tab.name}'[\\s\\S]*?label:\\s*'${tab.label}'[\\s\\S]*?component:\\s*${tab.component}[\\s\\S]*?icon:\\s*\\['${tab.icons[0]}',\\s*'${tab.icons[1]}'\\]`,
  );
  check(expression.test(tabSource), `${tab.label} uses the production route, label, component, and icons.`);
});

[
  ['EducationalActivities', 'EducationalActivitiesScreen'],
  ['EducationalActivityDetails', 'EducationalActivityDetailsScreen'],
  ['EducationalActivityManagement', 'EducationalActivityManagementScreen'],
  ['EducationalActivityQrScanner', 'EducationalActivityQrScannerScreen'],
  ['StaffDirectory', 'StaffDirectoryScreen'],
  ['StaffScheduleLookup', 'StaffScheduleLookupScreen'],
  ['StaffPersonnelFileLookupScreen', 'StaffPersonnelFileLookupScreen'],
  ['OrienteeDirectory', 'OrienteeDirectoryScreen'],
  ['SwapRequest', 'SwapRequestScreen'],
  ['SwapInbox', 'SwapInboxScreen'],
  ['SwapApprovals', 'SwapApprovalsScreen'],
].forEach(([route, component]) => {
  check(
    app.includes(`<Stack.Screen name="${route}" component={${component}} />`),
    `${route} registers the production screen directly.`,
  );
});

const boundaryChecks = [
  ['app/HomeScreen.tsx', 'isDemoUser(user)'],
  ['app/RequestsScreen.tsx', 'getDemoRequests()'],
  ['app/BookingsScreen.tsx', 'getDemoBookings()'],
  ['app/EventsScreen.tsx', 'if (demo)'],
  ['app/OperationsDashboardScreen.tsx', 'loadDemoDashboard'],
  ['app/notifications/NotificationProvider.tsx', 'if (isDemo)'],
  ['app/StaffDirectoryScreen.tsx', 'resolveStaffDirectoryRows'],
  ['app/educationalActivities/educationalActivityService.ts', 'isEducationalDemoUser(user)'],
  ['app/useRoster.ts', 'isDemoUser(normalizedId)'],
  ['app/useRosterCalendar.ts', 'isDemoUser(normalizedId)'],
];
boundaryChecks.forEach(([file, marker]) => check(read(file).includes(marker), `${file} selects its Demo data source.`));

check(read('app/ProfileScreen.tsx').includes("key: 'resetDemo'"), 'Reset Demo Data stays in the existing Profile list style.');
check(!read('app/ProfileScreen.tsx').includes('persona'), 'Profile contains no Demo persona control.');

console.log(`Demo Line Manager parity smoke passed: ${assertions} assertions.`);
