# Codex Review Request - Phase Patch 30-32 Firebase Design Only

## Scope

Review Phase Patch 30-32.

## Phase Includes

```text
Future persistence schema design
Disabled storage adapter contract
Disabled adapter implementation
Firestore security plan model
SchedulingPersistenceDesignSection
Smoke test
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No delete path.
No save button.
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
app/SchedulingPersistenceDesignSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx

app/schedulingEngine/schedulingPersistenceSchema.ts
app/schedulingEngine/schedulingDraftStorageContract.ts
app/schedulingEngine/schedulingDraftStorageDisabledAdapter.ts
app/schedulingEngine/schedulingFirestoreSecurityPlan.ts
app/schedulingEngine/schedulingPersistenceDesignReviewModel.ts
app/schedulingEngine/schedulingPersistenceDesignSmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts

docs/schedulingEngine/phase-30-32-firebase-design-only.md
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/SchedulingPersistenceDesignSection.tsx app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Please Check

```text
Safety boundaries
No Firebase imports
No Firestore reads/writes
No misleading save/approval wording
Disabled adapter behavior
Collection naming risk
Employee ID string policy
Security plan boundaries
Smoke registry correctness
Docs accuracy
Whether Phase Patch 33-36 can proceed toward dry-run persistence only
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
