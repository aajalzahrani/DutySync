# DutySync Navigation Back and Swipe Regression Report

## Release Context

- App/runtime: `1.28.84`
- Expo SDK: `54.0.36`
- React Native: `0.81.5`
- React: `19.1.0`
- Android target/compile SDK: `36`
- Audit branch: `fix/navigation-back-gestures-1.28.84`
- Baseline HEAD: `2ed476e1e9098debce61de445492d72f8a6229a0`
- Delivery decision: `OTA_ONLY`

No Firebase, Firestore, notification registration, OTA manager, native, dependency, version, runtime, build-number, or business-rule change is part of this correction.

## Proven Root Cause

The regression had four source-proven parts:

1. `index.tsx` did not import `react-native-gesture-handler` before the application entrypoint. The root was wrapped correctly, but the required side-effect initialization was absent.
2. `App.tsx` set `gestureEnabled: true` for the JavaScript Stack on every platform. That enabled a React Navigation card gesture on Android instead of leaving Android edge navigation to the system back contract.
3. The Stack globally uses `headerShown: false`. Ten reachable detail contexts had neither a native header nor an equivalent visible custom back control: Onboarding when opened from Profile, Ideal Settings, Load Stats, Reports, Helpful Tools, stack Bookings, stack Events, stack Dashboard, Personnel File, and the normal Staff Schedule Lookup state.
4. Existing custom back controls called `navigation.goBack()` without first checking history or defining a no-history destination. `RosterImport` was also the one React Native Modal without `onRequestClose`.

Before correction, 33 registered routes lacked a complete contract: 10 detail contexts had no visible back control and 23 routes relied on unchecked custom `goBack()` calls. All 33 now use the central contract directly or through a route wrapper.

No source evidence showed an Android `MainActivity` override, a global `BackHandler`, duplicate `NavigationContainer`, navigation-container remount, OTA overlay touch interception during ordinary navigation, or a native API 36 integration defect.

## Navigator Architecture

| Item | Result |
|---|---|
| Navigation containers | 1 |
| Root navigators | 1 JavaScript Stack (`@react-navigation/stack`) |
| Nested navigators | 1 Bottom Tab navigator |
| Native-stack navigators | 0 |
| Drawer navigators | 0 |
| Navigator modal routes | 0 |
| Registered Stack routes | 41 |
| Registered Tab routes | 6 |
| Total registered route names | 47 |
| React Native Modal surfaces | 20 |
| Global native header | Hidden |
| Full-screen back gesture | Not configured |
| Linking prop | Not configured |
| Notification routing | Root `navigationRef` through `NotificationResponseCoordinator` |

Installed navigation versions:

- `@react-navigation/native@6.1.18`
- `@react-navigation/stack@6.4.1`
- `@react-navigation/bottom-tabs@6.6.1`
- `react-native-gesture-handler@2.28.0`
- `react-native-reanimated@4.1.7`
- `react-native-screens@4.16.0`
- `react-native-worklets@0.5.1`

`GestureHandlerRootView` is correctly outermost around Safe Area, session/notification/alert providers, and the single `NavigationContainer`.

## Central Back Policy

`app/navigation/navigationBackCore.ts` contains the pure production contract:

- `buildStackGestureOptions()` enables edge gestures only on iOS.
- Actual `I18nManager.isRTL` chooses one native direction; both directions are never forced.
- Mandatory Policy acceptance and Force Change Password are not gesture-dismissible.
- `goBackOrFallback()` checks `navigation.canGoBack()`, pops exactly one route when history exists, and otherwise uses a declared fallback.
- `goBackOrFallback()` validates that the selected `goBack` or `navigate` action is callable before acquiring its per-navigation-object lock.
- A transition-scoped lock prevents rapid custom-back presses from issuing two pops.
- One idempotent cleanup function releases that lock from either `transitionEnd` or `blur` and unsubscribes both listeners exactly once. An unsubscribe exception cannot interrupt the remaining cleanup.
- A synchronous `goBack` or fallback `navigate` error is contained, returns `false`, and releases the lock immediately.
- A no-history fallback releases its lock after the synchronous navigation attempt because an ignored fallback may emit neither lifecycle event.
- When listener support is unavailable, the action still runs once and the helper releases the lock before invoking it, so a later valid action is not permanently suppressed.
- `createUnsavedChangesCoordinator()` gates every protected exit action through one confirmation.

