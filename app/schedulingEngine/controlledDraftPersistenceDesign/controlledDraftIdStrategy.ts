import { buildSaveRequestPreviewEnvelope } from "../saveRequestPreview";

export interface ControlledDraftIdStrategy {
  localOnly: true;
  designOnly: true;
  draftIdPreview: string;
  deterministicPreview: true;
  runtimeIdGenerationEnabled: false;
  firebaseWriteEnabled: false;
  idLines: readonly string[];
}

export function buildControlledDraftIdStrategy(): ControlledDraftIdStrategy {
  const envelope = buildSaveRequestPreviewEnvelope();

  return {
    localOnly: true,
    designOnly: true,
    draftIdPreview: `draft-preview-${envelope.payloadPreview.lifecycleStatus}-001`,
    deterministicPreview: true,
    runtimeIdGenerationEnabled: false,
    firebaseWriteEnabled: false,
    idLines: [
      "Draft ID is deterministic for preview only.",
      "Runtime ID generation remains disabled.",
      "Future ID strategy should include owner/workspace/period uniqueness.",
      "No Firebase write uses this ID in this phase.",
    ],
  };
}
