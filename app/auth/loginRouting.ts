export const DEFAULT_EMAIL_DOMAIN = 'kfmc.med.sa';

export function normalizeLoginEmail(value: string) {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.includes('@') ? trimmed : `${trimmed}@${DEFAULT_EMAIL_DOMAIN}`;
}

export function getPostLoginDestination(user: any, platform: string) {
  const role = String(user?.role || '').trim().toLowerCase();
  if (platform === 'web' && ['owner', 'operation', 'line_manager'].includes(role)) {
    return { name: 'OperationsPortal', params: { user } };
  }
  return { name: 'MainTabs', params: { user, screen: 'HomeTab' } };
}
