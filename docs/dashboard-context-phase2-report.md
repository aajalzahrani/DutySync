# Dashboard Context Phase 2 Report

## 1. Files Inspected

- `app/OperationsDashboardScreen.tsx`
- `app/shiftTiming.ts`
- `app/loadStatsContext.ts`
- `app/roles.ts`
- `app/theme.ts`
- `scripts/dashboard-phase0-characterization.ts`
- `scripts/load-stats-orientee-reminder-smoke.ts`
- `scripts/schedule-code-contract-smoke.ts`
- `scripts/orientee-context-resolution-smoke.ts`

## 2. Files Created

- `app/dashboard/dashboardTypes.ts`
- `app/dashboard/dashboardContext.ts`
- `scripts/dashboard-context-smoke.ts`
- `docs/dashboard-context-phase2-report.md`

## 3. Files Changed

- `app/OperationsDashboardScreen.tsx`
- `app/shiftTiming.ts`

No Functions, native, Safe Area, Firestore rules, or configuration files changed.

## 4. Context Type

`DashboardContext` is a readonly, runtime-frozen value containing the captured ISO instant, Riyadh calendar date, operational service date and shift, current and next slots, selected-card context, Education calendar context, Load Stats context, user role, and the first/next clinic business dates. Nested slots are also frozen.

## 5. Captured Timestamp Strategy

`loadDashboard()` captures one `Date` and immediately calls `buildDashboardContext()`. The resulting context is stored in the load token and passed through that request. The pure builder never calls `new Date()` or `Date.now()` and derives all values from the supplied instant.

Demo mount/focus loads follow the same pattern. Duplicate in-flight requests reuse the existing promise and its original context.

## 6. Riyadh Calendar Date Result

`buildDashboardTimeContext()` uses `Intl.DateTimeFormat` with `timeZone: "Asia/Riyadh"`, Gregorian calendar, and Latin digits. It produces a deterministic `YYYY-MM-DD` date key independent of the device or test process timezone.

## 7. Operational Date Result

The builder passes the explicit Riyadh date and hour to `getOperationalShiftSlotsForCalendarClock()` in `app/shiftTiming.ts`. Before 07:00 the service date is the preceding calendar date and the shift is Night. From 07:00 through 18:59 it is the current date and Day. At and after 19:00 it is the current date and Night.

## 8. Current/Next Slot Behavior

- Before 07:00: previous date Night, then current date Day.
- 07:00-18:59: current date Day, then current date Night.
- At/after 19:00: current date Night, then next date Day.

The existing `getOperationalShiftSlots(now)` now delegates to the same explicit calendar-clock rule, preserving its public behavior.

## 9. Selected Context Independence

The selected card date/shift are separate from the operational current slot. Selecting or closing a card updates only `selectedDateKey`, `selectedShift`, `loadStatsDateKey`, and `loadStatsShift` on a new frozen context value. The load cycle reads the selected-card ref synchronously so a refresh started by a card edit does not capture stale React state.

## 10. Load Stats Context Behavior

No Load Stats document IDs, queries, writes, validation rules, routing, or business behavior changed. The context exposes the selected date and shift independently for later consumers; existing Load Stats code remains authoritative.

## 11. Dashboard Loaders Migrated

- `loadDashboard()` captures and identifies the context.
- `runDashboardLoad()` uses the token context for cache validation, refresh metadata, and all nested loaders.
- `loadWeeklyRosterCoverage(context)` uses the captured operational start slot.
- `loadOperationalCoveragePair(context)` uses captured current/next slots.
- `loadOnCallForwardWeek(context)` uses the captured Riyadh calendar date.
- `buildCoverageDay(..., context)` no longer resolves an independent operational slot.
- `buildDemoDashboardBundle(context)` and demo Load Stats timestamps use the captured instant.
- Dashboard render current/next slots and clinic dates use the committed context.

No Firestore call was added; existing calls only received deterministic date/slot inputs.

## 12. Loaders Still Using Independent Time

No authoritative dashboard coverage loader resamples the clock during a request. Remaining direct clock use in `OperationsDashboardScreen.tsx` is outside that data-load identity:

- component bootstrap and the start of each real/demo load capture the intended new cycle instant;
- refresh cooldown display/checks use `Date.now()`;
- Today/Tomorrow 9D defensive UI fallbacks still use `new Date()` because Phase 2 explicitly excludes the Today 9D correction;
- selected Education detail fallback uses `new Date()` only when its card has no date/coverage day;
- Refresh Matches uses current time for feedback text;
- generic `fallbackCoverageDay()` retains legacy clock behavior only when no explicit shift is supplied.

## 13. Stale-Response Protection

`latestDashboardLoadRef` now stores a frozen `DashboardLoadToken` containing an incrementing ID, context key, and exact `DashboardContext`. Summary, loading, coverage, and on-call state commits remain behind `isCurrentRequest()`, which checks all three identities. An older response cannot commit after a newer calendar/operational context starts.

The context key includes current/next operational slots plus the Riyadh calendar date. This matters across midnight, when operational Night coverage can remain unchanged while clinic calendar context must roll forward.

## 14. Visible Behavior Changes

There is no layout, Safe Area, modal, padding, or visual redesign. Clinic cards continue to display their explicit resolved dates. Their date source is now corrected and deterministic:

- Thursday before midnight resolves to Thursday.
- Friday and Saturday resolve to Sunday.
- Sunday resolves to Sunday.
- A weekday before 07:00 uses that Riyadh calendar date, not the prior Night service date.

The first/next business-day behavior is preserved. Coverage, Education orientee matching, and schedule-code classification are unchanged.

## 15. Firebase Reads Added

0. Existing loaders and query counts are reused. The calendar date is included in request deduplication so a focus/load after midnight cannot reuse an in-flight pre-midnight clinic context.

## 16. Firebase Writes Added

0. Existing local cache writes and dashboard metadata behavior remain in place; no Firestore write call was added or changed.

## 17. Functions Changes

None. All requested Node syntax checks pass against the unchanged Functions files.

## 18. Safe Area Changes

None.

## 19. Test Results

- TypeScript: pass (`npx tsc --noEmit`).
- Dashboard context smoke: 18/18 pass.
- Phase 0 characterization: 41/41 pass.
- Load Stats/orientee/reminder: 14/14 pass.
- Schedule code contract: 58/58 pass.
- Orientee context resolution: 45/45 pass.
- Functions Node syntax checks: pass for all four requested files.
- `git diff --check`: pass.

## 20. Remaining Risks

A dashboard left continuously open does not have a midnight-specific automatic trigger. Clinic context recalculates on dashboard load, manual refresh, app/screen focus, the existing two-hour dashboard interval, or another existing load trigger. Therefore it is not guaranteed to update exactly at 00:00 while continuously open; it updates on the next existing trigger. No per-second timer was added.

The explicitly excluded Today/Tomorrow 9D UI fallbacks still have independent clock reads and should be addressed only in their approved later phase.

## 21. Next Recommended Phase

Use `educationCalendarDateKey` for the separately approved Today 9D UI correction, then characterize the midnight-open behavior before deciding whether a lightweight one-shot calendar-boundary trigger is warranted. Do not combine that work with Load Stats or Education matching changes.
