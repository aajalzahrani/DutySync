# Firestore Read Amplification Audit

## 1. Audit Result

The repository proves three client-side read amplifiers:

1. `NotificationProvider` attached the canonical notification listener and immediately ran a three-query refresh containing the same canonical query. The listener initial delivery and `getDocs` therefore loaded the canonical source twice.
2. `useRoster` and `useRosterCalendar` read every selected `employeeRosters` document with `getDoc`, then attached document listeners to the same references. Every listener supplied another initial delivery.
3. Both roster hooks could finish asynchronous setup after their effect had been cleaned up. That race could attach account-specific listeners after logout, employee change, month change, or unmount.

Those paths are corrected. They are exact source-proven contributors, but available evidence does not prove that they alone caused the complete production Usage increase. Firebase Console Usage cardinality was not available, and production Firestore documents were not queried.

No duplicate Firebase initialization, simultaneous duplicate notification listener, nested listener, unbounded listener recreation, or Firebase Function feedback loop was proven. Read-only Function logs showed normal scheduled invocations ending successfully, not retry storms.

## 2. Repository Baseline

- Branch: `master`
- Audited HEAD: `8a905b915648b8025897bc8b3ec343dbd4b6fca7`
- HEAD subject: `Fix next duty selection and prepare 1.28.83`

Initial tracked modifications, preserved and not edited by this task:

- `android/app/build.gradle`
- `android/app/src/main/AndroidManifest.xml`

Initial untracked protected items were preserved exactly: `audit-input-period5/`, `audit-output/`, the existing Android/notification/dashboard audit reports, extracted APK/dump files, and the existing audit/diagnostic scripts shown by the initial `git status --short`.

## 3. Firebase Initialization Inventory

| Runtime | File | Initialization | Result |
|---|---|---|---|
| Mobile | `app/firebaseConfig.ts:19` | `initializeApp(firebaseConfig)` | One default app |
| Mobile | `app/firebaseConfig.ts:21` | `getFirestore(app)` | One exported Firestore instance |
| Mobile | `app/firebaseConfig.ts:23-39` | React Native Auth with AsyncStorage persistence and fallback | One Auth instance |
| Mobile | `app/firebaseConfig.ts:41` | `getFunctions(app)` | One Functions instance |
| Functions | `functions/index.js:53` | `admin.initializeApp()` | One Admin app |

No active client use of `initializeFirestore`, compatibility `firebase.firestore()`, `connectFirestoreEmulator`, IndexedDB persistence, `persistentLocalCache`, `memoryLocalCache`, or custom long-polling was found. Local audit scripts have their own initialization but are not imported by the app runtime.

## 4. Complete Client Read Inventory

Static inventory of active `App.tsx` plus `app/**/*.ts(x)` found 67 `getDoc` call sites, 87 `getDocs` call sites, 20 `onSnapshot` call sites, and one `runTransaction` call site. A call-site count is not a billed-document count: a query can return zero to its configured limit, and a listener charges according to delivered documents and reconnect behavior.

### Startup and Home

