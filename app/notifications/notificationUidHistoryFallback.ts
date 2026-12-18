// Retired API: no Firebase import, query, or recovery path is permitted.
export const UID_HISTORY_CURSOR_PREFIX = 'uid-history:v1:';
export function createUidNotificationHistoryReader() {
  return async (_cursor: string | null): Promise<never> => { throw new Error('Please update DutySync to continue.'); };
}
export async function resolveUidNotificationRecord(_notificationId: string): Promise<never> {
  throw new Error('Please update DutySync to continue.');
}
