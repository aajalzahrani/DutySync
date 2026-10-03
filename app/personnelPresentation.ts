const REVIEW_REASON_COPY: Record<string, string> = {
  expiry_not_detected: 'Expiry date could not be confirmed automatically.',
  expiry_ambiguous: 'The expiry date needs to be confirmed before approval.',
  employee_identity_ambiguous: 'The employee identity needs to be confirmed.',
  employee_id_missing: 'An employee reference was not found on the document.',
  employee_name_approximate_only: 'The employee name appears to match, but additional confirmation is needed.',
  credential_type_ambiguous: 'The certificate type needs to be confirmed.',
  issuer_unconfirmed: 'The issuing organization needs to be confirmed.',
  duplicate_possible: 'This document may have been submitted before.',
  official_source_unavailable: 'The official verification service is temporarily unavailable.',
  official_source_requires_manual_confirmation: 'The official verification result needs manual confirmation.',
  conflicting_dates: 'The certificate contains dates that need to be confirmed.',
  document_unreadable: 'Some certificate details could not be read clearly. Review the document or request a clearer copy.',
  ocr_low_confidence: 'Some certificate details could not be read clearly. Review the document or request a clearer copy.',
  unsupported_document_structure: 'The certificate layout needs manual review before approval.',
};

const AUDIT_ACTION_COPY: Record<string, string> = {
  booking_date_submitted: 'Booking date submitted',
  personnel_booking_reconciled_for_review: 'Existing booking added for review',
  booking_evidence_submitted: 'Booking evidence submitted',
  credential_replacement_submitted: 'Certificate replacement submitted',
  credential_update_submitted_on_behalf: 'Certificate update submitted on behalf of employee',
  personnel_submission_cancelled: 'Submission cancelled',
  personnel_storage_cleanup_retry_failed: 'Document cleanup still pending',
  personnel_storage_cleanup_completed: 'Document cleanup completed',
  personnel_submission_verification_rechecked: 'Verification refreshed',
  personnel_submission_changes_requested: 'New document requested',
  personnel_submission_auto_rejected: 'Submission rejected automatically',
  personnel_submission_rejected: 'Submission rejected',
  personnel_submission_auto_approved: 'Submission approved automatically',
  personnel_submission_approved: 'Submission approved',
  personnel_submission_acknowledged: 'Record acknowledged',
  personnel_submission_filed: 'Record filed',
  personnel_document_shared: 'Document shared',
  verification_source_updated: 'Official verification settings updated',
  requirement_updated: 'Requirement updated',
  requirement_created: 'Requirement created',
  requirement_added: 'Requirement added',
  settings_updated: 'Personnel settings updated',
  employee_requirement_added: 'Requirement assigned',
  employee_requirement_removed: 'Requirement removed',
  requirement_assigned: 'Requirement assigned',
  requirement_removed: 'Requirement removed',
};


const AUDIT_TONE_COPY: Record<string, 'ok' | 'bad' | 'warn' | 'info' | 'neutral'> = {
  personnel_submission_auto_approved: 'ok',
  personnel_submission_approved: 'ok',
  personnel_submission_acknowledged: 'info',
  personnel_submission_filed: 'ok',
  personnel_document_shared: 'info',
  personnel_storage_cleanup_completed: 'ok',
  personnel_submission_auto_rejected: 'bad',
  personnel_submission_rejected: 'bad',
  personnel_submission_changes_requested: 'warn',
  personnel_storage_cleanup_retry_failed: 'warn',
  credential_replacement_submitted: 'info',
  credential_update_submitted_on_behalf: 'info',
  booking_evidence_submitted: 'info',
  booking_date_submitted: 'info',
  personnel_booking_reconciled_for_review: 'warn',
  personnel_submission_verification_rechecked: 'info',
  personnel_submission_cancelled: 'neutral',
};

const DOCUMENT_TYPE_COPY: Record<string, string> = {
  pdf: 'PDF only',
  image_or_pdf: 'Photo or PDF',
  date_only: 'Date only',
  none: 'No document',
};

const BOOKING_POLICY_COPY: Record<string, string> = {
  bookable: 'Booking available',
  not_bookable: 'Booking unavailable',
  unconfigured: 'Not configured',
};

const BLOCKING_BEHAVIOR_COPY: Record<string, string> = {
  blocking: 'Blocks related requests',
  non_blocking: 'Does not block related requests',
  inherit: 'Use Personnel policy',
};

const TECHNICAL_MESSAGE_PATTERN = /(?:firebase|cloud\s*run|firestore|pdf\.?js|native_pdf_text|ocr(?:_|\s)*(?:mode|text|confidence)?|sha(?:-|_)?256|stack\s*trace|exception|documentprocessing|extractionmethod|reviewreasoncodes|reviewreasondetails|precheck|\bhttps-error\b|\binternal\b\s*(?:error|exception))/i;

function clean(value: unknown) {
  return String(value ?? '').trim();
}

