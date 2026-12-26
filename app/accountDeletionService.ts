import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from './viewAs/guardedFunctions';

import { auth, cloudFunctions } from './firebaseConfig';

const ACCOUNT_DELETION_FUNCTION = 'deleteMyAccount';

export async function requestPermanentAccountDeletion() {
  const callable = httpsCallable(cloudFunctions, ACCOUNT_DELETION_FUNCTION);
  let response: any;
  try {
    response = await callable({});
  } catch (error) {
    const currentUser = auth.currentUser;
    if (currentUser) {
      try {
        await currentUser.reload();
      } catch (reloadError: any) {
        const reloadCode = String(reloadError?.code || '').toLowerCase();
        if (reloadCode.includes('user-not-found') || reloadCode.includes('user-disabled')) {
          return { ok: true, deleted: true } as const;
        }
      }
    }
    throw error;
  }
  if (response?.data?.ok !== true || response?.data?.deleted !== true) {
    throw new Error('account_deletion_not_confirmed');
  }
  return response.data as { ok: true; deleted: true };
}

export function isAccountDeletionAuthenticationError(error: any) {
  const code = String(error?.code || '').toLowerCase();
  return code.includes('unauthenticated')
    || code.includes('user-token-expired')
    || code.includes('invalid-user-token');
}

export async function clearDeletedAccountLocalData(employeeId: string) {
  const cleanEmployeeId = String(employeeId || '').trim();
  const exactKeys = new Set([
    'currentUser',
    'dutysync:notifications:device-sync:v1',
    'dutysync:notifications:pending-detach:v1',
    'dutysync:notifications:pending-response:v1',
    'dutysync:notifications:handled-responses:v1',
    ...(cleanEmployeeId ? [
      `dutysync:home-requests:v1:${cleanEmployeeId}`,
      `dutysync:notifications:provider:v1:${cleanEmployeeId}`,
      `dutysync:notifications:device-enabled:v1:${cleanEmployeeId}`,
    ] : []),
  ]);
  const employeePrefixes = cleanEmployeeId ? [
    `dutysync:roster:v4:${cleanEmployeeId}:`,
    `dutysync:roster-calendar:v1:${cleanEmployeeId}:`,
    `dutysync:swap-suggestions:v4:${cleanEmployeeId}:`,
  ] : [];

  const keys = await AsyncStorage.getAllKeys();
  const keysToRemove = keys.filter((key) => exactKeys.has(key) || employeePrefixes.some((prefix) => key.startsWith(prefix)));
  if (keysToRemove.length) await AsyncStorage.multiRemove(keysToRemove);
}

export const accountDeletionContract = {
  callableName: ACCOUNT_DELETION_FUNCTION,
  sendsIdentityFields: false,
} as const;
