import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, type DimensionValue } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import {
  buildEmployeeProfileDataQualitySnapshotFromRouteParams,
  type EmployeeProfileQualityMetric,
  type EmployeeProfileQualityStatus,
} from './schedulingEngine';
import { colors, shadow } from './theme';

function getStatusTone(status: EmployeeProfileQualityStatus) {
  if (status === 'ready') return { bg: colors.sageSoft, fg: colors.sage, icon: 'checkmark-circle-outline' as const };
  if (status === 'blocked') return { bg: colors.redSoft, fg: colors.red, icon: 'close-circle-outline' as const };
  return { bg: colors.amberSoft, fg: colors.amber, icon: 'warning-outline' as const };
}

function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

export default function SchedulingEmployeeProfilesReadinessScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const allowed = canOwnerPreviewSchedulingEngine(roleKey(user?.role) === 'owner');
  const preview = useMemo(() => buildEmployeeProfileDataQualitySnapshotFromRouteParams(route?.params), [route?.params]);
  const summary = preview.summary;
  const readinessWidth = (Math.max(0, Math.min(100, summary.readinessPercent)).toString() + '%') as DimensionValue;

  function renderMetric(metric: EmployeeProfileQualityMetric) {
    const tone = getStatusTone(metric.status);

    return (
      <PremiumCard key={metric.key} style={s.metricCard}>
        <View style={s.metricTopRow}>
          <View style={[s.metricIcon, { backgroundColor: tone.bg }]}>
            <Ionicons name={tone.icon} size={18} color={tone.fg} />
          </View>
          <View style={s.metricCopy}>
            <Text style={s.metricValue}>{metric.value}</Text>
            <Text style={s.metricLabel}>{metric.label}</Text>
          </View>
        </View>
        <Text style={s.metricDescription}>{metric.description}</Text>
      </PremiumCard>
    );
  }

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.blockedWrap}>
          <PremiumCard style={s.blockedCard}>
            <Ionicons name="lock-closed-outline" size={30} color={colors.red} />
            <Text style={s.blockedTitle}>Owner access only</Text>
            <Text style={s.blockedText}>
              Employee Scheduling Profiles are restricted to the Owner preview while the real scheduling workflow is being validated.
            </Text>
            <TouchableOpacity style={s.primaryButton} activeOpacity={0.88} onPress={() => navigation.goBack()}>
              <Text style={s.primaryButtonText}>Back</Text>
            </TouchableOpacity>
          </PremiumCard>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[s.scrollContent, { paddingBottom: Math.max(insets.bottom + 120, 152) }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader title="Employee Profiles" subtitle="Scheduling readiness control center" user={user} />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroIconWrap}>
            <Ionicons name="people-outline" size={27} color="#fff" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroTitle}>Profile Data Quality</Text>
            <Text style={s.heroText}>
              This screen now uses the Sprint 3 quality model to show whether employee profiles are ready before Booking, Demand, Analyzer, or Draft Scheduler.
            </Text>
            <View style={s.sampleBadge}>
              <Ionicons name="person-add-outline" size={13} color="#fff" />
              <Text style={s.sampleBadgeText}>Staff Directory connected</Text>
            </View>
          </View>
        </PremiumCard>

        <PremiumCard style={s.readinessCard}>
          <View style={s.readinessHeader}>
            <View>
              <Text style={s.readinessLabel}>Ready for Demand</Text>
              <Text style={s.readinessValue}>{summary.readyForDemand} / {summary.activeEmployees}</Text>
            </View>
            <View style={s.percentPill}>
              <Text style={s.percentText}>{formatPercent(summary.readinessPercent)}</Text>
            </View>
          </View>
          <View style={s.progressTrack}>
            <View style={[s.progressFill, { width: readinessWidth }]} />
          </View>
          <Text style={s.readinessNote}>
            Demand stays blocked until active profiles are confirmed, assigned to a Home Group, and clear of validation errors.
          </Text>
        </PremiumCard>

        <View style={s.summaryGrid}>
          <PremiumCard style={s.summaryCard}>
            <Text style={s.summaryValue}>{summary.totalProfiles}</Text>
            <Text style={s.summaryLabel}>Profiles</Text>
          </PremiumCard>
          <PremiumCard style={s.summaryCard}>
            <Text style={s.summaryValue}>{summary.needsReview}</Text>
            <Text style={s.summaryLabel}>Need review</Text>
          </PremiumCard>
          <PremiumCard style={s.summaryCard}>
            <Text style={s.summaryValue}>{summary.unknownReligion}</Text>
            <Text style={s.summaryLabel}>Unknown religion</Text>
          </PremiumCard>
        </View>

        <PremiumCard style={s.workflowCard}>
          <Text style={s.workflowTitle}>Operational rule</Text>
          <Text style={s.workflowText}>
            Staff Directory remains the identity source. Scheduling Profile owns Home Group, role, schedule type, and review status. Unknown religion remains visible for Ramadan readiness.
          </Text>
          <View style={s.workflowActions}>
            <TouchableOpacity
              style={s.primaryButton}
              activeOpacity={0.88}
              onPress={() => navigation.navigate('SchedulingEmployeeProfileEditor', { user })}
            >
              <Ionicons name="create-outline" size={18} color="#fff" />
              <Text style={s.primaryButtonText}>Open Profile Editor</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.secondaryButton}
              activeOpacity={0.88}
              onPress={() => navigation.navigate('SchedulingProfileReview', { user })}
            >
              <Ionicons name="open-outline" size={18} color={colors.navy} />
              <Text style={s.secondaryButtonText}>Preview Review</Text>
            </TouchableOpacity>
          </View>
        </PremiumCard>

        <Text style={s.sectionLabel}>Quality metrics</Text>
        {summary.metrics.map(renderMetric)}

        <PremiumCard style={s.nextStepCard}>
          <View style={s.nextStepTop}>
            <Ionicons name={summary.canProceedToDemand ? 'rocket-outline' : 'shield-checkmark-outline'} size={22} color={summary.canProceedToDemand ? colors.sage : colors.amber} />
            <Text style={s.nextStepTitle}>{summary.canProceedToDemand ? 'Ready for Demand' : 'Demand is not ready yet'}</Text>
          </View>
          <Text style={s.nextStepText}>
            {summary.canProceedToDemand
              ? 'All active profiles in the review set are ready for the next scheduling workflow step.'
              : `${summary.blockedForDemand} active profile(s) still block Demand readiness. Fix profile review items before moving forward.`}
          </Text>
        </PremiumCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    padding: 16,
    marginBottom: 12,
    backgroundColor: colors.navy,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  heroIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
    ...shadow.soft,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroTitle: {
    color: '#fff',
    fontSize: 21,
    fontWeight: '900',
    marginBottom: 7,
  },
  heroText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
  },
  sampleBadge: {
    alignSelf: 'flex-start',
    marginTop: 12,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  sampleBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
  },
  readinessCard: {
    padding: 16,
    marginBottom: 12,
  },
  readinessHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  readinessLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  readinessValue: {
    color: colors.text,
    fontSize: 28,
    fontWeight: '900',
    marginTop: 3,
  },
  percentPill: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: colors.blueSoft,
  },
  percentText: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '900',
  },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: colors.cream2,
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.sage,
  },
  readinessNote: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: 9,
    marginBottom: 12,
  },
  summaryCard: {
    flex: 1,
    padding: 12,
    alignItems: 'center',
  },
  summaryValue: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    textAlign: 'center',
  },
  summaryLabel: {
    color: colors.mutedText,
    fontSize: 10,
    fontWeight: '900',
    marginTop: 3,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  workflowCard: {
    padding: 16,
    marginBottom: 16,
  },
  workflowTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
    marginBottom: 6,
  },
  workflowText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
    marginBottom: 13,
  },
  workflowActions: {
    gap: 10,
  },
  primaryButton: {
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '900',
  },
  sectionLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginLeft: 4,
    textTransform: 'uppercase',
  },
  metricCard: {
    padding: 14,
    marginBottom: 10,
  },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 9,
  },
  metricIcon: {
    width: 36,
    height: 36,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricCopy: {
    flex: 1,
    minWidth: 0,
  },
  metricValue: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
  },
  metricLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  metricDescription: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  nextStepCard: {
    padding: 16,
    marginTop: 2,
    marginBottom: 10,
  },
  nextStepTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 8,
  },
  nextStepTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
  },
  nextStepText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  blockedWrap: {
    flex: 1,
    padding: 18,
    justifyContent: 'center',
  },
  blockedCard: {
    alignItems: 'center',
    padding: 22,
  },
  blockedTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
    marginTop: 10,
    marginBottom: 6,
  },
  blockedText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 14,
  },
});


