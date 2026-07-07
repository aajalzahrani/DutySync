# Coverage Target Planning Foundation

## Sprint

Sprint 14A/14B/14C/14D/14E - Coverage Target Planning Foundation and Gap Preview.

## What This Adds

```text
Coverage target model
Placeholder coverage target defaults
Coverage target validation
Coverage gap analysis
Coverage target preview model
Smoke test
Local preview screen panel
```

## Safe Boundaries

```text
No assignments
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
Coverage targets are Day / Night / Admin only.
Default coverage targets are zero placeholders.
No staff are planned or assigned.
Gap analysis compares targets against zero planned staff only.
Manual planning remains disabled until owner enters and approves real targets.
```

## Why This Matters

This establishes the staffing-target layer needed before any future manual planning or auto scheduling. It still does not produce a schedule.
