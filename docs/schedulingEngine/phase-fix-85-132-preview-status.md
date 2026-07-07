# Phase Fix 85-132 - Merged Board Preview Status

## Scope

This fix addresses the Codex finding from Phase 85-132.

## Change

```text
manualPlacementSandboxBoardMerge now exposes previewStatus.
previewStatus is recalculated from requiredStaff and previewGapAfterPlacement.
```

## Safety

```text
No behavior change outside local preview models.
No Firebase.
No assignments.
No workspace mutation.
No publish.
```
