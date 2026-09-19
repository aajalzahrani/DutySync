export type SwapReviewPresentation = {
  code: string;
  title: string;
  detail: string;
  tone: 'warning' | 'danger' | 'info';
};

const PRESENTATIONS: Record<string, Omit<SwapReviewPresentation, 'code'>> = {
  personnel_file_blocked: {
    title: 'Personnel File action required',
    detail: 'Expired or missing required Personnel File items must be resolved before this swap can be approved.',
    tone: 'danger',
  },
  work_rest_pattern_invalid: {
    title: 'Work/rest pattern needs review',
    detail: 'DutySync detected a work/rest pattern that requires Operation review before approval.',
    tone: 'warning',
  },
  minimum_lead_time_not_met: {
    title: 'Inside the 12-hour cutoff',
    detail: 'The request is too close to the earliest shift for Auto Approval and requires Operation review.',
    tone: 'warning',
  },
  schedule_changed_after_request: {
    title: 'Schedule changed',
    detail: 'A schedule changed after this request was created. DutySync will revalidate it before any approval is applied.',
    tone: 'warning',
  },
  smart_candidate_not_verified: {
    title: 'Smart Match changed',
    detail: 'The selected Smart Match could not be re-verified and requires Operation review.',
    tone: 'warning',
  },
  smart_swap_not_verified: {
    title: 'Smart Swap verification required',
    detail: 'DutySync could not verify this request as a server-validated Smart Swap.',
    tone: 'warning',
  },
  not_server_validated_smart_swap: {
    title: 'Manual review required',
    detail: 'This request was sent to Operation for review.',
    tone: 'warning',
  },
  manual_swap_requires_operation: {
    title: 'Manual Swap',
    detail: 'Manual Swap requests require Operation approval.',
    tone: 'info',
  },
  auto_approval_disabled: {
    title: 'Auto Approval is off',
    detail: 'This request requires Operation approval because Auto Approval is currently disabled.',
    tone: 'info',
  },
  coverage_documents_missing: {
    title: 'Schedule coverage needs synchronization',
    detail: 'DutySync requires current coverage data before this swap can be approved.',
    tone: 'warning',
  },
  availability_context_missing: {
    title: 'Smart Shifter data needs synchronization',
    detail: 'DutySync requires current availability data before this swap can be approved.',
    tone: 'warning',
  },
  unsupported_shift_code: {
    title: 'Shift requires Operation review',
    detail: 'One of the selected shift codes is not eligible for automatic approval.',
    tone: 'warning',
  },
  supervisor_shift_ineligible: {
    title: 'Supervisor coverage needs review',
    detail: 'Supervisor-shift eligibility must be satisfied before this swap can be approved.',
    tone: 'danger',
  },
  requester_inactive: {
    title: 'Requester account is not active',
    detail: 'The requester account must be active before this swap can proceed.',
    tone: 'danger',
  },
  receiver_inactive: {
    title: 'Receiving employee account is not active',
    detail: 'The receiving employee account must be active before this swap can proceed.',
    tone: 'danger',
  },
};

function cleanCode(value: any) {
  return String(value || '').trim();
}

export function swapReviewReasonCode(swap: any): string {
  const evaluation = swap?.autoApprovalEvaluation || {};
  const hardReasons = Array.isArray(swap?.operationReviewHardReasons)
    ? swap.operationReviewHardReasons
    : Array.isArray(evaluation?.hardReasons)
      ? evaluation.hardReasons
      : [];
  const reasons = Array.isArray(swap?.operationReviewReasons)
    ? swap.operationReviewReasons
    : Array.isArray(evaluation?.reasons)
      ? evaluation.reasons
      : [];

  return cleanCode(hardReasons[0])
    || cleanCode(reasons[0])
    || cleanCode(swap?.operationReviewReason)
    || cleanCode(evaluation?.operationReviewReason)
    || cleanCode(swap?.autoApprovalReason)
    || cleanCode(evaluation?.autoApprovalReason)
    || (String(swap?.requestMode || '').toLowerCase() === 'manual' ? 'manual_swap_requires_operation' : '');
}

export function swapReviewPresentation(swapOrReason: any): SwapReviewPresentation | null {
  const code = typeof swapOrReason === 'string'
    ? cleanCode(swapOrReason)
    : swapReviewReasonCode(swapOrReason);
  if (!code) return null;
  const presentation = PRESENTATIONS[code];
  if (presentation) return { code, ...presentation };
  return {
    code,
    title: 'Manual review required',
    detail: 'DutySync sent this request to Operation for review before any schedule change is applied.',
    tone: 'warning',
  };
}

export function swapTimelineNoteLabel(note: any): string {
  const clean = cleanCode(note);
  if (!clean) return '';
  const presentation = PRESENTATIONS[clean];
  return presentation ? presentation.detail : clean;
}
