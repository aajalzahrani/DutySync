# DutySync Safe Mandatory OTA Update Manager

## Existing Native Update Configuration

- Application version: `1.28.83`.
- Installed dependency: `expo-updates ~0.28.18`.
- Update URL: `https://u.expo.dev/7fec363c-a8f6-43da-981b-4e9499e5cb4e`.
- Runtime policy: `appVersion`; the checked-in Android runtime resolves to `1.28.83`.
- Production EAS channel: `production`.
- Android Expo Updates enabled flag: `true`.
- Android launch check policy: `ALWAYS`.
- Android launch wait: `0ms` (`EXPO_UPDATES_LAUNCH_WAIT_MS`), equivalent to no native splash wait for a remote update.
- Android request header remains `expo-channel-name: production`.
- There is no checked-in `ios/` directory. The managed Expo configuration carries the same URL and runtime policy for generated iOS projects.

No update URL, request header, runtime, channel, version, native property, or dependency was changed.

## Startup Audit

`App.tsx` previously owned these startup responsibilities:

1. React renders the `App` component after the native splash hands off.
2. The cached user and onboarding state are loaded.
3. A cached employee is revalidated when applicable.
4. The existing Firebase-backed store-version requirement is checked for a signed-in non-demo user.
5. A small React loading screen is shown until that boot work finishes.
6. `GestureHandlerRootView`, `SafeAreaProvider`, `AppSessionProvider`, `NotificationProvider`, `AppAlertProvider`, and `NavigationContainer` then mount in their existing order.

Before this task there was no JavaScript call to `Updates.checkForUpdateAsync`, `Updates.fetchUpdateAsync`, or `Updates.reloadAsync`. The existing force-update screen is a separate app-store minimum-version feature and was not changed.

## Integration Point

The former root `App` implementation is now the internal `DutySyncApp`. The exported `App` renders exactly one stable tree:

```text
UpdateManagerProvider
  DutySyncApp
    existing boot/session/notification/navigation tree
```

The provider mounts the existing tree immediately and draws a native full-screen modal above it only while a confirmed update is downloading. Finishing a no-update check changes no parent key and performs no conditional replacement of `DutySyncApp`, so Firebase initialization, session boot, notification registration, deep-link handling, and navigation mount once.

## Exact Startup Flow

1. The provider starts one process-scoped operation.
2. Web, development, disabled updates, and emergency launches exit before contacting the update service.
3. Safe local loop-guard state is reconciled with `Updates.updateId`.
4. One update check runs with a five-second bound. The normal app tree remains usable while this non-blocking check runs.
5. No update, timeout, or failure ends the manager attempt silently for ordinary users.
6. A confirmed available update is checked against the recent pending-target guard.
7. The DutySync update overlay appears and one fetch runs with a 45-second bound.
8. Failure, timeout, an unsuccessful fetch result, or a missing target update ID removes the overlay and retains the installed application.
9. Before reload, the target ID and attempt time are persisted.
10. One `Updates.reloadAsync()` request is made. The overlay remains visible for the successful reload path.

There is no `AppState` subscription, interval, polling loop, background task, employee dependency, or Firestore operation.

## Bounded Wait And Late Results

- Check timeout: `5,000ms`.
- Fetch timeout: `45,000ms`.
- Reload-loop guard: `30 minutes`.

Each bounded stage races the Expo promise against a one-shot timeout. Expo promises are not assumed cancellable. After a timeout the coordinator returns and has no continuation that can begin the next stage. A late check therefore cannot fetch; a late fetch cannot persist a marker or reload. Fetch failure and reload rejection remove the overlay and settle the shared process result, preventing Strict Mode from repeating the operation.

## Single-Flight Behavior

`createStartupUpdateSingleFlight()` owns one in-memory promise and one completed process result. Concurrent callers reuse the same promise. The in-flight entry is cleared in `finally`, while the completed process result prevents effect reruns or another provider instance from starting a second cold-process attempt. The smoke test drives 100 concurrent callers and observes one check, one fetch, and one reload request.

The gate is application-process scoped. It is not keyed by employee, authentication state, route, render, or provider instance.

## Update ID And Reload-Loop Protection