| Owner | Source and bound | Trigger and lifecycle | Audit classification |
|---|---|---|---|
| Root boot | `App.tsx:306`, `settings/appVersionControl` (1 doc) | App bootstrap | Required version validation |
| Root boot | `App.tsx:361-376`, employee direct ID then email/staff email queries, each query `limit(1)` | Cached-user boot | Confirmed minor duplication with session validation, retained because the two owners enforce different boot/auth boundaries |
| Session | `AppSessionContext.tsx:37-58`, auth UID `limit(1)`, direct candidate docs until match, email `limit(1)` | Auth restore/sign-in; foreground after five-minute throttle | In-flight deduplicated at `refreshInFlightRef`; no listener |
| Notifications | `NotificationProvider.tsx:132-201`, canonical/legacy queries `limit(pageLimit)`, default 50 | Authenticated provider mount, pagination, manual refresh | Canonical startup duplication corrected; one canonical listener retained; two legacy compatibility queries retained |
| Roster metadata | `currentRosterUploads.ts:140-221` | First roster consumer, 60-second module cache | 4 top-level + 12 adjacent-period direct docs + 0-4 latest refs; in-flight promise already deduplicates concurrent callers |
| Home roster | `useRoster.ts:593-694` | Home mount or employee change | Metadata, fallback roster query `limit(60)`, direct document listeners, event listener `limit(40)`, booking listener `limit(80)` |
| Home requests | `HomeScreen.tsx:113-164`, own requests `limit(12)` | Mount, focus, foreground, and effect rerun; 60-second AsyncStorage freshness guard | Strongly supported repeat path; not changed because focus/freshness behavior is user-visible |
| Home Load Stats context | `HomeScreen.tsx:92-111,395-412` | Mount, focus, foreground, today-shift dependency change | Four `rosterUploads` docs plus one `shiftStaffAdjustments` doc |
| Home orientee hero | `HomeScreen.tsx:183-215` | Employee/today shift change | Four `rosterDailyCoverage` docs |
| Personnel card | `personnelFileService.ts:185-226,265` | Home/Profile load and focus | Settings doc, direct file doc, bounded normalized/raw fallbacks where needed |

`HomeScreen.tsx:69-86` depends on employee, role/orientee flags, and `todayShift.date/rosterType/shiftCode`. A roster resolution can rerun the effect and its remote loaders. Focus and AppState also invoke the same loaders. This is a source-proven repeat mechanism, but actual duplication depends on cache timing and shift resolution. It was not modified because separating these concerns safely is broader than the two exact duplicate-transport fixes.

### Dashboard, Requests, and Operational Screens

| Owner | Reads/listeners | Cardinality and trigger |
|---|---|---|
| Operations Dashboard | `OperationsDashboardScreen.tsx:549-550,1000-1135,1569,1634,1895,1940,2109,4022-4023` | Summary/settings docs; coverage docs by date/type; adjustments by shift; four upload docs; on-call docs by date; bounded employees; requests `limit(200)` and swaps `limit(160)`; invoked by dashboard loader/focus/manual refresh |
| Dashboard event listener | `OperationsDashboardScreen.tsx:264-288` | One `shiftEvents` query per visible date, each `limit(120)`; ignores initial callback for reload purposes; cleanup unsubscribes all when the date key changes/unmounts |
| Load Stats | `LoadStatsScreen.tsx:137`, `loadStats/loadStatsFirestoreService.ts:8` | Settings and context coverage docs on screen load/refresh; no listener |
| Requests screen | `RequestsScreen.tsx:120-185,206,219` | Role-dependent request listeners: employee `limit(50)`, manager chunks `limit(80)`, management status queries `limit(60)`; swap approvals `limit(60)`; all listener arrays cleaned up |
| Generic request hook | `useRequests.ts:116-125` | Employee-filtered or all-request listener without a limit; effect cleanup present |
| Swap hooks/screens | `useSwaps.ts:94-200`, `SwapInboxScreen.tsx`, `SwapApprovalsScreen.tsx`, `SwapRequestScreen.tsx`, `swapSchedule.ts` | Three role/user listeners without limits; inbox one-time queries up to 500/50/30; schedule roster queries up to 80; hook cleanups present |
| Bookings | `BookingsScreen.tsx:85-128,701`, `bookingScheduleImpact.ts:91-111` | Scoped chunks up to 40/80, management employees 700/bookings 120, own bookings 40, period bookings 300, settings doc |
| Events | `EventsScreen.tsx:1128-1200` | Event queries up to 80 or chunked 50; coverage doc; bounded employee fallbacks |
| Operations Portal | `OperationsPortalScreen.tsx:226-348` | Requests 150, bookings 150, swaps 80, access requests 80, active employees 700; screen load/refresh |
| Access/report screens | `AccessRequestsScreen.tsx:72`, `ReportsScreen.tsx:16`, `SwapApprovalsScreen.tsx:92` | Access 100, reports requests 120, swap approvals 50 |

