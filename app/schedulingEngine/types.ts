export type ReligionGroup = "Muslim" | "Non-Muslim" | "Unknown";

export type EmployeeMasterSource =
  | "staffDirectory"
  | "employees"
  | "Book1"
  | "manual"
  | "migration";

export type WeekDay =
  | "Sunday"
  | "Monday"
  | "Tuesday"
  | "Wednesday"
  | "Thursday"
  | "Friday"
  | "Saturday";

export type ScheduleType = "12H" | "9H" | "6H" | "mixed";

export type ShiftName = "Day" | "Night" | "Admin" | "Mixed";

export type ScheduleHomeGroup =
  | "CC_SHIFTS"
  | "GC_SHIFTS"
  | "CC_SUPERVISORS"
  | "GC_SUPERVISORS"
  | "AMBULATORY"
  | "RESPIRATORY_EDUCATION"
  | "RESPIRATORY_ASSISTANT"
  | "ADMIN";

export type SchedulingHomeGroupValue = ScheduleHomeGroup | "UNASSIGNED";
export type HomeScheduleArea = "CC" | "GC" | "None" | "Needs Review";
export type SchedulingCategory = "12-Hour Shift Staff" | "9-Hour Staff" | "Trainee / Student" | "Special Role" | "Not Scheduled" | "Needs Review";
export type CrossCoverageEligibility = "Yes" | "No" | "Needs Review";
export type SchedulingPeriodParticipationStatus = "Automatic" | "Included" | "Excluded";
export type SchedulingPeriodExclusionReason =
  | "External Plan"
  | "Training"
  | "Temporary Assignment"
  | "Not Yet Started"
  | "Leaving During Period"
  | "Operational Exclusion"
  | "Medical or Administrative Exclusion"
  | "Other";

export interface SchedulingPeriodParticipation {
  status: SchedulingPeriodParticipationStatus;
  reason: SchedulingPeriodExclusionReason | null;
  startDate: string | null;
  endDate: string | null;
  note: string | null;
}

export type ScheduleGroupType =
  | "admin"
  | "patient_coverage"
  | "internal_coverage"
  | "education"
  | "ambulatory"
  | "assistant";

export type EmployeeRole =
  | "Staff"
  | "Supervisor"
  | "SectionHead"
  | "Educator"
  | "Quality"
  | "Assistant"
  | "Ambulatory"
  | "Admin"
  | "AdminSupport"
  | "Operation"
  | "Unknown";

export type ReviewStatus = "auto_mapped" | "needs_review" | "confirmed";

export type EligibilityMode = "all_except" | "only";

export type CodeHoursRule =
  | "fixed"
  | "by_employee_schedule_type"
  | "by_group_subgroup"
  | "manual";

export type CodePhase = "planning" | "post_publish_only";

export type AssignmentMode =
  | "internal_requirement"
  | "bedside_coverage"
  | "cross_coverage"
  | "admin"
  | "leave"
  | "course"
  | "orientation"
  | "post_published_adjustment";

