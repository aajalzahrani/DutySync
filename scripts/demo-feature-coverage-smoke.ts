import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  applyDemoAction,
  createDemoState,
  DEMO_PERSONAS,
  searchDemoDirectory,
  selectDemoCounts,
} from '../app/demo/demoRepository';
import {
  findDemoEquipment,
  getDemoEquipmentReadiness,
  searchDemoEquipment,
} from '../app/demo/demoEquipmentRepository';
import { setDemoState } from '../app/demo/demoStore';
import {
  getDemoEducationalSessionQr,
  loadDemoAvailableEducationalSessions,
  loadDemoEducationalActivityBundle,
  loadDemoEducationalBookings,
  loadDemoSpeakerEducationalActivities,
} from '../app/educationalActivities/educationalActivityDemoRepository';

const root = path.resolve(process.cwd());
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const appSource = read('App.tsx');
const repositorySource = read('app/demo/demoRepository.ts');
const storeSource = read('app/demo/demoStore.ts');
const educationBoundarySource = read('app/educationalActivities/educationalActivityService.ts');
const equipmentScreenSource = read('app/RespiratoryEquipmentScreen.tsx');
const helpfulToolsSource = read('app/HelpfulToolsScreen.tsx');
const alertsSource = read('app/AlertsScreen.tsx');
const notificationProviderSource = read('app/notifications/NotificationProvider.tsx');
const notificationRoutingSource = read('app/notifications/notificationRouting.ts');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

