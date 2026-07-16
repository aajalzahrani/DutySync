# Load Stats Dashboard Binding Phase 3B Report

## 1. Current HEAD

- Branch: `master`
- HEAD: `717d2dca216aefa60b05265052af6e551540d4c4`
- Subject: `Extract dashboard coverage selectors without behavior changes`
- The tracked worktree was clean and nothing was staged before Phase 3B. Existing untracked audit inputs, outputs, reports, and local scripts were preserved.

## 2. Reproduction

The source-level reproduction is an otherwise valid dashboard summary cache containing a previously submitted `2026-07-16_DAY_CC` value while the exact Firestore read now returns no document. Before the fix, `summaryMatchesOperationalSlots()` validated only coverage dates/shifts and accepted that summary. The cooldown branch rendered its persisted `loadStatsByContext` without invoking `readLoadStats()`. `LoadStatsScreen` independently called the exact service and correctly returned `not_submitted`.

No production Firebase access was used. The regression is characterized with synthetic data in `scripts/load-stats-dashboard-binding-smoke.ts`.

## 3. Root Cause

Confirmed root cause: the dashboard summary cache persisted only submitted Load Stats values and had neither a Load Stats-specific cache schema nor a complete status record proving that every current/next date-shift-group context had resolved as `submitted` or `not_submitted`. The coverage-only cache validator accepted this legacy summary, and the cooldown path treated an old submitted entry as authoritative while the editor performed the current exact read.

Classification:

- 9. Cached payload was not validated as a complete exact-selection snapshot.
- 10. Legacy cache schema was accepted.
- 13. A current missing result could be visually replaced by an old submitted cached result.

This was not caused by formulas, document ID construction, a collection query, roster coverage values, current/next slot calculation, or a LoadStatsScreen service fallback.

## 4. Dashboard Source Before/After

Before: `OperationsDashboardScreen.loadLoadStatsForCoverageBlocks()` read the six current/next CC/GC/ER documents but retained only submitted summaries. `runDashboardLoad()` cached those values inside the general summary. On a later valid coverage-cache cooldown, it rendered that map without proof that all exact contexts had been resolved.

After: the same loader and same six exact reads produce a `DashboardLoadStatsSnapshot` containing:

- schema version `exact-v1`;
- all canonical selection keys;
- exact status per key;
- values only for submitted keys.

`summaryMatchesOperationalSlots()` now requires a complete valid snapshot. Error states are displayed but are not accepted as a reusable valid cache.

## 5. LoadStatsScreen Source Before/After

Before: the screen already used `readLoadStats()` and the exact request tracker. Route fields were separately normalized, and a read error could leave an earlier label/value visible.

After: `readLoadStatsSelectionFromRouteParams()` gives priority to the immutable canonical selection sent by the dashboard. The same selection drives the key, read, rendered date/shift/group, and save destination. The screen now records `loading`, `submitted`, `not_submitted`, and `error` explicitly and clears stale values/metadata on an exact-read failure.

## 6. Selection Identity Before/After

Authoritative shape remains:

```ts
{ dateKey, shift, group }
```

Dashboard path for the observed case:

| Field | Raw | Canonical |
|---|---|---|
| Date | `2026-07-16` | `2026-07-16` |
| Shift | `day` | `DAY` |
| Group | `cc` | `cc` |
| Serialized key | tile fields | `2026-07-16_DAY_CC` |

Editor path for the same navigation snapshot resolves to the identical canonical object. A current operational slot of July 15 Night cannot replace a selected July 16 Day tile.

## 7. Document ID Before/After

Unchanged: `buildLoadStatsDocumentId()` returns `${dateKey}_${SHIFT}_${GROUP}`. Both paths resolve the observed selection to `2026-07-16_DAY_CC` and call the same `readLoadStats()` adapter.

## 8. Cache Behavior Before/After

Before: submitted-only `loadStatsByContext` was embedded in a coverage-valid summary. Missing entries did not distinguish “exactly read and absent” from “not read,” and the cache had no Load Stats contract marker.

After: cache validity requires all expected keys, unique keys, a canonical status for each key, exact key/payload identity, no extra value keys, and no value for `not_submitted`. Wrong-date, wrong-shift, wrong-group, incomplete, error, and key/payload mismatch snapshots are rejected. No identity is inferred.

## 9. Cache-Version Change

Only `DASHBOARD_SUMMARY_CACHE_KEY` changed from v4 to v5. Coverage settings, on-call, and dashboard metadata remain on their existing v4 keys. No unrelated AsyncStorage key is cleared or rewritten.

## 10. Submitted Parity

The dashboard snapshot and editor service return identical `submitted` status, canonical selection, document ID, normalized totals, areas, and metadata. Deep parity mismatches: 0.

## 11. Missing Parity

An absent exact document is `not_submitted` in both paths with identical zero/default summary, no metadata, no fallback, and no write. Missing status is represented explicitly in dashboard cache.

## 12. Submitted-Zero Parity

An existing exact document whose totals are all zero remains `submitted` in both paths. Submission is never inferred from non-zero totals.

## 13. Wrong-Date/Shift/Group Cache Tests

All three payload identity mismatches are rejected. A key whose payload belongs to another context is rejected. No neighboring date, shift, or group is consulted.

## 14. Legacy Cache Behavior

