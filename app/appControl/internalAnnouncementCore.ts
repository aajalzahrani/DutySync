import type { AppControlAdvertisement, AppControlPolicy } from './appControlTypes';

function timestampMillis(value: unknown) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof (value as any)?.toMillis === 'function') return Number((value as any).toMillis());
  if (typeof value === 'object') {
    const seconds = Number((value as any)?.seconds ?? (value as any)?._seconds);
    if (Number.isFinite(seconds)) return seconds * 1000;
  }
  const parsed = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}
export function selectRoutedAdvertisementIds(policy: AppControlPolicy | null, role: string) {
  const routing = policy?.advertisementIdsByRole || {};
  const normalizedRole = String(role || '').trim().toLowerCase();
  return Array.from(new Set([...(routing.all || []), ...(routing[normalizedRole] || [])])).slice(0, 20);
}

export function isEligibleInternalAnnouncement(
  advertisement: AppControlAdvertisement,
  input: Readonly<{ role: string; platform: string; placement: string; now?: number }>,
) {
  const role = String(input.role || '').trim().toLowerCase();
  const platform = String(input.platform || '').trim().toLowerCase();
  const now = input.now ?? Date.now();
  if (advertisement.status !== 'published') return false;
  if (!advertisement.platforms.includes(platform)) return false;
  if (!advertisement.placements.includes(input.placement)) return false;
  if (advertisement.allowedRoles.length && !advertisement.allowedRoles.includes(role)) return false;
  const startsAt = timestampMillis(advertisement.startsAt);
  const endsAt = timestampMillis(advertisement.endsAt);
  if (startsAt !== null && now < startsAt) return false;
  if (endsAt !== null && now >= endsAt) return false;
  return true;
}

export function sortInternalAnnouncements(advertisements: readonly AppControlAdvertisement[]) {
  return [...advertisements].sort((left, right) => {
    const priorityDifference = Number(right.priority || 0) - Number(left.priority || 0);
    return priorityDifference || left.id.localeCompare(right.id);
  });
}
