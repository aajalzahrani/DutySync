import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { httpsCallable } from 'firebase/functions';

import { auth, cloudFunctions } from '../firebaseConfig';

const DEVICE_ID_KEY = 'dutysync:notifications:device-id:v1';
const DEVICE_SYNC_KEY = 'dutysync:notifications:device-sync:v1';
const PENDING_DETACH_KEY = 'dutysync:notifications:pending-detach:v1';
const PERMISSION_EXPLANATION_KEY = 'dutysync:notifications:permission-explanation:v1';
const DEVICE_ENABLED_PREFIX = 'dutysync:notifications:device-enabled:v1';
const REGISTER_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export type NotificationPermissionStatus = 'granted' | 'denied' | 'undetermined';

export type NotificationDeviceState = {
  deviceId: string;
  enabled: boolean;
  permissionStatus: NotificationPermissionStatus;
  registrationStatus: 'active' | 'disabled' | 'error' | 'unavailable';
  expoPushTokenAvailable: boolean;
  lastError?: string;
};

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
  const existing = String(await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => '') || '').trim();
  if (existing) return existing;
  const deviceId = randomUuid();
  await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId);
  return deviceId;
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

function syncSignature(input: Record<string, any>) {
  return JSON.stringify(input);
}

function desiredEnabledKey(user: any) {
  return `${DEVICE_ENABLED_PREFIX}:${String(user?.employeeId || user?.employeeIdNormalized || user?.id || '').trim()}`;
}

async function readDesiredEnabled(user: any) {
  const stored = await AsyncStorage.getItem(desiredEnabledKey(user)).catch(() => null);
  if (stored === 'enabled') return true;
  if (stored === 'disabled') return false;
  return user?.notificationsEnabled !== false;
}

async function readLastSync() {
  try {
    const raw = await AsyncStorage.getItem(DEVICE_SYNC_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function saveLastSync(signature: string, state: NotificationDeviceState) {
  await AsyncStorage.setItem(DEVICE_SYNC_KEY, JSON.stringify({ signature, state, syncedAt: Date.now() }));
}

export async function registerCurrentNotificationDevice(
  user: any,
  options: { requestPermission?: boolean; force?: boolean; enabled?: boolean } = {},
): Promise<NotificationDeviceState> {
  const deviceId = await getOrCreateNotificationDeviceId();
  if (Platform.OS === 'web' || !Device.isDevice || !auth.currentUser || !user?.employeeId) {
    return { deviceId, enabled: false, permissionStatus: 'denied', registrationStatus: 'unavailable', expoPushTokenAvailable: false };
  }

  let permissionStatus = await getCurrentNotificationPermission();
  if (permissionStatus !== 'granted' && options.requestPermission === true) {
    const requested = await Notifications.requestPermissionsAsync();
    permissionStatus = normalizePermissionStatus(requested.status);
  }
  const expoPushToken = permissionStatus === 'granted' ? await getExpoToken().catch(() => '') : '';
  const wantsNotifications = options.enabled === undefined ? await readDesiredEnabled(user) : options.enabled !== false;
  const enabled = wantsNotifications && permissionStatus === 'granted' && !!expoPushToken;
  const payload = {
    deviceId,
    expoPushToken: expoPushToken || null,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    permissionStatus,
    enabled,
    appVersion: String(Application.nativeApplicationVersion || Constants.expoConfig?.version || ''),
    buildNumber: String(Application.nativeBuildVersion || ''),
  };
  const signature = syncSignature({ ...payload, employeeId: String(user.employeeId || '') });
  const previous = await readLastSync();
  if (!options.force && previous?.signature === signature && Date.now() - Number(previous.syncedAt || 0) < REGISTER_COOLDOWN_MS) {
    return previous.state;
  }

  const pendingDetach = await AsyncStorage.getItem(PENDING_DETACH_KEY).catch(() => null);
  if (pendingDetach) {
    try {
      const pending = JSON.parse(pendingDetach);
      const detach = httpsCallable(cloudFunctions, 'disableCurrentNotificationDevice');
      await detach(await callablePayload({ deviceId: pending.deviceId, reason: 'PendingLogout' }));
      await AsyncStorage.removeItem(PENDING_DETACH_KEY);
    } catch {
      // Registration below safely replaces previous ownership for this installation.
    }
  }

  const register = httpsCallable(cloudFunctions, 'registerNotificationDevice');
  try {
    const response: any = await register(await callablePayload(payload));
    const data = response?.data || {};
    const state: NotificationDeviceState = {
      deviceId,
      enabled: data.enabled === true,
      permissionStatus,
      registrationStatus: data.registrationStatus || (enabled ? 'active' : 'disabled'),
      expoPushTokenAvailable: !!expoPushToken,
    };
    await saveLastSync(signature, state);
    await AsyncStorage.removeItem(PENDING_DETACH_KEY).catch(() => null);
    return state;
  } catch (error: any) {
    return {
      deviceId,
      enabled: false,
      permissionStatus,
      registrationStatus: 'error',
      expoPushTokenAvailable: !!expoPushToken,
      lastError: String(error?.code || error?.message || 'registration_failed'),
    };
  }
}

export async function setCurrentNotificationDeviceEnabled(user: any, enabled: boolean) {
  await AsyncStorage.setItem(desiredEnabledKey(user), enabled ? 'enabled' : 'disabled');
  if (enabled) return registerCurrentNotificationDevice(user, { requestPermission: true, force: true, enabled: true });
  const deviceId = await getOrCreateNotificationDeviceId();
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
  await AsyncStorage.removeItem(DEVICE_SYNC_KEY).catch(() => null);
  return state;
}

export async function disableCurrentNotificationDeviceForLogout(user: any, timeoutMs = 2500) {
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
  const keys = await AsyncStorage.getAllKeys();
  const retainedKeys = new Set([DEVICE_ID_KEY, PENDING_DETACH_KEY, PERMISSION_EXPLANATION_KEY]);
  const notificationKeys = keys.filter((key) => key.startsWith('dutysync:notifications:') && !retainedKeys.has(key) && !key.startsWith(`${DEVICE_ENABLED_PREFIX}:`));
  if (notificationKeys.length) await AsyncStorage.multiRemove(notificationKeys);
}
