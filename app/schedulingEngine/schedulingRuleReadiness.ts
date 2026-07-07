import type { SchedulingRuleSet } from "./schedulingRules";
import { buildSchedulingRuleSummary } from "./schedulingRuleSummary";
import { validateSchedulingRuleSet } from "./schedulingRuleValidation";

export interface SchedulingRuleReadiness {
  readyForLocalPreview: boolean;
  readyForFirebaseReadOnly: false;
  readyForScheduleGeneration: false;
  blockers: string[];
  warnings: string[];
}

export function evaluateSchedulingRuleReadiness(ruleSet: SchedulingRuleSet): SchedulingRuleReadiness {
  const validation = validateSchedulingRuleSet(ruleSet);
  const summary = buildSchedulingRuleSummary(ruleSet);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!validation.valid) {
    blockers.push("Rule set has validation errors.");
  }

  if (!ruleSet.localOnly) {
    blockers.push("Rule set must remain local-only.");
  }

  if (summary.categories.coverage === 0) {
    warnings.push("Coverage rule category is missing.");
  }

  const enabledCoverage = ruleSet.rules.some((rule) => rule.category === "coverage" && rule.enabled);
  if (!enabledCoverage) {
    warnings.push("Coverage targets are not enabled yet. This is expected before owner approval.");
  }

  if (summary.categories.ramadan === 0) {
    warnings.push("Ramadan review rule is missing.");
  }

  return {
    readyForLocalPreview: blockers.length === 0,
    readyForFirebaseReadOnly: false,
    readyForScheduleGeneration: false,
    blockers,
    warnings,
  };
}
