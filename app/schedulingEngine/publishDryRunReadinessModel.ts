import { buildPublishDryRunPayloadPreview } from "./publishDryRunPayloadPreview";
import { buildPublishOwnerConfirmationRequirements } from "./publishOwnerConfirmationRequirements";
import { buildPublishSafetyContract } from "./publishSafetyContract";
import { buildPublishWorkspaceMutationBlocker } from "./publishWorkspaceMutationBlocker";

export interface PublishDryRunReadinessModel {
  title: string;
  subtitle: string;
  contractOnly: true;
  dryRunOnly: true;
  readyForDryRunReview: boolean;
  readyForRealPublish: false;
  realPublishEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  assignmentCreationEnabled: false;
  approvalActionEnabled: false;
  autoSchedulingEnabled: false;
  slotPreviewCount: number;
  selectedEmployeeCount: 0;
  confirmationRequirementCount: number;
  implementedConfirmationCount: 0;
  safetyLines: readonly string[];
  payloadLines: readonly string[];
  blockerLines: readonly string[];
  confirmationLines: readonly string[];
  stopLines: readonly string[];
}

export function buildPublishDryRunReadinessModel(): PublishDryRunReadinessModel {
  const contract = buildPublishSafetyContract();
  const payload = buildPublishDryRunPayloadPreview();
  const blocker = buildPublishWorkspaceMutationBlocker();
  const confirmations = buildPublishOwnerConfirmationRequirements();

  return {
    title: "Publish Safety Dry-run",
    subtitle: "Publish contract, payload preview, mutation blocker, and future confirmation requirements. No publish execution.",
    contractOnly: true,
    dryRunOnly: true,
    readyForDryRunReview:
      contract.dryRunOnly &&
      payload.dryRunOnly &&
      blocker.mutationBlocked &&
      confirmations.requirements.length > 0,
    readyForRealPublish: false,
    realPublishEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    assignmentCreationEnabled: false,
    approvalActionEnabled: false,
    autoSchedulingEnabled: false,
    slotPreviewCount: payload.slotPreviewCount,
    selectedEmployeeCount: 0,
    confirmationRequirementCount: confirmations.requirements.length,
    implementedConfirmationCount: 0,
    safetyLines: contract.blockedPaths,
    payloadLines: payload.payloadLines,
    blockerLines: blocker.blockerLines,
    confirmationLines: confirmations.requirements.map(
      (item) => `${item.label}: required later, not implemented`,
    ),
    stopLines: [
      "Do not add real publish execution.",
      "Do not mutate workspace slots.",
      "Do not add Firebase writes.",
      "Do not add assignments.",
      "Do not add approval actions.",
      "Do not change existing sync/publish behavior.",
    ],
  };
}
