# Scheduling Rollback Flow

Status: live rollback adapter added with approval contract.

Rollback requires:
- Owner role.
- Publish id.
- Rollback snapshot id.
- Audit record.
- Typed confirmation: `ROLLBACK SCHEDULE`.

Rollback updates only:
- `scheduleActivePeriods/{periodId}`
- `scheduleActivePeriods/{periodId}/audit/{rollbackAuditId}`

It does not delete `scheduleVersions` and does not write legacy schedule paths.
