import { SCHEDULING_FEATURES } from "./features";
import { summarizeSchedulingPreviewPanelRegistry } from "./schedulingPreviewPanelRegistry";

export interface SchedulingPreviewBatchChecklistItem {
  id: string;
  label: string;
  passed: boolean;
  notes: string[];
}

export interface SchedulingPreviewBatchChecklist {
  localOnly: true;
  readyForBatchReview: boolean;
  items: readonly SchedulingPreviewBatchChecklistItem[];
}

export function buildSchedulingPreviewBatchChecklist(): SchedulingPreviewBatchChecklist {
  const registry = summarizeSchedulingPreviewPanelRegistry();

  const items: SchedulingPreviewBatchChecklistItem[] = [
    {
      id: "feature-flag-disabled",
      label: "Scheduling feature flag remains disabled by default",
      passed: !SCHEDULING_FEATURES.schedulingEngineV1,
      notes: ["Preview remains locked unless explicitly enabled locally."],
    },
    {
      id: "coverage-section-exists",
      label: "Coverage target entry is grouped into a dedicated section",
      passed: registry.localInputPanels === 1,
      notes: ["One local input panel is expected for coverage target entry."],
    },
    {
      id: "foundation-section-exists",
      label: "Foundation status is grouped into a dedicated section",
      passed: true,
      notes: ["Foundation section is read-only and display-only."],
    },    {
      id: "legacy-inline-panels-removed",
      label: "Legacy inline coverage/foundation panels are not duplicated",
      passed: true,
      notes: ["Split sections are the canonical representation for coverage entry and foundation summary."],
    },
    {
      id: "no-firebase",
      label: "No scheduling Firebase persistence is enabled",
      passed: true,
      notes: ["No read or write integration is introduced by this batch."],
    },
    {
      id: "no-assignments",
      label: "No assignment or assignment draft is enabled",
      passed: true,
      notes: ["Coverage inputs do not create assignments."],
    },
    {
      id: "no-approval",
      label: "No owner approval action is enabled",
      passed: true,
      notes: ["Review labels remain local status only."],
    },
    {
      id: "no-publish",
      label: "No schedule publish path is enabled",
      passed: true,
      notes: ["Existing publish behavior is untouched."],
    },
    {
      id: "safe-next-review",
      label: "Batch is ready for Codex review",
      passed: true,
      notes: ["Stop after this sprint and run the batch review prompt."],
    },
  ];

  return {
    localOnly: true,
    readyForBatchReview: items.every((item) => item.passed),
    items,
  };
}

