export type DataLoadErrorKind =
  | 'missing-index'
  | 'permission-denied'
  | 'unauthenticated'
  | 'network'
  | 'unknown';

function normalizedErrorText(error: unknown) {
  const value = error as any;
  return `${String(value?.code || '')} ${String(value?.message || '')}`.trim().toLowerCase();
}

export function classifyDataLoadError(error: unknown): DataLoadErrorKind {
  const text = normalizedErrorText(error);
  if (
    text.includes('failed-precondition')
    && (text.includes('index') || text.includes('create_composite'))
  ) return 'missing-index';
  if (text.includes('permission-denied') || text.includes('permission denied')) return 'permission-denied';
  if (
    text.includes('unauthenticated')
    || text.includes('auth-required')
    || text.includes('user-token-expired')
    || text.includes('invalid-user-token')
  ) return 'unauthenticated';
  if (
    text.includes('unavailable')
    || text.includes('deadline-exceeded')
    || text.includes('network-request-failed')
    || text.includes('failed to fetch')
  ) return 'network';
  return 'unknown';
}

export function dataLoadErrorMessage(error: unknown, fallback: string) {
  const kind = classifyDataLoadError(error);
  if (kind === 'missing-index') return 'This data needs a database index before it can load.';
  if (kind === 'permission-denied') return 'You do not have permission to view this data.';
  if (kind === 'unauthenticated') return 'Your session needs to be refreshed. Please sign in again.';
  if (kind === 'network') return 'Unable to connect. Check your connection and try again.';
  return fallback;
}

export function createLatestRequestGuard() {
  let sequence = 0;
  return {
    begin() {
      sequence += 1;
      return sequence;
    },
    isCurrent(requestSequence: number) {
      return requestSequence === sequence;
    },
    invalidate() {
      sequence += 1;
    },
  };
}
