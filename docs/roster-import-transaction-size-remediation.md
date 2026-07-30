# Roster Import Transaction-Size Remediation

## Scope And Safety

This remediation covers the OneDrive and manual schedule import backend only. The audit and acceptance tests used local workbook files read-only and a local Firestore Emulator. No production Firebase data was read or written. No employee names, IDs, or workbook contents are included in this report.

No Firestore Rules, Firestore indexes, mobile UI, native project, or dependency file changed.

## Confirmed Import Path

1. `oneDriveScheduleWebhook` classifies incoming files, calculates file and semantic content hashes, stores changed workbook content in Cloud Storage, and creates `oneDriveScheduleSyncEvents` and `oneDriveScheduleSyncQueue` records.
2. A forced sync calls `processOneDriveQueueJob` immediately. Otherwise `processOneDriveScheduleSyncQueue` processes queued jobs.
3. `processOneDriveQueueJob` acquires the bounded lease in `rosterImportLease.js`, downloads the workbook, and checks the semantic hash before any roster reads.
4. `importOneDriveSupportedFile` calls `runImportWithRetry`, which retries only `DEADLINE_EXCEEDED`.
5. `importScheduleFromBase64` parses XLSX data, normalizes employees and schedule rows, calculates hashes, and processes explicit write phases.
6. `saveEmployeeRosters` loads the target roster type/period/year once, performs hash-based differences, and writes only changed deterministic documents.
7. Coverage, swap indexes, and Admin on-call documents are independently diffed and written.
8. Stale employee roster documents are removed only after required schedule and dependent-document writes complete.
9. One small final Firestore transaction writes `rosterUploads/{uploadKey}` and switches `rosterUploads/{rosterType}.latestUploadKey`.
10. Queue, event, and settings documents receive phase progress and final success or safe failure information.

Manual uploads use the same `importScheduleFromBase64` write path through `importScheduleManually`.

## Root Cause

The former `commitWhenFull` helper committed only when a batch reached 400 operations. It did not estimate request bytes or index amplification.

The controlled CC workbook produced:

| Phase | Documents | Raw JSON bytes | Largest document |
| --- | ---: | ---: | ---: |
| `employeeRosters` | 123 | 5,185,696 | 43,628 |
| `rosterDailyCoverage` | 42 | 1,701,018 | 44,832 |
| `swapAvailabilityIndex` | 126 | 3,614,515 | 57,042 |
| `rosterUploads` | 2 | 1,885 | 958 |

The first `employeeRosters` commit therefore contained 123 large map-heavy documents. `firestore.indexes.json` has no composite indexes or field overrides for the affected collections, so Firestore's automatic single-field indexing applies to nested schedule fields and array content. The raw 5.19 MB request can exceed Firestore's 10 MiB transaction/request accounting after document paths and index entries are included. The 3.61 MB swap-index batch was a second risk.

The controlled Ambulatory workbook produced a largest raw batch of 2,631,999 bytes, which explains why it remained below the effective limit while CC failed.

Stale deletes were not combined with the oversized upsert commit. Coverage, swap, on-call, and metadata writes were also separate. The incident was a byte and index-amplification failure, not a 500-operation failure.

## New Bounded Write Architecture

`rosterImportBatchWriter.js` now enforces both:

- Maximum 150 operations per Firestore batch.
- Maximum 8 MiB of conservatively estimated indexed write bytes per batch.
- A 4x multiplier over estimated document payload and path bytes to reserve space for automatic index amplification.
- Sequential commits with no unbounded concurrency.
- Conservative delete sizing based on the existing document payload, or 256 KiB when unavailable.
- Immediate rejection when one generated document cannot fit safely.
- No custom retry of `INVALID_ARGUMENT`.

The CC controlled test produced:

| Phase | Batches | Maximum operations | Maximum estimated bytes |
| --- | ---: | ---: | ---: |
| Employee schedules | 3 | 53 | 8,349,052 |
| Coverage | 1 | 42 | 6,959,980 |
| Swap indexes | 2 | 98 | 8,214,068 |

The exact chunk boundary is data-size driven and can vary when document payloads change.

