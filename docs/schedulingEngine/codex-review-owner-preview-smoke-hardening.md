# Codex Review Request - Owner Preview and Smoke Hardening

## Scope

Review the owner preview and smoke hardening patch.

## Includes

```text
Owner preview feature flag
Runtime scheduling smoke runner
npm run scheduling:smoke executes registered smoke tests
Owner/status query limit + orderBy
Draft version subcollection shape
```

## Must Remain True

```text
schedulingEngineV1 remains false by default.
Owner preview may be true for owner-only APK testing.
Staff/non-owner must not get an execution path.
No production Firebase writes.
No production Firebase reads.
No visible real Save button.
No approval execution.
No assignments.
No production employee selection.
No workspace mutation.
No publish.
No audit write.
No rollback execution.
No current roster/sync/publish behavior changes.
No schedulingV1_employees collection use.
Firebase SDK import remains isolated to isolatedFirebaseDraftImports.ts.
```

## Please Run

```text
cd C:\projects\DutySync
npm install
npx tsc --noEmit
npm run scheduling:smoke
git status --short
git diff -- package.json scripts app/ProfileScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Review Files

```text
package.json
scripts/scheduling-smoke-check.js
scripts/scheduling-smoke-runner.ts
app/schedulingEngine/features.ts
app/ProfileScreen.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/emulatorDraftIoExecution/
app/schedulingEngine/emulatorIoProductionDesignSmokeTest.ts
docs/schedulingEngine/owner-preview-and-smoke-hardening.md
```

## Please Check

```text
Owner preview unlocks informational Scheduling Engine preview for owner only.
schedulingEngineV1 stays false.
Execution remains closed.
No real Save button appears.
npm run scheduling:smoke executes registered smoke test functions.
Async smoke failures are awaited and fail the command.
Firebase import boundary remains isolated.
Owner/status query uses ownerUid, status, orderBy updatedAt desc, and limit 50.
Version storage shape is clarified as versions subcollection.
No production read/write path is enabled.
No assignments, workspace mutation, approval, or publish.
```

## Required Output

```text
Verdict: PASS / PASS WITH FIXES / FAIL

Executive Summary:
Owner Preview Findings:
Smoke Runner Findings:
Emulator Query Findings:
Version Storage Findings:
Safety Findings:
TypeScript Findings:
UI Findings:
Architecture Findings:
Recommended Fixes:
Next Phase Decision:
Allowed Next Phase Scope:
Still Forbidden:
Confidence:
```