`app/navigation/navigationBackPolicy.ts` binds that pure contract to React Native and provides `useUnsavedChangesGuard()`. The lock hardening adds no timer, interval, polling, AppState subscription, or global `BackHandler`.

## Complete Route Classification

The machine-readable, 47-row route matrix is `docs/navigation-route-back-matrix.csv`. Every row contains the component, parent navigator, entry paths, header contract, iOS/Android behavior, form guard, fallback, and status.

| Category | Count | Routes |
|---|---:|---|
| Root route | 2 | Login, MainTabs |
| Tab root | 6 | HomeTab, RequestsTab, BookingsTab, EventsTab, DashboardTab, Profile |
| Stack detail | 27 | ActivateAccount, Onboarding, ResetPassword, RequestAccess, OwnerPasswordReset, RequestDetails, EmployeeManagement, LoadStats, OperationsPortal, Reports, Calendar, ResourceTable, HelpfulTools, ProfileGroupDetail, Dashboard, PersonnelFile, StaffScheduleLookup, StaffPersonnelFileLookupScreen, StaffDirectory, OrienteeDirectory, RespiratoryEquipment, RespiratoryEquipmentAdmin, ScheduleBuilder, SchedulingMasterData, SchedulingEmployeeProfilesReadiness, SchedulingEmployeeProfileEditor, SchedulingOwnerWorkflow |
| Form with unsaved data | 4 | NewRequest, RequestSettings, IdealSettings, SwapRequest |
| Deep-link/notification entry | 6 | Alerts, AccessRequests, Bookings, Events, SwapInbox, SwapApprovals |
| Intentionally non-dismissible flow | 2 | PolicyScreen when acceptance is mandatory, ForceChangePassword |
| Navigator modal route | 0 | None |

The categories are exclusive in the CSV. There are 37 eligible non-root Stack routes when detail, form, and deep-link categories are combined.

## Route Reachability And Duplication

- Exact duplicate registered route names: none.
- Components registered in both Stack and Tabs:
  - `BookingsScreen`: `Bookings` and `BookingsTab`
  - `EventsScreen`: `Events` and `EventsTab`
  - `OperationsDashboardScreen`: `Dashboard` and `DashboardTab`
- These dual-use components show back only for the Stack route name.
- The five scheduling route names are registered, but all currently resolve to `MobileSchedulingUnavailableScreen`. Concrete historical scheduling screens are not production runtime destinations on mobile.
- `PrivacyPolicyScreen` is reached through `PolicyScreenWrapper`.
- `ProfileGroupDetailScreen` is reached through `ProfileGroupDetailWrapper`, which supplies its existing back calls with the central safe history contract while preserving the protected account-deletion screen file byte-for-byte.
- `MobileSchedulingUnavailableScreen` intentionally replaces itself with Dashboard for management roles or MainTabs/HomeTab otherwise.
- Auth acceptance/completion flows intentionally use reset/replace so credentials, mandatory policy, and password-change pages do not remain in history.
- No incorrect replace/reset use was found in the production route path.

## Header And Platform Behavior

### iOS

- Eligible Stack routes use the JavaScript Stack's edge-only gesture.
- `fullScreenGestureEnabled` is not enabled.
- Direction follows `I18nManager.isRTL`.
- Newly corrected custom headers use accessible 44-point-or-larger controls and the central history check; the protected Profile Group exception is listed below.
- Horizontal Calendar, weekly dashboard content, chips, and lists retain their normal gestures because no full-screen pan was added.

### Android

- React Navigation card gestures are disabled by the central platform policy.
- Header controls pop through the Stack.
- Physical back and Android system gesture-navigation back remain owned by React Navigation/Android.
- No custom horizontal pan, global `BackHandler`, native override, or duplicate back dispatcher was added.

## Modals And Sheets

