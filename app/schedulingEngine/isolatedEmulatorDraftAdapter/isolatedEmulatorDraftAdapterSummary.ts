import { buildDraftOwnerReviewPreview } from "../draftOwnerReviewReadiness";
import {
  assertEmulatorDraftAdapterGuardClosed,
  buildEmulatorDraftAdapterGuardDecision,
} from "./emulatorDraftAdapterGuards";
import { buildEmulatorDraftCollectionPathContract } from "./emulatorDraftCollectionPaths";
import {
  createDraftEmulatorOnly,
  createDraftVersionEmulatorOnly,
  describeIsolatedEmulatorDraftAdapter,
  listDraftsEmulatorOnly,
  readDraftEmulatorOnly,
} from "./isolatedEmulatorDraftAdapter";

export interface IsolatedEmulatorDraftAdapterSummary {
  localOnly: true;
  emulatorOnly: true;
  readyForCodexReview: boolean;
  readyForRealEmulatorWrite: false;
  readyForProductionWrite: false;
  readyForProductionRead: false;
  readyForVisibleSaveButton: false;
  readyForApproval: false;
  readyForAssignments: false;
  readyForWorkspaceMutation: false;
  readyForPublish: false;
  summaryLines: readonly string[];
}

export function summarizeIsolatedEmulatorDraftAdapter(): IsolatedEmulatorDraftAdapterSummary {
  const adapter = describeIsolatedEmulatorDraftAdapter();
  const guard = buildEmulatorDraftAdapterGuardDecision();
  const paths = buildEmulatorDraftCollectionPathContract();
  const create = createDraftEmulatorOnly();
  const read = readDraftEmulatorOnly();
  const list = listDraftsEmulatorOnly();
  const version = createDraftVersionEmulatorOnly();
  const ownerReview = buildDraftOwnerReviewPreview();

  assertEmulatorDraftAdapterGuardClosed();

  return {
    localOnly: true,
    emulatorOnly: true,
    readyForCodexReview:
      adapter.firebaseSdkImportIsolated &&
      paths.collectionName === "schedulingV1_manualPlanningDrafts" &&
      !create.attempted &&
      !create.succeeded &&
      !read.attempted &&
      !list.attempted &&
      !version.attempted &&
      !ownerReview.canApprove,
    readyForRealEmulatorWrite: false,
    readyForProductionWrite: false,
    readyForProductionRead: false,
    readyForVisibleSaveButton: false,
    readyForApproval: false,
    readyForAssignments: false,
    readyForWorkspaceMutation: false,
    readyForPublish: false,
    summaryLines: [
      `Adapter: ${adapter.name}`,
      `Firebase SDK import isolated: ${adapter.firebaseSdkImportIsolated}`,
      `Collection: ${paths.collectionName}`,
      `Owner scoped required: ${paths.ownerScoped}`,
      `Status scoped required: ${paths.statusScoped}`,
      `Create attempted: ${create.attempted}`,
      `Read attempted: ${read.attempted}`,
      `List attempted: ${list.attempted}`,
      `Version attempted: ${version.attempted}`,
      `Guard closed: ${guard.guardClosed}`,
      "Production write/read, Save button, approval, assignments, workspace mutation, and publish remain disabled.",
    ],
  };
}
