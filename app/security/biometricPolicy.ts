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
  if (['user_cancel', 'app_cancel', 'system_cancel', 'user_fallback'].includes(code)) {
    return 'Device authentication was cancelled. Try again or use your DutySync password.';
  }
  if (code === 'lockout') {
    return 'Device authentication is temporarily locked. Try your device credential or use your DutySync password.';
  }
  if (code === 'not_enrolled' || code === 'passcode_not_set') {
    return 'Set up Face ID, Touch ID, fingerprint, or a secure device passcode/PIN in your device settings first.';
  }
  if (code === 'not_available') {
    return 'Secure device authentication is not available right now. Try again or use your DutySync password.';
  }
  return 'Device verification was not completed. Try again or use your DutySync password.';
}
