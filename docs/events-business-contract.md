# DutySync Events Business Contract

## Schedule Impact

Creating an Event writes it to `shiftEvents` with `status: pending_operation_review`.
Approval is not required before the existing roster, calendar, dashboard, coverage,
and export overlays apply it.

The approved impact statuses remain unchanged:

- `pending_operation_review`
- `approved_schedule_pending_update`
- `pending_line_manager_approval`
- `line_manager_approved`
- `schedule_updated_pending_line_manager_followup`
- `schedule_updated_pending_operation_closure`
- `schedule_updated_pending_line_manager_closure`
- `line_manager_followup_completed`
- `operation_closed`
- `line_manager_closed`

Rejected and cancelled handling remains owned by the existing schedule consumers.
Presentation grouping does not alter schedule impact.

## Event Types And Fields

| Event type | Reason | Support code | Hours | Default duration |
| --- | --- | --- | --- | --- |
| Sick Leave | Optional | No | No | 1 |
| Emergency Leave | Optional | No | No | 1 |
| Annual Leave | Optional | No | No | 1 |
| Death Leave | Optional | No | No | 5, editable |
| Accompany Leave | Optional | No | No | 1 |
| Absence | Required | No | No | 1 |
| Code Change | Required | No | No | 1 |
| Early Leave | Required | No | No | 1 |
| Late Coming | Required | No | No | 1 |
| Overtime | Required | Required | Positive finite number | 1 |
| Time Owing | Required | Required | Positive finite number | 1 |

Every Event requires Employee, a recognized Event Type, a canonical `YYYY-MM-DD`
Event Date, and a positive whole-number Duration. Notes, Shift, and Area remain
optional. `newShiftCode` is not newly required.

The form displays field-level errors and disables Submit while the draft is
invalid. Submission still performs final production validation. `affectedDates`
is generated only from the validated normalized start date and duration.

Employee IDs remain strings. `employeeId` preserves the original value and
leading zeros for display. `employeeIdNormalized` is stored and used separately
for identity matching.

## Date And Range Contract

Event presets use the `Asia/Riyadh` calendar date and the established Sunday
week start.

| Preset | Inclusive definition |
| --- | --- |
| Today | Riyadh today through today |
| This Week | Sunday through Saturday containing Riyadh today |
| Next 7 Days | Today through today + 6 |
| Next 30 Days | Today through today + 29 |
| This Month | First through last Riyadh calendar date of the month |
| Previous 30 Days | Today - 29 through today |
| Custom | User-selected inclusive start and end |

The server range contract is:

```text
event.startDate <= range.endDate
AND
event.endDate >= range.startDate
```

Both boundaries are applied before the bounded page query. Results are ordered by
`startDate DESC`, `endDate ASC`, then document ID ASC. Consequently, newer
nonoverlapping rows cannot consume a page and hide a long-running overlapping
Event.

Repository history proves that both production `shiftEvents` writers always
wrote a valid `endDate`, `affectedDates`, and `employeeIdNormalized`:

- the original create flow in `app/EventsScreen.tsx`;
- dashboard quick Event creation in `app/OperationsDashboardScreen.tsx`.

No import, migration, bulk writer, or additional `addDoc`/`setDoc` writer for
`shiftEvents` was found. Therefore no missing-`endDate` compatibility query is
used. The normalizer retains a defensive duration/start fallback for already
loaded or directly opened malformed data, but a document without `endDate`
is not covered by the range query contract.

## Presentation Status

Stored status values are unchanged. Unknown statuses are humanized and retain
their original stored value; they are never silently treated as Approved.

| Presentation group | Stored status |
| --- | --- |
| Under Review | `pending_operation_review`, `pending_line_manager_approval` |
| Approved / In Follow-up | `approved_schedule_pending_update`, `line_manager_approved`, `schedule_updated_pending_line_manager_followup`, `schedule_updated_pending_operation_closure`, `schedule_updated_pending_line_manager_closure`, `line_manager_followup_completed` |
| Rejected | `rejected_schedule_pending_update`, `rejected_by_operation`, `line_manager_rejected`, `rejected` |
| Cancelled | `cancelled`, `canceled`, `voided`, `deleted` |
| Closed / Completed | `operation_closed`, `line_manager_closed`, `completed`, `closed` |

## Approval Paths

| Actor | Actionable input | Approve result | Reject result |
| --- | --- | --- | --- |
| Owner / Operation | `pending_operation_review`, excluding Absence | Leave: `pending_line_manager_approval`; other: `approved_schedule_pending_update` | `rejected_schedule_pending_update` |
| Line Manager | Managed Leave in `pending_line_manager_approval` | `line_manager_approved` | `line_manager_rejected` |
| Line Manager | Managed Absence in `pending_operation_review` | `approved_schedule_pending_update` | `line_manager_rejected` |
| Supervisor | None | None | None |

Owner and Operation may cancel a non-cancelled Event to `cancelled`. Every
decision uses a Firestore transaction, rereads the Event, compares the expected
status, and writes the existing metadata fields. A stale decision cannot
overwrite a newer status. Decisions emit no Event notification.

## Pending Review

Pending Review is independent of the selected Events period and filters
actionability on the server before the page limit:

- Owner/Operation: `pending_operation_review` plus approved non-Absence Event
  types.
- Line Manager Leave: one status-stage stream per normalized-ID chunk using
  `pending_line_manager_approval` and canonical managed-ID scope.
- Line Manager Absence: an independent `absence` stream, status
  `pending_operation_review`, and canonical managed-ID scope.
- Supervisor: no approval queue.

