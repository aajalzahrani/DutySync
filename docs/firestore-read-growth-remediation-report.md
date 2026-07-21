# Firestore Read Growth Remediation

## Scope

This correction addresses the two confirmed amplification families requested after the production audit:

1. OneDrive queue churn caused by byte-level XLSX hashes changing while effective workbook cells remain unchanged.
2. Repeated client reads caused by overlapping Home lifecycle triggers, Calendar mount/focus loading, and duplicate Dashboard coverage retrieval.

No production data was changed during implementation or validation. No deploy, OTA publication, build, staging, or commit was performed.

## Confirmed Production Evidence

- Firestore reads rose from 31,858 on July 12 to 94,275 on July 20.
- July 20 was approximately 71.7% query reads and 27.7% direct lookups.
- Average active connections and snapshot listeners decreased while reads increased. This does not match ordinary user/listener growth.
- The OneDrive queue audit found 833 jobs: 74 queued, 138 failed, and repeated successful imports whose resulting roster writes were all skipped as unchanged.
- The public 1.28.82 runtime did not contain the later client read reductions. The user has since completed the 1.28.83 store rollout and minimum-version enforcement.

## OneDrive Queue Correction

`functions/oneDriveContentHash.js` computes a SHA-256 hash from the Excel date system plus each sheet's name, `!ref`, populated cell addresses, cell types, raw values, formulas, formatted values, and merge ranges. Package timestamps, author/title properties, and visual styling do not affect the hash; a number/date format that changes the text consumed by a `raw:false` importer does affect it.

`functions/index.js` now:

- retains the existing raw `fileHash` for traceability;
- records `contentHash` on existing queue/event writes;
- stores per-roster semantic baselines in `lastContentHashByRosterType`;
- compares incoming files by roster type and semantic content before queueing;
- checks active queue jobs by semantic hash first, then falls back to the raw file hash so legacy jobs without `contentHash` are still detected;
- constrains every active-queue lookup by exact roster type and `queued` or `importing` status before `limit(1)`, so historical done/failed/skipped/cancelled rows cannot hide an active match;
- rechecks downloaded jobs before `importOneDriveSupportedFile`, so legacy queued jobs can be skipped before roster Firestore reads;
- persists `forceSync` on every new queue job and passes it through direct and scheduled processing;
- imports a forced unchanged CC, GC, Admin, or Ambulatory schedule while non-forced unchanged schedules still skip;
- preserves a forced job when immediate processing encounters an active lock and records a truthful queued event;
- processes up to 12 cheap unchanged/unsupported queue entries per scheduled run while preserving the existing maximum of four actual import attempts.

Changed Staff Data, Orientee Data, and Personnel File workbooks skipped by the existing two-hour cooldown never advance `lastContentHashByRosterType`. Only a proven unchanged/force-unchanged file or a successful import may establish the semantic baseline, so a changed cooldown-skipped file remains eligible after the cooldown expires. Failed imports never update the baseline.

Semantic baseline writes contain only the roster types safely learned by that operation. Successful single imports write only their imported roster key, and multi-file webhook handling writes only the safely proven unchanged keys from that payload. Firestore merge semantics preserve sibling map keys, avoiding lost updates from stale full-map snapshots.

The active-queue lookups use only equality filters (`hash`, `rosterType`, and exact `status`) with `limit(1)`. They use Firestore's automatic equality-index merging and require no new composite index.

The first post-deploy file for a roster type may perform one normal import to establish its semantic baseline when no prior semantic hash exists. Subsequent byte-different but cell-identical workbooks are skipped.

No existing queue records are deleted or rewritten in bulk. Existing jobs drain through the normal worker and retain event/status audit records.

## Home Read Correction

`HomeScreen` now uses one in-memory context gate for mount, navigation focus, and AppState activation:

- simultaneous calls reuse the same promise;
- identical lifecycle calls within 15 seconds do not start a second load;
- employee/role/shift context changes still produce a new key and refresh;
- recent-request caching and all visible behavior remain intact;
- Home waits for `useRoster` to finish before loading its Load Stats context;
- Home uses `todayShift.uploadKey`, then `nextShift.uploadKey`, when the value matches the same `<rosterType>_<year>_p<period>` contract stored in `shiftStaffAdjustments.rosterUploadId`; employee-specific legacy document IDs are not trusted;
- only when both keys are unavailable after roster resolution, Home uses a bounded four-document top-level `rosterUploads` lookup with a 60-second TTL and shared in-flight promise.

Home never invokes the comprehensive 16-20-read `loadCurrentRosterUploads()` discovery path from its lifecycle refresh.

Expected Home roster-metadata reads:

