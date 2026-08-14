export const BIOMETRIC_PREFERENCE_PREFIX = 'dutysync:security:biometric-unlock:v1:';

export function biometricPreferenceKey(accountId: string) {
  return `${BIOMETRIC_PREFERENCE_PREFIX}${String(accountId || '').trim()}`;
}

export function shouldLockForAppState(input: {
  previousState: string;
  nextState: string;
  enabled: boolean;
  eligible: boolean;
  biometricActionInFlight: boolean;
}) {
  return input.nextState === 'background'
    && input.previousState !== 'background'
    && input.enabled
    && input.eligible
    && !input.biometricActionInFlight;
}

export function shouldLockAfterHydration(input: {
  enabled: boolean;
  initialAccountHydration: boolean;
}) {
  return input.enabled && input.initialAccountHydration;
}

export function biometricFailureMessage(error: string) {
  const code = String(error || '').trim().toLowerCase();
  if (['user_cancel', 'app_cancel', 'system_cancel'].includes(code)) {
    return 'Authentication was cancelled. Try again or use your password.';
  }
  if (code === 'lockout') return 'Biometric access is temporarily locked. Use your password instead.';
  if (code === 'not_enrolled') return 'Set up a device biometric before trying again.';
  return 'Biometric verification was not completed. Try again or use your password.';
}
