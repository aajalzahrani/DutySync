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
Sprint 20 did not add TextInput UI; Sprint 21 later added a local-only TextInput shell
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

Sprint 21 added a real local-only input UI shell for owner coverage targets. It remains non-persistent and cannot approve, assign, publish, or write Firebase.

## Current Status After Sprint 21

A local-only TextInput shell now exists.
The TextInput shell updates local reducer/session state only.
There is still no Firebase write.
There is still no owner approval action.
There is still no assignment draft.
There is still no manual planning enablement.