Legacy submitted-only maps and snapshots lacking `exact-v1`, selection keys, or complete statuses are rejected. The v5 summary key also prevents the previous v4 summary from hydrating. Auxiliary v4 caches remain usable only for their existing coverage/on-call responsibilities.

## 15. Navigation Binding

`createDashboardTileLoadStatsSelection()` creates one immutable selection from the selected tile. `createLoadStatsNavigationParams()` carries that same object plus compatible route fields to `LoadStatsScreen`. The modal now exposes `Open Editor` for supported CC/GC/ER and clinic tiles. Clinic navigation preserves `CLINIC/clinics` and the selected explicit date.

## 16. Race Protection

`createLoadStatsRequestTracker()` still keys requests by exact date, shift, and group. Dashboard summary commits remain guarded by `DashboardLoadToken`, which covers the immutable current/next context. Clinic modal reads keep their exact request token. Old submitted, missing, or error responses cannot overwrite a newer editor or dashboard context.

## 17. Read Count Before/After

- Authoritative dashboard load: six deduplicated exact document reads before and after.
- Valid exact dashboard summary cache: zero Load Stats reads before and after.
- LoadStatsScreen selection: one exact Load Stats document read plus the existing coverage-settings read before and after.
- Clinic modal: one exact clinic document read before and after.
- New read API calls, query paths, fallback reads, collection scans, listeners, polling, or verification reads: 0.
- One-time correction: the old v4/incomplete summary is invalid after OTA, so the existing dashboard loader performs its normal six exact current/next reads instead of rendering the invalid cache.

## 18. Write Count Before/After

No dashboard write was added. LoadStatsScreen still performs one merged write only after explicit Save. Missing reads do not write. Preflight/cache helpers perform no Firestore writes.

## 19. Listeners Before/After

No Load Stats listener was added. Existing unrelated dashboard listeners are unchanged.

## 20. Visible Behavior Change

- A dashboard Load Stats error is shown as unavailable instead of being presented as Not Submitted or retaining an old result.
- LoadStatsScreen clears stale values on error and labels the exact selection unavailable.
- Supported dashboard Load Stats panels provide `Open Editor`, preserving the selected identity.

There was no dashboard redesign, card movement, Safe Area change, color-system change, or formula change.

## 21. Coverage Impact

None. `app/dashboard/coverage/coverageSelectors.ts`, CC/GC/ER calculations, Clinics, Education, O-code logic, supervisors, manual trainer matching, booking impacts, and shift-event coverage behavior were not modified. Coverage parity remains 41/41 with 134 old/new comparisons and zero mismatches.

## 22. Functions/Rules/Index Impact

Firebase Functions, Firestore rules, and Firestore indexes were not modified. No native or dependency file changed. Required Functions syntax checks pass.

## 23. Test Results

- TypeScript: pass.
- Load Stats dashboard binding: 18/18; 4 deep parity comparisons; 0 mismatches.
- Load Stats service: 27/27.
- Load Stats/orientee/reminder: 14/14.
- Coverage selectors: 41/41.
- Dashboard Phase 0: 41/41.
- Dashboard context/midnight: 26/26.
- Education calendar: 15/15.
- Schedule contract: 58/58.
- Orientee context: 45/45.
- Four required `node --check` commands: pass.
- `git diff --check`: pass.

## 24. Deployment Requirement

No deployment was performed. This app-only TypeScript change requires an EAS Update/OTA for compatible installed runtimes. No native build, Firebase Functions deploy, Firestore rules deploy, index deploy, migration, or re-import is required.

## 25. Whether Supervisor Card Phase Is Safe to Start

The code and regression gates are green. Operational sequencing should still honor the stated release gate: publish the EAS Update and manually verify submitted, missing, submitted-zero, error, and selected-tile navigation in the released app before starting Supervisor Card work.

## 26. Whether Phase 5 Is Safe to Resume

The implementation is isolated and all automated baselines pass. Resume Phase 5 only after the same release and manual verification gate above. No Phase 5, Supervisor Card, or Manual Trainer Assignment code was started here.

PHASE 3B COMPLETE
LOAD STATS DASHBOARD/SCREEN PARITY: YES
EXACT DATE/SHIFT/GROUP BINDING RESTORED: YES
DASHBOARD CALCULATED DATA USED AS LOAD STATS: NO
CROSS-CONTEXT CACHE FALLBACK: NO
INCOMPLETE LEGACY CACHE ACCEPTED: NO
SUBMITTED RESULT PARITY: YES
MISSING RESULT PARITY: YES
SUBMITTED ZERO RESULT PARITY: YES
READ RACE PROTECTED: YES
LOAD STATS CALCULATIONS CHANGED: NO
COVERAGE CALCULATIONS CHANGED: NO
DASHBOARD UI REDESIGNED: NO
SAFE AREA CHANGED: NO
FIREBASE READS ADDED: 0
FIREBASE WRITES ADDED: 0
LISTENERS ADDED: 0
FUNCTIONS CHANGED: NO
FIRESTORE RULES CHANGED: NO
FIRESTORE INDEXES CHANGED: NO
DEPLOY PERFORMED: NO
COMMIT PERFORMED: NO
SUPERVISOR CARD PHASE SAFE TO START: YES
PHASE 5 SAFE TO RESUME: YES
