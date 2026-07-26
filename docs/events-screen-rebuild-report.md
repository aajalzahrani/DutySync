# DutySync Events Screen Rebuild Report

## Baseline And Safety

- Branch: `feature/events-workflow-display-1.28.84`
- Baseline commit: `ce332e729b5a24b27971d3a64d9092a5cee16782`
- Production data accessed: No
- Firestore writes performed during implementation: No
- Deploy, OTA, native build, stage, and commit: Not performed
- `firestore.rules`, native files, dependencies, app version, runtime, and build
  numbers: Unchanged

The protected `docs/firestore-read-amplification-report.md` has zero textual
diff and was not edited.

## Architecture

| Module | Responsibility |
| --- | --- |
| `app/events/eventTypes.ts` | Canonical Event types, constants, normalizer, IDs |
| `app/events/eventDateRange.ts` | Riyadh dates, presets, inclusive overlap, duration |
| `app/events/eventStatus.ts` | Presentation grouping and History classification |
| `app/events/eventFilters.ts` | Local filtering, complete search, dedupe, stable sorting, Today cache |
| `app/events/eventValidation.ts` | Core and conditional create validation |
| `app/events/eventWorkflow.ts` | Actor rules, transitions, scope, stale checks, action/deep-link guards |
| `app/events/eventQueryPagination.ts` | Pure query plans, global page planner, stream cursors and buffers |
| `app/events/eventDataSource.ts` | Firestore adapter, direct-ID read, transaction access |
| `app/events/eventSessionCache.ts` | Bounded screen-session cache and in-flight request coalescing |
| `app/events/eventOperationBudget.ts` | No-op production/test-injected operation accounting |
| `app/events/components/EventCard.tsx` | Virtualized list row presentation |
| `app/events/components/EventDetailsModal.tsx` | Details and decision surface |
| `app/events/components/EventsFilterModal.tsx` | Local filter controls |
| `app/events/components/EventsPeriodSelector.tsx` | Preset and custom period controls |
| `app/EventsScreen.tsx` | Screen orchestration and existing create flow |
| `functions/eventNotificationContract.js` | Recipient and specialized push contract |

The route remains `Events`. Existing navigation, Safe Area, session, schedule
consumers, and notification response coordinator remain in place.

## Query Completeness

Range plans apply both inclusive overlap boundaries on the Firestore server:

```text
startDate <= selectedRange.endDate
endDate >= selectedRange.startDate
```

The query orders by `startDate DESC`, `endDate ASC`, and document ID ASC before
the bounded page query. The local overlap check remains a defensive contract
check, not a mechanism for removing unrelated rows after the page limit.

The production fake-boundary test places one long overlapping Event behind more
than one page of newer nonoverlapping rows. Because the server plan excludes the
irrelevant rows before the limit, the long Event is returned. Boundary-touching,
containing, contained, and nonoverlapping cases are also covered.

This complete overlap query has two range fields. Firestore may bill both
document reads and index-entry reads; the synthetic tests measure only query
executions and returned documents. They do not measure production index entries
scanned. The first ordered range field controls the main scan boundary and the
other range condition may filter scanned entries. Query Explain remains a
required pre-OTA gate after indexes are Enabled.

## Historical Writer Proof And Legacy Handling

Repository history and full source search found two production writers:

- original Event creation in `app/EventsScreen.tsx`;
- dashboard quick Event creation in `app/OperationsDashboardScreen.tsx`.

Both always write `endDate`, `affectedDates`, and `employeeIdNormalized`.
No `shiftEvents` import, migration, bulk writer, or additional `addDoc`/`setDoc`
writer was found. A missing-`endDate` compatibility query is therefore not
included. The normalizer's duration/start fallback remains defensive for
already-loaded or directly-opened malformed records, but such a malformed
document is outside the proven range-query contract.

## Pending Review

Owner/Operation query only `pending_operation_review` with the approved
non-Absence Event types. Absence cannot consume the limited page.

For each normalized Line Manager scope chunk, Pending Review uses:

- one Leave-stage stream with `pending_line_manager_approval`;
- one exact Absence stream with `pending_operation_review`.

The Leave stream omits `eventType` because the production transition creates
that status only for the five approved Leave types. The defensive actionable
filter still rejects a malformed nonleave row. Non-Absence rows cannot consume
the Absence stream.

## Canonical Employee Matching

Managed IDs are normalized, deduplicated, sorted, and split into chunks of at
most 30. Range and Pending Review queries use `employeeIdNormalized`.
`employeeId` remains unchanged for visible display, including leading zeros.

The production-path smoke proves manager scope `1306` returns an Event stored as
`employeeId: "001306"` and `employeeIdNormalized: "1306"`, while an employee
outside scope is excluded.

## Cursor Pagination, Lazy Loading, And Cache

Events/History now have a global target of 30 and Pending Review has a global
target of 20. The limit is not applied independently to every Line Manager
stream. Each stream owns its query identity, ordered cursor, exhaustion flag,
in-flight flag, and buffered rows. Line Manager streams prime one document
each, then refill only a selected empty stream in batches of three.

