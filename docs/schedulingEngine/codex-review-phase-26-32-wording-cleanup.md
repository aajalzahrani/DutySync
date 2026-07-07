# Codex Review Request - Phase 26-32 Wording Cleanup

## Scope

Review the small PASS WITH FIXES cleanup after Phase Patch 26-32.

## Expected Fixes

```text
CoverageTargetUxCompletionSection should use path wording:
- Save path Disabled
- Approval path Disabled
- Assignment path Disabled
- Publish path Disabled
- Firebase write path Disabled

SchedulingPersistenceDesignSection should use path wording:
- Read path Disabled
- Write path Disabled
- Delete path Disabled
- Approval path Disabled
- Assignment path Disabled
- Publish path Disabled

Phase 30-32 docs should explicitly state planned collection names are inert design strings and must not be used by runtime Firestore code yet.
```

## Must Remain True

```text
No Firebase SDK imports
No Firebase reads
No Firebase writes
No deletes
No save button
No owner approval action
No assignment draft
No employee assignment
No workspace mutation
No manual planning enablement
No auto scheduler
No optimizer
No publish path
Feature flag remains false by default
```

## Please Run

```text
cd C:\projects\DutySync
npx tsc --noEmit
git status --short
git diff -- app/CoverageTargetUxCompletionSection.tsx app/SchedulingPersistenceDesignSection.tsx docs/schedulingEngine/phase-30-32-firebase-design-only.md
```

## Desired Verdict

```text
PASS / PASS WITH FIXES / FAIL
```
