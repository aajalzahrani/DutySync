# Codex Review Request - First Isolated Emulator Draft Adapter

## Scope

Review the first hard-gated adapter with isolated Firebase SDK import.

## Expected Change

This phase intentionally adds exactly one isolated Firebase SDK import boundary:

```text
app/schedulingEngine/isolatedEmulatorDraftAdapter/isolatedFirebaseDraftImports.ts
```

No other Scheduling Engine file should import Firebase SDK.

## Must Remain True

```text
No production Firebase writes.
No production Firebase reads.
No Firebase deletes.
No Firebase listeners.
No Firebase transactions.
No emulator execution by default.
No real Save button.
No executable user save action.
No approval execution.
No assignments.
No production employee selection.
No workspace mutation.
No publish.
No audit write.
No rollback execution.
Feature flag remains false by default.
Employee IDs remain strings.
No schedulingV1_employees collection use.
app/schedulingEngine/index.ts must not re-export app/schedulingPreviewSections.
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
npm run scheduling:smoke
git status --short
git diff -- package.json scripts app/schedulingPreviewSections app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Review Files

```text
package.json
scripts/scheduling-smoke-check.js
app/schedulingEngine/isolatedEmulatorDraftAdapter/
app/schedulingEngine/isolatedEmulatorDraftAdapterSmokeTest.ts
app/schedulingPreviewSections/IsolatedEmulatorDraftAdapterSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/index.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/first-isolated-emulator-draft-adapter.md
```

## Please Check

```text
Exactly one scheduling Firebase import file exists.
Firebase import is isolated to isolatedFirebaseDraftImports.ts.
Adapter flags are disabled by default.
Runtime guard blocks emulator write/read/list/versioning.
Runtime guard blocks production write/read.
Runtime guard blocks Save button, approval, assignments, workspace mutation, publish.
Create/read/list/version methods return blocked and do not attempt IO.
Collection is exactly schedulingV1_manualPlanningDrafts.
schedulingV1_employees is only documented as forbidden.
Owner UID/status filters are required by contract.
npm run scheduling:smoke works.
No UI action performs save/read/list/version.
No visible real Save button.
No publish or assignments.
```

## Required Output

```text
Verdict: PASS / PASS WITH FIXES / FAIL

Executive Summary:
Safety Findings:
Firebase Import Boundary Findings:
Adapter Guard Findings:
Emulator IO Findings:
Production Safety Findings:
Owner Filter Findings:
UI Findings:
Smoke Command Findings:
TypeScript Findings:
Architecture Findings:
Docs Findings:
Recommended Fixes:
Next Phase Decision:
Allowed Next Phase Scope:
Still Forbidden:
Confidence:
```

## Next Phase If PASS

Enable emulator-only create/read/list/version methods behind explicit test-only flags and emulator-only smoke/integration checks.

Still forbidden:
```text
production writes
production reads
visible real Save button
approval execution
assignments
workspace mutation
publish
auto scheduler execution
```
