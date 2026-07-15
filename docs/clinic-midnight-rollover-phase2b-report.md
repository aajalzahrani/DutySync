# Clinic Midnight Rollover Phase 2B Report

## Timer Strategy

`createClinicMidnightScheduler()` in `app/dashboard/clinicMidnightRollover.ts` owns one timeout handle. `schedule()` clears any existing handle before creating a one-shot timeout for the next Asia/Riyadh midnight. When it fires, it captures one new `Date`, invokes the rollover callback with that exact object, and schedules the following midnight.

`getMillisecondsUntilNextRiyadhMidnight(now)` derives Riyadh hour, minute, and second from the supplied instant using the existing fixed `Asia/Riyadh` formatter. It does not depend on the device timezone and does not sample another clock.

No per-second, per-minute, or new periodic interval was added.

## Screen Lifecycle

`OperationsDashboardScreen` creates one scheduler in a focused effect:

- initial screen mount schedules the next midnight;
- focus clears/replaces the pending timeout and schedules from the new focus time;
- blur clears the timeout;
- effect cleanup/unmount clears the timeout and removes both navigation listeners;
- the ref is cleared only when it still points to that scheduler instance.

Repeated focus events cannot accumulate timers because every schedule operation clears the previous handle first.

## Midnight Context Update

At the boundary, `handleClinicMidnightRollover(capturedNow)`:

1. builds one new immutable `DashboardContext` from the supplied boundary timestamp;
2. updates `dashboardContext` immediately, which updates the two clinic cards from already loaded weekly coverage;
3. creates the next dashboard load token and makes it the latest request identity;
4. regenerates demo data locally for demo users;
5. invokes the existing authoritative `loadDashboard(true, true, capturedNow)` only if loaded weekly coverage does not include both newly resolved clinic dates.

The operational service date remains independent. At weekday midnight before 07:00, the clinic date is the new Riyadh calendar date while the operational Night service date remains the previous date.

## Clinic UI At Midnight

Yes. While the Operations Dashboard remains focused, the context state changes when the one-shot timeout fires at the next Riyadh midnight. The existing clinic card layout is unchanged; its explicit displayed date and data selection rerender from the new context.

Verified transitions:

- Thursday 23:59:59 to Friday 00:00: clinic date changes to Sunday.
- Friday to Saturday: clinic date remains Sunday.
- Saturday to Sunday: clinic date remains Sunday.
- A normal weekday midnight: clinic date changes to the new weekday.
- Before 07:00: clinic date does not use the prior operational service date.

## Firestore Read Impact

Normal midnight rollover adds zero Firestore reads. It uses the already loaded `weeklyCoverage` when both required clinic dates are present.

If either required clinic date is absent, Phase 2B reuses `loadDashboard(true, true, capturedNow)`. That conditional recovery executes the existing authoritative full dashboard read path, including its existing summary, coverage settings, weekly roster coverage, operational pair, on-call, Load Stats, event/booking impact, schedule status, and request snapshot reads. The exact count remains data-dependent because event and booking queries vary. No new query implementation, listener, collection, or per-clinic query was added.

## Stale Response Protection

The dashboard load token creation and comparison are centralized in `dashboardContext.ts`. The token contains an incrementing ID, a context key containing current slot, next slot, and Riyadh calendar date, and the exact immutable context object.

Midnight installs a new token before updating the UI. A pre-midnight request therefore fails `isCurrentDashboardLoadToken()` and cannot commit summary, loading, coverage, or on-call state after rollover. A focused test confirms the old token is rejected.

## Timer Cleanup

The scheduler unit test proves that repeated scheduling leaves one pending timeout, firing reschedules one timeout, and `clear()` removes it. A source-boundary test confirms the dashboard binds `scheduler.clear` to blur and calls `scheduler.clear()` in effect cleanup. No clinic-related `setInterval` exists.

## Files Changed In Phase 2B

- `app/OperationsDashboardScreen.tsx`
- `app/dashboard/dashboardContext.ts`
- `app/dashboard/clinicMidnightRollover.ts` (created)
- `scripts/dashboard-context-smoke.ts`
- `docs/clinic-midnight-rollover-phase2b-report.md` (created)

The existing uncommitted Phase 2 files and unrelated untracked audit artifacts remain present and were not removed or staged.

## Safety Boundaries

- Dashboard layout changed: no.
- Safe Area changed: no.
- Load Stats behavior or document keys changed: no.
- O-code, Education matching, or schedule classification changed: no.
- Firebase Functions changed: no.
- Firestore rules changed: no.
- Power Automate changed: no.
- Dependencies installed: none.
- New listeners: 0.
- New Firestore write calls: 0.
- Deploy: not performed.
- Commit: not performed.

## Test Results

- `npm run typecheck`: pass.
- Dashboard context and midnight rollover smoke: 26/26 pass.
- Phase 0 characterization: 41/41 pass.
- Load Stats/orientee/reminder: 14/14 pass.
- Schedule code contract: 58/58 pass.
- Orientee context resolution: 45/45 pass.
- `git diff --check`: pass.
