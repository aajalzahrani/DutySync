import type { SchedulingIssue } from './schedulingBusinessTypes';

export const SCHEDULE_GENERATION_SAFETY_ERROR = 'SCHEDULE_GENERATION_SAFETY_ERROR';

export class ScheduleGenerationSafetyError extends Error {
  readonly code = SCHEDULE_GENERATION_SAFETY_ERROR;
  readonly issues: SchedulingIssue[];

  constructor(issues: SchedulingIssue[]) {
    const blockerCount = issues.filter((item) => item.severity === 'blocker').length;
    super(`Generation stopped because ${blockerCount} hard scheduling rule${blockerCount === 1 ? '' : 's'} could not be satisfied safely.`);
    this.name = 'ScheduleGenerationSafetyError';
    this.issues = issues;
  }
}

export function assertGeneratedScheduleIsSafe(issues: SchedulingIssue[]): void {
  const blockers = issues.filter((item) => item.severity === 'blocker');
  if (blockers.length) throw new ScheduleGenerationSafetyError(blockers);
}

export function isScheduleGenerationSafetyError(error: unknown): error is ScheduleGenerationSafetyError {
  return Boolean(error)
    && typeof error === 'object'
    && (error as { code?: string }).code === SCHEDULE_GENERATION_SAFETY_ERROR
    && Array.isArray((error as { issues?: unknown }).issues);
}
