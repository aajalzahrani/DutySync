import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import Ionicons from '../icons/DutySyncIonicons';
import type { TraineeEventItem } from './educatorHubTypes';

export function matchTraineeEvent(
  events: TraineeEventItem[] | null | undefined,
  identity: { directoryId?: string; orienteeId?: string },
) {
  const directoryId = String(identity?.directoryId || '').trim().toLowerCase();
  const orienteeId = String(identity?.orienteeId || '').trim().replace(/^0+(?=\d)/, '').toLowerCase();
  return (Array.isArray(events) ? events : []).find((event) => {
    const eventDirectoryId = String(event?.directoryId || '').trim().toLowerCase();
    const eventOrienteeId = String(event?.orienteeId || '').trim().replace(/^0+(?=\d)/, '').toLowerCase();
    return (!!directoryId && eventDirectoryId === directoryId) || (!!orienteeId && eventOrienteeId === orienteeId);
  }) || null;
}

function tone(event: TraineeEventItem) {
  if (event.impactKind === 'unavailable') return { bg: '#FFF0EE', fg: '#B4483E', icon: 'calendar-outline' };
  if (event.impactKind === 'code_change') return { bg: '#F0EDFF', fg: '#6651C7', icon: 'swap-horizontal-outline' };
  if (event.impactKind === 'timing') return { bg: '#FFF5E4', fg: '#9A6500', icon: 'time-outline' };
  if (event.impactKind === 'support') return { bg: '#EAF6EF', fg: '#2B7655', icon: 'add-circle-outline' };
  return { bg: '#EEF5FF', fg: '#3D6FA8', icon: 'calendar-outline' };
}

export function TraineeEventBadge({ event, compact = false }: { event?: TraineeEventItem | null; compact?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEventBadge);
  const s = appearance.styles;
  if (!event || event.status === 'cancelled') return null;
  const palette = tone(event);
  const detail = event.impactKind === 'code_change' && event.newShiftCode
    ? ` · ${event.newShiftCode}`
    : event.hours > 0
      ? ` · ${event.hours}h`
      : '';
  return <View style={[s.pill, compact && s.pillCompact, { backgroundColor: appearance.color(palette.bg, event.impactKind === 'unavailable' ? 'dangerSoft' : event.impactKind === 'code_change' ? 'violetSoft' : event.impactKind === 'timing' ? 'warningSoft' : event.impactKind === 'support' ? 'successSoft' : 'infoSoft') }]}><Ionicons name={palette.icon as any} size={compact ? 11 : 12} color={appearance.color(palette.fg, event.impactKind === 'unavailable' ? 'danger' : event.impactKind === 'code_change' ? 'violet' : event.impactKind === 'timing' ? 'warning' : event.impactKind === 'support' ? 'success' : 'info')} /><Text numberOfLines={1} style={[s.text, compact && s.textCompact, { color: appearance.color(palette.fg, event.impactKind === 'unavailable' ? 'danger' : event.impactKind === 'code_change' ? 'violet' : event.impactKind === 'timing' ? 'warning' : event.impactKind === 'support' ? 'success' : 'info') }]}>{event.eventTypeLabel}{detail}</Text></View>;
}

const baseReviewedStyles = StyleSheet.create({
  pill: { alignSelf: 'flex-start', minHeight: 25, maxWidth: '100%', borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, marginTop: 5 },
  pillCompact: { minHeight: 22, paddingHorizontal: 6, marginTop: 3 },
  text: { flexShrink: 1, fontSize: 9.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.1 },
  textCompact: { fontSize: 8.7, lineHeight: 12 },
});
