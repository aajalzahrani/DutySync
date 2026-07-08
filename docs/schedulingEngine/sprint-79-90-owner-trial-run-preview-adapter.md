# Sprint 79-90 - Owner Trial Run Preview Adapter

## Scope

This batch connects the read-only Scheduling Preview screen to a local owner trial run preview adapter.

## Added

- `schedulingOwnerTrialRunPreviewAdapter.ts`
- `schedulingOwnerTrialRunPreviewAdapterSmokeTest.ts`
- `SchedulingRunPreviewScreen.tsx` now reads from the owner trial run preview adapter.

## Safety

- No Firebase writes.
- No current schedule writes.
- No publish execution.
- Save draft remains locked.
- Publish remains locked.
- Preview remains owner-only/read-only via the route gate added earlier.

## Next

Connect real Scheduling Profile, Demand, Availability, Exceptions, Period Override, Analyzer, and Draft Run Package inputs into the adapter while preserving the same safety locks.
