import * as Application from 'expo-application';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { Platform } from 'react-native';

import { auth, cloudFunctions } from '../firebaseConfig';

const DEVICE_BINDING_SCHEMA_VERSION = 1;

type MobilePlatform = 'android' | 'ios';

type DeviceBindingResponse = {
  status?: 'bound' | 'verified';
  deviceKey?: string;
};

type VerifiedBinding = {
  uid: string;
  deviceKey: string;
};

let verifiedBinding: VerifiedBinding | null = null;
let inFlight: Promise<DeviceBindingResponse | null> | null = null;

export class DeviceAccountBindingConflictError extends Error {
  code = 'device-account-conflict';

  constructor() {
    super('This device is already registered to another DutySync account.');
    this.name = 'DeviceAccountBindingConflictError';
  }
}

export class DeviceIdentityUnavailableError extends Error {
  code = 'device-identity-unavailable';

  constructor() {
    super('DutySync could not verify this device. Unlock the device and try again.');
    this.name = 'DeviceIdentityUnavailableError';
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function currentMobilePlatform(): MobilePlatform | null {
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'ios') return 'ios';
  return null;
}

async function readIosVendorId() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const value = String(await Application.getIosIdForVendorAsync().catch(() => '') || '').trim();
    if (value) return value;
    if (attempt < 2) await sleep(150);
  }
  return '';
}

async function readPhysicalDeviceIdentifier(platform: MobilePlatform) {
  if (platform === 'android') {
    return String(Application.getAndroidId() || '').trim();
  }
  return readIosVendorId();
}

function normalizeCallableCode(error: any) {
  return String(error?.code || error?.message || '').trim().toLowerCase();
}

function normalizeCallableReason(error: any) {
  return String(error?.details?.reason || error?.details?.code || '').trim().toLowerCase();
}

export function isDeviceAccountBindingConflict(error: any) {
  if (error instanceof DeviceAccountBindingConflictError) return true;
  const code = normalizeCallableCode(error);
  const reason = normalizeCallableReason(error);
  return reason === 'device-account-conflict'
    || code.includes('device-account-conflict')
    || (code.includes('permission-denied') && String(error?.message || '').includes('already registered to another DutySync account'));
}

export function isDeviceIdentityUnavailable(error: any) {
  if (error instanceof DeviceIdentityUnavailableError) return true;
  const code = normalizeCallableCode(error);
  return code.includes('device-identity-unavailable');
}

export function deviceAccountBindingMessage(error: any) {
  if (isDeviceAccountBindingConflict(error)) {
    return 'This device is already registered to another DutySync account.';
  }
  if (isDeviceIdentityUnavailable(error)) {
    return 'DutySync could not verify this device. Unlock the device and try again.';
  }
  return 'DutySync could not verify this device. Please try again.';
}

export function clearDeviceAccountBindingRuntimeCache() {
  verifiedBinding = null;
  inFlight = null;
}

export async function ensureCurrentDeviceAccountBinding(options: { force?: boolean } = {}) {
  const platform = currentMobilePlatform();
  if (!platform) return null;

  const currentUser = auth.currentUser;
  const uid = String(currentUser?.uid || '').trim();
  if (!currentUser || !uid) {
    const error: any = new Error('Authentication is required before device verification.');
    error.code = 'device-binding-unauthenticated';
    throw error;
  }

  if (!options.force && verifiedBinding?.uid === uid) return verifiedBinding;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    const deviceIdentifier = await readPhysicalDeviceIdentifier(platform);
    const applicationId = String(Application.applicationId || '').trim();
    if (!deviceIdentifier || !applicationId) throw new DeviceIdentityUnavailableError();

    const idToken = await currentUser.getIdToken().catch(() => '');
    const callable = httpsCallable<Record<string, unknown>, DeviceBindingResponse>(cloudFunctions, 'claimCurrentDeviceAccountBinding');

    try {
      const response = await callable({
        schemaVersion: DEVICE_BINDING_SCHEMA_VERSION,
        platform,
        applicationId,
        deviceIdentifier,
        appVersion: String(Application.nativeApplicationVersion || '').trim(),
        buildNumber: String(Application.nativeBuildVersion || '').trim(),
        idToken: idToken || '',
      });
      const result = response.data || {};
      const deviceKey = String(result.deviceKey || '').trim();
      if (!deviceKey || (result.status !== 'bound' && result.status !== 'verified')) {
        throw new Error('device-binding-invalid-response');
      }
      verifiedBinding = { uid, deviceKey };
      return result;
    } catch (error: any) {
      if (isDeviceAccountBindingConflict(error)) throw new DeviceAccountBindingConflictError();
      throw error;
    }
  })().finally(() => {
    inFlight = null;
  });

  return inFlight;
}