async function run() {
  const anchor = '2026-07-27T09:00:00+03:00';
  const original = createDemoState(anchor);
  const manager = DEMO_PERSONAS.line_manager;
  setDemoState(original);

  check(manager.role === 'line_manager', 'Demo role is fixed to Line Manager.');
  check(manager.employeeId === 'DEMO-LM-0001', 'Demo manager uses the approved fictional identity.');
  check(appSource.includes("session.setSessionUser(DEMO_USER, 'verified')"), 'Explore Demo creates a verified local session.');
  check(appSource.includes("navigation.replace('MainTabs', { user: DEMO_USER, screen: 'HomeTab' })"), 'Explore Demo enters the shared MainTabs.');
  check(!appSource.includes('DemoControlCenter'), 'Demo Control Center is absent.');
  check(!appSource.includes('DemoScreens'), 'Replacement Demo screens are absent.');
  check(!repositorySource.includes('firebase'), 'Central Demo repository is Firebase-free.');
  check(!storeSource.includes('AsyncStorage'), 'The relational store is local and transport-free.');

  const tabBlock = appSource.slice(appSource.indexOf('const tabs = ['), appSource.indexOf('];', appSource.indexOf('const tabs = [')) + 2);
  const tabs = Array.from(tabBlock.matchAll(/name:\s*'([^']+)'[\s\S]*?label:\s*'([^']+)'[\s\S]*?component:\s*([A-Za-z0-9_]+)[\s\S]*?icon:\s*\['([^']+)',\s*'([^']+)'\]/g))
    .map((match) => ({ name: match[1], label: match[2], component: match[3], icons: [match[4], match[5]] }));
  const expectedTabs = [
    ['HomeTab', 'Home', 'HomeScreen'],
    ['RequestsTab', 'Requests', 'RequestsScreen'],
    ['BookingsTab', 'Bookings', 'BookingsScreen'],
    ['EventsTab', 'Events', 'EventsScreen'],
    ['DashboardTab', 'Dashboard', 'OperationsDashboardScreen'],
    ['Profile', 'Profile', 'ProfileScreen'],
  ];
  check(tabs.length === expectedTabs.length, 'Line Manager receives six production tabs.');
  expectedTabs.forEach(([name, label, component], index) => {
    check(tabs[index]?.name === name, `${name} keeps its production order.`);
    check(tabs[index]?.label === label, `${name} keeps its production label.`);
    check(tabs[index]?.component === component, `${name} uses the production screen component.`);
    check(tabs[index]?.icons.length === 2, `${name} keeps both production icons.`);
  });

  check(original.rosterItems.length >= 6, 'Home and Calendar have meaningful schedule data.');
  check(original.requests.length >= 6, 'Requests has all representative states.');
  check(original.swaps.length >= 4, 'Shift Swap has representative states.');
  check(original.events.length >= 4, 'Events has representative data.');
  check(original.educationalActivities.length >= 4, 'Educational Activities has representative data.');
  check(original.educationalBookings.length >= 2, 'Educational bookings are populated.');
  check(original.notifications.length >= 8, 'Notifications has linked records.');
  check(original.employees.length >= 5, 'Directory and management lists are populated.');
  check(original.equipmentDevices.length >= 5, 'Respiratory Equipment has representative local devices.');

  const available = await loadDemoAvailableEducationalSessions();
  const bookings = await loadDemoEducationalBookings(manager);
  const speaker = await loadDemoSpeakerEducationalActivities(manager);
  const bundle = await loadDemoEducationalActivityBundle('DEMO-EDU-001', manager);
  const qr = await getDemoEducationalSessionQr('DEMO-SESSION-001');
  check(available.sessions.length > 0, 'Available Activities loads locally.');
  check(bookings.length > 0, 'My Bookings loads locally.');
  check(speaker.length > 0, 'Speaker Activities loads locally for the fixed Line Manager.');
  check(bundle.permissions.isSpeaker, 'The Demo Line Manager has a scoped speaker assignment.');
  check(qr.qrPayload.startsWith('DSA1.DEMO-SESSION-001.DEMO_LOCAL_TOKEN_'), 'QR payload is a local Demo token.');
  check(educationBoundarySource.indexOf('if (isEducationalDemoUser(user))') < educationBoundarySource.indexOf('callEducational<'), 'Educational reads select Demo before callable execution.');

  const search = searchDemoDirectory(original, 'Demo Employee');
  check(search.length >= 2, 'Directory search returns fictional employees.');
  check(
    search.every((row) => row.fullName.startsWith('Demo ') && row.email.endsWith('@example.invalid')),
    'Directory returns only synthetic people and invalid-domain contacts.',
  );

  const equipmentSearch = searchDemoEquipment(original, 'Ventilator');
  const equipmentLookup = findDemoEquipment(original, 'DEMO-PROP-002');
  const equipmentReadiness = getDemoEquipmentReadiness(original);
  check(equipmentSearch.length >= 2, 'Equipment search resolves local Demo devices.');
  check(equipmentLookup[0]?.device.documentId === 'DEMO-EQ-002', 'Equipment identifier lookup stays local.');
  check(equipmentReadiness.reduce((sum, row) => sum + row.total, 0) === original.equipmentDevices.length, 'Equipment readiness matches local device rows.');
  check(
    equipmentScreenSource.indexOf('} else if (demo) {')
      < equipmentScreenSource.indexOf('lookupRespiratoryDevices(normalized'),
    'Rendered Equipment lookup selects Demo before production service execution.',
  );
  check(helpfulToolsSource.indexOf('if (demo) {') < helpfulToolsSource.indexOf('await fetch('), 'Helpful Tools simulates currency conversion before external fetch.');
  check(notificationProviderSource.includes('activityId: string;') && notificationProviderSource.includes('sessionId: string;'), 'Notification provider preserves Educational target fields.');
  check(
    /resolveNotificationRoute\s*\(\s*item\b/.test(alertsSource)
      && alertsSource.includes('navigation.navigate(target.route, params)')
      && notificationRoutingSource.includes("route: 'EducationalActivityDetails'"),
    'Alerts opens the real Educational Activity details route through the canonical resolver.',
  );

  const counts = selectDemoCounts(original, manager.employeeId);
  check(counts.pendingRequests === original.requests.filter((item) => item.status === 'Pending').length, 'Pending count matches request rows.');
  check(counts.unreadNotifications === original.notifications.filter((item) => item.employeeId === manager.employeeId && !item.isRead).length, 'Notification badge matches unread rows.');
  check(counts.educationalBookings === original.educationalBookings.filter((item) => item.employeeId === manager.employeeId && item.status !== 'cancelled').length, 'Booking count matches local bookings.');

  const created = applyDemoAction(original, { type: 'create_request', requestType: 'Vacation Request', startDate: '2026-08-02', endDate: '2026-08-06', totalDays: 5 });
  check(created.requests.length === original.requests.length + 1, 'Request creation is local and relational.');
  check(original.requests.length === 6, 'Local mutations do not alter the source snapshot.');
  const swap = applyDemoAction(original, {
    type: 'create_swap',
    toUserId: 'DEMO-0001',
    toUserName: 'Demo Employee 01',
    yourShiftDate: '2026-08-01',
    yourShiftType: 'Day',
    colleagueShiftDate: '2026-08-02',
    colleagueShiftType: 'Night',
    note: 'Demo swap',
  });
  check(swap.swaps.length === original.swaps.length + 1, 'Swap creation is local.');
  const registered = applyDemoAction(original, { type: 'toggle_event_registration', eventId: 'DEMO-EVENT-001', employeeId: manager.employeeId });
  check(registered.events.find((item) => item.id === 'DEMO-EVENT-001')?.registeredEmployeeIds.includes(manager.employeeId), 'Event registration updates local state.');
  const checkedIn = applyDemoAction(original, { type: 'demo_scan', sessionId: 'DEMO-SESSION-001', employeeId: manager.employeeId, outcome: 'valid' });
  check(checkedIn.educationalBookings.find((item) => item.id === 'DEMO-EDU-BOOKING-001')?.attendanceStatus === 'attended', 'QR attendance updates the linked booking.');
  const duplicate = applyDemoAction(checkedIn, { type: 'demo_scan', sessionId: 'DEMO-SESSION-001', employeeId: manager.employeeId, outcome: 'valid' });
  check(duplicate.educationalActivities[0].sessions[0].attendanceCount === checkedIn.educationalActivities[0].sessions[0].attendanceCount, 'Duplicate QR scan is idempotent.');
  const equipmentUpdated = applyDemoAction(original, {
    type: 'update_equipment',
    documentId: 'DEMO-EQ-001',
    patch: { statusId: 'maintenance', statusName: 'Maintenance', notes: 'Demo check' },
  });
  check(equipmentUpdated.equipmentDevices.find((item) => item.documentId === 'DEMO-EQ-001')?.statusId === 'maintenance', 'Equipment updates mutate only local Demo state.');
  check(original.equipmentDevices.find((item) => item.documentId === 'DEMO-EQ-001')?.statusId === 'available', 'Equipment mutation preserves the source snapshot.');

  console.log(`Demo feature coverage smoke passed: ${assertions} assertions.`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
