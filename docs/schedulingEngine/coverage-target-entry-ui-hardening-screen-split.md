# Coverage Target Entry UI Hardening + Screen Split

## Sprint

Sprint 23A/23B/23C/23D/23E/23F - Coverage Target Entry UI Hardening and Preview Screen Split.

## What This Adds

```text
CoverageTargetEntrySection component
Coverage target entry section model
Coverage target entry UI hardening audit
Smoke test
Codex review prompt
```

## Why This Exists

The main scheduling preview screen was getting too large. This sprint starts grouping coverage target entry UI under a dedicated section wrapper while preserving local-only behavior.

## Safe Boundaries

```text
No Firebase reads
No Firebase writes
No owner approval action
No assignment draft
No employee assignment
No workspace mutation
No manual planning enablement
No auto scheduler
No optimizer
No publish path
No roster/sync/publish changes
```

## Current State

```text
Coverage target local input panel exists.
Coverage target review panel exists.
Both are grouped by CoverageTargetEntrySection.
All values remain local-only.
No save, approval, assignment, or publish behavior exists.
```

## Next Safe Step

Continue splitting SchedulingProfileReviewPreviewScreen.tsx into smaller non-production panels.
