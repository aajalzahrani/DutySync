# Operational Portal Firestore Access Matrix

## Status

This document describes the local candidate rules in `firestore.rules`. The rules have not been deployed. No production data was read or changed while preparing this matrix.

Role abbreviations: `E` employee, `O` orientee, `S` supervisor, `LM` line manager, `OP` operation, `OWN` owner. `R/C/U/D` mean read/create/update/delete. `Own` means the authenticated employee identity. `Scoped` means an employee whose trusted `employeeAccessScopes/{employeeId}.managerIds` contains the caller's canonical employee ID.

Every permission below also requires a valid Firebase Auth session and a current, active `employeeAccessPrincipals/{uid}` document unless the row explicitly describes the login/activation identity lookup.

## Old And New Rules

The previous rule file had explicit backend-only protection only for Educational Activities. Its final catch-all allowed every signed-in Firebase user to read and write every other collection:

```text
match /{collectionId}/{document=**} {
  allow read, write: if signedIn() && collectionId != <Educational Activity collections>;
}
```

The candidate rules replace that catch-all with explicit collection contracts and a final deny:

```text
match /{document=**} {
  allow read, write: if false;
}
```

This is a security boundary change, so deployment is blocked until the trusted-principal backfill and the complete mobile regression suite have succeeded.

## Identity And People

| Collection | E / O | S | LM | OP | OWN | Direct client mutation |
| --- | --- | --- | --- | --- | --- | --- |
| `employeeAccessPrincipals` | Own R | Own R | Own R | Own R | Own R | Denied; backend sync only |
| `employeeAccessScopes` | Own R | Own R | Own and Scoped R | All R | All R | Denied; backend sync only |
| `employees` | Own pre-principal lookup; all R after verification; own restricted U | Same | All R | All R; C/U/D except Owner records and `authUid` mutation | All R/C/U/D | Self update is limited to policy/password/leave fields |
| `orienteeDirectory` | R | R | R | R | R | Denied; import backend only |
| `personnelFiles` | Own R | Own R | Scoped R | All R | All R | Denied; sync backend only |
| `personnelFileSyncRuns` | Denied | Denied | Denied | R | R | Denied |
| `accessRequests` | Denied | Denied | Denied | Denied | R | Callable only |

The pre-principal employee exception permits only a signed-in Firebase user to read the employee document whose `authUid` equals that same Firebase UID. It preserves Login and Activate Account without granting access to application data.

## Requests, Bookings, Swaps, And Events

| Collection | E / O | S | LM | OP | OWN | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `requests` | Own R/C | Own R/C | Scoped R; own C | All R; decision U | All R; decision U; D | Employee ID cannot change during decision |
| `bookings` | Own R | Own R | Scoped R/C/U | All R/C/U | All R/C/U/D | Matches current booking-management UI |
| `swaps` | Involved R/C/U through approved statuses | All R; involved C/U | Scoped R; involved C/U | All R; involved C/U | All R; involved C/U | Final approval remains callable-backed |
| `shiftEvents` | Own R | All R/C | Scoped R/C/U | All R/C/U | All R/C/U/D | Manager target must remain unchanged on update |
| `auditLogs` | C | C | C/R | C/R | C/R | Existing request audit events are immutable |

## Notifications

| Collection | Client read | Client write | Backend boundary |
| --- | --- | --- | --- |
| `notifications` | Recipient only | Active clients may create existing notification documents; recipient may update read-state fields only | Content mutation/delete denied |
| `notificationSummaries` | Own summary only | Denied | Functions only |
| `notificationDevices` | Denied | Denied | Functions only |
| `pushDeliveryReceipts` | Denied | Denied | Functions only |
| `broadcasts` | Denied | Denied | Functions only |

The client notification-create allowance preserves current Requests, Bookings, Swaps, and portal behavior. Moving those existing writes to callables is a separate migration and is not hidden inside this rules change.

## Rosters, Dashboard, And Scheduling

| Collection | E / O | S | LM | OP | OWN | Write policy |
| --- | --- | --- | --- | --- | --- | --- |
| `employeeRosters` | Own R | All R | Scoped R | All R/W | All R/W | Import roles only write |
| `rosterDailyCoverage`, `rosterUploads`, `swapAvailabilityIndex`, `onCallDaily`, `shiftStaffAdjustments`, `orienteeManualAssignments` | R | R | R | R/W | R/W | Existing operational write roles |
| `rosterUploadDailyLimits` | Denied | Denied | Denied | R/W | R/W | Import guard only |
| `summaries` | Denied | R | R | R | R | Backend writes only |
| `loadStatsShifts` | Denied | R/W | R/W | R/W | R/W | Existing Dashboard roles |
| `officialScheduleExports` | Denied | Denied | Denied | R/C | R/C/U/D | Owner controls mutation/deletion |
| `employeeSchedulingProfiles` | Own R | Own R | Own/all management R | R/W | R/W | Scheduling management roles |
| `schedulingRuleSets`, `schedulingCodeCatalog`, `schedulingGroups`, `schedulingWorkingAreas`, `schedulingDemandPlans`, `schedulingAvailabilityBlocks`, `schedulingEmployeeExceptions`, `schedulingCodeExceptions`, `schedulingPeriodOverrides` | Denied | Denied | R | R/W | R/W | Production scheduling configuration |
| `schedulingDrafts` and `schedulingDrafts/*/audit` | Denied | Denied | Denied | R/W; audit C only | R/W; audit C only | Audit updates/deletes denied |
| `scheduleVersions`, `scheduleActivePeriods` | R | R | R | R | R/W | Version publication remains Owner-only |
| `scheduleVersions/*/employees` | Own R | All R | Scoped R | All R | All R/W | Employee schedule scope enforced |
| `schedulingRollbackSnapshots` | Denied | Denied | Denied | Denied | R/W | Owner-only rollback safety |
| `schedulingPublishes` | Denied | Denied | Denied | R | R/C | Immutable publish records |