## Idempotency And Diff Behavior

- Employee roster IDs remain deterministic: roster type, canonical employee ID, year, and period.
- The semantic workbook hash prevents unchanged OneDrive files from reaching roster reads unless a force sync is requested.
- Per-document `rosterHash`, `summaryHash`, and swap/on-call hashes skip unchanged documents.
- A controlled changed-generation test altered one roster hash and proved that exactly one employee document was rewritten while unchanged employee, coverage, and swap documents were skipped.
- A partial failure can be retried. Previously committed chunks are compared and skipped, and deterministic IDs prevent duplicates.
- `importId` is derived from the semantic content hash for OneDrive/manual imports and records the write provenance of changed documents.
- Employee IDs remain strings. Raw leading-zero IDs remain preserved in `employeeId`; the existing canonical value remains in `employeeIdNormalized`.

## Activation And Failure Safety

`latestUploadKey` is changed only in the final two-document metadata transaction. A failure before activation leaves the previous active-period pointer unchanged. Stale deletion is delayed until schedule, coverage, swap, and on-call writes have completed.

The existing schema uses `rosterType_year_period` as the active schedule generation boundary. This safely preserves a different previously active period during a failed new-period import. The schema does not provide a second full document namespace for two revisions of the same active period. Same-period retries are therefore idempotent and resumable, but they are not a globally atomic replacement of every deterministic document. A fully atomic same-period revision would require a versioned document namespace plus a coordinated mobile-reader migration; that is intentionally not introduced in this backend incident fix.

## State, Lease, And Errors

The queue state now reports:

- `downloading`
- `parsing`
- `validating`
- `writingSchedules`
- `buildingCoverage`
- `buildingIndexes`
- `buildingSwapIndexes`
- `buildingOnCall`
- `cleaningStaleSchedules`
- `activating`
- `completed`
- `failed` or `retry_queued`

Progress records contain only aggregate counts, phase timings, estimated bytes, and safe errors. Raw workbook data is not stored in errors.

The existing 12-minute import lease was isolated in `rosterImportLease.js`. It is acquired through a small transaction, refreshed during progress, released in `finally`, and recoverable after expiry. A concurrent controlled test proved only one job can hold it.

## Read And Write Impact

For a populated 123-employee CC period:

- Previous roster data reads: approximately 414 documents (123 comparison + the same 123 stale scan + 42 coverage + 126 swap).
- New roster data reads: approximately 291 documents (one 123-document employee period query + 42 coverage + 126 swap).
- Reduction: approximately 123 document reads per actual CC import.
- Unchanged semantic OneDrive files still stop before roster reads.
- Initial changed CC import still needs 291 schedule/dependent writes plus two activation metadata writes.
- Mostly unchanged imports write only changed documents plus the two activation metadata documents.
- Progress adds bounded queue/event/settings metadata writes per phase/batch; it adds no listeners or polling.

No index exemption was added. Large map/array fields are still automatically indexed. Exempting them may reduce future write amplification, but it requires a separate query audit and index deployment and was not needed for this fix.

## Acceptance Results

- In-memory controlled CC-scale and failure/retry suite: passed.
- Real CC workbook: 5,166 normalized schedule rows, 123 employee documents, 42 coverage documents, and 126 swap documents; passed without one unbounded batch.
- Real Ambulatory workbook: passed.
- Firestore Emulator real CC import: passed.
- Firestore Emulator unchanged second import: passed with schedule, coverage, and swap writes skipped.
- More than 500 mutations: passed.
- Payload larger than one Firestore request: split safely.
- Many stale documents: bounded deletion passed.
- Mid-import failure and retry: passed.
- Concurrent lease: passed.
- `INVALID_ARGUMENT` no-retry guard: passed.
- Leading-zero identifier preservation: passed.

## Deployment

The shared backend helper is executed by these three deployed Functions:

```powershell
firebase deploy --only functions:oneDriveScheduleWebhook,functions:processOneDriveScheduleSyncQueue,functions:importScheduleManually
```

Do not deploy Firestore Rules, indexes, Hosting, or unrelated Functions for this remediation.
