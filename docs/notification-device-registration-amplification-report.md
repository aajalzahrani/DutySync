# Notification Device Registration Amplification Fix

## Production Evidence

The read-only production audit measured 11,075 HTTP requests to the existing `registerNotificationDevice` callable in six hours: 6,354 HTTP 200, 4,603 HTTP 400, and 118 HTTP 401. Only 62 notification device documents existed and only 9 were active or updated in the same period.

Each successful token-bearing registration performs one employee query, one direct device lookup, and one duplicate-token query. Successful registrations therefore explained at least 19,062 Firestore reads. Selected five-minute peaks were explained within 93.0% to 98.8% by this path.

No production data or callable was accessed while implementing or testing this correction.

## Root Cause

Three client entry points called the same registration function:

1. `NotificationProvider` startup preparation.
2. `NotificationProvider` AppState transition to active.
3. Expo native push-token change notification.

The previous implementation had no shared in-memory operation. Each caller obtained permission and an Expo token before reading the persisted cooldown. Cooldown state was persisted only after callable success, and failures had no persisted backoff. Concurrent callbacks could therefore all observe the same old state and independently invoke the callable.

The installation ID creation path also lacked a shared promise, so simultaneous first-use calls could create competing installation IDs before storage settled.

## Production Flow Before The Change

- Installation ID: AsyncStorage key `dutysync:notifications:device-id:v1`, generated locally when absent.
- Account identity: current Firebase Auth UID; callable payload also receives an ID token through the existing compatibility contract.
- Employee identity: canonical string `employeeId` from the current session user.
- Permission: `Notifications.getPermissionsAsync`, with `requestPermissionsAsync` only for explicit permission actions.
- Expo token: `Notifications.getExpoPushTokenAsync` using the configured EAS project ID.
- Success cache: global AsyncStorage key `dutysync:notifications:device-sync:v1` containing signature, returned state, and `syncedAt`.
- Success cooldown: six hours.
- Failure: returned an error state but did not persist retry suppression.
- Logout: detached the current device, retained a pending-detach marker on interruption, cleared notification account state, and unsubscribed provider listeners during effect cleanup.

The Expo `addPushTokenListener` callback supplies a native device token signal, not the Expo token accepted by the backend. The old callback ignored that value and forced a fresh Expo-token acquisition.

## Shared Coordinator

The production coordinator is `app/notifications/notificationRegistrationCoordinator.ts` and is instantiated once by `deviceRegistration.ts`.

The single-flight key is the exact Firebase Auth account UID plus the exact installation/device ID:

```text
${accountId}\0${deviceId}
```

The coordinator maintains a module-level `Map` of keyed promises. The entry is removed in `finally`. It does not use a global cross-account boolean.

All startup, foreground, token-change, and explicit registration paths reach `registrationCoordinator.request`. One hundred simultaneous requests for one account/device therefore share one operation. Installation ID creation also has its own shared promise so callers reach the same coordinator key.

## Success Cooldown And Permission Recovery

The success cooldown remains **six hours before and after the fix**.

The new keyed v2 state is read before permission or token work. A fresh matching success can return without requesting permission, fetching the token, or invoking the callable. A local permission recheck is allowed after five minutes so OS permission changes are still discovered; this is event-driven by startup/foreground and does not add a timer.

If permission remains unchanged, the coordinator refreshes only the local `permissionCheckedAt` value and does not fetch a token or call the backend. If permission changes, it rebuilds the exact payload and registers the changed state.

Permission explanation behavior is preserved. Startup defers backend registration when permission is still undetermined and the explanation has not been shown. The existing two-stage prompt remains the user-initiated permission path.

## Token-Change Coalescing

The native token callback is converted to a stable, exact local change key and routed through the shared coordinator. It is only a change signal. The native value is not placed in the backend payload and is not stored in the successful `expoPushToken` field. Expo token acquisition remains inside the single-flight operation, and only the result of `Notifications.getExpoPushTokenAsync` becomes the payload and persisted Expo token.

- Repeated identical callback signals collapse while work is in flight.
- The exact Expo token is stored and compared in the persisted success contract; no truncated display value is used.
- A matching successfully registered Expo token does not call the backend inside cooldown.
- A different Expo token bypasses success cooldown.
- If newer token signals arrive while an older token is being registered, the coordinator keeps only the latest pending request and executes at most one follow-up.
- For A, A, A, B, B, C during A, the callable payload sequence is A then C.
- Operations are serialized, so an older token cannot finish after and overwrite a newer stored success.

## Persisted Failure Backoff

