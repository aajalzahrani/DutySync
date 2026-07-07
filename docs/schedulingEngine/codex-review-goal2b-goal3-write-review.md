# Codex Review Request - Goal 2B + Goal 3

## Scope

Review Goal 2B and Goal 3.

## Includes

```text
Goal 2B - First Emulator-Only / Hard-Gated Draft Write Boundary
Goal 3 - Draft Read / Owner Review / Version History Readiness
Codex suggestion fix: exact schedulingV1_manualPlanningDrafts assertion
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No Firebase deletes.
No Firebase listeners.
No Firebase transactions.
No emulator execution.
No production execution.
No real save.
No visible real Save button.
No executable persistence command.
No assignment draft.
No employee assignment.
No production employee selection path.
No workspace mutation.
No approval action.
No publish execution.
No auto scheduler execution.
Feature flag remains false by default.
Employee IDs remain strings.
No schedulingV1_employees collection.
app/schedulingEngine/index.ts must not re-export app/schedulingPreviewSections.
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
app/schedulingEngine/hardGatedDraftWrite/
app/schedulingEngine/draftOwnerReviewReadiness/
app/schedulingEngine/hardGatedDraftWriteAndOwnerReviewSmokeTest.ts
app/schedulingEngine/controlledDraftSaveReadinessSmokeTest.ts
app/schedulingPreviewSections/HardGatedDraftWriteAndOwnerReviewSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/index.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/goal-2b-hard-gated-draft-write.md
docs/schedulingEngine/goal-3-draft-owner-review-readiness.md
```

## Please Check

```text
Hard-gated write flags are closed.
Runtime guard blocks Firebase SDK import/read/write/emulator/production.
Payload request uses schedulingV1_manualPlanningDrafts exactly.
Adapter imports no Firebase SDK.
Write preview is blocked and does not attempt or save.
Read preview is blocked and does not attempt or load.
Rollback and audit are plan-only.
Owner review read/list/version models are preview-only.
Owner review actions are disabled.
No Save/Approve/Reject/Publish buttons.
No assignments.
No production employee selection.
No workspace mutation.
Smoke tests registered.
Docs accurate.
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
