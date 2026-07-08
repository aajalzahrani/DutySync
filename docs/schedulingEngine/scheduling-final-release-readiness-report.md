# Scheduling Final Release Readiness Report

Status: ready for internal QA of the controlled live scheduling workflow.

Current safe capabilities:
- Select next-period setup through local contracts.
- Run trial preview through existing scheduling preview architecture.
- Review draft readiness.
- Save isolated draft when the gated adapter is injected.
- Publish approved versioned schedule through `scheduleVersions`.
- Activate approved schedule through `scheduleActivePeriods`.
- Roll back active pointer using rollback snapshot.

Still requires manual QA:
- Owner route access.
- Non-owner route blocking.
- Safe next-period issue.
- Rollback verification.

Firebase paths:
- Isolated draft path: `schedulingDrafts/{draftId}`
- Isolated audit path: `schedulingDrafts/{draftId}/audit/{auditId}`
- Version path: `scheduleVersions/{versionId}`
- Active pointer path: `scheduleActivePeriods/{periodId}`
- Rollback path: `schedulingRollbackSnapshots/{snapshotId}`

Current live behavior changed: no.
Roster import/sync changed: no.
Employee screens changed: no.
Firebase Functions deploy required: no.

Recommendation:
- Internal QA: yes.
- Expo Update: yes after manual QA if only JS changes are needed.
- Production store update: not yet.
- Live schedule issue: ready for internal QA only, not production use until manual QA passes.
