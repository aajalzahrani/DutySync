export type SchedulingRuleSeverity =
  | "hard"
  | "soft"
  | "advisory";

export type SchedulingRuleCategory =
  | "coverage"
  | "rest"
  | "consecutive_shifts"
  | "weekend_fairness"
  | "night_fairness"
  | "ramadan"
  | "admin"
  | "preference";

export type SchedulingRuleShiftName =
  | "Day"
  | "Night"
  | "Admin"
  | "Mixed";

export type SchedulingRuleReligionGroup =
  | "Muslim"
  | "Non-Muslim"
  | "Unknown";

export interface SchedulingRuleBase {
  id: string;
  category: SchedulingRuleCategory;
  severity: SchedulingRuleSeverity;
  enabled: boolean;
  description: string;
}

export interface SchedulingCoverageRule extends SchedulingRuleBase {
  category: "coverage";
  minDayCoverage?: number;
  minNightCoverage?: number;
  minAdminCoverage?: number;
  allowUnassignedCoverage: false;
}

export interface SchedulingRestRule extends SchedulingRuleBase {
  category: "rest";
  minRestDaysAfterDayBlock: number;
  minRestDaysAfterNightBlock: number;
  minRestDaysAfterMixedBlock: number;
}

export interface SchedulingConsecutiveShiftRule extends SchedulingRuleBase {
  category: "consecutive_shifts";
  maxConsecutiveDayShifts: number;
  maxConsecutiveNightShifts: number;
  maxConsecutiveMixedShifts: number;
  avoidSingleShiftBlocks: boolean;
  preferTwoToThreeShiftBlocks: boolean;
}

export interface SchedulingWeekendFairnessRule extends SchedulingRuleBase {
  category: "weekend_fairness";
  maxWeekendsPerPeriod: number;
  targetEvenDistribution: boolean;
  fairnessWeight: number;
}

export interface SchedulingNightFairnessRule extends SchedulingRuleBase {
  category: "night_fairness";
  maxNightShiftsPerPeriod?: number;
  targetEvenDistribution: boolean;
  avoidBackToBackNightBlocksWhenPossible: boolean;
  fairnessWeight: number;
}

export interface SchedulingRamadanRule extends SchedulingRuleBase {
  category: "ramadan";
  appliesTo: SchedulingRuleReligionGroup[];
  requiresManualReview: boolean;
  preferIftarWindowProtection: boolean;
  preferReducedNightLoad: boolean;
}

export interface SchedulingAdminRule extends SchedulingRuleBase {
  category: "admin";
  adminShiftName: "Admin";
  defaultTargetHoursPerPeriod: number;
  allowNightCoverage: false;
  allowBedsideCoverage: false;
}

export interface SchedulingPreferenceRule extends SchedulingRuleBase {
  category: "preference";
  respectRequiredPreferences: boolean;
  preferPreferredShifts: boolean;
  avoidAvoidedShifts: boolean;
  preferenceWeight: number;
}

export type SchedulingRule =
  | SchedulingCoverageRule
  | SchedulingRestRule
  | SchedulingConsecutiveShiftRule
  | SchedulingWeekendFairnessRule
  | SchedulingNightFairnessRule
  | SchedulingRamadanRule
  | SchedulingAdminRule
  | SchedulingPreferenceRule;

export interface SchedulingRuleSet {
  id: string;
  label: string;
  version: 1;
  enabled: boolean;
  localOnly: true;
  rules: SchedulingRule[];
  notes: string[];
}
