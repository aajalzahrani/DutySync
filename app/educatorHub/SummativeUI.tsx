import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import AdaptiveGrid from '../components/AdaptiveGrid';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import {
  formatSummativePercentage,
  SUMMATIVE_CRITERIA,
  SUMMATIVE_RATING_LABELS,
  type SummativeRating,
} from './summativeTemplateV1';
import type { SummativeCenterItem, SummativeReviewHistoryEntry, SummativeStatus } from './summativeTypes';
import { TraineeEventBadge } from './TraineeEventBadge';

export function formatSummativeDate(value: string) {
  const parsed = Date.parse(`${String(value || '')}T12:00:00`);
  if (!Number.isFinite(parsed)) return value || '—';
  return new Date(parsed).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatTimelineTime(value: number) {
  const n = Number(value || 0); if (!n) return '';
  try { return new Date(n).toLocaleString('en-US', { timeZone: 'Asia/Riyadh', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; }
}

export function statusLabel(status: SummativeStatus | string) {
  if (status === 'pending_trainee_review') return 'Awaiting Orientee';
  if (status === 'pending_final_approval') return 'Final Approval';
  if (status === 'review_requested') return 'Review Requested';
  if (status === 'finalized') return 'Approved';
  if (status === 'rejected') return 'Rejected';
  return 'Evaluation';
}

function statusTone(status: string) {
  if (status === 'finalized') return { bg: '#EAF6EF', fg: '#2B7655', icon: 'checkmark-circle-outline' };
  if (status === 'rejected') return { bg: '#FCEBEC', fg: '#A5363F', icon: 'close-circle-outline' };
  if (status === 'review_requested') return { bg: '#FFF0EE', fg: '#B4483E', icon: 'alert-circle-outline' };
  if (status === 'pending_final_approval') return { bg: '#F1EEFF', fg: '#6651C7', icon: 'ribbon-outline' };
  return { bg: '#FFF5E4', fg: '#9A6500', icon: 'hourglass-outline' };
}

export function SummativeStatusPill({ status }: { status: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  const tone = statusTone(status);
  return <View style={[s.statusPill, { backgroundColor: tone.bg }]}><Ionicons name={tone.icon as any} size={13} color={tone.fg} /><Text style={[s.statusText, { color: tone.fg }]}>{statusLabel(status)}</Text></View>;
}

export function EvaluationCenterHero({ pending, finalApproval, reviewRequested, rejected = 0 }: { pending: number; finalApproval: number; reviewRequested: number; rejected?: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  return (
    <LinearGradient colors={['#071C38', '#0B2347', '#06172D']} style={s.centerHero}>
      <View style={s.centerOrbA} /><View style={s.centerOrbB} />
      <View style={s.centerHeroTop}><View style={s.centerHeroIcon}><Ionicons name="ribbon-outline" size={24} color="#FFFFFF" /></View><View style={s.livePill}><View style={s.liveDot} /><Text style={s.liveText}>SUMMATIVE</Text></View></View>
      <Text style={s.heroKicker}>EVALUATION CENTER</Text><Text style={s.heroTitle}>Orientee Reviews</Text>
      <AdaptiveGrid minItemWidth={76} maxColumns={4} gap={7} style={s.heroMetrics}>
        <HeroMetric value={pending} label="ORIENTEE" />
        <HeroMetric value={finalApproval} label="FINAL" />
        <HeroMetric value={reviewRequested} label="REVIEW" alert={reviewRequested > 0} />
        <HeroMetric value={rejected} label="REJECTED" alert={rejected > 0} />
      </AdaptiveGrid>
    </LinearGradient>
  );
}

function HeroMetric({ value, label, alert }: { value: number; label: string; alert?: boolean }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  return <View style={[s.heroMetric, alert && s.heroMetricAlert]}><Text style={s.heroMetricValue}>{value}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={s.heroMetricLabel}>{label}</Text></View>;
}

export function CenterItemCard({ item, onPress }: { item: SummativeCenterItem; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel={`${item.traineeName}. ${statusLabel(item.status)}`} style={s.itemTouch}>
      <View style={s.itemCard}>
        <View style={s.itemAvatar}><Text style={s.itemAvatarText}>{String(item.traineeName || 'T').trim().slice(0, 1).toUpperCase()}</Text></View>
        <View style={s.itemBody}><View style={s.itemHead}><Text numberOfLines={1} style={s.itemName}>{item.traineeName || 'Orientee'}</Text><SummativeStatusPill status={item.status} /></View><TraineeEventBadge event={item.activeEvent} compact /><Text style={s.itemMeta}>{formatSummativeDate(item.dateKey)}{item.evaluatorName ? ` · ${item.evaluatorName}` : ''}</Text></View>
        <Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} />
      </View>
    </TouchableOpacity>
  );
}

export function ScoreOrb({ value, label = 'Overall' }: { value: number; label?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  return <View style={s.scoreOrb}><View style={s.scoreOrbInner}><Text style={s.scoreValue}>{formatSummativePercentage(value)}</Text><Text style={s.scoreLabel}>{label}</Text></View></View>;
}

export function RatingReadout({ rating }: { rating?: SummativeRating | string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  const key = String(rating || '') as SummativeRating;
  const text = SUMMATIVE_RATING_LABELS[key] || 'Not rated';
  const tone = appearance.color(key === 'excellent' ? '#2B7655' : key === 'unacceptable' ? '#B4483E' : key === 'below_average' ? '#B46C25' : key === 'not_applicable' ? colors.mutedText : '#4E6190', key === 'excellent' ? 'success' : key === 'unacceptable' ? 'danger' : key === 'below_average' ? 'warning' : key === 'not_applicable' ? 'secondary' : 'info');
  return <View style={s.ratingPill}><View style={[s.ratingDot, { backgroundColor: tone }]} /><Text style={[s.ratingText, { color: tone }]}>{text}</Text></View>;
}

export function MetricTile({ icon, value, label, tone = 'purple' }: { icon: string; value: number | string; label: string; tone?: 'purple' | 'sage' | 'coral' | 'blue' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  const tones = { purple: ['#F0EDFF', '#6651C7'], sage: ['#EAF6EF', '#2B7655'], coral: ['#FFF0EE', '#B4483E'], blue: ['#EEF5FF', '#3D6FA8'] } as const;
  const [bg, fg] = tones[tone];
  return <View style={[s.metricTile, { backgroundColor: appearance.color(bg, 'elevated') }]}><View style={s.metricIcon}><Ionicons name={icon as any} size={16} color={appearance.color(fg, tone === 'sage' ? 'success' : tone === 'coral' ? 'danger' : 'info')} /></View><Text style={[s.metricValue, { color: appearance.color(fg, tone === 'sage' ? 'success' : tone === 'coral' ? 'danger' : 'info') }]}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>;
}

export function ActionPanel({ icon, title, metric, onPress, tone = 'navy' }: { icon: string; title: string; metric?: string; onPress: () => void; tone?: 'navy' | 'purple' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  const bg = tone === 'purple' ? '#392B75' : colors.navy;
  return <TouchableOpacity style={[s.actionPanel, { backgroundColor: bg }]} onPress={onPress} activeOpacity={0.87} accessibilityRole="button"><View style={s.actionPanelIcon}><Ionicons name={icon as any} size={20} color="#FFFFFF" /></View><Text style={s.actionPanelTitle}>{title}</Text><View style={s.actionPanelFooter}>{metric ? <Text style={s.actionPanelMetric}>{metric}</Text> : <View />}<Ionicons name="arrow-forward" size={17} color="#FFFFFF" /></View></TouchableOpacity>;
}

type TimelineInput = {
  evaluatorName?: string;
  submittedAtMs?: number;
  traineeDecision?: string;
  traineeReflection?: string;
  traineeRespondedAtMs?: number;
  reviewHistory?: SummativeReviewHistoryEntry[];
  status?: string;
  finalizedAtMs?: number;
  finalizedByName?: string;
  finalizedWithOpenReview?: boolean;
  rejectedAtMs?: number;
  rejectedByName?: string;
  rejectionReason?: string;
};

type TimelineNode = { key: string; title: string; actor?: string; at?: number; note?: string; tone?: 'navy' | 'purple' | 'coral' | 'sage' };

function resolutionTitle(value: string) {
  if (value === 'revised') return 'Evaluation Revised';
  if (value === 'maintained') return 'Evaluation Maintained';
  if (value === 'finalized_override') return 'Final Approval with Review Open';
  if (value === 'rejected') return 'Evaluation Rejected';
  return 'Review Resolved';
}

function timelineNodes(item: TimelineInput): TimelineNode[] {
  const nodes: TimelineNode[] = [];
  if (item.submittedAtMs) nodes.push({ key: 'submitted', title: 'Evaluation Submitted', actor: item.evaluatorName, at: item.submittedAtMs, tone: 'navy' });
  const history = Array.isArray(item.reviewHistory) ? item.reviewHistory : [];
  for (const entry of history) {
    nodes.push({ key: `review-${entry.round}`, title: `Review Requested · Round ${entry.round}`, actor: 'Orientee', at: entry.traineeRespondedAtMs, note: entry.traineeReflection, tone: 'coral' });
    nodes.push({ key: `resolution-${entry.round}`, title: resolutionTitle(entry.resolution), actor: entry.resolvedByName, at: entry.resolvedAtMs, note: entry.evaluatorResponse, tone: entry.resolution === 'rejected' ? 'coral' : entry.resolution === 'finalized_override' ? 'sage' : 'purple' });
  }
  const latestRoundArchived = history.some((entry) => Number(entry.traineeRespondedAtMs || 0) === Number(item.traineeRespondedAtMs || 0));
  if (item.traineeRespondedAtMs && !latestRoundArchived) nodes.push({ key: 'trainee-current', title: item.traineeDecision === 'accept' ? 'Evaluation Accepted' : 'Review Requested', actor: 'Orientee', at: item.traineeRespondedAtMs, note: item.traineeReflection, tone: item.traineeDecision === 'accept' ? 'purple' : 'coral' });
  if (item.status === 'finalized' && item.finalizedAtMs) nodes.push({ key: 'approved', title: item.finalizedWithOpenReview ? 'Final Approval · Review Preserved' : 'Final Approval', actor: item.finalizedByName, at: item.finalizedAtMs, tone: 'sage' });
  if (item.status === 'rejected' && item.rejectedAtMs && !history.some((entry) => entry.resolution === 'rejected')) nodes.push({ key: 'rejected', title: 'Evaluation Rejected', actor: item.rejectedByName, at: item.rejectedAtMs, note: item.rejectionReason, tone: 'coral' });
  return nodes;
}

export function EvaluationTimeline({ item }: { item: TimelineInput }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  const nodes = timelineNodes(item);
  if (!nodes.length) return null;
  return <View style={s.timelineCard}><View style={s.timelineHeader}><View style={s.timelineIcon}><Ionicons name="time-outline" size={18} color={appearance.color(colors.purple, 'info')} /></View><Text style={s.timelineTitle}>Timeline</Text></View>{nodes.map((node, index) => { const fg = node.tone === 'sage' ? '#2B7655' : node.tone === 'coral' ? '#B4483E' : node.tone === 'purple' ? '#6651C7' : colors.navy; return <View key={node.key} style={s.timelineRow}><View style={s.timelineRail}><View style={[s.timelineDot, { backgroundColor: fg }]} />{index < nodes.length - 1 ? <View style={s.timelineLine} /> : null}</View><View style={s.timelineCopy}><Text style={s.timelineNodeTitle}>{node.title}</Text><Text style={s.timelineMeta}>{[node.actor, formatTimelineTime(Number(node.at || 0))].filter(Boolean).join(' · ')}</Text>{node.note ? <Text style={s.timelineNote}>{node.note}</Text> : null}</View></View>; })}</View>;
}

const criterionLabelById = new Map(SUMMATIVE_CRITERIA.map((criterion) => [criterion.id, criterion.label]));

export function RevisionHistorySnapshots({ history }: { history?: SummativeReviewHistoryEntry[] }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.summative);
  const s = appearance.styles;
  const revisions = (Array.isArray(history) ? history : []).filter((entry) =>
    Object.keys(entry.previousResponses || {}).length > 0
    || Object.keys(entry.previousCriterionComments || {}).length > 0
    || !!entry.previousEducatorNoteAssignment
    || !!entry.previousPreceptorRecommendations
    || !!entry.previousPrecepteeRecommendations,
  );
  if (!revisions.length) return null;
  return (
    <View style={s.historyCard}>
      <View style={s.timelineHeader}>
        <View style={s.historyIcon}><Ionicons name="layers-outline" size={18} color={appearance.color("#B4483E", 'danger')} /></View>
        <View style={s.historyHeadingCopy}>
          <Text style={s.timelineTitle}>Previous Versions</Text>
          <Text style={s.historyCaption}>Review earlier versions of this evaluation</Text>
        </View>
      </View>
      {revisions.map((entry) => (
        <View key={`snapshot-${entry.round}`} style={s.historyRound}>
          <Text style={s.historyRoundTitle}>Round {entry.round} · Previous Version</Text>
          {Object.entries(entry.previousResponses || {}).map(([criterionId, rating]) => {
            const comment = String(entry.previousCriterionComments?.[criterionId] || '').trim();
            return (
              <View key={`${entry.round}-${criterionId}`} style={s.historyCriterion}>
                <Text style={s.historyCriterionLabel}>{criterionLabelById.get(criterionId) || criterionId}</Text>
                <RatingReadout rating={rating} />
                {comment ? <Text style={s.historyText}>{comment}</Text> : null}
              </View>
            );
          })}
          {entry.previousEducatorNoteAssignment ? <Text style={s.historyText}><Text style={s.historyTextLabel}>Educator note: </Text>{entry.previousEducatorNoteAssignment}</Text> : null}
          {entry.previousPreceptorRecommendations ? <Text style={s.historyText}><Text style={s.historyTextLabel}>Preceptor recommendations: </Text>{entry.previousPreceptorRecommendations}</Text> : null}
          {entry.previousPrecepteeRecommendations ? <Text style={s.historyText}><Text style={s.historyTextLabel}>Orientee recommendations: </Text>{entry.previousPrecepteeRecommendations}</Text> : null}
        </View>
      ))}
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  statusPill: { minHeight: 28, borderRadius: 999, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4 }, statusText: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.15 },
  centerHero: { minHeight: 220, borderRadius: 30, padding: 17, overflow: 'hidden', marginBottom: 14 }, centerOrbA: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -62, top: -90, backgroundColor: 'rgba(129,111,211,0.15)' }, centerOrbB: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: -64, bottom: -92, backgroundColor: 'rgba(244,116,99,0.09)' }, centerHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, centerHeroIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' }, livePill: { minHeight: 29, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.09)', flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 9 }, liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#AFA1F2' }, liveText: { color: '#FFFFFF', fontSize: 9, fontWeight: '900', letterSpacing: 0.6 }, heroKicker: { color: '#B9D0ED', fontSize: 10, fontWeight: '900', letterSpacing: 1.0, marginTop: 14 }, heroTitle: { color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 3 }, heroMetrics: { marginTop: 15 }, heroMetric: { minHeight: 61, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.075)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }, heroMetricAlert: { backgroundColor: 'rgba(244,116,99,0.16)' }, heroMetricValue: { color: '#FFFFFF', fontSize: 20, lineHeight: 23, fontWeight: '900' }, heroMetricLabel: { color: 'rgba(255,255,255,0.62)', fontSize: 8.2, lineHeight: 11, fontWeight: '900', letterSpacing: 0.35, marginTop: 2 },
  itemTouch: { width: '100%', marginBottom: 9 }, itemCard: { minHeight: 78, borderRadius: 21, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }, itemAvatar: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, itemAvatarText: { color: '#6651C7', fontSize: 16, fontWeight: '900' }, itemBody: { flex: 1, minWidth: 0 }, itemHead: { flexDirection: 'row', alignItems: 'center', gap: 7 }, itemName: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '900' }, itemMeta: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 5 },
  scoreOrb: { width: 118, height: 118, borderRadius: 59, borderWidth: 8, borderColor: '#DDD5FF', borderTopColor: '#6651C7', borderRightColor: '#8F7FE0', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-24deg' }] }, scoreOrbInner: { width: 86, height: 86, borderRadius: 43, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '24deg' }] }, scoreValue: { color: colors.navy, fontSize: 25, lineHeight: 29, fontWeight: '900' }, scoreLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900', marginTop: 2 },
  ratingPill: { minHeight: 30, borderRadius: 999, backgroundColor: '#F7F5F2', paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }, ratingDot: { width: 7, height: 7, borderRadius: 4 }, ratingText: { fontSize: 10.5, fontWeight: '900' },
  metricTile: { minHeight: 92, borderRadius: 20, padding: 11 }, metricIcon: { width: 31, height: 31, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.68)', alignItems: 'center', justifyContent: 'center' }, metricValue: { fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 8 }, metricLabel: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 1 },
  actionPanel: { minHeight: 126, borderRadius: 24, padding: 13, overflow: 'hidden' }, actionPanelIcon: { width: 41, height: 41, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' }, actionPanelTitle: { color: '#FFFFFF', fontSize: 15.5, lineHeight: 19, fontWeight: '900', marginTop: 10 }, actionPanelFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }, actionPanelMetric: { color: 'rgba(255,255,255,0.68)', fontSize: 10.5, fontWeight: '900' },
  timelineCard: { borderRadius: 24, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 12 }, timelineHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 13 }, timelineIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, timelineTitle: { color: colors.navy, fontSize: 16, fontWeight: '900' }, timelineRow: { flexDirection: 'row', minHeight: 54 }, timelineRail: { width: 24, alignItems: 'center' }, timelineDot: { width: 9, height: 9, borderRadius: 5, marginTop: 4, zIndex: 2 }, timelineLine: { position: 'absolute', width: 2, top: 13, bottom: -5, backgroundColor: '#E6E2DD' }, timelineCopy: { flex: 1, minWidth: 0, paddingBottom: 13 }, timelineNodeTitle: { color: colors.text, fontSize: 12.8, lineHeight: 17, fontWeight: '900' }, timelineMeta: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, timelineNote: { color: colors.text, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 6, backgroundColor: '#F8F6F3', borderRadius: 12, padding: 9 },
  historyCard: { borderRadius: 24, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, padding: 14, marginBottom: 12 }, historyIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#FFF0EE', alignItems: 'center', justifyContent: 'center' }, historyHeadingCopy: { flex: 1, minWidth: 0 }, historyCaption: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, historyRound: { borderTopWidth: 1, borderTopColor: '#ECE8E3', paddingTop: 12, marginTop: 4, gap: 9 }, historyRoundTitle: { color: '#B4483E', fontSize: 12.5, lineHeight: 17, fontWeight: '900' }, historyCriterion: { gap: 6 }, historyCriterionLabel: { color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '900' }, historyText: { color: colors.text, fontSize: 11.5, lineHeight: 17, fontWeight: '700', backgroundColor: '#F8F6F3', borderRadius: 12, padding: 9 }, historyTextLabel: { color: colors.navy, fontWeight: '900' },
});
