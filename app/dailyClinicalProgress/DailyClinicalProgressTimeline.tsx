import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import Ionicons from '../icons/DutySyncIonicons';
import { PremiumCard } from '../DutySyncUI';
import { colors } from '../theme';
import type { DailyClinicalTimelineEvent } from './dailyClinicalProgressTypes';

type Props = {
  timeline?: DailyClinicalTimelineEvent[];
  title?: string;
  compact?: boolean;
};

function formatWhen(value: number) {
  if (!value) return 'Time unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function actorLabel(event: DailyClinicalTimelineEvent) {
  if (event.actorRole === 'system') return 'Status update';
  return event.actorName || (event.actorRole === 'orientee' ? 'Orientee' : event.actorRole === 'preceptor' ? 'Preceptor' : 'Educator');
}

function actorIcon(event: DailyClinicalTimelineEvent) {
  if (event.actorRole === 'system') return 'sparkles-outline';
  if (event.actorRole === 'orientee') return 'person-outline';
  if (event.actorRole === 'preceptor') return 'medkit-outline';
  return 'school-outline';
}


function friendlyActionLabel(event: DailyClinicalTimelineEvent) {
  if (event.action === 'system_resubmitted_preceptor') return 'Returned to Preceptor review';
  if (event.action === 'system_forwarded_educator') return 'Moved to Educator review';
  return event.actionLabel || event.action || 'Progress updated';
}

function friendlySystemMessage(event: DailyClinicalTimelineEvent) {
  if (event.action === 'system_resubmitted_preceptor') return 'Returned to Preceptor review after 48 hours.';
  if (event.action === 'system_forwarded_educator') return 'Moved to Educator review after 48 hours.';
  return event.systemReason || '';
}

function friendlySummary(value: string) {
  if (value === 'No content changes') return 'No changes to the entry';
  return value;
}

function friendlySection(value: string) {
  if (value === 'Preceptor verification' || value === 'Preceptor rating') return 'Preceptor review';
  return value;
}

function actionTone(event: DailyClinicalTimelineEvent) {
  if (event.actorRole === 'system') return { icon: '#5C4FC9', bg: '#F1EEFF', rail: '#CFC7F6' };
  if (event.action.includes('return')) return { icon: '#B65B47', bg: '#FFF0EA', rail: '#EFCBBB' };
  if (event.action.includes('approved') || event.statusTo === 'finalized') return { icon: '#2F7659', bg: '#EAF6F0', rail: '#BEDFCF' };
  return { icon: '#17677A', bg: '#E8F4F4', rail: '#B8DCDD' };
}

