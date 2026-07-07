# Coverage Target Entry UI Shell - Local Only

## Sprint

Sprint 21A/21B/21C/21D/21E/21F - Local Coverage Target Entry UI Shell and Screen Complexity Control.

## What This Adds

```text
Local coverage target entry session
Undo/reset local session helpers
TextInput-based local panel
UI safety report
Smoke test
Preview screen integration
```

## Safe Boundaries

```text
No Firebase reads
No Firebase writes
No owner approval action
No assignment draft
No employee assignment
No workspace mutation
No auto scheduling
No optimizer
No publish path
No roster/sync/publish changes
```

## Important

The TextInput panel updates local React reducer/session state only. It is not a production form and cannot save data.

## Why This Matters

This is the first real local-only input shell for owner coverage targets while preserving all safety boundaries.
