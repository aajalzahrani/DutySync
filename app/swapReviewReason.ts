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
    title: 'Inside the 1-hour cutoff',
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
  linked_schedule_conflict: {
    title: 'Linked schedule conflict',
    detail: 'The two linked exchanges no longer fit together safely. Review the selected shifts before approval.',
    tone: 'warning',
  },
  linked_participants_not_unique: {
    title: 'Linked participants need attention',
    detail: 'A Linked Swap must use two different receiving employees.',
    tone: 'warning',
  },
  linked_leg_invalid: {
    title: 'Linked selection changed',
    detail: 'One of the linked selections is no longer available in its current form.',
    tone: 'warning',
  },
  linked_receiver_inactive: {
    title: 'Participant is not currently eligible',
    detail: 'One participant is not currently eligible to complete this Linked Swap.',
    tone: 'danger',
  },
  linked_counterpart_assignment_missing: {
    title: 'Linked shift assignment changed',
    detail: 'One of the selected shift assignments changed and needs a final review.',
    tone: 'warning',
  },
  linked_receiver_already_working_requester_date: {
    title: 'Linked schedule overlap',
    detail: 'One participant is already working on a date used by this Linked Swap.',
    tone: 'warning',
  },
  linked_requester_already_working_target_date: {
    title: 'Linked schedule overlap',
    detail: 'The requester already has work on a date used by this Linked Swap.',
    tone: 'warning',
  },
  smart_shift_group_mismatch: {
    title: 'Smart Match changed',
    detail: 'One selected Smart Match no longer belongs to the compatible shift group.',
    tone: 'warning',
  },
  past_shift_date: {
    title: 'A selected shift is no longer available',
    detail: 'One of the selected shift dates can no longer be used for this request.',
    tone: 'warning',
  },
  requester_shift_missing: {
    title: 'Requester schedule changed',
    detail: 'The requester shift is no longer available on the selected date.',
    tone: 'warning',
  },
  receiver_shift_missing: {
    title: 'Receiving schedule changed',
    detail: 'A receiving shift is no longer available on the selected date.',
    tone: 'warning',
  },
  requester_shift_not_working: {
    title: 'Requester schedule changed',
    detail: 'The selected requester date no longer contains a working shift.',
    tone: 'warning',
  },
  receiver_shift_not_working: {
    title: 'Receiving schedule changed',
    detail: 'A selected receiving date no longer contains a working shift.',
    tone: 'warning',
  },
};

const OPERATION_REJECTION_SUGGESTIONS: Record<string, string> = {
  personnel_file_blocked: 'personnel_file',
  work_rest_pattern_invalid: 'work_rest',
  coverage_documents_missing: 'coverage',
  linked_schedule_conflict: 'schedule_conflict',
  linked_counterpart_assignment_missing: 'schedule_conflict',
  linked_receiver_already_working_requester_date: 'schedule_conflict',
  linked_requester_already_working_target_date: 'schedule_conflict',
  schedule_changed_after_request: 'schedule_conflict',
  smart_candidate_not_verified: 'schedule_conflict',
  smart_shift_group_mismatch: 'schedule_conflict',
  availability_context_missing: 'schedule_conflict',
  requester_shift_missing: 'schedule_conflict',
  receiver_shift_missing: 'schedule_conflict',
  requester_shift_not_working: 'schedule_conflict',
  receiver_shift_not_working: 'schedule_conflict',
  past_shift_date: 'schedule_conflict',
  requester_inactive: 'eligibility',
  receiver_inactive: 'eligibility',
  linked_receiver_inactive: 'eligibility',
  linked_participants_not_unique: 'eligibility',
  supervisor_shift_ineligible: 'eligibility',
  minimum_lead_time_not_met: 'timing',
  unsupported_shift_code: 'policy',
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
  if (presentation) return presentation.detail;
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(clean)) return 'This request needs a final review before it can continue.';
  return clean;
}

export function swapSuggestedOperationRejectionReasonCode(swapOrReason: any): string {
  const reviewCode = typeof swapOrReason === 'string'
    ? cleanCode(swapOrReason)
    : swapReviewReasonCode(swapOrReason);
  return OPERATION_REJECTION_SUGGESTIONS[reviewCode] || '';
}