All 20 production Modal opening tags have an explicit `onRequestClose`.

- `RosterImport` now delegates Android back to its existing `onClose`.
- Booking creation and new Event forms use the same discard confirmation for the close button and Android back.
- Dashboard, equipment, scanner, export, employee picker, and detail sheets retain their existing close-state callbacks.
- `AppAlert` retains explicit destructive-account-deletion handling.
- `UpdateOverlay` intentionally ignores dismissal while an update is actively being applied; it is outside the ordinary navigation tree and is not a general navigation overlay.

## Unsaved Forms

The four route-level unsaved forms use `beforeRemove` through the same production hook:

- `NewRequest`
- `SwapRequest`
- `RequestSettings`
- `IdealSettings`

Header back, iOS edge swipe, Android system back, and programmatic route removal all reach one confirmation. Staying dispatches nothing. Discarding dispatches the captured action once. Successful request/swap submission explicitly permits the intended completion navigation.

The internal Booking and Event modal forms also confirm before discarding entered data.

## Deep-Link And Notification Fallbacks

`NotificationResponseCoordinator` was not changed. It waits for the authenticated root and navigates through the existing root `navigationRef`, so normal notification opens retain stack history.

For no-history or future external-entry cases, Alerts, Access Requests, Bookings, Events, Swap Inbox, and Swap Approvals use `MainTabs` with `HomeTab` as their safe fallback. Login-support routes use Login. No fallback uses a guessed previous route name.

## Exceptions

1. Mandatory `PolicyScreen`: no gesture or back control until acceptance; required legal gate.
2. `ForceChangePassword`: no gesture or back control; required credential gate after a reset.
3. `RespiratoryEquipment`: iOS route swipe is available in its menu. Internal scan/edit modes consume one back action to return to the menu; the listener returns `false` at menu level and is removed on cleanup.
4. Five mobile scheduling routes: immediately redirect to a supported destination and do not render a misleading back control.
5. Tab roots: intentionally no header back.
6. `UpdateOverlay`: intentionally non-dismissible only while the update workflow owns the screen.
7. Calendar and dashboard horizontal content: edge-only iOS back; no full-screen gesture.
8. Operations Portal: root destination on management web login, but a normal detail route when opened from mobile Profile.
9. `ProfileGroupDetailScreen`: its protected account-deletion source file remains byte-for-byte unchanged so the existing release hash guard continues to pass. The route wrapper makes its existing back action history-safe; its pre-existing icon control does not gain an explicit accessibility label in this task.

## Files Changed

Core/navigation:

- `index.tsx`
- `App.tsx`
- `app/navigation/navigationBackCore.ts`
- `app/navigation/navigationBackPolicy.ts`
- `app/DutySyncUI.tsx`

Route/header/form corrections:

- `app/AccessRequestsScreen.tsx`
- `app/ActivateAccountScreen.tsx`
- `app/AlertsScreen.tsx`
- `app/BookingsScreen.tsx`
- `app/CalendarScreen.tsx`
- `app/EmployeeManagementScreen.tsx`
- `app/EventsScreen.tsx`
- `app/HelpfulToolsScreen.tsx`
- `app/IdealSettingsScreen.tsx`
- `app/LoadStatsScreen.tsx`
- `app/NewRequestScreen.tsx`
- `app/OperationsDashboardScreen.tsx`
- `app/OperationsPortalScreen.tsx`
- `app/OrienteeDirectoryScreen.tsx`
- `app/OwnerPasswordResetScreen.tsx`
- `app/PersonnelFileScreen.tsx`
- `app/PrivacyPolicyScreen.tsx`
- `app/ReportsScreen.tsx`
- `app/RequestAccessScreen.tsx`
- `app/RequestDetailsScreen.tsx`
- `app/RequestSettingsScreen.tsx`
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
- `app/components/RosterImport.tsx`

Audit artifacts:

- `scripts/navigation-back-gesture-smoke.ts`
- `docs/navigation-route-back-matrix.csv`
- `docs/navigation-back-gesture-regression-report.md`

## Automated Validation

