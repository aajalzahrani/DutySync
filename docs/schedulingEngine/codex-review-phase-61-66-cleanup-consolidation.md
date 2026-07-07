# Codex Review Request - Phase Patch 61-66 Cleanup Consolidation

## Scope

Review Phase Patch 61-66.

## Phase Includes

```text
Move Phase 43-60 preview sections into app/schedulingPreviewSections
Move publish safety files into app/schedulingEngine/publishSafety
Move auto scheduler dry-run files into app/schedulingEngine/autoSchedulerDryRun
Move governance files into app/schedulingEngine/governance
Update imports
Update schedulingEngine/index.ts
Update smokeTestRegistry.ts
Add docs
```

## Must Remain True

```text
No behavior changes.
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No assignment draft.
No employee assignment.
No employee selection path.
No workspace mutation.
No real publish.
No auto scheduler execution.
No owner approval action.
No current sync behavior changes.
No current publish behavior changes.
Feature flag remains false by default.
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/schedulingPreviewSections app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Review Files

```text
app/schedulingPreviewSections/PublishSafetyDryRunSection.tsx
app/schedulingPreviewSections/AutoSchedulerDryRunReadinessSection.tsx
app/schedulingPreviewSections/SchedulingPhaseGovernanceCloseoutSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx

app/schedulingEngine/publishSafety/
app/schedulingEngine/autoSchedulerDryRun/
app/schedulingEngine/governance/
app/schedulingEngine/index.ts
app/schedulingEngine/smokeTestRegistry.ts

docs/schedulingEngine/phase-61-66-cleanup-consolidation.md
```

## Please Check

```text
Imports compile
No stale old import paths
No missing exports
No duplicate smoke names
No files accidentally left in old location
No behavior changes
Preview screen still renders same sections
Feature gate remains untouched
Safety boundaries remain unchanged
Docs are accurate
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
