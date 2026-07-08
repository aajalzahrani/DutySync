# Live Scheduling Rollback

Status: live adapter implemented with dependency injection.

Rollback requires:
- Owner role.
- Period id.
- Publish id.
- Existing rollback snapshot.
- Restored version id.
- Typed confirmation: `ROLLBACK SCHEDULE`.

Rollback updates only the active pointer at `scheduleActivePeriods/{periodId}` and writes rollback audit under that period. Schedule versions are never deleted.
