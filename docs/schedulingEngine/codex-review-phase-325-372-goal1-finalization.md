# Codex Review Request - Phase Patch 325-372 Goal 1 Finalization

## Scope

Review the Codex fix and Phase 325-372.

## Includes

```text
Fix: remove UI/domain crossover export from app/schedulingEngine/index.ts
325-348 First Controlled Draft Persistence Design
349-372 Local Schedule Final Review
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No Firebase deletes.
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
app/schedulingEngine/index.ts must not re-export app/schedulingPreviewSections.
No schedulingV1_employees collection.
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
app/schedulingEngine/index.ts
app/schedulingEngine/controlledDraftPersistenceDesign/
app/schedulingEngine/localScheduleFinalization/
app/schedulingEngine/controlledPersistenceDesignAndGoalOneSmokeTest.ts
app/schedulingPreviewSections/ControlledDraftPersistenceDesignSection.tsx
app/schedulingPreviewSections/LocalScheduleFinalReviewSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/phase-fix-engine-index-ui-domain-crossover.md
docs/schedulingEngine/phase-325-348-controlled-draft-persistence-design.md
docs/schedulingEngine/phase-349-372-local-schedule-final-review.md
```

## Please Check

```text
Engine index no longer exports UI preview sections or preview registry.
Controlled persistence design is design-only.
No Firebase SDK import.
No Firebase read/write/delete/listener/transaction.
Disabled adapter cannot do anything.
Collection name is preview-only.
Schema version is design-only.
Owner stamp contract does not read auth or write Firebase.
Audit metadata contract does not write audit events.
Rollback plan does not execute rollback.
Security rules checklist does not mark real writes ready.
Goal 1 closes local review only.
No assignments.
No publish.
No production employee selection.
Smoke test registered.
Docs accurate.
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