Failure metadata is keyed by account/device and contains only:

- failure count;
- last attempt time;
- next eligible retry time;
- safe category;
- exact request/token contract used for comparison;
- safe UI state.

Raw error messages are not persisted.

Retryable backoff is stepped and bounded:

| Consecutive matching failure | Delay |
|---:|---:|
| 1 | 1 minute |
| 2 | 5 minutes |
| 3 | 15 minutes |
| 4 | 1 hour |
| 5 and later | 6 hours maximum |

Successful registration replaces the persisted record and clears failure state. A missing or failed Expo-token acquisition is treated as retryable locally and does not send an invalid registration callable request.

### Stale ID Token Recovery

If Firebase Auth has no current user before registration, the client returns unavailable without invoking the callable or persisting a failure.

If the first callable attempt returns `unauthenticated` while the same account UID is still current, the coordinator calls `currentUser.getIdToken(true)` once and retries the same registration payload once inside the existing keyed single-flight operation. Concurrent callers share this two-call sequence; they do not start independent refreshes or retries.

If the second callable attempt is also unauthenticated, or forced token refresh fails, the safe category becomes `auth-refresh-retryable`. It uses the existing stepped backoff and eventually retries without requiring logout. A successful retry clears that failure normally.

The operation checks account and generation identity before and after forced refresh. Logout during refresh prevents the second callable and prevents persistence. Another UID uses a different single-flight and storage key.

### Terminal Categories

The deployed registration callable explicitly returns these state-dependent errors:

- `permission-denied`: employee link/access/eligibility or device ownership failure; wait for account or explicit state action.
- `invalid-argument`: invalid installation ID or Expo token; wait for input/token change.
- `failed-precondition`: missing employee identity; wait for corrected session data.

Ordinary foreground events do not retry these categories. A new exact token, a new account/device key, or a user-explicit permission/preference action can bypass the matching terminal record once. `unauthenticated` receives the one-time forced-ID-token recovery described above and becomes bounded `auth-refresh-retryable` only if recovery fails.

### Retryable Categories

Callable transport/platform failures such as unavailable, deadline exceeded, resource exhausted, internal, cancelled, unknown, or network failure are normalized to the safe `retryable` category and use the bounded schedule above. Failed authentication refresh uses `auth-refresh-retryable` with the same schedule. Unrecognized non-contract errors also fail safely as retryable rather than becoming permanently suppressed.

## HTTP 400 And HTTP 401

The production request logs did not retain callable payloads or callable error details, so the exact cause of each HTTP 400 or HTTP 401 cannot be proven retrospectively.

- HTTP 401 is consistent with the callable authentication contract rejecting a missing/invalid session. The client rejects a missing current account before coordination. When the same UID remains authenticated, it forces one ID-token refresh and retries once; a second 401 enters bounded backoff rather than permanent suppression.
- HTTP 400 is consistent with the callable's `invalid-argument` or `failed-precondition` contracts. One source-level possibility was an empty Expo token after token acquisition failure being sent with granted permission; the new client backs this off locally without invoking the callable. This is a supported explanation, not a claim that all observed 400 responses had that cause.

## Session And Logout Safety

Coordinator state is namespaced by account UID and device ID. Account and global generation counters invalidate old work during logout or account-state clearing. Before any success/failure persistence, the coordinator confirms:

- the captured account generation is current;
- the global generation is current;
- Firebase Auth still exposes the same account UID.

An old account can therefore neither populate the new account's key nor update provider state after a different UID becomes current. The provider also checks the captured UID before committing returned device state.

The existing pending-detach and logout callable contracts are unchanged. Enable remains an explicit forced registration. Disable waits for existing registration work to settle, invokes the existing disable callable, and records a disabled local success so later foreground events do not re-register unnecessarily.

## Backward Compatibility

- The original `dutysync:notifications:device-sync:v1` key remains readable.
- A structurally valid v1 record matching the same employee/device is adapted to v2 in memory.
- Successful v2 persistence also updates the v1 success envelope for rollback compatibility.
- Corrupt or mismatched stored data is ignored and safely rebuilt.
- Employee IDs remain strings and leading zeros are preserved in the signature contract.
- Callable name, callable payload fields, and backend implementation are unchanged.

## Provider Safety

- AppState subscriptions: unchanged at one.
- Expo token subscriptions: unchanged at one.
- Canonical Firestore notification listeners: unchanged at one.
- Canonical newest-first query and explicit refresh: unchanged.
- Badge, routing, enable/disable UI, web behavior, and effect cleanup: unchanged.
- Firestore reads/listeners/writes added by this correction: zero.
- Timers, intervals, polling, dependencies, native configuration, and runtime version changes: zero.

