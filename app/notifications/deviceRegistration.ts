import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { httpsCallable } from '../viewAs/guardedFunctions';

import { auth, cloudFunctions } from '../firebaseConfig';
import {
  createNotificationRegistrationCoordinator,
  fingerprintNotificationTokenChange,
  type NotificationDeviceState,
  type NotificationPermissionStatus,
  type NotificationRegistrationContext,
  type NotificationRegistrationRequest,
  type PersistedNotificationRegistration,
} from './notificationRegistrationCoordinator';

const DEVICE_ID_KEY = 'dutysync:notifications:device-id:v1';
const DEVICE_SYNC_KEY = 'dutysync:notifications:device-sync:v1';
const DEVICE_SYNC_PREFIX = 'dutysync:notifications:device-sync:v2';
const PENDING_DETACH_KEY = 'dutysync:notifications:pending-detach:v1';
const PERMISSION_EXPLANATION_KEY = 'dutysync:notifications:permission-explanation:v1';
const DEVICE_ENABLED_PREFIX = 'dutysync:notifications:device-enabled:v1';
let deviceIdPromise: Promise<string> | null = null;

export type { NotificationDeviceState, NotificationPermissionStatus } from './notificationRegistrationCoordinator';

function randomUuid() {
  const bytes = new Uint8Array(16);
  const cryptoApi = (globalThis as any)?.crypto;
  if (typeof cryptoApi?.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    let state = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    for (let index = 0; index < bytes.length; index += 1) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      bytes[index] = (state + Math.floor(Math.random() * 256)) & 0xff;
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getOrCreateNotificationDeviceId() {
  if (deviceIdPromise) return deviceIdPromise;
  deviceIdPromise = (async () => {
    const existing = String(await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => '') || '').trim();
    if (existing) return existing;
    const deviceId = randomUuid();
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
    return deviceId;
  })().finally(() => { deviceIdPromise = null; });
  return deviceIdPromise;
}

function normalizePermissionStatus(value: any): NotificationPermissionStatus {
  const text = String(value || '').toLowerCase();
  if (text === 'granted') return 'granted';
  if (text === 'denied') return 'denied';
  return 'undetermined';
}

export async function getCurrentNotificationPermission() {
  if (Platform.OS === 'web') return 'denied' as NotificationPermissionStatus;
  const permission = await Notifications.getPermissionsAsync();
  return normalizePermissionStatus(permission.status);
}

async function getExpoToken() {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId || (Constants as any).easConfig?.projectId;
  const result = projectId
    ? await Notifications.getExpoPushTokenAsync({ projectId })
    : await Notifications.getExpoPushTokenAsync();
  return String(result?.data || '').trim();
}

async function callablePayload(payload: Record<string, any>) {
  const idToken = await auth.currentUser?.getIdToken?.().catch(() => '');
  return { ...payload, idToken: idToken || '' };
}

function desiredEnabledKey(user: any) {
  return `${DEVICE_ENABLED_PREFIX}:${String(user?.employeeId || user?.employeeIdNormalized || user?.id || '').trim()}`;
}

export async function readDesiredEnabled(user: any) {
  const stored = await AsyncStorage.getItem(desiredEnabledKey(user)).catch(() => null);
  if (stored === 'enabled') return true;
  if (stored === 'disabled') return false;
  return user?.notificationsEnabled !== false;
}

function registrationStorageKey(context: NotificationRegistrationContext) {
  return `${DEVICE_SYNC_PREFIX}:${encodeURIComponent(context.accountId)}:${encodeURIComponent(context.deviceId)}`;
}

async function readLastSync(context: NotificationRegistrationContext): Promise<PersistedNotificationRegistration | null> {
  try {
    const currentRaw = await AsyncStorage.getItem(registrationStorageKey(context));
    if (currentRaw) return JSON.parse(currentRaw);

    const legacyRaw = await AsyncStorage.getItem(DEVICE_SYNC_KEY);
    if (!legacyRaw) return null;
    const legacy = JSON.parse(legacyRaw);
    const signature = JSON.parse(String(legacy?.signature || ''));
    if (
      String(signature?.deviceId || '') !== context.deviceId
      || String(signature?.employeeId || '') !== context.employeeId
      || !legacy?.state
      || !Number.isFinite(Number(legacy?.syncedAt))
    ) return null;
    const permissionStatus = normalizePermissionStatus(signature.permissionStatus);
    return {
      version: 2,
      accountId: context.accountId,
      deviceId: context.deviceId,
      success: {
        signature: String(legacy.signature),
        expoPushToken: String(signature.expoPushToken || ''),
        tokenChangeKey: '',
        desiredEnabled: signature.enabled === true,
        permissionStatus,
        permissionCheckedAt: Number(legacy.syncedAt),
        state: legacy.state,
        syncedAt: Number(legacy.syncedAt),
      },
    };
  } catch {
    return null;
  }
}

async function saveLastSync(context: NotificationRegistrationContext, value: PersistedNotificationRegistration) {
  await AsyncStorage.setItem(registrationStorageKey(context), JSON.stringify(value));
  if (value.success) {
    await AsyncStorage.setItem(DEVICE_SYNC_KEY, JSON.stringify({
      signature: value.success.signature,
      state: value.success.state,
      syncedAt: value.success.syncedAt,
    }));
  }
}

async function flushPendingDetach() {
  const pendingDetach = await AsyncStorage.getItem(PENDING_DETACH_KEY).catch(() => null);
  if (!pendingDetach) return;
  try {
    const pending = JSON.parse(pendingDetach);
    const detach = httpsCallable(cloudFunctions, 'disableCurrentNotificationDevice');
    await detach(await callablePayload({ deviceId: pending.deviceId, reason: 'PendingLogout' }));
    await AsyncStorage.removeItem(PENDING_DETACH_KEY);
  } catch {
    // Registration safely replaces previous ownership for this installation.
  }
}

const registrationCoordinator = createNotificationRegistrationCoordinator({
  now: () => Date.now(),
  load: readLastSync,
  save: saveLastSync,
  getCurrentAccountId: () => String(auth.currentUser?.uid || '').trim(),
  getPermission: getCurrentNotificationPermission,
  requestPermission: async () => {
    const requested = await Notifications.requestPermissionsAsync();
    return normalizePermissionStatus(requested.status);
  },
  getExpoPushToken: getExpoToken,
  refreshIdToken: async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      const error: any = new Error('notification_auth_session_missing');
      error.code = 'functions/unauthenticated';
      throw error;
    }
    await currentUser.getIdToken(true);
  },
  invoke: async (payload) => {
    await flushPendingDetach();
    const register = httpsCallable(cloudFunctions, 'registerNotificationDevice');
    const response: any = await register(await callablePayload(payload));
    return response?.data || {};
  },
});

