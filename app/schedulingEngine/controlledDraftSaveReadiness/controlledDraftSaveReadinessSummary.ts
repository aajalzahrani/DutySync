import { createControlledDraftSaveAdapterSkeleton, previewControlledDraftSaveAttempt } from "./controlledDraftSaveAdapterSkeleton";
import { buildControlledDraftWriteHardGateState } from "./controlledDraftWriteHardGate";
import { buildEmulatorDraftWriteTestPlan } from "./emulatorDraftWriteTestPlan";
import { buildFirestoreDraftContract } from "./firestoreDraftContract";
import { buildFirestoreDraftPayloadShapePreview } from "./firestoreDraftPayloadShape";
import { buildFirestoreDraftRulesChecklist } from "./firestoreDraftRulesChecklist";
import { buildControlledDraftWriteGuardDecision } from "./writeGuardDecision";

export interface ControlledDraftSaveReadinessSummary {
  localOnly: true;
  dryRunOnly: true;
  readyForCodexReview: boolean;
  readyForRealSave: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  summaryLines: readonly string[];
  checklistLines: readonly string[];
}

export function summarizeControlledDraftSaveReadiness(): ControlledDraftSaveReadinessSummary {
  const contract = buildFirestoreDraftContract();
  const rules = buildFirestoreDraftRulesChecklist();
  const testPlan = buildEmulatorDraftWriteTestPlan();
  const gate = buildControlledDraftWriteHardGateState();
  const guard = buildControlledDraftWriteGuardDecision();
  const payload = buildFirestoreDraftPayloadShapePreview();
  const adapter = createControlledDraftSaveAdapterSkeleton();
  const attempt = previewControlledDraftSaveAttempt();

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForCodexReview:
      contract.localOnly &&
      rules.localOnly &&
      testPlan.localOnly &&
      gate.localOnly &&
      guard.guardClosed &&
      payload.localOnly &&
      adapter.localOnly &&
      !attempt.saved,
    readyForRealSave: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    summaryLines: [
      `Collection preview: ${contract.collectionNamePreview}`,
      `Contract fields: ${contract.fields.length}`,
      `Rules checklist items: ${rules.itemCount}`,
      `Emulator test cases: ${testPlan.testCaseCount}`,
      `Hard gate enabled: ${gate.enabled}`,
      `Adapter: ${adapter.name}`,
      `Save attempted: ${attempt.attempted}`,
      `Save result: ${attempt.resultCode}`,
      "No Firebase SDK import, read, write, delete, listener, transaction, or real save is enabled.",
    ],
    checklistLines: [
      ...rules.items.map((item) => `${item.label}: required before write`),
      ...guard.reasonLines,
    ],
  };
}
