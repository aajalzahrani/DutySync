# Owner Publish Approval Contract

The owner approval contract defines the final confirmation model before a controlled publish can be considered.

It requires:

- owner role
- selected draft version
- affected date range
- target path
- rollback availability
- audit preview
- conflicts, warnings, and missing coverage acknowledged
- typed confirmation: `PUBLISH SCHEDULE`

If publish readiness fails or the live target path is not verified, publish remains locked.
