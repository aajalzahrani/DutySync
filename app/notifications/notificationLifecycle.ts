export const NOTIFICATION_HANDLED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function notificationEntityBelongsToUser(entity: any, employeeId: string, role: string, collectionName: string) {
  const canonicalRole = String(role || '').trim().toLowerCase();
  if (collectionName === 'accessRequests') {
    return ['owner', 'operation'].includes(canonicalRole);
  }
  if (collectionName === 'shiftEvents' || collectionName === 'educationalActivities') {
    return true;
  }
  if (['owner', 'operation'].includes(canonicalRole)) return true;

  const candidates = [
    entity?.employeeId,
    entity?.employeeIdNormalized,
    entity?.userId,
    entity?.fromUserId,
    entity?.toUserId,
    entity?.requesterEmployeeId,
    entity?.recipientEmployeeId,
    entity?.lineManagerId,
    entity?.lineManagerEmployeeId,
    entity?.supervisorEmployeeId,
  ].map((value) => String(value ?? '').trim()).filter(Boolean);
  return candidates.includes(String(employeeId || '').trim());
}

