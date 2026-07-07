import { createDraftSaveDisabledCommand } from "./draftSaveDisabledCommand";
import { buildDraftSaveDryRunGate } from "./draftSaveDryRunGate";
import { buildDraftSaveDryRunPayload } from "./draftSaveDryRunPayload";

export interface DraftSaveDryRunReadiness {
  localOnly: true;
  dryRunOnly: true;
  readyForDryRunReview: boolean;
  readyForRealSave: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  payloadLineCount: number;
  gateLines: readonly string[];
  readinessLines: readonly string[];
}

export function buildDraftSaveDryRunReadiness(): DraftSaveDryRunReadiness {
  const payload = buildDraftSaveDryRunPayload();
  const gate = buildDraftSaveDryRunGate();
  const command = createDraftSaveDisabledCommand();

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForDryRunReview: payload.payloadPreviewOnly && gate.canPreviewPayload && !command.executable,
    readyForRealSave: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    payloadLineCount: payload.payloadLines.length,
    gateLines: gate.gateLines,
    readinessLines: [
      "Dry-run save payload can be reviewed.",
      "Real save remains disabled.",
      "Firebase write remains disabled.",
      "Assignment draft remains disabled.",
      "Publish remains disabled.",
    ],
  };
}