export interface OrganizationProfile {
  id: string;
  name: string;
  periodWeeks: number;
  weekStartsOn: WeekDay;
  weekendDays: WeekDay[];
  shiftLengths: {
    shift12: number;
    shift9: number;
    shift6: number;
  };
  targets: {
    shift12TargetHoursPerPeriod: number;
    admin9TargetHoursPerWeek: number;
  };
  leavePolicy: {
    minimumWorkingDaysToDropWeek: number;
    includeWeekendInLeaveBlock: boolean;
    dropWeekTargetWhenReached: boolean;
  };
  coursePolicy: {
    countByEmployeeScheduleType: boolean;
    dropWeekTargetIfFiveWorkingDays: boolean;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface EmployeeMasterSnapshot {
  employeeId: string;
  employeeIdNormalized?: string;

  fullNameEn?: string;
  fullNameAr?: string;
  displayName?: string;

  email?: string;
  mobile?: string;

  gender?: string;
  religionGroup: ReligionGroup;

  status: "active" | "inactive" | "unknown";

  department?: string;
  section?: string;
  position?: string;
  hrPosition?: string;
  rmsPosition?: string;
  scfhsClassification?: string;
  leadershipPosition?: string;

  workingAreasRaw?: string;
  canWorkGroupsSuggested?: ScheduleHomeGroup[];

  lineManagerName?: string;
  lineManagerEmployeeId?: string;
  secondLevelManagerName?: string;
  secondLevelManagerEmployeeId?: string;

  respiratoryHiringDate?: string;
  lastWorkingDate?: string | null;
  validFrom?: string;
  validTo?: string | null;

  source: EmployeeMasterSource;
  lastImportedAt?: string;
}

export interface EmployeeSchedulingProfile {
  employeeId: string;
  employeeIdNormalized?: string;

  /**
   * Staff Directory is the source of employee identity.
   * Home group is a scheduling decision and must be confirmed in this profile.
   * Department/section must not be used to infer homeGroup automatically.
   */
  homeGroup: SchedulingHomeGroupValue;
  homeScheduleArea?: HomeScheduleArea;
  schedulingCategory?: SchedulingCategory;
  crossCoverageEligible?: CrossCoverageEligibility;
  firstWorkingDateOverride?: string | null;
  periodParticipation?: SchedulingPeriodParticipation;
  canWorkGroupsSuggested: ScheduleHomeGroup[];

  role: EmployeeRole;
  scheduleType: ScheduleType;
  defaultShift: ShiftName | null;
  religionGroup?: ReligionGroup;
  religion?: ReligionGroup;
  sourceReligionGroup?: ReligionGroup;
  religionOverride?: {
    value: ReligionGroup;
    reason: string;
    updatedAt?: string | null;
    updatedBy?: string | null;
  } | null;

  quota: {
    targetMode: "default" | "custom";
    targetHoursOverride?: number | null;
    targetShiftsOverride?: number | null;
  };

  eligibility: {
    mode: EligibilityMode;
    excludedCodes: string[];
    includedOnlyCodes?: string[] | null;
    excludedGroups: ScheduleHomeGroup[];
    excludedShifts: ShiftName[];
    preferredCodes: string[];
    avoidCodes: string[];
  };

  deployment: {
    internalRequirementFirst: boolean;
    canDeployRemainingToBedside: boolean;
    canBedside: boolean;
    canCrossCover: boolean;
    targetBedsideGroups: ScheduleHomeGroup[];
    crossCoverPriority: number;
  };

  shiftPattern: {
    useGroupDefault: boolean;
    preferredConsecutiveShifts: number[];
    maxConsecutiveShifts: number;
    minRestDaysAfterBlock: number;
    avoidSingleShiftBlocks: boolean;
    weekendFairness: boolean;
  };

  overrides: {
    periodOverrides: string[];
    manualRestrictions: string[];
  };

  reviewStatus: ReviewStatus;

  createdFrom: EmployeeMasterSource;
  createdAt?: string;
  updatedAt?: string;
}

export interface ScheduleGroup {
  id: ScheduleHomeGroup;
  name: string;

  type: ScheduleGroupType;

  hasPatientCoverage: boolean;
  hasInternalCoverage: boolean;

  canReceiveBedside: boolean;
  canReceiveCrossCoverage: boolean;
  canDeployRemainingToBedside: boolean;

  defaultScheduleType: ScheduleType;
  defaultTargetHours?: number | null;

  allowedCodes: string[];
  targetBedsideGroups: ScheduleHomeGroup[];

  groupDefaultPattern: {
    preferredConsecutiveShifts: number[];
    maxConsecutiveShifts: number;
    minRestDaysAfterBlock: number;
    avoidSingleShiftBlocks: boolean;
    weekendFairness: boolean;
  };

  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CodeRule {
  id: string;
  codePattern: string;
  label: string;

  category:
    | "patient_shift"
    | "patient_shift_area"
    | "admin"
    | "supervisor"
    | "leave"
    | "course"
    | "orientation"
    | "assistant"
    | "marker"
    | "unknown";

  hoursRule: CodeHoursRule;
  fixedHours?: number | null;

  countsEmployeeHours: boolean;

  countsPatientCoverageRule:
    | "never"
    | "always"
    | "depends_on_assignment_mode_and_target";

  countsAreaCoverage: boolean;

  allowedGroups: ScheduleHomeGroup[];
  phase: CodePhase;

  notes?: string;
  active?: boolean;
}

export interface Assignment {
  id: string;
  periodId: string;
  employeeId: string;
  employeeIdNormalized?: string;
  date: string;

  homeGroup: SchedulingHomeGroupValue;
  sourceGroup?: SchedulingHomeGroupValue | null;
  targetGroup: ScheduleHomeGroup;
  subgroup?: string | null;

  code: string;
  assignmentMode: AssignmentMode;

  shift: "Day" | "Night" | "Admin" | null;
  hours: number;

  countsEmployeeHours: boolean;
  countsInternalCoverage: boolean;
  countsPatientCoverage: boolean;
  countsAreaCoverage: boolean;

  createdBy: "manual" | "import" | "auto_scheduler" | "system";
  locked: boolean;

  status: "draft" | "published" | "cancelled";

  createdAt?: string;
  updatedAt?: string;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeIdNormalized?: string;

  code: string;
  startDate: string;
  endDate: string;

  status: "pending" | "approved" | "rejected" | "cancelled";
  source: "booking" | "manual" | "import";

  blocksScheduling: boolean;
  dropWeekIfFiveWorkingDays: boolean;

  createdAt?: string;
  updatedAt?: string;
}

export interface CourseRequest {
  id: string;
  employeeId: string;
  employeeIdNormalized?: string;

  code: string;
  courseName?: string;

  startDate: string;
  endDate: string;

  status: "pending" | "approved" | "rejected" | "cancelled";

  hoursRule: CodeHoursRule;
  blocksScheduling: boolean;
  dropWeekIfFiveWorkingDays: boolean;

  createdAt?: string;
  updatedAt?: string;
}

export interface PeriodOverride {
  id: string;
  name: string;

  type: "ramadan" | "eid" | "low_census" | "custom";

  startDate: string;
  endDate: string;

  appliesToReligionGroups: ReligionGroup[];

  overrides: {
    targetHours?: Record<string, number>;
    shiftLengths?: Record<string, number>;
    coverageRequirements?: Record<string, unknown>;
    codeRules?: Record<string, unknown>;
    leaveRules?: Record<string, unknown>;
    courseRules?: Record<string, unknown>;
    restRules?: Record<string, unknown>;
    weekendRules?: Record<string, unknown>;
  };

  active: boolean;

  createdAt?: string;
  updatedAt?: string;
}

export type ScheduleWarningType =
  | "coverage_below_minimum"
  | "coverage_above_maximum"
  | "area_shortage"
  | "employee_under_target"
  | "employee_over_target"
  | "too_many_consecutive_shifts"
  | "insufficient_rest_after_block"
  | "single_shift_block"
  | "weekend_imbalance"
  | "critical_area_overload"
  | "excluded_area_assignment"
  | "cross_coverage_used"
  | "overtime_may_be_required"
  | "post_publish_to_added"
  | "unknown_religion_for_ramadan"
  | "home_group_unassigned"
  | "staff_directory_changed"
  | "needs_review";

export interface ScheduleWarning {
  id: string;
  type: ScheduleWarningType;
  severity: "info" | "warning" | "error";
  message: string;

  employeeId?: string;
  employeeIdNormalized?: string;
  periodId?: string;
  date?: string;
  code?: string;
  groupId?: ScheduleHomeGroup;

  createdAt?: string;
}
