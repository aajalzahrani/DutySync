# Sprint 48-54 - Run Preview UI Foundation

## Scope

Adds a read-only scheduling run preview view model that can safely feed an owner workbench preview screen.

## Included

- Read-only preview view model.
- Compact metrics for assignments, blockers, warnings, conflicts, and workload.
- Draft/review/publish safety sections.
- Smoke test coverage.

## Safety boundaries

- No Firebase writes.
- No publish action.
- No draft save action exposed.
- No existing schedule behavior changes.
- No heavy UI screen wiring yet.

## Next sprint

Owner Workbench Preview Screen can consume this view model without changing persistence or publish behavior.
