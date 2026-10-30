/** Display-only Load Stats error translation. Never alters permissions, retries or save data. */
export type LoadStatsSaveFeedback = Readonly<{ title: string; message: string; category: string }>;

export function loadStatsSaveFeedback(error: unknown): LoadStatsSaveFeedback {
  const rawCode = error && typeof error === 'object' && 'code' in error
    ? String((error as { code?: unknown }).code || '') : '';
  const code = rawCode.replace(/^functions\//, '').trim().toLowerCase();
  if (code === 'permission-denied' || code === 'unauthenticated') {
    return { category: 'access', title: 'Save unavailable', message: 'Your access to save this shift could not be verified. Please contact your Line Manager.' };
  }
  if (code === 'aborted' || code === 'already-exists') {
    return { category: 'outdated', title: 'Shift updated', message: 'This shift changed since you opened it. Reopen it to review the latest values before saving.' };
  }
  if (code === 'invalid-argument') {
    return { category: 'input', title: 'Check shift details', message: 'Review the selected shift and entered values, then try again.' };
  }
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'network-request-failed') {
    return { category: 'connection', title: 'Connection issue', message: 'Could not reach the service. Check your connection and try again.' };
  }
  return { category: 'other', title: 'Could not save', message: 'Your progress was not saved. Please try again or contact support.' };
}
