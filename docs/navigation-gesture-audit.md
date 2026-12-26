# Navigation Gesture Audit

## Scope

This audit covers the single Root Stack and Bottom Tabs registered in `App.tsx`. It classifies every registered route name. Native iOS child routes use the shared edge-swipe policy. Android child routes rely on the React Navigation stack and do not add a global BackHandler or custom full-screen pan. Demo uses the same `MainTabs`, screen registrations, and back policy as the production Line Manager path; there are no Demo-only routes.

Static source and contract tests confirm registration, options, cleanup, and fallback behavior. They do not replace a physical iOS edge-swipe or Android predictive-Back test.

## Root Exceptions

The legitimate roots are `Login`, `MainTabs`, `HomeTab`, `RequestsTab`, `BookingsTab`, `EventsTab`, `DashboardTab`, and `Profile`. They have no previous stack route when opened as roots, so no edge-swipe is expected. `PolicyScreen` when acceptance is required and `ForceChangePassword` are documented non-dismissible business flows.

## Route Matrix

| Route | Screen / boundary | Navigator | Class | Production | Demo | iOS gesture | Android Back | Unsaved form | Result / exception |
|---|---|---|---|---|---|---|---|---|---|
| Login | LoginScreen | Root Stack | Root | Yes | Demo entry only | N/A | Root behavior | No | Approved root |
| ActivateAccount | ActivateAccountScreen | Root Stack | Child | Yes | No | Enabled | Stack pop | No | Approved |
| PolicyScreen | `PolicyScreenWrapper` / `PrivacyPolicyScreen` | Root Stack | Conditional flow | Yes | Same component | Enabled unless acceptance required | Stack or required flow | No | Required acceptance is documented |
| Onboarding | `OnboardingScreen` | Root Stack | Child | Yes | Same component | Enabled with history | Stack pop | No | Approved |
| ResetPassword | ResetPasswordScreen | Root Stack | Child | Yes | No | Enabled | Stack pop | No | Approved |
| RequestAccess | RequestAccessScreen | Root Stack | Child | Yes | No | Enabled | Stack pop | No | Approved |
| OwnerPasswordReset | OwnerPasswordResetScreen | Root Stack | Child | Yes | No | Enabled | Stack pop | No | Approved |
| ForceChangePassword | ForceChangePasswordScreen | Root Stack | Required flow | Yes | No | Disabled | Completion reset | No | Documented credential exception |
| MainTabs | MainTabs | Root Stack | Root | Yes | Yes | N/A | Root behavior | No | Approved root |
| Alerts | `AlertsScreen` | Root Stack | Child / deep link | Yes | Same component, local notifications | Enabled | Stack pop | No | Approved |
| NewRequest | `NewRequestScreen` | Root Stack | Guarded form | Yes | Same component, local mutation | Enabled | beforeRemove | Yes | Approved |
| RequestDetails | `RequestDetailsScreen` | Root Stack | Child / deep link | Yes | Same component, local requests | Enabled | Stack pop | No | Approved |
| EmployeeManagement | `EmployeeManagementScreen` | Root Stack | Child | Yes | Same role gate | Enabled | Stack pop | No | Approved |
| RequestSettings | `RequestSettingsScreen` | Root Stack | Guarded form | Yes | Same role gate | Enabled | beforeRemove | Yes | Approved |
| IdealSettings | `IdealSettingsScreen` | Root Stack | Guarded form | Yes | Same role gate | Enabled | beforeRemove | Yes | Approved |
| LoadStats | `LoadStatsScreen` | Root Stack | Child | Yes | Same role gate | Enabled | Stack pop | No | Approved |
| AccessRequests | `AccessRequestsScreen` | Root Stack | Child / deep link | Yes | Same role gate | Enabled | Stack pop | No | Approved |
| AppControl | `AppControlScreen` | Root Stack | Child | Owner only | Not exposed as a Demo action | Enabled | Stack pop | No | Approved owner-only entry |
| OperationsPortal | `OperationsPortalScreen` | Root Stack | Child | Yes | Same role gate | Enabled on native | Stack pop | No | Approved |
| Reports | `ReportsScreen` | Root Stack | Child | Yes | Same role gate | Enabled | Stack pop | No | Approved |
| Calendar | `CalendarScreen` | Root Stack | Child | Yes | Same component, Demo roster source | Enabled edge-only | Stack pop | No | Horizontal content preserved |
| ResourceTable | `ResourceTableScreen` | Root Stack | Child | Yes | Same component, local data/actions | Enabled edge-only | Stack pop | No | External links blocked in Demo |
| HelpfulTools | `HelpfulToolsScreen` | Root Stack | Child | Yes | Same component | Enabled | Stack pop | No | Approved |
| ProfileGroupDetail | `ProfileGroupDetailWrapper` / `ProfileGroupDetailScreen` | Root Stack | Child | Yes | Same component and role gate | Enabled | Stack pop | No | Approved |
| TimeBalance | `TimeBalanceScreen` | Root Stack | Child / deep link | Yes | Same component | Enabled | Stack pop | No | Approved safe fallback |
| Bookings | `BookingsScreen` | Root Stack | Child / deep link | Yes | Same component, local bookings | Enabled | Stack pop | No | Approved |
| Events | `EventsScreen` | Root Stack | Child / deep link | Yes | Same component, local Events | Enabled | Stack pop | No | Approved |
| IosEventDetails | `IosEventDetailsScreen` | Root Stack | Child | Yes | Full-screen iOS Event details | Enabled | Stack pop | No | Approved |
| Dashboard | `OperationsDashboardScreen` | Root Stack | Child | Yes | Same component, local bundle | Enabled edge-only | Stack pop | No | Horizontal content preserved |
| PersonnelFile | `PersonnelFileScreen` | Root Stack | Child | Yes | Same component | Enabled | Stack pop | No | Approved |
| StaffScheduleLookup | `StaffScheduleLookupScreen` | Root Stack | Child | Yes | Same component, Demo roster source | Enabled | Stack pop | No | Approved |
| StaffPersonnelFileLookupScreen | `StaffPersonnelFileLookupScreen` | Root Stack | Child | Yes | Same component, fictional employees | Enabled | Stack pop | No | Approved |
| StaffDirectory | `StaffDirectoryScreen` | Root Stack | Child | Yes | Same component, isolated repository | Enabled | Stack pop | No | Production query cannot run in Demo |
| OrienteeDirectory | `OrienteeDirectoryScreen` | Root Stack | Child | Yes | Same component, local records | Enabled | Stack pop | No | Approved |
| RespiratoryEquipment | `RespiratoryEquipmentScreen` | Root Stack | Child / internal modes | Yes | Same role gate | Enabled in menu | Internal mode then stack pop | No | Documented internal-mode exception |
| RespiratoryEquipmentAdmin | `RespiratoryEquipmentAdminScreen` | Root Stack | Child | Yes | Same role gate | Enabled | Stack pop | No | Approved |
| EducationalActivities | `EducationalActivitiesScreen` | Root Stack | Child | Yes | Same component, local repository | Enabled | Stack pop | No | Approved |
| EducationalActivityDetails | `EducationalActivityDetailsScreen` | Root Stack | Child / deep link | Yes | Same component, local booking/details | Enabled | Stack pop | No | Approved |
| EducationalActivityManagement | `EducationalActivityManagementScreen` | Root Stack | Child | Yes | Same component and speaker scope | Enabled | Stack pop | No | Approved |
| EducationalActivityEditor | `EducationalActivityEditorScreen` | Root Stack | Guarded form | Yes | Same component, local draft/edit | Enabled | beforeRemove | Yes | Approved |
| EducationalActivityManagementDetails | `EducationalActivityManagementDetailsScreen` | Root Stack | Child | Yes | Same component, local session actions | Enabled | Stack pop | No | Approved |
| EducationalActivityQrScanner | `EducationalActivityQrScannerScreen` | Root Stack | Camera child | Yes | Same component, local validation | Enabled | Stack pop / Cancel | No | Success cannot reopen live camera |
| EducationalActivityQrDisplay | `EducationalActivityQrDisplayScreen` | Root Stack | Child | Yes | Same component, local token | Enabled | Stack pop | No | Approved |
| ScheduleBuilder | `MobileSchedulingUnavailableScreen` | Root Stack | Child | Mobile redirect | Same redirect | Enabled | Stack pop / redirect | No | No Demo persistence |
| SchedulingMasterData | `MobileSchedulingUnavailableScreen` | Root Stack | Child | Mobile redirect | Same redirect | Enabled | Stack pop / redirect | No | No Demo persistence |
| SchedulingEmployeeProfilesReadiness | `MobileSchedulingUnavailableScreen` | Root Stack | Child | Mobile redirect | Same redirect | Enabled | Stack pop / redirect | No | No Demo persistence |
| SchedulingEmployeeProfileEditor | `MobileSchedulingUnavailableScreen` | Root Stack | Child | Mobile redirect | Same redirect | Enabled | Stack pop / redirect | No | No Demo persistence |
| SchedulingOwnerWorkflow | `MobileSchedulingUnavailableScreen` | Root Stack | Child | Mobile redirect | Same redirect | Enabled | Stack pop / redirect | No | No Demo persistence |
| SwapRequest | `SwapRequestScreen` | Root Stack | Guarded form | Yes | Same component, local Shift Swap | Enabled | beforeRemove | Yes | Approved |
| SwapInbox | `SwapInboxScreen` | Root Stack | Child / deep link | Yes | Same component, local Shift Swap | Enabled | Stack pop | No | Approved |
| SwapApprovals | `SwapApprovalsScreen` | Root Stack | Child / deep link | Yes | Same component, local Shift Swap | Enabled | Stack pop | No | Approved |
| TraineeAttendance | `TraineeAttendanceScreen` | Root Stack | Child | Yes | Read-only in employee View As | Enabled | Stack pop / Home fallback | No | Approved |
| TraineeAttendanceQrDisplay | `TraineeAttendanceQrDisplayScreen` | Root Stack | Child | Yes | Not exposed during View As mutation guard | Enabled | Stack pop / Attendance fallback | No | Approved |
| TraineeAttendanceQrScanner | `TraineeAttendanceQrScannerScreen` | Root Stack | Camera child | Yes | Not exposed during View As mutation guard | Enabled | Stack pop / Attendance fallback | No | Approved |
| EducatorHub | `EducatorHubScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| EducatorAttendanceControl | `EducatorHubScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop / EducatorHub fallback | No | Approved |
| EducatorTraineeEvents | `EducatorHubScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop / EducatorHub fallback | No | Approved |
| EducatorSpotCheckCenter | `EducatorHubScreen` | Root Stack | Child | Yes | Not exposed in Showcase; employee View As keeps Progress hidden | Enabled | Stack pop / EducatorHub fallback | No | Approved |
| EducatorTraineeProfile | `EducatorTraineeProfileScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| EducatorSpotCheck | `EducatorSpotCheckScreen` | Root Stack | Guarded form | Yes | Not exposed in Showcase/View As | Enabled | beforeRemove | Yes | Approved |
| EducatorSpotCheckDetails | `EducatorSpotCheckDetailsScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| EducatorEvaluationCenter | `EducatorEvaluationCenterScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| EducatorSummative | `EducatorSummativeScreen` | Root Stack | Guarded form | Yes | Not exposed in Showcase/View As | Enabled | beforeRemove | Yes | Approved |
| EducatorEvaluationDetails | `EducatorEvaluationDetailsScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| EducatorTrainingDashboard | `EducatorTrainingDashboardScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| MyEvaluations | `MyEvaluationsScreen` | Root Stack | Child | Yes | Not exposed in Showcase/View As | Enabled | Stack pop | No | Approved |
| MyEvaluationDetails | `MyEvaluationDetailsScreen` | Root Stack | Guarded form | Yes | Not exposed in Showcase/View As | Enabled | beforeRemove | Yes | Approved |
| DailyClinicalProgress | `DailyClinicalProgressScreen` | Root Stack | Wizard / review detail | Yes | Read-only in employee View As | Enabled | Stack pop / Home fallback | No | Approved |
| PortalNotFound | `PortalNotFoundScreen` | Root Stack | Deep-link fallback | Browser portal fallback | Same component | Enabled | Stack pop or replace with Operations Portal | No | Approved portal fallback |
| HomeTab | `HomeScreen` | Bottom Tabs | Root | Yes | Same component | N/A | Tab root | No | Approved root |
| RequestsTab | `RequestsScreen` | Bottom Tabs | Root | Yes | Same component | N/A | Tab root | No | Approved root |
| BookingsTab | `BookingsScreen` | Bottom Tabs | Root | Yes | Same role gate and component | N/A | Tab root | No | Approved root |
| EventsTab | `EventsScreen` | Bottom Tabs | Root | Yes | Same role gate and component | N/A | Tab root | No | Approved root |
| DashboardTab | `OperationsDashboardScreen` | Bottom Tabs | Root | Yes | Same role gate and component | N/A | Tab root | No | Approved root |
| Profile | `ProfileScreen` | Bottom Tabs | Root | Yes | Same component | N/A | Tab root | No | Approved root |

