# Publish Readiness Gate

The publish readiness gate blocks publish unless all final safety checks pass.

Required:

- owner role
- saved draft
- selected draft version
- owner approval
- valid demand
- no analyzer blockers
- conflicts, warnings, and missing coverage acknowledged
- rollback plan
- audit metadata
- verified target path
- live schedule snapshot for rollback
- affected date range
- unchanged draft version since approval
- employee IDs are strings
- Ramadan Unknown religion blockers resolved

This gate does not write to Firebase.
