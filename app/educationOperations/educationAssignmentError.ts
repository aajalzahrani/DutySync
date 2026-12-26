/** Safe, consistent error copy for Dashboard and Educator Hub. English UI only. */
export function educationAssignmentFailureMessage(error: unknown): string {
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const code = String(value.code || value.name || '');
  const details = value.details && typeof value.details === 'object'
    ? value.details as Record<string, unknown> : {};
  const reason = String(details.reasonCode || '');
  const reasonMessages: Record<string, string> = {
    NOT_IN_AUTHORITATIVE_DUTY: 'This employee appears in Dashboard coverage but is not in the verified trainer duty roster. Review the duty source before assigning.',
    IDENTITY_REQUIRED: 'The selected preceptor has no verified employee ID. Refresh the duty roster.',
    SHIFT_MISMATCH: 'This preceptor is not on the trainee’s verified shift. Refresh the matches.',
    OPERATIONAL_LOCK: 'An active operational Event prevents this preceptor assignment. Review the Event first.',
    AMBIGUOUS_IDENTITY: 'More than one conflicting duty row exists for this preceptor. Correct the duty record before assigning.',
    EVENT_COVERAGE_ACTIVE: 'An Event currently controls this trainee’s preceptor. Refresh or contact an authorized Educator.',
    EVENT_COVERAGE_CHANGED: 'Event coverage changed. Refresh matches before changing the preceptor.',
  };
  if (reasonMessages[reason]) return reasonMessages[reason];
  const codeMessages: Record<string, string> = {
    'view-as/read-only': 'Assignments are unavailable in View As.',
    'executive-showcase/production-blocked': 'Assignments are unavailable during Executive Showcase.',
    'trainer-assignment/revision-unverified': 'Refresh preceptor matches before assigning.',
    'trainer-assignment/readback-missing': 'The save could not be verified. Refresh before retrying.',
    'functions/aborted': 'The assignment or duty changed. Refresh matches before retrying.',
    'functions/not-found': 'This trainee is no longer in the verified duty roster.',
    'functions/permission-denied': 'You are not authorized to assign this preceptor.',
    'functions/unauthenticated': 'Sign in again to continue.',
    'functions/unavailable': 'Connection unavailable. Try again after refreshing.',
    'functions/deadline-exceeded': 'The request timed out. Refresh before retrying.',
    'functions/failed-precondition': 'The assignment is blocked by current duty or Event rules. Refresh to review.',
  };
  return codeMessages[code] || 'Could not verify this preceptor assignment. Refresh matches.';
}
