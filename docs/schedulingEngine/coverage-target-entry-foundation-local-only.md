# Coverage Target Entry Foundation - Local Only

## Sprint

Sprint 20A/20B/20C/20D/20E/20F - Owner Coverage Target Entry Foundation.

## What This Adds

```text
Coverage target local draft model
Pure reducer for local target edits
Coverage target entry validation
Coverage target entry audit
Coverage target entry preview model
Scheduling preview panel registry
Smoke test
Preview screen panel
```

## What This Does Not Add

```text
No TextInput UI
No owner approval button
No Firebase reads
No Firebase writes
No assignment draft
No employee assignment
No manual planning action
No auto scheduling
No optimizer
No publish path
No roster/sync/publish changes
```

## Why This Is Safe

The reducer only transforms an in-memory draft object. It does not persist, assign, publish, or mutate any existing schedule data.

## Next After This

If Codex passes this foundation, the next phase can add a real local-only input UI for owner coverage targets.
