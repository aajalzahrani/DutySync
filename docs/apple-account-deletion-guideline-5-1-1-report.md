# Apple Account Deletion Guideline 5.1.1(v) Report

## 1. Apple Rejection Summary

Apple rejected iOS submission `05c51482-b230-4287-ba7e-b63af8f6d641` because release `1.28.82` build `132` supports account activation but did not expose permanent in-app account deletion. This implementation adds the required self-service flow without deploying or building it.

## 2. Current Branch And HEAD

- Branch: `master`
- HEAD before this work: `2300b0adf8308c4073033eefe077651a0f3fbfdd`
- Existing unrelated Android, supervisor-card, audit, and diagnostic worktree changes were preserved.

## 3. Existing Account Creation Or Activation Flow

`app/ActivateAccountScreen.tsx` calls `activateEmployeeAccount`. `functions/index.js` resolves the imported employee, creates or links the Firebase Authentication user, and writes `authUid`, `accountStatus: activated`, `mustChangePassword: false`, and activation timestamps to the selected `employees` document. Normal login and cached-session verification resolve that linked employee through the existing session flow.

## 4. Existing Deletion Implementation Found

`functions/index.js` already exported `deleteEmployeeAccount`. It is the Employee Management administrative flow.

## 5. Why deleteEmployeeAccount Was Not Reused

`deleteEmployeeAccount` accepts `payload.employeeId` and requires `assertOwner`. Exposing it from My Profile would be the wrong contract for ordinary users and would create an unnecessary arbitrary-target parameter. It remains unchanged and Owner-protected.

## 6. My Profile Screen

The real screen is `app/ProfileGroupDetailScreen.tsx`, component `ProfileGroupDetailScreen`, route `ProfileGroupDetail`, group key `myProfile`. It is opened by `app/ProfileScreen.tsx` through Profile -> My Profile. The user comes from `useAppSession().currentUser`; the page remains inside its existing top/bottom Safe Area and scrollable `ScrollView`.

## 7. Account-Deletion UI Location

An `Account` section and destructive `Delete Account` row now appear directly below the existing white card containing Employee ID, Line Manager, and App Version. The row has a trash icon, destructive color, chevron, accessible button metadata, a 76-point minimum touch row, and `testID="my-profile-delete-account"`. Text wraps on narrow layouts and the existing scroll behavior supports iPhone and iPad.

## 8. Confirmation Flow

1. `Delete Account?` explains that deletion is permanent; Cancel or Continue.
2. `Permanently Delete Account?` explains sign-out and irreversibility; Cancel or destructive Delete Account.

Only the final destructive callback calls the backend. `accountDeletionInFlightRef` and `accountDeletionState` prevent duplicate submissions, while the row shows `Deleting Account...` and a spinner.

## 9. Backend Authentication Contract

New callable export: `deleteMyAccount`.

`functions/selfDeleteAccount.js:createSelfDeleteAccountHandler` requires `context.auth.uid` and ignores callable payload data. It accepts no UID, employee ID, role, or target identity from the client. It resolves at most one `employees` document by the verified Auth UID, rejects conflicting linked employee records, and checks trusted ID/email keys for another Auth linkage before cleanup. The handler contains no role gate, so an authenticated employee, admin, Operation user, or Owner may delete their own account.

## 10. User-Data Ownership Inventory

