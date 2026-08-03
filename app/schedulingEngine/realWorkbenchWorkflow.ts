import Ionicons from '@expo/vector-icons/Ionicons';

export type RealWorkbenchStatus = 'Ready' | 'Needs Review' | 'Blocked' | 'Not Started' | 'Advanced';
export type RealWorkbenchAccess = 'enabled' | 'readinessOnly' | 'locked';

export type RealWorkbenchCardKey =
  | 'settings'
  | 'employeeProfiles'
  | 'availability'
  | 'exceptions'
  | 'demand'
  | 'periodOverrides'
  | 'analyzer'
  | 'draftScheduler'
  | 'reviewDraft'
  | 'publish'
  | 'activeSchedule'
  | 'rollback';

export type RealWorkbenchRelatedAction = {
  key: RealWorkbenchCardKey;
  label: string;
};

export type RealWorkbenchCard = {
  key: RealWorkbenchCardKey;
  title: string;
  subtitle: string;
  status: RealWorkbenchStatus;
  access: RealWorkbenchAccess;
  icon: keyof typeof Ionicons.glyphMap;
  stepNumber?: number;
  actionLabel: 'Start' | 'Open' | 'Continue' | 'Review' | 'Fix Issues' | 'Advanced';
  isMainFlow: boolean;
  helperText?: string;
  relatedActions?: RealWorkbenchRelatedAction[];
};

export type EmployeeProfileReadinessItem = {
  key: string;
  title: string;
  status: 'Required' | 'Review' | 'Future';
  description: string;
};

export const REAL_WORKBENCH_CARDS: RealWorkbenchCard[] = [
  {
    key: 'employeeProfiles',
    stepNumber: 1,
    title: 'Prepare Staff',
    subtitle: 'Sync staff, fix missing team or religion details, and mark profiles ready.',
    status: 'Needs Review',
    access: 'enabled',
    icon: 'people-outline',
    actionLabel: 'Fix Issues',
    isMainFlow: true,
    helperText: 'Complete this first to unlock accurate readiness.',
  },
  {
    key: 'settings',
    stepNumber: 2,
    title: 'Rules & Requirements',
    subtitle: 'Create or update scheduling codes, groups, working areas, and default rules.',
    status: 'Needs Review',
    access: 'enabled',
    icon: 'settings-outline',
    actionLabel: 'Review',
    isMainFlow: true,
  },
  {
    key: 'demand',
    stepNumber: 3,
    title: 'Plan Demand',
    subtitle: 'Define coverage needs for the schedule period before the feasibility report.',
    status: 'Not Started',
    access: 'enabled',
    icon: 'bar-chart-outline',
    actionLabel: 'Open',
    isMainFlow: true,
  },
  {
    key: 'availability',
    stepNumber: 4,
    title: 'Availability & Exceptions',
    subtitle: 'Link leave, unavailable dates, employee exceptions, code exceptions, and period rules.',
    status: 'Not Started',
    access: 'enabled',
    icon: 'shield-checkmark-outline',
    actionLabel: 'Open',
    isMainFlow: true,
    relatedActions: [
      { key: 'exceptions', label: 'Exceptions' },
      { key: 'periodOverrides', label: 'Period Rules' },
    ],
  },
  {
    key: 'analyzer',
    stepNumber: 5,
    title: 'Capacity & Feasibility Report',
    subtitle: 'Review shortages, surplus, unavailable staff, missing data, and coverage risks.',
    status: 'Blocked',
    access: 'enabled',
    icon: 'analytics-outline',
    actionLabel: 'Review',
    isMainFlow: true,
  },
  {
    key: 'draftScheduler',
    stepNumber: 6,
    title: 'Generate Draft Schedule',
    subtitle: 'Create a draft schedule from ready staff, demand, availability, and rules.',
    status: 'Blocked',
    access: 'enabled',
    icon: 'calendar-outline',
    actionLabel: 'Continue',
    isMainFlow: true,
  },
  {
    key: 'reviewDraft',
    stepNumber: 7,
    title: 'Review Draft Schedule',
    subtitle: 'Review coverage, conflicts, and manual adjustments before saving.',
    status: 'Blocked',
    access: 'enabled',
    icon: 'clipboard-outline',
    actionLabel: 'Review',
    isMainFlow: true,
  },
  {
    key: 'publish',
    stepNumber: 8,
    title: 'Publish Schedule',
    subtitle: 'Final Owner approval and schedule version activation.',
    status: 'Blocked',
    access: 'enabled',
    icon: 'cloud-upload-outline',
    actionLabel: 'Review',
    isMainFlow: true,
  },
  {
    key: 'rollback',
    stepNumber: 9,
    title: 'Rollback Schedule',
    subtitle: 'Restore a previous active schedule version only when needed.',
    status: 'Advanced',
    access: 'enabled',
    icon: 'return-up-back-outline',
    actionLabel: 'Advanced',
    isMainFlow: true,
    helperText: 'Safety action. Use only after a published schedule needs recovery.',
  },
];

