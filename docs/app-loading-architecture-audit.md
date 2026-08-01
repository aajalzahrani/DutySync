# DutySync App Loading Architecture Audit

Date: 2026-08-01
Scope: startup, shared providers, Dashboard, Alerts, Educational Activities, Swap Approvals, Access Requests, Broadcast Notification, roster hooks, and blocking overlays.

## 1. Provider Dependency Graph

```text
UpdateManagerProvider
  SafeAreaProvider
    AppSessionProvider
      DemoModeProvider
        NotificationProvider
          AppAlertProvider
            NavigationContainer
              screens
```

`AppSessionProvider` is the shared source for authenticated employee identity, role capabilities, and access state. `NotificationProvider` depends on that session but does not block the navigation tree while its listener loads or fails. No Dashboard, Educational Activities, Swap Approvals, or Access Requests screen depends on notification readiness.

## 2. Query Inventory

| Area | Production reads/listeners |
| --- | --- |
| Startup | Cached user from AsyncStorage, employee revalidation by known document IDs/auth UID/email fallback, then force-update state. The verified boot result is now reused by `AppSessionProvider` on the initial Auth callback. |
| Notifications | One employee identity collision-safety query (`employeeIdNormalized`, limit 3), one canonical `notifications` listener ordered by `createdAt` and limited to 50, plus two bounded legacy refresh queries when legacy identity is proven unique. |
| Dashboard cold core | Four direct `rosterDailyCoverage` document reads per required date. Current and next dates are the first-render group: at most 8 direct reads. |
| Dashboard background | Remaining five days: 20 direct coverage reads; 4 roster-upload docs; 7 on-call docs; dashboard summary/settings docs; Load Stats docs; up to 7 bounded event queries; bounded booking/request/swap queries. Existing event listeners remain unchanged. |
| Educational Available | Callable actor employee lookup, legacy identity uniqueness check, bounded active-booking pages, then bounded future-session pages. |
| Educational Speaker | Callable actor employee lookup, legacy uniqueness check, and up to three activity queries in parallel. |
| My Educational Bookings | Callable actor lookup plus identity-scoped booking queries ordered by `startsAt`. |
| Access Requests | One `accessRequests`, `createdAt desc`, limit 100 query. |
| Swap Approvals | One `swaps`, `status == pending_supervisor`, limit 50 query and, for non-Operation users, one direct current on-call document read. These now run in parallel. |
| Broadcast preview | Callable scans bounded employee and notification-device sets on the backend. Client now coalesces the same target scope into one in-flight request. |
| `useEmployees` | One active-employees listener where used; one-time employee picker loads are bounded to 500. No additional listener was added. |
| `useRoster` | Existing current-upload lookup, direct roster documents/fallback query, shift-event listener, and booking listener. |
| `useRosterCalendar` | Existing cached month followed by direct roster documents, shift-event listener, booking listener, and published schedule merge. |

## 3. Confirmed Duplicate And Blocking Work

- App boot revalidated the cached employee, then `AppSessionProvider` immediately repeated the same employee load after the first Auth callback. The second load is now skipped only when boot verified the same Firebase UID.
- Mount and focus could request Educational Available/Speaker twice. Both use one screen-level request and the service-level keyed single-flight operation.
- Educational Home and the full Available screen used separate cache keys. The full screen now accepts the safe Home result as its initial display, then refreshes its own list in the background.
- Notification cached rows existed but `loading` stayed true until the Firestore listener completed. Cached rows now end initial blank loading immediately.
- Dashboard cold rendering waited for core coverage and unrelated enrichment. First content now depends only on current/next authoritative coverage; all existing remaining reads continue in the background.
- Swap Approvals performed its swap query and on-call lookup sequentially. They now execute in parallel with unchanged reads.

## 4. Production Measurements And Errors

Cloud Function log durations observed before editing:

| Operation | Observed duration |
| --- | ---: |
| `loadAvailableEducationalSessions` warm | 0.74-0.89 s |
| `loadAvailableEducationalSessions` cold | 2.42-5.08 s |
| `loadSpeakerEducationalActivities` physical app | 4.23-4.55 s |
| `loadMyEducationalBookings` physical app | 5.21-6.28 s |

The screen recording reports approximately 10-12 seconds for Educational Activities and approximately 12 seconds for Dashboard. No Android device was connected during this audit, so post-change physical-device timing must be collected from the new development-only `[PERF]` logs; no invented device measurement is reported.

Confirmed production errors:

