# Codex Review Request - Manual Planning Workspace Shell

## Scope

Review Sprint 16 Manual Planning Workspace Shell.

## Must Remain True

```text
No employee assignments are created.
assignedEmployeeIds must remain empty in local preview.
No auto scheduler exists.
No optimizer exists.
No Firebase reads are active.
No Firebase writes are active.
No Book1 importer exists.
No roster/sync/publish behavior changed.
Feature flag remains false by default.
```

## Review Files

```text
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/manualPlanningWorkspaceModel.ts
app/schedulingEngine/manualPlanningWorkspaceReadiness.ts
app/schedulingEngine/manualPlanningWorkspaceAudit.ts
app/schedulingEngine/manualPlanningWorkspacePreviewModel.ts
app/schedulingEngine/manualPlanningWorkspaceSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/manual-planning-workspace-shell.md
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
Any assignment creation.
Any Firebase import or write path.
Any UI action that assigns staff.
Any claim that a schedule is generated.
Any roster/sync/publish impact.
Any enum/type mismatch.
```
