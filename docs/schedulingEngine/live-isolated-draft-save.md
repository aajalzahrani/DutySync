# Live Isolated Draft Save

Status: live adapter implemented with dependency injection.

Approved writes:
- `schedulingDrafts/{draftId}`
- `schedulingDrafts/{draftId}/audit/{auditId}`

Blocked writes:
- `scheduleVersions`
- `scheduleActivePeriods`
- `employeeRosters`
- `rosterDailyCoverage`

Required:
- Owner-only caller.
- Draft save readiness gate passes.
- Draft-only target path.
- Period id and date range.
- Audit metadata.
- Rollback metadata.
- Assignments and requirements.

The adapter stores `status: draft` and `publishStatus: not_published`.
