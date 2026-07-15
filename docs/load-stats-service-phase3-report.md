# Load Stats Service Phase 3 Report

## 1. Current HEAD

- Branch: `master`
- HEAD: `ce31b5d12d25c5e5aca36ed5874fb170b48ce8b0`
- Commit: `ce31b5d Use Riyadh calendar context for Education tiles`

## 2. Worktree State Before Editing

Tracked and staged changes were empty. Existing untracked audit inputs, outputs, dashboard reports, and local audit scripts were preserved without modification. No reset, clean, stash, stage, commit, or deploy command was used.

## 3. Files Inspected

- `app/OperationsDashboardScreen.tsx`
- `app/LoadStatsScreen.tsx`
- `app/loadStatsContext.ts`
- `app/dashboard/dashboardTypes.ts`
- `app/dashboard/dashboardContext.ts`
- `app/roles.ts`
- `app/firebaseConfig.ts`
- `app/HomeScreen.tsx`
- `App.tsx`
- `scripts/load-stats-orientee-reminder-smoke.ts`
- `scripts/dashboard-context-smoke.ts`
- `docs/dashboard-context-phase2-report.md`
- `docs/dashboard-education-calendar-phase2c-report.md`
- Repository-wide Load Stats references and the existing dashboard audit documents

## 4. Files Created

- `app/loadStats/loadStatsTypes.ts`
- `app/loadStats/loadStatsIdentity.ts`
- `app/loadStats/loadStatsSelectors.ts`
- `app/loadStats/loadStatsService.ts`
- `app/loadStats/loadStatsFirestoreService.ts`
- `scripts/load-stats-service-smoke.ts`
- `docs/load-stats-service-phase3-report.md`

## 5. Files Changed

- `app/LoadStatsScreen.tsx`
- `app/OperationsDashboardScreen.tsx`
- `app/loadStatsContext.ts`

## 6. Exact Existing Collection Name

`loadStatsShifts`

## 7. Exact Existing Document ID Format

`${date}_${SHIFT}_${GROUP}`

Examples from anonymized tests are `2026-07-14_DAY_CC`, `2026-07-15_NIGHT_GC`, and `2026-07-19_CLINIC_CLINICS`. `buildLoadStatsDocumentId()` is now the single pure builder.

## 8. Selection Normalization Rules

- Date is trimmed and must be a valid `YYYY-MM-DD` calendar date.
- Shift is trimmed and uppercased; existing `DAY`, `NIGHT`, and `CLINIC` values are accepted.
- Group is trimmed and normalized to lowercase in the immutable selection; the document ID uppercases it.
- Empty groups and invalid dates or shifts are rejected before Firestore access.
- No helper samples a clock or falls back to a DashboardContext operational slot.

## 9. Persisted Schema Preserved

The write payload remains `date`, `shift`, `group`, `areas`, `totalHours`, `totalRequiredStaff`, `totalPatients`, `updatedAt`, `updatedBy`, and `updatedByName`. Area rows remain `{ hours, requiredStaff }` or clinic `{ patientCount }`. `serverTimestamp()` and `setDoc(..., { merge: true })` remain unchanged. The current schema has no `submittedAt` or `submittedBy` fields, so none were invented.

## 10. Default Missing-Document Behavior

An absent exact document returns `not_submitted`, zero summary totals, empty areas, no update metadata, and no error. The editable form projects the same blank strings for its configured areas. No document is written automatically.

## 11. Submitted-Zero Behavior

Submission is determined by existence of an exact context-matching document, not by totals greater than zero. A real document whose numeric values are all zero remains `submitted`.

## 12. Read Service Path

`readLoadStats(selection)` delegates to the production adapter in `loadStatsFirestoreService.ts`. The adapter performs one `getDoc(doc(db, "loadStatsShifts", documentId))`. It performs no query, collection scan, listener, retry loop, or fallback read. A context-mismatched document is represented as an error rather than another selection's data.

## 13. Write Service Path

`saveLoadStats(input)` captures an immutable selection, validates and projects the current payload, then performs exactly one `setDoc` to the same ID used by read with `{ merge: true }`. Actor IDs remain strings and leading zeros are preserved. No automatic or cross-selection write was added.

## 14. Read Call Count Before and After

