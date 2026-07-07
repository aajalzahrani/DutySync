# Codex Review Request - Planning Governance

## Scope

Review Sprint 18 Planning Governance + Owner Approval Gates.

## Must Remain True

```text
No approval action exists.
No assignment is created.
No assignment draft is created.
No workspace mutation occurs.
No Firebase read/write path exists.
No auto scheduler exists.
No optimizer exists.
No publish path exists.
No roster/sync/publish behavior changed.
Go/no-go decision remains NO_GO.
Feature flag remains false by default.
```

## Review Files

```text
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/ownerApprovalGate.ts
app/schedulingEngine/planningQualityScorecard.ts
app/schedulingEngine/planningRiskRegister.ts
app/schedulingEngine/planningGoNoGoGate.ts
app/schedulingEngine/planningGovernanceAudit.ts
app/schedulingEngine/planningGovernancePreviewModel.ts
app/schedulingEngine/planningGovernanceSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/planning-governance-owner-approval-gates.md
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
Any approval action that changes state.
Any assignment object or assignment draft.
Any Firebase import/read/write.
Any auto-scheduler/optimizer behavior.
Any publish behavior.
Any claim that planning is ready when Go/No-Go says NO_GO.
Any roster/sync/publish impact.
```
