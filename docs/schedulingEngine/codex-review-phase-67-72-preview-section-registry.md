# Codex Review Request - Phase Patch 67-72 Preview Section Registry

## Scope

Review Phase Patch 67-72.

## Phase Includes

```text
Scheduling preview section registry
LatePhaseSchedulingPreviewSections grouped panel
Main preview screen import reduction
Registry smoke test
Docs
```

## Must Remain True

```text
No behavior changes.
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No assignment draft.
No employee assignment.
No employee selection path.
No workspace mutation.
No real publish.
No auto scheduler execution.
No owner approval action.
No current sync behavior changes.
No current publish behavior changes.
Feature flag remains false by default.
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/schedulingPreviewSections app/SchedulingProfileReviewPreviewScreen.tsx app/schedulingEngine docs/schedulingEngine
```

## Review Files

```text
app/schedulingPreviewSections/schedulingPreviewSectionRegistry.ts
app/schedulingPreviewSections/LatePhaseSchedulingPreviewSections.tsx
app/schedulingPreviewSections/PublishSafetyDryRunSection.tsx
app/schedulingPreviewSections/AutoSchedulerDryRunReadinessSection.tsx
app/schedulingPreviewSections/SchedulingPhaseGovernanceCloseoutSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/schedulingPreviewSectionRegistrySmokeTest.ts
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/phase-67-72-preview-section-registry.md
```

## Please Check

```text
Grouped panel renders the same three late-phase sections once.
No duplicate late-phase sections remain in the main screen.
Feature gate remains untouched.
Imports compile.
Smoke test is registered.
No behavior changes.
Docs are accurate.
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
