# Scheduling Engine Navigation Inspection Report

## Status

``text
inspection_only
``

## Safety

``text
No App.tsx changes were made.
No navigation changes were made.
No Firebase changes were made.
No runtime behavior changes were made.
This report is docs-only.
``

## App.tsx Exists

``text
True
``

## Current Risk Level

``text
inspect_results_before_wiring
``

## Navigation Matches

| Pattern | Path | Line | Match |
|---|---|---:|---|
| `NavigationContainer` | `C:\projects\DutySync\App.tsx` | 4 | `import { NavigationContainer } from '@react-navigation/native';` |
| `NavigationContainer` | `C:\projects\DutySync\App.tsx` | 591 | `<NavigationContainer>` |
| `NavigationContainer` | `C:\projects\DutySync\App.tsx` | 641 | `</NavigationContainer>` |
| `createStackNavigator` | `C:\projects\DutySync\App.tsx` | 5 | `import { createStackNavigator } from '@react-navigation/stack';` |
| `createStackNavigator` | `C:\projects\DutySync\App.tsx` | 65 | `const Stack = createStackNavigator();` |
| `createBottomTabNavigator` | `C:\projects\DutySync\App.tsx` | 6 | `import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';` |
| `createBottomTabNavigator` | `C:\projects\DutySync\App.tsx` | 66 | `const Tab   = createBottomTabNavigator();` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 602 | `<Stack.Screen name="Login" component={LoginScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 603 | `<Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 604 | `<Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 605 | `<Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 606 | `<Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 607 | `<Stack.Screen name="RequestAccess" component={RequestAccessScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 608 | `<Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 609 | `<Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} initialParams={initialNeedsPassword ? { user: initialUser } : undefined} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 611 | `<Stack.Screen name="MainTabs" component={MainTabs} initialParams={initialUser && !initialNeedsPolicy && initialRouteName === 'MainTabs' ? { user: initialUser, screen: 'HomeTab' } : undefined} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 612 | `<Stack.Screen name="Alerts" component={AlertsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 613 | `<Stack.Screen name="NewRequest" component={NewRequestScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 614 | `<Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 615 | `<Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 616 | `<Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 617 | `<Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 618 | `<Stack.Screen name="LoadStats" component={LoadStatsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 619 | `<Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 620 | `<Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 621 | `<Stack.Screen name="Reports" component={ReportsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 622 | `<Stack.Screen name="Calendar" component={CalendarScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 623 | `<Stack.Screen name="ResourceTable" component={ResourceTableScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 624 | `<Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 625 | `<Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 626 | `<Stack.Screen name="Bookings" component={BookingsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 627 | `<Stack.Screen name="Events" component={EventsScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 628 | `<Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 629 | `<Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 630 | `<Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 631 | `<Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 632 | `<Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 633 | `<Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 634 | `<Stack.Screen name="RespiratoryEquipment" component={RespiratoryEquipmentScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 635 | `<Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 637 | `<Stack.Screen name="SwapRequest" component={SwapRequestScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 638 | `<Stack.Screen name="SwapInbox" component={SwapInboxScreen} />` |
| `Stack.Screen` | `C:\projects\DutySync\App.tsx` | 639 | `<Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />` |
| `Tab.Screen` | `C:\projects\DutySync\App.tsx` | 175 | `<Tab.Screen` |
| `navigate\(` | `C:\projects\DutySync\app\AlertsScreen.tsx` | 212 | `navigation.navigate('SwapApprovals', { user, swapId: related });` |
| `navigate\(` | `C:\projects\DutySync\app\AlertsScreen.tsx` | 214 | `navigation.navigate('SwapInbox', { user, swapId: related });` |
| `navigate\(` | `C:\projects\DutySync\app\AlertsScreen.tsx` | 220 | `navigation.navigate('Bookings', { user, bookingId: related });` |
| `navigate\(` | `C:\projects\DutySync\app\AlertsScreen.tsx` | 225 | `navigation.navigate('Events', { user, eventId: related });` |
| `navigate\(` | `C:\projects\DutySync\app\AlertsScreen.tsx` | 230 | `navigation.navigate('MainTabs', { screen: 'RequestsTab', params: { user, requestId: related } });` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 242 | `onBell={isOrientee ? undefined : () => navigation.navigate('Alerts', { user })}` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 262 | `onPress={() => navigation.navigate('PersonnelFile', { user })}` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 275 | `onPress={() => navigation.navigate('Calendar', { user })}` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 284 | `onPress={() => navigation.navigate('SwapInbox', { user })}` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 296 | `onPress={() => navigation.navigate('RespiratoryEquipment', { user })}` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 302 | `<TouchableOpacity activeOpacity={0.88} onPress={() => navigation.navigate('LoadStats', { user, initialGroup: loadStatsContext?.group, rosterUploadId: loadStatsContext?.rosterUploadId })} style={s.managementTile}>` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 315 | `<SectionTitle title="Important Alerts" action="View All" onPress={() => navigation.navigate('Alerts', { user })} />` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 316 | `<TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate('Alerts', { user })}>` |
| `navigate\(` | `C:\projects\DutySync\app\HomeScreen.tsx` | 331 | `<SectionTitle title="Recent Requests" action="View All" onPress={() => navigation.navigate('RequestsTab', { user })} />` |
| `navigate\(` | `C:\projects\DutySync\app\LoginScreen.tsx` | 173 | `<TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('RequestAccess')}>` |
| `navigate\(` | `C:\projects\DutySync\app\LoginScreen.tsx` | 177 | `<TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('ResetPassword', { email })}>` |
| `navigate\(` | `C:\projects\DutySync\app\LoginScreen.tsx` | 181 | `<TouchableOpacity style={styles.helpBtn} onPress={() => navigation.navigate('ActivateAccount')}>` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 330 | `onPress: () => navigation.navigate('StaffDirectory', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 337 | `onPress: () => navigation.navigate('OrienteeDirectory', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 345 | `onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'rcaDirectory' }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 352 | `onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'leaveCommunication' }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 362 | `onPress: () => navigation.navigate('HelpfulTools', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 369 | `onPress: () => navigation.navigate('Onboarding', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 380 | `onPress: () => navigation.navigate('EmployeeManagement', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 387 | `onPress: () => navigation.navigate('StaffScheduleLookup', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 394 | `onPress: () => navigation.navigate('StaffPersonnelFileLookupScreen', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 407 | `onPress: () => navigation.navigate('OperationsPortal', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 421 | `onPress: () => navigation.navigate('RespiratoryEquipmentAdmin', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 428 | `onPress: () => navigation.navigate('IdealSettings', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 435 | `onPress: () => navigation.navigate('RequestSettings', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 442 | `onPress: () => navigation.navigate('Reports', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 456 | `onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'broadcastNotification', user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 463 | `onPress: () => navigation.navigate('AccessRequests', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 470 | `onPress: () => navigation.navigate('OwnerPasswordReset', { user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 477 | `onPress: () => navigation.navigate('ProfileGroupDetail', { groupKey: 'personnelFileControls', user }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 487 | `onPress: () => navigation.navigate('PolicyScreen', { user, requireAccept: false }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 494 | `onPress: () => navigation.navigate('PolicyScreen', { user, requireAccept: false }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 511 | `onPress: () => navigation.navigate('ResourceTable', { user, documentId: 'about' }),` |
| `navigate\(` | `C:\projects\DutySync\app\ProfileScreen.tsx` | 147 | `navigation.navigate('ProfileGroupDetail', { groupKey: group.key, user });` |
| `navigate\(` | `C:\projects\DutySync\app\RequestsScreen.tsx` | 388 | `<RequestTypeTile icon="airplane-outline" title="Vacation" subtitle="" tone="sage" onPress={() => navigation.navigate('NewRequest', { user, requestType: 'vacation' })} />` |
| `navigate\(` | `C:\projects\DutySync\app\RequestsScreen.tsx` | 389 | `<RequestTypeTile icon="swap-horizontal-outline" title="Shift Swap" subtitle="" tone="purple" onPress={() => navigation.navigate('SwapRequest', { user })} />` |
| `navigate\(` | `C:\projects\DutySync\app\RequestsScreen.tsx` | 390 | `<RequestTypeTile icon="leaf-outline" title="Days OFF" subtitle="" tone="blue" onPress={() => navigation.navigate('NewRequest', { user, requestType: 'days_off' })} />` |
| `navigate\(` | `C:\projects\DutySync\app\RequestsScreen.tsx` | 395 | `<TouchableOpacity style={s.swapInboxCard} activeOpacity={0.86} onPress={() => navigation.navigate('SwapInbox', { user })}>` |
| `navigate\(` | `C:\projects\DutySync\app\RequestsScreen.tsx` | 439 | `onDetails={() => navigation.navigate('RequestDetails', { user, request: item })}` |
| `navigate\(` | `C:\projects\DutySync\app\SwapInboxScreen.tsx` | 396 | `<TouchableOpacity style={s.newBtn} onPress={() => navigation.navigate('SwapRequest', { user })} activeOpacity={0.85}>` |
| `navigate\(` | `C:\projects\DutySync\app\usePushNotifications.ts` | 113 | `target.navigate('Alerts', { user, alertId, notificationId: alertId, requestId, bookingId, swapId, type: eventType });` |
| `OperationsDashboard` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 22 | `"app/OperationsDashboardScreen.tsx",` |
| `OperationsDashboard` | `C:\projects\DutySync\app\schedulingEngine\safetyAuditManifest.ts` | 65 | `"app/OperationsDashboardScreen.tsx",` |
| `OperationsDashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 269 | `export default function OperationsDashboardScreen({ navigation, route }: any) {` |
| `OperationsDashboard` | `C:\projects\DutySync\App.tsx` | 51 | `import OperationsDashboardScreen from './app/OperationsDashboardScreen';` |
| `OperationsDashboard` | `C:\projects\DutySync\App.tsx` | 130 | `...(dashboardAccess ? [{ name: 'DashboardTab', label: 'Dashboard', component: OperationsDashboardScreen, icon: ['grid-outline', 'grid'] }] : []),` |
| `OperationsDashboard` | `C:\projects\DutySync\App.tsx` | 628 | `<Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 61 | `const SCHEDULE_UPLOAD_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 143 | `adminDay: number;` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 525 | `throw new Error(`${file.name}: file name must contain Personnel File, Staff Data, Orientee Data, Admin, CC, GC, or Ambulatory.`);` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 637 | `Alert.alert('Invalid file name', `These files could not be detected:\n${invalid.join('\n')}\n\nFile names must contain Personnel File, Staff Data, Orientee Data, Admin, CC, GC, or Ambulatory.`);` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 683 | `<Text style={s.subTitle}>Admin, CC, GC, Ambulatory and Education</Text>` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 730 | `<Text style={s.infoText}>File name must include Personnel File, Admin, CC, GC, or Ambulatory.</Text>` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 798 | `if (rosterType === 'admin') return 'Admin Schedule';` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 1015 | `if (rosterType === 'admin') return 'Admin On Call';` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 1478 | `if (name.includes('admin')) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 1699 | `adminDay: summary.adminDay,` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 2151 | `adminDay: 0,` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 2200 | `grouped[row.date].adminDay++;` |
| `Admin` | `C:\projects\DutySync\app\components\RosterImport.tsx` | 2529 | `// On-call is not supervisor shift. It is stored in the Admin-On Call sheet row 11 only.` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\defaults.ts` | 16 | `admin9TargetHoursPerWeek: 45,` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\defaults.ts` | 45 | `"ADMIN",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\devSampleData.ts` | 17 | `"E mail Display Name": "Sample Admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\devSampleData.ts` | 18 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\devSampleData.ts` | 20 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\devSampleData.ts` | 21 | `Department: "Respiratory Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\firebaseReadOnlyPlan.ts` | 47 | `"Owner/Admin/ScheduleOwner access",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\firebaseReadOnlyPlanSmokeTest.ts` | 142 | `writeMode: "manual_admin_edit",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\hiddenRouteWiringPlan.ts` | 23 | `"Admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\implementationRunbook.ts` | 106 | `"Admin/Owner/ScheduleOwner only",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 14 | `"Wire route only behind Owner/Admin/ScheduleOwner gate.",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 12 | `\| "Admin"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 21 | `isAdmin?: boolean \| null;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 38 | `input.isAdmin === true \|\|` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 41 | `role === "Admin" \|\|` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 68 | `reason: "Scheduling review is restricted to Owner/Admin/ScheduleOwner.",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGateSmokeTest.ts` | 29 | `const adminGate = getSchedulingReviewNavigationGate({` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGateSmokeTest.ts` | 30 | `isAdmin: true,` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\navigationGateSmokeTest.ts` | 33 | `assert(!adminGate.allowed, "Admin should still be blocked while feature flag is false.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\ownerReviewPacket.ts` | 22 | `"Choose hidden route location: Operations/Admin portal or standalone dev-only route.",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActions.ts` | 179 | `if (profile.homeGroup === "ADMIN") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 100 | `homeGroup: "ADMIN",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 108 | `assert(!deployment.deployment.canBedside, "ADMIN deployment should force canBedside false.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 109 | `assert(!deployment.deployment.canCrossCover, "ADMIN deployment should force canCrossCover false.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 110 | `assert(deployment.deployment.targetBedsideGroups.length === 0, "ADMIN deployment should clear bedside target groups.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 111 | `assert(deployment.deployment.crossCoverPriority >= 999, "ADMIN deployment should keep low cross-cover priority.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 135 | `actorEmployeeId: "admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileActionsSmokeTest.ts` | 136 | `actorEmail: "admin@example.com",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRunSmokeTest.ts` | 38 | `"E mail Display Name": "Admin User",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRunSmokeTest.ts` | 39 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRunSmokeTest.ts` | 41 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRunSmokeTest.ts` | 42 | `Department: "Respiratory Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRunSmokeTest.ts` | 51 | `actorEmployeeId: "admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRunSmokeTest.ts` | 52 | `actorEmail: "admin@example.com",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 19 | `\| "auto_mapped_admin"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 51 | `adminAutoMapped: number;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 114 | `if (result.profile.reviewStatus === "auto_mapped" && result.profile.homeGroup === "ADMIN") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 115 | `issues.push("auto_mapped_admin");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 153 | `adminAutoMapped: items.filter((item) => item.issues.includes("auto_mapped_admin")).length,` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewControllerSmokeTest.ts` | 31 | `"E mail Display Name": "Admin User",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewControllerSmokeTest.ts` | 32 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewControllerSmokeTest.ts` | 34 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewControllerSmokeTest.ts` | 35 | `Department: "Respiratory Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewControllerSmokeTest.ts` | 41 | `assert(initial.viewModel.counts.unassigned === 1, "Initial state should include one unassigned non-admin profile.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 34 | `"E mail Display Name": "Admin User",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 35 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 37 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 38 | `Department: "Respiratory Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModel.ts` | 15 | `\| "admin_auto_mapped"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModel.ts` | 52 | `adminAutoMapped: number;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModel.ts` | 170 | `case "admin_auto_mapped":` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModel.ts` | 171 | `return row.homeGroup === "ADMIN" && row.reviewStatus === "auto_mapped";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModel.ts` | 231 | `adminAutoMapped: rows.filter((row) => row.homeGroup === "ADMIN" && row.reviewStatus === "auto_mapped").length,` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 31 | `"E mail Display Name": "Admin User",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 32 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 34 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 35 | `Department: "Respiratory Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 45 | `assert(viewModel.counts.adminAutoMapped === 1, "View model should count admin auto-mapped profile.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileRuntimeGuards.ts` | 30 | `"ADMIN",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileRuntimeGuards.ts` | 41 | `"Admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileStoreAdapterSmokeTest.ts` | 113 | `actorEmployeeId: "admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileStoreAdapterSmokeTest.ts` | 114 | `actorEmail: "admin@example.com",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileStoreContract.ts` | 17 | `\| "manual_admin_edit";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileStoreContract.ts` | 22 | `source: "staffDirectoryMapper" \| "profileReview" \| "adminReview" \| "manualEdit" \| "migration";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileValidation.ts` | 17 | `\| "admin_has_bedside_enabled"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileValidation.ts` | 97 | `if (profile.canWorkGroupsSuggested.length === 0 && profile.homeGroup !== "ADMIN") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileValidation.ts` | 101 | `if (profile.homeGroup === "ADMIN" && (profile.deployment.canBedside \|\| profile.deployment.canCrossCover)) {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileValidation.ts` | 102 | `issues.push(issue("admin_has_bedside_enabled", "warning", "ADMIN profile has bedside or cross-cover enabled."));` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\profileValidation.ts` | 108 | `profile.homeGroup !== "ADMIN" &&` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 43 | `"E mail Display Name": "Admin User",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 44 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 46 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 47 | `Department: "Respiratory Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 18 | `\| "admin";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 83 | `const DEFAULT_ADMIN_TARGET_HOURS_PER_PERIOD = 270;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 86 | `if (group === "ADMIN" \|\| group === "AMBULATORY" \|\| group === "RESPIRATORY_EDUCATION") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 87 | `return DEFAULT_ADMIN_TARGET_HOURS_PER_PERIOD;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 98 | `if (group === "ADMIN" \|\| group === "AMBULATORY" \|\| group === "RESPIRATORY_EDUCATION") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 99 | `return ["Admin"];` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 103 | `return ["Day", "Admin"];` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 110 | `if (group === "ADMIN") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 111 | `return "admin";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 149 | `case "ADMIN":` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 150 | `return "Admin";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 171 | `allowCrossCoverOut: input.allowCrossCoverOut ?? input.groupType !== "admin",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 227 | `Admin?: number;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchema.ts` | 240 | `const shift9 = organization.shiftLengths?.shift9 ?? organization.shiftLengths?.Admin ?? 9;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchemaSmokeTest.ts` | 19 | `const bundle = createDefaultSchedulingSettingsBundle("2026-07-07T00:00:00.000Z", "admin");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchemaSmokeTest.ts` | 29 | `const admin = getScheduleGroupSettings(bundle, "ADMIN");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchemaSmokeTest.ts` | 30 | `assert(admin?.groupType === "admin", "ADMIN should default to admin group type.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchemaSmokeTest.ts` | 31 | `assert(admin?.defaultShiftNames.length === 1 && admin.defaultShiftNames[0] === "Admin", "ADMIN should only default to Admin shift.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchemaSmokeTest.ts` | 41 | `"admin2",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\settingsSchemaSmokeTest.ts` | 58 | `"admin3",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 146 | `if (normalized.includes("admin") \|\| normalized.includes("operation")) {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 147 | `return "ADMIN";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 161 | `export function isAdminLikeStaffMember(row: StaffDirectoryRow): boolean {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 171 | `strongFields.includes("admin support") \|\|` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 186 | `if (isAdminLikeStaffMember(row)) {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 187 | `return combined.includes("support") ? "AdminSupport" : "Admin";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 222 | `if (homeGroup === "ADMIN" \|\| role === "Admin" \|\| role === "AdminSupport" \|\| role === "Operation") {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 306 | `const adminLike = isAdminLikeStaffMember(row);` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 311 | `if (adminLike) {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 312 | `homeGroup = "ADMIN";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 318 | `if (canWorkGroupsSuggested.length === 0 && !adminLike) {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 325 | `const canBedside = homeGroup !== "ADMIN" && homeGroup !== "UNASSIGNED";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapper.ts` | 366 | `crossCoverPriority: adminLike ? 999 : 1,` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 4 | `isAdminLikeStaffMember,` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 56 | `assert(result.profile.homeGroup === "UNASSIGNED", "Non-admin homeGroup must not be inferred from Department.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 57 | `assert(result.profile.reviewStatus === "needs_review", "Non-admin initial profile should need review.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 62 | `const adminRow: StaffDirectoryRow = {` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 65 | `"E mail Display Name": "Admin User",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 66 | `"Working Areas": "(Admin Support)",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 68 | `Position: "Admin Support",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 69 | `Department: "Respiratory Care Administration",` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 72 | `assert(isAdminLikeStaffMember(adminRow), "Admin-like staff member should be detected.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 74 | `const adminResult = createInitialSchedulingProfileFromStaffDirectory(adminRow);` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 75 | `assert(adminResult.profile.homeGroup === "ADMIN", "Admin-like staff can be auto-mapped to ADMIN.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\staffDirectoryMapperSmokeTest.ts` | 76 | `assert(adminResult.profile.reviewStatus === "auto_mapped", "Admin-like staff should be auto_mapped.");` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 21 | `export type ShiftName = "Day" \| "Night" \| "Admin" \| "Mixed";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 31 | `\| "ADMIN";` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 36 | `\| "admin"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 51 | `\| "Admin"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 52 | `\| "AdminSupport"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 72 | `\| "admin"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 91 | `admin9TargetHoursPerWeek: number;` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 248 | `\| "admin"` |
| `Admin` | `C:\projects\DutySync\app\schedulingEngine\types.ts` | 291 | `shift: "Day" \| "Night" \| "Admin" \| null;` |
| `Admin` | `C:\projects\DutySync\app\CalendarScreen.tsx` | 176 | `return !!item && ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);` |
| `Admin` | `C:\projects\DutySync\app\currentRosterUploads.ts` | 6 | `export type CurrentRosterType = 'admin' \| 'cc' \| 'gc' \| 'ambulatory';` |
| `Admin` | `C:\projects\DutySync\app\currentRosterUploads.ts` | 22 | `const ROSTER_TYPES: CurrentRosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];` |
| `Admin` | `C:\projects\DutySync\app\currentRosterUploads.ts` | 45 | `const match = String(uploadKey \|\| '').trim().match(/^(admin\|cc\|gc\|ambulatory)_(\d{4})_p(\d+)$/i);` |
| `Admin` | `C:\projects\DutySync\app\currentRosterUploads.ts` | 197 | `admin: null,` |
| `Admin` | `C:\projects\DutySync\app\DutySyncUI.tsx` | 49 | `if (['owner', 'own', 'admin'].includes(value)) return 'owner';` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 39 | `type AreaKey = 'all' \| 'cc' \| 'gc' \| 'er' \| 'ambulatory' \| 'admin' \| 'education' \| 'other';` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 177 | `{ key: 'admin', label: 'Admin' },` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 1267 | `const COVERAGE_ROSTER_TYPES = ['admin', 'cc', 'gc', 'ambulatory', 'er', 'education'];` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 1268 | `const KNOWN_EVENT_AREAS = ['cc', 'gc', 'er', 'ambulatory', 'admin', 'education', 'other'];` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 1276 | `if (area === 'admin') return ['admin'];` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 1350 | `if (text === 'admin' \|\| text === 'administration' \|\| text === 'admin-on call' \|\| text === 'admin on call') return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 1360 | `if (/^[96]/.test(code)) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\EventsScreen.tsx` | 1556 | `if (raw === 'admin') return 'Admin / On Call';` |
| `Admin` | `C:\projects\DutySync\app\HomeScreen.tsx` | 195 | `const rosterTypes = ['cc', 'gc', 'admin', 'ambulatory'];` |
| `Admin` | `C:\projects\DutySync\app\HomeScreen.tsx` | 393 | `const rosterTypes = ['cc', 'gc', 'ambulatory', 'admin'];` |
| `Admin` | `C:\projects\DutySync\app\LoginScreen.tsx` | 113 | `Alert.alert('Account inactive', 'Your account is inactive. Please contact your supervisor or administrator.');` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 16 | `'admin',` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 17 | `'adminDay',` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 18 | `'adminNight',` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 19 | `'adminday',` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 20 | `'adminnight',` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 97 | `export type OfficialExportArea = 'all' \| 'admin' \| 'cc' \| 'gc' \| 'ambulatory' \| 'er' \| 'education';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 498 | `addSection('admin', 'Admin', sharedRows.filter((row) => row.primaryArea === 'admin'));` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 643 | `const adminOnlyByCode = nonEmptyCodes.length > 0 && nonEmptyCodes.every((code) => isStrictAdminExportCode(code));` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 644 | `if (adminOnlyByCode) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 654 | `if (areaScores.admin && !nonEmptyCodes.length) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 655 | `return normalizeExportAreaGroup(row.primaryArea \|\| row.areas[0]) === 'admin' ? 'education' : normalizeExportAreaGroup(row.primaryArea \|\| row.areas[0]) \|\| 'other';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 660 | `if (group === 'admin') return 1;` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 672 | `if (options.area === 'all' \|\| options.area === 'admin' \|\| options.area === 'ambulatory' \|\| options.area === 'education') {` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 683 | `if (area === 'admin') return memberArea === 'admin' && isStrictAdminExportCode(member.shiftCode \|\| member.shiftLabel);` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 692 | `if (isAdminSourceMember(member)) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 707 | `if (area === 'admin' \|\| area === 'adminday' \|\| area === 'adminnight' \|\| area === 'supervisor' \|\| area === 'supervisorday' \|\| area === 'supervisornight') return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 720 | `if (area === 'admin') return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 741 | `if (isStrictAdminExportCode(code)) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 757 | `const adminShift = normalizeAdminSourceShift(member);` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 758 | `if (adminShift) return adminShift === shift;` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 769 | `function normalizeAdminSourceShift(member: any): 'day' \| 'night' \| '' {` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 770 | `const tokens = getAdminSourceTokens(member);` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 771 | `if (tokens.some((token) => token === 'adminnight' \|\| token === 'supervisornight')) return 'night';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 772 | `if (tokens.some((token) => token === 'adminday' \|\| token === 'supervisorday')) return 'day';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 798 | `return ['CC', 'GC', 'ER', 'AMB', 'AMBULATORY', 'DAY', 'NIGHT', 'ADMIN', 'EDUCATION', 'SUPERVISOR'].includes(text);` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 801 | `function isStrictAdminExportCode(value: any) {` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 822 | `if (isStrictAdminExportCode(code)) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 832 | `text = text.replace(/^(critical care\|general care\|admin\|ambulatory\|education\|bronchoscopy\|supervisor\|cc\|gc\|er\|pft\|pr\|racd)\s*[:\|-]\s*/i, '');` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1037 | `admin: 1,` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1350 | `function isAdminSourceMember(member: any) {` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1351 | `const tokens = getAdminSourceTokens(member);` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1354 | `token === 'admin'` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1355 | `\|\| token === 'adminday'` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1356 | `\|\| token === 'adminnight'` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1363 | `function getAdminSourceTokens(member: any) {` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1377 | `].map(normalizeAdminSourceToken).filter(Boolean);` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1380 | `function normalizeAdminSourceToken(value: any) {` |
| `Admin` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1697 | `if (value === 'admin') return 'Admin';` |
| `Admin` | `C:\projects\DutySync\app\OfficialScheduleExportModal.tsx` | 53 | `{ label: 'Admin', value: 'admin' },` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 48 | `const COVERAGE_TYPES = ['cc', 'gc', 'admin', 'ambulatory'];` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 674 | `<Text style={s.emptyText}>Upload Admin-On Call schedule to show this week's on-call.</Text>` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1207 | `if (text === 'admin') return 'Admin';` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1575 | `if (['cc', 'gc', 'er', 'admin'].includes(tileArea)) return tileArea;` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1579 | `if (['cc', 'gc', 'er', 'admin', 'education'].includes(memberArea)) return memberArea;` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1585 | `if (/^[96]/.test(code)) return 'admin';` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1653 | `if (normalized === 'admin') return 'Admin';` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1888 | `if (normalized === 'admin') return 'Admin';` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1914 | `if (memberArea === 'admin') return false;` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2036 | `const rosterTypes = ['cc', 'gc', 'ambulatory', 'admin'];` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2949 | `const loadMinimum = Math.max(0, safeNumber(currentSelected?.minimumCoverage));` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2951 | `const loadFinalNeed = Math.max(loadMinimum, loadNeedByHours ?? 0);` |
| `Admin` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3291 | `<Text style={s.sheetSummaryValue}>{loadMinimum.toFixed(0)}</Text>` |
| `Admin` | `C:\projects\DutySync\app\orienteeUtils.ts` | 1 | `export type OrienteeAreaKey = 'cc' \| 'gc' \| 'ambulatory' \| 'education' \| 'er' \| 'admin' \| 'unassigned' \| string;` |
| `Admin` | `C:\projects\DutySync\app\orienteeUtils.ts` | 51 | `if (['cc', 'gc', 'ambulatory', 'education', 'er', 'admin'].includes(text)) return text as OrienteeAreaKey;` |
| `Admin` | `C:\projects\DutySync\app\orienteeUtils.ts` | 295 | `if (area === 'admin') return 'ADMIN';` |
| `Admin` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 86 | `const canViewStaffAndOrienteeDirectories = ['owner', 'operation', 'line_manager', 'supervisor', 'admin', 'management'].includes(normalizedRole);` |
| `Admin` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 421 | `onPress: () => navigation.navigate('RespiratoryEquipmentAdmin', { user }),` |
| `Admin` | `C:\projects\DutySync\app\ProfileScreen.tsx` | 27 | `{ title: 'Administration', keys: ['operation', 'owner'] },` |
| `Admin` | `C:\projects\DutySync\app\resourceDefaults.ts` | 11 | `subtitle: 'Respiratory Care Administration phones directory',` |
| `Admin` | `C:\projects\DutySync\app\resourceDefaults.ts` | 14 | `['Director, Respiratory Care Administration', '9206', '', 'Respiratory General Care Department', '', ''],` |
| `Admin` | `C:\projects\DutySync\app\resourceDefaults.ts` | 60 | `['Educators', '28570', '', 'Respiratory Care Administration Support', '', ''],` |
| `Admin` | `C:\projects\DutySync\app\resourceDefaults.ts` | 61 | `['', '28573', '', 'Admin Support', '28501/28502/28503/28504', ''],` |
| `Admin` | `C:\projects\DutySync\app\resourceDefaults.ts` | 75 | `['Administrative Concern', 'During working hours', 'Contact Line Manager'],` |
| `Admin` | `C:\projects\DutySync\app\resourceDefaults.ts` | 76 | `['Administrative Concern', 'After working hours', 'Contact On call'],` |
| `Admin` | `C:\projects\DutySync\app\ResourceTableScreen.tsx` | 573 | `return /department\|section\|services\|support\|administration/i.test(value);` |
| `Admin` | `C:\projects\DutySync\app\RespiratoryEquipmentAdminScreen.tsx` | 61 | `export default function RespiratoryEquipmentAdminScreen({ navigation, route }: any) {` |
| `Admin` | `C:\projects\DutySync\app\RespiratoryEquipmentAdminScreen.tsx` | 86 | `console.log('Respiratory admin lookups error:', error);` |
| `Admin` | `C:\projects\DutySync\app\respiratoryEquipmentService.ts` | 171 | `if (['owner', 'own', 'admin'].includes(value)) return 'owner';` |
| `Admin` | `C:\projects\DutySync\app\SchedulingProfileReviewScreen.tsx` | 31 | `"admin_auto_mapped",` |
| `Admin` | `C:\projects\DutySync\app\SchedulingProfileReviewScreen.tsx` | 44 | `"ADMIN",` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 9 | `leadMinutes: number;` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 26 | `const DEFAULT_PREF: ShiftReminderPreference = { enabled: false, leadMinutes: 120 };` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 50 | `leadMinutes: normalizeLeadMinutes(parsed?.leadMinutes),` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 63 | `leadMinutes: normalizeLeadMinutes(preference.leadMinutes),` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 120 | `const reminders = buildUpcomingReminderItems(items, preference.leadMinutes);` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 227 | `function buildUpcomingReminderItems(items: RosterItem[], leadMinutes: number) {` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 237 | `const triggerAt = new Date(startAt.getTime() - leadMinutes * 60000);` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 268 | `return ['DAY_SHIFT', 'NIGHT_SHIFT', 'ADMIN_DAY', 'SHORT_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(type);` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 288 | `function normalizeLeadMinutes(value: any) {` |
| `Admin` | `C:\projects\DutySync\app\shiftReminder.ts` | 290 | `return SHIFT_REMINDER_OPTIONS.some((item) => item.minutes === next) ? next : DEFAULT_PREF.leadMinutes;` |
| `Admin` | `C:\projects\DutySync\app\shiftTiming.ts` | 66 | `return shiftType === 'DAY_SHIFT' \|\| shiftType === 'ADMIN_DAY' \|\| shiftType === 'SHORT_DAY' \|\| shiftType === 'SUPERVISOR_DAY';` |
| `Admin` | `C:\projects\DutySync\app\staffDirectoryService.ts` | 25 | `return ['owner', 'operation', 'line_manager', 'supervisor', 'admin', 'management'].includes(normalizeDirectoryRole(role));` |
| `Admin` | `C:\projects\DutySync\app\StaffScheduleLookupScreen.tsx` | 219 | `return ['DAY_SHIFT', 'NIGHT_SHIFT', 'ADMIN_DAY', 'SHORT_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(String(item.shiftType \|\| ''));` |
| `Admin` | `C:\projects\DutySync\app\theme.ts` | 166 | `if (['owner', 'own', 'admin'].includes(value)) return ROLE_CONFIG.owner;` |
| `Admin` | `C:\projects\DutySync\app\useEmployees.ts` | 120 | `['admin', 'cc', 'gc', 'ambulatory'].map((rosterType) =>` |
| `Admin` | `C:\projects\DutySync\app\useLeaveBalances.ts` | 15 | `annual: LeaveBalance & { accrualRate: number }; // days/month  admin-editable` |
| `Admin` | `C:\projects\DutySync\app\useLeaveBalances.ts` | 97 | `//  Admin: set any numeric field` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 23 | `export type RosterType = 'admin' \| 'cc' \| 'gc' \| 'ambulatory';` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 29 | `\| 'ADMIN_DAY'` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 197 | `if (rosterType === 'admin') return 'Admin-On Call';` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 217 | `if (value.startsWith('9')) return 'ADMIN_DAY';` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 297 | `if (value.startsWith('9')) return `${value} Admin Day`;` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 298 | `if (value.startsWith('6')) return `${value} Admin Day`;` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 328 | `return ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 352 | `if (type === 'admin') return 1;` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 526 | `rosterType: event.area === 'gc' ? 'gc' : event.area === 'ambulatory' ? 'ambulatory' : event.area === 'cc' \|\| event.area === 'er' ? 'cc' : 'admin',` |
| `Admin` | `C:\projects\DutySync\app\useRoster.ts` | 704 | `const rosterTypes: RosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];` |
| `Admin` | `C:\projects\DutySync\app\useRosterCalendar.ts` | 23 | `const ROSTER_TYPES: RosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];` |
| `Admin` | `C:\projects\DutySync\app\useRosterCalendar.ts` | 89 | `return ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);` |
| `Admin` | `C:\projects\DutySync\app\useRosterCalendar.ts` | 93 | `if (type === 'admin') return 1;` |
| `Admin` | `C:\projects\DutySync\app\useRosterCalendar.ts` | 251 | `rosterType: event.area === 'gc' ? 'gc' : event.area === 'ambulatory' ? 'ambulatory' : event.area === 'cc' \|\| event.area === 'er' ? 'cc' : 'admin',` |
| `Admin` | `C:\projects\DutySync\app\useSwapSuggestions.ts` | 30 | `const ROSTER_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];` |
| `Admin` | `C:\projects\DutySync\App.tsx` | 63 | `import RespiratoryEquipmentAdminScreen from './app/RespiratoryEquipmentAdminScreen';` |
| `Admin` | `C:\projects\DutySync\App.tsx` | 635 | `<Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />` |
| `Dashboard` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 22 | `"app/OperationsDashboardScreen.tsx",` |
| `Dashboard` | `C:\projects\DutySync\app\schedulingEngine\safetyAuditManifest.ts` | 65 | `"app/OperationsDashboardScreen.tsx",` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.native.tsx` | 9 | `\| 'dashboard'` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.native.tsx` | 10 | `\| 'dashboardModal'` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.native.tsx` | 48 | `const compact = placement === 'dashboardModal' \|\| placement === 'coverageSettings';` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.tsx` | 8 | `\| 'dashboard'` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.tsx` | 9 | `\| 'dashboardModal'` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.tsx` | 46 | `const compact = placement === 'dashboardModal' \|\| placement === 'coverageSettings';` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.web.tsx` | 8 | `\| 'dashboard'` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.web.tsx` | 9 | `\| 'dashboardModal'` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncAdBanner.web.tsx` | 46 | `const compact = placement === 'dashboardModal' \|\| placement === 'coverageSettings';` |
| `Dashboard` | `C:\projects\DutySync\app\DutySyncUI.tsx` | 63 | `export function canUseDashboard(role?: string) {` |
| `Dashboard` | `C:\projects\DutySync\app\EventsScreen.tsx` | 608 | `sourceLabel: 'Dashboard',` |
| `Dashboard` | `C:\projects\DutySync\app\IdealSettingsScreen.tsx` | 88 | `return 'Clinic ideal counts used in the dashboard clinic cards.';` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 155 | `type DashboardEventImpact = {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 210 | `events: DashboardEventImpact[];` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 349 | `const result: Record<string, DashboardEventImpact[]> = {};` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 363 | `...((bookingImpactsByDate[date] \|\| []) as DashboardEventImpact[]),` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 382 | `function applyEventImpactsToCoverageDay(day: CoverageDay, events: DashboardEventImpact[]) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 854 | `function uniqueEventsForAppendix(eventImpactsByDate: Record<string, DashboardEventImpact[]>, options: OfficialScheduleExportOptions) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 855 | `const map = new Map<string, DashboardEventImpact>();` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 863 | `function eventMatchesOptions(event: DashboardEventImpact, options: OfficialScheduleExportOptions) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 883 | `events: DashboardEventImpact[];` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1003 | `function buildEventAppendixHtml(events: DashboardEventImpact[]) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1093 | `events: DashboardEventImpact[];` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1300 | `function buildExportSummary(rows: ExportScheduleRow[], events: DashboardEventImpact[], dates: string[], days: CoverageDay[]) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1324 | `function normalizeEventImpact(id: string, raw: any): DashboardEventImpact {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1384 | `function eventAppliesOnDate(event: DashboardEventImpact, date: string) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1457 | `function eventMatchesMember(member: OnDutyStaffMember, event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1467 | `function findEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1471 | `function removeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1476 | `function markEventEmployeeUnavailable(list: OnDutyStaffMember[], event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1485 | `function getEventExportCode(event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1561 | `function takeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\officialScheduleExport.ts` | 1568 | `function eventPersonKey(event: DashboardEventImpact, date: string, shift: string) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 43 | `const DASHBOARD_CACHE_SCHEMA_VERSION = 'v4';` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 44 | `const DASHBOARD_SUMMARY_CACHE_KEY = `dutysync:dashboard:summary:${DASHBOARD_CACHE_SCHEMA_VERSION}`;` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 45 | `const DASHBOARD_COVERAGE_CACHE_KEY = `dutysync:dashboard:coverage:${DASHBOARD_CACHE_SCHEMA_VERSION}`;` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 46 | `const DASHBOARD_ONCALL_CACHE_KEY = `dutysync:dashboard:oncall:${DASHBOARD_CACHE_SCHEMA_VERSION}`;` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 47 | `const DASHBOARD_META_CACHE_KEY = `dutysync:dashboard:meta:${DASHBOARD_CACHE_SCHEMA_VERSION}`;` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 225 | `type DashboardEventImpact = {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 269 | `export default function OperationsDashboardScreen({ navigation, route }: any) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 285 | `loadDemoDashboard();` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 286 | `const unsubscribe = navigation?.addListener?.('focus', () => loadDemoDashboard());` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 289 | `loadDashboard();` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 290 | `const unsubscribe = navigation?.addListener?.('focus', () => loadDashboard());` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 297 | `void loadDashboard();` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 329 | `void loadDashboard(true, true);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 331 | `(error) => console.log('Dashboard live event listener error:', error),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 337 | `function loadDemoDashboard() {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 338 | `const bundle = buildDemoDashboardBundle();` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 346 | `async function loadDashboard(force = false, bypassCooldown = false) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 349 | `loadDemoDashboard();` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 353 | `readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 354 | `readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 355 | `readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 367 | `const meta = await readDashboardMeta(user);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 381 | `await writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextCachedSummary);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 425 | `writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 426 | `writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 432 | `getDoc(doc(db, 'summaries', 'dashboard_current')),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 472 | `writeCachedJson(DASHBOARD_SUMMARY_CACHE_KEY, nextSummary),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 473 | `writeCachedJson(DASHBOARD_COVERAGE_CACHE_KEY, nextCoverageSettings),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 474 | `writeCachedJson(DASHBOARD_ONCALL_CACHE_KEY, nextOnCall),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 475 | `writeDashboardMeta(user, { lastServerRefreshAt: nextSummary.lastRefreshAt }),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 478 | `console.log('Dashboard load error:', error);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 480 | `readCachedJson(DASHBOARD_SUMMARY_CACHE_KEY),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 481 | `readCachedJson(DASHBOARD_COVERAGE_CACHE_KEY),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 482 | `readCachedJson(DASHBOARD_ONCALL_CACHE_KEY),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 541 | `const meta = await readDashboardMeta(user);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 544 | `Alert.alert('Refresh limited', `Dashboard can be refreshed again in ${formatCooldown(remaining)}.`);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 549 | `await loadDashboard(true);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 551 | `console.log('Dashboard refresh error:', error);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 552 | `Alert.alert('Error', 'Could not refresh dashboard.');` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 561 | `<AppHeader title="Dashboard" subtitle="Operations Overview" user={user} />` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 570 | `<Text style={s.liveTitle}>Live Dashboard</Text>` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 700 | `<DutySyncAdBanner placement="dashboard" />` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 731 | `void loadDashboard(true, true);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 774 | `const result: Record<string, DashboardEventImpact[]> = {};` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 789 | `.map((docSnap) => normalizeDashboardEventImpact(docSnap.id, docSnap.data()))` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 791 | `...((bookingImpactsByDate[date] \|\| []) as DashboardEventImpact[]),` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 794 | `console.log('Dashboard event impact load error:', error);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 795 | `result[date] = [...((bookingImpactsByDate[date] \|\| []) as DashboardEventImpact[])];` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 801 | `function normalizeDashboardEventImpact(id: string, raw: any): DashboardEventImpact {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 824 | `function eventAppliesOnDate(event: DashboardEventImpact, date: string) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 888 | `function applyEventImpactsToCoverageDay(day: CoverageDay, events: DashboardEventImpact[]) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 899 | `const shift = normalizeDashboardShift(event.shift);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 993 | `function normalizeDashboardShift(value: any): 'day' \| 'night' \| '' {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1000 | `function eventMatchesMember(member: OnDutyStaffMember, event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1010 | `function eventImpactPersonKey(event: DashboardEventImpact, date: string, shift: string) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1016 | `function removeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1021 | `function takeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1571 | `function dashboardEventAreaKey(area: any, member?: any) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1671 | `const area = dashboardEventAreaKey(tile.area, member);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 1686 | `const area = dashboardEventAreaKey(tile.area);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2218 | `const canAddEventFromDashboard = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2220 | `const canUseStaffActions = canAdjust \|\| canAddEventFromDashboard \|\| canQuickCodeChange;` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2829 | `const targetArea = dashboardEventAreaKey(currentSelected.area, member);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2838 | `source: 'dashboard',` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2853 | `const originalArea = dashboardEventAreaKey(currentSelected.area, member);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2867 | `const originalArea = dashboardEventAreaKey(currentSelected.area, quickCodeChangeMember);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 2922 | `source: 'dashboard_quick_code_change',` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3489 | `{canAddEventFromDashboard && (` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3878 | `function dashboardScopeKey(user: any) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3883 | `function dashboardMetaKey(user: any) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3884 | `return `${DASHBOARD_META_CACHE_KEY}:${dashboardScopeKey(user)}`;` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3905 | `async function readDashboardMeta(user: any) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3906 | `return readCachedJson(dashboardMetaKey(user));` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3909 | `async function writeDashboardMeta(user: any, value: any) {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 3910 | `await writeCachedJson(dashboardMetaKey(user), value);` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 4049 | `function buildDemoDashboardBundle() {` |
| `Dashboard` | `C:\projects\DutySync\app\OperationsDashboardScreen.tsx` | 4290 | `console.log('Dashboard request stats load error:', error);` |
| `Dashboard` | `C:\projects\DutySync\app\policy.ts` | 4 | `'DutySync is an internal workforce coordination application. The app may store and process employee ID, name, email, shift data, request records, and booking confirmations. This information is used only to operate staff scheduling visibility, vacation and days off requests, shift swaps, booking confirmations, dashboards, and reports. DutySync does not sell personal data and does not use employee data for advertising. Data accuracy depends on authorized employee list and schedule uploads by permitted users. Users should report incorrect or outdated data to RCA Operation for correction.';` |
| `Dashboard` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 22 | `import { EmptyBox, FieldRow, PremiumCard, canUseDashboard, roleKey, ui } from './DutySyncUI';` |
| `Dashboard` | `C:\projects\DutySync\app\ProfileGroupDetailScreen.tsx` | 503 | `<FieldRow label="Role Access" value={canUseDashboard(user?.role) ? 'Dashboard enabled' : 'Standard employee access'} />` |
| `Dashboard` | `C:\projects\DutySync\App.tsx` | 18 | `import { canUseDashboard, isManagementRole, roleKey } from './app/DutySyncUI';` |
| `Dashboard` | `C:\projects\DutySync\App.tsx` | 51 | `import OperationsDashboardScreen from './app/OperationsDashboardScreen';` |
| `Dashboard` | `C:\projects\DutySync\App.tsx` | 88 | `const dashboardAccess = !orientee && (demo \|\| canUseDashboard(role));` |
| `Dashboard` | `C:\projects\DutySync\App.tsx` | 130 | `...(dashboardAccess ? [{ name: 'DashboardTab', label: 'Dashboard', component: OperationsDashboardScreen, icon: ['grid-outline', 'grid'] }] : []),` |
| `Dashboard` | `C:\projects\DutySync\App.tsx` | 628 | `<Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />` |

## Scheduling Exposure Matches

| Pattern | Path | Line | Match |
|---|---|---:|---|
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 8 | `- app/SchedulingProfileReviewScreen.tsx` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 9 | `- app/SchedulingProfileReviewPreviewScreen.tsx` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 29 | `- git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\hiddenRouteWiringPlan.ts` | 18 | `routeName: "SchedulingProfileReview",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\hiddenRouteWiringPlan.ts` | 19 | `targetScreen: "app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 4 | `routeName: "SchedulingProfileReview",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 5 | `screenFile: "app/SchedulingProfileReviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 6 | `previewScreenFile: "app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 6 | `export const SCHEDULING_REVIEW_ROUTE_NAME = "SchedulingProfileReview" as const;` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRun.ts` | 2 | `buildSchedulingProfileReview,` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileImportDryRun.ts` | 63 | `const review = buildSchedulingProfileReview(input.rows, existingProfiles);` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 91 | `export function buildSchedulingProfileReviewItem(` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 137 | `export function buildSchedulingProfileReview(` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReview.ts` | 141 | `const items = rows.map((row) => buildSchedulingProfileReviewItem(row, existingProfiles));` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewController.ts` | 2 | `buildSchedulingProfileReview,` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewController.ts` | 80 | `const review = buildSchedulingProfileReview(rows, existingProfiles);` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewController.ts` | 102 | `const review = buildSchedulingProfileReview(state.rows, state.existingProfiles);` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewDataLoader.ts` | 10 | `export type SchedulingProfileReviewDataMode =` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewDataLoader.ts` | 18 | `mode?: SchedulingProfileReviewDataMode;` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewDataLoader.ts` | 22 | `mode: SchedulingProfileReviewDataMode;` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 2 | `import { buildSchedulingProfileReview } from "./profileReview";` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 42 | `const review = buildSchedulingProfileReview(rows);` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewExportSmokeTest.ts` | 66 | `const assignedReview = buildSchedulingProfileReview(rows, {` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 11 | `export type SchedulingProfileReviewScreenLoadStatus =` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 16 | `export interface SchedulingProfileReviewScreenState {` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 17 | `status: SchedulingProfileReviewScreenLoadStatus;` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 23 | `export interface BuildSchedulingProfileReviewScreenStateInput extends ProfileReviewDataLoaderInput {` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 27 | `export async function buildSchedulingProfileReviewScreenState(` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 28 | `input: BuildSchedulingProfileReviewScreenStateInput,` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 29 | `): Promise<SchedulingProfileReviewScreenState> {` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 51 | `export function summarizeSchedulingProfileReviewScreenState(` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 52 | `state: SchedulingProfileReviewScreenState,` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 1 | `import { buildSchedulingProfileReview } from "./profileReview";` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 39 | `const review = buildSchedulingProfileReview(rows);` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\profileReviewViewModelSmokeTest.ts` | 54 | `const assignedReview = buildSchedulingProfileReview(rows, {` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\qualityGate.ts` | 58 | `"git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 8 | `buildSchedulingProfileReviewScreenState,` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 9 | `summarizeSchedulingProfileReviewScreenState,` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 149 | `const blockedScreenState = await buildSchedulingProfileReviewScreenState({` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 157 | `assert(summarizeSchedulingProfileReviewScreenState(blockedScreenState).includes("Blocked"), "Blocked screen summary should say Blocked.");` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 15 | `"app/SchedulingProfileReviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 16 | `"app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 26 | `"git log --oneline -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\SchedulingProfileReviewPreviewScreen.tsx` | 9 | `import SchedulingProfileReviewScreen from "./SchedulingProfileReviewScreen";` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\SchedulingProfileReviewPreviewScreen.tsx` | 19 | `export default function SchedulingProfileReviewPreviewScreen() {` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\SchedulingProfileReviewPreviewScreen.tsx` | 36 | `return <SchedulingProfileReviewScreen />;` |
| `SchedulingProfileReview` | `C:\projects\DutySync\app\SchedulingProfileReviewScreen.tsx` | 179 | `export default function SchedulingProfileReviewScreen() {` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 8 | `- app/SchedulingProfileReviewScreen.tsx` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 29 | `- git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 5 | `screenFile: "app/SchedulingProfileReviewScreen.tsx",` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 11 | `export type SchedulingProfileReviewScreenLoadStatus =` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 16 | `export interface SchedulingProfileReviewScreenState {` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 17 | `status: SchedulingProfileReviewScreenLoadStatus;` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 23 | `export interface BuildSchedulingProfileReviewScreenStateInput extends ProfileReviewDataLoaderInput {` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 27 | `export async function buildSchedulingProfileReviewScreenState(` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 28 | `input: BuildSchedulingProfileReviewScreenStateInput,` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 29 | `): Promise<SchedulingProfileReviewScreenState> {` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 51 | `export function summarizeSchedulingProfileReviewScreenState(` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\profileReviewScreenState.ts` | 52 | `state: SchedulingProfileReviewScreenState,` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\qualityGate.ts` | 58 | `"git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 8 | `buildSchedulingProfileReviewScreenState,` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 9 | `summarizeSchedulingProfileReviewScreenState,` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 149 | `const blockedScreenState = await buildSchedulingProfileReviewScreenState({` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\readOnlyIntegrationOrchestratorSmokeTest.ts` | 157 | `assert(summarizeSchedulingProfileReviewScreenState(blockedScreenState).includes("Blocked"), "Blocked screen summary should say Blocked.");` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 15 | `"app/SchedulingProfileReviewScreen.tsx",` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 26 | `"git log --oneline -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\SchedulingProfileReviewPreviewScreen.tsx` | 9 | `import SchedulingProfileReviewScreen from "./SchedulingProfileReviewScreen";` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\SchedulingProfileReviewPreviewScreen.tsx` | 36 | `return <SchedulingProfileReviewScreen />;` |
| `SchedulingProfileReviewScreen` | `C:\projects\DutySync\app\SchedulingProfileReviewScreen.tsx` | 179 | `export default function SchedulingProfileReviewScreen() {` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 9 | `- app/SchedulingProfileReviewPreviewScreen.tsx` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\codexReviewPrompt.ts` | 29 | `- git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\hiddenRouteWiringPlan.ts` | 19 | `targetScreen: "app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 6 | `previewScreenFile: "app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\qualityGate.ts` | 58 | `"git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 16 | `"app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\schedulingEngine\rollbackPlan.ts` | 26 | `"git log --oneline -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",` |
| `SchedulingProfileReviewPreviewScreen` | `C:\projects\DutySync\app\SchedulingProfileReviewPreviewScreen.tsx` | 19 | `export default function SchedulingProfileReviewPreviewScreen() {` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\activationChecklist.ts` | 21 | `notes: "schedulingEngineV1 must stay false until owner-approved preview.",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\features.ts` | 2 | `schedulingEngineV1: false,` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\firebaseReadOnlyPlan.ts` | 46 | `"schedulingEngineV1 feature flag",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\hiddenRouteWiringPlan.ts` | 38 | `"Keep schedulingEngineV1 false by default.",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 3 | `featureFlag: "schedulingEngineV1",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\manualAccessNotes.ts` | 13 | `"Keep schedulingEngineV1 false by default.",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\navigationGate.ts` | 49 | `const featureGate = getSchedulingFeatureGate("schedulingEngineV1");` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\ownerReviewPacket.ts` | 27 | `"Do not enable schedulingEngineV1 for production users.",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\previewGate.ts` | 16 | `const featureGate = getSchedulingFeatureGate("schedulingEngineV1");` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\profileStoreAdapter.ts` | 36 | `enabled: SCHEDULING_FEATURES.schedulingEngineV1,` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\readinessReport.ts` | 29 | `const featureGate = getSchedulingFeatureGate("schedulingEngineV1");` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\readinessReport.ts` | 61 | `"Keep schedulingEngineV1 false by default.",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\schedulingEngine\safetyAuditManifest.ts` | 15 | `"schedulingEngineV1: true",` |
| `schedulingEngineV1` | `C:\projects\DutySync\app\SchedulingProfileReviewScreen.tsx` | 186 | `const featureGate = getSchedulingFeatureGate("schedulingEngineV1");` |

## App.tsx Navigation Context Preview

### App.tsx around line 4

``tsx
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, I18nManager, Image, Linking, Platform, Text, TouchableOpacity, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
``

### App.tsx around line 5

``tsx
import { ActivityIndicator, I18nManager, Image, Linking, Platform, Text, TouchableOpacity, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
``

### App.tsx around line 6

``tsx
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider } from 'react-native-safe-area-context';
``

### App.tsx around line 65

``tsx
import RespiratoryEquipmentAdminScreen from './app/RespiratoryEquipmentAdminScreen';

const Stack = createStackNavigator();
const Tab   = createBottomTabNavigator();
function PolicyScreenWrapper({ navigation, route }: any) {
``

### App.tsx around line 66

``tsx

const Stack = createStackNavigator();
const Tab   = createBottomTabNavigator();
function PolicyScreenWrapper({ navigation, route }: any) {
  const user = route?.params?.user;
``

### App.tsx around line 175

``tsx
    >
      {tabs.map((tab) => (
        <Tab.Screen
          key={tab.name}
          name={tab.name}
``

### App.tsx around line 591

``tsx
    <StatusBar style="dark" translucent={false} backgroundColor={colors.cream} />
    <AppAlertProvider>
    <NavigationContainer>
      <Stack.Navigator
        initialRouteName={initialRouteName}
``

### App.tsx around line 602

``tsx
        }}
      >
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />
``

### App.tsx around line 603

``tsx
      >
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />
``

### App.tsx around line 604

``tsx
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
``

### App.tsx around line 605

``tsx
        <Stack.Screen name="ActivateAccount" component={ActivateAccountScreen} />
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="RequestAccess" component={RequestAccessScreen} />
``

### App.tsx around line 606

``tsx
        <Stack.Screen name="PolicyScreen" component={PolicyScreenWrapper} initialParams={initialNeedsPolicy ? { user: initialUser, requireAccept: true } : undefined} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="RequestAccess" component={RequestAccessScreen} />
        <Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />
``

### App.tsx around line 607

``tsx
        <Stack.Screen name="Onboarding" component={OnboardingScreen} initialParams={initialNeedsOnboarding ? {} : undefined} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="RequestAccess" component={RequestAccessScreen} />
        <Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />
        <Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} initialParams={initialNeedsPassword ? { user: initialUser } : undefined} />
``

### App.tsx around line 608

``tsx
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="RequestAccess" component={RequestAccessScreen} />
        <Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />
        <Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} initialParams={initialNeedsPassword ? { user: initialUser } : undefined} />

``

### App.tsx around line 609

``tsx
        <Stack.Screen name="RequestAccess" component={RequestAccessScreen} />
        <Stack.Screen name="OwnerPasswordReset" component={OwnerPasswordResetScreen} />
        <Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} initialParams={initialNeedsPassword ? { user: initialUser } : undefined} />

        <Stack.Screen name="MainTabs" component={MainTabs} initialParams={initialUser && !initialNeedsPolicy && initialRouteName === 'MainTabs' ? { user: initialUser, screen: 'HomeTab' } : undefined} />
``

### App.tsx around line 611

``tsx
        <Stack.Screen name="ForceChangePassword" component={ForceChangePasswordScreen} initialParams={initialNeedsPassword ? { user: initialUser } : undefined} />

        <Stack.Screen name="MainTabs" component={MainTabs} initialParams={initialUser && !initialNeedsPolicy && initialRouteName === 'MainTabs' ? { user: initialUser, screen: 'HomeTab' } : undefined} />
        <Stack.Screen name="Alerts" component={AlertsScreen} />
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
``

### App.tsx around line 612

``tsx

        <Stack.Screen name="MainTabs" component={MainTabs} initialParams={initialUser && !initialNeedsPolicy && initialRouteName === 'MainTabs' ? { user: initialUser, screen: 'HomeTab' } : undefined} />
        <Stack.Screen name="Alerts" component={AlertsScreen} />
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
``

### App.tsx around line 613

``tsx
        <Stack.Screen name="MainTabs" component={MainTabs} initialParams={initialUser && !initialNeedsPolicy && initialRouteName === 'MainTabs' ? { user: initialUser, screen: 'HomeTab' } : undefined} />
        <Stack.Screen name="Alerts" component={AlertsScreen} />
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
``

### App.tsx around line 614

``tsx
        <Stack.Screen name="Alerts" component={AlertsScreen} />
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
``

### App.tsx around line 615

``tsx
        <Stack.Screen name="NewRequest" component={NewRequestScreen} />
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
        <Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />
``

### App.tsx around line 616

``tsx
        <Stack.Screen name="RequestDetails" component={RequestDetailsScreen} />
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
        <Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />
        <Stack.Screen name="LoadStats" component={LoadStatsScreen} />
``

### App.tsx around line 617

``tsx
        <Stack.Screen name="EmployeeManagement" component={EmployeeManagementScreen} />
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
        <Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />
        <Stack.Screen name="LoadStats" component={LoadStatsScreen} />
        <Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />
``

### App.tsx around line 618

``tsx
        <Stack.Screen name="RequestSettings" component={RequestSettingsScreen} />
        <Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />
        <Stack.Screen name="LoadStats" component={LoadStatsScreen} />
        <Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />
        <Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />
``

### App.tsx around line 619

``tsx
        <Stack.Screen name="IdealSettings" component={IdealSettingsScreen} />
        <Stack.Screen name="LoadStats" component={LoadStatsScreen} />
        <Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />
        <Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />
        <Stack.Screen name="Reports" component={ReportsScreen} />
``

### App.tsx around line 620

``tsx
        <Stack.Screen name="LoadStats" component={LoadStatsScreen} />
        <Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />
        <Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="Calendar" component={CalendarScreen} />
``

### App.tsx around line 621

``tsx
        <Stack.Screen name="AccessRequests" component={AccessRequestsScreen} />
        <Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="Calendar" component={CalendarScreen} />
        <Stack.Screen name="ResourceTable" component={ResourceTableScreen} />
``

### App.tsx around line 622

``tsx
        <Stack.Screen name="OperationsPortal" component={OperationsPortalScreen} initialParams={initialDestination?.name === 'OperationsPortal' ? initialDestination.params : undefined} />
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="Calendar" component={CalendarScreen} />
        <Stack.Screen name="ResourceTable" component={ResourceTableScreen} />
        <Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />
``

### App.tsx around line 623

``tsx
        <Stack.Screen name="Reports" component={ReportsScreen} />
        <Stack.Screen name="Calendar" component={CalendarScreen} />
        <Stack.Screen name="ResourceTable" component={ResourceTableScreen} />
        <Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />
        <Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailScreen} />
``

### App.tsx around line 624

``tsx
        <Stack.Screen name="Calendar" component={CalendarScreen} />
        <Stack.Screen name="ResourceTable" component={ResourceTableScreen} />
        <Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />
        <Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailScreen} />
        <Stack.Screen name="Bookings" component={BookingsScreen} />
``

### App.tsx around line 625

``tsx
        <Stack.Screen name="ResourceTable" component={ResourceTableScreen} />
        <Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />
        <Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailScreen} />
        <Stack.Screen name="Bookings" component={BookingsScreen} />
        <Stack.Screen name="Events" component={EventsScreen} />
``

### App.tsx around line 626

``tsx
        <Stack.Screen name="HelpfulTools" component={HelpfulToolsScreen} />
        <Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailScreen} />
        <Stack.Screen name="Bookings" component={BookingsScreen} />
        <Stack.Screen name="Events" component={EventsScreen} />
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />
``

### App.tsx around line 627

``tsx
        <Stack.Screen name="ProfileGroupDetail" component={ProfileGroupDetailScreen} />
        <Stack.Screen name="Bookings" component={BookingsScreen} />
        <Stack.Screen name="Events" component={EventsScreen} />
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />
        <Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />
``

### App.tsx around line 628

``tsx
        <Stack.Screen name="Bookings" component={BookingsScreen} />
        <Stack.Screen name="Events" component={EventsScreen} />
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />
        <Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />
        <Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />
``

### App.tsx around line 629

``tsx
        <Stack.Screen name="Events" component={EventsScreen} />
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />
        <Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />
        <Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />
        <Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />
``

### App.tsx around line 630

``tsx
        <Stack.Screen name="Dashboard" component={OperationsDashboardScreen} />
        <Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />
        <Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />
        <Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />
        <Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />
``

### App.tsx around line 631

``tsx
        <Stack.Screen name="PersonnelFile" component={PersonnelFileScreen} />
        <Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />
        <Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />
        <Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />
        <Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />
``

### App.tsx around line 632

``tsx
        <Stack.Screen name="StaffScheduleLookup" component={StaffScheduleLookupScreen} />
        <Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />
        <Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />
        <Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />
        <Stack.Screen name="RespiratoryEquipment" component={RespiratoryEquipmentScreen} />
``

### App.tsx around line 633

``tsx
        <Stack.Screen name="StaffPersonnelFileLookupScreen" component={StaffPersonnelFileLookupScreen} />
        <Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />
        <Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />
        <Stack.Screen name="RespiratoryEquipment" component={RespiratoryEquipmentScreen} />
        <Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />
``

### App.tsx around line 634

``tsx
        <Stack.Screen name="StaffDirectory" component={StaffDirectoryScreen} />
        <Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />
        <Stack.Screen name="RespiratoryEquipment" component={RespiratoryEquipmentScreen} />
        <Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />

``

### App.tsx around line 635

``tsx
        <Stack.Screen name="OrienteeDirectory" component={OrienteeDirectoryScreen} />
        <Stack.Screen name="RespiratoryEquipment" component={RespiratoryEquipmentScreen} />
        <Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />

        <Stack.Screen name="SwapRequest" component={SwapRequestScreen} />
``

### App.tsx around line 637

``tsx
        <Stack.Screen name="RespiratoryEquipmentAdmin" component={RespiratoryEquipmentAdminScreen} />

        <Stack.Screen name="SwapRequest" component={SwapRequestScreen} />
        <Stack.Screen name="SwapInbox" component={SwapInboxScreen} />
        <Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />
``

### App.tsx around line 638

``tsx

        <Stack.Screen name="SwapRequest" component={SwapRequestScreen} />
        <Stack.Screen name="SwapInbox" component={SwapInboxScreen} />
        <Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />
      </Stack.Navigator>
``

### App.tsx around line 639

``tsx
        <Stack.Screen name="SwapRequest" component={SwapRequestScreen} />
        <Stack.Screen name="SwapInbox" component={SwapInboxScreen} />
        <Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
``

### App.tsx around line 641

``tsx
        <Stack.Screen name="SwapApprovals" component={SwapApprovalsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
    </AppAlertProvider>
    </SafeAreaProvider>
``


## Interpretation Notes

``text
1. This report only inspects the current navigation shape.
2. It does not register SchedulingProfileReviewScreen.
3. It does not expose SchedulingProfileReviewPreviewScreen.
4. Any future route must stay behind feature and role gates.
5. Feature flags must remain false by default.
``

## Recommended Next Sprint

``text
Sprint 9B - Hidden Route Wiring Plan Based On Inspection
``

Only proceed to actual route wiring if:

- npx tsc --noEmit passes
- Codex PASS/PASS WITH FIXES has been addressed
- Owner approves hidden route location
- The route remains gated and hidden
