import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DEFAULT_EXECUTIVE_SHOWCASE_CONFIG,
  isValidExecutiveShowcaseSession,
  normalizeExecutiveShowcaseConfig,
  type ExecutiveShowcaseConfig,
  type ExecutiveShowcaseSession,
} from './executiveShowcaseTypes';

const LEGACY_ACTIVE_SESSION_KEY = 'dutysync:executive-showcase:active:v1';
const ACTIVE_SESSION_PREFIX = 'dutysync:executive-showcase:active:v2:';

function safeKey(value: string) {
  return encodeURIComponent(String(value || '').trim().toLowerCase());
}

function activeSessionKey(accountKey: string) {
  return `${ACTIVE_SESSION_PREFIX}${safeKey(accountKey)}`;
}

export function executiveShowcaseConfigKey(ownerAccountKey: string) {
  return `dutysync:executive-showcase:config:v1:${safeKey(ownerAccountKey)}`;
}

export function executiveShowcaseDemoStateKey(sessionId: string) {
  return `dutysync:executive-showcase:demo:v1:${safeKey(sessionId)}`;
}

export function executiveShowcaseRcaStateKey(sessionId: string) {
  return `dutysync:executive-showcase:rca:v1:${safeKey(sessionId)}`;
}

export async function loadExecutiveShowcaseConfig(ownerAccountKey: string): Promise<ExecutiveShowcaseConfig> {
  const raw = await AsyncStorage.getItem(executiveShowcaseConfigKey(ownerAccountKey)).catch(() => null);
  if (!raw) return DEFAULT_EXECUTIVE_SHOWCASE_CONFIG;
  try {
    return normalizeExecutiveShowcaseConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_EXECUTIVE_SHOWCASE_CONFIG;
  }
}

export async function saveExecutiveShowcaseConfig(ownerAccountKey: string, config: ExecutiveShowcaseConfig) {
  await AsyncStorage.setItem(
    executiveShowcaseConfigKey(ownerAccountKey),
    JSON.stringify(normalizeExecutiveShowcaseConfig(config)),
  );
}

export async function loadActiveExecutiveShowcaseSession(accountKey: string): Promise<ExecutiveShowcaseSession | null> {
  if (!accountKey) return null;
  const raw = await AsyncStorage.getItem(activeSessionKey(accountKey)).catch(() => null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return isValidExecutiveShowcaseSession(parsed)
      ? { ...parsed, config: normalizeExecutiveShowcaseConfig(parsed.config) }
      : null;
  } catch {
    return null;
  }
}

export async function persistActiveExecutiveShowcaseSession(session: ExecutiveShowcaseSession) {
  await AsyncStorage.setItem(activeSessionKey(session.accountKey), JSON.stringify(session));
  await AsyncStorage.removeItem(LEGACY_ACTIVE_SESSION_KEY).catch(() => null);
}

export async function clearActiveExecutiveShowcaseSession(accountKey?: string, sessionId?: string) {
  if (accountKey) await AsyncStorage.removeItem(activeSessionKey(accountKey)).catch(() => null);
  await AsyncStorage.removeItem(LEGACY_ACTIVE_SESSION_KEY).catch(() => null);
  const id = String(sessionId || '').trim();
  if (id) {
    await AsyncStorage.multiRemove([
      executiveShowcaseDemoStateKey(id),
      executiveShowcaseRcaStateKey(id),
    ]).catch(() => null);
  }
}

export async function clearLegacyExecutiveShowcaseSession() {
  await AsyncStorage.removeItem(LEGACY_ACTIVE_SESSION_KEY).catch(() => null);
}
