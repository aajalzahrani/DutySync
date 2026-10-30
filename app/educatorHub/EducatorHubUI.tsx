import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import { resolvePremiumWorkflowTone } from '../appearance/premiumWorkflowTones';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { PremiumCard } from '../DutySyncUI';
import { colors } from '../theme';
import AdaptiveGrid from '../components/AdaptiveGrid';
import type { OrienteeHubRecord, SpotCheckHistoryItem, TraineeSpotCheckSummary } from './educatorHubTypes';
import { TraineeEventBadge } from './TraineeEventBadge';

export function EducatorHubHero({ title, subtitle, eyebrow, onBack, actionLabel, onAction }: {
  title: string; subtitle: string; eyebrow: string; onBack?: () => void; actionLabel?: string; onAction?: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  return (
    <LinearGradient colors={['#071C38', '#0B2347', '#06172D']} style={s.hero}>
      <View style={s.heroTop}>
        {onBack ? <TouchableOpacity onPress={onBack} style={s.backBtn} activeOpacity={0.84} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="chevron-back" size={20} color="#FFFFFF" /></TouchableOpacity> : <View style={s.backSpacer} />}
        <View style={s.heroSignal}><View style={s.signalNode}><Ionicons name="person-outline" size={14} color="#DCE9FA" /></View><View style={s.signalLine} /><View style={[s.signalNode, { backgroundColor: colors.coral }]}><Ionicons name="checkmark" size={14} color={colors.navy} /></View><View style={s.signalLine} /><View style={[s.signalNode, { backgroundColor: '#2F7557' }]}><Ionicons name="time-outline" size={14} color="#E8F8EF" /></View></View>
      </View>
      <Text style={s.heroEyebrow}>{eyebrow}</Text>
      <Text style={[s.heroTitle, compact && s.heroTitleCompact]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.86}>{title}</Text>
      <Text style={[s.heroSubtitle, compact && s.heroSubtitleCompact]}>{subtitle}</Text>
      {actionLabel && onAction ? <TouchableOpacity style={s.heroAction} onPress={onAction} activeOpacity={0.86} accessibilityRole="button"><Ionicons name="add" size={18} color={colors.navy} /><Text style={s.heroActionText}>{actionLabel}</Text></TouchableOpacity> : null}
    </LinearGradient>
  );
}

export function SectionHeading({ title, subtitle, icon = 'sparkles-outline' }: { title: string; subtitle?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  return <View style={s.sectionHeading}><View style={s.sectionIcon}><Ionicons name={icon} size={18} color={appearance.color(colors.navy, 'text')} /></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.sectionTitle}>{title}</Text>{!!subtitle && <Text style={s.sectionSubtitle}>{subtitle}</Text>}</View></View>;
}

export function MetricStrip({ summary }: { summary: TraineeSpotCheckSummary | null }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const metrics = [
    { value: summary?.workflowV2SpotCheckCount || 0, label: 'Total', tone: '#EEF5FF', fg: '#3D6FA8' },
    { value: summary?.pendingTraineeReviewCount || 0, label: 'Awaiting', tone: '#FFF4E8', fg: '#A85B35' },
    { value: summary?.pendingFinalApprovalCount || 0, label: 'Approval', tone: '#F0EDFF', fg: '#6651C7' },
    { value: summary?.finalizedCount || 0, label: 'Finalized', tone: '#EEF8F1', fg: '#2B7655' },
  ];
  return <AdaptiveGrid minItemWidth={82} maxColumns={4} gap={8} style={s.metricRow}>{metrics.map((metric) => <View key={metric.label} style={[s.metricCell, { backgroundColor: appearance.color(metric.tone, 'elevated') }]}><Text style={[s.metricValue, { color: appearance.color(metric.fg, metric.label === 'Finalized' ? 'success' : metric.label === 'Awaiting' ? 'warning' : 'info') }]}>{metric.value}</Text><Text style={s.metricLabel}>{metric.label}</Text></View>)}</AdaptiveGrid>;
}

export function TraineeCard({ trainee, summary, onOpen, onStart }: { trainee: OrienteeHubRecord; summary?: TraineeSpotCheckSummary | null; onOpen: () => void; onStart: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const initial = (trainee.displayName || 'T').trim().slice(0, 1).toUpperCase();
  const activeEvent = trainee.activeEvent || summary?.activeEvent || null;
  const unavailable = activeEvent?.impactKind === 'unavailable';
  return <PremiumCard style={s.traineeCard}>
    <View style={s.traineeTop}><View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View><View style={s.traineeCopy}><Text style={s.traineeName} numberOfLines={1}>{trainee.displayName || 'Orientee'}</Text><Text style={s.traineeMeta} numberOfLines={1}>{[trainee.orienteeId ? `ID ${trainee.orienteeId}` : '', trainee.level].filter(Boolean).join(' · ') || 'Orientee'}</Text>{activeEvent ? <View style={[s.eventPill, unavailable ? s.eventPillDanger : s.eventPillInfo]}><Ionicons name="calendar-outline" size={12} color={appearance.color(unavailable ? '#B54539' : '#6651C7', unavailable ? 'danger' : 'violet')} /><Text style={[s.eventPillText, { color: appearance.color(unavailable ? '#B54539' : '#6651C7', unavailable ? 'danger' : 'violet') }]}>{activeEvent.eventTypeLabel}{activeEvent.impactKind === 'code_change' && activeEvent.newShiftCode ? ` · ${activeEvent.newShiftCode}` : ''}</Text></View> : null}</View>{trainee.orienteeActive ? <View style={s.activePill}><Text style={s.activePillText}>ACTIVE</Text></View> : null}</View>
    {!!summary?.workflowV2SpotCheckCount && <MetricStrip summary={summary} />}
    <AdaptiveGrid minItemWidth={128} maxColumns={2} gap={9} style={s.cardActions}><TouchableOpacity style={s.secondaryBtn} onPress={onOpen} activeOpacity={0.84} accessibilityRole="button"><Text style={s.secondaryBtnText}>Open orientee</Text><Ionicons name="arrow-forward" size={15} color={appearance.color(colors.navy, 'text')} /></TouchableOpacity><TouchableOpacity style={[s.primaryBtn, unavailable && s.primaryBtnUnavailable]} onPress={onStart} disabled={unavailable} activeOpacity={0.86} accessibilityRole="button"><Ionicons name={unavailable ? 'calendar-outline' : 'add'} size={17} color="#FFFFFF" /><Text style={s.primaryBtnText}>{unavailable ? activeEvent?.eventTypeLabel : 'Spot Check'}</Text></TouchableOpacity></AdaptiveGrid>
  </PremiumCard>;
}

export function SpotWorkflowSummaryCard({ summary }: { summary: TraineeSpotCheckSummary | null }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  if (!summary) return null;
  return <PremiumCard style={s.surfaceCard}><View style={s.cardHeaderRow}><View><Text style={s.cardEyebrow}>SPOT CHECK PROGRESS</Text><Text style={s.cardTitle}>Progress</Text></View>{summary.latestSpotCheckStatus ? <SpotCheckStatusPill status={summary.latestSpotCheckStatus} /> : null}</View><MetricStrip summary={summary} />{!!summary.latestSpotCheckDateKey && <Text style={s.helperText}>Latest · {formatDate(summary.latestSpotCheckDateKey)}</Text>}</PremiumCard>;
}

export function SpotProgressCard({ summary, expanded, history, loadingHistory, onToggle, onOpenRecord }: { summary: TraineeSpotCheckSummary; expanded: boolean; history: SpotCheckHistoryItem[]; loadingHistory: boolean; onToggle: () => void; onOpenRecord: (item: SpotCheckHistoryItem) => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const initial=(summary.displayName || 'T').slice(0,1).toUpperCase();
  return <View style={s.progressShell}>
    <TouchableOpacity onPress={onToggle} activeOpacity={0.88} accessibilityRole="button" accessibilityState={{ expanded }} style={s.progressHeader}>
      <View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View><View style={s.traineeCopy}><Text style={s.traineeName} numberOfLines={1}>{summary.displayName || 'Orientee'}</Text><Text style={s.traineeMeta} numberOfLines={1}>{[summary.level, summary.latestSpotCheckDateKey ? `Latest ${formatDate(summary.latestSpotCheckDateKey)}` : ''].filter(Boolean).join(' · ')}</Text><TraineeEventBadge event={summary.activeEvent} compact /></View>{summary.latestSpotCheckStatus ? <SpotCheckStatusPill status={summary.latestSpotCheckStatus} /> : null}<Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={appearance.color(colors.mutedText, 'secondary')} />
    </TouchableOpacity>
    <View style={s.progressMetrics}><MetricStrip summary={summary} /></View>
    {expanded ? <View style={s.expandedBody}>{loadingHistory ? <View style={s.historyLoading}><Text style={s.helperText}>Loading recent Spot Checks...</Text></View> : history.length ? history.filter((item) => item.workflowVersion >= 2).slice(0,5).map((item) => <HistoryCard key={item.id} item={item} onPress={() => onOpenRecord(item)} />) : <View style={s.historyLoading}><Text style={s.helperText}>No recent Spot Checks.</Text></View>}</View> : null}
  </View>;
}

export function HistoryCard({ item, onPress }: { item: SpotCheckHistoryItem; onPress: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const hasDenominator = Number(item.workloadTotal || 0) > 0;
  const percent = hasDenominator ? Math.min(100, Math.round((Number(item.workloadHandled || 0) / Number(item.workloadTotal || 1)) * 100)) : null;
  return <TouchableOpacity onPress={onPress} activeOpacity={0.86} accessibilityRole="button"><PremiumCard style={s.historyCard}>
    <View style={s.historyTop}><View style={{ flex: 1, minWidth: 0 }}><Text style={s.historyDate}>{formatDate(item.dateKey)}</Text><Text style={s.historyMeta} numberOfLines={2}>{[item.shift, item.section, item.unit, item.preceptorName].filter(Boolean).join(' · ') || 'Spot Check'}</Text></View><SpotCheckStatusPill status={item.status} legacyDecision={item.decision} /></View>
    {item.workflowVersion >= 2 ? <><AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.historyStats}><View style={s.historyStat}><Text style={s.historyStatValue}>{item.workloadHandled}</Text><Text style={s.historyStatLabel}>Handled</Text></View><View style={s.historyStat}><Text style={[s.historyStatValue, { color: appearance.color('#3D6FA8', 'info') }]}>{item.workloadTotal}</Text><Text style={s.historyStatLabel}>Total</Text></View><View style={s.historyStat}><Text style={[s.historyStatValue, { color: appearance.color('#6651C7', 'info') }]}>{item.totalMonths}</Text><Text style={s.historyStatLabel}>Months</Text></View></AdaptiveGrid>{percent !== null ? <View style={s.activityProgress}><View style={s.activityTrack}><View style={[s.activityFill, { width: `${percent}%` as any }]} /></View><Text style={s.activityPercent}>{percent}%</Text></View> : null}</> : <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.historyStats}><View style={s.historyStat}><Text style={s.historyStatValue}>{item.doneCount}</Text><Text style={s.historyStatLabel}>Done</Text></View><View style={s.historyStat}><Text style={[s.historyStatValue, { color: appearance.color('#B85247', 'danger') }]}>{item.reviewCount}</Text><Text style={s.historyStatLabel}>Review</Text></View><View style={s.historyStat}><Text style={[s.historyStatValue, { color: appearance.color('#3D6FA8', 'info') }]}>{hasDenominator ? `${percent}%` : '—'}</Text><Text style={s.historyStatLabel}>Activity</Text></View></AdaptiveGrid>}
    <View style={s.historyFooter}><Text style={s.historyBy} numberOfLines={1}>{item.educatorName || 'Spot Check'}</Text><Ionicons name="chevron-forward" size={18} color={appearance.color(colors.mutedText, 'secondary')} /></View>
  </PremiumCard></TouchableOpacity>;
}

export function SpotCheckStatusPill({ status, legacyDecision }: { status?: string; legacyDecision?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const normalized=String(status || '').trim().toLowerCase();
  const config=normalized === 'pending_trainee_review' ? { label:'AWAITING ORIENTEE', icon:'person-outline' as const, bg:'#FFF2EA', fg:'#A85338' } : normalized === 'pending_final_approval' ? { label:'FINAL APPROVAL', icon:'shield-checkmark-outline' as const, bg:'#F0EDFF', fg:'#6651C7' } : { label: legacyDecision === 'rejected' ? 'REJECTED' : 'FINALIZED', icon: legacyDecision === 'rejected' ? 'close-circle-outline' as const : 'checkmark-circle-outline' as const, bg: legacyDecision === 'rejected' ? '#FFF0EE' : '#EEF8F1', fg: legacyDecision === 'rejected' ? '#B43F38' : '#2B7655' };
  const semantic = normalized === 'pending_trainee_review' ? 'warning' : normalized === 'pending_final_approval' ? 'violet' : legacyDecision === 'rejected' ? 'danger' : 'success';
  const visual = resolvePremiumWorkflowTone(appearance.resolved, semantic, { bg: config.bg, fg: config.fg });
  return <View style={[s.decisionPill,{backgroundColor:visual.bg}]}><Ionicons name={config.icon} size={14} color={visual.fg}/><Text style={[s.decisionText,{color:visual.fg}]}>{config.label}</Text></View>;
}

export function DecisionBadge({ decision }: { decision: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educatorUI);
  const s = appearance.styles;
  const approved = decision === 'approved';
  const fg = appearance.color(approved ? '#2B7655' : '#B43F38', approved ? 'success' : 'danger');
  return <View style={[s.decisionPill,approved ? s.decisionApproved : s.decisionRejected]}><Ionicons name={approved ? 'checkmark-circle-outline' : 'close-circle-outline'} size={14} color={fg} /><Text style={[s.decisionText,{color:fg}]}>{approved ? 'APPROVED' : 'REJECTED'}</Text></View>; }

export function domainLabel(domainId: string) { return domainId; }

function formatDate(value: string) { const parsed=Date.parse(`${value}T12:00:00`); if(!Number.isFinite(parsed)) return value; return new Date(parsed).toLocaleDateString([], { month:'short', day:'numeric', year:'numeric' }); }

const baseReviewedStyles=StyleSheet.create({
  hero:{borderRadius:30,paddingHorizontal:20,paddingTop:18,paddingBottom:22,minHeight:188,overflow:'hidden',marginBottom:18,shadowColor:'#061B35',shadowOffset:{width:0,height:13},shadowOpacity:0.15,shadowRadius:28,elevation:5},heroTop:{minHeight:44,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},backBtn:{width:44,height:44,borderRadius:15,backgroundColor:'rgba(255,255,255,0.10)',alignItems:'center',justifyContent:'center'},backSpacer:{width:44},heroSignal:{flexDirection:'row',alignItems:'center'},signalNode:{width:30,height:30,borderRadius:12,backgroundColor:'rgba(78,121,189,0.42)',borderWidth:1,borderColor:'rgba(255,255,255,0.18)',alignItems:'center',justifyContent:'center'},signalLine:{width:18,height:2,backgroundColor:'rgba(255,255,255,0.24)'},heroEyebrow:{color:'#AFC9EE',fontSize:10.5,fontWeight:'900',letterSpacing:1.2,marginTop:15},heroTitle:{color:'#FFFFFF',fontSize:28,lineHeight:33,fontWeight:'900',marginTop:4},heroTitleCompact:{fontSize:25,lineHeight:30},heroSubtitle:{color:'#D6E2F1',fontSize:13.5,lineHeight:19,fontWeight:'700',marginTop:5,maxWidth:520},heroSubtitleCompact:{fontSize:12.5,lineHeight:18},heroAction:{minHeight:44,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:7,backgroundColor:colors.coral,paddingHorizontal:15,borderRadius:16,marginTop:17},heroActionText:{color:colors.navy,fontSize:13.5,fontWeight:'900'},
  sectionHeading:{flexDirection:'row',alignItems:'center',gap:10,marginTop:3,marginBottom:10,paddingHorizontal:2},sectionIcon:{width:38,height:38,borderRadius:14,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'},sectionTitle:{color:colors.text,fontSize:20,lineHeight:24,fontWeight:'900'},sectionSubtitle:{color:colors.mutedText,fontSize:12.5,lineHeight:17,fontWeight:'700',marginTop:2},
  metricRow:{marginTop:12},metricCell:{minHeight:64,borderRadius:17,alignItems:'center',justifyContent:'center',paddingHorizontal:5},metricValue:{fontSize:20,lineHeight:23,fontWeight:'900'},metricLabel:{color:colors.mutedText,fontSize:10.5,fontWeight:'800',marginTop:2},
  traineeCard:{marginBottom:12},traineeTop:{flexDirection:'row',alignItems:'center',gap:11},avatar:{width:48,height:48,borderRadius:18,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center',flexShrink:0},avatarText:{color:'#5A4FC4',fontSize:18,fontWeight:'900'},traineeCopy:{flex:1,minWidth:0},traineeName:{color:colors.text,fontSize:16.5,lineHeight:21,fontWeight:'900'},traineeMeta:{color:colors.mutedText,fontSize:12,lineHeight:17,fontWeight:'700',marginTop:2},activePill:{minHeight:28,borderRadius:999,backgroundColor:'#EEF8F1',paddingHorizontal:9,alignItems:'center',justifyContent:'center'},activePillText:{color:'#2B7655',fontSize:9.5,fontWeight:'900',letterSpacing:0.5},cardActions:{marginTop:15},secondaryBtn:{minHeight:44,borderRadius:16,borderWidth:1,borderColor:colors.lightBorder,backgroundColor:'#FFFDFC',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6},secondaryBtnText:{color:colors.navy,fontSize:12.5,fontWeight:'900'},primaryBtn:{minHeight:44,borderRadius:16,backgroundColor:colors.navy,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},primaryBtnText:{color:'#FFFFFF',fontSize:12.5,fontWeight:'900'},primaryBtnUnavailable:{backgroundColor:'#A85B54'},eventPill:{alignSelf:'flex-start',minHeight:24,borderRadius:999,flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:7,marginTop:5},eventPillDanger:{backgroundColor:'#FFF0EE'},eventPillInfo:{backgroundColor:'#F0EDFF'},eventPillText:{fontSize:9.5,fontWeight:'900'},
  surfaceCard:{marginBottom:13},cardHeaderRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'flex-start',gap:12},cardEyebrow:{color:'#6651C7',fontSize:10.5,fontWeight:'900',letterSpacing:1.0},cardTitle:{color:colors.text,fontSize:18,fontWeight:'900',marginTop:2},helperText:{color:colors.mutedText,fontSize:12,lineHeight:17,fontWeight:'700',marginTop:8},
  progressShell:{marginBottom:11,borderRadius:24,backgroundColor:'#FFFDFC',borderWidth:1,borderColor:colors.lightBorder,overflow:'hidden'},progressHeader:{minHeight:76,flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:12,paddingVertical:11},progressMetrics:{paddingHorizontal:12,paddingBottom:12},expandedBody:{borderTopWidth:1,borderTopColor:'#F0ECE7',paddingHorizontal:10,paddingTop:10,paddingBottom:2,backgroundColor:'#FBF9F6'},historyLoading:{minHeight:64,alignItems:'center',justifyContent:'center'},
  historyCard:{marginBottom:9},historyTop:{flexDirection:'row',justifyContent:'space-between',gap:10,alignItems:'flex-start'},historyDate:{color:colors.text,fontSize:15.5,fontWeight:'900'},historyMeta:{color:colors.mutedText,fontSize:11.5,lineHeight:16,fontWeight:'700',marginTop:3},decisionPill:{minHeight:29,borderRadius:999,paddingHorizontal:8,flexDirection:'row',alignItems:'center',gap:4,flexShrink:0},decisionApproved:{backgroundColor:'#EEF8F1'},decisionRejected:{backgroundColor:'#FFF0EE'},decisionText:{fontSize:9,fontWeight:'900',letterSpacing:0.25},historyStats:{marginTop:13},historyStat:{minHeight:55,borderRadius:15,backgroundColor:'#FBF8F4',alignItems:'center',justifyContent:'center'},historyStatValue:{color:'#2B7655',fontSize:17,fontWeight:'900'},historyStatLabel:{color:colors.mutedText,fontSize:9.5,fontWeight:'800',marginTop:1},activityProgress:{flexDirection:'row',alignItems:'center',gap:9,marginTop:10},activityTrack:{flex:1,height:7,borderRadius:99,backgroundColor:'#EEE9E2',overflow:'hidden'},activityFill:{height:'100%',borderRadius:99,backgroundColor:'#6651C7'},activityPercent:{color:'#6651C7',fontSize:10.5,fontWeight:'900'},historyFooter:{minHeight:40,flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:9,borderTopWidth:1,borderTopColor:'#F0ECE7',paddingTop:8},historyBy:{color:colors.mutedText,fontSize:11.5,fontWeight:'700',flex:1},
});