| Data type | Location | Identifier | Ownership | Action | Reason |
| --- | --- | --- | --- | --- | --- |
| Firebase Auth account | Firebase Authentication | verified `context.auth.uid` | User account | Delete | Permanent account removal |
| Account/profile access record | `employees/{documentId}` | server-resolved `authUid` | Account plus imported profile copy | Delete | Removes activation and app access; source directories remain |
| Push installations/tokens | `notificationDevices` | `authUid`, trusted employee keys | User-scoped | Delete | Removes device and Expo token associations |
| In-app notifications | `notifications` | trusted employee keys | User-scoped delivery copy | Delete | Exists to serve this account |
| Notification summary | `notificationSummaries/{employeeKey}` | trusted employee keys | User-scoped | Delete | Account unread/cache state |
| Push delivery receipts | `pushDeliveryReceipts` | `recipientEmployeeId` | User-scoped delivery metadata | Delete | Removes account delivery metadata/token hashes |
| App/session caches | AsyncStorage | current employee key | User-scoped | Delete | Prevents stale profile, roster, notification, request, and swap suggestion state |
| Staff source directory | Staff import source fields / future sync | employee ID | Organization-owned | Preserve | Workforce source, not authenticated account state |
| Orientee directory | `orienteeDirectory` | orientee ID | Organization-owned | Preserve | Imported workforce/training directory |
| Personnel files | `personnelFiles` | employee ID | Organization-owned | Preserve | Imported organizational compliance record |
| Requests/bookings/swaps/events | respective collections | employee IDs and participants | Shared operational history | Preserve | Other participants and approval history depend on them |
| Rosters and coverage | `employeeRosters`, `rosterDailyCoverage`, `rosterUploads`, `swapAvailabilityIndex`, `onCallDaily` | employee/date/period | Shared schedule | Preserve | Required safety boundary |
| Published scheduling data | scheduling collections and `scheduleVersions` | period/version/employee | Organization-owned | Preserve | Shared schedules must not be deleted |
| Audit and management records | `auditLogs`, `accessRequests` | actor/employee fields | Organization-owned history | Preserve | Shared administrative history; not account session data |
| Profile photos/storage | No account photo or user-owned Storage path found | n/a | n/a | None | No matching implementation exists |

## 11. Data Deleted

The authenticated Firebase Auth user, its single linked `employees` document, owned notification devices/tokens, user notification copies, notification summaries, push receipt metadata, and local account-scoped caches are deleted.

## 12. Data Anonymized

None. The current model does not provide a safe field-level anonymization contract for shared operational documents, so they are preserved rather than rewritten blindly.

## 13. Organization-Owned Data Preserved

CC/GC rosters, coverage, roster uploads, on-call data, published schedules, scheduling inputs/drafts, requests, bookings, swaps, shift events, personnel files, orientee directory data, access review history, and other employees remain unchanged.

## 14. Deletion Ordering And Failure Safety

The backend verifies identity and conflict boundaries first. It captures private records and the linked employee document, deletes private records with Admin SDK `BulkWriter`, deletes the linked employee access document, and deletes Firebase Auth last. Every failure after destructive cleanup starts and before Auth deletion is confirmed now enters one rollback boundary. All captured Firestore records are restored with their original paths and complete document data, Auth remains active, and a safe retryable error is returned. `auth/user-not-found` remains idempotent success.

### 14A. Complete Rollback Hardening

The original implementation had an uncovered failure path. Its first `try/catch` covered private cleanup and employee-document deletion, but that catch returned `unavailable` without invoking `restoreDeletedRecords`. More importantly, the installed Admin SDK documents `BulkWriter.close()` as a promise that never rejects because individual failures are reported by the promises returned from each `delete` or `set`. The old code discarded those promises, so an individual private delete could fail without entering its catch at all. An employee-document batch failure could also occur after private documents had already been deleted. Rollback was entered only by a non-`auth/user-not-found` failure from `auth.deleteUser`.

`functions/selfDeleteAccount.js:createSelfDeleteAccountHandler` now builds a separate rollback map before destructive work begins. It contains every captured account-owned private document plus the trusted linked employee document. Explicit state tracks whether destructive cleanup started, the active failure stage, and whether Auth deletion definitely succeeded.

The destructive order remains:

1. Capture and validate the trusted identity from `context.auth.uid`.
2. Capture all approved account-owned Firestore documents.
3. Delete captured private notification/device/receipt/summary documents.
4. Delete the linked `employees` document.
5. Delete Firebase Authentication last.

