# Codex Review Request - Coverage Target Entry UI Shell

## Scope

Review Sprint 21 Local Coverage Target Entry UI Shell.

## Must Remain True

```text
TextInput values remain local-only.
No Firebase read/write path.
No owner approval action.
No assignment draft.
No employee assignment.
No workspace mutation.
No auto scheduler.
No optimizer.
No publish path.
No roster/sync/publish behavior change.
Feature flag remains false by default.
```

## Review Files

```text
app/CoverageTargetEntryLocalPanel.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/coverageTargetEntrySession.ts
app/schedulingEngine/coverageTargetEntryUiSafety.ts
app/schedulingEngine/coverageTargetEntryUiShellSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/coverage-target-entry-ui-shell-local-only.md
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/CoverageTargetEntryLocalPanel.tsx app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Please Check

```text
Safety boundaries
TextInput local-only behavior
Reducer/session purity
No side effects
No Firebase imports
No assignment semantics
Undo/reset correctness
UI complexity
Need to split preview screen into panels next
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
