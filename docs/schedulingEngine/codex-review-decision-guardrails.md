# Codex Review Request - Planning Decision Guardrails

## Scope

Review Sprint 17 Planning Decision Guardrails + Explanation Layer.

## Must Remain True

```text
No assignment is created.
No assignment draft is created.
No workspace slot is mutated.
No Firebase read/write path exists.
No schedule publish path exists.
No auto scheduler exists.
No optimizer exists.
No roster/sync/publish behavior changed.
```

## Review Files

```text
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/planningSelectionModel.ts
app/schedulingEngine/candidateExplanationModel.ts
app/schedulingEngine/planningDecisionGuardrails.ts
app/schedulingEngine/planningDecisionAudit.ts
app/schedulingEngine/planningDecisionPreviewModel.ts
app/schedulingEngine/planningDecisionGuardrailsSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/planning-decision-guardrails.md
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Please Flag

```text
Any assignment creation or draft assignment object.
Any Firebase import/write/read.
Any schedule publishing claim.
Any auto-scheduler/optimizer behavior.
Any mutation of current roster/sync/publish behavior.
Any type mismatch or enum mismatch.
Any misleading documentation.
```
