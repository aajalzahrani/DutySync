export const EMPLOYEE_IDENTITY_SYNC_VERSION = 1;
export const INVALID_EMPLOYEE_ID_MESSAGE = 'Invalid Employee ID. Use ASCII letters A-Z and digits 0-9 only.';

export function canonicalEmployeeId(value: unknown): string {
  const normalized = String(value ?? '').trim().normalize('NFKC');
  if (!normalized) return '';
  if (!/^[A-Za-z0-9]+$/.test(normalized)) throw new Error(INVALID_EMPLOYEE_ID_MESSAGE);
  if (/^\d+$/.test(normalized)) return normalized.replace(/^0+(?=\d)/, '');
  return normalized.toUpperCase();
}

export function riyadhTodayIso(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function hasOwn(object: any, key: string): boolean {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

export function isEmployeeSourceEndDateActive(endDate: unknown, todayIso: string): boolean {
  const end = String(endDate || '').slice(0, 10);
  return !end || end >= todayIso;
}

export function evaluateEffectiveEmployeeAccess(employee: any, todayIso = riyadhTodayIso()): { allowed: boolean; reason: string; staffSourceActive?: boolean; orienteeSourceActive?: boolean; effectivePersonType?: 'staff' | 'orientee' | null; effectiveAccessEndDate?: string | null } {
  const overrides = employee?.manualOverrides || {};
  const staffProfile = employee?.staffProfile || null;
  const orienteeProfile = employee?.orienteeProfileSummary || null;
  const staffEndDate = hasOwn(overrides, 'lastWorkingDate') ? overrides.lastWorkingDate : staffProfile?.lastWorkingDate;
  const orienteeEndDate = hasOwn(overrides, 'finishDate') ? overrides.finishDate : orienteeProfile?.finishDate;
  const staffSourceActive = Boolean(staffProfile)
    && String(staffProfile?.status || '').trim().toLowerCase() === 'active'
    && isEmployeeSourceEndDateActive(staffEndDate, todayIso);
  const orienteeSourceActive = Boolean(orienteeProfile) && isEmployeeSourceEndDateActive(orienteeEndDate, todayIso);
  const effectivePersonType = staffSourceActive ? 'staff' : orienteeSourceActive ? 'orientee' : null;
  const effectiveAccessEndDate = effectivePersonType === 'staff' ? staffEndDate || null : effectivePersonType === 'orientee' ? orienteeEndDate || null : null;

  if (employee?.isActive === false || employee?.accessApproved === false || employee?.manuallyDisabled === true) {
    return { allowed: false, reason: 'manual_disabled', staffSourceActive, orienteeSourceActive, effectivePersonType, effectiveAccessEndDate };
  }

  const hasSourceMetadata = Number(employee?.identitySyncVersion || 0) >= EMPLOYEE_IDENTITY_SYNC_VERSION
    || typeof employee?.staffSourceActive === 'boolean'
    || typeof employee?.orienteeSourceActive === 'boolean'
    || Object.prototype.hasOwnProperty.call(employee || {}, 'effectivePersonType');
  if (!hasSourceMetadata) return { allowed: employee?.staffActive !== false, reason: employee?.staffActive === false ? 'legacy_inactive' : 'legacy_allowed' };
  return { allowed: Boolean(effectivePersonType), reason: effectivePersonType ? 'source_active' : 'source_expired', staffSourceActive, orienteeSourceActive, effectivePersonType, effectiveAccessEndDate };
}
