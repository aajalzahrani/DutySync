# Scheduling Firestore Paths

## Firestore Rules

Scheduling workflow paths are protected at the Firestore rules level and require an Owner role. The current rules check the signed-in user's role from the existing `employees` documents using:

- `employees/{request.auth.uid}.role`
- `employees/{request.auth.token.employeeId}.role` when an employee ID custom claim is available
- compatible employee ID claim variants: `employee_id`, `staffId`, `staff_id`
- primary Owner employee document lookup for `employees/7838` and `employees/007838` when the signed-in Firebase Auth UID maps to that employee document's `authUid`

Accepted Owner role values follow the app's owner aliases: `owner`, `own`, and `admin` with common casing variants.

The primary Owner lookup is requester-bound. The rules do not allow access merely because `employees/7838` exists; the signed-in user must map to that Owner document by `authUid`, employee ID claim, or matching primary Owner UID/claim value.

The broad legacy authenticated fallback remains only for existing non-scheduling app collections and explicitly excludes the Scheduling workflow collections listed here.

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
