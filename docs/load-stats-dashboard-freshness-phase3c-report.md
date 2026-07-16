# Phase 3C - Load Stats Dashboard Freshness and Authoritative Refresh

## Baseline

- Starting HEAD: `faf1978f1d6f0d58324d2b85157315496aa18e2c` (`Fix Load Stats dashboard and editor binding`).
- Phase 3B exact-v1 selection, document identity, and persistent cache validation remain in place.
- No production Firebase access, deployment, commit, or staging was performed.

## Confirmed Stale-Cache Root Cause

`OperationsDashboardScreen.runDashboardLoad()` accepted a structurally valid v5/exact-v1 summary snapshot and, during cooldown, returned after updating schedule/request data. That branch did not call the existing six exact `readLoadStats()` operations. Exact date/shift/group identity proved that the cached record belonged to the right context, but could not prove that its Firestore document had not changed after the snapshot was written.

CC/GC/ER modals also projected `currentSelected.loadStats` from the cached tile. Only Clinic previously performed a modal-time exact read. Therefore the editor could show a newer exact document while the dashboard and its CC/GC/ER modal continued showing an older, correctly keyed snapshot.

## Why Phase 3B Identity Was Insufficient

The exact-v1 contract prevents wrong date, shift, group, incomplete, and legacy snapshots. It does not provide server freshness. Cached `updatedAt` describes the cached payload; it cannot establish that the Firestore document still has the same `updatedAt`.

## Focus Refresh Behavior

`handleDashboardFocus()` now captures one timestamp/context and starts one in-memory freshness cycle. It creates the canonical six Current/Next CC/GC/ER selections and starts their exact reads immediately through the existing `readLoadStats()` service.

`dashboardFocusActiveRef` distinguishes duplicate callbacks from a real blur/refocus transition. Duplicate callbacks in one active focus reuse the same promise and selection-level in-flight reads. A focus after blur starts a new cycle and a new dashboard request token. The persistent snapshot may render immediately, but its six tiles are marked `loading` until the exact results replace it.

The exact refresh promise is independent of unrelated coverage work. If another dashboard read fails, the current exact Load Stats snapshot is still merged into the valid cached coverage summary, subject to the existing dashboard context token.

## Modal Refresh Behavior

`CoverageStaffModal` now resolves CC, GC, ER, and Clinic through the immutable tile selection. If that exact key was successfully read in the current focus cycle, the modal reuses the in-memory result and adds no read. Otherwise it displays `Loading load stats...`, performs one exact read, and replaces the cached projection.

Submitted, not-submitted, and error states replace the previous value. An error clears the old submitted projection and displays the existing unavailable/error presentation. The existing request tracker prevents a response for another date, shift, or group from populating the selected modal.

## Editor Return Behavior

After `saveLoadStats()` succeeds, `LoadStatsScreen` calls `notifyDashboardLoadStatsSaved(selectionAtSave)`. This stores only the immutable selection in process memory; it does not write Firestore or AsyncStorage.

When the dashboard regains focus, it consumes the saved selection. If the selection is one of the six Current/Next keys, it is deduplicated into the normal six reads. A saved selection outside those six is read once as an additional exact key and retained in the current in-memory cycle for modal reuse. The refreshed dashboard summary then replaces the old persistent snapshot; unrelated keys are not cleared.

## Cache Role After Correction

- Persistent v5/exact-v1 cache: immediate temporary rendering only.
- Current focus-cycle exact result: authoritative for modal reuse.
- Cache identity validation: unchanged.
- Cache timestamp comparison: not used as freshness proof.
- Polling or recurring Load Stats timer: none.

## Exact Read Impact

| Flow | Before Phase 3C | After Phase 3C |
|---|---:|---:|
| Dashboard focus with valid cache | 0 exact Load Stats reads | 6 exact document reads |
| Dashboard focus without valid cache | 6 | 6 |
| Manual dashboard refresh | 6 | 6 |
| Modal key refreshed in current focus | 0 | 0 |
| Modal key not refreshed in current focus | Clinic: 1; CC/GC/ER: 0 | 1 |
| Return after saving a Current/Next key | stale until another server load | included in the 6 focus reads |
| Return after saving an outside key | stale until selected again | 1 additional exact read |

No collection query, fallback read, listener, polling operation, or automatic Firebase write was added.

## Focus Deduplication