export default function DailyClinicalProgressTimeline({ timeline = [], title = 'Progress timeline', compact = false }: Props) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.clinicalTimeline);
  const s = appearance.styles;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const events = useMemo(() => [...timeline].sort((a, b) => a.atMs - b.atMs || a.revision - b.revision), [timeline]);

  return (
    <PremiumCard style={s.card}>
      <View style={s.head}>
        <View style={s.headIcon}><Ionicons name="git-branch-outline" size={19} color={appearance.color("#6651C7", 'info')} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.kicker}>PROGRESS HISTORY</Text>
          <Text style={s.title}>{title}</Text>
          <Text style={s.copy}>See each step and any updates made along the way.</Text>
        </View>
      </View>

      {!events.length ? <Text style={s.empty}>Updates will appear here as this entry moves through review.</Text> : events.map((event, index) => {
        const tone = actionTone(event);
        const open = expanded[event.id] === true;
        const hasDetails = (event.changes?.length || 0) > 0 || !!event.returnReason || !!event.systemReason;
        return (
          <View key={event.id || `${event.revision}-${event.atMs}`} style={s.eventWrap}>
            <View style={s.railCol}>
              <View style={[s.dot, { backgroundColor: tone.bg }]}><Ionicons name={actorIcon(event) as any} size={15} color={tone.icon} /></View>
              {index < events.length - 1 ? <View style={[s.rail, { backgroundColor: tone.rail }]} /> : null}
            </View>
            <View style={[s.eventCard, compact && s.eventCardCompact]}>
              <View style={s.eventTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.action} numberOfLines={2}>{friendlyActionLabel(event)}</Text>
                  <Text style={s.meta}>{actorLabel(event)} · {formatWhen(event.atMs)}</Text>
                </View>
              </View>

              <View style={s.summaryStack}>
                {(event.changeSummary?.length ? event.changeSummary : ['No changes to the entry']).slice(0, 4).map((value, summaryIndex) => (
                  <View key={`${event.id}-summary-${summaryIndex}`} style={s.summaryRow}>
                    <View style={s.summaryDot} />
                    <Text style={s.summaryText}>{friendlySummary(value)}</Text>
                  </View>
                ))}
              </View>

              {event.returnReason ? <View style={s.reasonBox}><Text style={s.reasonLabel}>WHY IT WAS RETURNED</Text><Text style={s.reasonText}>{event.returnReason}</Text></View> : null}
              {event.systemReason ? <View style={s.systemBox}><Ionicons name="timer-outline" size={14} color={appearance.color("#5C4FC9", 'info')} /><Text style={s.systemText}>{friendlySystemMessage(event)}</Text></View> : null}

              {hasDetails ? (
                <TouchableOpacity
                  style={s.detailsButton}
                  onPress={() => setExpanded((current) => ({ ...current, [event.id]: !open }))}
                  activeOpacity={0.84}
                >
                  <Text style={s.detailsText}>{open ? 'Hide updates' : 'See updates'}</Text>
                  <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={appearance.color("#6651C7", 'info')} />
                </TouchableOpacity>
              ) : null}

              {open && event.changes?.length ? (
                <View style={s.changes}>
                  {event.baselineAvailable === false ? <Text style={s.baselineNote}>Detailed updates are not available for this earlier step.</Text> : null}
                  {event.changes.map((change, changeIndex) => (
                    <View key={`${event.id}-change-${changeIndex}`} style={s.changeRow}>
                      <Text style={s.changeSection}>{friendlySection(change.section)}</Text>
                      <Text style={s.changeLabel}>{change.label}</Text>
                      <View style={s.diffRow}>
                        <Text style={s.before} numberOfLines={3}>{change.before || 'Not recorded'}</Text>
                        <Ionicons name="arrow-forward" size={13} color={appearance.color("#9AA3AD", 'secondary')} />
                        <Text style={s.after} numberOfLines={3}>{change.after || 'Not recorded'}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </PremiumCard>
  );
}

const baseReviewedStyles = StyleSheet.create({
  card: { overflow: 'hidden' },
  head: { flexDirection: 'row', gap: 11, alignItems: 'flex-start', marginBottom: 8 },
  headIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#F1EEFF', alignItems: 'center', justifyContent: 'center' },
  kicker: { color: '#6651C7', fontSize: 9.5, fontWeight: '900', letterSpacing: .9 },
  title: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 2 },
  copy: { color: colors.mutedText, fontSize: 10.5, lineHeight: 15, fontWeight: '600', marginTop: 4 },
  empty: { color: colors.mutedText, fontSize: 11, lineHeight: 16, fontWeight: '700', paddingVertical: 12 },
  eventWrap: { flexDirection: 'row', alignItems: 'stretch', marginTop: 9 },
  railCol: { width: 38, alignItems: 'center' },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  rail: { width: 2, flex: 1, minHeight: 24, marginTop: 4, borderRadius: 2, opacity: .8 },
  eventCard: { flex: 1, minWidth: 0, borderRadius: 19, borderWidth: 1, borderColor: '#E8EBEF', backgroundColor: '#FBFCFD', padding: 12, marginBottom: 4 },
  eventCardCompact: { paddingHorizontal: 10 },
  eventTop: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  action: { color: colors.text, fontSize: 11.7, lineHeight: 16, fontWeight: '900' },
  meta: { color: colors.mutedText, fontSize: 9.7, lineHeight: 14, fontWeight: '700', marginTop: 3 },
  summaryStack: { gap: 4, marginTop: 9 },
  summaryRow: { flexDirection: 'row', gap: 7, alignItems: 'flex-start' },
  summaryDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#17677A', marginTop: 5 },
  summaryText: { flex: 1, color: '#42535F', fontSize: 10.2, lineHeight: 14.5, fontWeight: '700' },
  reasonBox: { borderRadius: 13, backgroundColor: '#FFF5F0', borderWidth: 1, borderColor: '#F0D8CC', padding: 9, marginTop: 9 },
  reasonLabel: { color: '#A85543', fontSize: 8.6, fontWeight: '900', letterSpacing: .7 },
  reasonText: { color: '#775C55', fontSize: 10.2, lineHeight: 15, fontWeight: '700', marginTop: 4 },
  systemBox: { borderRadius: 13, backgroundColor: '#F5F2FF', padding: 9, marginTop: 9, flexDirection: 'row', gap: 7, alignItems: 'flex-start' },
  systemText: { flex: 1, color: '#5F5790', fontSize: 10, lineHeight: 14.5, fontWeight: '700' },
  detailsButton: { minHeight: 34, marginTop: 8, borderRadius: 12, backgroundColor: '#F4F1FF', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detailsText: { color: '#6651C7', fontSize: 9.8, fontWeight: '900' },
  changes: { borderTopWidth: 1, borderTopColor: '#E8EBEF', marginTop: 9, paddingTop: 3 },
  baselineNote: { color: '#8C779A', fontSize: 9.5, lineHeight: 14, fontWeight: '700', marginVertical: 7 },
  changeRow: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#EEF0F2' },
  changeSection: { color: '#8A929A', fontSize: 8.4, fontWeight: '900', letterSpacing: .55, textTransform: 'uppercase' },
  changeLabel: { color: colors.text, fontSize: 10.5, lineHeight: 14, fontWeight: '900', marginTop: 2 },
  diffRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7 },
  before: { flex: 1, color: '#8A5A55', fontSize: 9.6, lineHeight: 13, fontWeight: '700', backgroundColor: '#FFF3F1', borderRadius: 9, padding: 7 },
  after: { flex: 1, color: '#2F6E57', fontSize: 9.6, lineHeight: 13, fontWeight: '800', backgroundColor: '#ECF8F1', borderRadius: 9, padding: 7 },
});
