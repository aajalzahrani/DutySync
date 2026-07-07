# Codex Review Request - Coverage Entry Consistency Fixes

## Scope

Review the consistency fixes after Sprint 20-22.

## Expected Fixes

- schedulingPreviewPanelRegistry should identify coverage entry as having local inputs.
- coverageTargetEntryFoundationSmokeTest should no longer expect zero interactive/local-input panels.
- coverageTargetDraftReducer should not increment changeCount for no-op edits.
- coverageTargetEntrySession should not add undo history for no-op reducer results.
- CoverageTargetEntryLocalPanel button label should say Mark local review needed.
- Sprint 20 docs should no longer imply TextInput UI does not exist after Sprint 21.

## Must Remain True

- No Firebase reads.
- No Firebase writes.
- No owner approval action.
- No assignment draft.
- No employee assignment.
- No workspace mutation.
- No manual planning enablement.
- No auto scheduler.
- No optimizer.
- No publish path.
- No roster/sync/publish behavior change.
- Feature flag remains false by default.

## Please Run

cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/CoverageTargetEntryLocalPanel.tsx app/schedulingEngine docs/schedulingEngine

## Desired Verdict

PASS / PASS WITH FIXES / FAIL