The target ID is read from the documented check/fetch manifest object, preferring `manifest.id` and accepting `manifest.updateId` defensively. IDs are trimmed and normalized to lowercase.

Safe metadata is stored at `dutysync:ota-manager:v1`:

- pending target update ID;
- attempt time;
- currently running update ID;
- last successful manager boot time;
- safe result/failure category.

No URL, header, manifest, credential, token, user information, or employee information is stored.

The pending marker is written before reload. On a later manager startup, a matching `Updates.updateId` clears the marker as activated. If the old update launches again with the same recent pending target, another forced fetch/reload is suppressed for 30 minutes. A different target can proceed immediately, and the same target can retry after the guard expires. A null embedded `updateId` never clears a pending marker and therefore cannot create an immediate reload loop. Corrupt or version-incompatible local state is ignored safely.

## Emergency And Offline Behavior

`Updates.isEmergencyLaunch` exits before check, fetch, storage reconciliation, or reload. Expo rollback and emergency behavior remains authoritative.

Offline check failures and five-second check timeouts continue into the installed application without an ordinary-user error. Download failures and 45-second timeouts remove the overlay and continue the installed application. A later cold process can try again.

## Overlay Behavior

`UpdateOverlay` is a non-dismissible full-screen modal with its own safe-area provider. It uses the existing `assets/icon.png`, dark DutySync background, activity indicator, and the required accessible English copy:

- `Updating DutySync`
- `Installing the latest improvements...`

It is not shown while checking. It appears only after `isAvailable` is confirmed and disappears on fetch failure, fetch timeout, missing update identity, or reload rejection. There is no cancel action during a verified download.

## Why No Native Build Is Required

The installed production binary already includes and enables `expo-updates`, has the correct project URL, production channel header, and runtime `1.28.83`. This task adds only JavaScript/TypeScript source. It changes no native config, plugin, dependency, version, build number, runtime, channel, or update URL. The manager can therefore be delivered as a runtime-compatible EAS Update; no new iOS or Android binary is required for this manager.

## Adoption And Rollout

The manager itself is JavaScript and is not present in clients until they adopt the first OTA that contains it. With the existing native `ALWAYS` / `0ms` policy, that first manager OTA may be downloaded by the native updater and become active on a later cold launch. This one-time normal OTA adoption cannot be accelerated by code that is not yet running.

After the manager is the active update, later compatible production OTAs can apply during the user's first opening after publication:

1. publish to the existing `production` channel and runtime `1.28.83`;
2. the active manager checks once at startup;
3. it downloads a compatible available update;
4. it reloads into that update during the same opening.

Recommended rollout is a limited production rollout first, verify update adoption and emergency-launch metrics, then increase exposure. The app-store Firebase minimum-version policy remains separate and should not be changed by an OTA rollout.

A future native build is required if a change adds or updates a native dependency, modifies Expo Updates native configuration, changes runtime policy/value, update URL, channel embedding, app version/runtime compatibility, Android/iOS configuration, permissions, or native code.

## Files Changed

- `App.tsx`
- `app/updates/updateManagerCore.ts`
- `app/updates/UpdateManagerProvider.tsx`
- `app/updates/UpdateOverlay.tsx`
- `scripts/ota-update-manager-smoke.ts`
- `docs/ota-update-manager-report.md`

## Validation

- `npm run typecheck`: passed.
- `npx tsx scripts/ota-update-manager-smoke.ts`: `37/37` passed.
- `npx tsx scripts/notification-device-registration-smoke.ts`: `41/41` passed.
- `node scripts/notification-reliability-smoke.js`: its first 18 functional cases passed, then its task-specific global worktree guard rejected the intentional `App.tsx` OTA integration as an unexpected notification-task file. No notification source or test was changed to bypass this guard.
- `npx tsx scripts/firestore-read-amplification-smoke.ts`: `50/50` passed.
- `npx tsx scripts/home-next-duty-smoke.ts`: `23/23` passed.
- `npx tsx scripts/apple-account-deletion-smoke.ts`: `23/23` passed.
- `npx tsx scripts/dashboard-context-smoke.ts`: `26/26` passed.
- `npx expo-doctor`: `18/18` checks passed.
- `git diff --check`: passed.

No test invokes the production update service. No OTA, deploy, build, stage, or commit is performed by this task.
