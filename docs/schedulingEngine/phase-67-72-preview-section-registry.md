# Phase Patch 67-72 - Preview Section Registry and Main Screen Slimming

## Scope

This phase is cleanup-only. It groups the late Phase 43-60 preview sections behind a single preview panel.

```text
67 - Create scheduling preview section registry
68 - Create grouped late-phase preview panel
69 - Reduce direct imports in the main preview screen
70 - Add registry smoke test
71 - Add cleanup docs
72 - Add Codex review prompt
```

## What This Adds

```text
app/schedulingPreviewSections/schedulingPreviewSectionRegistry.ts
app/schedulingPreviewSections/LatePhaseSchedulingPreviewSections.tsx
app/schedulingEngine/schedulingPreviewSectionRegistrySmokeTest.ts
```

## What This Changes

```text
SchedulingProfileReviewPreviewScreen imports one grouped late-phase panel instead of three separate late-phase sections.
The grouped panel renders the same late-phase sections in the same order.
```

## Safety Boundaries

```text
No behavior changes
No Firebase SDK import
No Firebase reads
No Firebase writes
No assignment draft
No employee assignment
No employee selection path
No workspace mutation
No real publish
No auto scheduler execution
No owner approval action
No current sync behavior changes
No current publish behavior changes
```