function normalizedKey(value: unknown) {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function errorSignal(error: any) {
  return `${clean(error?.code)} ${clean(error?.message)}`.toLowerCase();
}

export function personnelErrorMessage(error: any, fallback: string) {
  const signal = errorSignal(error);
  if (signal.includes('permission-denied') || signal.includes('permission denied')) return 'You do not have access to complete this action.';
  if (signal.includes('unauthenticated') || signal.includes('not authenticated')) return 'Please sign in again to continue.';
  if (signal.includes('deadline-exceeded') || signal.includes('unavailable') || signal.includes('network') || signal.includes('timeout')) return 'This service is temporarily unavailable. Please try again.';
  if (signal.includes('resource-exhausted') || signal.includes('too many requests')) return 'This action is temporarily busy. Please try again in a moment.';
  if (signal.includes('already-exists') || signal.includes('already exists')) return 'This item already exists.';
  return fallback;
}

export function personnelUploadErrorMessage(error: any, fallback: string) {
  const message = clean(error?.message);
  const lower = message.toLowerCase();
  if (lower.includes('5 mb') && lower.includes('smaller')) return 'The selected file must be 5 MB or smaller.';
  if (lower.includes('pdf documents only') || lower.includes('accepts pdf')) return 'This requirement accepts PDF documents only.';
  if (lower.includes('only pdf') && (lower.includes('jpg') || lower.includes('png'))) return 'Only PDF, JPG, JPEG, or PNG files are accepted.';
  if (lower.includes('select a certificate document')) return 'Select a certificate document before submitting.';
  return personnelErrorMessage(error, fallback);
}

export function personnelReviewReasonMessage(code: unknown) {
  return REVIEW_REASON_COPY[normalizedKey(code)] || 'Some certificate details need to be confirmed before approval.';
}

export function personnelReviewFindings(codes: unknown) {
  const source = Array.isArray(codes) ? codes : [];
  const unique = Array.from(new Set(source.map(normalizedKey).filter(Boolean)));
  return unique.map((code) => ({ code, message: personnelReviewReasonMessage(code) }));
}

export function personnelReviewerFeedbackMessage(reviewReason: unknown, status: unknown) {
  const value = clean(reviewReason).replace(/\s+/g, ' ').slice(0, 500);
  if (value && !TECHNICAL_MESSAGE_PATTERN.test(value)) return value;
  return normalizedKey(status) === 'changes_requested'
    ? 'Please upload a new document for review.'
    : 'You can submit another document when this requirement is eligible.';
}

export function personnelAuditActionLabel(action: unknown) {
  const key = normalizedKey(action);
  return AUDIT_ACTION_COPY[key] || 'Personnel record updated';
}

export function personnelDocumentTypeLabel(value: unknown) {
  const key = normalizedKey(value);
  return DOCUMENT_TYPE_COPY[key] || 'Document';
}

export function personnelBookingPolicyLabel(value: unknown) {
  const key = normalizedKey(value);
  return BOOKING_POLICY_COPY[key] || 'Not configured';
}

export function personnelBlockingBehaviorLabel(value: unknown) {
  const key = normalizedKey(value);
  return BLOCKING_BEHAVIOR_COPY[key] || 'Use Personnel policy';
}

export function personnelExpirySourceNote(value: unknown) {
  const key = normalizedKey(value);
  if (key === 'derived_issue_plus_one_year') return 'Calculated from issue date';
  if (key === 'printed' || key === 'document') return 'From document';
  if (key === 'official' || key === 'official_sha') return 'Official expiry';
  if (key === 'reviewer_confirmed') return 'Confirmed during review';
  return '';
}

export function generatedPersonnelRequirementKey(displayName: unknown) {
  return normalizedKey(displayName).slice(0, 90);
}

export function personnelAuditTone(action: unknown) {
  return AUDIT_TONE_COPY[normalizedKey(action)] || 'neutral';
}

export function personnelAuditActorLabel(actor: any, action: unknown) {
  const displayName = clean(actor?.displayName).replace(/\s+/g, ' ').slice(0, 180);
  const employeeId = clean(actor?.employeeId).toLowerCase();
  const key = normalizedKey(action);
  if (displayName && !TECHNICAL_MESSAGE_PATTERN.test(displayName) && !/^system(?::|$)/i.test(displayName)) return displayName;
  if (employeeId === 'system' || employeeId.startsWith('system:') || key.includes('_auto_')) return 'DutySync';
  return 'Personnel team';
}

export function personnelAuditRequirementLabel(requirementName: unknown, requirementKey: unknown) {
  const explicit = clean(requirementName).replace(/\s+/g, ' ').slice(0, 140);
  if (explicit && !TECHNICAL_MESSAGE_PATTERN.test(explicit)) return explicit;
  const key = normalizedKey(requirementKey);
  if (!key) return 'Personnel File';
  return key
    .split('_')
    .filter(Boolean)
    .map((part) => part.length <= 4 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
