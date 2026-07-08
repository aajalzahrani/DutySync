# Draft Save Readiness Gate

The draft save readiness gate is conservative by default.

It allows draft save only when all required safety conditions are explicitly true:

- owner role
- run package exists
- real preview data exists
- analyzer has no blocking issues
- demand is valid
- draft exists
- conflicts and missing coverage are reviewed
- warnings remain visible
- rollback contract exists
- audit metadata can be generated
- target path is known and draft-only
- employee IDs are strings
- Ramadan Unknown religion blockers are resolved

This gate does not write to Firebase.
