# DutySync Cross-Device Responsive UI Audit

## Scope And Baseline

- Starting Git HEAD: `7195ac6df3487a6b736ef3941fddb36823a9b754`
- Audit date: 2026-08-10
- Safety backup: `C:\Users\abdul\.codex\backups\DutySync\ui-responsive-20260810-111253`
- Source screen files audited: 58 of 58
- Required phone widths: 320, 340, 360, 375, 390, 393, 402, 414, 430, 440
- Additional boundary widths: 330, 350, 370, 380, 400, 420
- Font scales: 1.0, 1.15, 1.30

The audit is source-structural and automated. No physical iOS or Android device was available in this environment, so native visual sign-off remains a release QA step.

## Screen Inventory

Production runtime or embedded screens audited:

- `app/AccessRequestsScreen.tsx`
- `app/ActivateAccountScreen.tsx`
- `app/AlertsScreen.tsx`
- `app/appControl/AppControlScreen.tsx`
- `app/BookingsScreen.tsx`
- `app/CalendarScreen.tsx`
- `app/EducationalActivitiesScreen.tsx`
- `app/EducationalActivityDetailsScreen.tsx`
- `app/EducationalActivityEditorScreen.tsx`
- `app/EducationalActivityManagementDetailsScreen.tsx`
- `app/EducationalActivityManagementScreen.tsx`
- `app/EducationalActivityQrDisplayScreen.tsx`
- `app/EducationalActivityQrScannerScreen.tsx`
- `app/EmployeeManagementScreen.tsx`
- `app/events/components/IosEventDetailsScreen.tsx`
- `app/EventsScreen.tsx`
- `app/ForceChangePasswordScreen.tsx`
- `app/HelpfulToolsScreen.tsx`
- `app/HomeScreen.tsx`
- `app/IdealSettingsScreen.tsx`
- `app/LoadStatsScreen.tsx`
- `app/LoginScreen.tsx`
- `app/MobileSchedulingUnavailableScreen.tsx`
- `app/NewRequestScreen.tsx`
- `app/OperationsDashboardScreen.tsx`
- `app/OperationsPortalScreen.tsx`
- `app/OrienteeDirectoryScreen.tsx`
- `app/OwnerPasswordResetScreen.tsx`
- `app/PersonnelFileScreen.tsx`
- `app/portal/PortalNotFoundScreen.tsx`
- `app/PrivacyPolicyScreen.tsx`
- `app/ProfileGroupDetailScreen.tsx`
- `app/ProfileScreen.tsx`
- `app/ReportsScreen.tsx`
- `app/RequestAccessScreen.tsx`
- `app/RequestDetailsScreen.tsx`
- `app/RequestSettingsScreen.tsx`
- `app/RequestsScreen.tsx`
- `app/ResetPasswordScreen.tsx`
- `app/ResourceTableScreen.tsx`
- `app/RespiratoryEquipmentAdminScreen.tsx`
- `app/RespiratoryEquipmentScreen.tsx`
- `app/StaffDirectoryScreen.tsx`
- `app/StaffPersonnelFileLookupScreen.tsx`
- `app/StaffScheduleLookupScreen.tsx`
- `app/SwapApprovalsScreen.tsx`
- `app/SwapInboxScreen.tsx`
- `app/SwapRequestScreen.tsx`

Historical or currently unreachable scheduling screens audited structurally:

- `app/ScheduleBuilderScreen.tsx`
- `app/SchedulingEmployeeProfileEditorScreen.tsx`
- `app/SchedulingEmployeeProfilesReadinessScreen.tsx`
- `app/SchedulingEngineWorkbenchScreen.tsx`
- `app/SchedulingMasterDataScreen.tsx`
- `app/SchedulingOwnerWorkflowScreen.tsx`
- `app/SchedulingProfileReviewPreviewScreen.tsx`
- `app/SchedulingProfileReviewScreen.tsx`
- `app/SchedulingRunPreviewScreen.tsx`
- `app/VacationApprovalsScreen.tsx`

The mobile scheduling route names currently resolve to `MobileSchedulingUnavailableScreen`; `SchedulingRunPreviewScreen` has no production import or route registration.

## Findings And Corrections

| Area | Confirmed issue | Correction |
| --- | --- | --- |
| Home | Percentage grids left odd role-dependent cards at half width and used a width-only breakpoint. | Container-measured adaptive grids now balance each final row and react to font scale. |
| Profile / Pulse | Three Event Report KPIs could become unreadably narrow; six waterfall drivers compressed Planned/Actual labels. | KPI columns now use minimum readable widths. Compact waterfall layout separates endpoints and wraps driver blocks. |
| Dashboard | Coverage, clinic, education, and request cards relied on rigid percentage columns. | Those grids now derive columns from measured container width and content minimums. |
| Other grids | Event types, Load Stats inputs, access roles, personnel KPIs, staff schedule KPIs, and View As roles used fixed percentages. | Each migrated to the same small adaptive-grid primitive. |
| Bottom tabs | Absolute tab bar used fixed platform offsets while each tab screen guessed a different bottom padding. | Safe-area-aware tab geometry and one shared content-clearance calculation now serve all five tab screens. |
| Global banner | Offline state did not account for the physical top inset. | Top padding now includes the live safe-area inset. |
| Onboarding | Fixed top/bottom padding could collide with cutouts or the Home Indicator and content could exceed a compact viewport. | Safe-area wrapper and vertical scrolling added without changing content. |
| Alerts | Long custom alerts had no safe-area or bounded scrolling contract. | `AppAlert` is safe-area constrained, height bounded, and scrollable. |
| Forms | Several dense forms depended only on generic scroll behavior. | Shared keyboard-aware ScrollView properties preserve taps, interactive dismissal, and iOS keyboard insets. |
| Scheduling redirect | Registered transition screen lacked safe-area handling. | Redirect placeholder now uses top and bottom safe-area edges. |

