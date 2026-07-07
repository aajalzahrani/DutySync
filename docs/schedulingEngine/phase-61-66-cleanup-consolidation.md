# Phase Patch 61-66 - Scheduling Engine Cleanup and Folder Consolidation

## Scope

This phase is cleanup-only. It organizes the Phase 43-60 files without changing scheduling behavior.

```text
61 - Move phase preview sections to schedulingPreviewSections
62 - Move publish safety files to publishSafety
63 - Move auto scheduler dry-run files to autoSchedulerDryRun
64 - Move governance files to governance
65 - Update imports, barrel exports, and smoke registry
66 - Add cleanup documentation and review prompt
```

## What Changed

```text
app/schedulingPreviewSections/
app/schedulingEngine/publishSafety/
app/schedulingEngine/autoSchedulerDryRun/
app/schedulingEngine/governance/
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

## Purpose

Reduce folder fragmentation and keep future work maintainable before any additional scheduling behavior is considered.
