import { canonicalEmployeeId } from '../employeeAccess';
import {
  DEFAULT_EXECUTIVE_SHOWCASE_CONFIG,
  EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE,
  EXECUTIVE_SHOWCASE_DURATION_MINUTES,
  normalizeExecutiveShowcaseConfig,
  type ExecutiveShowcaseConfig,
} from './executiveShowcaseTypes';

// This value is not new configuration: it is the same protected Primary Owner
// Employee ID already enforced by EmployeeManagementScreen in the audited app.
export const EXECUTIVE_SHOWCASE_PROTECTED_PRIMARY_OWNER_EMPLOYEE_ID = '7838';

function normalizedEmployeeId(value: any) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return '';
  }
}

export function executiveShowcaseEmployeeId(user: any) {
  return normalizedEmployeeId(
    user?.employeeIdNormalized
      || user?.employeeId
      || user?.employeeDocumentId
      || user?.id,
  );
}

export function isExecutiveShowcaseProtectedPrimaryOwner(user: any) {
  return executiveShowcaseEmployeeId(user) === EXECUTIVE_SHOWCASE_PROTECTED_PRIMARY_OWNER_EMPLOYEE_ID;
}

export function isSameExecutiveShowcaseAccount(left: any, right: any) {
  const leftUid = String(left?.authUid || '').trim();
  const rightUid = String(right?.authUid || '').trim();
  if (leftUid && rightUid) return leftUid === rightUid;
  const leftId = executiveShowcaseEmployeeId(left);
  const rightId = executiveShowcaseEmployeeId(right);
  return Boolean(leftId && rightId && leftId === rightId);
}

export function isExecutiveShowcaseAccountReady(user: any) {
  const accountStatus = String(user?.accountStatus || '').trim().toLowerCase();
  return Boolean(user?.authUid || user?.hasAuthUid) || accountStatus === 'activated';
}

export function getExecutiveShowcaseConfigFromEmployee(user: any): ExecutiveShowcaseConfig {
  const source = user?.executiveShowcase?.features
    ? { features: user.executiveShowcase.features }
    : DEFAULT_EXECUTIVE_SHOWCASE_CONFIG;
  return normalizeExecutiveShowcaseConfig(source);
}

export function getAssignedExecutiveShowcaseConfig(user: any): ExecutiveShowcaseConfig | null {
  if (!user || isExecutiveShowcaseProtectedPrimaryOwner(user)) return null;
  if (String(user?.accessExperience || '').trim().toLowerCase() !== EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE) return null;
  if (user?.executiveShowcase?.enabled !== true) return null;
  const configuredDuration = Number(user?.executiveShowcase?.durationMinutes || EXECUTIVE_SHOWCASE_DURATION_MINUTES);
  if (configuredDuration !== EXECUTIVE_SHOWCASE_DURATION_MINUTES) return null;
  return getExecutiveShowcaseConfigFromEmployee(user);
}

export function isAssignedExecutiveShowcaseUser(user: any) {
  return Boolean(getAssignedExecutiveShowcaseConfig(user));
}
