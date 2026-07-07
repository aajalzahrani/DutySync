import { buildDraftSaveDryRunPayload } from "./draftSaveDryRunPayload";

export interface DraftSaveDryRunGate {
  localOnly: true;
  dryRunOnly: true;
  canPreviewPayload: boolean;
  canExecuteSave: false;
  canWriteFirebase: false;
  canCreateAssignmentDraft: false;
  canPublish: false;
  blockedByDesign: true;
  gateLines: readonly string[];
}

export function buildDraftSaveDryRunGate(): DraftSaveDryRunGate {
  const payload = buildDraftSaveDryRunPayload();

  return {
    localOnly: true,
    dryRunOnly: true,
    canPreviewPayload: payload.payloadPreviewOnly,
    canExecuteSave: false,
    canWriteFirebase: false,
    canCreateAssignmentDraft: false,
    canPublish: false,
    blockedByDesign: true,
    gateLines: [
      "Dry-run payload preview is allowed.",
      "Real save execution is blocked.",
      "Firebase writes are blocked.",
      "Assignment draft creation is blocked.",
      "Publish is blocked.",
      "A separate review is required before any real persistence.",
    ],
  };
}