### Directory, Admin, Equipment, and Scheduling

| Family | Files and behavior |
|---|---|
| Employee directory/admin | `EmployeeManagementScreen.tsx`, `managerScope.ts`, `staffDirectoryService.ts`, `orienteeDirectoryService.ts`, `useEmployees.ts`: exact ID reads, bounded searches, manager scope up to 700, and one potentially wide active/all employee listener in `useEmployees` |
| Settings/resources | `adConfig.ts`, `IdealSettingsScreen.tsx`, `NewRequestScreen.tsx`, `RequestSettingsScreen.tsx`, `useRequestPolicy.ts`, `ResourceTableScreen.tsx`: direct settings/resource docs; primary then legacy fallback where coded |
| Personnel/export | `personnelFileService.ts`, `ProfileGroupDetailScreen.tsx`, `OfficialScheduleExportModal.tsx`, `officialScheduleExport.ts`: bounded personnel fallbacks, settings, employees up to 700, and coverage docs per export date/type |
| Equipment | `respiratoryEquipmentService.ts`: five master-data queries each `limit(200)`, bounded device/report/history/search queries, and direct-document validation around writes; feature-screen only |
| Scheduling production | `schedulingOwnerWorkflowRuntime.ts`, `schedulingPublishedCalendar.ts`, `schedulingProfileService.ts`, `schedulingRepository.ts`, `schedulingOwnerWorkflowService.ts`: paginated collections (mostly 200/400), explicit draft/version/active-period docs, chunk reads, and transaction validation; Schedule Builder workflow only |
| Scheduling emulator | `schedulingEngine/emulatorDraftIoExecution/emulatorDraftIoAdapter.ts` | Emulator-only draft reads; not a normal mobile startup path |
| Roster import modal | `components/RosterImport.tsx:294-350,1445,1655,1976` | Settings doc listener and recent sync-events listener `limit(6)` only while modal/tab is visible, plus import validation reads |

## 5. Listener Inventory and Lifecycle

| Listener | Initial maximum | Reattachment owner | Cleanup | Finding |
|---|---:|---|---|---|
| Notification canonical | 50, then 50 more per page increment | Employee, demo flag, page limit | Returns unsubscribe; logout/employee change cleans old effect | One listener; duplicate startup `getDocs` removed |
| Home roster docs | R direct refs, normally 4-12 | Normalized employee only | Batched unsubscribe; new mounted guards prevent late attachment | Initial direct reads removed; real-time retained |
| Home shift events/bookings | 40 / 80 | Normalized employee only | Same effect cleanup | No duplicate listener found |
| Calendar roster docs | M refs, normally 4-12 for viewed range/current metadata | Employee/month/range | Batched unsubscribe plus load sequence invalidation | Initial direct reads removed; stale setup blocked |
| Calendar events/bookings | 80 / 80 | Employee/month/range | Ref array cleanup | No duplicate listener found |
| Dashboard shift events | Up to 120 per visible date | Stable joined visible-date key | Unsubscribe array | Can be wide, but deliberate real-time source |
| Requests and swaps | Limits described above; some generic hooks unbounded | Role/user/status | Each effect returns unsubscribe(s) | No leak proven in inspected owners |
| Employees/audit/leave/system | Employees potentially whole collection; audit unbounded per request; one employee doc; one config doc | Hook arguments | Each effect returns unsubscribe | `useLeaveBalances` may write a missing default once; `useSystemStatus` may reopen once; neither is an indefinite loop |
| Roster import settings/events | 1 / 6 | Modal visibility/tab | Cleanup on visibility/tab effect | Not startup |

No listener is created inside another snapshot callback. Data callbacks in the corrected roster helper recompute local state but perform no Firestore reads. Notification and roster document changes do not alter their effect dependencies and therefore do not recreate listeners.

## 6. Functions Read Inventory

