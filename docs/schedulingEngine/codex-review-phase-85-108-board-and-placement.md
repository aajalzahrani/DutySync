# Codex Review Request - Phase Patch 85-108 Board and Placement

## Scope

Review Phase Patch 85-108.

## Includes

```text
Phase 85-96 - Local Schedule Board Builder
Phase 97-108 - Local Manual Placement Sandbox
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No assignment draft.
No employee assignment.
No real employee selection path.
No workspace mutation.
No real publish.
No auto scheduler execution.
No owner approval action.
No current schedule/sync/publish behavior changes.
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
app/schedulingEngine/localScheduleBoard/
app/schedulingEngine/manualPlacementSandbox/
app/schedulingEngine/localScheduleBoardAndPlacementSmokeTest.ts
app/schedulingPreviewSections/LocalScheduleBoardBuilderSection.tsx
app/schedulingPreviewSections/ManualPlacementSandboxSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/phase-85-96-local-schedule-board-builder.md
docs/schedulingEngine/phase-97-108-local-manual-placement-sandbox.md
```

## Please Check

```text
Local board construction
Date x Shift grid correctness
Coverage requirement and gap logic
Preview placement semantics
No assignment creation
No Firebase
No workspace mutation
No publish
Employee IDs remain strings
No misleading production wording
Smoke test registration
Docs accuracy
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