type RegisterNotificationDeviceOptions = {
  requestPermission?: boolean;
  force?: boolean;
  enabled?: boolean;
  source?: NotificationRegistrationRequest['source'];
  suppliedExpoPushToken?: string;
  tokenChangeKey?: string;
  deferUndetermined?: boolean;
};

export async function registerCurrentNotificationDevice(
  user: any,
  options: RegisterNotificationDeviceOptions = {},
): Promise<NotificationDeviceState> {
  const deviceId = await getOrCreateNotificationDeviceId();
  const accountId = String(auth.currentUser?.uid || '').trim();
  const employeeId = String(user?.employeeId || user?.employeeIdNormalized || '').trim();
  if (Platform.OS === 'web' || !Device.isDevice || !accountId || !employeeId) {
    return { deviceId, enabled: false, permissionStatus: 'denied', registrationStatus: 'unavailable', expoPushTokenAvailable: false };
  }

  const wantsNotifications = options.enabled === undefined ? await readDesiredEnabled(user) : options.enabled !== false;
  return registrationCoordinator.request({
    accountId,
    deviceId,
    employeeId,
    source: options.source || (options.requestPermission ? 'permission' : 'foreground'),
    desiredEnabled: wantsNotifications,
    requestPermission: options.requestPermission === true,
    force: options.force === true,
    suppliedExpoPushToken: options.suppliedExpoPushToken,
    tokenChangeKey: options.tokenChangeKey,
    deferUndetermined: options.deferUndetermined === true,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: String(Application.nativeApplicationVersion || Constants.expoConfig?.version || ''),
    buildNumber: String(Application.nativeBuildVersion || ''),
    runtimeVersion: String(Updates.runtimeVersion || '').trim(),
    updateId: String(Updates.updateId || '').trim(),
  });
}

