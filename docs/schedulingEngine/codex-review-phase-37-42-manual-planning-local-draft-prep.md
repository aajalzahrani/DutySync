# Codex Review Request - Phase Patch 37-42 Manual Planning Local Draft Preparation

## Scope

Review Phase Patch 37-42.

## Phase Includes

```text
Manual planning local draft model
Planning intention preview
Coverage gap local matching
Candidate review notes
Local draft quality checklist
ManualPlanningLocalReadinessSection
Smoke test
```

## Must Remain True

```text
No employee selection.
No assignment draft.
No employee assignment.
No workspace mutation.
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No owner approval action.
No manual planning execution.
No auto scheduler.
No optimizer.
No publish path.
No roster/sync/publish behavior change.
Feature flag remains false by default.
```

## Review Files

```text
app/ManualPlanningLocalReadinessSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx

app/schedulingEngine/manualPlanningLocalDraftModel.ts
app/schedulingEngine/manualPlanningIntentionPreview.ts
app/schedulingEngine/manualPlanningCoverageGapMatching.ts
app/schedulingEngine/manualPlanningCandidateReviewNotes.ts
app/schedulingEngine/manualPlanningLocalDraftQuality.ts
app/schedulingEngine/manualPlanningLocalReadinessReviewModel.ts
app/schedulingEngine/manualPlanningLocalDraftPrepSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts

docs/schedulingEngine/phase-37-42-manual-planning-local-draft-prep.md
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/ManualPlanningLocalReadinessSection.tsx app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Please Check

```text
Safety boundaries
No Firebase imports
No assignment draft semantics
No employee selection path
No workspace mutation
No approval/publish wording
No auto scheduling semantics
Manual planning local-only wording
Smoke registry correctness
Docs accuracy
Whether the next phase can proceed to local manual draft interaction only
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
