import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { PremiumCard } from '../DutySyncUI';
import { colors } from '../theme';
import AdaptiveGrid from '../components/AdaptiveGrid';
import type { OrienteeHubRecord, SpotCheckHistoryItem, TraineeSpotCheckSummary } from './educatorHubTypes';

export function EducatorHubHero({
  title,
  subtitle,
  eyebrow,
  onBack,
  actionLabel,
  onAction,
}: {
  title: string;
  subtitle: string;
  eyebrow: string;
  onBack?: () => void;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  return (
    <LinearGradient colors={['#071C38', '#0B2347', '#06172D']} style={s.hero}>
      <View style={s.heroTop}>
        {onBack ? (
          <TouchableOpacity onPress={onBack} style={s.backBtn} activeOpacity={0.84} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={s.backSpacer} />}
        <View style={s.heroSignal}>
          <View style={s.signalNode}><Ionicons name="person-outline" size={14} color="#DCE9FA" /></View>
          <View style={s.signalLine} />
          <View style={[s.signalNode, { backgroundColor: colors.coral }]}><Ionicons name="checkmark" size={14} color="#FFFFFF" /></View>
          <View style={s.signalLine} />
          <View style={[s.signalNode, { backgroundColor: '#2F7557' }]}><Ionicons name="trending-up-outline" size={14} color="#E8F8EF" /></View>
        </View>
      </View>
      <Text style={s.heroEyebrow}>{eyebrow}</Text>
      <Text style={[s.heroTitle, compact && s.heroTitleCompact]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.86}>{title}</Text>
      <Text style={[s.heroSubtitle, compact && s.heroSubtitleCompact]}>{subtitle}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity style={s.heroAction} onPress={onAction} activeOpacity={0.86} accessibilityRole="button">
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={s.heroActionText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </LinearGradient>
  );
}

export function SectionHeading({ title, subtitle, icon = 'sparkles-outline' }: { title: string; subtitle?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={s.sectionHeading}>
      <View style={s.sectionIcon}><Ionicons name={icon} size={18} color={colors.navy} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.sectionTitle}>{title}</Text>
        {!!subtitle && <Text style={s.sectionSubtitle}>{subtitle}</Text>}
      </View>
    </View>
  );
}

export function MetricStrip({ summary }: { summary: TraineeSpotCheckSummary | null }) {
  const metrics = [
    { value: summary?.spotCheckCount || 0, label: 'Checks', tone: '#EEF5FF', fg: '#3D6FA8' },
    { value: summary?.observedItemCount || 0, label: 'Observed', tone: '#EEF8F1', fg: '#2B7655' },
    { value: summary?.needsReviewCount || 0, label: 'Review', tone: '#FFF1EC', fg: '#B85247' },
  ];
  return (
    <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.metricRow}>
      {metrics.map((metric) => (
        <View key={metric.label} style={[s.metricCell, { backgroundColor: metric.tone }]}>
          <Text style={[s.metricValue, { color: metric.fg }]}>{metric.value}</Text>
          <Text style={s.metricLabel}>{metric.label}</Text>
        </View>
      ))}
    </AdaptiveGrid>
  );
}

export function TraineeCard({ trainee, summary, onOpen, onStart }: {
  trainee: OrienteeHubRecord;
  summary?: TraineeSpotCheckSummary | null;
  onOpen: () => void;
  onStart: () => void;
}) {
  const initial = (trainee.displayName || 'O').trim().slice(0, 1).toUpperCase();
  const coverage = Math.max(0, Math.min(100, Number(summary?.coveragePercent || 0)));
  return (
    <PremiumCard style={s.traineeCard}>
      <View style={s.traineeTop}>
        <View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View>
        <View style={s.traineeCopy}>
          <Text style={s.traineeName} numberOfLines={1}>{trainee.displayName || 'Orientee'}</Text>
          <Text style={s.traineeMeta} numberOfLines={1}>
            {trainee.orienteeId ? `ID ${trainee.orienteeId}` : 'Orientee'}{trainee.level ? ` · ${trainee.level}` : ''}
          </Text>
        </View>
        {trainee.orienteeActive ? <View style={s.activePill}><Text style={s.activePillText}>ACTIVE</Text></View> : null}
      </View>
      <MetricStrip summary={summary || null} />
      <View style={s.coverageHead}>
        <Text style={s.coverageLabel}>Assessment coverage</Text>
        <Text style={s.coverageValue}>{coverage}%</Text>
      </View>
      <View style={s.track}><View style={[s.fill, { width: `${coverage}%` as any }]} /></View>
      <AdaptiveGrid minItemWidth={128} maxColumns={2} gap={9} style={s.cardActions}>
        <TouchableOpacity style={s.secondaryBtn} onPress={onOpen} activeOpacity={0.84} accessibilityRole="button">
          <Text style={s.secondaryBtnText}>View progress</Text>
          <Ionicons name="arrow-forward" size={15} color={colors.navy} />
        </TouchableOpacity>
        <TouchableOpacity style={s.primaryBtn} onPress={onStart} activeOpacity={0.86} accessibilityRole="button">
          <Ionicons name="add" size={17} color="#FFFFFF" />
          <Text style={s.primaryBtnText}>Spot Check</Text>
        </TouchableOpacity>
      </AdaptiveGrid>
    </PremiumCard>
  );
}

export function CoverageCard({ summary }: { summary: TraineeSpotCheckSummary | null }) {
  const entries = Object.entries(summary?.domainCoverage || {});
  if (!entries.length) return null;
  return (
    <PremiumCard style={s.surfaceCard}>
      <View style={s.cardHeaderRow}>
        <View><Text style={s.cardEyebrow}>ASSESSMENT COVERAGE</Text><Text style={s.cardTitle}>Clinical exposure</Text></View>
        <Text style={s.bigPercent}>{summary?.coveragePercent || 0}%</Text>
      </View>
      <Text style={s.helperText}>Observed at least once. This is not a competency score.</Text>
      <View style={{ gap: 13, marginTop: 16 }}>
        {entries.map(([key, value]) => (
          <View key={key}>
            <View style={s.coverageHead}>
              <Text style={s.domainLabel}>{domainLabel(key)}</Text>
              <Text style={s.domainValue}>{value.observed}/{value.total} · {value.percent}%</Text>
            </View>
            <View style={s.track}><View style={[s.fill, { width: `${Math.max(0, Math.min(100, value.percent))}%` as any }]} /></View>
          </View>
        ))}
      </View>
    </PremiumCard>
  );
}

export function HistoryCard({ item, onPress }: { item: SpotCheckHistoryItem; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.86} accessibilityRole="button">
      <PremiumCard style={s.historyCard}>
        <View style={s.historyTop}>
          <View>
            <Text style={s.historyDate}>{formatDate(item.dateKey)}</Text>
            <Text style={s.historyMeta}>{[item.shift, item.section, item.unit].filter(Boolean).join(' · ') || 'Spot Check'}</Text>
          </View>
          <DecisionBadge decision={item.decision} />
        </View>
        <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.historyStats}>
          <View style={s.historyStat}><Text style={s.historyStatValue}>{item.doneCount}</Text><Text style={s.historyStatLabel}>Done</Text></View>
          <View style={s.historyStat}><Text style={[s.historyStatValue, { color: '#B85247' }]}>{item.reviewCount}</Text><Text style={s.historyStatLabel}>Review</Text></View>
          <View style={s.historyStat}><Text style={[s.historyStatValue, { color: '#3D6FA8' }]}>{item.workloadPercent}%</Text><Text style={s.historyStatLabel}>Workload</Text></View>
        </AdaptiveGrid>
        <View style={s.historyFooter}>
          <Text style={s.historyBy} numberOfLines={1}>{item.educatorName ? `Educator · ${item.educatorName}` : 'Submitted Spot Check'}</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.mutedText} />
        </View>
      </PremiumCard>
    </TouchableOpacity>
  );
}

