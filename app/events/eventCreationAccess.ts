export type EventPrefillAccessResult = Readonly<{
  allowed: boolean;
  pending: boolean;
  message: string;
}>;

function canonicalEmployeeId(value: unknown) {
  const raw = String(value || '').trim();
  const normalized = raw.replace(/^0+/, '');
  return normalized || (raw ? '0' : '');
}

export function resolveEventPrefillAccess(input: {
  employeeId?: unknown;
  allowedEmployeeIds?: readonly unknown[];
  scopeReady?: boolean;
}): EventPrefillAccessResult {
  if (input.scopeReady === false) {
    return { allowed: false, pending: true, message: '' };
  }
  if (!Array.isArray(input.allowedEmployeeIds)) {
    return { allowed: true, pending: false, message: '' };
  }
  const employeeId = canonicalEmployeeId(input.employeeId);
  const allowed = new Set(input.allowedEmployeeIds.map(canonicalEmployeeId).filter(Boolean));
  if (employeeId && allowed.has(employeeId)) {
    return { allowed: true, pending: false, message: '' };
  }
  return {
    allowed: false,
    pending: false,
    message: 'This employee is outside your current Event access scope.',
  };
}

export function isEventCreationAccessMutationCode(value: unknown) {
  const code = String(value || '').trim().toLowerCase();
  return code === 'scope_denied' || code === 'not_allowed';
}