- **Notifications temporarily unavailable:** the deployed `(default)` database has only the `recipientEmployeeId + createdAt` notification index. The canonical OR query also needs indexes for `recipientAuthUid`, `recipientEmployeeDocumentId`, and `recipientEmployeeIdExact`, each ordered with `createdAt`. Their absence is a Firestore `failed-precondition`, now shown distinctly as an index requirement.
- **Broadcast recipient preview unavailable:** Cloud Run logs show HTTP 401 responses while callable verification reports a valid authenticated request. `firebase-functions` 6.6.0 exposes top-level `https.onCall` as Gen2 `(request, response)`, while the affected handlers treated the second argument as callable context. Invocation normalization now supports the installed Gen2 shape and the existing legacy shape. The client also supplies its current ID token through the backend's existing fallback contract.
- **Dashboard blank spinner:** a cold load did not commit until all coverage and enrichment completed; a cold failure without cache left `loading=true`. Core current/next coverage now commits first, and unrecoverable cold failure ends loading with a scoped retry state.
- **Educational delay:** multiple callable actor/identity checks and collection queries are genuine backend latency; duplicate mount/focus requests and discarded cache amplified perceived delay. Requests are now coalesced and cached rows remain visible.

## 5. Loading And Overlay Audit

- No transparent application-wide touch blocker was found.
- The OTA update overlay is a visible full-screen modal only while its real update operation is active.
- `AppAlertProvider` uses a visible modal only while an alert is presented.
- Startup displays an explicit boot surface before navigation is mounted.
- Affected screen loading indicators are scoped to screen content. Access, Swap, Educational, Notifications, and Dashboard now preserve safe cached/previous rows during refresh.

## 6. Read Budget Before And After

| Path | Before | After |
| --- | ---: | ---: |
| Verified startup employee refresh | Boot refresh + immediate duplicate AppSession refresh | Boot refresh only; foreground policy remains |
| Educational mount + immediate focus | Up to two client requests per cache key | One keyed in-flight request |
| Dashboard first cold content | Waited for about 41 direct core documents before enrichment | Waits for at most 8 current/next coverage documents |
| Dashboard total cold reads | Existing coverage and enrichment reads | Unchanged; reads are staged, not added |
| Swap Approvals | Same two operations, sequential | Same operations, parallel |
| Access Requests | One query per load | Same; cached rows display during one background query |
| Notification listener | One canonical listener per identity lifecycle | Same; stable identity prevents same-user teardown/recreate |
| Broadcast same-scope preview | Could overlap | One keyed in-flight callable |

No Firestore listener, write, query shape, collection, rule, or index definition was added by this change.

## 7. Cache, Refresh, And Failure Recovery

- Cache/previous data is rendered immediately when it belongs to the current account/context.
- Refresh state no longer replaces valid content with a blank loading surface.
- Empty successful results resolve to empty UI states.
- Missing index, permission, unauthenticated session, and network failures have distinct user-facing messages.
- Access and Swap refresh failures preserve prior rows.
- Dashboard cold failure no longer renders fallback zero coverage and no longer spins indefinitely.
- Request sequence/mounted guards prevent stale Educational, Access, Swap, and Dashboard completions from committing after a newer request or unmount.
- Every modified loading path resets its loading/refresh state in its completion path.

## 8. Development Timing Contract

All added timing is development-only and contains no employee names, IDs, tokens, schedule content, or payload data:

```text
[PERF][screen-name][phase] start
[PERF][screen-name][phase] success durationMs=...
[PERF][screen-name][phase] failure durationMs=... code=...
```

Instrumented phases include app startup/revalidation, session refresh, notification identity/cache/listener/refresh, Dashboard core/enrichment, Educational callables/screen loads, Access Requests, Swap Approvals, Broadcast preview, employees, Home roster, and roster calendar.

## 9. Deployment Prerequisites And Remaining Risk

- The three missing canonical notification indexes must be created and reach `READY` before the canonical listener can fully recover in production. This audit did not deploy indexes.
- The changed callable handlers must be deployed selectively before their backend correction is live. This audit did not deploy Functions.
- Client cache/loading improvements require the normal app release or OTA decision outside this task. This audit did not publish an OTA or build.
- Physical-device before/after timings must be captured after release from the `[PERF]` logs. Backend log measurements above are the only measured production durations claimed here.

## 10. Acceptance Summary

- Valid cached content is retained while refreshing.
- Initial loading and refreshing are separate in affected screens.
- Empty/error completion no longer leaves the audited screens spinning indefinitely.
- Duplicate mount/focus and same-key requests are coalesced.
- Stale completions are ignored.
- Existing Firestore read shapes and listener counts are preserved; first-content dependencies are reduced.
- No Firebase deployment, EAS Update, or native build was performed.
