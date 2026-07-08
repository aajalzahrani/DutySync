# Sprint 1 — Real Scheduling Workbench Shell

## Scope

Create a lightweight, owner-only entry from Profile into a real Scheduling Engine workbench shell.

## Entry decision

- Entry point: `ProfileScreen`.
- Visibility: Owner only.
- Operations access: deferred until the concept is validated.
- Dashboard: unchanged to avoid adding weight to the main operational dashboard.

## Allowed changes

- Add `app/SchedulingEngineWorkbenchScreen.tsx`.
- Register the screen in `App.tsx`.
- Change the existing Profile Scheduling Engine row to navigate to the new workbench shell.
- Keep existing `SchedulingProfileReview` route available but no longer use it as the Profile entry point.

## Forbidden changes

- No Firebase writes.
- No scheduling generation.
- No auto-scheduler.
- No publish action.
- No change to current schedule behavior.
- No change to roster import behavior.
- No dashboard entry.
- No Operations visibility yet.

## Workbench sections

1. Settings
2. Employee Profiles
3. Booking / Availability
4. Exceptions
5. Demand
6. Period Overrides
7. Analyzer
8. Draft Scheduler
9. Review Draft
10. Publish

## Safety behavior

The screen is a shell only. Cards show status and context but do not execute scheduling, drafts, publishing, or persistence.

## Done criteria

- Owner can see Scheduling Engine in Profile.
- Non-owner roles do not see the Profile entry.
- Direct route access is guarded by an owner-only screen check.
- `npx tsc --noEmit` passes.
- `npm run scheduling:smoke` passes.
- Git diff only includes the intended files.
