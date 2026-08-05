import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebaseConfig';

export const ADS_CONFIG = {
  enabled: true,
  androidAppId: 'ca-app-pub-2515403925309471~4594995946',
  androidBannerUnitId: 'ca-app-pub-2515403925309471/8009451170',
  iosAppId: 'ca-app-pub-2515403925309471~1276521862',
  iosBannerUnitId: 'ca-app-pub-2515403925309471/8037600241',
};

export type AdsSettings = {
  enabled: boolean;
  revision?: number;
  updatedAt?: unknown;
  updatedBy?: string;
};

export const ADS_SETTINGS_COLLECTION = 'appSettings';
export const ADS_SETTINGS_DOC_ID = 'ads';
export const ADS_SETTINGS_CACHE_KEY = 'dutysync.ads.enabled.v1';

function normalizeEnabled(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on', 'enabled'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off', 'disabled'].includes(normalized)) return false;
  }

  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }

  return null;
}

async function readCachedAdsEnabled(): Promise<boolean | null> {
  try {
    const cached = await AsyncStorage.getItem(ADS_SETTINGS_CACHE_KEY);
    return normalizeEnabled(cached);
  } catch {
    return null;
  }
}

async function writeCachedAdsEnabled(enabled: boolean) {
  try {
    await AsyncStorage.setItem(ADS_SETTINGS_CACHE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Cache failures should not affect app use.
  }
}

export async function getCachedAdsEnabled(): Promise<boolean | null> {
  return readCachedAdsEnabled();
}

export async function fetchAdsEnabledFromFirebase(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, ADS_SETTINGS_COLLECTION, ADS_SETTINGS_DOC_ID));

    if (snap.exists()) {
      const remoteEnabled = normalizeEnabled(snap.data()?.enabled);

      if (remoteEnabled !== null) {
        await writeCachedAdsEnabled(remoteEnabled);
        return ADS_CONFIG.enabled && remoteEnabled;
      }
    }
  } catch (error) {
    console.log('Ads settings load skipped:', (error as any)?.message || error);
  }

  const cachedEnabled = await readCachedAdsEnabled();
  if (cachedEnabled !== null) {
    return ADS_CONFIG.enabled && cachedEnabled;
  }

  return ADS_CONFIG.enabled;
}
