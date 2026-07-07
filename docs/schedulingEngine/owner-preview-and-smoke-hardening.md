# Owner Preview and Smoke Hardening

## Scope

```text
Owner preview flag
Runtime smoke runner
Owner/status query limit and ordering
Draft version subcollection contract
```

## Owner Preview

```text
schedulingEngineV1 remains false
schedulingEngineOwnerPreview is true
Owner can preview the Scheduling Engine
Execution remains closed
Staff should not see the owner-only entry
```

## Runtime Smoke

`npm run scheduling:smoke` now runs:

```text
node scripts/scheduling-smoke-check.js
npx tsx scripts/scheduling-smoke-runner.ts
```

The runner executes registered smoke tests and awaits async smoke tests.

## Emulator Query

Owner/status query now includes:

```text
where ownerUid
where status
orderBy updatedAt desc
limit 50
```

## Version Shape

Draft versions use:

```text
schedulingV1_manualPlanningDrafts/{draftId}/versions/v1
```

## Still Forbidden

```text
Production write
Production read
Visible Save button
Approval execution
Assignments
Workspace mutation
Publish
```
