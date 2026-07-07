# Codex Review Request - Manual Planning Foundation

## Scope

Review Sprint 13, Sprint 14, and Sprint 15 Scheduling Engine work.

## Areas

```text
Manual planning sandbox foundation
Manual sandbox preview UI
Coverage target planning foundation
Candidate pool and constraint matrix preview
```

## Must Remain True

```text
No assignments are created.
No auto scheduler exists.
No optimizer exists.
No Firebase reads are active.
No Firebase writes are active.
No Book1 importer exists.
No roster/sync/publish behavior changed.
Scheduling Engine feature flag remains false by default.
Owner-only entry remains owner-only.
```

## Review Files

```text
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/planningPeriod.ts
app/schedulingEngine/shiftDemandModel.ts
app/schedulingEngine/manualPlanningEligibility.ts
app/schedulingEngine/manualPlanningSandboxReadiness.ts
app/schedulingEngine/manualPlanningSandboxPreviewModel.ts
app/schedulingEngine/coverageTargetModel.ts
app/schedulingEngine/coverageTargetDefaults.ts
app/schedulingEngine/coverageTargetValidation.ts
app/schedulingEngine/coverageGapAnalysis.ts
app/schedulingEngine/coverageTargetPreviewModel.ts
app/schedulingEngine/candidatePoolModel.ts
app/schedulingEngine/candidateConstraintEvaluation.ts
app/schedulingEngine/candidateConstraintMatrix.ts
app/schedulingEngine/candidatePoolReadiness.ts
app/schedulingEngine/candidatePoolPreviewModel.ts
app/schedulingEngine/smokeTestRegistry.ts
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Flag

```text
Any actual assignment creation.
Any Firebase import or write path.
Any accidental production visibility.
Any enum mismatch.
Any as const narrowing issue.
Any roster/sync/publish impact.
Any misleading doc claiming scheduling exists.
```