The planner merges deterministic stream heads and refills only a stream that
can contribute to the requested global page. Firestore `startAfter` queries only
non-exhausted streams. Already-read buffers are consumed before another query,
so page one is not reread. Results append and deduplicate by Event ID; no hard
total ceiling exists.

Initial stream queries and grouped refills run through a concurrency-limited
runner with at most six active Firestore Event queries. A stream failure stops
new work, waits for active slots to release, and rejects the dataset load.

Only the visible Events range loads on mount. Pending Review loads on first
selection and is never queried for Supervisor. History is derived from the
matching cached range. Explicit `Load 30 more` and `Load 20 more` controls are
the only pagination triggers; the list has no `onEndReached` query.

The screen-session LRU holds five range periods, one Pending dataset, and twenty
direct Events. Cache keys include role, canonical user identity, normalized
manager-scope hash, dataset, and period. Local filters are excluded. Its
in-flight registry coalesces duplicate range, Load More, Pending, and direct
Event requests.

Manager scope is separate and shared at module/app-session lifetime through
`app/managerScopeCore.ts`. Events, Requests, and Bookings reuse one completed
result and in-flight Promise. The LRU is keyed by exact manager identity and
`includeSelf`, bounded to ten entries, and cleared by existing logout and
account-deletion paths.

## Read-Operation Matrix

| Action | Query/read behavior |
| --- | --- |
| Owner/Operation initial range | 1 query, at most 30 documents; Pending 0 |
| Supervisor initial range | 1 creator-scoped query, at most 30 documents; scope/Pending 0 |
| Line Manager cold initial range | Targeted scope `K + K*CD` queries; then global 30 across `C` normalized-ID streams |
| Line Manager warm reopen | Scope 0; range 0 while its Events period remains cached |
| Owner/Operation Pending first open | 1 actionable non-Absence query, at most 20 documents |
| Line Manager Pending first open | Global 20 across `S = 2C` streams; prime 1, refill 3, concurrency 6 |
| Load More | Manual only; buffers first, then cursor queries for contributing streams |
| Change period | One confirmed range key only; duplicate requests coalesce |
| Change tab/filter/search | 0 queries |
| Summary cards | 0 per-card queries |
| Pull refresh | Invalidate and reload active dataset only |
| Loaded Event deep link | 0 reads |
| Unloaded Event deep link | At most 1 direct document read |
| Approve/reject/cancel | 1 transaction read + 1 write |

There is no polling, timer, AppState refresh loop, per-card query, or listener.
The manager-scope coordinator adds no persistence, write, listener, timer,
automatic focus refresh, or AppState refresh.

## Active Today

Today is derived only from a complete loaded range that includes the Riyadh
calendar date or from a previously cached complete Today range. Opening a
future period first performs no background Today query and displays
`Active Today unavailable` with an em dash. A range that excludes Today cannot
overwrite a valid Today cache.

Create and decision actions patch already-loaded Today rows locally. Pull
refresh never fetches a second Today dataset. No count query or per-summary-card
query exists.

## UI, Validation, And Search

The main result surface is one vertical `FlatList` with Event document ID as
the stable key, header controls through `ListHeaderComponent`, guarded Load More
through `ListFooterComponent`, and `RefreshControl`. Horizontal chip rows and
modal content may still use `ScrollView`; there is no nested vertical list.

Field-level errors cover employee, Event type, date, duration, conditional
reason, support code, and hours. Correcting a field clears its error. Review
lists incomplete fields. Submit is disabled while invalid and the save path
still performs final validation. `affectedDates` is built from validated
normalized input only.

Local search covers employee name, original and normalized employee IDs, Event
type key and label, creator ID and name, Line Manager name, reason, notes,
shift, and area. It performs zero Firestore reads.

## Components And Modal Inventory

Extracted components:

- `EventCard`
- `EventDetailsModal`
- `EventsFilterModal`
- `EventsPeriodSelector`

The create modal remains in the screen to avoid changing its established
workflow. All components consume the central `ShiftEvent` and Event contracts;
there is no second local `ShiftEvent`, `EVENT_TYPES`, employee-ID normalizer, or
Event normalizer.

The explicit Events modal inventory is:

1. New Event: `onRequestClose` uses dirty-form close confirmation.
2. Custom Range: `onRequestClose` dismisses only the date picker.
3. Event Details: `onRequestClose` closes details safely.
4. Event Filters: `onRequestClose` closes filters safely.

No global `BackHandler`, custom Android full-screen pan, timer, or polling was
added. The navigation smoke inventories these surfaces directly instead of
using a fixed global modal count.

## Deep-Link Cleanup

The route Event ID is consumed once. A loaded Event opens without a read; an
unloaded Event performs at most one direct read. Missing and forbidden Events
clear `openedFromNotification`. A transient direct-read failure presents Retry.
Opening a normal Event card after a failed deep link clears all deep-link badge
and error state. Closing a successful detail preserves filters and range.

## Decision Safety

