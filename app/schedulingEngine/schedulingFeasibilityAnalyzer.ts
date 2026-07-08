import { summarizeSchedulingDemandPlan } from "./schedulingDemandTypes";
import { validateSchedulingDemandPlan } from "./schedulingDemandValidator";
import type {
  SchedulingAnalyzerIssue,
  SchedulingFeasibilityAnalyzerInput,
  SchedulingFeasibilityAnalyzerResult,
} from "./schedulingAnalyzerTypes";

function issue(
  severity: SchedulingAnalyzerIssue["severity"],
  source: SchedulingAnalyzerIssue["source"],
  message: string,
  requirementId?: string,
): SchedulingAnalyzerIssue {
  return { severity, source, message, requirementId };
}

export function analyzeSchedulingFeasibility(
  input: SchedulingFeasibilityAnalyzerInput,
): SchedulingFeasibilityAnalyzerResult {
  const demandSummary = summarizeSchedulingDemandPlan(input.demandPlan);
  const demandValidation = validateSchedulingDemandPlan(input.demandPlan);
  const issues: SchedulingAnalyzerIssue[] = [];

  for (const demandIssue of demandValidation.issues) {
    issues.push(
      issue(demandIssue.severity, "demand", demandIssue.message, demandIssue.requirementId),
    );
  }

  if (!input.availabilityReadiness.canProceedToDemand) {
    issues.push(issue("blocking", "availability", "Availability readiness does not allow Demand to proceed."));
  }

  if (input.availabilityReadiness.blockedEmployees > 0) {
    issues.push(
      issue(
        "warning",
        "availability",
        `${input.availabilityReadiness.blockedEmployees} employee(s) have blocking availability during the range.`,
      ),
    );
  }

  for (const warning of input.exceptionReadiness.readinessWarnings) {
    issues.push(issue("warning", "exceptions", warning));
  }

  if (input.exceptionReadiness.blockingRules > 0) {
    issues.push(
      issue(
        "info",
        "exceptions",
        `${input.exceptionReadiness.blockingRules} enabled blocking exception rule(s) will be enforced during candidate review.`,
      ),
    );
  }

  if (!input.periodReadiness.canProceedToDemand) {
    issues.push(issue("blocking", "period_overrides", "Period override readiness blocks Demand due to review requirements."));
  }

  for (const warning of input.periodReadiness.warnings) {
    issues.push(issue("warning", "period_overrides", warning));
  }

  if (demandSummary.totalRequiredCount === 0) {
    issues.push(issue("warning", "demand", "Demand has zero total required coverage."));
  }

  const blockingIssues = issues.filter((item) => item.severity === "blocking");
  const warningIssues = issues.filter((item) => item.severity === "warning");
  const infoIssues = issues.filter((item) => item.severity === "info");

  return {
    canGenerateDraft: blockingIssues.length === 0,
    issues,
    blockingIssues,
    warningIssues,
    infoIssues,
    demandSummary,
    demandValidation,
  };
}
