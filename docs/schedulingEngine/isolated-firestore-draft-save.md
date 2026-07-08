# Isolated Firestore Draft Save

Status: adapter added, disabled unless explicitly injected and gated.

The draft adapter only writes to:
- `schedulingDrafts/{draftId}`
- `schedulingDrafts/{draftId}/audit/{auditId}`

Required before save:
- Owner role.
- Draft save readiness gate passes.
- Target path is draft-only.
- Audit metadata exists.
- Rollback metadata exists.
- Draft has assignments and requirements.

Not touched:
- Live schedule collections.
- Employee records.
- Request records.
- Roster import or OneDrive sync.
