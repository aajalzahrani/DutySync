import { validateCoverageTargetEntryDraft } from "./coverageTargetEntryValidation";
import { summarizeCoverageTargetDraft, type CoverageTargetDraft } from "./coverageTargetDraftModel";

export type CoverageTargetValidationTone = "success" | "warning" | "blocked";

export interface CoverageTargetValidationUxMessage {
  id: string;
  tone: CoverageTargetValidationTone;
  title: string;
  body: string;
}

export interface CoverageTargetValidationUxModel {
  localOnly: true;
  validForLocalPreview: boolean;
  validForManualPlanning: false;
  validForFirebaseWrite: false;
  tone: CoverageTargetValidationTone;
  messages: readonly CoverageTargetValidationUxMessage[];
}

export function buildCoverageTargetValidationUxModel(
  draft: CoverageTargetDraft,
): CoverageTargetValidationUxModel {
  const validation = validateCoverageTargetEntryDraft(draft);
  const summary = summarizeCoverageTargetDraft(draft);

  const messages: CoverageTargetValidationUxMessage[] = [];

  if (summary.requiredStaffTotal + summary.optionalStaffTotal === 0) {
    messages.push({
      id: "empty-targets",
      tone: "warning",
      title: "No local targets entered",
      body: "Add local coverage targets or apply a preset before review.",
    });
  }

  validation.issues.forEach((issue, index) => {
    messages.push({
      id: `validation-${index}`,
      tone: issue.severity === "error" ? "blocked" : "warning",
      title: issue.severity === "error" ? "Validation blocked" : "Validation warning",
      body: issue.message,
    });
  });

  if (!messages.length) {
    messages.push({
      id: "local-preview-valid",
      tone: "success",
      title: "Valid for local preview",
      body: "This draft is valid for local preview only. It cannot be saved, approved, assigned, or published.",
    });
  }

  const hasBlocked = messages.some((message) => message.tone === "blocked");
  const hasWarning = messages.some((message) => message.tone === "warning");

  return {
    localOnly: true,
    validForLocalPreview: validation.validForLocalPreview,
    validForManualPlanning: false,
    validForFirebaseWrite: false,
    tone: hasBlocked ? "blocked" : hasWarning ? "warning" : "success",
    messages,
  };
}
