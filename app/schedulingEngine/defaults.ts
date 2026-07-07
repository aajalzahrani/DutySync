import type { OrganizationProfile, ScheduleHomeGroup } from "./types";

export const RCA_DEFAULT_ORGANIZATION_PROFILE: OrganizationProfile = {
  id: "rca-default",
  name: "RCA Default",
  periodWeeks: 6,
  weekStartsOn: "Sunday",
  weekendDays: ["Friday", "Saturday"],
  shiftLengths: {
    shift12: 12,
    shift9: 9,
    shift6: 6,
  },
  targets: {
    shift12TargetHoursPerPeriod: 276,
    admin9TargetHoursPerWeek: 45,
  },
  leavePolicy: {
    minimumWorkingDaysToDropWeek: 5,
    includeWeekendInLeaveBlock: true,
    dropWeekTargetWhenReached: true,
  },
  coursePolicy: {
    countByEmployeeScheduleType: true,
    dropWeekTargetIfFiveWorkingDays: true,
  },
};

export const DEFAULT_SHIFT_PATTERN = {
  preferredConsecutiveShifts: [2, 3],
  maxConsecutiveShifts: 4,
  minRestDaysAfterBlock: 2,
  avoidSingleShiftBlocks: true,
  weekendFairness: true,
} as const;

export const SCHEDULING_HOME_GROUPS: ScheduleHomeGroup[] = [
  "CC_SHIFTS",
  "GC_SHIFTS",
  "CC_SUPERVISORS",
  "GC_SUPERVISORS",
  "AMBULATORY",
  "RESPIRATORY_EDUCATION",
  "RESPIRATORY_ASSISTANT",
  "ADMIN",
];

export const SCHEDULING_COLLECTIONS = {
  profiles: "schedulingV1_profiles",
  groups: "schedulingV1_groups",
  codeRules: "schedulingV1_codeRules",
  assignments: "schedulingV1_assignments",
  drafts: "schedulingV1_drafts",
  summaries: "schedulingV1_summaries",
  courseRequests: "schedulingV1_courseRequests",
  periodOverrides: "schedulingV1_periodOverrides",
} as const;