Every production transition into the Leave stage comes from Owner/Operation
approval of one of the five Leave types. The query therefore does not need an
`eventType` filter. The defensive actionable check still rejects malformed
nonleave rows. Each stream owns its cursor, exhaustion state, in-flight state,
and buffered rows. The planner primes one row per Line Manager stream with at
most six active queries, merges deterministic heads, and refills only a selected
empty stream in batches of three. Pending Review is not loaded on mount, never
loads for Supervisor, and remains cached after its first explicit opening.

## Visibility And Canonical Scope

- Owner and Operation can view all Events.
- Line Managers query `employeeIdNormalized` using normalized direct and
  second-level managed employee IDs in chunks of at most 30.
- Supervisors query only Events whose `createdBy` is their employee ID.
- An affected employee may open their own Event from a notification.

Original `employeeId` is never rewritten by matching. For example, manager
scope `1306` matches an Event with `employeeId: "001306"` and
`employeeIdNormalized: "1306"`, while the UI continues to display `001306`.

## Cursor Pagination, Cache, And Reads

Events/History use a global page target of 30. Pending Review uses a global
page target of 20. These limits are not multiplied by the number of query
streams. A single-stream Owner, Operation, or Supervisor page uses one query
with the global target. Line Manager pages prime one row per stream, refill in
batches of three, and retain already-read rows in stream buffers.

Firestore `startAfter` uses every deterministic order value. Load More is an
explicit `Load 30 more` or `Load 20 more` action. It reuses buffered rows,
queries only non-exhausted streams, and never rereads page one. No
`onEndReached` query or hard total ceiling exists.

The screen-session cache key contains role, canonical user identity, normalized
manager-scope hash, dataset, period, and pagination state where needed for
request identity. Local filters are excluded. The cache is bounded to five
range periods, one Pending dataset, and twenty direct Events. Identical
in-flight requests reuse one Promise.

Changing local filters, search, or custom date fields is local-only. A custom
range queries only after valid Apply. Explicit refresh invalidates only the
active dataset. History reuses the matching range dataset.

| Action | Firestore behavior |
| --- | --- |
| Owner/Operation range page | 1 query, at most 30 returned documents |
| Supervisor range page | 1 creator-scoped query, at most 30 returned documents |
| Line Manager range page | Global 30; `S=C`, prime 1, refill 3, maximum concurrency 6 |
| Owner/Operation Pending first open | 1 actionable non-Absence query, at most 20 documents |
| Line Manager Pending first open | Global 20; `S=2C`, prime 1, refill 3, maximum concurrency 6 |
| Return to cached period/Pending | 0 queries |
| Manual Load More | New cursor pages only; buffered documents reused |
| Change local filter/search/tab | 0 queries |
| Loaded Event deep link | 0 reads |
| Unloaded Event deep link | At most 1 direct document read |
| Decision | 1 transaction read + 1 write |

There is no polling, timer, AppState loop, per-card query, or listener.

## Active Today

The current range supplies Today data only when that range includes Today. A
previously loaded complete Today range remains available in the bounded session
cache. A range that excludes Today cannot overwrite it and does not trigger a
background Today query. If no complete Today dataset exists, the screen displays
`Active Today unavailable` and an em dash.

Create and decision actions patch already-loaded Today rows locally. Refresh
reloads only the active range or Pending dataset. Summary cards perform no
dedicated query and use no aggregate count.

## Local Search

Search performs zero Firestore reads and includes:

- employee name;
- original employee ID;
- normalized employee ID;
- Event type key;
- Event type label;
- creator ID;
- creator name;
- Line Manager name;
- reason;
- notes;
- shift;
- area.

## Notification Contract

Notifications remain creation-only.

| Event type | Recipient |
| --- | --- |
| Every Leave type | Affected employee |
| Overtime | Affected employee |
| Time Owing | Affected employee |
| Absence | Line Manager |
| Code Change | None |
| Early Leave | None |
| Late Coming | None |
| Unknown | None |

Owner, Operation, and Supervisor are not added as recipients. Approval,
rejection, cancellation, closure, and updates emit no Event notification.
Follow-up reminders remain disabled.

The notification document retains legacy `userId` and `employeeId`, and writes
`recipientEmployeeId` for the canonical listener. Specialized Event push
content is selected by the production `pushContentForNotification` integration.
Dedupe, creator-recipient suppression, push eligibility, device registration,
and receipt behavior remain unchanged.

## Deep Links

An `Events` route with `{ eventId }` consumes the route ID once. It opens a
loaded Event without a read, or performs at most one direct
`shiftEvents/{eventId}` read. It leaves the selected range and local filters
unchanged.

Unavailable and forbidden outcomes clear the notification-origin badge.
Transient failures expose Retry. Opening a normal card after a failed deep link
also clears deep-link state, so it cannot be mislabeled as notification-opened.

## Firestore Index Contract

The final `shiftEvents` composite indexes are:

| Index | Production query | Required | Old/new |
| --- | --- | --- | --- |
| `startDate DESC, endDate ASC` | Owner/Operation overlap range | Yes | New |
| `createdBy ASC, startDate DESC, endDate ASC` | Supervisor overlap range | Yes | New |
| `employeeIdNormalized ASC, startDate DESC, endDate ASC` | Line Manager overlap range | Yes | New normalized-ID replacement |
| `status ASC, eventType ASC, createdAt ASC` | Owner/Operation actionable Pending Review | Yes | New |
| `employeeIdNormalized ASC, status ASC, createdAt ASC` | Line Manager collapsed Leave-stage Pending Review | Yes | New |
| `employeeIdNormalized ASC, status ASC, eventType ASC, createdAt ASC` | Line Manager exact Absence Pending Review | Yes | New normalized-ID replacement |

Document ID is the final explicit query order and cursor tie-breaker. Firestore
automatically carries document-name ordering with composite indexes, so no
explicit `__name__` field is added to the index JSON. `firestore.rules` is
unchanged and these indexes were not deployed.
