# Dashboard Education Calendar Phase 2C Report

## 1. Current HEAD

`8781002d52f54ca69dd32357b8accd489b618a8c` (`8781002 Add deterministic dashboard context and clinic midnight rollover`)

## 2. Worktree State Before Editing

The tracked worktree was clean. Existing untracked audit inputs, outputs, timestamped reports, and local audit scripts were present and preserved. Nothing was reset, cleaned, stashed, staged, deleted, or overwritten.

## 3. Files Inspected

- `app/OperationsDashboardScreen.tsx`
- `app/dashboard/dashboardTypes.ts`
- `app/dashboard/dashboardContext.ts`
- `app/dashboard/clinicMidnightRollover.ts`
- `app/shiftTiming.ts`
- `app/orienteeUtils.ts`
- `app/scheduleCodeContract.ts`
- `functions/shared/domain/scheduleCodes.js` (read-only canonical predicate verification)
- `scripts/dashboard-context-smoke.ts`
- `scripts/dashboard-phase0-characterization.ts`
- `scripts/load-stats-orientee-reminder-smoke.ts`
- `docs/dashboard-context-phase2-report.md`
- `docs/clinic-midnight-rollover-phase2b-report.md`

## 4. Files Created

- `app/dashboard/educationCalendarContext.ts`
- `scripts/dashboard-education-calendar-smoke.ts`
- `docs/dashboard-education-calendar-phase2c-report.md`

## 5. Files Changed

- `app/OperationsDashboardScreen.tsx`

## 6. Today 9D Authoritative Date

Today 9D uses only `dashboardContext.educationCalendarDateKey`. `buildEducationCalendarContext()` validates that explicit `YYYY-MM-DD` key and exposes it as `todayDateKey`. It does not use the operational service date, current slot, selected card, Load Stats context, device-local date, or an internal clock.

## 7. Tomorrow 9D Authoritative Date

Tomorrow 9D is `addIsoDateDays(todayDateKey, 1)`. It is the next Gregorian calendar date and does not use `nextSlot`, because the next operational slot can remain on the same calendar date.

## 8. Weekend Behavior

Education does not skip weekends. Thursday advances to Friday, Friday to Saturday, and Saturday to Sunday. Clinic weekend behavior is unchanged and remains separate.

## 9. Before-07:00 Behavior

At 05:59 and 06:59:59 Riyadh, the operational Night service date is the previous date, but Today 9D remains the current Riyadh calendar date and Tomorrow 9D remains its next calendar date.

## 10. Midnight Behavior

No Education timer was added. The existing Phase 2B midnight scheduler commits a new `DashboardContext`; the Education calendar and both tiles derive from that context on render. If a Today/Tomorrow Education modal is open, the selected tile is replaced with the corresponding new-date tile after the context date changes.

## 11. Education Predicate

All Education staff filtering uses the existing canonical `isEducation9DCode()` export from `app/scheduleCodeContract.ts`, which accepts exactly normalized `^9D\d+$`. Numbered forms such as `9D1`, `9D01`, and `9D12` are included. Generic or alternate 9-duty forms such as `9D`, `9DA`, `ED`, and `9A` are excluded. The shared schedule-code contract was not modified.

## 12. Shared Count/Modal Selector

`selectEducationCoverageForDate()` is the single date-scoped source for each tile. It returns the exact coverage day, unique canonical Education staff, and unique date-valid orientees. `buildEducationTile()` places those same arrays into the selected tile used by the modal. The card value, card orientee count, staff modal rows, and orientee modal rows therefore share one selected result.

The existing local `getEducationOrienteesForCoverageDay()` remains the modal entry point, but now delegates to the same pure selector implementation and requires an explicit date.

## 13. Deduplication Behavior

Staff and orientees deduplicate first by normalized employee ID. If no ID exists, a normalized name fallback is used; the orientee fallback also includes source roster context. Explicit rows from another date are excluded. Results are sorted deterministically without mutating source arrays.

## 14. Selected-Card Independence

Education dates derive only from `educationCalendarDateKey`. Selecting another date or Night shift updates selected and Load Stats context but cannot change Today/Tomorrow 9D dates.

## 15. Remaining Direct Clock Reads

No unresolved Education/9D clock read remains.

Remaining reads in `OperationsDashboardScreen.tsx` are classified as:

1. Dashboard cycle capture: initial context, demo load, and `loadDashboard` default timestamp.
2. Clinic midnight rollover capture: the Phase 2B scheduler `getNow` callback.
3. Cooldown/feedback timestamp: refresh cooldown calculations and Refresh Matches feedback.
4. Unrelated fallback: generic `fallbackCoverageDay()` retains its pre-existing clock fallback when no shift is supplied.
5. Unresolved Education clock read: 0.

## 16. Stale-Response Protection

Phase 2B request identity is reused without duplication. A post-midnight context installs a newer token containing the calendar date, so a pre-midnight response fails `isCurrentDashboardLoadToken()` and cannot restore old summary state. Education derives from the currently committed context, not from a response-local timestamp.

## 17. Visible UI Changes

No layout, title, icon, card order, modal layout, text, Safe Area, color, typography, or spacing changed. The permitted behavioral corrections are that Today/Tomorrow use the correct dates, canonical counts, and matching modal rows.

## 18. Firebase Reads Added

0. The selector operates only on `weeklyCoverage` already loaded by the dashboard.

## 19. Firebase Writes Added

0.

## 20. Functions Changes

None. Functions files were read only for predicate and syntax verification.

## 21. Safe Area Changes

None.

## 22. Test Results

- `npm run typecheck`: pass.
- Dashboard context/midnight: 26/26 pass.
- Dashboard Education calendar: 15/15 pass.
- Phase 0 characterization: 41/41 pass.
- Load Stats/orientee/reminder: 14/14 pass.
- Schedule code contract: 58/58 pass.
- Orientee context: 45/45 pass.
- Four requested Functions syntax checks: pass.
- `git diff --check`: pass.

## 23. Remaining Risks

If the already loaded weekly dataset does not contain an explicit Today or Tomorrow date, the selector returns an empty result rather than inventing a date or sampling the device clock. This is deterministic and preserves the no-new-read boundary, but the card will remain empty until an existing dashboard refresh supplies that date.

## 24. Exact Deployment Requirement

The change is app-only TypeScript/JavaScript and requires an EAS Update to release to the compatible installed runtime. It does not require a native build or Firebase Functions deployment. No deployment was performed in this task.

## 25. Rollback Steps

Before staging or committing, restore `app/OperationsDashboardScreen.tsx` from HEAD and remove only the three new Phase 2C files listed above. Preserve all unrelated untracked audit artifacts. If Phase 2C is committed later, revert that specific commit rather than resetting the repository.
