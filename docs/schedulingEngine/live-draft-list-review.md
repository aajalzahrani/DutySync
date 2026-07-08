# Live Draft List And Review

Status: reader adapter implemented with dependency injection.

Reads:
- `schedulingDrafts`
- `schedulingDrafts/{draftId}`

The reader exposes:
- Draft id.
- Period id and range.
- Status.
- Safety status.
- Publish status.
- Assignment count.
- Requirement count.
- Assignments for review.

No realtime listener is required by this adapter.
