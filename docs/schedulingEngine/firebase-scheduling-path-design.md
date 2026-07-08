# Firebase Scheduling Path Design

Status: owner-approved design locked. Live publish paths are verified behind safety gates.

Discovered live schedule paths currently used by DutySync:
- `employeeRosters`
- `rosterDailyCoverage`
- `rosterUploads`
- `swapAvailabilityIndex`
- `onCallDaily`

Safe isolated scheduling paths:
- Drafts: `schedulingDrafts/{draftId}`
- Draft audit: `schedulingDrafts/{draftId}/audit/{auditId}`
- Draft snapshots: `schedulingDrafts/{draftId}/snapshots/{snapshotId}`
- Publish audit: `schedulingPublishes/{publishId}`
- Rollback snapshots: `schedulingRollbackSnapshots/{snapshotId}`

Approved versioned publish paths:
- `scheduleVersions/{versionId}`
- `scheduleActivePeriods/{periodId}`

Drafts must never write to `employeeRosters` or `rosterDailyCoverage`. Publish must write a schedule version first, then activate it through `scheduleActivePeriods/{periodId}` only after rollback snapshot and audit records are prepared.