Approve, reject, and cancel retain confirmation, a per-Event in-memory action
lock, disabled controls, one Firestore transaction, status comparison, local
row patching, and conflict feedback. This prevents stale client overwrites but
does not claim server authorization beyond the unchanged current Rules.

## Notification Contract

`functions/eventNotificationContract.js` is used by production and tests.

- Leave, Overtime, and Time Owing notify the affected employee.
- Absence notifies the Line Manager.
- Code Change, Early Leave, Late Coming, and unknown types notify nobody.
- Notifications remain creation-only.
- `recipientEmployeeId`, legacy `userId`, and legacy `employeeId` are written.
- Production `pushContentForNotification` selects specialized Event content.
- No approval, rejection, cancellation, closure, reminder, or new recipient was added.

Exact future Function deploy targets:

- `syncEventNotificationsOnWrite`
- `sendPushOnNotificationCreated`

## Exact Final Indexes

| Index | Production query | Required | Old/new |
| --- | --- | --- | --- |
| `startDate DESC, endDate ASC` | Owner/Operation overlap range | Yes | New |
| `createdBy ASC, startDate DESC, endDate ASC` | Supervisor overlap range | Yes | New |
| `employeeIdNormalized ASC, startDate DESC, endDate ASC` | Line Manager overlap range | Yes | New normalized replacement |
| `status ASC, eventType ASC, createdAt ASC` | Owner/Operation actionable pending | Yes | New |
| `employeeIdNormalized ASC, status ASC, createdAt ASC` | Line Manager collapsed Leave stage | Yes | New |
| `employeeIdNormalized ASC, status ASC, eventType ASC, createdAt ASC` | Line Manager exact Absence stage | Yes | New normalized replacement |

The explicit document ID query order supplies the cursor tie-breaker. No
explicit document-name field is needed in the JSON composite definition.
Obsolete `employeeId` composites were removed. Indexes were not deployed.

## Automated Validation

Dedicated tests:

- `scripts/events-workflow-smoke.ts`
- `scripts/events-data-source-pagination-smoke.ts`
- `scripts/events-firestore-operation-budget-smoke.ts`
- `scripts/event-notification-contract-smoke.js`
- `scripts/navigation-back-gesture-smoke.ts`

The data-source test executes the production query-plan and pagination helpers
through a fake boundary. It does not access Firestore or production data.

Final automated results:

| Validation | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npx expo-doctor` | Pass, 18/18 |
| Events workflow | Pass, 23 |
| Events data source/pagination | Pass, 37 |
| Events Firestore operation budget | Pass, 143 |
| Event notification contract | Pass, 21 |
| Navigation back/gesture | Pass, 52 |
| OTA update manager | Pass, 37/37 |
| Notification device registration | Pass, 41/41 |
| Firestore read amplification | Pass, 50/50 |
| Home Next Duty | Pass, 23/23 |
| Apple account deletion | Pass, 23/23 |
| Dashboard context | Pass, 26/26 |
| Dashboard supervisors | Pass, 17/17 |
| Scheduling | Pass, 113 registered smoke tests |
| Notification/swap reliability | Pass, 30/30 |
| `node --check functions/index.js` | Pass |
| `node --check functions/eventNotificationContract.js` | Pass |
| `git diff --check` | Pass |

`notification-reliability-smoke.js` passed all functional assertions reached,
then stopped only at its intentional narrow tracked-worktree allowlist because
the uncommitted Events task changes `app/EventsScreen.tsx`,
`functions/index.js`, and `scripts/navigation-back-gesture-smoke.ts`. Its
allowlist was not broadened. It is expected to pass normally after the intended
Events changes are reviewed and committed. Complete output is captured in the
external review package.

## Manual Acceptance Still Required

The following were not claimed as completed:

- Owner, Operation, Line Manager, Supervisor, and notified-employee accounts;
- Android gesture and three-button navigation, iPhone, and iPad where available;
- all presets, Custom range, multi-day overlap, pagination, filters, and search;
- all create types and validation errors;
- decision double-taps and stale conflicts;
- exact push recipients, silence rules, and in-app alert;
- loaded, unloaded, forbidden, missing, and transient-failure deep links;
- immediate pre-approval schedule impact;
- empty/error states and legacy optional-field display.

## Delivery Decision

`OTA_PLUS_FUNCTIONS_AND_INDEX_DEPLOY`

Future release order after review approval:

1. Deploy the six exact indexes and wait until enabled.
2. Run the documented seven-query Query Explain gate with explicit approval.
3. Deploy only
   `functions:syncEventNotificationsOnWrite,functions:sendPushOnNotificationCreated`.
4. Publish the client OTA only to the compatible `1.28.84` runtime/channel.

No native build is required because native files, app configuration, and
dependencies are unchanged.

## Remaining Risks

- Manual multi-role/device acceptance remains required.
- Firestore Rules remain broad and unchanged; transaction checks are stale-write
  protection, not a new server authorization boundary.
- The five indexes must be fully built before the OTA uses the final queries.