## Shared Components Audited

- `App.tsx` provider shell, root navigator, onboarding, offline banner, floating tabs
- `app/DutySyncUI.tsx` shared screen spacing, headers, cards, rows, and action labels
- `app/AppAlert.tsx`
- `app/components/AdaptiveGrid.tsx`
- `app/components/EmployeeSearchPicker.tsx`
- `app/viewAs/ViewAsBanner.tsx`
- `app/viewAs/ViewAsSheet.tsx`
- Educational Activity shared styles and picker/modal surfaces
- Dashboard, Requests, Bookings, Events, equipment, and scheduling modal surfaces

## Files Changed By This Task

- `App.tsx`
- `app/AppAlert.tsx`
- `app/BookingsScreen.tsx`
- `app/DutySyncUI.tsx`
- `app/EducationalActivityEditorScreen.tsx`
- `app/EventsScreen.tsx`
- `app/HomeScreen.tsx`
- `app/IdealSettingsScreen.tsx`
- `app/LoadStatsScreen.tsx`
- `app/MobileSchedulingUnavailableScreen.tsx`
- `app/OperationsDashboardScreen.tsx`
- `app/ProfileScreen.tsx`
- `app/RequestAccessScreen.tsx`
- `app/RequestsScreen.tsx`
- `app/ScheduleBuilderScreen.tsx`
- `app/SchedulingEmployeeProfileEditorScreen.tsx`
- `app/SchedulingEmployeeProfilesReadinessScreen.tsx`
- `app/SchedulingOwnerWorkflowScreen.tsx`
- `app/StaffPersonnelFileLookupScreen.tsx`
- `app/StaffScheduleLookupScreen.tsx`
- `app/appControl/AppControlScreen.tsx`
- `app/components/AdaptiveGrid.tsx`
- `app/layout/keyboardAwareScroll.ts`
- `app/layout/responsiveLayout.ts`
- `app/operationsPulse/OperationsPulseContent.tsx`
- `app/viewAs/ViewAsSheet.tsx`
- `scripts/cross-device-responsive-layout-smoke.ts`
- `docs/cross-device-responsive-ui-report.md`

## Safety Boundaries

- Business calculations changed: no
- Firebase reads, writes, listeners, queries, rules, indexes, or Functions changed: no
- Authentication, permissions, roles, navigation destinations, scheduling, requests, bookings, Events, or operational-date semantics changed: no
- Native dependencies or configuration changed: no
- Runtime version changed: no
- New package installed: no

## Validation

- Responsive matrix smoke: pass, 9 assertions across required and boundary widths at all three font scales
- TypeScript: pass
- Expo Doctor: pass, 18/18
- Expo web production bundle: pass, exported outside the repository
- Dashboard context: pass, 26/26
- Dashboard coverage selectors: pass, 41/41 with 134 parity comparisons and zero mismatches
- Dashboard supervisors: pass, 17/17
- Home Next Duty: pass, 27/27
- Operations Pulse: pass
- Load Stats dashboard freshness: pass, 16/16
- Requests workspace: pass, 57 assertions
- Bookings production regression: pass
- Events premium UI: pass
- Educational Activities production regression: pass, 95 assertions
- Equipment: pass, 45 cases
- View As: pass, 422 assertions
- App Control runtime: pass, 27 assertions
- App loading architecture: pass, 42 assertions
- Navigation route coverage: pass, 231 assertions across 57 routes
- Portal premium design: pass, 9/9
- Operational portal: pass, 28 assertions
- `git diff --check`: pass; line-ending warnings only
- Existing iOS inventory smoke: blocked by stale audit CSVs missing hundreds of already-present Alert/modal discoveries
- Existing navigation gesture smoke: first seven contracts pass, then its fixed Events modal count expects 4 while current production source has 5
- Existing Firestore amplification and notification reliability smokes: blocked by a stale source assertion expecting `employeeId`; current notification provider uses `notificationEmployeeId`
- Native visual QA: required on representative iOS and Android devices after OTA publication

## OTA Assessment

OTA safe: yes. All changes are TypeScript, React Native component composition, styles, tests, and documentation. The current Expo runtime remains `1.28.84`; no native binary change is required.

Production publication command, to be run only after approval:

```powershell
Set-Location -LiteralPath 'C:\projects\DutySync'
eas update --channel production --environment production --platform all --message "Cross-device responsive UI compatibility and iOS layout fixes"
```

Rollback uses the EAS dashboard to republish the previous compatible update group to the `production` channel. Keep the previous group ID available during device QA.
