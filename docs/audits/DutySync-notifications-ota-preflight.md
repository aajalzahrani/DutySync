# DutySync Notifications OTA Preflight

## Release Baseline

- Repository: `C:\projects\DutySync`
- Branch: `master`
- Commit: `2419367089fd6d21e2dbb82b433c20c1f649cef1`
- Initial working tree: clean
- External backup: `C:\projects\DutySync_backup_before_notifications_ota_20260714_074127`
- Firebase project: `staff-request-app`
- EAS channel and branch: `production` -> `production`
- App version: `1.28.81`
- Android versionCode: `131`
- iOS buildNumber: `131`
- Runtime policy: `appVersion`
- Runtime value: `1.28.81`

## Push Token Creation

- `app/usePushNotifications.ts` / `registerForPushNotifications`: checks Expo permission and calls `Notifications.getExpoPushTokenAsync` with the existing EAS project ID.
- `app/shiftReminder.ts` requests notification permission only for the disabled local reminder path. It does not create an Expo push token.

## Push Token Persistence

- `app/usePushNotifications.ts` writes one legacy token to `employees/{employeeDocId}.pushToken` and `pushTokenUpdatedAt`.
- `app/ProfileGroupDetailScreen.tsx` writes the account-level `notificationsEnabled` compatibility preference and invokes token registration when re-enabled.
- No current code writes per-installation device records.

## Logout and Account Removal

- `app/ProfileScreen.tsx` clears `currentUser`, calls Firebase Auth `signOut`, and resets navigation.
- `app/OperationsPortalScreen.tsx` performs the same sequence for web management.
- `app/LoginScreen.tsx` calls `signOut` after failed or blocked post-auth verification.
- `functions/index.js` / `deleteEmployeeAccount` deletes Auth state and employee data but does not currently disable device registrations.
- Employee access can also be blocked through `isActive`, `accessApproved`, and `manuallyDisabled`; no current device cleanup hook exists for those transitions.

## Notification Document Creators

Server creators in `functions/index.js`:

- `submitAccessRequest`: creates access-request notifications.
- `reviewAccessRequest`: creates decision notifications.
- `sendBroadcastNotification`: creates broadcast notifications.
- schedule-sync failure helpers create hidden operational records.
- `syncEventNotificationsOnWrite` and its helpers create shift-event notifications.
- `notifyOrienteeTrainerAssignmentChanged` creates trainer-change notifications.
- `dailyOrienteeEducationMatchingReminder` creates daily Education review notifications.

Client creators:

- `app/RequestsScreen.tsx`: request decision notification.
- `app/BookingsScreen.tsx`: booking create, cancellation, confirmation, and resend notifications.
- `app/SwapRequestScreen.tsx`: initial swap notification.
- `app/SwapInboxScreen.tsx`: accepted-swap escalation notification.
- `app/SwapApprovalsScreen.tsx`: final swap workflow uses notification-related actions during the approval path.
- `app/OperationsPortalScreen.tsx`: request, booking, and swap notifications in portal workflows.

## Push Delivery

- Production delivery is `functions/index.js` / `sendPushOnNotificationCreated`, a Firestore create trigger on `notifications/{id}`.
- It currently resolves one employee record and one legacy `pushToken`/`expoPushToken` value.
- `app/usePushNotifications.ts` / `sendPushNotificationToEmployee` is intentionally a no-op.
- `app/sendPush.ts` contains direct Expo HTTP helpers but has no static or dynamic runtime import.

## Notification Response Handling

- `app/usePushNotifications.ts` / `useNotificationListener` installs the only response listener through `Notifications.addNotificationResponseReceivedListener`.
- It is mounted inside `MainTabs`, ignores orientee/trainee sessions, keeps dedupe only in memory, and routes every response to `Alerts` using route user data.
- No production source currently calls `Notifications.getLastNotificationResponseAsync`; cold-start responses are therefore not handled.

## Notification Data Subscriptions

- `App.tsx` / `MainTabs` calls `useNotifications` for the tab badge.
- `app/HomeScreen.tsx` calls `useNotifications` again for the Home header.
- Each invocation can create queries for both `userId` and `employeeId` over both employee keys, producing duplicate listener sets.
- `app/AlertsScreen.tsx` does separate one-shot queries on mount and again on focus rather than consuming the live hook.

## Notification Settings UI

- `app/ProfileScreen.tsx` links to the Notifications profile group.
- `app/ProfileGroupDetailScreen.tsx` displays the notification switch.
- The wording mentions the device, but the write currently changes employee-level `notificationsEnabled`, so it is not actually per-device.
- There is no pre-permission explanation, denied-state action, or Open Settings action.

## Role Normalization

- Client canonical helper: `app/DutySyncUI.tsx` / `roleKey`.
- Client capability configuration: `app/theme.ts` / `getRoleConfig`.
- Additional local normalizers exist in `EmployeeManagementScreen`, `RequestSettingsScreen`, `SwapApprovalsScreen`, `ProfileGroupDetailScreen`, and personnel-file helpers.
- Server normalizers exist in `functions/index.js` and `functions/employeeIdentity.js`.
- Accepted runtime aliases currently include owner (`owner`, `own`, `admin`), operation (`operation`, `operations`, `ops`, `operator`), line manager (`line_manager`, `linemanager`, `line_manger`, `lm`, `manager`), supervisor (`supervisor`, `sup`, `shift_supervisor`), orientee (`orientee`, `orientees`, `trainee`, `trainees`, `student`), and employee (`employee`, `emp`, `staff`, `user`).

## Current Route Mapping

- Notification responses always enter `Alerts` first.
- `AlertsScreen` routes swaps to `SwapInbox` or `SwapApprovals`, bookings to `Bookings`, events to `Events`, and remaining related records to the Requests tab.
- Access-request notifications do not currently route to `AccessRequests`.
- Trainer-change notifications cannot currently open for orientee sessions because the response listener is disabled for those sessions.
- Arbitrary payload routes are not centrally allowlisted.

## Current Notification Families

- New access request
- Access request decision
- Broadcast
- Request decision
- Booking confirmation ready, confirmed, cancelled, and resent
- Swap request, escalation, and final decision
- Shift event
- Trainer Updated
- Education matching review
- Schedule-sync failure record
- Disabled upcoming-shift local reminder
- Disabled daily event follow-up reminder

## Dead-Code Candidates

- `app/shiftReminder.ts` is imported only by `app/HomeScreen.tsx`; its scheduler is explicitly disabled but the reconciliation call remains reachable.
- `app/sendPush.ts` has no runtime, script, test, static, or dynamic import. The production push path is the Functions trigger.

## Confirmed Reliability Gaps Before Implementation

- One legacy push token per employee cannot represent multiple devices or safe account switching.
- Logout does not detach the current installation or clear the OS badge.
- Recipient delivery does not apply effective-access expiration or manual-block rules.
- Invalid Expo tokens are not disabled through ticket/receipt processing.
- Access requests notify every owner instead of only employee `7838`.
- Notification creation is not consistently deterministic across request, booking, swap, and broadcast workflows.
- Trainer Updated does not use the approved type/payload and orientee routing is blocked.
- Notification response handling has no cold-start support, persistent pending state, recipient validation, route allowlist, or persistent dedupe.
- Badge and unread state are produced by duplicate subscriptions.
- Alerts performs duplicate reads and directly writes Firestore when mark-read callable fails.
- Foreground handling always shows a banner and sound.
