# Events Firestore Operation Budget

## Scope And Evidence

This report models the production Events client and Event notification
Functions from repository source and deterministic fake-boundary tests. It did
not access production Firestore, invoke production callables, run Query Explain,
deploy indexes or Functions, publish an OTA, or perform a native build.

The test-injected recorder in `app/events/eventOperationBudget.ts` is a no-op in
production and performs no network call, timer, log, or Firestore write.

## Fan-Out Correction

The previous Line Manager Pending planner created five exact Leave streams and
one Absence stream per normalized-ID chunk. It initialized all `6C` streams
through unbounded `Promise.all` with a three-document request. At the maximum
current scope, `C = 24`, that meant 144 simultaneous query plans and up to 432
initial requested documents before selecting 20 rows.

The corrected plan uses two streams per chunk:

1. Leave stage:
   `employeeIdNormalized in <chunk>` and
   `status == pending_line_manager_approval`.
2. Absence:
   `employeeIdNormalized in <chunk>`,
   `status == pending_operation_review`, and
   `eventType == absence`.

Every production transition into `pending_line_manager_approval` is produced
only when Owner/Operation approves one of the five Leave types. The screen still
applies `selectActionableEvents`, so a malformed nonleave document carrying that
status is not actionable.

## Executable Stream Mathematics

Definitions:

- `M`: unique normalized managed employee IDs.
- `C = ceil(M / 30)`: normalized-ID chunks.
- `S_range = C`.
- `S_pending = 2C`.
- `Q = 1`: initial prime request size per Line Manager stream.
- `B = 3`: refill request size.
- `P_range = 30`.
- `P_pending = 20`.
- `R`: refill query executions after priming.
- `K`: retained documents, at most `P`.
- `D_prime`: documents returned by priming.
- `D_refill`: documents returned by refills.

The executable relations are:

| Measure | Exact relation | Conservative bound |
| --- | --- | --- |
| Initial query executions | `S` | `S` |
| Initial returned documents | `D_prime <= S * Q` | `S` |
| Refill query executions | `R` | `R <= P - 1` |
| Total query executions | `S + R` | `S + P - 1` |
| Refill returned documents | `D_refill <= B * R` | `B(P - 1)` |
| Total returned documents | `D_prime + D_refill` | `S + B(P - 1)` |
| Buffered documents | `D_prime + D_refill - K` | for a full page, `S + B(P - 1) - P` |
| Maximum simultaneous Event queries | measured active boundary calls | 6 |

These are conservative bounds for the executable algorithm. They replace the
invalid prior claim `P + S(B - 1)`. That old claim did not include the fact that
the previous implementation first requested `S * B` documents. It happens not
to underestimate the initial request at `C = 1` or `C = 3`, but it does
underestimate at `C = 10` and `C = 24`; all four cases are regression-tested.

Owner, Operation, and Supervisor have one stream and continue to use one query
with the full global target. The one-document prime applies to Line Manager
streams, including `C = 1`.

## Controlled Concurrency

`runWithConcurrencyLimit` starts at most six query-boundary calls. It is used
for range priming, Pending priming, and any group of simultaneously refillable
streams. A selected stream refill remains a single awaited query.

On failure, workers stop taking new streams, already-running calls settle, all
slots release, and the dataset loader rejects once with a controlled error.
There is no timer, polling, listener, or cancellation claim.

## Synthetic Measurements

The fake boundary includes dense range rows, all five Leave types, Absence,
normalized IDs, leading-zero source IDs, independent cursors, and concurrency
instrumentation.

### Range

| M | C / streams | Prime docs | Queries | Returned | Retained | Buffered | Max concurrency |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 1 | 1 | 11 | 31 | 30 | 1 | 1 |
| 61 | 3 | 3 | 13 | 33 | 30 | 3 | 3 |
| 300 | 10 | 10 | 20 | 40 | 30 | 10 | 6 |
| 700 | 24 | 24 | 34 | 54 | 30 | 24 | 6 |

### Pending Review

| M | C / streams (`2C`) | Prime docs | Queries | Returned | Retained | Buffered | Max concurrency |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 1 / 2 | 2 | 9 | 23 | 20 | 3 | 2 |
| 61 | 3 / 6 | 6 | 13 | 27 | 20 | 7 | 6 |
| 300 | 10 / 20 | 20 | 27 | 41 | 20 | 21 | 6 |
| 700 | 24 / 48 | 48 | 55 | 69 | 20 | 49 | 6 |

At maximum scope, the initial Pending prime is exactly 48 available heads, not
432. Total returned documents are 69 in the synthetic distribution because
selected streams are refilled to preserve globally correct ordering; 49
already-read rows remain buffered for the next manual page.

## Cursor, Buffer, And Correctness Contract

- Every stream owns query identity, cursor, exhaustion, in-flight state, and
  buffered rows.
- Prime establishes one sorted head from every open Line Manager stream.
- The production query comparator merges stream heads deterministically.
- When a selected head empties its stream, only that stream is refilled.
- Refill extras are retained in pagination state.
- Load More consumes buffers before querying and never rereads page one.
- Exhausted streams are skipped.
- Event IDs are deduplicated.
- All five Leave types remain actionable through the collapsed Leave stage.
- Absence remains separate.
- Non-Absence `pending_operation_review` rows never enter the LM Absence stream.
- A malformed nonleave LM-stage row is rejected by the defensive client check.
- There is no hard result ceiling.

## Lazy Loading And Cache

