export type SchedulingPreferenceStrength =
  | "required"
  | "preferred"
  | "neutral"
  | "avoid";

export type SchedulingPreferenceShiftName =
  | "Day"
  | "Night"
  | "Admin"
  | "Mixed";

export type SchedulingPreferenceReligionGroup =
  | "Muslim"
  | "Non-Muslim"
  | "Unknown";

export type SchedulingPreferenceDayOfWeek =
  | "Sunday"
  | "Monday"
  | "Tuesday"
  | "Wednesday"
  | "Thursday"
  | "Friday"
  | "Saturday";

export type SchedulingPreferenceTimeBlock =
  | "morning"
  | "afternoon"
  | "evening"
  | "night"
  | "full_day";

export type SchedulingPreferenceReviewStatus =
  | "not_started"
  | "needs_review"
  | "reviewed"
  | "approved";

export type SchedulingPreferenceSource =
  | "default"
  | "staff_directory"
  | "owner_input"
  | "employee_request"
  | "future_import";

export interface SchedulingShiftPreference {
  shiftName: SchedulingPreferenceShiftName;
  strength: SchedulingPreferenceStrength;
  reason?: string;
}

export interface SchedulingDayPreference {
  dayOfWeek: SchedulingPreferenceDayOfWeek;
  strength: SchedulingPreferenceStrength;
  timeBlock: SchedulingPreferenceTimeBlock;
  reason?: string;
}

export interface SchedulingWorkloadPreference {
  minShiftsPerPeriod?: number;
  maxShiftsPerPeriod?: number;
  targetHoursPerPeriod?: number;
  maxConsecutiveShifts?: number;
  minRestDaysAfterBlock?: number;
  preferConsecutiveBlocks?: boolean;
  avoidSingleShiftBlocks?: boolean;
}

export interface SchedulingWeekendPreference {
  prefersWeekends?: boolean;
  avoidWeekends?: boolean;
  maxWeekendsPerPeriod?: number;
  fairnessWeight?: number;
}

export interface SchedulingRamadanPreference {
  religionGroup: SchedulingPreferenceReligionGroup;
  requiresRamadanReview: boolean;
  preferReducedNightLoad?: boolean;
  preferIftarWindowProtection?: boolean;
  notes?: string;
}

export interface EmployeeSchedulingPreferences {
  employeeId: string;
  employeeIdNormalized?: string;
  source: SchedulingPreferenceSource;
  reviewStatus: SchedulingPreferenceReviewStatus;
  shiftPreferences: SchedulingShiftPreference[];
  dayPreferences: SchedulingDayPreference[];
  workloadPreference: SchedulingWorkloadPreference;
  weekendPreference: SchedulingWeekendPreference;
  ramadanPreference: SchedulingRamadanPreference;
  notes?: string;
  updatedAtIso?: string;
}

export interface SchedulingPreferenceValidationIssue {
  field: string;
  severity: "error" | "warning";
  message: string;
}

export interface SchedulingPreferenceValidationResult {
  valid: boolean;
  issues: SchedulingPreferenceValidationIssue[];
}
