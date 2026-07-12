import type { SchedulingIssue, SchedulingReport } from './schedulingBusinessTypes';

export type SchedulingIssueGroupKey =
  | 'workBlocks'
  | 'offBlocks'
  | 'transitions'
  | 'availability'
  | 'restrictions'
  | 'coverageShortage'
  | 'coverageMaximum'
  | 'hours'
  | 'weekends'
  | 'identity'
  | 'codeContinuity'
  | 'other';

export type SchedulingIssueGroup = {
  key: SchedulingIssueGroupKey;
  title: string;
  explanation: string;
  actionLabel: string;
  severity: SchedulingIssue['severity'];
  count: number;
  issues: SchedulingIssue[];
};

const GROUP_META: Record<SchedulingIssueGroupKey, Omit<SchedulingIssueGroup, 'severity' | 'count' | 'issues'>> = {
  workBlocks: {
    key: 'workBlocks',
    title: 'Work blocks need attention',
    explanation: 'One or more employees have a work run outside the configured 2-4 shift rule.',
    actionLabel: 'Review employees',
  },
  offBlocks: {
    key: 'offBlocks',
    title: 'Off blocks need attention',
    explanation: 'One or more employees do not have the required consecutive Off days between work blocks.',
    actionLabel: 'Review employees',
  },
  transitions: {
    key: 'transitions',
    title: 'Day and Night transition rest',
    explanation: 'A shift-mode change does not have the required transition rest.',
    actionLabel: 'Review transitions',
  },
  availability: {
    key: 'availability',
    title: 'Employee availability conflicts',
    explanation: 'Assignments conflict with employment dates, leave, participation, or another availability source.',
    actionLabel: 'Review conflicts',
  },
  restrictions: {
    key: 'restrictions',
    title: 'Restrictions block assignments',
    explanation: 'Employee, code, Unit, qualification, gender, or plan restrictions need review.',
    actionLabel: 'Review restrictions',
  },
  coverageShortage: {
    key: 'coverageShortage',
    title: 'Minimum coverage gaps',
    explanation: 'Some Unit and shift requirements remain below the configured minimum.',
    actionLabel: 'Review gaps',
  },
  coverageMaximum: {
    key: 'coverageMaximum',
    title: 'Coverage above maximum',
    explanation: 'Some Unit and shift assignments exceed the configured desired maximum.',
    actionLabel: 'Review excess coverage',
  },
  hours: {
    key: 'hours',
    title: 'Employee target-hour differences',
    explanation: 'Some employees could not receive all expected safe shifts or remain above or below target.',
    actionLabel: 'Review employees',
  },
  weekends: {
    key: 'weekends',
    title: 'Weekend fairness review',
    explanation: 'Some employees are below the configured weekend-Off target.',
    actionLabel: 'Review weekends',
  },
  identity: {
    key: 'identity',
    title: 'Employee or assignment identity',
    explanation: 'An assignment is duplicated, ambiguous, or not linked to one valid current employee.',
    actionLabel: 'Review identity',
  },
  codeContinuity: {
    key: 'codeContinuity',
    title: 'Code continuity review',
    explanation: 'A work block changes codes in a way that needs operational review.',
    actionLabel: 'Review codes',
  },
  other: {
    key: 'other',
    title: 'Other scheduling reviews',
    explanation: 'Additional scheduling items require attention.',
    actionLabel: 'Review details',
  },
};

const SEVERITY_ORDER: Record<SchedulingIssue['severity'], number> = {
  blocker: 3,
  warning: 2,
  information: 1,
};

export function schedulingIssueGroupKey(issue: Pick<SchedulingIssue, 'issueId'>): SchedulingIssueGroupKey {
  const id = issue.issueId;
  if (id.startsWith('work-block:')) return 'workBlocks';
  if (id.startsWith('off-block:')) return 'offBlocks';
  if (id.startsWith('transition:') || id.startsWith('mode:')) return 'transitions';
  if (id.startsWith('availability:') || id.startsWith('leave:') || id.startsWith('plan:') || id.startsWith('period-participation:') || id.startsWith('employment-window:')) return 'availability';
  if (id.startsWith('exception:') || id.startsWith('exception-data:') || id.startsWith('cross-eligibility:')) return 'restrictions';
  if (id.startsWith('coverage:')) return 'coverageShortage';
  if (id.startsWith('over:')) return 'coverageMaximum';
  if (id.startsWith('generator:') || id.startsWith('hours:') || id.startsWith('target:')) return 'hours';
  if (id.startsWith('weekend:')) return 'weekends';
  if (id.startsWith('identity:') || id.startsWith('duplicate:')) return 'identity';
  if (id.startsWith('code-middle:') || id.startsWith('catalog-assignment:')) return 'codeContinuity';
  return 'other';
}

export function groupSchedulingIssues(issues: SchedulingIssue[]): SchedulingIssueGroup[] {
  const grouped = new Map<SchedulingIssueGroupKey, SchedulingIssue[]>();
  issues.forEach((issue) => {
    const key = schedulingIssueGroupKey(issue);
    grouped.set(key, [...(grouped.get(key) || []), issue]);
  });
  return [...grouped.entries()]
    .map(([key, values]) => {
      const severity = values.reduce<SchedulingIssue['severity']>((current, item) => SEVERITY_ORDER[item.severity] > SEVERITY_ORDER[current] ? item.severity : current, 'information');
      return { ...GROUP_META[key], severity, count: values.length, issues: values };
    })
    .sort((left, right) => SEVERITY_ORDER[right.severity] - SEVERITY_ORDER[left.severity] || right.count - left.count || left.title.localeCompare(right.title));
}

export type CrossCoverageLoadReview = {
  excessive: boolean;
  assignmentRatio: number;
  employeeRatio: number;
  crossAssignments: number;
  workforceEmployees: number;
  message: string | null;
};

export function reviewCrossCoverageLoad(report: SchedulingReport): CrossCoverageLoadReview {
  const crossAssignments = report.crossCoverage.ccToGcAssignments + report.crossCoverage.gcToCcAssignments;
  const workforceEmployees = report.workforce.cc + report.workforce.gc;
  const assignmentRatio = crossAssignments / Math.max(1, report.assignmentsGenerated);
  const employeeRatio = report.crossCoverage.employeesUsed / Math.max(1, workforceEmployees);
  const excessive = crossAssignments >= 10 && (assignmentRatio >= 0.15 || employeeRatio >= 0.25);
  return {
    excessive,
    assignmentRatio,
    employeeRatio,
    crossAssignments,
    workforceEmployees,
    message: excessive
      ? `${crossAssignments} shifts use Cross Coverage (${Math.round(assignmentRatio * 100)}% of assignments) across ${report.crossCoverage.employeesUsed} employees (${Math.round(employeeRatio * 100)}% of the workforce). Review workforce profiles and coverage settings before approval.`
      : null,
  };
}