The deployed export list was obtained with authenticated, read-only Firebase CLI commands. No Firestore documents were queried.

| Export/family | Trigger and reads | Loop/risk result |
|---|---|---|
| `finalizeSwapDecision` | Callable; transaction reads swap, on-call, two roster queries, notification refs, then final swap validation | Bounded and idempotent; no self-trigger |
| Notification-device callables | `registerNotificationDevice`, `setNotificationDeviceEnabled`, `disableCurrentNotificationDevice`; bounded device/employee lookups | User-triggered; no loop |
| `syncNotificationDevicesOnEmployeeAccessChange` | Employee `onWrite`; only queries/disables devices when access becomes blocked | Writes devices, not employee; no self-loop |
| Account/access callables | `activateEmployeeAccount`, `resetEmployeeTemporaryPassword`, `deleteEmployeeAccount`, `deleteMyAccount`, `submitAccessRequest`, `reviewAccessRequest` | Bounded identity/access/private-data reads; callable only |
| Notification callables | `markNotificationRead`, `previewBroadcastRecipients`, `sendBroadcastNotification`, clear-alert callable/HTTP | Mark reads notification/summary refs; broadcast preview may read up to 1500 employees/devices; user/admin triggered |
| `notifyOrienteeTrainerAssignmentChanged` | Manual assignment `onWrite`; bounded employee resolution and deterministic notification check | Writes notification; does not rewrite assignment |
| `syncEventNotificationsOnWrite` | `shiftEvents/{id}` `onWrite`; creation path sends notifications | Current follow-up field sync is no-op; notification writes do not retrigger shift event |
| `dailyEventFollowUpReminders` | Daily 10:00 Riyadh | Disabled and returns before reads |
| `dailyOrienteeEducationMatchingReminder` | Daily 06:00; four coverage docs, optional manual assignment query `limit(200)`, two deterministic notification reads per 9D recipient | Scheduled bounded fan-out; can run with apps closed; no recursive trigger |
| `sendPushOnNotificationCreated` | Notification `onCreate`; notification summary transaction, employee/device lookups up to 100, receipt writes | Updates same notification, but trigger is create-only; no update loop |
| `processPushDeliveryReceipts` | Every 30 minutes; pending `limit(100)` plus completed `limit(100)` | Up to 200 query results per run even with apps closed; retry capped at 5; read-only logs showed normal `ok` completion |
| OneDrive functions | `requestOneDriveScheduleSync`, `importScheduleManually`, `oneDriveScheduleWebhook`, `processOneDriveScheduleSyncQueue` | Settings/job/workbook import reads; queue schedule 08:00-16:00 every two hours, stale jobs `limit(50)`, queued `limit(12)`, processes at most 4 | Can run with apps closed; logs showed expected scheduled runs and `ok`, not a retry loop |
| Dashboard summaries | Request/swap `onWrite`; one summary doc read each write, initial one-time full requests/swaps rebuild only when initialization metadata is absent | Writes `summaries/dashboard_current`, not request/swap; no self-loop |

Read-only logs observed `processPushDeliveryReceipts` at the intended 30-minute cadence and `processOneDriveScheduleSyncQueue` at its intended schedule. The sampled invocations completed successfully. This proves scheduled reads continue while apps are closed, but it does not provide Firestore document-read cardinality or establish them as the production spike source.

## 7. Known Suspect Classification

