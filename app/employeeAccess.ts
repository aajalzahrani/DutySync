export const EMPLOYEE_IDENTITY_SYNC_VERSION = 1;
export const INVALID_EMPLOYEE_ID_MESSAGE = 'Invalid Employee ID. Use ASCII letters A-Z and digits 0-9 only.';

export type EmployeeManualOverrides = {
  fullName?: string;
  email?: string;
  lastWorkingDate?: string | null;
  startDate?: string | null;
  finishDate?: string | null;
  [key: string]: any;
};

export type EmployeeSourceAccess = {
  staffSourceActive: boolean;
  orienteeSourceActive: boolean;
  orienteeSourceNotStarted: boolean;
  effectivePersonType: 'staff' | 'orientee' | null;
  effectiveStaffEndDate: string | null;
  effectiveOrienteeStartDate: string | null;
  effectiveOrienteeFinishDate: string | null;
  effectiveAccessStartDate: string | null;
  effectiveAccessEndDate: string | null;
  effectiveAccessActive: boolean;
};

export type EffectiveEmployeeAccess = EmployeeSourceAccess & {
  allowed: boolean;
  reason: string;
};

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

export function normalizeEmployeeIsoDate(value: unknown): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const iso = text.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

export function normalizeEmployeeEmail(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export function normalizeEmployeeName(value: unknown): string {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function employeeNameKey(value: unknown): string {
  return normalizeEmployeeName(value).toLowerCase();
}

export function formatEmployeeIsoDate(value: unknown): string {
  const iso = normalizeEmployeeIsoDate(value);
  if (!iso) return '';
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function hasOwn(object: any, key: string): boolean {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
}

function overrideValue(overrides: EmployeeManualOverrides, key: keyof EmployeeManualOverrides, fallback: unknown): unknown {
  return hasOwn(overrides, String(key)) ? overrides[key] : fallback;
}

export function isEmployeeSourceStartDateActive(startDate: unknown, todayIso: string): boolean {
  const start = normalizeEmployeeIsoDate(startDate);
  return !start || start <= todayIso;
}

export function isEmployeeSourceEndDateActive(endDate: unknown, todayIso: string): boolean {
  const end = normalizeEmployeeIsoDate(endDate);
  return !end || end >= todayIso;
}

export function resolveEmployeeSourceAccess(
  employee: any,
  manualOverrides: EmployeeManualOverrides = employee?.manualOverrides || {},
  todayIso = riyadhTodayIso()
): EmployeeSourceAccess {
  const staffProfile = employee?.staffProfile || null;
  const orienteeProfile = employee?.orienteeProfileSummary || null;
  const staffEndDate = normalizeEmployeeIsoDate(overrideValue(manualOverrides, 'lastWorkingDate', staffProfile?.lastWorkingDate));
  const orienteeStartDate = normalizeEmployeeIsoDate(overrideValue(manualOverrides, 'startDate', orienteeProfile?.startDate));
  const orienteeFinishDate = normalizeEmployeeIsoDate(overrideValue(manualOverrides, 'finishDate', orienteeProfile?.finishDate));

  const staffSourceActive = Boolean(staffProfile)
    && String(staffProfile?.status || '').trim().toLowerCase() === 'active'
    && isEmployeeSourceEndDateActive(staffEndDate, todayIso);
  const orienteeStarted = Boolean(orienteeProfile) && isEmployeeSourceStartDateActive(orienteeStartDate, todayIso);
  const orienteeSourceNotStarted = Boolean(orienteeProfile) && !orienteeStarted;
  const orienteeSourceActive = Boolean(orienteeProfile)
    && orienteeStarted
    && isEmployeeSourceEndDateActive(orienteeFinishDate, todayIso);
  const effectivePersonType = staffSourceActive ? 'staff' : orienteeSourceActive ? 'orientee' : null;

  let effectiveAccessStartDate: string | null = null;
  let effectiveAccessEndDate: string | null = null;
  if (staffSourceActive) {
    effectiveAccessEndDate = staffEndDate;
  } else if (orienteeSourceActive || orienteeSourceNotStarted) {
    effectiveAccessStartDate = orienteeStartDate;
    effectiveAccessEndDate = orienteeFinishDate;
  } else if (staffProfile) {
    effectiveAccessEndDate = staffEndDate;
  } else if (orienteeProfile) {
    effectiveAccessStartDate = orienteeStartDate;
    effectiveAccessEndDate = orienteeFinishDate;
  }

  return {
    staffSourceActive,
    orienteeSourceActive,
    orienteeSourceNotStarted,
    effectivePersonType,
    effectiveStaffEndDate: staffEndDate,
    effectiveOrienteeStartDate: orienteeStartDate,
    effectiveOrienteeFinishDate: orienteeFinishDate,
    effectiveAccessStartDate,
    effectiveAccessEndDate,
    effectiveAccessActive: Boolean(effectivePersonType),
  };
}

export function evaluateEffectiveEmployeeAccess(employee: any, todayIso = riyadhTodayIso()): EffectiveEmployeeAccess {
  const source = resolveEmployeeSourceAccess(employee, employee?.manualOverrides || {}, todayIso);

  if (employee?.isActive === false || employee?.accessApproved === false || employee?.manuallyDisabled === true) {
    return { allowed: false, reason: 'manual_disabled', ...source };
  }

  const hasSourceMetadata = Number(employee?.identitySyncVersion || 0) >= EMPLOYEE_IDENTITY_SYNC_VERSION
    || typeof employee?.staffSourceActive === 'boolean'
    || typeof employee?.orienteeSourceActive === 'boolean'
    || Object.prototype.hasOwnProperty.call(employee || {}, 'effectivePersonType');
  if (!hasSourceMetadata) {
    const allowed = employee?.staffActive !== false;
    return {
      allowed,
      reason: allowed ? 'legacy_allowed' : 'legacy_inactive',
      ...source,
    };
  }

  if (source.effectiveAccessActive) return { allowed: true, reason: 'source_active', ...source };
  if (source.orienteeSourceNotStarted && !source.staffSourceActive) return { allowed: false, reason: 'source_not_started', ...source };
  return { allowed: false, reason: 'source_expired', ...source };
}

function chooseImportedIdentity(employee: any, source: EmployeeSourceAccess): { fullName: string; email: string } {
  const staffName = normalizeEmployeeName(employee?.staffProfile?.displayName);
  const staffEmail = normalizeEmployeeEmail(employee?.staffProfile?.email);
  const orienteeName = normalizeEmployeeName(employee?.orienteeProfileSummary?.displayName || employee?.orienteeProfileSummary?.fullName);
  const orienteeEmail = normalizeEmployeeEmail(employee?.orienteeProfileSummary?.kfmcEmail || employee?.orienteeProfileSummary?.email);

  if (source.staffSourceActive && (staffName || staffEmail)) return { fullName: staffName, email: staffEmail };
  if (source.orienteeSourceActive && (orienteeName || orienteeEmail)) return { fullName: orienteeName, email: orienteeEmail };
  if (staffName || staffEmail) return { fullName: staffName, email: staffEmail };
  if (orienteeName || orienteeEmail) return { fullName: orienteeName, email: orienteeEmail };
  return {
    fullName: normalizeEmployeeName(employee?.fullName || employee?.employeeName),
    email: normalizeEmployeeEmail(employee?.email),
  };
}

export function getEmployeeSourceView(employee: any, todayIso = riyadhTodayIso()) {
  const manualOverrides: EmployeeManualOverrides = { ...(employee?.manualOverrides || {}) };
  const source = resolveEmployeeSourceAccess(employee, manualOverrides, todayIso);
  const importedIdentity = chooseImportedIdentity(employee, source);
  const staffImportedName = normalizeEmployeeName(employee?.staffProfile?.displayName);
  const staffImportedEmail = normalizeEmployeeEmail(employee?.staffProfile?.email);
  const orienteeImportedName = normalizeEmployeeName(employee?.orienteeProfileSummary?.displayName || employee?.orienteeProfileSummary?.fullName);
  const orienteeImportedEmail = normalizeEmployeeEmail(employee?.orienteeProfileSummary?.kfmcEmail || employee?.orienteeProfileSummary?.email);
  const effectiveFullName = normalizeEmployeeName(hasOwn(manualOverrides, 'fullName') ? manualOverrides.fullName : importedIdentity.fullName || employee?.fullName || employee?.employeeName);
  const effectiveEmail = normalizeEmployeeEmail(hasOwn(manualOverrides, 'email') ? manualOverrides.email : importedIdentity.email || employee?.email);
  const hasStaffSource = Boolean(employee?.staffProfile);
  const hasOrienteeSource = Boolean(employee?.orienteeProfileSummary);
  const sourceType = hasStaffSource && hasOrienteeSource
    ? 'Staff + Orientee'
    : hasStaffSource
      ? 'Staff Data'
      : hasOrienteeSource
        ? 'Orientee Data'
        : 'Manual Record';

  let accessStatus = 'Active';
  const access = evaluateEffectiveEmployeeAccess(employee, todayIso);
  if (employee?.isActive === false || employee?.manuallyDisabled === true) accessStatus = 'Manually Disabled';
  else if (employee?.accessApproved === false) accessStatus = 'Access Not Approved';
  else if (access.reason === 'source_not_started' && source.effectiveOrienteeStartDate) accessStatus = `Starts on ${formatEmployeeIsoDate(source.effectiveOrienteeStartDate)}`;
  else if (source.staffSourceActive) accessStatus = 'Active — Staff';
  else if (source.orienteeSourceActive) accessStatus = 'Active — Orientee';
  else if (access.reason === 'source_expired') accessStatus = source.effectiveAccessEndDate ? `Expired after ${formatEmployeeIsoDate(source.effectiveAccessEndDate)}` : 'Expired';
  else if (!hasStaffSource && !hasOrienteeSource) accessStatus = employee?.isActive === false ? 'Manually Disabled' : 'Active — Manual Record';

  return {
    ...source,
    sourceType,
    accessStatus,
    hasStaffSource,
    hasOrienteeSource,
    staffImportedName,
    staffImportedEmail,
    orienteeImportedName,
    orienteeImportedEmail,
    importedFullName: importedIdentity.fullName,
    importedEmail: importedIdentity.email,
    overrideFullName: hasOwn(manualOverrides, 'fullName') ? normalizeEmployeeName(manualOverrides.fullName) : '',
    overrideEmail: hasOwn(manualOverrides, 'email') ? normalizeEmployeeEmail(manualOverrides.email) : '',
    importedLastWorkingDate: normalizeEmployeeIsoDate(employee?.staffProfile?.lastWorkingDate),
    importedStartDate: normalizeEmployeeIsoDate(employee?.orienteeProfileSummary?.startDate),
    importedFinishDate: normalizeEmployeeIsoDate(employee?.orienteeProfileSummary?.finishDate),
    overrideLastWorkingDate: hasOwn(manualOverrides, 'lastWorkingDate') ? normalizeEmployeeIsoDate(manualOverrides.lastWorkingDate) : undefined,
    overrideStartDate: hasOwn(manualOverrides, 'startDate') ? normalizeEmployeeIsoDate(manualOverrides.startDate) : undefined,
    overrideFinishDate: hasOwn(manualOverrides, 'finishDate') ? normalizeEmployeeIsoDate(manualOverrides.finishDate) : undefined,
    effectiveFullName,
    effectiveEmail,
    manualOverrides,
  };
}

export function resolveEffectiveEmployeeFields(
  employee: any,
  manualOverrides: EmployeeManualOverrides,
  todayIso = riyadhTodayIso()
) {
  const nextEmployee = { ...(employee || {}), manualOverrides: { ...(manualOverrides || {}) } };
  const view = getEmployeeSourceView(nextEmployee, todayIso);
  return {
    fullName: view.effectiveFullName,
    employeeName: view.effectiveFullName,
    fullNameKey: employeeNameKey(view.effectiveFullName),
    employeeNameKey: employeeNameKey(view.effectiveFullName),
    email: view.effectiveEmail,
    staffActive: view.effectiveAccessActive,
    staffSourceActive: view.staffSourceActive,
    orienteeSourceActive: view.orienteeSourceActive,
    effectivePersonType: view.effectivePersonType,
    effectiveAccessStartDate: view.effectiveAccessStartDate,
    effectiveAccessEndDate: view.effectiveAccessEndDate,
    effectiveAccessActive: view.effectiveAccessActive,
    manualOverrides: { ...(manualOverrides || {}) },
  };
}
