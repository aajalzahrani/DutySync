# Scheduling Firestore Paths

## Write Paths Used

- `employeeSchedulingProfiles/{employeeId}`
- `schedulingCodeCatalog/{code}`
- `schedulingGroups/{groupId}`
- `schedulingWorkingAreas/{areaId}`
- `schedulingRuleSets/{ruleSetId}`
- `schedulingDemandPlans/{demandPlanId}`
- `schedulingDemandPlans/{demandPlanId}/audit/{auditId}`
- `schedulingAvailabilityBlocks/{blockId}`
- `schedulingEmployeeExceptions/{exceptionId}`
- `schedulingCodeExceptions/{exceptionId}`
- `schedulingPeriodOverrides/{periodOverrideId}`
- `schedulingDrafts/{draftId}`
- `schedulingDrafts/{draftId}/audit/{auditId}`
- `scheduleVersions/{versionId}`
- `scheduleActivePeriods/{periodId}`
- `schedulingRollbackSnapshots/{snapshotId}`
- `schedulingPublishes/{publishId}`

## Legacy Collections Not Written

- `employeeRosters`
- `rosterDailyCoverage`
- `rosterUploads`
- `swapAvailabilityIndex`
- `onCallDaily`

## Publish Order

1. Read current active pointer.
2. Create rollback snapshot.
3. Write `scheduleVersions/{versionId}`.
4. Write publish audit.
5. Update `scheduleActivePeriods/{periodId}` last.
6. Mark the draft as published.
