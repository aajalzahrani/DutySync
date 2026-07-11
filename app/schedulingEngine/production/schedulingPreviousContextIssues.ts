import type { IssueSeverity, PreviousScheduleContext } from './schedulingBusinessTypes';

export type PreviousContextIssue = {
  issueId: string;
  severity: IssueSeverity;
  issueType: 'not_connected' | 'ambiguous_identity' | 'day_night_conflict' | 'activity_review' | 'historical_identity';
  employeeId: string | null;
  currentWorkforceRelevant: boolean;
  blocksGeneration: boolean;
  requiresUserResolution: boolean;
  message: string;
  suggestedAction: string;
};

export function classifyPreviousContextIssues(context: PreviousScheduleContext, currentEmployeeIds: string[]): PreviousContextIssue[] {
  const current = new Set(currentEmployeeIds);
  const issues: PreviousContextIssue[] = [];
  if (context.source === 'none') issues.push({ issueId: 'previous:not-connected', severity: 'blocker', issueType: 'not_connected', employeeId: null, currentWorkforceRelevant: true, blocksGeneration: true, requiresUserResolution: true, message: 'Previous schedule context is not connected.', suggestedAction: 'Upload the previous schedule or use the active schedule.' });
  (context.ambiguousEmployeeIds || []).forEach((employeeId) => issues.push({ issueId: `previous:ambiguous:${employeeId}`, severity: 'blocker', issueType: 'ambiguous_identity', employeeId, currentWorkforceRelevant: true, blocksGeneration: true, requiresUserResolution: true, message: 'A previous roster identity can match more than one current employee.', suggestedAction: 'Correct the duplicate Directory identity before generation.' }));
  (context.conflicts || []).forEach((conflict) => {
    const relevant = current.has(conflict.employeeId);
    issues.push({ issueId: `previous:conflict:${conflict.employeeId}:${conflict.date}`, severity: relevant ? 'blocker' : 'information', issueType: 'day_night_conflict', employeeId: conflict.employeeId, currentWorkforceRelevant: relevant, blocksGeneration: relevant, requiresUserResolution: relevant, message: relevant ? 'A current employee has Day and Night work on the same previous date.' : 'A historical-only roster row has conflicting activity.', suggestedAction: relevant ? 'Correct or explicitly resolve the current employee conflict.' : 'No current-workforce action is required.' });
  });
  Object.values(context.employees).filter((employee) => employee.requiresManualReview).forEach((employee) => issues.push({ issueId: `previous:activity:${employee.employeeId}`, severity: 'warning', issueType: 'activity_review', employeeId: employee.employeeId, currentWorkforceRelevant: true, blocksGeneration: false, requiresUserResolution: true, message: 'The final previous activity has low-confidence Day or Night context.', suggestedAction: 'Choose Day, Night, or No usable previous context.' }));
  (context.unresolvedRecords || []).forEach((record) => issues.push({ issueId: `previous:historical:${record.sourceEmployeeId}`, severity: 'information', issueType: 'historical_identity', employeeId: null, currentWorkforceRelevant: false, blocksGeneration: false, requiresUserResolution: false, message: 'Historical roster identity not found in the current Employee Directory - excluded.', suggestedAction: 'No current-workforce action is required.' }));
  return issues;
}

export function previousContextBlocksGeneration(issues: PreviousContextIssue[]): boolean {
  return issues.some((issue) => issue.blocksGeneration && issue.severity === 'blocker');
}