export async function setCurrentNotificationDeviceEnabled(user: any, enabled: boolean) {
  await AsyncStorage.setItem(desiredEnabledKey(user), enabled ? 'enabled' : 'disabled');
  if (enabled) return registerCurrentNotificationDevice(user, { requestPermission: true, force: true, enabled: true, source: 'preference' });
  const deviceId = await getOrCreateNotificationDeviceId();
  const accountId = String(auth.currentUser?.uid || '').trim();
  const employeeId = String(user?.employeeId || user?.employeeIdNormalized || '').trim();
  const context = { accountId, deviceId, employeeId };
  await registrationCoordinator.waitForIdle(context);
  const callable = httpsCallable(cloudFunctions, 'setNotificationDeviceEnabled');
  const response: any = await callable(await callablePayload({ deviceId, enabled: false }));
  const permissionStatus = await getCurrentNotificationPermission();
  const state: NotificationDeviceState = {
    deviceId,
    enabled: response?.data?.enabled === true,
    permissionStatus,
    registrationStatus: response?.data?.registrationStatus || 'disabled',
    expoPushTokenAvailable: permissionStatus === 'granted',
  };
  if (accountId && employeeId) await registrationCoordinator.rememberDisabled(context, state, permissionStatus);
  return state;
}

export async function disableCurrentNotificationDeviceForLogout(user: any, timeoutMs = 2500) {
  const accountId = String(auth.currentUser?.uid || user?.authUid || '').trim();
  if (accountId) registrationCoordinator.invalidateAccount(accountId);
  const deviceId = await getOrCreateNotificationDeviceId();
  const marker = { deviceId, employeeId: String(user?.employeeId || ''), createdAt: Date.now() };
  const callable = httpsCallable(cloudFunctions, 'disableCurrentNotificationDevice');
  try {
    await Promise.race([
      callable(await callablePayload({ deviceId, reason: 'Logout' })),
      new Promise((_, reject) => setTimeout(() => reject(new Error('detach_timeout')), timeoutMs)),
    ]);
    await AsyncStorage.removeItem(PENDING_DETACH_KEY).catch(() => null);
    await AsyncStorage.removeItem(DEVICE_SYNC_KEY).catch(() => null);
    return { detached: true, pending: false };
  } catch {
    await AsyncStorage.setItem(PENDING_DETACH_KEY, JSON.stringify(marker));
    await AsyncStorage.removeItem(DEVICE_SYNC_KEY).catch(() => null);
    return { detached: false, pending: true };
  }
}

export async function hasSeenNotificationPermissionExplanation() {
  return (await AsyncStorage.getItem(PERMISSION_EXPLANATION_KEY).catch(() => null)) === 'seen';
}

export async function markNotificationPermissionExplanationSeen() {
  await AsyncStorage.setItem(PERMISSION_EXPLANATION_KEY, 'seen');
}

export async function clearNotificationAccountState() {
  registrationCoordinator.invalidateAll();
  const keys = await AsyncStorage.getAllKeys();
  const retainedKeys = new Set([DEVICE_ID_KEY, PENDING_DETACH_KEY, PERMISSION_EXPLANATION_KEY]);
  const notificationKeys = keys.filter((key) => key.startsWith('dutysync:notifications:') && !retainedKeys.has(key) && !key.startsWith(`${DEVICE_ENABLED_PREFIX}:`));
  if (notificationKeys.length) await AsyncStorage.multiRemove(notificationKeys);
}

export function notificationTokenChangeKey(token: unknown) {
  return fingerprintNotificationTokenChange(token);
}
