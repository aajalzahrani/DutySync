import type { BiometricAuthenticationResult, BiometricAvailability } from './biometricTypes';

export type { BiometricAuthenticationResult, BiometricAvailability } from './biometricTypes';

export async function getBiometricAvailability(): Promise<BiometricAvailability> {
  return {
    supported: false,
    enrolled: false,
    strongEnough: false,
    deviceCredentialAvailable: false,
    label: 'Secure device unlock',
    reason: 'unavailable',
  };
}

export async function authenticateWithBiometrics(
  _promptMessage: string,
): Promise<BiometricAuthenticationResult> {
  return { success: false, error: 'unavailable' };
}
