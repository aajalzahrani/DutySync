# Isolated Draft Persistence Adapter

This phase adds persistence architecture without enabling live writes.

Adapters:

- `SchedulingDraftPersistenceDisabledAdapter`: default, rejects save.
- `SchedulingDraftPersistenceDryRunAdapter`: in-memory dry run only.

The adapter requires `Draft Save Readiness Gate` to return `canSaveDraft: true`.

No existing schedule collection is written.
No publish path is enabled.
No Firebase adapter is active by default.
