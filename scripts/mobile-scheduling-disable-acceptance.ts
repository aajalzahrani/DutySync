import fs from 'node:fs';
import path from 'node:path';

function source(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Mobile scheduling disable acceptance failed: ${message}`);
}

const appSource = source('App.tsx');
const featureSource = source('app/mobileSchedulingOperations.ts');
const unavailableSource = source('app/MobileSchedulingUnavailableScreen.tsx');
const profileSource = source('app/ProfileScreen.tsx');
const staffDirectorySource = source('app/StaffDirectoryScreen.tsx');
const dashboardSource = source('app/OperationsDashboardScreen.tsx');
const calendarSource = source('app/useRosterCalendar.ts');
const repositorySource = source('app/schedulingRepository.ts');

const routeNames = [
  'ScheduleBuilder',
  'SchedulingMasterData',
  'SchedulingEmployeeProfilesReadiness',
  'SchedulingEmployeeProfileEditor',
  'SchedulingOwnerWorkflow',
];

assert(featureSource.includes('MOBILE_SCHEDULING_OPERATIONS_ENABLED = false'), 'mobile scheduling must be disabled by default');
assert(featureSource.includes('Employee schedules remain available in DutySync.'), 'the disabled-state message must preserve employee schedule availability');

for (const routeName of routeNames) {
  assert(
    appSource.includes(`name="${routeName}" component={MobileSchedulingUnavailableScreen}`),
    `${routeName} must be guarded by MobileSchedulingUnavailableScreen`,
  );
}

for (const screenImport of [
  'ScheduleBuilderScreen',
  'SchedulingMasterDataScreen',
  'SchedulingEmployeeProfilesReadinessScreen',
  'SchedulingEmployeeProfileEditorScreen',
  'SchedulingOwnerWorkflowScreen',
]) {
  assert(!appSource.includes(`import ${screenImport}`), `${screenImport} must not be imported into the mobile navigator`);
}

assert(profileSource.includes('canUseMobileSchedulingOperations(ownerOrOperation)'), 'Profile Schedule Builder entry must use the central mobile gate');
assert(staffDirectorySource.includes('canUseMobileSchedulingOperations('), 'Staff Directory scheduling eligibility action must use the central mobile gate');
assert(unavailableSource.includes("navigation.replace('Dashboard'"), 'management direct routes must return to Dashboard');
assert(unavailableSource.includes("navigation.replace('MainTabs'"), 'non-management direct routes must return to the employee app');
assert(dashboardSource.includes('mobileSchedulingDisabledNotice'), 'Dashboard must present the migration notice');

assert(calendarSource.includes('loadPublishedSchedulingCalendar'), 'published employee schedules must remain available');
assert(repositorySource.includes('employeeRosters'), 'read-only synced roster context must remain available');
assert(repositorySource.includes('rosterUploads'), 'read-only roster upload context must remain available');

console.log(JSON.stringify({
  accepted: true,
  mobileSchedulingOperationsEnabled: false,
  guardedRoutes: routeNames.length,
  profileEntryGated: true,
  staffDirectoryEntryGated: true,
  dashboardRedirectNotice: true,
  employeePublishedCalendarPreserved: true,
  syncedRosterReadPathPreserved: true,
}, null, 2));
