# Codex Review Request - Realistic Owner Trial Mode

## Scope

Review the Realistic Owner Trial Mode patch.

## Includes

```text
Owner APK trial mode
Trial Save Draft
Trial Load Draft
Trial Create Version
Trial Owner Review
Trial Publish Simulation
Preview UI section with buttons
Smoke test
```

## Must Remain True

```text
No production Firebase writes.
No production Firebase reads.
No real publish.
No visible production Save button.
No approval execution.
No assignments.
No production employee selection.
No workspace mutation.
No current schedule mutation.
No current roster/sync/publish behavior changes.
No auto scheduler execution.
No optimizer production output.
Feature flag schedulingEngineV1 remains false.
Owner preview remains owner-only.
Staff/non-owner must not get execution path.
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
npm run scheduling:smoke
git status --short
git diff -- app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingPreviewSections app/schedulingEngine docs/schedulingEngine
```

## Review Files

```text
app/schedulingEngine/features.ts
app/schedulingEngine/realisticOwnerTrialMode/
app/schedulingEngine/realisticOwnerTrialModeSmokeTest.ts
app/schedulingPreviewSections/RealisticOwnerTrialModeSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/realistic-owner-trial-mode.md
```

## Please Check

```text
Trial buttons are local-only.
Trial Save Draft does not write production.
Trial Load Draft does not read production.
Trial Create Version does not write production.
Trial Owner Review cannot approve/reject/publish.
Trial Publish Simulation cannot publish.
Simulation does not mutate current schedule.
Simulation does not create assignments.
Simulation does not mutate workspace.
No Firebase production access is added.
No existing app behavior is changed.
Smoke test executes.
```

## Required Output

```text
Verdict: PASS / PASS WITH FIXES / FAIL

Executive Summary:
Owner Trial Findings:
UI Findings:
Safety Findings:
Production Boundary Findings:
Smoke Findings:
TypeScript Findings:
Architecture Findings:
Recommended Fixes:
Next Phase Decision:
Allowed Next Phase Scope:
Still Forbidden:
Confidence:
```