| Suspect | Classification | Evidence |
|---|---|---|
| Canonical notification listener plus startup query | Confirmed major read amplifier when notification query has many rows | Same `recipientEmployeeId` query in listener and immediate refresh; mock proves two source executions before and one after |
| Direct roster reads followed by listeners | Confirmed major read amplifier proportional to selected document refs | Same refs passed to `getDoc` and `onSnapshot`; corrected helper mock proves one initial listener delivery only |
| Late roster listener attachment after cleanup | Confirmed listener leak race | Async setup previously had no post-await mounted/sequence guard; cleanup could run before assignment of unsubscribers |
| Root and session employee validation | Confirmed minor duplicate | Both can execute in one authenticated boot, but enforce different boot/auth boundaries; no security-safe merge attempted |
| Home shift/focus/AppState reruns | Strongly supported repeat path | Explicit dependencies and handlers call the same remote loaders; exact repeat count depends runtime timing/cache |
| `currentRosterUploads` fan-out | High fixed read cost, duplication ruled out for concurrent callers | 16-20 direct lookups per uncached discovery; existing `cachedPromise` and 60-second cache share concurrent work |
| Duplicate Firebase initialization | Ruled out | One mobile app/Firestore instance and one Admin initialization |
| Simultaneous duplicate notification listeners | Ruled out | One listener effect with returned unsubscribe |
| Function feedback loop/retry storm | Ruled out in source and sampled logs | Trigger writes target different collections or create-only documents; sampled scheduled runs ended `ok` |
| Multiple devices/sessions | Possible | Cannot be measured from source or CLI logs used here |

## 8. Exact Corrections

### Notification startup

`app/firestoreReadPolicy.ts:88` now executes a canonical/legacy read batch with an `includeCanonical` policy. `NotificationProvider.tsx:207` calls the automatic startup refresh with `includeCanonical: false`; its canonical listener remains the initial/live source. `canonicalReadyRef` keeps loading/publishing behavior gated until that canonical source has delivered, so an earlier legacy response cannot briefly replace the visible canonical rows. Manual `refresh()` still defaults to all three intended queries exactly once.

### Roster initial delivery

`subscribeInitialSnapshotBatch` at `app/firestoreReadPolicy.ts:14` attaches one listener per direct roster document, applies all first snapshots, publishes the initial batch once, and treats later snapshots as real-time changes. `useRoster.ts:649` and `useRosterCalendar.ts:370` use this production helper. The prior direct `getDoc` arrays are gone.

Fallback `employeeRosters` queries remain because they discover legacy/noncanonical roster document IDs that cannot be represented by the known direct refs. Event and booking listeners remain unchanged.

### Cleanup and stale setup

`useRoster` checks its `mounted` flag after roster metadata, cache, and fallback awaits before it can attach listeners. Calendar uses `loadSequenceRef` at `useRosterCalendar.ts:283-430` to invalidate earlier month/employee loads and prevent stale setup or stale loading-state commits. The batch unsubscribe also resolves pending initialization so cleanup cannot leave an awaiting task suspended.

## 9. Scenario Read Model

Symbols: `C` = canonical notification documents delivered, 0-50; `L` = two legacy notification query results, 0-100 total; `R` = Home direct roster refs, normally 4-12; `M` = Calendar direct roster refs, normally 4-12; `F` = fallback roster query results, 0-60; `E` = event results, 0-40 Home/0-80 Calendar; `B` = booking results, 0-80. Firestore may impose minimum query charges and reconnect charges; these are source-level estimates, not console billing measurements.

| Scenario | Before | After | Change |
|---|---|---|---|
| A. Cold Home | Notification: listener `C` + duplicate query `C` + legacy `L`. Roster: `R` direct reads + `R` listener initial deliveries + `F/E/B`. Other root/Home reads unchanged. | Notification: listener `C` + legacy `L`. Roster: `R` listener initial deliveries + `F/E/B`. | Removes 1 `getDocs` SDK call and approximately `C` delivered docs; removes `R` direct `getDoc` calls. Listener attachments unchanged. |
| B. Idle Home five minutes | Active notification, roster, event, booking listeners; reads only for server changes/reconnects | Same | No periodic client query added or removed |
| C. Background/foreground | Session revalidation after five-minute throttle; Home request/Load Stats/personnel refresh; device registration callable; existing listeners remain mounted | Same | No claimed reduction |
| D. Home-Dashboard-Profile-Home | Dashboard first load/listeners plus Home focus loaders | Same | No claimed reduction; tab-specific reads remain |
| E. Explicit notification refresh | Three query calls: canonical + two legacy | Same three calls | Manual freshness semantics preserved |
| F. Sign out/sign in | Old asynchronous roster setup could attach after cleanup; new sign-in attaches normal new sources | Old setup cannot attach after cleanup; new sign-in pays one normal initial set | Leak race removed; normal reads unchanged |
| G. One notification change | One canonical listener delivery for changed matching doc | Same | Real-time behavior preserved |
| H. One roster document change | One active document listener delivery then local recompute | Same | Real-time behavior preserved |
| First Calendar open | `M` direct reads + `M` listener initial deliveries | `M` listener initial deliveries | Removes `M` direct `getDoc` calls; attachments unchanged |

