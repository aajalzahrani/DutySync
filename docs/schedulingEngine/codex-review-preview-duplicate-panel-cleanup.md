# Codex Review Request - Preview Duplicate Panel Cleanup

## Scope

Review the follow-up cleanup after Sprint 23-25 PASS WITH FIXES.

## Expected Fixes

- SchedulingProfileReviewPreviewScreen should not render duplicate legacy coverage/foundation panels alongside new split sections.
- CoverageTargetEntrySection should be the canonical coverage entry section.
- SchedulingFoundationSection should be the canonical foundation section.
- SchedulingPreviewBatchReviewSection should remain as batch closeout only.
- Audit wording should not overclaim incomplete extraction.
- Checklist should include duplicate legacy panel cleanup.
- Smoke test should include a duplicate-panel cleanup expectation.

## Must Remain True

- Feature flag remains disabled by default.
- Preview remains locked by default.
- Coverage entry remains local-only.
- TextInput values remain local reducer/session state only.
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

## Please Run

cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine

## Desired Verdict

PASS / PASS WITH FIXES / FAIL
