# Live Versioned Publish Adapter

Status: live adapter implemented with dependency injection.

Approved write order:
1. `schedulingRollbackSnapshots/{snapshotId}`
2. `scheduleVersions/{versionId}`
3. `schedulingPublishes/{publishId}`
4. `scheduleActivePeriods/{periodId}`

The active pointer update is last. The adapter never writes to:
- `employeeRosters`
- `rosterDailyCoverage`
- `rosterUploads`
- `swapAvailabilityIndex`
- `onCallDaily`

Required confirmation:
- `ISSUE SCHEDULE`
