import type { SchedulingDraftGenerationResult } from "./schedulingCoreTypes";
import type { SchedulingFeasibilityReport } from "./schedulingFeasibilityReport";

export interface SchedulingOwnerActionSummary {
  canGenerateDraft: boolean;
  canSaveDraft: boolean;
  canPublish: boolean;
  blockers: string[];
  warnings: string[];
  nextAction: string;
}

export function buildSchedulingOwnerActionSummary(input: {
  feasibility: SchedulingFeasibilityReport;
  draft?: SchedulingDraftGenerationResult | null;
  draftSaved?: boolean;
}): SchedulingOwnerActionSummary {
  const blockers = [...input.feasibility.blockers];
  const warnings = [...input.feasibility.warnings];
  const draft = input.draft;

  if (draft?.violations.some((item) => item.type !== "missing_coverage")) {
    blockers.push("Draft has rule violations that must be fixed before saving.");
  }
  if (draft?.unfilledSlots.length) {
    warnings.push(`${draft.unfilledSlots.length} coverage need(s) remain unfilled.`);
  }

  const canGenerateDraft = input.feasibility.canGenerateDraft;
  const canSaveDraft = Boolean(draft && blockers.length === 0);
  const canPublish = Boolean(input.draftSaved && canSaveDraft);
  const nextAction = !canGenerateDraft
    ? "Fix blockers before generating a draft."
    : !draft
      ? "Generate Draft"
      : !canSaveDraft
        ? "Review Draft Issues"
        : !input.draftSaved
          ? "Save Draft"
          : "Publish Schedule";

  return { canGenerateDraft, canSaveDraft, canPublish, blockers, warnings, nextAction };
}
