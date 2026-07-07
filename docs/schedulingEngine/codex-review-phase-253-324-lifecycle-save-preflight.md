# Codex Review Request - Phase Patch 253-324 Lifecycle, Save Request, and Persistence Preflight

## Scope

Review Phase Patch 253-324.

## Includes

```text
253-276 Local Draft Lifecycle State Machine
277-300 Save Request Preview + Non-Executable Command
301-324 Persistence Readiness Preflight
```

## Must Remain True

```text
No Firebase SDK imports.
No Firebase reads.
No Firebase writes.
No real save.
No executable persistence command.
No assignment draft.
No employee assignment.
No production employee selection path.
No workspace mutation.
No real publish.
No auto scheduler execution.
No owner approval action.
No current schedule/sync/publish behavior changes.
Feature flag remains false by default.
Employee IDs remain strings.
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
app/schedulingEngine/localDraftLifecycle/
app/schedulingEngine/saveRequestPreview/
app/schedulingEngine/persistenceReadinessPreflight/
app/schedulingEngine/lifecycleSavePreflightSmokeTest.ts
app/schedulingPreviewSections/LocalDraftLifecycleSection.tsx
app/schedulingPreviewSections/SaveRequestPreviewSection.tsx
app/schedulingPreviewSections/PersistenceReadinessPreflightSection.tsx
app/SchedulingProfileReviewPreviewScreen.tsx
app/schedulingEngine/smokeTestRegistry.ts
docs/schedulingEngine/phase-253-276-local-draft-lifecycle.md
docs/schedulingEngine/phase-277-300-save-request-preview.md
docs/schedulingEngine/phase-301-324-persistence-readiness-preflight.md
```

## Please Check

```text
Lifecycle is local-only and dry-run only.
Transitions cannot execute real save.
Save request command is non-executable.
Target collection is preview-only.
Preflight does not enable Firebase.
No assignments.
No workspace mutation.
No publish.
No production employee selection.
Smoke test registered.
Docs accurate.
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
