# Codex Review Request - Phase Patch 133-156 Interactive Local Board Editor

## Scope

Review the Phase 85-132 fix and Phase 133-156.

## Includes

```text
Fix: manual placement merged board previewStatus recalculation
Local board editor types
Local board editor initial state
Local board editor rules
Local board editor reducer
Local board editor selectors
Local board editor validation
InteractiveLocalBoardEditorSection
Smoke test
Docs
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
No production employee selection path.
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
app/schedulingEngine/manualPlacementSandbox/manualPlacementSandboxBoardMerge.ts
app/schedulingEngine/localBoardEditor/
app/schedulingEngine/interactiveLocalBoardEditorSmokeTest.ts
app/schedulingPreviewSections/InteractiveLocalBoardEditorSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/phase-fix-85-132-preview-status.md
docs/schedulingEngine/phase-133-156-interactive-local-board-editor.md
```

## Please Check

```text
previewStatus is recalculated correctly.
Local editor reducer cannot create assignments.
Local editor reducer cannot write Firebase.
Local editor reducer cannot publish.
Duplicate same-day prevention works.
Eligibility rule check works.
Preview employees remain preview-only.
No production employee selection exists.
UI buttons are local-only and not save/assign/publish actions.
Smoke test is registered.
Docs are accurate.
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
