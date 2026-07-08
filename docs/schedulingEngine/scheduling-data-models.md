# Scheduling Data Models

## Identity

Staff Directory remains the source of employee identity. Employee IDs are strings and must preserve leading zeros.

## Scheduling Profiles

Path: `employeeSchedulingProfiles/{employeeId}`

Scheduling Profiles store owner scheduling decisions:

- home group
- eligible/preferred/excluded codes
- role
- schedule type
- religion
- night/weekend/bedside/cross-cover eligibility
- review status

Department and Section are display/filter data only and do not determine Home Group.

## Demand

Path: `schedulingDemandPlans/{demandPlanId}`

Demand stores future period requirements by date/code/count.

## Availability

Path: `schedulingAvailabilityBlocks/{blockId}`

Manual owner blocks are used only when current app sources do not cover the scheduling need.

## Exceptions

Paths:

- `schedulingEmployeeExceptions/{exceptionId}`
- `schedulingCodeExceptions/{exceptionId}`

Hard exceptions block draft assignment.

## Period Overrides

Path: `schedulingPeriodOverrides/{periodOverrideId}`

Ramadan overrides block publish/draft readiness when active employee religion is Unknown.

## Drafts

Path: `schedulingDrafts/{draftId}`

Drafts include assignments, missing coverage, warnings, conflicts, workload summary, and coverage summary.

## Published Versions

Paths:

- `scheduleVersions/{versionId}`
- `scheduleActivePeriods/{periodId}`
- `schedulingRollbackSnapshots/{snapshotId}`
- optional audit: `schedulingPublishes/{publishId}`

Publish writes rollback snapshot and version before updating the active pointer.