export function DecisionBadge({ decision }: { decision: string }) {
  const approved = decision === 'approved';
  return (
    <View style={[s.decisionPill, approved ? s.decisionApproved : s.decisionRejected]}>
      <Ionicons name={approved ? 'checkmark-circle-outline' : 'close-circle-outline'} size={14} color={approved ? '#2B7655' : '#B43F38'} />
      <Text style={[s.decisionText, { color: approved ? '#2B7655' : '#B43F38' }]}>{approved ? 'APPROVED' : 'REJECTED'}</Text>
    </View>
  );
}

export function domainLabel(domainId: string) {
  const labels: Record<string, string> = {
    general: 'General',
    bedsideCheck: 'Bedside check',
    bloodGas: 'Blood Gas',
    labsAndCxr: 'Labs & CXR',
    oxygenTherapyAndPht: 'Oxygen Therapy & PHT',
    airwayAndVentilation: 'Airway & Mechanical Ventilation',
    procedures: 'Procedures',
    diseases: 'Diseases',
    medications: 'Medications',
    other: 'Other',
  };
  return labels[domainId] || domainId;
}

function formatDate(value: string) {
  const parsed = Date.parse(`${value}T12:00:00`);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

const s = StyleSheet.create({
  hero: { borderRadius: 30, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 22, minHeight: 188, overflow: 'hidden', marginBottom: 18, shadowColor: '#061B35', shadowOffset: { width: 0, height: 13 }, shadowOpacity: 0.15, shadowRadius: 28, elevation: 5 },
  heroTop: { minHeight: 38, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  backBtn: { width: 44, height: 44, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  backSpacer: { width: 44 },
  heroSignal: { flexDirection: 'row', alignItems: 'center' },
  signalNode: { width: 30, height: 30, borderRadius: 12, backgroundColor: 'rgba(78,121,189,0.42)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  signalLine: { width: 18, height: 2, backgroundColor: 'rgba(255,255,255,0.24)' },
  heroEyebrow: { color: '#AFC9EE', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.2, marginTop: 15 },
  heroTitle: { color: '#FFFFFF', fontSize: 28, lineHeight: 33, fontWeight: '900', letterSpacing: 0, marginTop: 4 },
  heroTitleCompact: { fontSize: 25, lineHeight: 30 },
  heroSubtitle: { color: '#D6E2F1', fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 5, maxWidth: 520 },
  heroSubtitleCompact: { fontSize: 12.5, lineHeight: 18 },
  heroAction: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.coral, paddingHorizontal: 15, borderRadius: 16, marginTop: 17 },
  heroActionText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 3, marginBottom: 10, paddingHorizontal: 2 },
  sectionIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', letterSpacing: 0 },
  sectionSubtitle: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  metricRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  metricCell: { flex: 1, minHeight: 64, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  metricValue: { fontSize: 20, lineHeight: 23, fontWeight: '900' },
  metricLabel: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800', marginTop: 2 },
  traineeCard: { marginBottom: 12 },
  traineeTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: { width: 48, height: 48, borderRadius: 18, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#5A4FC4', fontSize: 18, fontWeight: '900' },
  traineeCopy: { flex: 1, minWidth: 0 },
  traineeName: { color: colors.text, fontSize: 16.5, lineHeight: 21, fontWeight: '900' },
  traineeMeta: { color: colors.mutedText, fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 2 },
  activePill: { minHeight: 28, borderRadius: 999, backgroundColor: '#EEF8F1', paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  activePillText: { color: '#2B7655', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  coverageHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 14, marginBottom: 7 },
  coverageLabel: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  coverageValue: { color: '#5A4FC4', fontSize: 12.5, fontWeight: '900' },
  track: { height: 8, borderRadius: 99, backgroundColor: '#EEE9E2', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 99, backgroundColor: '#6651C7' },
  cardActions: { flexDirection: 'row', gap: 9, marginTop: 15 },
  secondaryBtn: { flex: 1, minHeight: 44, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFDFC', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  secondaryBtnText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  primaryBtn: { flex: 1, minHeight: 44, borderRadius: 16, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  surfaceCard: { marginBottom: 13 },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  cardEyebrow: { color: '#6651C7', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.0 },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginTop: 2 },
  bigPercent: { color: '#6651C7', fontSize: 25, fontWeight: '900', letterSpacing: 0 },
  helperText: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 5 },
  domainLabel: { color: colors.text, fontSize: 12.5, fontWeight: '800', flex: 1 },
  domainValue: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800' },
  historyCard: { marginBottom: 10 },
  historyTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' },
  historyDate: { color: colors.text, fontSize: 15.5, fontWeight: '900' },
  historyMeta: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 3 },
  decisionPill: { minHeight: 29, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 4 },
  decisionApproved: { backgroundColor: '#EEF8F1' },
  decisionRejected: { backgroundColor: '#FFF0EE' },
  decisionText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.35 },
  historyStats: { flexDirection: 'row', gap: 8, marginTop: 13 },
  historyStat: { flex: 1, minHeight: 55, borderRadius: 15, backgroundColor: '#FBF8F4', alignItems: 'center', justifyContent: 'center' },
  historyStatValue: { color: '#2B7655', fontSize: 17, fontWeight: '900' },
  historyStatLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 1 },
  historyFooter: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 9, borderTopWidth: 1, borderTopColor: '#F0ECE7', paddingTop: 8 },
  historyBy: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700', flex: 1 },
});
