import {
  assertControlledDraftAdapterDisabled,
  buildControlledDraftAuditMetadataContract,
  buildControlledDraftCollectionContract,
  buildControlledDraftIdStrategy,
  buildControlledDraftOwnerStampContract,
  buildControlledDraftRollbackPlan,
  buildControlledDraftSchemaVersionContract,
  buildControlledDraftSecurityRulesChecklist,
  createControlledDraftDisabledAdapterInterface,
  summarizeControlledDraftPersistenceDesign,
} from "./controlledDraftPersistenceDesign";
import {
  buildLocalScheduleGoalOneCompletion,
  buildLocalScheduleGoalRoadmap,
  summarizeLocalScheduleFinalReview,
} from "./localScheduleFinalization";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Controlled persistence design and goal one smoke test failed: ${message}`);
  }
}

export function runControlledPersistenceDesignAndGoalOneSmokeTest(): void {
  const collection = buildControlledDraftCollectionContract();

  assert(collection.localOnly, "Collection contract should be local-only.");
  assert(collection.designOnly, "Collection contract should be design-only.");
  assert(!collection.runtimeCollectionAccessEnabled, "Runtime collection access should be disabled.");
  assert(!collection.firebaseReadEnabled, "Firebase reads should be disabled.");
  assert(!collection.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!collection.firebaseDeleteEnabled, "Firebase deletes should be disabled.");
  assert(String(collection.collectionNamePreview) !== "schedulingV1_employees", "Forbidden employees collection should not be used.");

  const schema = buildControlledDraftSchemaVersionContract();
  assert(schema.localOnly, "Schema should be local-only.");
  assert(schema.designOnly, "Schema should be design-only.");
  assert(schema.migrationRequiredBeforeWrite, "Migration review should be required before write.");
  assert(!schema.firebaseWriteEnabled, "Schema should not enable writes.");

  const idStrategy = buildControlledDraftIdStrategy();
  assert(idStrategy.localOnly, "ID strategy should be local-only.");
  assert(idStrategy.designOnly, "ID strategy should be design-only.");
  assert(idStrategy.deterministicPreview, "ID strategy should be deterministic for preview.");
  assert(!idStrategy.runtimeIdGenerationEnabled, "Runtime ID generation should be disabled.");
  assert(!idStrategy.firebaseWriteEnabled, "ID strategy should not enable writes.");

  const owner = buildControlledDraftOwnerStampContract();
  assert(owner.localOnly, "Owner contract should be local-only.");
  assert(owner.designOnly, "Owner contract should be design-only.");
  assert(owner.ownerUidRequired, "Owner UID should be required for future writes.");
  assert(!owner.runtimeAuthReadEnabled, "Runtime auth read should be disabled.");
  assert(!owner.firebaseWriteEnabled, "Owner contract should not write Firebase.");

  const audit = buildControlledDraftAuditMetadataContract();
  assert(audit.localOnly, "Audit contract should be local-only.");
  assert(audit.designOnly, "Audit contract should be design-only.");
  assert(audit.auditMetadataRequired, "Audit metadata should be required.");
  assert(!audit.auditWriteEnabled, "Audit writes should be disabled.");
  assert(!audit.firebaseWriteEnabled, "Audit contract should not write Firebase.");

  const rollback = buildControlledDraftRollbackPlan();
  assert(rollback.localOnly, "Rollback should be local-only.");
  assert(rollback.designOnly, "Rollback should be design-only.");
  assert(rollback.rollbackRequiredBeforeWrite, "Rollback should be required before real writes.");
  assert(!rollback.rollbackExecutionEnabled, "Rollback execution should be disabled.");
  assert(!rollback.firebaseDeleteEnabled, "Firebase deletes should be disabled.");

  const rules = buildControlledDraftSecurityRulesChecklist();
  assert(rules.localOnly, "Rules checklist should be local-only.");
  assert(rules.designOnly, "Rules checklist should be design-only.");
  assert(!rules.readyForRealWrite, "Rules checklist should not allow real writes.");
  assert(rules.items.every((item) => item.required), "Rules checklist items should be required.");
  assert(rules.items.every((item) => !item.satisfiedInThisPhase), "Rules should not be marked satisfied in this phase.");

  const adapter = createControlledDraftDisabledAdapterInterface();
  assertControlledDraftAdapterDisabled(adapter);
  assert(!adapter.canRead, "Adapter should not read.");
  assert(!adapter.canWrite, "Adapter should not write.");
  assert(!adapter.canDelete, "Adapter should not delete.");
  assert(!adapter.canListen, "Adapter should not listen.");
  assert(!adapter.canRunTransaction, "Adapter should not run transactions.");

  const designSummary = summarizeControlledDraftPersistenceDesign();
  assert(designSummary.localOnly, "Design summary should be local-only.");
  assert(designSummary.designOnly, "Design summary should be design-only.");
  assert(designSummary.readyForDesignReview, "Design should be ready for review.");
  assert(!designSummary.readyForRealFirebaseWrite, "Design should not allow real Firebase writes.");
  assert(!designSummary.readyForRealFirebaseRead, "Design should not allow real Firebase reads.");
  assert(!designSummary.readyForAssignments, "Design should not allow assignments.");
  assert(!designSummary.readyForPublish, "Design should not allow publish.");

  const goal = buildLocalScheduleGoalOneCompletion();
  assert(goal.localOnly, "Goal one should be local-only.");
  assert(goal.dryRunOnly, "Goal one should be dry-run only.");
  assert(goal.goalCompleteForLocalReview, "Goal one should be complete for local review.");
  assert(!goal.readyForRealFirebaseWrite, "Goal one should not allow real Firebase writes.");
  assert(!goal.readyForAssignments, "Goal one should not allow assignments.");
  assert(!goal.readyForPublish, "Goal one should not allow publish.");

  const roadmap = buildLocalScheduleGoalRoadmap();
  assert(roadmap.localOnly, "Roadmap should be local-only.");
  assert(roadmap.dryRunOnly, "Roadmap should be dry-run only.");
  assert(roadmap.items.some((item) => item.id === "goal-2-controlled-save" && item.status === "next_after_review"), "Goal 2 should be next after review.");

  const finalReview = summarizeLocalScheduleFinalReview();
  assert(finalReview.localOnly, "Final review should be local-only.");
  assert(finalReview.dryRunOnly, "Final review should be dry-run only.");
  assert(finalReview.goalOneCompleteForLocalReview, "Final review should mark goal one complete.");
  assert(!finalReview.readyForRealFirebaseWrite, "Final review should not allow Firebase writes.");
  assert(!finalReview.readyForAssignments, "Final review should not allow assignments.");
  assert(!finalReview.readyForPublish, "Final review should not allow publish.");
}

