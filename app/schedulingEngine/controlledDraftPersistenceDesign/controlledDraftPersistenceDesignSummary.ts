import { buildControlledDraftAuditMetadataContract } from "./controlledDraftAuditMetadataContract";
import { buildControlledDraftCollectionContract } from "./controlledDraftCollectionContract";
import { createControlledDraftDisabledAdapterInterface } from "./controlledDraftDisabledAdapterInterface";
import { buildControlledDraftIdStrategy } from "./controlledDraftIdStrategy";
import { buildControlledDraftOwnerStampContract } from "./controlledDraftOwnerStampContract";
import { buildControlledDraftRollbackPlan } from "./controlledDraftRollbackPlan";
import { buildControlledDraftSchemaVersionContract } from "./controlledDraftSchemaVersion";
import { buildControlledDraftSecurityRulesChecklist } from "./controlledDraftSecurityRulesChecklist";

export interface ControlledDraftPersistenceDesignSummary {
  localOnly: true;
  designOnly: true;
  readyForDesignReview: boolean;
  readyForRealFirebaseWrite: false;
  readyForRealFirebaseRead: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
  checklistLines: readonly string[];
}

export function summarizeControlledDraftPersistenceDesign(): ControlledDraftPersistenceDesignSummary {
  const collection = buildControlledDraftCollectionContract();
  const schema = buildControlledDraftSchemaVersionContract();
  const idStrategy = buildControlledDraftIdStrategy();
  const owner = buildControlledDraftOwnerStampContract();
  const audit = buildControlledDraftAuditMetadataContract();
  const rollback = buildControlledDraftRollbackPlan();
  const rules = buildControlledDraftSecurityRulesChecklist();
  const adapter = createControlledDraftDisabledAdapterInterface();

  return {
    localOnly: true,
    designOnly: true,
    readyForDesignReview:
      collection.localOnly &&
      schema.localOnly &&
      idStrategy.localOnly &&
      owner.localOnly &&
      audit.localOnly &&
      rollback.localOnly &&
      rules.localOnly &&
      adapter.localOnly,
    readyForRealFirebaseWrite: false,
    readyForRealFirebaseRead: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `Collection preview: ${collection.collectionNamePreview}`,
      `Schema version: ${schema.schemaVersion}`,
      `Draft ID preview: ${idStrategy.draftIdPreview}`,
      `Owner UID required: ${owner.ownerUidRequired ? "yes" : "no"}`,
      `Audit fields: ${audit.metadataFields.length}`,
      `Rollback required before write: ${rollback.rollbackRequiredBeforeWrite ? "yes" : "no"}`,
      `Security checklist items: ${rules.items.length}`,
      `Adapter: ${adapter.name}`,
      "No Firebase SDK import, read, write, listener, transaction, or delete exists.",
    ],
    checklistLines: rules.items.map((item) => `${item.label}: required, not satisfied in this phase`),
  };
}
