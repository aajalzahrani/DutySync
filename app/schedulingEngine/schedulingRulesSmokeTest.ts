import { createDefaultSchedulingRuleSet } from "./schedulingRuleDefaults";
import { evaluateSchedulingRuleReadiness } from "./schedulingRuleReadiness";
import { buildSchedulingRuleSummary, formatSchedulingRuleSummary } from "./schedulingRuleSummary";
import { assertValidSchedulingRuleSet, validateSchedulingRuleSet } from "./schedulingRuleValidation";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling rules smoke test failed: ${message}`);
  }
}

export function runSchedulingRulesSmokeTest(): void {
  const ruleSet = createDefaultSchedulingRuleSet();

  assert(ruleSet.localOnly, "Rule set should remain local-only.");
  assert(ruleSet.rules.length >= 8, "Default rule set should include core rule categories.");

  const validation = validateSchedulingRuleSet(ruleSet);
  assert(validation.valid, "Default rule set should validate.");
  assertValidSchedulingRuleSet(ruleSet);

  const summary = buildSchedulingRuleSummary(ruleSet);
  assert(summary.totalRules === ruleSet.rules.length, "Summary should count all rules.");
  assert(summary.hardRules >= 3, "Summary should include hard rules.");
  assert(summary.categories.ramadan === 1, "Summary should include Ramadan rule.");
  assert(summary.categories.preference === 1, "Summary should include preference rule.");

  const summaryText = formatSchedulingRuleSummary(summary);
  assert(summaryText.includes("Local only: yes"), "Formatted summary should show local-only status.");

  const readiness = evaluateSchedulingRuleReadiness(ruleSet);
  assert(readiness.readyForLocalPreview, "Default rules should be ready for local preview.");
  assert(!readiness.readyForFirebaseReadOnly, "Rules should not be ready for Firebase read-only in this sprint.");
  assert(!readiness.readyForScheduleGeneration, "Rules should not be ready for schedule generation in this sprint.");
}