Every BulkWriter `delete` and restoration `set` promise is now retained and awaited together with `close()` through `Promise.allSettled`; any rejected individual write therefore reaches the destructive boundary. If queuing an operation throws synchronously, the already queued operations are still closed and settled before rollback begins. Any private-delete, partial BulkWriter, close/flush, employee-delete, or Auth-delete failure before confirmed Auth success restores the full rollback map. Restoration uses full-document `set` operations, not merge, preserving original document IDs, nested data, and stored timestamp values. The restored collections are account-owned; shared schedules, CC/GC rosters, requests, bookings, swaps, personnel files, and directory records are never captured, deleted, or restored by this flow.

Concurrency review: notification delivery, device registration, or employee source synchronization could update one of the captured account documents during the short deletion window. Exact full-document restoration can replace such an account-owned concurrent update with the pre-delete snapshot, but it cannot overwrite shared organizational collections because those collections are outside the capture map. Full replacement is intentional here because the safety invariant requires the original account state after a failed deletion; merge restoration could retain a partially deleted record. No captured document has a deletion-managed subcollection in this flow, and deleting a Firestore parent would not delete subcollections implicitly.

If rollback succeeds, the Function records only the safe stage, record count, and error code, then returns the existing non-sensitive `unavailable` error. If rollback itself fails, the Function logs a high-severity safe error with the failure stage and error codes, never logs captured payloads or identity values, never claims success, and still returns the same retryable public error. Auth deletion is not attempted after an earlier destructive failure. Rollback is not attempted after `auth.deleteUser` resolves successfully or reports `auth/user-not-found`.

The successful path adds no Firestore reads, deletes, writes, or Auth operations. It retains the same response: `{ ok: true, deleted: true }`. Restoration writes exist only on failure paths. Delivering this backend hardening requires redeploying only the `deleteMyAccount` Function; no client OTA or native build is required for this correction by itself.

## 15. Local Cleanup Behavior

`app/accountDeletionService.ts:clearDeletedAccountLocalData` removes `currentUser`, the current employee's Home request cache, notification provider/device preference state, pending notification response state, roster/calendar caches, and swap-suggestion caches. Installation-wide onboarding, ad settings, public resources, and dashboard organizational caches are preserved. No SecureStore usage exists in the project.

## 16. Listener And Navigation Cleanup

`AppSessionContext.completeAccountDeletionLocally` clears the badge, clears account caches, signs out Firebase Auth, and sets the shared session to signed out. This causes NotificationProvider account listeners and token/AppState subscriptions to clean up through their existing employee/session dependencies. The screen then resets the root stack to `Login`, so Back cannot reopen My Profile.

## 17. Error And Interrupted-Response Handling

Ordinary backend/network failure preserves the signed-in session, re-enables Delete Account, and shows a retryable non-sensitive message. An unauthenticated/expired session is signed out and reset to Login without claiming deletion. If the callable response is interrupted after Auth deletion, the client performs a definitive Auth reload check and treats only `user-not-found` or `user-disabled` as completed deletion.

## 18. Administrative Delete Preservation

`deleteEmployeeAccount` remains separate, still calls `assertOwner`, still accepts its existing administrative employee target, and retains protected-role/primary-owner safeguards. No administrative authorization was weakened.

## 19. Account Deletion Feature Files

- `app/ProfileGroupDetailScreen.tsx`
- `app/accountDeletionService.ts`
- `app/session/AppSessionContext.tsx`
- `functions/index.js`
- `functions/selfDeleteAccount.js`
- `scripts/apple-account-deletion-smoke.ts`
- `scripts/notification-reliability-smoke.js`
- `docs/apple-account-deletion-guideline-5-1-1-report.md`

Files changed by the rollback-hardening task only:

- `functions/selfDeleteAccount.js`
- `scripts/apple-account-deletion-smoke.ts`
- `docs/apple-account-deletion-guideline-5-1-1-report.md`

## 20. Tests Added