- Load Stats editor selection: before 1 exact Load Stats read plus 1 existing coverage-settings read; after the same.
- Dashboard current/next CC, GC, and ER summaries: before up to 6 deduplicated exact reads; after the same.
- Clinic modal selection: before 1 exact clinic read; after the same.
- Normal read count added: 0.

## 15. Write Call Count Before and After

One merged write per explicit save before and after. The existing same-selection post-save refresh remains. Normal write count added: 0.

## 16. Cache Behavior

There is no dedicated Load Stats memory or persistent cache, and none was added. The existing dashboard summary cache may contain `loadStatsByContext`; selection continues to require the exact date, shift, and group key and matching payload fields. No neighboring cached context is used.

## 17. Read Race Protection

`createLoadStatsRequestTracker()` issues an incrementing token containing the exact normalized selection and serialized key. The editor and clinic modal commit success, missing, error, and loading completion only when the token is still current. Delayed results for a prior date, shift, or group cannot clear or overwrite the newer selection.

## 18. Save Race Protection

The Save handler snapshots selection, areas, form values, ideals, and actor before awaiting. A selection change cannot alter the write destination. A stale completion does not reload or replace the newer form; its success message names the saved context. A synchronous ref prevents duplicate simultaneous Save writes.

## 19. Permission Behavior

`canEditLoadStats()` delegates to the existing `canUseDashboard()` role capability. The approved `owner`, `operation`, `line_manager`, and `supervisor` behavior is preserved. Other roles remain outside the normal Home entry and are read-only if the route is opened directly. Firestore backend security was not changed.

## 20. Remaining Load Stats Logic in the Dashboard Screen

The screen retains UI orchestration, explicit tile selection, grouping of the six current/next reads, status rendering, clinic row choice, and demo-summary fixture creation. Firestore document access, persisted snapshot normalization, exact selection checks, missing defaults, and document ID rules are delegated. `loadStatsContext.ts` remains only as a compatibility adapter for existing tests and callers and delegates to the same identity/selectors.

## 21. Visible Behavior Changes

No layout, Safe Area, card, modal, labels for normal submitted/missing data, totals, calculations, or navigation flow changed. Required safety corrections are limited to distinguishing a clinic read failure from Not Submitted, preventing stale results, and enforcing the already approved read-only role boundary on a directly opened route.

## 22. Firebase Reads Added

0. The existing single-document reads were moved behind the service.

## 23. Firebase Writes Added

0. The existing explicit merged save was moved behind the service.

## 24. Listeners Added

0.

## 25. Functions Changes

None. Functions files were syntax-checked only.

## 26. Firestore Rules/Index Changes

None.

## 27. Safe Area Changes

None.

## 28. Test Results

- `npm run typecheck`: pass.
- Load Stats service smoke: 27/27 pass.
- Load Stats/orientee/reminder: 14/14 pass.
- Dashboard context/midnight: 26/26 pass.
- Dashboard Education calendar: 15/15 pass.
- Dashboard Phase 0 characterization: 41/41 pass.
- Schedule code contract: 58/58 pass.
- Orientee context resolution: 45/45 pass.
- `node --check` for `functions/index.js`, `functions/rosterSync.js`, `functions/orienteeMatching.js`, and `functions/shared/domain/scheduleCodes.js`: pass.
- `git diff --check`: pass; only existing line-ending warnings were reported.

## 29. Remaining Risks

Firestore rules were intentionally not changed, so backend authorization remains whatever the deployed rules currently enforce. Load Stats metadata still uses the legacy `updatedAt/updatedBy/updatedByName` contract and document existence as submission state. The existing dashboard summary cache still owns its broader cache lifetime; this phase only guarantees exact Load Stats key validation within it.

## 30. Exact Deployment Requirement

This is app-only TypeScript/JavaScript. Releasing it requires an EAS Update for compatible installed runtimes. No native build and no Firebase Functions deployment are required. No deployment was performed.

## 31. Rollback Steps

Restore the three modified tracked files from the pre-phase revision and remove only the seven new Phase 3 files listed above. Preserve all pre-existing untracked audit artifacts. If committed later, revert that specific commit rather than resetting the repository.

## 32. Next Recommended Phase

Run a non-production interactive QA pass across rapid date/shift/group changes, a missing exact document, an all-zero submitted document, a delayed network response, and an explicit save. Keep any future Firestore rules review separate from this app-only extraction.
