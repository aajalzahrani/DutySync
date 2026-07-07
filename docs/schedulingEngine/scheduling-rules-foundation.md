# Scheduling Rules Foundation

## Sprint

Sprint 12A/12B/12C/12D - Scheduling Rules Types, Defaults, Validation, Summary, and Readiness.

## What This Adds

```text
Core scheduling rule types
Default local rule set
Rule validation
Rule summary model
Rule readiness model
Smoke test
```

## Rule Categories

```text
coverage
rest
consecutive_shifts
weekend_fairness
night_fairness
ramadan
admin
preference
```

## Safe Boundaries

```text
No schedule generation
No optimizer
No Firebase reads
No Firebase writes
No Book1 importer
No roster/sync/publish changes
No current schedule behavior changes
```

## Important Defaults

```text
Max consecutive shifts: 4
Min rest days after blocks: 2
Weekend max per period: 2
Admin target hours: 270
Coverage targets: disabled until owner approval
Ramadan review: Muslim and Unknown require manual review
```

## Why Coverage Is Disabled

Coverage targets require owner-approved staffing numbers before they can become active. This sprint only defines the rule shape.

## Next

Sprint 12E should connect the rule summary to the local Scheduling Engine preview screen.

After Sprint 12, request Codex review for:
- preferences foundation
- preference review model
- rules foundation
- hidden route and owner entry
