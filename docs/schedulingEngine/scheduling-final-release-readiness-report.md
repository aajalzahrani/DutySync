# Scheduling Final Release Readiness Report

Status: ready for internal QA and dry-run schedule review only.

Current safe capabilities:
- Select next-period setup through local contracts.
- Run trial preview through existing scheduling preview architecture.
- Review draft readiness.
- Save isolated draft when the gated adapter is explicitly injected.
- Run publish dry-run.
- Preview rollback readiness.

Still blocked:
- Live schedule issue.
- Live active pointer update.
- Live rollback.

Firebase paths:
- Isolated draft path: `schedulingDrafts/{draftId}`
- Isolated audit path: `schedulingDrafts/{draftId}/audit/{auditId}`
- Proposed version path: `scheduleVersions/{versionId}`
- Rollback path: `schedulingRollbackSnapshots/{snapshotId}`

Paths requiring owner confirmation:
- Active schedule pointer path.
- Whether `scheduleVersions` becomes the production schedule source.
- Rollback activation behavior.

Current live behavior changed: no.
Roster import/sync changed: no.
Employee screens changed: no.
Firebase Functions deploy required: no.

Recommendation:
- Internal QA: yes.
- Expo Update: only after QA and validation pass.
- Production store update: no.
- Live schedule issue: no, not until publish paths and owner approval are confirmed.
