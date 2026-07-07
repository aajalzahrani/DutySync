# Candidate Pool + Constraint Matrix Preview

## Sprint

Sprint 15A/15B/15C/15D/15E - Candidate Pool and Constraint Matrix Preview.

## What This Adds

```text
Candidate profile model
Candidate pool summary
Candidate/shift constraint evaluation
Constraint matrix summary
Candidate pool readiness
Local preview panel
Smoke test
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

## What The Matrix Does

The matrix evaluates local sample candidates against local sample demand cells and returns signals like:

```text
preferred shift
avoided shift
Ramadan review
owner review required
target missing
```

It does not pick a person for a shift.

## Why This Matters

This creates the professional foundation for future planning decisions without crossing into automatic scheduling.
