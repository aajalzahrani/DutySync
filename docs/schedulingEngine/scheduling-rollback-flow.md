# Scheduling Rollback Flow

Status: dry-run rollback flow added.

Rollback requires:
- Owner role.
- Publish id.
- Rollback snapshot id.
- Audit record.
- Typed confirmation: `ROLLBACK SCHEDULE`.

The current flow is dry-run only and does not mutate live schedule data.