The defensible percentage reduction is 50% for each duplicated source itself: canonical startup was listener + query and is now listener only; each direct roster ref was direct read + listener initial delivery and is now listener only. A whole-session percentage cannot be calculated without actual query result sizes, cache state, reconnects, and active user/device counts.

## 10. Business and I/O Safety

- Next Duty and Nearest Off/Leave selectors were not edited.
- Dashboard, Coverage, Load Stats, supervisor selectors/card, account deletion, login, activation, roles, and release metadata were not edited.
- No Firestore query filter, collection name, document shape, write, transaction, listener query, or listener count was added.
- Notification manual refresh and real-time arrival remain available.
- Home and Calendar roster real-time updates remain available.
- Functions source was not changed.
- Production Firestore access performed: No.
- Firebase deployment performed: No.
- EAS Update/build performed: No.
- Stage/commit performed: No.

## 11. Files Changed by This Task

- `app/firestoreReadPolicy.ts` (new production helper)
- `app/notifications/NotificationProvider.tsx`
- `app/useRoster.ts`
- `app/useRosterCalendar.ts`
- `scripts/firestore-read-amplification-smoke.ts` (new mocked smoke)
- `docs/firestore-read-amplification-report.md` (this report)

## 12. Validation

| Command | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npx tsx scripts/firestore-read-amplification-smoke.ts` | 15/15 passed |
| `npx tsx scripts/home-next-duty-smoke.ts` | 23/23 passed |
| `npx tsx scripts/schedule-code-contract-smoke.ts` | 58/58 passed |
| `npx tsx scripts/dashboard-context-smoke.ts` | 26/26 passed |
| `node scripts/notification-reliability-smoke.js` | 25/25 passed |
| `node scripts/notification-swap-reliability-smoke.js` | 30/30 passed |
| `npx tsx scripts/apple-account-deletion-smoke.ts` | 30 checks passed |
| `npx tsx scripts/dashboard-supervisors-card-smoke.ts` | 17/17 passed |
| `npx expo-doctor` | 18/18 passed |

Final `git diff --check` is recorded after this report in the final response.

## 13. Remaining Risks and Owner Console Checks

1. Compare Firestore Usage document reads by time with all app processes closed, then one controlled cold launch, five idle minutes, one background/foreground, and one tab round trip.
2. Compare the same window with Function invocation counts for `processPushDeliveryReceipts` and `processOneDriveScheduleSyncQueue`.
3. Inspect Function error/retry logs for non-`ok` attempts and repeated event IDs; sampled logs here did not show a storm.
4. Compare active authenticated devices/sessions. Multiple installed sessions multiply all listener initial deliveries and cannot be inferred from repository source.
5. Record notification query result counts and direct roster ref counts on a non-production emulator fixture if a precise whole-session percentage is required.
6. Treat the wide `useEmployees`/generic request/swap listeners and Home focus/AppState loaders as separate future audits; do not narrow them without confirming UI requirements.

## 14. Rollback

No data migration or server rollback is needed. Before any release, the task can be rolled back by restoring only the three modified tracked app files and removing only `app/firestoreReadPolicy.ts`, `scripts/firestore-read-amplification-smoke.ts`, and this report. Protected Android and pre-existing untracked files must remain untouched.
