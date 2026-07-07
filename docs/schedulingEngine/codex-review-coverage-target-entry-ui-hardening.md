# Codex Review Request - Coverage Target Entry UI Hardening

## Scope

Review Sprint 23 Coverage Target Entry UI Hardening and Preview Screen Split.

## Must Remain True

```text
Coverage target entry remains local-only.
TextInput values remain local reducer/session state only.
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
Feature flag remains false by default.
```

## Review Files

```text
app/CoverageTargetEntrySection.tsx
app/CoverageTargetEntryLocalPanel.tsx
app/CoverageTargetEntryReviewPanel.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/coverageTargetEntrySectionModel.ts
app/schedulingEngine/coverageTargetEntryUiHardeningAudit.ts
app/schedulingEngine/coverageTargetEntryUiHardeningSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/coverage-target-entry-ui-hardening-screen-split.md
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/CoverageTargetEntrySection.tsx app/CoverageTargetEntryLocalPanel.tsx app/CoverageTargetEntryReviewPanel.tsx app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Please Check

```text
Safety boundaries
Screen split quality
No duplicated coverage panels
No stale imports in SchedulingProfileReviewPreviewScreen.tsx
No Firebase imports
No assignment semantics
No approval/save wording
No misleading readiness wording
Main preview screen complexity direction
Smoke registry correctness
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
