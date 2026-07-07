# Codex Review Request - Preview Screen Split Batch

## Scope

Review Sprint 23-25 batch.

## Batch Includes

```text
Sprint 23 - Coverage Target Entry UI Hardening + CoverageTargetEntrySection
Sprint 24 - Scheduling Foundation Section split
Sprint 25 - Preview split batch closeout and review readiness
```

## Must Remain True

```text
Scheduling preview remains feature-locked by default.
Coverage entry remains local-only.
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
```

## Review Files

```text
app/SchedulingProfileReviewPreviewScreen.tsx
app/CoverageTargetEntrySection.tsx
app/CoverageTargetEntryLocalPanel.tsx
app/CoverageTargetEntryReviewPanel.tsx
app/SchedulingFoundationSection.tsx
app/SchedulingPreviewBatchReviewSection.tsx

app/schedulingEngine/coverageTargetEntrySectionModel.ts
app/schedulingEngine/coverageTargetEntryUiHardeningAudit.ts
app/schedulingEngine/schedulingFoundationSectionModel.ts
app/schedulingEngine/schedulingPreviewScreenSplitAudit.ts
app/schedulingEngine/schedulingPreviewBatchChecklist.ts
app/schedulingEngine/schedulingPreviewBatchCloseoutAudit.ts
app/schedulingEngine/schedulingPreviewBatchReviewModel.ts

app/schedulingEngine/coverageTargetEntryUiHardeningSmokeTest.ts
app/schedulingEngine/schedulingPreviewScreenSplitSmokeTest.ts
app/schedulingEngine/schedulingPreviewBatchCloseoutSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts

docs/schedulingEngine/coverage-target-entry-ui-hardening-screen-split.md
docs/schedulingEngine/scheduling-preview-screen-split-foundation.md
docs/schedulingEngine/preview-split-batch-closeout.md
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/SchedulingProfileReviewPreviewScreen.tsx app/CoverageTargetEntrySection.tsx app/SchedulingFoundationSection.tsx app/SchedulingPreviewBatchReviewSection.tsx app/schedulingEngine docs/schedulingEngine
```

## Please Check

```text
Safety boundaries
Feature flag remains disabled
Screen split quality
No duplicate coverage/foundation panels
No stale imports
No Firebase imports
No assignment semantics
No approval/save wording
No misleading readiness wording
No performance-heavy render paths
Smoke registry correctness
Docs accuracy
Whether Sprint 26 can proceed
```

## Required Output Format

Verdict:
PASS / PASS WITH FIXES / FAIL

Summary:
Brief assessment of Sprint 23-25 quality and safety.

Critical Findings:
List anything that breaks safety, TypeScript, or correctness.

Safety Findings:
Confirm no Firebase, no assignments, no approval, no workspace mutation, no publish, no auto scheduler.

UI / Screen Split Findings:
Review whether the split improved maintainability.

Architecture Findings:
Report duplication, stale imports, too many models, or consolidation opportunities.

TypeScript Findings:
Report compile/import/type issues.

Smoke Test Findings:
Report registry/test quality issues.

Docs Findings:
Report stale or misleading docs.

Recommended Fixes:
Give exact file-level fixes.

Next Phase Decision:
Can Sprint 26 proceed? If yes, keep it local-only. Do not approve Firebase writes or assignments yet.

Confidence:
High / Medium / Low
