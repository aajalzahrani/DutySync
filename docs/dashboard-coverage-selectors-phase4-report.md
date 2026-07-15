# Dashboard Coverage Selectors Phase 4 Report

## 1. Current Branch and HEAD

- Branch: `master`
- HEAD: `effb2f5c0c5c711f4d101e688c0192da929cd1e7`
- HEAD subject: `Extract Load Stats service and protect selection races`

## 2. Worktree State Before Editing

Tracked and staged changes were empty. Existing untracked audit material was preserved: `audit-input-period5/`, `audit-output/`, timestamped dashboard census reports, existing dashboard audit reports, and existing local audit scripts. No file was staged, stashed, reset, cleaned, committed, or deployed.

## 3. Files Inspected

The audit covered `app/OperationsDashboardScreen.tsx`, `app/dashboard/dashboardTypes.ts`, `app/dashboard/dashboardContext.ts`, `app/shiftTiming.ts`, `app/orienteeUtils.ts`, `app/scheduleCodeContract.ts`, `app/loadStatsContext.ts`, all production files under `app/loadStats/`, the required dashboard and Load Stats smoke scripts, and the approved Phase 0, Phase 2, Phase 2C, and Phase 3 reports. Repository-wide searches covered coverage-day construction, current/next mapping, staff/orientee rows, supervisors, events, bookings, cards, modals, and collection operations.

## 4. Files Created

- `app/dashboard/coverage/coverageTypes.ts`
- `app/dashboard/coverage/coverageSelectors.ts`
- `scripts/dashboard-coverage-legacy-oracle.ts`
- `scripts/dashboard-coverage-selectors-smoke.ts`
- `docs/dashboard-coverage-selectors-phase4-report.md`

## 5. Files Changed

- `app/OperationsDashboardScreen.tsx`

No unrelated tracked file was changed. Existing untracked audit files were not modified or removed.

## 6. Exact Coverage Calculations Found in the Screen

The pre-extraction screen contained 14 cohesive calculation blocks: numeric coverage-day aggregation; Day duty-row collection; Night duty-row collection; category coverage-row collection; orientee-row collection; employee deduplication/identity; row ordering; event applicability; booking/unavailable-event exclusion; code-change/support-event application; post-event recounting; manual adjustment projection; CC/GC/ER card/tile projection; current/next block ordering; and orientee status partitioning. Closely related helpers are counted as one block where they jointly produce one result.

Exact legacy behavior was:

- Raw numeric fields were summed with the existing numeric coercion.
- Duty rows required name, area, and code and excluded O-codes.
- Duty dedupe key was `area|employeeId-or-name|shiftCode`; coverage-row key was `category|employeeId-or-name|shiftCode`; orientee key included identity, O-code, trainer area, and trainer shift.
- First encountered duplicate won; returned staff/orientee arrays were sorted by employee name using `localeCompare(..., 'en')`.
- Leading zeros in source coverage rows remained in `employeeIdNormalized`; the separate manual-adjustment key normalization retained its existing zero-stripping behavior.
- Supervisors remained in `coverageStaff` and outside CC/GC/ER card rows.
- Missing arrays became empty arrays. Missing/null/string numeric fields retained the existing `safeNumber` behavior.
- Booking impacts and active shift events used the same event-impact path. Inactive events were ignored.
- Cards used filtered shift rows and `currentCounted`; their modal received the same tile `staff` array. The original roster numeric value remained separately available as `rosterCount`.
- Orientee row construction and trainer matching remained Education-specific in the screen. Only the final matched/manual, unmatched, and unassigned partition/count projection was extracted.

## 7. Exact Selectors Created

`coverageSelectors.ts` now provides `selectCoverageDayFromDocuments`, `selectCoverageDayWithEventImpacts`, `selectCoverageDayWithAdjustments`, `selectCoverageTile`, `selectCoverageShiftBlock`, `selectOrderedCoverageSections`, `selectOrienteeStatusProjection`, `selectCoverageShiftFromOperationalSlot`, and `selectCoverageTotalForShift`. It also owns the exact shared identity, count, adjustment-member, event-area, and shift-normalization helpers used by dashboard orchestration.