`createDashboardLoadStatsFreshnessTracker()` keys in-flight reads by focus cycle ID plus canonical document ID. Two concurrent requests for the same cycle and six selections share six promises, not twelve. The dashboard focus promise separately suppresses duplicate focus callbacks while the screen remains focused.

## Stale-Response Protection

- The freshness tracker accepts results into memory only when their cycle ID is current.
- A real refocus or manual refresh begins a new cycle.
- Existing `DashboardLoadToken` context checks still guard summary/loading commits.
- Existing modal `createLoadStatsRequestTracker()` checks still guard exact tile identity.
- A pre-focus, wrong-date, wrong-shift, or wrong-group result cannot overwrite the current context.

## CC and GC Parity

The freshness smoke replaces older cached CC and GC records with newer exact records and deep-checks totals, `updatedAt`, `updatedBy`, and `updatedByName`. Dashboard projection uses the same normalized `LoadStatsReadResult` as `LoadStatsScreen` after refresh.

## Submitted and Missing Transitions

Both transitions are covered:

- cached `submitted` -> exact `not_submitted` ends as not submitted with no stale values;
- cached `not_submitted` -> exact `submitted` ends with the exact values and metadata.

An exact error removes the stale submitted values from the active projection and shows unavailable/error rather than presenting the cache as current.

## Files Changed

- `app/OperationsDashboardScreen.tsx`
- `app/LoadStatsScreen.tsx`
- `app/loadStats/loadStatsDashboardBinding.ts`
- `app/loadStats/loadStatsDashboardFreshness.ts` (new)
- `scripts/load-stats-dashboard-freshness-smoke.ts` (new)
- `docs/load-stats-dashboard-freshness-phase3c-report.md` (new)

## Regression Results

- `npm run typecheck`: PASS.
- `load-stats-dashboard-freshness-smoke.ts`: 16/16 PASS.
- `load-stats-dashboard-binding-smoke.ts`: 18/18 PASS; 4 deep parity comparisons; 0 mismatches.
- `load-stats-service-smoke.ts`: 27/27 PASS.
- `load-stats-orientee-reminder-smoke.ts`: 14/14 PASS.
- `dashboard-coverage-selectors-smoke.ts`: 41/41 PASS; 134 old/new comparisons; 0 mismatches.
- `dashboard-phase0-characterization.ts`: 41/41 PASS.
- `dashboard-context-smoke.ts`: 26/26 PASS.
- `dashboard-education-calendar-smoke.ts`: 15/15 PASS.
- `schedule-code-contract-smoke.ts`: 58/58 PASS.
- `orientee-context-resolution-smoke.ts`: 45/45 PASS.
- Four requested `node --check` commands: PASS.
- `git diff --check`: PASS (line-ending warnings only).

## Unchanged Boundaries

Load Stats calculations, coverage selectors/calculations, DashboardContext, Clinics/Education/O-code behavior, Safe Area, Functions, Firestore rules, and Firestore indexes were not changed. Firebase writes added: 0. Listeners added: 0. Collection queries added: 0.

## Deployment Requirement

This is an app-only TypeScript correction and requires an EAS Update/OTA for compatible installed runtimes, followed by manual production verification of the reported CC and GC contexts and submitted/missing/error transitions. It does not require a native build, Firebase Functions deploy, Firestore rules/index deploy, data migration, or roster re-import.

Supervisor Card work is safe to start only after this Phase 3C update is released and the freshness behavior is manually verified.

PHASE 3C COMPLETE
LOAD STATS STALE CACHE FIXED: YES
DASHBOARD FOCUS RUNS AUTHORITATIVE EXACT READS: YES
PERSISTENT CACHE USED AS FINAL AUTHORITY: NO
DASHBOARD/EDITOR VALUES MATCH AFTER REFRESH: YES
UPDATED METADATA PARITY: YES
MODAL EXACT REFRESH: YES
EDITOR RETURN INVALIDATION: YES
FOCUS READS DEDUPLICATED: YES
COLLECTION QUERIES ADDED: 0
LISTENERS ADDED: 0
WRITES ADDED: 0
LOAD STATS CALCULATIONS CHANGED: NO
COVERAGE CALCULATIONS CHANGED: NO
DASHBOARD UI REDESIGNED: NO
SAFE AREA CHANGED: NO
FUNCTIONS CHANGED: NO
FIRESTORE RULES CHANGED: NO
FIRESTORE INDEXES CHANGED: NO
DEPLOY PERFORMED: NO
COMMIT PERFORMED: NO
SUPERVISOR CARD PHASE SAFE TO START: YES