export const ADVANCED_WORKBENCH_CARDS: RealWorkbenchCard[] = [
  {
    key: 'activeSchedule',
    title: 'Active Schedule Lookup',
    subtitle: 'View the active versioned schedule for a published period.',
    status: 'Advanced',
    access: 'enabled',
    icon: 'eye-outline',
    actionLabel: 'Advanced',
    isMainFlow: false,
  },
];

const AUXILIARY_WORKBENCH_ROUTE_CARDS: RealWorkbenchCard[] = [
  {
    key: 'exceptions',
    title: 'Exceptions',
    subtitle: 'Code exceptions and employee exceptions in one controlled area.',
    status: 'Not Started',
    access: 'enabled',
    icon: 'shield-checkmark-outline',
    actionLabel: 'Open',
    isMainFlow: false,
  },
  {
    key: 'periodOverrides',
    title: 'Period Rules',
    subtitle: 'Ramadan, Eid, low census, and custom period rule overrides.',
    status: 'Not Started',
    access: 'enabled',
    icon: 'calendar-number-outline',
    actionLabel: 'Open',
    isMainFlow: false,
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
    title: 'Assigned team decision',
    status: 'Required',
    description: 'Assigned team belongs to the Scheduling Profile, not Department, Section, or Working Areas.',
  },
  {
    key: 'roleScheduleType',
    title: 'Role and schedule type',
    status: 'Required',
    description: 'Each confirmed profile needs a scheduling role and schedule type before demand matching.',
  },
  {
    key: 'religionGroup',
    title: 'Religion review',
    status: 'Review',
    description: 'Allowed values are Muslim, Non-Muslim, or Unknown. Unknown stays visible for Ramadan review.',
  },
  {
    key: 'workingAreas',
    title: 'Working Areas as suggestions',
    status: 'Review',
    description: 'Working Areas can suggest teams or coverage areas, but they do not auto-decide assignments.',
  },
  {
    key: 'confirmation',
    title: 'Owner confirmation',
    status: 'Future',
    description: 'The final confirmed profile store will be enabled in a later persistence sprint with write guards.',
  },
];

export function getWorkbenchCardByKey(key: RealWorkbenchCardKey) {
  return [...REAL_WORKBENCH_CARDS, ...ADVANCED_WORKBENCH_CARDS, ...AUXILIARY_WORKBENCH_ROUTE_CARDS].find(
    (card) => card.key === key,
  );
}

export function isWorkbenchCardOpen(card: RealWorkbenchCard) {
  return card.access === 'enabled' || card.access === 'readinessOnly';
}

export function getMainWorkbenchSteps() {
  return REAL_WORKBENCH_CARDS.filter((card) => card.isMainFlow).sort(
    (a, b) => (a.stepNumber ?? 999) - (b.stepNumber ?? 999),
  );
}

export function getAdvancedWorkbenchCards() {
  return ADVANCED_WORKBENCH_CARDS;
}

export function getWorkbenchProgressSummary() {
  const steps = getMainWorkbenchSteps();
  const readyCount = steps.filter((step) => step.status === 'Ready').length;

  return {
    readyCount,
    totalCount: steps.length,
    label: readyCount > 0 ? `${readyCount} of ${steps.length} steps ready` : 'Step 1 of 9',
    helper:
      readyCount > 0
        ? 'Continue from the first step that still needs attention.'
        : 'Complete Prepare Staff first to unlock accurate readiness.',
  };
}

export function getNextOwnerWorkbenchStep() {
  return (
    getMainWorkbenchSteps().find((step) => step.status === 'Needs Review' || step.status === 'Not Started') ??
    getMainWorkbenchSteps().find((step) => step.status === 'Blocked') ??
    getMainWorkbenchSteps()[0]
  );
}
