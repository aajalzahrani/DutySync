import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

import type { BiometricAuthenticationResult, BiometricAvailability } from './biometricTypes';

export type { BiometricAuthenticationResult, BiometricAvailability } from './biometricTypes';

function authenticationLabel(types: LocalAuthentication.AuthenticationType[]) {
  if (Platform.OS === 'ios') {
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'Face ID';
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'Touch ID';
  }
  if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'Fingerprint';
  if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'Face unlock';
  return 'Biometric unlock';
}

function deviceCredentialLabel() {
  return Platform.OS === 'ios' ? 'Device Passcode' : 'Device PIN / Pattern / Password';
}

export async function getBiometricAvailability(): Promise<BiometricAvailability> {
  try {
    const [supported, enrolled, types, level] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
      LocalAuthentication.getEnrolledLevelAsync(),
    ]);

    const strongEnough = level === LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG;
    const deviceCredentialAvailable = level >= LocalAuthentication.SecurityLevel.SECRET;
    const label = strongEnough && enrolled ? authenticationLabel(types) : deviceCredentialLabel();

    if (strongEnough || deviceCredentialAvailable) {
      return {
        supported,
        enrolled,
        strongEnough,
        deviceCredentialAvailable,
        label,
        reason: 'ready',
      };
    }

    if (!supported) {
      return {
        supported: false,
        enrolled: false,
        strongEnough: false,
        deviceCredentialAvailable: false,
        label,
        reason: 'no_hardware',
      };
    }

    if (!enrolled) {
      return {
        supported: true,
        enrolled: false,
        strongEnough: false,
        deviceCredentialAvailable: false,
        label,
        reason: 'not_enrolled',
      };
    }

    return {
      supported: true,
      enrolled: true,
      strongEnough: false,
      deviceCredentialAvailable: false,
      label,
      reason: 'weak_only',
    };
  } catch {
    return {
      supported: false,
      enrolled: false,
      strongEnough: false,
      deviceCredentialAvailable: false,
      label: 'Secure device unlock',
      reason: 'unavailable',
    };
  }
}

export async function authenticateWithBiometrics(promptMessage: string): Promise<BiometricAuthenticationResult> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      promptSubtitle: 'DutySync security',
      cancelLabel: 'Cancel',
      fallbackLabel: 'Use Passcode',
      disableDeviceFallback: false,
      biometricsSecurityLevel: 'strong',
      requireConfirmation: false,
    });
    if (result.success === false) {
      return { success: false, error: result.error || 'authentication_failed' };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'unavailable' };
  }
}
