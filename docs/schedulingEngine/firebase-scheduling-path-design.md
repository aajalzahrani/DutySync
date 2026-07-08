# Firebase Scheduling Path Design

Status: design locked, live publish unverified.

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

Proposed versioned publish path:
- `scheduleVersions/{versionId}`

Live issue is intentionally blocked because the current app does not have a verified active schedule version pointer. Drafts must never write to `employeeRosters` or `rosterDailyCoverage`.
