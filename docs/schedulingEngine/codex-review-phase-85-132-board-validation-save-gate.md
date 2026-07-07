# Codex Review Request - Phase Patch 85-132 Board, Validation, and Save Gate

## Scope

Review Phase Patch 85-132.

## Includes

```text
85-96   Local Schedule Board Builder
97-108  Local Manual Placement Sandbox
109-120 Local Schedule Validation Engine
121-132 Draft Save Dry-run Gate
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No real save.
No executable persistence command.
No assignment draft.
No employee assignment.
No real employee selection path.
No workspace mutation.
No real publish.
No auto scheduler execution.
No owner approval action.
No current schedule/sync/publish behavior changes.
Feature flag remains false by default.
Employee IDs remain strings.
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
app/schedulingEngine/localScheduleValidation/
app/schedulingEngine/draftSaveDryRunGate/
app/schedulingEngine/localScheduleBoardAndPlacementSmokeTest.ts
app/schedulingEngine/localScheduleValidationAndSaveGateSmokeTest.ts
app/schedulingPreviewSections/LocalScheduleBoardBuilderSection.tsx
app/schedulingPreviewSections/ManualPlacementSandboxSection.tsx
app/schedulingPreviewSections/LocalScheduleValidationSection.tsx
app/schedulingPreviewSections/DraftSaveDryRunGateSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/
```

## Please Check

```text
Board grid correctness
Preview placement semantics
Validation correctness
Dry-run save gate safety
No Firebase
No real save
No assignment creation
No workspace mutation
No publish
Employee IDs are strings
No misleading wording
Smoke test registration
Docs accuracy
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