The `schedulingV1_*` design and preview collections remain explicitly denied because the repository marks them as preview/emulator-only and the production runtime does not import their persistence adapters. This must be rechecked before deployment if scheduling routes change.

## Settings, Resources, And Integrations

| Collection | Read | Write |
| --- | --- | --- |
| `settings` | All active roles | Owner; Operation except `settings/personnelFile` |
| `systemSettings`, `config`, `appSettings`, `resources` | All active roles | Owner/Operation |
| `oneDriveScheduleSyncEvents`, `oneDriveScheduleSyncQueue`, `oneDriveScheduleSyncRequests` | Owner/Operation | Backend only |
| `respiratoryDevices` | All active roles | E/S/LM/OP/OWN create/update; Owner/Operation delete |
| `respiratoryDeviceLogs` | All active roles | E/S/LM/OP/OWN create; updates/deletes denied |
| `respiratoryEquipmentDeviceTypes`, `respiratoryEquipmentStatuses`, `respiratoryEquipmentLocations`, `respiratoryEquipmentSoiledRooms`, `respiratoryEquipmentStores` | All active roles | Owner/Operation |

The respiratory update policy intentionally matches `canUpdateRespiratoryEquipment()` in the current mobile service. Orientees remain read-only.

## Educational Activities

| Collection | Client read | Client write |
| --- | --- | --- |
| `educationalActivities`, `educationalActivitySessions`, `educationalActivitySessionSecrets` | Denied | Denied |
| `educationalActivityBookings`, `educationalActivityAttendanceRequests` | Authenticated employee's own documents only | Denied |
| Activity subcollections `audienceSnapshots`, `reports`, `reportChunks`, `attendanceHistory`, `completionOperations` | Denied | Denied |
| Session subcollection `endingOperations` | Denied | Denied |

All Educational Activity mutations and protected reads continue through existing authorized callables.

## App Control

| Collection | Client read | Client write |
| --- | --- | --- |
| `appControlRuntime` | Active verified users | Denied |
| `appControlAdvertisements` | Published documents matching the caller's role | Denied |
| `appControlDrafts`, `appControlPolicyHistory`, `appControlKnownReleases`, `appControlAdvertisementDrafts`, `appControlAdvertisementHistory`, `appControlAuditLogs` | Denied | Denied |

Owner management uses authenticated callables. Drafts, history, release registry, and audits never become direct-client writable.

## Collections Using Callables

Existing callable-only boundaries retained: Access Requests, notification devices and delivery receipts, broadcast delivery, Educational Activities, Personnel File synchronization, final swap decisions, and roster sync pipelines.

New callable-only App Control boundaries: policy draft, policy validation/preview, publish, rollback, known-release registration, advertisement draft, advertisement publish, pause, resume, archive, and audit creation.

New trusted access documents are written only by `syncEmployeeAccessPrincipalOnWrite`, activation/reset synchronization, or the Owner-only paginated `backfillEmployeeAccessPrincipals` callable.

## Emulator Evidence

- Operational Portal rules: 148 assertions passed, including login/activation identity resolution and respiratory equipment parity.
- Educational Activities parent rules: 10 assertions passed.
- Educational Activities subcollection rules: 19 assertions passed.
- Access principal identity contract: 14 assertions passed.

All tests used demo Firebase project IDs with Auth and Firestore emulators. No production read or write was performed.

## Deployment Gate

Do not deploy `firestore.rules` until all of the following are complete:

1. Deploy only `syncEmployeeAccessPrincipalOnWrite` and `backfillEmployeeAccessPrincipals`, plus the activation/reset Functions that call the synchronization helper.
2. Invoke the Owner-only backfill repeatedly until `done: true`.
3. Verify every Firebase-linked active employee has exactly one principal and every employee has one canonical scope document.
4. Verify duplicate raw/canonical identities are resolved before backfill.
5. Run the full Emulator role/action matrix and all mobile Requests, Bookings, Swaps, Events, Educational Activities, Rosters, Notifications, Resources, Personnel Files, Access Requests, Dashboard, and Employee Management tests.
6. Deploy only Firestore Rules after separate explicit approval.
7. Monitor permission-denied logs and retain the prior rules for immediate rollback.

Targeted commands are intentionally documentation only and must not be run without approval:

```powershell
firebase deploy --only functions:syncEmployeeAccessPrincipalOnWrite,functions:backfillEmployeeAccessPrincipals,functions:activateEmployeeAccount,functions:resetEmployeeTemporaryPassword
firebase deploy --only firestore:rules
```

## Rollback

The pre-feature source baseline is tagged `pre-operational-portal-20260803-131125`. If post-deployment mobile parity fails, redeploy the prior committed `firestore.rules` only, then investigate without deleting principal or scope documents. Function rollback should target only the newly deployed access-principal exports. No collection migration or destructive cleanup is required.