The focused smoke executes 51 checks against production helpers and production source boundaries. It verifies operation counts plus `transitionEnd`/`blur` subscription and unsubscribe counts using the real `goBackOrFallback()` helper. Final command results are recorded after the complete validation pass.

| Command | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npx tsx scripts/navigation-back-gesture-smoke.ts` | PASS, 51 checks |
| `npx expo-doctor` | PASS, 18/18 |
| `npx tsx scripts/ota-update-manager-smoke.ts` | PASS, 37/37 |
| `npx tsx scripts/notification-device-registration-smoke.ts` | PASS, 41/41 |
| `node scripts/notification-reliability-smoke.js` | 18 functional checks PASS; expected worktree allowlist guard rejected the intentional navigation files |
| `npx tsx scripts/firestore-read-amplification-smoke.ts` | PASS, 50/50 |
| `npx tsx scripts/home-next-duty-smoke.ts` | PASS, 23/23 |
| `npx tsx scripts/apple-account-deletion-smoke.ts` | PASS, 23/23 |
| `npx tsx scripts/dashboard-context-smoke.ts` | PASS, 26/26 |
| `npx tsx scripts/dashboard-supervisors-card-smoke.ts` | PASS, 17/17 |
| `npx tsx scripts/scheduling-smoke-check.js` | PASS, 113 registered smoke tests |
| `node scripts/notification-swap-reliability-smoke.js` | PASS, 30/30 |
| `git diff --check` | PASS; line-ending conversion notices only |

The notification reliability command is designed for its own narrow correction and fails when any tracked file outside that task's allowlist is modified. Its functional notification assertions passed before that guard. The guard was not weakened or edited.

## Manual Device Checklist

Manual device tests were not performed during this source-only task.

Android:

- Android 13+ three-button navigation: header back, hardware back, modal close, dirty-form confirm, notification route, root behavior.
- Android 13+ gesture navigation: header back, left/right system edge action as configured by Android, horizontal Calendar/dashboard interaction.
- Android 16/API 36 gesture navigation: repeat all representative flows and verify no double pop.

iOS:

- iPhone: custom header back, native edge swipe, modal close/drag where supported, dirty-form confirmation, deep-link/notification fallback, horizontal content.
- iPad: repeat representative split/full-screen presentation and modal checks.
- RTL device/layout: verify the single native gesture direction follows the active layout direction.

Representative flows:

- Login -> Activate/Reset/Request Access -> back.
- Home -> Calendar/Personnel File/Load Stats/Equipment -> back.
- Requests -> New Request/Swap Request -> cancel and discard paths.
- Profile -> every profile group and management detail.
- Notification -> Alerts/Booking/Event/Swap -> history and fallback.
- Tab switching -> no misleading back control and no lost tab state.
- Booking/Event/Roster/Export/Equipment modals -> Android back dismisses once.

## OTA / Build Decision

`OTA_ONLY`

The correction changes JavaScript/TypeScript and documentation only. It does not change dependencies, native source, native configuration, app identifiers, app/runtime version, or build numbers. Runtime `1.28.84` remains compatible.

Future command after manual approval, not run in this task:

```powershell
npx eas-cli update `
  --channel production `
  --platform all `
  --message "Restore navigation back and swipe gestures"
```

## Rollout And Rollback

Rollout:

1. Complete the real-device matrix on the `1.28.84` store build.
2. Review the final diff and protected worktree state.
3. Publish one production OTA only after approval.
4. Monitor navigation-related support reports; no Firebase metric is required.

Rollback:

- Roll back the Expo update to the previous `1.28.84` update group.
- No Firestore, Function, migration, native, or data rollback is required.

## Remaining Risks

- Automated tests cannot prove OEM-specific Android edge behavior or the tactile iOS interactive transition; real-device validation remains mandatory.
- The app uses the JavaScript Stack rather than native-stack, so the iOS gesture is React Navigation's supported edge card gesture, not a native-stack migration.
- Historical scheduling screen files retain their own old controls but are not the components registered for the five production mobile scheduling routes.
- The pre-existing untracked audit files remain in the worktree and were not modified.
