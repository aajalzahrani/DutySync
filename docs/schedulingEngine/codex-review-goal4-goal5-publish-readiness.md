# Codex Review Request - Goal 4 + Goal 5 Publish Readiness

## Scope

Review Goal 4 and Goal 5.

## Includes

```text
Goal 4 - Publish Preparation / Diff / Validation / Lock Readiness
Goal 5 - Controlled Publish Execution Readiness
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No Firebase deletes.
No Firebase listeners.
No Firebase transactions.
No real publish.
No executable publish command.
No workspace mutation.
No production schedule write.
No audit write.
No rollback execution.
No assignment draft.
No employee assignment.
No production employee selection path.
No approval action.
No visible real Publish button.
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
app/schedulingEngine/publishPreparationReadiness/
app/schedulingEngine/controlledPublishReadiness/
app/schedulingEngine/publishReadinessAndControlledExecutionSmokeTest.ts
app/schedulingPreviewSections/PublishReadinessAndControlledExecutionSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/index.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/goal-4-publish-preparation-readiness.md
docs/schedulingEngine/goal-5-controlled-publish-execution-readiness.md
```

## Please Check

```text
Publish diff is preview-only.
No production schedule read.
No workspace mutation.
Publish validation blocks real publish.
Conflict lock is design-only and does not acquire/release locks.
Owner confirmation is required but dialog/action/button are disabled.
Controlled publish flags are closed.
Publish runtime guard blocks publish/workspace/Firebase/assignments/audit/rollback/production schedule write.
Publish command is non-executable and not attempted.
Rollback/audit readiness is plan-only.
No visible real Publish button.
No assignments.
No production employee selection.
Smoke tests registered.
Docs accurate.
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