`scripts/apple-account-deletion-smoke.ts` executes the actual backend handler against fault-injectable in-memory Firestore/Auth doubles and verifies UI/source boundaries. Its 23 cases cover authentication, malicious target payloads, single-user isolation, exact successful cleanup, unchanged success-path operation counts, pre-destructive failure, synchronous queue failure, first and partial private deletion, BulkWriter close failure, employee-delete failure, Auth failure, complete full-document restoration, rollback failure, safe logging, `auth/user-not-found`, duplicate invocation, no rollback after confirmed Auth success, shared/other-user preservation, admin protection, confirmations, client interruption checks, local cleanup, and Login reset.

## 21. Validation Results

- `npm run typecheck`: passed.
- `npx expo-doctor`: 18/18 checks passed.
- `npx tsx scripts/apple-account-deletion-smoke.ts`: 23/23 rollback-hardening cases passed.
- `npx tsx scripts/employee-identity-phase1-smoke.ts`: passed all reported cases.
- `node --check functions/index.js`: passed.
- `node --check functions/selfDeleteAccount.js`: passed.
- `node --check functions/notificationReliability.js`: passed.
- `node scripts/notification-reliability-smoke.js`: 25/25 checks passed after the release-metadata assertion was changed to read and validate the current `app.json` values instead of hardcoding `1.28.81`/build `131`.
- `git diff --check`: recorded in the final validation after this report.
- Production Firestore access: none.

## 22. Advertising SDK Audit

Advertising code is present. `package.json` includes `react-native-google-mobile-ads`, `app.json` registers its plugin, `App.tsx` calls `preparePlatformAds`, `app/prepareAds.native.ts` initializes consent/Mobile Ads, and `app/DutySyncAdBanner.native.tsx` renders `BannerAd`. Therefore the project must not tell App Review that it has no advertising SDK.

## 23. Physical-Device Recording Checklist

Use a disposable review account, not a production employee or sole Owner. Record: sign in -> Profile -> My Profile -> show Employee ID/Line Manager/App Version/Delete Account -> first confirmation -> final confirmation -> progress -> Account Deleted result -> Login -> verify Back cannot reopen the account. Physical recording was not performed in this task.

## 24. Exact App Review Navigation Path

`Profile -> My Profile -> Delete Account`

## 25. Recommended App Review Reply

Account deletion is available directly in DutySync at Profile -> My Profile -> Delete Account. The authenticated user can permanently delete the account without contacting support or requesting manager/administrator approval. Two confirmation steps prevent accidental deletion. After confirmation, Firebase Authentication, the linked account-access profile, notification devices/tokens, and user-scoped notification/cache data are deleted, the local session is cleared, and navigation resets to Sign In. Shared organizational records such as published schedules, CC/GC rosters, requests, bookings, swaps, and personnel compliance history are retained without leaving the user account active. A physical-device recording using a disposable review account demonstrates the complete flow.

## 26. Firebase Functions Deployment Required

Yes. The existing deployed `deleteMyAccount` Function must be redeployed to deliver the rollback-hardening changes in `functions/selfDeleteAccount.js`. The callable name and client contract are unchanged.

## 27. Is An EAS Update Required?

No. This rollback hardening changes only the existing Firebase Function backend. No client JavaScript change is required.

## 28. Is A New iOS Or Android Build Required?

No. This rollback hardening does not change native configuration, dependencies, or client UI. The currently distributed application can use the updated callable after the Function is redeployed.

## 29. Rollback Steps

Remove the My Profile row and account client/session additions, remove the `deleteMyAccount` export and self-delete module, redeploy the previous Functions revision, and withdraw the affected app release/update. Do not change or invoke `deleteEmployeeAccount` during rollback.

## 30. Remaining Risks

- The complete flow still requires Firebase Function deployment and physical-device validation against a disposable non-production account.
- Apple review metadata and advertising age-rating answers must accurately reflect the existing Google Mobile Ads SDK.
- Staff/Orientee source synchronization may later recreate an unactivated organizational directory entry; it does not recreate Firebase Auth or an active session, and any later activation must be initiated again by the user.
