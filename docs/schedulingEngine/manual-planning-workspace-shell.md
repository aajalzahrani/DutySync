# Manual Planning Workspace Shell

## Sprint

Sprint 16A/16B/16C/16D/16E/16F - Manual Planning Workspace Shell.

## What This Adds

```text
Manual planning workspace model
Empty planning slots
Workspace readiness
Workspace safety audit
Workspace preview model
Preview screen panel
Smoke test
```

## Safe Boundaries

```text
No employee assignments
No manual assignment action
No automatic scheduling
No optimizer
No Firebase reads
No Firebase writes
No Book1 importer
No roster/sync/publish changes
No current schedule behavior changes
```

## Important Behavior

```text
Slots are empty.
assignedEmployeeIds is always empty.
filledStaff is always 0.
Coverage targets are placeholders.
All placeholder slots are not_ready.
```

## Why This Matters

This creates a professional planning-board foundation without crossing the safety boundary into actual scheduling.
