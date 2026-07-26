# Manager Scope Read Budget

## Audit Boundary

This report uses repository source and deterministic synthetic boundaries. No
production Firestore data was accessed, Query Explain was not run, and no
index, Function, OTA, or native build was deployed.

## Legacy Contract

`app/managerScope.ts` previously queried `employees` with
`isActive == true` and `limit(700)`, then derived direct and second-level
reports locally. A small scope could therefore return 700 employee documents,
repeat after screen unmount, and silently omit employees beyond the limit.

The manager key remains exact trimmed `user.employeeId`, falling back to
`user.id`. Supported references are `lineManagerId`,
`lineManagerEmployeeId`, and legacy `lineManager` when
`lineManagerEmployeeId` is empty. Only `isActive === true` enters scope.
Employee identity remains `employeeId`, falling back to document ID.
`includeSelf` remains the second argument and defaults to true. Leading zeros
are not normalized away.

## Targeted Query Plan

The direct phase issues one equality query per supported manager-reference
field. Results are merged by document ID, normalized with legacy precedence,
and locally filtered to active employees. Local active filtering keeps these as
simple single-field queries and avoids a new composite index.

The second-level phase collects unique direct employee IDs, chunks them by 30,
and issues one `in` query per field and chunk. It does not run without direct
IDs. Direct/alias overlaps are deduplicated before the final employee-ID set is
built. Query-boundary concurrency is capped at four.

## Exact Budget

- `K = 3` proven manager-reference fields.
- `D` = unique direct-report IDs.
- `CD = ceil(D / 30)`, or zero when `D = 0`.
- Direct query executions: `K`.
- Second-level executions: `K * CD`.
- Total cold executions: `K + K * CD`.
- Warm app-session executions: `0`.

Query executions are not document reads. Returned documents are actual
targeted matches plus billed duplicate overlap when a document matches more
than one stored reference field. Empty queries can still incur Firestore's
minimum billing floor. There is no arbitrary 700-document request.

## Synthetic Measurements

Fixtures use one second-level employee per direct employee.

| Direct IDs | Chunks | Queries | Returned docs | Final IDs including self | Max concurrency |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 3 | 0 | 1 | 3 |
| 1 | 1 | 6 | 2 | 3 | 3 |
| 10 | 1 | 6 | 20 | 21 | 3 |
| 30 | 1 | 6 | 60 | 61 | 3 |
| 31 | 2 | 9 | 62 | 63 | 4 |
| 100 | 4 | 15 | 200 | 201 | 4 |

A duplicate-alias fixture returned five query documents for two unique
employee documents and still matched the legacy authorized set. Inactive
direct and second-level fixtures were excluded.

## Shared App-Session Cache

`createManagedEmployeeScopeCoordinator` stores one completed result and
in-flight Promise per exact manager/auth identity plus `includeSelf`. Events,
Requests, and Bookings reuse the module singleton. One hundred simultaneous
same-key calls share the exact Promise. The LRU is bounded to ten entries.

Normal mount, navigation return, filters, search, section or period changes,
Event creation, and Event decisions do not bypass the cache. Only
`refreshManagedEmployeeIds`, used by explicit Events scope retry, starts a new
plan. Failures clear in-flight state. Safe logout and local account deletion
clear the cache. Different identities remain isolated, and process termination
discards memory.

There is no Firestore/AsyncStorage cache, listener, timer, polling, TTL,
AppState refresh, background refresh, or manager-scope write.

## Caller Parity

- Events still resolves scope before Line Manager queries, passes normalized
  IDs to query planning, and preserves original display IDs.
- Requests retains the same direct plus second-level visible population,
  listeners, and write behavior.
- Bookings retains the same scoped employees/bookings and write behavior.

The 63-assertion smoke compares targeted output with a pure legacy reference
across self inclusion, all fields, second-level traversal, document-ID
fallback, duplicates, inactive records, leading-zero IDs, empty scope,
multiple chunks, cache isolation, coalescing, refresh, failure/retry, and LRU.

## Index And Query Explain Gate

Simple equality and `in` queries use automatic single-field indexes. No
manager-scope composite index was added:

```text
MANAGER_SCOPE_NEW_COMPOSITE_INDEXES: 0
```

Before OTA, retain the seven Event checks and add direct-report Query Explain
for each supported field plus one representative second-level chunk. Record
index used, results, documents scanned, index entries scanned, duration, and
billed-read estimate. Production billing has not been measured.
