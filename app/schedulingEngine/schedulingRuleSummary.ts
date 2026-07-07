import type { SchedulingRuleCategory, SchedulingRuleSet, SchedulingRuleSeverity } from "./schedulingRules";
import { validateSchedulingRuleSet } from "./schedulingRuleValidation";

export interface SchedulingRuleSummary {
  ruleSetId: string;
  label: string;
  enabled: boolean;
  localOnly: boolean;
  totalRules: number;
  enabledRules: number;
  hardRules: number;
  softRules: number;
  advisoryRules: number;
  categories: Record<SchedulingRuleCategory, number>;
  warnings: number;
  errors: number;
}

const CATEGORY_ORDER: SchedulingRuleCategory[] = [
  "coverage",
  "rest",
  "consecutive_shifts",
  "weekend_fairness",
  "night_fairness",
  "ramadan",
  "admin",
  "preference",
];

function blankCategories(): Record<SchedulingRuleCategory, number> {
  return CATEGORY_ORDER.reduce((acc, category) => {
    acc[category] = 0;
    return acc;
  }, {} as Record<SchedulingRuleCategory, number>);
}

function countSeverity(ruleSet: SchedulingRuleSet, severity: SchedulingRuleSeverity): number {
  return ruleSet.rules.filter((rule) => rule.severity === severity).length;
}

export function buildSchedulingRuleSummary(ruleSet: SchedulingRuleSet): SchedulingRuleSummary {
  const validation = validateSchedulingRuleSet(ruleSet);
  const categories = blankCategories();

  ruleSet.rules.forEach((rule) => {
    categories[rule.category] += 1;
  });

  return {
    ruleSetId: ruleSet.id,
    label: ruleSet.label,
    enabled: ruleSet.enabled,
    localOnly: ruleSet.localOnly,
    totalRules: ruleSet.rules.length,
    enabledRules: ruleSet.rules.filter((rule) => rule.enabled).length,
    hardRules: countSeverity(ruleSet, "hard"),
    softRules: countSeverity(ruleSet, "soft"),
    advisoryRules: countSeverity(ruleSet, "advisory"),
    categories,
    warnings: validation.issues.filter((issue) => issue.severity === "warning").length,
    errors: validation.issues.filter((issue) => issue.severity === "error").length,
  };
}

export function formatSchedulingRuleSummary(summary: SchedulingRuleSummary): string {
  return [
    `Rule set: ${summary.label}`,
    `Local only: ${summary.localOnly ? "yes" : "no"}`,
    `Total rules: ${summary.totalRules}`,
    `Enabled rules: ${summary.enabledRules}`,
    `Hard rules: ${summary.hardRules}`,
    `Soft rules: ${summary.softRules}`,
    `Advisory rules: ${summary.advisoryRules}`,
    `Warnings: ${summary.warnings}`,
    `Errors: ${summary.errors}`,
  ].join("\n");
}