- Mount loads only the visible range.
- Pending Review loads only after explicit selection.
- Supervisor performs zero Pending and manager-scope queries.
- History reuses the matching range.
- Active Today runs no background query.
- Local filters, search, and custom date edits perform zero reads.
- Manual `Load 30 more` and `Load 20 more` are the only pagination controls.
- Explicit refresh invalidates only the active dataset.
- Identical Event dataset requests are coalesced in one screen-session registry.
- Cache bounds remain: five ranges, one Pending dataset, twenty direct Events,
  twelve suggestion sets, twenty-four coverage documents, and twenty employee
  lookups.

Line Manager scope now uses the shared app-session coordinator in
`app/managerScopeCore.ts`. It no longer scans up to 700 active employee
documents. Cold resolution targets `lineManagerId`, `lineManagerEmployeeId`,
and the supported legacy `lineManager` fallback, then performs targeted
second-level `in` queries. Warm Events, Requests, and Bookings calls execute
zero scope queries. Query executions and returned employee documents are
separate costs; see `docs/manager-scope-read-budget.md`.

## Range Query Cost Honesty

Range completeness remains:

```text
startDate <= rangeEnd
endDate >= rangeStart
```

This query has multiple range fields. Firestore can bill both document reads
and index-entry reads. The synthetic tests measure query executions and
returned documents only; they do not measure production index entries scanned.
The first ordered range field controls the main index-scan boundary, while the
other range condition may filter after index entries have been scanned.

The complete overlap query is intentionally preserved. No cheaper incomplete
filter, second compatibility query, or `affectedDates` Today strategy is
activated.

## Client Mutation Budget

| Action | Transaction reads | `shiftEvents` writes | Other client writes | Automatic refetch |
| --- | ---: | ---: | ---: | ---: |
| Create Event | 0 | 1 | 0 | 0 |
| Approve | 1 | 1 | 0 | 0 |
| Reject | 1 | 1 | 0 | 0 |
| Cancel | 1 | 1 | 0 | 0 |

No counter, summary, audit, analytics, or cache document write is added.

## Notification Accounting

### Event Notification Creation

`syncEventNotificationsOnWrite` returns before recipient work for every Event
update. Eligible creation uses one deterministic notification transaction and
creates at most one notification document. `recipientEmployeeId`,
`employeeId`, and `userId` are in that original write. Duplicate trigger
execution creates zero additional notification documents.

Silent Code Change, Early Leave, and Late Coming create zero notification
documents and attempt no push.

### Existing General Delivery Pipeline

`sendPushOnNotificationCreated` remains a separate existing pipeline. It may:

- transact the unread summary and notification counted marker;
- resolve the employee through its existing bounded fallback;
- query `notificationDevices` once with limit 50;
- write delivery status;
- create receipt records for accepted push tickets;
- later process receipt status.

The complete notification pipeline is therefore not described as one total
write. The Events rebuild adds no new general-delivery write and does not change
device eligibility, receipt behavior, or notification recipients.

## Final Composite Indexes

| Fields | Exact query | Roles | Dataset |
| --- | --- | --- | --- |
| `startDate DESC, endDate ASC` | Global inclusive overlap | Owner, Operation | Range/History |
| `createdBy ASC, startDate DESC, endDate ASC` | Creator plus overlap | Supervisor | Range/History |
| `employeeIdNormalized ASC, startDate DESC, endDate ASC` | Scoped overlap | Line Manager | Range/History |
| `status ASC, eventType ASC, createdAt ASC` | Actionable non-Absence | Owner, Operation | Pending |
| `employeeIdNormalized ASC, status ASC, createdAt ASC` | Collapsed Leave stage | Line Manager | Pending Leave |
| `employeeIdNormalized ASC, status ASC, eventType ASC, createdAt ASC` | Exact Absence stage | Line Manager | Pending Absence |

The wider LM index remains required by the Absence query and cannot replace the
new Leave-stage index automatically. No raw `employeeId`, search, filter,
summary, or count index is included. Firestore Rules are unchanged. Indexes
were not deployed.

## Pre-OTA Query Explain Gate

This gate is required after all six indexes are Enabled and before publishing
the client OTA. It was not executed in this task and must not be reported as
passed.

With explicit approval, run Query Explain for:

1. Owner/Operation Today.
2. Owner/Operation This Month.
3. Supervisor This Month.
4. Line Manager range with representative scope.
5. Owner/Operation Pending.
6. Line Manager Leave Pending.
7. Line Manager Absence Pending.
8. Direct reports through each supported manager-reference field.
9. A second-level query for a representative direct-report chunk.

For every query record the index used, results returned, documents scanned,
index entries scanned, execution duration, and billed-read estimate.

OTA remains blocked if a wrong index is selected, a missing-index error occurs,
index entries scanned are unexpectedly disproportionate to results, or Line
Manager Event/scope query executions exceed their documented formulas.

## Monitoring And Delivery

No Firestore telemetry write is added. Record the seven-day read/write baseline,
then compare reads per active Events user, writes per Event, Function
invocations/errors, query failures, and duplicate notifications at 24 and 72
hours.

Delivery remains `OTA_PLUS_FUNCTIONS_AND_INDEX_DEPLOY`:

1. Review and commit.
2. Deploy only the six final indexes and wait until Enabled.
3. Run and approve the Query Explain gate.
4. Deploy only `syncEventNotificationsOnWrite` and
   `sendPushOnNotificationCreated`.
5. Perform multi-role/device acceptance.
6. Publish the compatible runtime 1.28.84 OTA.
7. Monitor at 24 and 72 hours.
