export function isSystemSyncNotification(raw: any) {
  const type = String(raw?.type || raw?.targetType || '').trim().toLowerCase();
  const title = String(raw?.title || '').trim().toLowerCase();
  const message = String(raw?.message || raw?.body || '').trim().toLowerCase();

  return type === 'schedule_sync'
    || type === 'sync'
    || title.startsWith('schedule sync')
    || message.includes('deadline_exceeded')
    || message.includes('webhook')
    || message.includes('import is starting');
}

export function shouldShowUserAlert(raw: any) {
  return !isSystemSyncNotification(raw);
}