## Files Changed

- `app/notifications/notificationRegistrationCoordinator.ts` - new production coordinator.
- `app/notifications/deviceRegistration.ts` - keyed persistence, coordinator dependencies, installation-ID single-flight, logout invalidation, and preference integration.
- `app/notifications/NotificationProvider.tsx` - routes all three entry points through the coordinator and passes the native token-change signal.
- `scripts/notification-device-registration-smoke.ts` - focused production-logic operation-count suite.
- `scripts/notification-reliability-smoke.js` - production boundary and provider wiring assertions.
- `scripts/firestore-read-amplification-smoke.ts` - 100-request operation-count regression.
- `docs/notification-device-registration-amplification-report.md` - this report.

No backend, Firestore rule/index, native, version, OneDrive, Home, Calendar, Dashboard, roster, scheduling, account deletion, notification query, or navigation file changed.

## Tests

- `npm run typecheck`: pass.
- `npx tsx scripts/notification-device-registration-smoke.ts`: 41/41 pass.
- `node scripts/notification-reliability-smoke.js`: 32/32 pass.
- `npx tsx scripts/firestore-read-amplification-smoke.ts`: 50/50 pass.
- `npx tsx scripts/home-next-duty-smoke.ts`: 23/23 pass.
- `npx tsx scripts/apple-account-deletion-smoke.ts`: 23/23 pass.
- `npx tsx scripts/dashboard-context-smoke.ts`: 26/26 pass.
- `npx tsx scripts/dashboard-supervisors-card-smoke.ts`: 17/17 pass.
- `npx expo-doctor`: 18/18 checks pass.
- `git diff --check`: pass.

Focused operation assertions prove one callable for 100 concurrent successful requests, one callable for 100 concurrent ordinary failures, and one initial plus one retry for 100 concurrent 401 callers. They also prove no additional call inside cooldown/backoff, one latest-token follow-up, native/Expo token separation, successful reset, logout-during-refresh protection, and account/device independence.

## Expected Production Impact

| Six-hour scenario | Expected registration calls | Successful-path reads |
|---|---:|---:|
| 9 active devices, ordinary startup/foreground activity | about 9 | about 27 |
| all 62 known installations become active | about 62 | about 186 |
| one genuine token change | +1 | +3 |
| repeated transient failure for one context | at most 5 attempts in six hours under continuous retry pressure | depends on failure point |
| repeated terminal failure with unchanged input | 1 | depends on failure point |
| stale ID token recovered successfully | 2 callable attempts in one shared operation | normal successful registration reads only once |
| repeated unauthenticated after forced refresh | 2 initial calls, then bounded backoff | depends on rejection point |

Actual calls may be higher when users explicitly toggle preferences, permissions change, the six-hour cooldown expires, or multiple genuine token changes occur. The correction does not reduce the backend's three-read successful path; it removes unnecessary invocations.

Compared with 6,354 successful calls and 19,062 minimum reads observed in six hours:

- 9-active-device case: approximately 19,035 reads saved, 99.86% of the explained source.
- 62-installation conservative case: approximately 18,876 reads saved, 99.02% of the explained source.

Expected requests fall from 11,075 to tens rather than thousands in a normal six-hour window. Zero requests are not expected or required.

## Rollout And Monitoring

This is a client JavaScript-only change for runtime `1.28.83`. No native build or Firebase deployment is required. After review, publish an EAS Update to the production branch, then monitor five-minute Cloud Run request counts for `registerNotificationDevice` and Firestore QUERY/LOOKUP reads.

Acceptance signals:

- registration requests track active installations and real state changes;
- no repeated batches from the same small device set;
- the previous three-read registration-shaped Firestore peaks disappear;
- permission recovery, token replacement, enable/disable, logout, and notification receipt continue normally.

Devices that have not downloaded/reloaded the OTA can continue running the old amplification path until update activation. Backend defensive short-circuiting remains a possible second layer but is not part of this correction.

## Remaining Risks

- Cloud logs cannot retroactively identify the exact payload-level cause of each historical HTTP 400/401.
- A process terminated before AsyncStorage persistence can retry after restart; backend writes remain idempotent by device document ID.
- Native-token callbacks are only a change signal; the backend continues to receive the separately acquired Expo token.
- Authentication recovery is intentionally limited to one forced refresh and one retry per keyed operation.
- User-explicit preference/permission actions intentionally bypass matching suppression once.
- Old-runtime clients remain noisy until the OTA is applied and the process reloads.
