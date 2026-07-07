import type {
  EmployeeSchedulingPreferences,
  SchedulingPreferenceReligionGroup,
  SchedulingPreferenceReviewStatus,
  SchedulingPreferenceSource,
} from "./schedulingPreferences";

export const DEFAULT_SCHEDULING_PREFERENCE_SOURCE: SchedulingPreferenceSource = "default";
export const DEFAULT_SCHEDULING_PREFERENCE_REVIEW_STATUS: SchedulingPreferenceReviewStatus = "needs_review";

export const DEFAULT_MAX_CONSECUTIVE_SHIFTS = 4;
export const DEFAULT_MIN_REST_DAYS_AFTER_BLOCK = 2;
export const DEFAULT_WEEKEND_FAIRNESS_WEIGHT = 1;
export const DEFAULT_MAX_WEEKENDS_PER_PERIOD = 2;

export function createDefaultRamadanPreference(
  religionGroup: SchedulingPreferenceReligionGroup = "Unknown",
): EmployeeSchedulingPreferences["ramadanPreference"] {
  return {
    religionGroup,
    requiresRamadanReview: religionGroup !== "Non-Muslim",
    preferReducedNightLoad: religionGroup === "Muslim",
    preferIftarWindowProtection: religionGroup === "Muslim",
  };
}

export function createDefaultEmployeeSchedulingPreferences(input: {
  employeeId: string;
  employeeIdNormalized?: string;
  religionGroup?: SchedulingPreferenceReligionGroup;
  source?: SchedulingPreferenceSource;
  reviewStatus?: SchedulingPreferenceReviewStatus;
}): EmployeeSchedulingPreferences {
  return {
    employeeId: String(input.employeeId || ""),
    employeeIdNormalized: input.employeeIdNormalized,
    source: input.source || DEFAULT_SCHEDULING_PREFERENCE_SOURCE,
    reviewStatus: input.reviewStatus || DEFAULT_SCHEDULING_PREFERENCE_REVIEW_STATUS,
    shiftPreferences: [
      { shiftName: "Day", strength: "neutral" },
      { shiftName: "Night", strength: "neutral" },
      { shiftName: "Admin", strength: "neutral" },
      { shiftName: "Mixed", strength: "neutral" },
    ],
    dayPreferences: [],
    workloadPreference: {
      maxConsecutiveShifts: DEFAULT_MAX_CONSECUTIVE_SHIFTS,
      minRestDaysAfterBlock: DEFAULT_MIN_REST_DAYS_AFTER_BLOCK,
      preferConsecutiveBlocks: true,
      avoidSingleShiftBlocks: true,
    },
    weekendPreference: {
      prefersWeekends: false,
      avoidWeekends: false,
      maxWeekendsPerPeriod: DEFAULT_MAX_WEEKENDS_PER_PERIOD,
      fairnessWeight: DEFAULT_WEEKEND_FAIRNESS_WEIGHT,
    },
    ramadanPreference: createDefaultRamadanPreference(input.religionGroup || "Unknown"),
    notes: "Default local scheduling preference shell. Not connected to Firebase.",
  };
}
