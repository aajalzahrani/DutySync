import { createLocalCoverageTargetEntryDraft, summarizeCoverageTargetDraft } from "./coverageTargetDraftModel";
import { applyCoverageTargetPresetToDraft } from "./coverageTargetPresetApplication";
import type { CoverageTargetDraftPersistenceShape } from "./schedulingPersistenceSchema";

export type SchedulingDryRunPayloadStatus = "preview_only_not_persistable";

export interface SchedulingDryRunPersistencePayload {
  designOnly: true;
  dryRunOnly: true;
  status: SchedulingDryRunPayloadStatus;
  targetCollectionName: "schedulingV1_coverageDrafts";
  firebaseImportsAllowed: false;
  writeEnabled: false;
  deleteEnabled: false;
  approvalEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
  payload: CoverageTargetDraftPersistenceShape;
  summaryLines: readonly string[];
}

export function buildSchedulingDryRunPersistencePayload(): SchedulingDryRunPersistencePayload {
  const draft = createLocalCoverageTargetEntryDraft();
  const applied = applyCoverageTargetPresetToDraft(draft, "weekday_balanced");
  const summary = summarizeCoverageTargetDraft(applied.draft);

  return {
    designOnly: true,
    dryRunOnly: true,
    status: "preview_only_not_persistable",
    targetCollectionName: "schedulingV1_coverageDrafts",
    firebaseImportsAllowed: false,
    writeEnabled: false,
    deleteEnabled: false,
    approvalEnabled: false,
    assignmentCreationEnabled: false,
    publishEnabled: false,
    payload: {
      id: "dry-run-coverage-draft-preview",
      ownerId: "owner-id-placeholder",
      periodId: "local-preview-period",
      version: 1,
      status: "draft_only",
      employeeIdPolicy: "employee_ids_remain_strings",
      localOnlySource: true,
      createdAtIsoPlaceholder: "dry-run-not-written",
      updatedAtIsoPlaceholder: "dry-run-not-written",
      cells: applied.draft.cells.map((cell) => ({
        dateIso: cell.dateIso,
        shiftName: cell.shiftName,
        requiredStaff: cell.requiredStaffDraft,
        optionalStaff: cell.optionalStaffDraft,
      })),
    },
    summaryLines: [
      "Dry-run payload preview only.",
      `Required staff total: ${summary.requiredStaffTotal}`,
      `Optional staff total: ${summary.optionalStaffTotal}`,
      `Payload cells: ${applied.draft.cells.length}`,
      "No Firebase SDK import.",
      "No Firestore write.",
      "No save action.",
      "No approval, assignment, or publish behavior.",
    ],
  };
}
