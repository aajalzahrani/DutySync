# Firestore Rules Hardening Plan

## Current State

DutySync now protects the new Scheduling Workflow collections with Owner-only Firestore rules. These rules are evaluated before the temporary legacy fallback, and the fallback excludes Scheduling collections so authenticated non-owner users cannot read or write Scheduling Workflow data.

The legacy fallback remains intentionally broad for existing app behavior:

```text
allow read, write: if signedIn() && !isSchedulingWorkflowCollection(collectionId)
```

This preserves current production behavior while the older app collections are migrated to least-privilege rules.

## Owner Lookup

Owner access is resolved from existing employee records:

- `employees/{request.auth.uid}.role`
- `employees/{request.auth.token.employeeId}.role`
- compatible employee ID claim variants: `employee_id`, `staffId`, `staff_id`

Accepted owner role aliases are `owner`, `own`, and `admin`, including common casing variants.

## Protected Scheduling Collections

- `employeeSchedulingProfiles`
- `schedulingCodeCatalog`
- `schedulingGroups`
- `schedulingWorkingAreas`
- `schedulingRuleSets`
- `schedulingDemandPlans`
- `schedulingAvailabilityBlocks`
- `schedulingEmployeeExceptions`
- `schedulingCodeExceptions`
- `schedulingPeriodOverrides`
- `schedulingDrafts`
- `scheduleVersions`
- `scheduleActivePeriods`
- `schedulingRollbackSnapshots`
- `schedulingPublishes`

Nested documents under these top-level Scheduling collections inherit the same Owner-only rule.

## Future Hardening TODO

Replace the temporary legacy fallback with collection-specific least-privilege rules for:

- employee profile and auth-linked records
- requests and approvals
- bookings
- swaps
- notifications and alerts
- schedule upload/sync status
- respiratory equipment
- personnel files
- dashboard summaries and coverage documents

Each legacy rule should define explicit read/write roles, employee self-access where needed, and reviewer/operation-only mutation paths.

## Deployment Note

Changing `firestore.rules` requires a Firebase rules deploy:

```powershell
firebase deploy --only firestore:rules
```

