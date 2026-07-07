# Codex Review Request - Preview Screen Split Batch

## Scope

Review the 3-sprint batch after Sprint 23-25.

## Important

Do not run this review until Sprint 25 is complete.

## Must Remain True

```text
Scheduling preview remains feature-locked by default.
Coverage entry remains local-only.
No Firebase read/write path.
No owner approval action.
No assignment draft.
No employee assignment.
No workspace mutation.
No manual planning enablement.
No auto scheduler.
No optimizer.
No publish path.
No roster/sync/publish behavior change.
```

## Review Focus

```text
Preview screen split quality
Coverage section quality
Foundation section quality
No duplicate panels
No stale imports
No unsafe readiness wording
No performance-heavy render paths
No Firebase or assignment semantics
Smoke registry correctness
```

## Please Run After Sprint 25

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app app/schedulingEngine docs/schedulingEngine
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
