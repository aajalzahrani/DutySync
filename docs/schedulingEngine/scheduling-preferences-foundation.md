# Scheduling Preferences Foundation

## Sprint

Sprint 11A/11B/11C - Preferences Types, Defaults, and Validation.

## What This Adds

```text
Employee scheduling preference types
Default preference shell
Validation rules
Smoke test
Documentation
```

## Safe Boundaries

```text
No auto scheduling
No Firebase reads
No Firebase writes
No Book1 importer
No roster/sync/publish changes
No current schedule behavior changes
```

## Preference Areas

```text
Shift preference: Day, Night, Admin, Mixed
Day preference: Sunday through Saturday
Workload preference: min/max shifts, target hours, consecutive shifts, rest days
Weekend preference: weekend preference, weekend limits, fairness weight
Ramadan preference: Muslim / Non-Muslim / Unknown
```

## Employee ID Rule

Employee ID remains a string and must preserve leading zeros.

## Religion Rule

Religion group remains limited to:

```text
Muslim
Non-Muslim
Unknown
```

## Next Sprint

Sprint 11D/11E should connect the preference foundation to the local Scheduling Engine preview screen only. It should not connect Firebase.
