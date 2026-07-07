# Codex Review Request - Goal 6A Emulator Draft IO + Production Design

## Scope

Review Goal 6A.

## Includes

```text
Emulator-only create/read/list/version functions behind explicit test-only gates
Production draft save design, disabled
Owner draft read/list/version design, disabled
Preview section
Smoke test
```

## Important Context

The project has already passed maturity review with the next decision:
B: first hard-gated adapter with isolated Firebase SDK import but no production write.

This Goal 6A should be the next safe large batch.

## Must Remain True

```text
No production Firebase writes.
No production Firebase reads.
No Firebase deletes.
No Firebase listeners.
No Firebase transactions.
No visible real Save button.
No executable user Save action.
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

## Allowed In This Phase

```text
Firebase SDK usage only through the isolated adapter import boundary.
Emulator-only create/read/list/version functions may exist.
Those functions must require explicit test-only emulator override and a db instance before attempting IO.
Default behavior must remain blocked.
Production save/read must remain design-only.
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
app/schedulingEngine/emulatorDraftIoExecution/
app/schedulingEngine/productionDraftSaveDesign/
app/schedulingEngine/ownerDraftReadDesign/
app/schedulingEngine/emulatorIoProductionDesignSmokeTest.ts
app/schedulingPreviewSections/EmulatorDraftIoAndProductionDesignSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/index.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/goal-6a-emulator-draft-io-production-design.md
```

## Please Check

```text
Emulator IO functions are closed by default.
Emulator IO requires explicitTestOnly and useEmulatorOnly.
Emulator IO requires operation-specific allow flag.
Emulator IO requires db instance.
No production write/read path exists.
No delete/listener/transaction exists.
Collection is exactly schedulingV1_manualPlanningDrafts.
schedulingV1_employees is only referenced as forbidden.
Owner UID and status filters are required for list design.
Production draft save remains design-only.
Owner production read remains design-only.
No Save button, approval, assignments, workspace mutation, or publish.
Smoke tests cover default blocked paths.
Docs accurate.
```

## Required Output

```text
Verdict: PASS / PASS WITH FIXES / FAIL

Executive Summary:
Safety Findings:
Emulator IO Findings:
Production Save Design Findings:
Owner Read Design Findings:
Firebase Boundary Findings:
UI Findings:
Smoke Findings:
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

Run real emulator tests for create/read/list/version using Firebase emulator only.

Still forbidden:
```text
production writes
production reads
visible Save button for normal users
approval execution
assignments
workspace mutation
publish
auto scheduler execution
```