The selector module is pure: no React, React Native, Firebase, Firestore, dashboard screen, Load Stats Firestore service, clinic scheduler, clock sampling, global mutable state, or Functions import.

## 8. Input Types

`coverageTypes.ts` centralizes the existing compatible models: `CoverageDay`, `OnDutyStaffMember`, `OrienteeStaffMember`, `OrienteeManualAssignment`, `OrienteeDetailRow`, `DashboardEventImpact`, `StaffAdjustmentDoc`, `SelectedCoverageTile`, `CoverageShiftKey`, `CoverageShiftBlock`, and `CoverageStatusSummary`. `CoverageDaySelectorInput` explicitly receives date, documents, optional forced shift, and the already-resolved current operational slot.

## 9. Output Types

Selectors return the existing `CoverageDay`, `SelectedCoverageTile`, and `CoverageShiftBlock` shapes. Orientee status selection returns the original ordered rows plus matched/manual, unmatched, and unassigned arrays and their counts. No new persisted or display-only business fields were introduced.

## 10. CC Parity Result

CC Day and Night document totals, duty rows, event-adjusted values, card values, modal rows, labels, and ordering are deeply equal to the legacy oracle.

## 11. GC Parity Result

GC Day and Night document totals, duty rows, event-adjusted values, card values, modal rows, labels, and ordering are deeply equal to the legacy oracle.

## 12. ER Parity Result

ER Day and Night document totals, duty rows, event-adjusted values, card values, modal rows, labels, and ordering are deeply equal to the legacy oracle.

## 13. Current-Slot Parity

The selector consumes the supplied immutable current slot and preserves the legacy forced/current shift mapping. It does not call `shiftTiming`, sample a clock, or infer a different slot.

## 14. Next-Slot Parity

The supplied next date/shift remains authoritative. Fixed-context tests verify that current and next blocks are not swapped or recalculated.

## 15. Supervisor Parity

Single and multiple supervisor fixtures remain in `coverageStaff` with their original order after the existing name sort. They remain excluded from CC, GC, and ER tile rows/counts.

## 16. Working/Non-Working Parity

Working duty rows retain the exact name/area/code requirements and O-code exclusion. Unknown, incomplete, and non-duty rows retain their prior omission behavior. No new working/non-working classifier or category was added.

## 17. Orientee Matched Parity

Rows with `matched` or `manual` status remain members of the matched projection in their original row order. Trainer matching itself remains in the existing Education-specific workflow.

## 18. Orientee Unmatched Parity

Only existing `unmatched` rows enter the unmatched projection, with status spelling, membership, and order unchanged.

## 19. Orientee Unassigned Parity

Only existing `unassigned` rows enter the unassigned projection, with status spelling, membership, and order unchanged.

## 20. Booking Exclusion Parity

Confirmed booking impacts still enter the existing dashboard event array and remove the same matching staff row once for the same date/shift/person key. The synthetic booking fixture is deeply equal before and after extraction.

## 21. Shift-Event Exclusion Parity

Active unavailable events, inactive events, code changes, and support events preserve applicability, matching, removal/insertion, deduplication, recounting, and sort behavior. All five event fixture categories passed.

## 22. Duplicate Behavior Parity

Duplicate duty, coverage, and orientee rows retain the exact old keys and first-wins behavior. A missing employee ID retains the same name fallback. The same employee may still appear in separate source arrays where the legacy implementation allowed it.

## 23. Ordering Parity

Every compared array used deep strict equality. Existing employee-name ordering, first-wins duplicate behavior, section order, and orientee status membership order are unchanged. The large 80-row fixture confirms deterministic ordering.

## 24. Missing-Data Parity

Empty documents, missing coverage days, missing arrays, null optional fields, undefined values, numeric zero, string zero, empty strings, and nonnumeric strings all produce the same result shapes and values as the legacy oracle.

## 25. Card Count Parity

For each fixture and both shifts, the CC/GC/ER tile count, roster count, minimum, Load Stats need, final need, gap, adjustment delta, and labels are deeply equal to the old calculation.

## 26. Modal Row Parity

CC/GC/ER modal rows continue to come from the same `SelectedCoverageTile.staff` array used by the extracted tile projection. Clinic and Education modal construction was intentionally not moved or changed.

## 27. Fixture Count

