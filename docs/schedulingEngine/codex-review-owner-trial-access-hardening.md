# Codex Review Request - Owner Trial Access Hardening

## Scope

Review the small hardening patch before APK preview.

## Includes

```text
In-screen owner guard in SchedulingProfileReviewPreviewScreen
Rename Simulate Publish button to Trial Publish Simulation
```

## Must Remain True

```text
schedulingEngineV1 remains false.
Owner preview remains owner-only.
Non-owner/staff cannot access owner trial buttons even if routed directly.
No production Firebase write.
No production Firebase read.
No real publish.
No approval/reject execution.
No assignments.
No workspace mutation.
No current schedule mutation.
No roster/sync/publish behavior changes.
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
npm run scheduling:smoke
git status --short
git diff -- app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingPreviewSections/RealisticOwnerTrialModeSection.tsx docs/schedulingEngine
```

## Required Output

```text
Verdict: PASS / PASS WITH FIXES / FAIL

Executive Summary:
Owner Guard Findings:
UI Label Findings:
Safety Findings:
TypeScript Findings:
Smoke Findings:
Recommended Fixes:
Next Phase Decision:
Allowed Next Phase Scope:
Still Forbidden:
Confidence:
```

## Next Phase If PASS

Build Android APK preview for owner-only Scheduling Engine trial testing.
