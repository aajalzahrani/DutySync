export interface SchedulingDraftReviewScreenContractInput {
  isOwner: boolean;
  draftId?: string;
  runId?: string;
  dateRange?: { startDate: string; endDate: string };
  coverageRequirementCount: number;
  assignmentCount: number;
  missingCoverageCount: number;
  conflictCount: number;
  warningCount: number;
  workloadEmployeeCount: number;
  ramadanWarningCount: number;
  employeeExceptionCount: number;
  blockedAssignmentCount: number;
  auditPreviewAvailable: boolean;
  rollbackReady: boolean;
  saveGateCanSaveDraft: boolean;
}

export interface SchedulingDraftReviewScreenSection {
  id: string;
  title: string;
  value: string;
  severity: 'success' | 'warning' | 'blocking' | 'info';
}

export interface SchedulingDraftReviewScreenContract {
  ownerOnly: true;
  readOnlyByDefault: true;
  canPublish: false;
  canSaveDraft: boolean;
  statusLabel: string;
  blockers: readonly string[];
  sections: readonly SchedulingDraftReviewScreenSection[];
}

function severityForCount(count: number, blocking = false): SchedulingDraftReviewScreenSection['severity'] {
  if (count <= 0) return 'success';
  return blocking ? 'blocking' : 'warning';
}

export function buildSchedulingDraftReviewScreenContract(
  input: SchedulingDraftReviewScreenContractInput,
): SchedulingDraftReviewScreenContract {
  const blockers: string[] = [];

  if (!input.isOwner) blockers.push('Owner role is required to review scheduling drafts.');
  if (!input.draftId) blockers.push('Selected draft id is required.');
  if (!input.runId) blockers.push('Scheduling run id is required.');
  if (!input.dateRange?.startDate || !input.dateRange?.endDate) blockers.push('Draft date range is required.');
  if (!input.auditPreviewAvailable) blockers.push('Audit preview is required.');
  if (!input.rollbackReady) blockers.push('Rollback readiness is required.');

  return {
    ownerOnly: true,
    readOnlyByDefault: true,
    canPublish: false,
    canSaveDraft: input.saveGateCanSaveDraft && blockers.length === 0,
    statusLabel: blockers.length > 0 ? 'Draft review blocked' : 'Draft review ready',
    blockers,
    sections: [
      { id: 'coverage', title: 'Coverage requirements', value: String(input.coverageRequirementCount), severity: input.coverageRequirementCount > 0 ? 'info' : 'blocking' },
      { id: 'assignments', title: 'Assigned employees', value: String(input.assignmentCount), severity: input.assignmentCount > 0 ? 'success' : 'warning' },
      { id: 'missingCoverage', title: 'Missing coverage', value: String(input.missingCoverageCount), severity: severityForCount(input.missingCoverageCount, true) },
      { id: 'conflicts', title: 'Conflicts', value: String(input.conflictCount), severity: severityForCount(input.conflictCount, true) },
      { id: 'warnings', title: 'Warnings', value: String(input.warningCount), severity: severityForCount(input.warningCount) },
      { id: 'workload', title: 'Workload employees', value: String(input.workloadEmployeeCount), severity: input.workloadEmployeeCount > 0 ? 'info' : 'warning' },
      { id: 'ramadan', title: 'Ramadan warnings', value: String(input.ramadanWarningCount), severity: severityForCount(input.ramadanWarningCount, true) },
      { id: 'exceptions', title: 'Employee exceptions', value: String(input.employeeExceptionCount), severity: severityForCount(input.employeeExceptionCount) },
      { id: 'blockedAssignments', title: 'Blocked assignments', value: String(input.blockedAssignmentCount), severity: severityForCount(input.blockedAssignmentCount, true) },
      { id: 'audit', title: 'Audit preview', value: input.auditPreviewAvailable ? 'Available' : 'Missing', severity: input.auditPreviewAvailable ? 'success' : 'blocking' },
      { id: 'rollback', title: 'Rollback readiness', value: input.rollbackReady ? 'Ready' : 'Missing', severity: input.rollbackReady ? 'success' : 'blocking' },
    ],
  };
}
