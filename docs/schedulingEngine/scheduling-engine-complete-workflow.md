# Scheduling Engine Complete Workflow

DutySync Scheduling Engine is owner-only. It uses Staff Directory as identity and Scheduling Profiles as scheduling decisions.

## Workflow

1. Open Profile > Scheduling Engine.
2. Open Settings and seed/update master data.
3. Open Employee Profiles and repair Scheduling Profiles from Staff Directory.
4. Open Demand and create a future period demand plan.
5. Open Availability and add manual hard blocks when existing app data is not enough.
6. Open Exceptions and add employee/code hard blocks.
7. Open Period Overrides and add Ramadan or other period rules.
8. Open Analyzer and resolve blockers.
9. Open Draft Scheduler and generate a draft.
10. Open Review Draft, acknowledge missing coverage if operationally accepted, then save.
11. Open Publish, type `ISSUE SCHEDULE`, and publish a versioned schedule.
12. Open Active Schedule to view the active pointer and version.
13. Open Rollback / Safety, type `ROLLBACK SCHEDULE`, and restore the previous active version if needed.

## Owner-Only Rule

Scheduling workflow screens are available only to Owner role. Non-owner users see a blocked state.

## No Legacy Writes

The new scheduling workflow does not write to:

- `employeeRosters`
- `rosterDailyCoverage`
- `rosterUploads`
- `swapAvailabilityIndex`
- `onCallDaily`

Existing app import/sync/current schedule behavior remains separate.
