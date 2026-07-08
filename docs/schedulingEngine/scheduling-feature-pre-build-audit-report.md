# Scheduling Feature Pre-Build Audit Report

## 1. Baseline Latest Commit Before This Work

- `6186662 Add real app scheduling read sources adapter`

## 2. Latest Commit After Implementation Before This Audit Report

- `3109d5d Add controlled scheduling publish contracts`

## 3. Current Smoke Count

- Registered smoke tests: 86
- Executed smoke tests: 86
- Result: PASS

## 4. Phases Completed

- Phase 2: Real app read-source adapter wired into a read-only workbench preview integration contract.
- Phase 3: Owner trial run UX contract added with safe action labels only.
- Phase 4: Draft save readiness gate added.
- Phase 5: Isolated draft persistence adapter and dry-run implementation added.
- Phase 6: Owner draft review screen contract added.
- Phase 7: Publish readiness gate added.
- Phase 8: Controlled publish adapter contract and dry-run implementation added.
- Phase 9: Owner publish approval contract added.
- Phase 10: Pre-build audit report added.

## 5. Files Added/Changed

### Phase 2

- `app/schedulingEngine/schedulingWorkbenchRealPreviewIntegration.ts`
- `app/schedulingEngine/schedulingWorkbenchRealPreviewIntegrationSmokeTest.ts`
- `docs/schedulingEngine/workbench-real-preview-integration.md`

### Phase 3

- `app/schedulingEngine/schedulingOwnerTrialRunUxContract.ts`
- `app/schedulingEngine/schedulingOwnerTrialRunUxContractSmokeTest.ts`
- `docs/schedulingEngine/owner-trial-run-ux-contract.md`

### Phase 4

- `app/schedulingEngine/schedulingDraftSaveReadinessGate.ts`
- `app/schedulingEngine/schedulingDraftSaveReadinessGateSmokeTest.ts`
- `docs/schedulingEngine/draft-save-readiness-gate.md`

### Phase 5

- `app/schedulingEngine/schedulingDraftPersistenceAdapter.ts`
- `app/schedulingEngine/schedulingDraftPersistenceDryRunAdapter.ts`
- `app/schedulingEngine/schedulingDraftPersistenceAdapterSmokeTest.ts`
- `docs/schedulingEngine/isolated-draft-persistence-adapter.md`

### Phase 6

- `app/schedulingEngine/schedulingDraftReviewScreenContract.ts`
- `app/schedulingEngine/schedulingDraftReviewScreenContractSmokeTest.ts`
- `docs/schedulingEngine/owner-draft-review-screen.md`

### Phase 7

- `app/schedulingEngine/schedulingPublishReadinessGate.ts`
- `app/schedulingEngine/schedulingPublishReadinessGateSmokeTest.ts`
- `docs/schedulingEngine/publish-readiness-gate.md`

### Phase 8

- `app/schedulingEngine/schedulingPublishAdapter.ts`
- `app/schedulingEngine/schedulingPublishDryRunAdapter.ts`
- `app/schedulingEngine/schedulingPublishAdapterSmokeTest.ts`
- `docs/schedulingEngine/controlled-publish-adapter.md`

### Phase 9

- `app/schedulingEngine/schedulingOwnerPublishApprovalContract.ts`
- `app/schedulingEngine/schedulingOwnerPublishApprovalContractSmokeTest.ts`
- `docs/schedulingEngine/owner-publish-approval-contract.md`

### Shared Registry/Exports

- `app/schedulingEngine/index.ts`
- `app/schedulingEngine/smokeTestRegistry.ts`

## 6. What Remains

- Real UI wiring for draft review and approval screens can be added later.
- Real Firebase draft persistence is not enabled.
- Real live schedule publish is not enabled.
- Production target schedule path must be confirmed before any live publish adapter is implemented.
- Rollback snapshot source/path must be confirmed before live publish.
- Owner approval token UX must be connected to a real screen before publish can be enabled.

## 7. Firebase Write Status

- Current status: dry-run only.
- No new Firebase SDK imports were added by these phases.
- No Firestore writes were added by these phases.
- Existing Firebase references in scheduling engine remain safety contracts/plans or prior isolated emulator boundary files.

## 8. Live Publish Status

- Live schedule publish is not implemented.
- Controlled publish exists only as a dry-run adapter.
- The dry-run adapter returns `published: false`.
- Production schedule paths are not guessed.

## 9. Draft Save Status

- Draft save readiness gate exists.
- Disabled adapter rejects save by default.
- Dry-run adapter can save only in memory when the gate returns `canSaveDraft: true`.
- No live draft persistence is enabled.

## 10. Rollback Status

- Rollback readiness is required by:
  - Draft save readiness gate
  - Draft persistence audit metadata
  - Publish readiness gate
  - Publish adapter payload validation
  - Owner approval contract
- Real rollback snapshot read/write path is not implemented.

## 11. Owner-Only Route Status

- Existing `SchedulingEngineWorkbenchScreen` checks `roleKey(user?.role) === 'owner'`.
- Existing `SchedulingRunPreview` route remains available through the owner-gated workbench flow.
- New phases add contracts only; no new employee-visible route was added.

## 12. Employee Exposure Status

- No employee scheduling tool exposure was added.
- New publish approval contract explicitly has `visibleToEmployees: false`.
- New trial UX contract is owner-only.

## 13. Manual QA Checklist

Before any internal QA build:

1. Sign in as Owner and confirm Scheduling Engine Workbench is visible.
2. Sign in as Operation, Line Manager, Supervisor, Employee, and Orientee and confirm owner scheduling tools are not exposed.
3. Open Scheduling Preview and confirm it remains read-only.
4. Confirm UI wording does not show Publish or Save Final Schedule as active actions.
5. Confirm no current schedule data changes after opening preview.
6. Confirm existing schedule import and OneDrive sync behavior still works.
7. Confirm existing dashboard/home/schedule behavior is unchanged.
8. Confirm smoke command still passes.

## 14. Build Recommendation

- Do not production build/update yet.
- Ready for internal QA build only if the team wants to review the read-only/dry-run scheduling workflow contracts.

## 15. Expo Update Recommendation

- Expo Update is not required for these isolated engine contracts unless the current app needs to expose the read-only preview changes immediately.
- Since no visible production UI was materially changed by these phases, release can wait.

## 16. Firebase Functions Deploy Recommendation

- No Firebase Functions deploy is needed.
- No functions files were changed.

## 17. Known Limitations

- The real app read-source adapter accepts provided records, but no live Firestore read source is connected in this phase.
- Dry-run draft persistence is in-memory only.
- Live publish is intentionally disabled.
- Real target schedule path, rollback snapshot strategy, and audit collection path still require owner/product confirmation.
- SchedulingRunPreviewScreen currently remains a read-only preview screen and is not a full draft review/publish UI.

## 18. Exact Decision Needed Before Production Build/App Update

Owner/product decision required:

1. Confirm whether to proceed with a real isolated draft Firestore collection.
2. Confirm exact draft collection path.
3. Confirm exact live schedule publish target path.
4. Confirm rollback snapshot collection/path.
5. Confirm audit record collection/path.
6. Confirm whether publish should update current schedule directly or create a versioned schedule first.
7. Confirm manual QA sign-off for owner-only exposure.

Until these are confirmed:

- Draft save should remain dry-run or disabled.
- Live publish should remain disabled.
- Production build/update is not recommended.

## Validation Commands

- `git status --short`: clean before this report was created
- `npx tsc --noEmit`: PASS
- `npm run scheduling:smoke`: PASS, 86 tests
