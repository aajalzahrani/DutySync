export type EducationalAuthUser = {
  uid: string;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
};

export type EducationalAuth = {
  currentUser: EducationalAuthUser | null;
  authStateReady?: () => Promise<void>;
};

type InvokeAuthenticatedEducationalCallableOptions<T> = {
  auth: EducationalAuth;
  invoke: () => Promise<T>;
};

const BUSINESS_ERROR_CODES = [
  'aborted',
  'already-exists',
  'failed-precondition',
  'invalid-argument',
  'not-found',
  'out-of-range',
  'resource-exhausted',
];

export type EducationalActivityErrorKind =
  | 'auth'
  | 'authorization'
  | 'backend_unavailable'
  | 'business'
  | 'internal'
  | 'malformed_response'
  | 'network'
  | 'unknown';

export class EducationalActivityError extends Error {
  readonly code: string;
  readonly kind: EducationalActivityErrorKind;

  constructor(message: string, code: string, kind: EducationalActivityErrorKind) {
    super(message);
    this.name = 'EducationalActivityError';
    this.code = code;
    this.kind = kind;
  }
}

export async function waitForEducationalAuthReady(
  auth: EducationalAuth,
): Promise<EducationalAuthUser | null> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  return auth.currentUser;
}

export function isEducationalUnauthenticatedError(error: any): boolean {
  const code = String(error?.code || '').trim().toLowerCase();
  return code.includes('unauthenticated')
    || code.includes('user-token-expired')
    || code.includes('invalid-user-token');
}

export async function invokeAuthenticatedEducationalCallable<T>({
  auth,
  invoke,
}: InvokeAuthenticatedEducationalCallableOptions<T>): Promise<T> {
  const initialUser = await waitForEducationalAuthReady(auth);
  if (!initialUser) {
    const error: any = new Error('Session expired. Please sign in again.');
    error.code = 'educational/auth-required';
    throw error;
  }

  try {
    return await invoke();
  } catch (error) {
    if (!isEducationalUnauthenticatedError(error)) throw error;
    const refreshUser = auth.currentUser;
    if (!refreshUser || refreshUser.uid !== initialUser.uid) throw error;
    await refreshUser.getIdToken(true);
    if (auth.currentUser?.uid !== initialUser.uid) throw error;
    return invoke();
  }
}

export function educationalActivityFallbackMessage(callableName: string): string {
  if (callableName === 'saveEducationalActivityDraft') return 'Could not save activity.';
  if (callableName === 'updatePublishedEducationalActivity') return 'Could not save changes.';
  if (callableName === 'publishEducationalActivity') return 'Could not publish activity.';
  if (callableName.startsWith('load')) return 'Unable to load Educational Activities.';
  return 'The request could not be completed.';
}

export function normalizeEducationalActivityError(
  error: any,
  fallbackMessage = 'Unable to load Educational Activities.',
): Error {
  const code = String(error?.code || '').trim().toLowerCase();
  const rawMessage = String(error?.message || '')
    .replace(/^Firebase:\s*/i, '')
    .replace(/\s*\([^)]*\)\.?$/, '')
    .trim();

  if (code.includes('educational/auth-required') || isEducationalUnauthenticatedError(error)) {
    return new EducationalActivityError('Session expired. Please sign in again.', code, 'auth');
  }
  if (code.includes('educational/malformed-response')) {
    return new EducationalActivityError(
      'Educational Activities returned an invalid response.',
      code,
      'malformed_response',
    );
  }
  if (
    rawMessage.toLowerCase().includes('employee account unavailable')
    || rawMessage.toLowerCase().includes('employee profile could not be verified')
    || rawMessage.toLowerCase().includes('employee account requires review')
  ) {
    return new EducationalActivityError(
      'Your employee profile could not be verified.',
      code,
      'authorization',
    );
  }
  if (code.includes('permission-denied')) {
    return new EducationalActivityError(
      'You do not have access to this action.',
      code,
      'authorization',
    );
  }
  if (
    code.includes('unavailable')
    || code.includes('deadline-exceeded')
    || code.includes('network-request-failed')
  ) {
    return new EducationalActivityError('Unable to connect. Try again.', code, 'network');
  }
  if (
    code.includes('functions/not-found')
    && /function|callable|not found/i.test(rawMessage)
    && !/activity|session|booking|request/i.test(rawMessage)
  ) {
    return new EducationalActivityError(
      'Educational Activities service is unavailable.',
      code,
      'backend_unavailable',
    );
  }
  if (code.includes('internal')) {
    return new EducationalActivityError(
      'Educational Activities service error. Try again.',
      code,
      'internal',
    );
  }

  const isBusinessError = BUSINESS_ERROR_CODES.some((value) => code.includes(value));
  const isTechnicalMessage = !rawMessage
    || /\binternal\b|firebase|functions\/|context\.auth|request\.auth|idtoken/i.test(rawMessage);
  if (isBusinessError && !isTechnicalMessage) {
    return new EducationalActivityError(rawMessage, code, 'business');
  }
  return new EducationalActivityError(fallbackMessage, code, 'unknown');
}
