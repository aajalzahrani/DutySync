import type { SchedulingDemandPlan, SchedulingDemandRequirement } from "./schedulingDemandTypes";

export type SchedulingDemandValidationSeverity = "info" | "warning" | "blocking";

export interface SchedulingDemandValidationIssue {
  severity: SchedulingDemandValidationSeverity;
  requirementId?: string;
  message: string;
}

export interface SchedulingDemandValidationResult {
  issues: SchedulingDemandValidationIssue[];
  blockingIssues: SchedulingDemandValidationIssue[];
  warningIssues: SchedulingDemandValidationIssue[];
  canProceedToAnalyzer: boolean;
}

function validateRequirement(requirement: SchedulingDemandRequirement): SchedulingDemandValidationIssue[] {
  const issues: SchedulingDemandValidationIssue[] = [];

  if (!requirement.date) {
    issues.push({ severity: "blocking", requirementId: requirement.id, message: "Demand requirement is missing a date." });
  }

  if (!requirement.homeGroup) {
    issues.push({ severity: "blocking", requirementId: requirement.id, message: "Demand requirement is missing a home group." });
  }

  if (requirement.requiredCount < 0 || requirement.minimumCount < 0) {
    issues.push({ severity: "blocking", requirementId: requirement.id, message: "Demand counts cannot be negative." });
  }

  if (requirement.minimumCount > requirement.requiredCount) {
    issues.push({ severity: "blocking", requirementId: requirement.id, message: "Minimum count cannot exceed required count." });
  }

  if ((requirement.preferredCount ?? requirement.requiredCount) < requirement.requiredCount) {
    issues.push({ severity: "warning", requirementId: requirement.id, message: "Preferred count is below required count." });
  }

  if (!requirement.codeId && !requirement.areaId) {
    issues.push({ severity: "warning", requirementId: requirement.id, message: "Demand requirement has no code or area target." });
  }

  return issues;
}

export function validateSchedulingDemandPlan(plan: SchedulingDemandPlan): SchedulingDemandValidationResult {
  const issues: SchedulingDemandValidationIssue[] = [];

  if (!plan.id) {
    issues.push({ severity: "blocking", message: "Demand plan is missing an id." });
  }

  if (plan.startDate > plan.endDate) {
    issues.push({ severity: "blocking", message: "Demand plan startDate must be before or equal to endDate." });
  }

  if (plan.requirements.length === 0) {
    issues.push({ severity: "blocking", message: "Demand plan has no requirements." });
  }

  for (const requirement of plan.requirements) {
    issues.push(...validateRequirement(requirement));
  }

  const blockingIssues = issues.filter((issue) => issue.severity === "blocking");
  const warningIssues = issues.filter((issue) => issue.severity === "warning");

  return {
    issues,
    blockingIssues,
    warningIssues,
    canProceedToAnalyzer: blockingIssues.length === 0,
  };
}
