export interface ControlledDraftAuditMetadataContract {
  localOnly: true;
  designOnly: true;
  auditMetadataRequired: true;
  auditWriteEnabled: false;
  firebaseWriteEnabled: false;
  metadataFields: readonly string[];
  auditLines: readonly string[];
}

export function buildControlledDraftAuditMetadataContract(): ControlledDraftAuditMetadataContract {
  return {
    localOnly: true,
    designOnly: true,
    auditMetadataRequired: true,
    auditWriteEnabled: false,
    firebaseWriteEnabled: false,
    metadataFields: [
      "schemaVersion",
      "draftId",
      "ownerUid",
      "ownerEmail",
      "createdAt",
      "updatedAt",
      "source",
      "status",
      "period",
      "validationSummary",
    ],
    auditLines: [
      "Audit metadata is required for future persistence.",
      "Audit event writes are not enabled.",
      "No audit collection is written in this phase.",
      "Future audit write must be separately reviewed.",
    ],
  };
}
