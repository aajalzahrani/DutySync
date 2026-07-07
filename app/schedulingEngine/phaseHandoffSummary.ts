import { formatSchedulingMilestoneReport } from "./milestoneReport";
import { formatSchedulingQualityGateResult } from "./qualityGate";
import { formatSchedulingReleaseImpactAssessment } from "./releaseImpactAssessment";
import { formatHiddenRouteWiringPlan } from "./hiddenRouteWiringPlan";
import { formatSchedulingSafetyAuditManifest } from "./safetyAuditManifest";

export interface SchedulingPhaseHandoffSummary {
  title: string;
  readyForCodexReview: boolean;
  recommendedNextAction: string;
  text: string;
}

export function buildSchedulingPhaseHandoffSummary(): SchedulingPhaseHandoffSummary {
  const text = [
    "Scheduling Engine Phase Handoff",
    "",
    formatSchedulingMilestoneReport(),
    "",
    "Quality Gate",
    formatSchedulingQualityGateResult(),
    "",
    "Release Impact",
    formatSchedulingReleaseImpactAssessment(),
    "",
    "Hidden Route Plan",
    formatHiddenRouteWiringPlan(),
    "",
    "Safety Audit Manifest",
    formatSchedulingSafetyAuditManifest(),
  ].join("\n");

  return {
    title: "Scheduling Engine Phase Handoff",
    readyForCodexReview: true,
    recommendedNextAction: "Run Codex review before hidden route or Firebase read-only implementation.",
    text,
  };
}
