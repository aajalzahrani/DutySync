import { buildSaveRequestPreviewEnvelope } from "./saveRequestPreviewEnvelope";
import { createNonExecutableSaveRequestCommand } from "./nonExecutableSaveRequestCommand";

export interface SaveRequestRiskReviewItem {
  id: string;
  label: string;
  blocked: true;
  notes: readonly string[];
}

export interface SaveRequestRiskReview {
  localOnly: true;
  dryRunOnly: true;
  riskCount: number;
  allRealBehaviorBlocked: boolean;
  items: readonly SaveRequestRiskReviewItem[];
}

export function buildSaveRequestRiskReview(): SaveRequestRiskReview {
  const envelope = buildSaveRequestPreviewEnvelope();
  const command = createNonExecutableSaveRequestCommand();

  const items: SaveRequestRiskReviewItem[] = [
    {
      id: "command-execution",
      label: "Command execution",
      blocked: true,
      notes: [command.reason],
    },
    {
      id: "firebase-write",
      label: "Firebase write",
      blocked: true,
      notes: [`Target collection is preview-only: ${envelope.targetCollectionPreview}`],
    },
    {
      id: "assignments",
      label: "Assignment creation",
      blocked: true,
      notes: ["No assignment draft or employee assignment may be created."],
    },
    {
      id: "publish",
      label: "Publish execution",
      blocked: true,
      notes: ["Publish remains blocked."],
    },
  ];

  return {
    localOnly: true,
    dryRunOnly: true,
    riskCount: items.length,
    allRealBehaviorBlocked: items.every((item) => item.blocked),
    items,
  };
}
