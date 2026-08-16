export type BiometricAvailabilityReason =
  | 'ready'
  | 'no_hardware'
  | 'not_enrolled'
  | 'weak_only'
  | 'unavailable';

export type BiometricAvailability = {
  supported: boolean;
  enrolled: boolean;
  strongEnough: boolean;
  deviceCredentialAvailable: boolean;
  label: string;
  reason: BiometricAvailabilityReason;
};

export type BiometricAuthenticationResult =
  | { success: true }
  | { success: false; error: string };

export type BiometricChangeResult =
  | { ok: true }
  | { ok: false; message: string };