## Educator Hub Android no-history fallback

- Educator Hub child routes keep normal React Navigation stack pop when history exists.
- On Android only, an Education/Educator Hub screen with no stack history consumes hardware Back and resets the root stack to its approved parent fallback instead of allowing the Activity/app to close or leaving the child underneath the fallback.
- The fallback listener is focus-scoped, removed on blur/unmount, and does not override guarded `beforeRemove` form exits.
- iOS edge swipe remains owned by the root stack gesture contract; no full-screen pan or custom iOS gesture is introduced.
- Approved parent fallbacks are: Spot Center/Profile -> Educator Hub; Spot Details -> Trainee Profile; Summative form/details/dashboard -> Evaluation Center; My Evaluation Details -> My Evaluations.

## Modal And Form Contracts

- Every production React Native `Modal` retains an explicit `onRequestClose`.
- Demo uses standard stack children and `Alert`; it adds no custom BackHandler.
- `NewRequest`, `RequestSettings`, `IdealSettings`, `SwapRequest`, `EducationalActivityEditor`, `EducatorSummative`, and `MyEvaluationDetails` use the shared unsaved-changes coordinator.
- Horizontal Calendar and Dashboard content retain edge-only iOS navigation behavior.
- Scanner success returns to the booking route and does not leave a live Demo or production camera active.

## Automated Result

`navigation-back-gesture-smoke.ts` and `navigation-route-coverage-smoke.ts` validate registration, route-matrix parity, root exceptions, shared edge-swipe options, Android stack behavior, modal dismissal, unsaved-form handling, Demo route coverage, and absence of custom full-screen pan handlers.

Physical iOS edge-swipe, Android predictive Back, and nested gesture interaction remain device acceptance checks.