30 self-contained synthetic fixtures. No production employee name, ID, email, workbook, or Firebase data is used.

## 28. Comparison Count

134 old/new deep strict comparisons, including deterministic repeats and the characterized manual adjustment projection.

## 29. Mismatch Count

0. No mismatch category was observed.

## 30. Remaining Duplicate Coverage Logic in the Screen

0. The screen no longer contains `buildCoverageDay`, duty/coverage/orientee collectors, event-impact calculation, post-event recounting, coverage-day adjustment projection, tile construction for CC/GC/ER, section ordering, or orientee status partitioning.

Remaining collection operations were classified as follows:

- UI-only rendering/search/action state: modal search and display sort, quick-code target presentation, optimistic manual actions, weekly chart scaling.
- Loader/data-fetch orchestration: unique date/query context construction, event query result filtering, upload metadata totals, Load Stats context reads.
- Education-specific outside Phase 4: orientee context, trainer pool/matching, manual trainer assignments, Education row creation.
- Load Stats-specific outside Phase 4: exact context construction and Firestore adapter calls.
- Clinic-specific outside Phase 4: clinic detail tile projection and clinic Load Stats labels.
- Remaining duplicate coverage calculation: none.

The unused legacy selected-tile adjustment calculation block was removed from the screen; it had no call site and therefore no runtime behavior.

## 31. Visible Behavior Changes

None. Cards, modals, labels, ordering, layout, colors, icons, spacing, typography, loading/empty rendering, current/next mapping, Clinic, Education, and Load Stats presentation are unchanged.

## 32. Firebase Reads Before/After

Runtime Firestore read call sites, collections, document IDs, query filters, ordering, and limits are unchanged. Reads added: 0. Selector and parity scripts perform no Firebase access.

## 33. Firebase Writes Before/After

Firestore write call sites, collections, payload shapes, and document IDs are unchanged. Writes added: 0. No data was written during this phase.

## 34. Listeners Before/After

Existing listener behavior is unchanged. Listeners added: 0.

## 35. Cache Behavior Before/After

Dashboard cache keys, schema version, duration/cooldown, eligibility, invalidation, serialization, and state commit behavior are unchanged.

## 36. Functions Changes

None. Firebase Functions source and exports were not modified. Required Node syntax checks passed.

## 37. Firestore Rules/Index Changes

None. `firestore.rules` and index configuration were not modified.

## 38. Safe Area Changes

None. Safe Area containers, insets, padding, and visible layout were not changed.

## 39. Test Results

- `npm run typecheck`: pass.
- Coverage selector parity: 41/41; 30 fixtures; 134 comparisons; 0 mismatches.
- Dashboard Phase 0 characterization: 41/41.
- Dashboard context/midnight: 26/26.
- Education calendar: 15/15.
- Load Stats service: 27/27.
- Load Stats/orientee/reminder: 14/14.
- Schedule code contract: 58/58.
- Orientee context resolution: 45/45.
- `node --check` for all four required Functions files: pass.
- `git diff --check`: pass after report creation.

## 40. Remaining Risks

The parity suite is synthetic and cannot prove every possible malformed historical document shape, although it deliberately covers null, missing, duplicate, unknown, event, adjustment, and large-order cases. Clinic-specific tile projection and detailed Education trainer-row construction remain in the screen by explicit phase boundary. Manual adjustment UI still performs its existing optimistic row updates; shared identity/count helpers are now canonical selectors, but the interaction workflow was not redesigned.

## 41. Exact Deployment Requirement

No deployment was performed. This is app TypeScript only with no native dependency/configuration change, so release can use EAS Update/OTA for a compatible runtime. No native build, Firebase Functions deploy, Firestore migration, rules deploy, or index deploy is required.

## 42. Rollback Steps

Before any commit, rollback consists of restoring only `app/OperationsDashboardScreen.tsx` to HEAD and removing the five Phase 4 files listed above. After a future isolated commit, revert that single commit. No data rollback or cache migration is required because persisted behavior and schema did not change.

## 43. Next Recommended Phase

Keep business rules frozen and extract the remaining large modal rendering/action orchestration into focused UI components only after adding interaction characterization. Clinic and Education selectors should remain in their existing canonical domains; do not merge them into coverage selectors merely to reduce file length.
