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

The backend verifies identity and conflict boundaries first. It collects and deletes private records with Admin SDK `BulkWriter`, then deletes the linked employee access document, and deletes Firebase Auth last. If private cleanup fails, Auth and the employee access document remain. If Auth deletion fails, captured private/account records are restored with `BulkWriter` and a safe retryable error is returned. `auth/user-not-found` is treated idempotently as success.

## 15. Local Cleanup Behavior

`app/accountDeletionService.ts:clearDeletedAccountLocalData` removes `currentUser`, the current employee's Home request cache, notification provider/device preference state, pending notification response state, roster/calendar caches, and swap-suggestion caches. Installation-wide onboarding, ad settings, public resources, and dashboard organizational caches are preserved. No SecureStore usage exists in the project.

## 16. Listener And Navigation Cleanup

`AppSessionContext.completeAccountDeletionLocally` clears the badge, clears account caches, signs out Firebase Auth, and sets the shared session to signed out. This causes NotificationProvider account listeners and token/AppState subscriptions to clean up through their existing employee/session dependencies. The screen then resets the root stack to `Login`, so Back cannot reopen My Profile.

## 17. Error And Interrupted-Response Handling

Ordinary backend/network failure preserves the signed-in session, re-enables Delete Account, and shows a retryable non-sensitive message. An unauthenticated/expired session is signed out and reset to Login without claiming deletion. If the callable response is interrupted after Auth deletion, the client performs a definitive Auth reload check and treats only `user-not-found` or `user-disabled` as completed deletion.

## 18. Administrative Delete Preservation

`deleteEmployeeAccount` remains separate, still calls `assertOwner`, still accepts its existing administrative employee target, and retains protected-role/primary-owner safeguards. No administrative authorization was weakened.

## 19. Files Changed

- `app/ProfileGroupDetailScreen.tsx`
- `app/accountDeletionService.ts`
- `app/session/AppSessionContext.tsx`
- `functions/index.js`
- `functions/selfDeleteAccount.js`
- `scripts/apple-account-deletion-smoke.ts`
- `scripts/notification-reliability-smoke.js`
- `docs/apple-account-deletion-guideline-5-1-1-report.md`

## 20. Tests Added

`scripts/apple-account-deletion-smoke.ts` executes the actual backend handler against an in-memory Firestore/Auth double and verifies UI/source boundaries. It covers authentication, malicious target payloads, single-user isolation, device/token cleanup, private notification cleanup, Auth deletion, shared schedule preservation, other-user preservation, cleanup failure, Auth failure restoration, admin protection, confirmations, loading/single-flight protection, local cleanup, and Login reset.

## 21. Validation Results

- `npm run typecheck`: passed.
- `npx expo-doctor`: 18/18 checks passed.
- `npx tsx scripts/apple-account-deletion-smoke.ts`: 30 checks passed.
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

Yes. The new callable export `deleteMyAccount` and `functions/selfDeleteAccount.js` must be deployed before the UI is released. No deployment was performed.

## 27. Is An EAS Update Alone Sufficient?

No. The UI is JavaScript-update compatible, but the complete feature also requires the new Firebase Function. No EAS Update was published.

## 28. New iOS Build Recommendation

Yes. No native dependency/configuration changed, but the Apple-rejected submitted binary does not contain this reviewed flow. After deploying the Function and physical-device verification, submit a new iOS build for the clearest App Review evidence. No build was started.

## 29. Rollback Steps

Remove the My Profile row and account client/session additions, remove the `deleteMyAccount` export and self-delete module, redeploy the previous Functions revision, and withdraw the affected app release/update. Do not change or invoke `deleteEmployeeAccount` during rollback.

## 30. Remaining Risks

- The complete flow still requires Firebase Function deployment and physical-device validation against a disposable non-production account.
- Apple review metadata and advertising age-rating answers must accurately reflect the existing Google Mobile Ads SDK.
- Staff/Orientee source synchronization may later recreate an unactivated organizational directory entry; it does not recreate Firebase Auth or an active session, and any later activation must be initiated again by the user.