| Scenario | Home roster metadata reads |
|---|---:|
| First mount while `useRoster` is resolving | 0; Load Stats context is deferred |
| First resolved context with a shift `uploadKey` | 0 |
| Simultaneous mount/focus | One shared operation; 0 with a trusted key, otherwise at most 4 |
| Focus within 15 seconds | 0 |
| Focus after 60 seconds with a trusted key | 0 |
| Focus/AppState after fallback TTL with both keys missing | 4 |
| Missing today key but next key present | 0 |
| Both shift keys missing after roster resolution | 4 on cache miss, then 0 for 60 seconds |

## Calendar Read Correction

`useRosterCalendar` now owns one contextual request gate:

- hook mount and the initial navigation focus share an in-flight load;
- a just-completed identical focus load is suppressed for 15 seconds;
- later focus still reloads current roster metadata and listeners;
- pull-to-refresh passes `force=true` and remains immediate;
- employee/month changes use a different key and preserve the existing stale-load sequence guard;
- no listener was removed and no new listener was added.

## Dashboard Read Correction

The full Dashboard load previously fetched seven dates across four coverage types, then fetched current/next coverage again. It now loads one date/type document batch and derives:

- `weeklyCoverage`;
- current operational coverage with its forced shift;
- next operational coverage with its forced shift.

This removes eight direct document reads from each full Dashboard load while preserving the captured `DashboardContext`, service-date rules, active shifts, Education logic, O-code behavior, and coverage selectors.

The live requests/swaps scan remains unchanged. Its semantics differ from the existing aggregate summary for non-actionable swaps, so replacing it without a versioned aggregate rebuild could change the displayed counts. That optimization is intentionally deferred.

## Firestore I/O Impact

| Area | Before | After |
|---|---|---|
| OneDrive unchanged workbook | Queue/import can perform roster comparison reads repeatedly | Semantic skip at webhook or worker before roster reads |
| OneDrive queue drain | Four processed entries per scheduled run, including cheap skips | Up to 12 cheap skips; still at most four real import attempts |
| Home lifecycle | Mount, first focus, AppState, and shift resolution can overlap | Same-key calls reuse one promise and short cooldown |
| Home roster metadata | Four-document lookup on each lifecycle refresh | Trusted shift key, otherwise bounded four-document TTL/shared fallback |
| Calendar first open | Hook mount plus screen focus can run two setup cycles | One contextual in-flight operation |
| Dashboard full coverage | 28 weekly docs plus 8 current/next duplicates | 28 docs shared by all three projections |

- Home roster metadata fan-out maximum: 4, never 16-20.
- New Firestore listeners: 0.
- New collections: 0.
- New indexes: 0.
- New per-employee queries: 0.
- New polling/intervals: 0.
- Existing internal queue/settings/event writes now include semantic-hash metadata; no extra write call is added to a normal changed-file import.

## Real Workbook Acceptance

Read-only validation used the production-format CC, GC, and Staff Data workbooks outside the repository. For all three, the test changed only `docProps/core.xml` in an ephemeral ZIP variant outside the repository; the raw package hash changed while the semantic hash remained stable. The temporary variants were deleted immediately. No original workbook was modified, nothing was copied into Git, and no employee name or ID was printed or stored.

## Validation

- `npm run typecheck`: PASS.
- `node --check functions/index.js`: PASS.
- `node --check functions/oneDriveContentHash.js`: PASS.
- `npx tsx scripts/firestore-read-amplification-smoke.ts`: 49/49 PASS.
- `npx tsx scripts/home-next-duty-smoke.ts`: 23/23 PASS.
- `npx tsx scripts/dashboard-context-smoke.ts`: 26/26 PASS.
- `npx tsx scripts/dashboard-coverage-selectors-smoke.ts`: 41/41 PASS with 134 parity comparisons and 0 mismatches.
- `npx tsx scripts/dashboard-supervisors-card-smoke.ts`: 17/17 PASS.
- `npx tsx scripts/load-stats-dashboard-freshness-smoke.ts`: 16/16 PASS.
- `npx tsx scripts/load-stats-dashboard-binding-smoke.ts`: 18/18 PASS with 4 deep comparisons and 0 mismatches.
- `npx tsx scripts/dashboard-phase0-characterization.ts`: 41 checks PASS.
- `npx tsx scripts/orientee-context-resolution-smoke.ts`: 45 checks PASS.
- `npx tsx scripts/schedule-code-contract-smoke.ts`: 58 checks PASS.
- `git diff --check`: PASS.

## Release Requirements

Backend protection requires targeted deployment of:

- `functions:oneDriveScheduleWebhook`
- `functions:processOneDriveScheduleSyncQueue`

Client reductions require an Expo update for runtime 1.28.83. No native dependency or configuration changed, so a new AAB/native build is not required for this patch.

## Residual Risks

- The existing 74-job queue is not deleted. It will drain through guarded processing after Function deployment.
- `processPushDeliveryReceipts` still rereads completed receipts every 30 minutes; this is a separate bounded background cost and was not changed here.
- Dashboard request/swap scans remain until their aggregate contract can be versioned and rebuilt without changing counts.
- Management screens that intentionally load broad employee scopes remain feature-specific read costs.
