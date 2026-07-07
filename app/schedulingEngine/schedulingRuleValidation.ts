import type {
  SchedulingRule,
  SchedulingRuleCategory,
  SchedulingRuleSet,
  SchedulingRuleSeverity,
} from "./schedulingRules";

export interface SchedulingRuleValidationIssue {
  field: string;
  severity: "error" | "warning";
  message: string;
}

export interface SchedulingRuleValidationResult {
  valid: boolean;
  issues: SchedulingRuleValidationIssue[];
}

const RULE_CATEGORIES: readonly SchedulingRuleCategory[] = [
  "coverage",
  "rest",
  "consecutive_shifts",
  "weekend_fairness",
  "night_fairness",
  "ramadan",
  "admin",
  "preference",
];

const RULE_SEVERITIES: readonly SchedulingRuleSeverity[] = ["hard", "soft", "advisory"];

function addIssue(
  issues: SchedulingRuleValidationIssue[],
  field: string,
  severity: SchedulingRuleValidationIssue["severity"],
  message: string,
): void {
  issues.push({ field, severity, message });
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validateRule(rule: SchedulingRule, index: number, issues: SchedulingRuleValidationIssue[]): void {
  if (!rule.id || typeof rule.id !== "string") {
    addIssue(issues, `rules.${index}.id`, "error", "Rule ID is required.");
  }

  if (!RULE_CATEGORIES.includes(rule.category)) {
    addIssue(issues, `rules.${index}.category`, "error", "Invalid rule category.");
  }

  if (!RULE_SEVERITIES.includes(rule.severity)) {
    addIssue(issues, `rules.${index}.severity`, "error", "Invalid rule severity.");
  }

  if (typeof rule.enabled !== "boolean") {
    addIssue(issues, `rules.${index}.enabled`, "error", "Rule enabled must be boolean.");
  }

  if (!rule.description || typeof rule.description !== "string") {
    addIssue(issues, `rules.${index}.description`, "warning", "Rule should include a description.");
  }

  if (rule.category === "coverage") {
    if (rule.allowUnassignedCoverage !== false) {
      addIssue(issues, `rules.${index}.allowUnassignedCoverage`, "error", "Unassigned coverage must not be allowed.");
    }

    if (rule.enabled) {
      if (rule.minDayCoverage === undefined && rule.minNightCoverage === undefined && rule.minAdminCoverage === undefined) {
        addIssue(issues, `rules.${index}`, "warning", "Coverage rule is enabled without coverage targets.");
      }
    }
  }

  if (rule.category === "rest") {
    if (!isNonNegativeNumber(rule.minRestDaysAfterDayBlock)) {
      addIssue(issues, `rules.${index}.minRestDaysAfterDayBlock`, "error", "Day rest must be zero or greater.");
    }

    if (!isNonNegativeNumber(rule.minRestDaysAfterNightBlock)) {
      addIssue(issues, `rules.${index}.minRestDaysAfterNightBlock`, "error", "Night rest must be zero or greater.");
    }

    if (!isNonNegativeNumber(rule.minRestDaysAfterMixedBlock)) {
      addIssue(issues, `rules.${index}.minRestDaysAfterMixedBlock`, "error", "Mixed rest must be zero or greater.");
    }
  }

  if (rule.category === "consecutive_shifts") {
    if (!isPositiveInteger(rule.maxConsecutiveDayShifts)) {
      addIssue(issues, `rules.${index}.maxConsecutiveDayShifts`, "error", "Day consecutive limit must be at least 1.");
    }

    if (!isPositiveInteger(rule.maxConsecutiveNightShifts)) {
      addIssue(issues, `rules.${index}.maxConsecutiveNightShifts`, "error", "Night consecutive limit must be at least 1.");
    }

    if (!isPositiveInteger(rule.maxConsecutiveMixedShifts)) {
      addIssue(issues, `rules.${index}.maxConsecutiveMixedShifts`, "error", "Mixed consecutive limit must be at least 1.");
    }
  }

  if (rule.category === "weekend_fairness") {
    if (!isNonNegativeNumber(rule.maxWeekendsPerPeriod)) {
      addIssue(issues, `rules.${index}.maxWeekendsPerPeriod`, "error", "Weekend limit must be zero or greater.");
    }

    if (!isNonNegativeNumber(rule.fairnessWeight)) {
      addIssue(issues, `rules.${index}.fairnessWeight`, "error", "Weekend fairness weight must be zero or greater.");
    }
  }

  if (rule.category === "night_fairness") {
    if (rule.maxNightShiftsPerPeriod !== undefined && !isNonNegativeNumber(rule.maxNightShiftsPerPeriod)) {
      addIssue(issues, `rules.${index}.maxNightShiftsPerPeriod`, "error", "Night shift limit must be zero or greater.");
    }

    if (!isNonNegativeNumber(rule.fairnessWeight)) {
      addIssue(issues, `rules.${index}.fairnessWeight`, "error", "Night fairness weight must be zero or greater.");
    }
  }

  if (rule.category === "ramadan") {
    const allowed = ["Muslim", "Non-Muslim", "Unknown"];
    if (!Array.isArray(rule.appliesTo) || rule.appliesTo.some((item) => !allowed.includes(item))) {
      addIssue(issues, `rules.${index}.appliesTo`, "error", "Ramadan appliesTo must use Muslim, Non-Muslim, or Unknown.");
    }
  }

  if (rule.category === "admin") {
    if (rule.adminShiftName !== "Admin") {
      addIssue(issues, `rules.${index}.adminShiftName`, "error", "Admin rule must use Admin shift name.");
    }

    if (rule.allowNightCoverage !== false || rule.allowBedsideCoverage !== false) {
      addIssue(issues, `rules.${index}`, "error", "Admin rule must not allow night or bedside coverage by default.");
    }

    if (!isNonNegativeNumber(rule.defaultTargetHoursPerPeriod)) {
      addIssue(issues, `rules.${index}.defaultTargetHoursPerPeriod`, "error", "Admin target hours must be zero or greater.");
    }
  }

  if (rule.category === "preference") {
    if (!isNonNegativeNumber(rule.preferenceWeight)) {
      addIssue(issues, `rules.${index}.preferenceWeight`, "error", "Preference weight must be zero or greater.");
    }
  }
}

export function validateSchedulingRuleSet(ruleSet: SchedulingRuleSet): SchedulingRuleValidationResult {
  const issues: SchedulingRuleValidationIssue[] = [];

  if (!ruleSet.id || typeof ruleSet.id !== "string") {
    addIssue(issues, "id", "error", "Rule set ID is required.");
  }

  if (ruleSet.version !== 1) {
    addIssue(issues, "version", "error", "Only rule set version 1 is supported.");
  }

  if (ruleSet.localOnly !== true) {
    addIssue(issues, "localOnly", "error", "Scheduling rule set must remain local-only in this sprint.");
  }

  if (!Array.isArray(ruleSet.rules)) {
    addIssue(issues, "rules", "error", "Rules must be an array.");
  } else {
    const seen = new Set<string>();
    ruleSet.rules.forEach((rule, index) => {
      if (seen.has(rule.id)) {
        addIssue(issues, `rules.${index}.id`, "error", "Duplicate rule ID.");
      }
      seen.add(rule.id);
      validateRule(rule, index, issues);
    });
  }

  return {
    valid: issues.every((issue) => issue.severity !== "error"),
    issues,
  };
}

export function assertValidSchedulingRuleSet(ruleSet: SchedulingRuleSet): void {
  const result = validateSchedulingRuleSet(ruleSet);
  if (!result.valid) {
    throw new Error(
      `Invalid scheduling rule set: ${result.issues
        .filter((issue) => issue.severity === "error")
        .map((issue) => `${issue.field}: ${issue.message}`)
        .join("; ")}`,
    );
  }
}
