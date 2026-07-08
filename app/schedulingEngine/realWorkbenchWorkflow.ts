import { Ionicons } from '@expo/vector-icons';

export type RealWorkbenchStatus = 'Setup Needed' | 'Needs Review' | 'Ready' | 'Planned' | 'Disabled' | 'Locked';
export type RealWorkbenchAccess = 'enabled' | 'readinessOnly' | 'disabled' | 'locked';

export type RealWorkbenchCard = {
  key:
    | 'settings'
    | 'employeeProfiles'
    | 'availability'
    | 'exceptions'
    | 'demand'
    | 'periodOverrides'
    | 'analyzer'
    | 'draftScheduler'
    | 'reviewDraft'
    | 'publish';
  title: string;
  subtitle: string;
  status: RealWorkbenchStatus;
  access: RealWorkbenchAccess;
  icon: keyof typeof Ionicons.glyphMap;
};

export type EmployeeProfileReadinessItem = {
  key: string;
  title: string;
  status: 'Required' | 'Review' | 'Future';
  description: string;
};

export const REAL_WORKBENCH_CARDS: RealWorkbenchCard[] = [
  {
    key: 'settings',
    title: 'Settings',
    subtitle: 'Organization profile, schedule groups, code dictionary, and coverage rules.',
    status: 'Setup Needed',
    access: 'readinessOnly',
    icon: 'settings-outline',
  },
  {
    key: 'employeeProfiles',
    title: 'Employee Profiles',
    subtitle: 'Owner review for home group, role, schedule type, religion group, and warnings.',
    status: 'Needs Review',
    access: 'enabled',
    icon: 'people-outline',
  },
  {
    key: 'availability',
    title: 'Booking / Availability',
    subtitle: 'Leaves, courses, manual unavailable periods, and scheduling blockers.',
    status: 'Planned',
    access: 'disabled',
    icon: 'ticket-outline',
  },
  {
    key: 'exceptions',
    title: 'Exceptions',
    subtitle: 'Code exceptions and employee exceptions in one controlled area.',
    status: 'Planned',
    access: 'disabled',
    icon: 'shield-checkmark-outline',
  },
  {
    key: 'demand',
    title: 'Demand',
    subtitle: 'Date, group, shift, code, minimum coverage, role, and gender requirements.',
    status: 'Planned',
    access: 'disabled',
    icon: 'bar-chart-outline',
  },
  {
    key: 'periodOverrides',
    title: 'Period Overrides',
    subtitle: 'Ramadan, Eid, low census, and custom period rule overrides.',
    status: 'Planned',
    access: 'disabled',
    icon: 'calendar-number-outline',
  },
  {
    key: 'analyzer',
    title: 'Analyzer',
    subtitle: 'Readiness checks before any draft schedule can be generated.',
    status: 'Disabled',
    access: 'disabled',
    icon: 'analytics-outline',
  },
  {
    key: 'draftScheduler',
    title: 'Draft Scheduler',
    subtitle: 'Future draft-only schedule generation. No production schedule replacement.',
    status: 'Disabled',
    access: 'disabled',
    icon: 'calendar-outline',
  },
  {
    key: 'reviewDraft',
    title: 'Review Draft',
    subtitle: 'Future owner review board for conflicts, gaps, hours, and warnings.',
    status: 'Disabled',
    access: 'disabled',
    icon: 'clipboard-outline',
  },
  {
    key: 'publish',
    title: 'Publish',
    subtitle: 'Locked until draft review, audit, rollback, and owner approval are complete.',
    status: 'Locked',
    access: 'locked',
    icon: 'cloud-upload-outline',
  },
];

export const EMPLOYEE_PROFILE_READINESS_ITEMS: EmployeeProfileReadinessItem[] = [
  {
    key: 'staffDirectory',
    title: 'Staff Directory source',
    status: 'Required',
    description: 'Employee ID remains a string and Staff Directory stays the source of employee identity.',
  },
  {
    key: 'homeGroup',
    title: 'Home Group decision',
    status: 'Required',
    description: 'Home Group belongs to Scheduling Profile, not Department, Section, or Working Areas.',
  },
  {
    key: 'roleScheduleType',
    title: 'Role and schedule type',
    status: 'Required',
    description: 'Each confirmed profile needs a scheduling role and schedule type before demand matching.',
  },
  {
    key: 'religionGroup',
    title: 'Religion group review',
    status: 'Review',
    description: 'Allowed values are Muslim, Non-Muslim, or Unknown. Unknown stays visible for Ramadan review.',
  },
  {
    key: 'workingAreas',
    title: 'Working Areas as suggestions',
    status: 'Review',
    description: 'Working Areas can suggest groups or coverage areas, but they do not auto-decide assignments.',
  },
  {
    key: 'confirmation',
    title: 'Owner confirmation',
    status: 'Future',
    description: 'The final confirmed profile store will be enabled in a later persistence sprint with write guards.',
  },
];

export function getWorkbenchCardByKey(key: RealWorkbenchCard['key']) {
  return REAL_WORKBENCH_CARDS.find((card) => card.key === key);
}

export function isWorkbenchCardOpen(card: RealWorkbenchCard) {
  return card.access === 'enabled' || card.access === 'readinessOnly';
}
