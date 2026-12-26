import Ionicons from './icons/DutySyncIonicons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import {
  getWorkbenchCardByKey,
  isWorkbenchCardOpen,
  type RealWorkbenchCard,
  type RealWorkbenchStatus,
} from './schedulingEngine/realWorkbenchWorkflow';
import { buildSchedulingWorkbenchReadiness, type SchedulingWorkbenchReadinessViewModel } from './schedulingEngine/schedulingWorkbenchReadiness';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import { buildSchedulingWorkbenchPreviewEntry } from './schedulingEngine/schedulingWorkbenchPreviewRouteGate';
import { loadSchedulingWorkbenchReadiness } from './schedulingWorkbenchReadinessService';
import { colors, shadow } from './theme';

function getStatusTone(status: RealWorkbenchStatus) {
  if (status === 'Needs Review') return { bg: colors.purpleSoft, fg: colors.purple };
  if (status === 'Ready') return { bg: colors.sageSoft, fg: colors.sage };
  if (status === 'Blocked') return { bg: colors.redSoft, fg: colors.red };
  if (status === 'Advanced') return { bg: colors.blueSoft, fg: colors.blue };
  return { bg: colors.lightBorder, fg: colors.mutedText };
}

function getAccessLabel(card: RealWorkbenchCard) {
  if (card.access === 'enabled') return card.actionLabel;
  if (card.access === 'readinessOnly') return 'Readiness only';
  if (card.access === 'locked') return 'Locked';
  return 'Locked';
}

export default function SchedulingEngineWorkbenchScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const isOwner = roleKey(user?.role) === 'owner';
  const allowed = canOwnerPreviewSchedulingEngine(isOwner);
  const [readiness, setReadiness] = useState<SchedulingWorkbenchReadinessViewModel>(() =>
    buildSchedulingWorkbenchReadiness({
      profiles: null,
      masterData: null,
      demand: null,
      draft: null,
      activeSchedule: null,
    }),
  );
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const previewEntry = buildSchedulingWorkbenchPreviewEntry({
    isOwner,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

  const refreshReadiness = useCallback(async () => {
    if (!allowed) return;
    setReadinessLoading(true);
    setReadinessError(null);
    try {
      setReadiness(await loadSchedulingWorkbenchReadiness());
    } catch (error: any) {
      setReadinessError(error?.message || 'Could not load scheduling readiness.');
    } finally {
      setReadinessLoading(false);
    }
  }, [allowed]);

  useFocusEffect(useCallback(() => {
    refreshReadiness();
  }, [refreshReadiness]));

  function openSchedulingPreview() {
    if (!previewEntry.action) return;

    navigation.navigate(previewEntry.action.routeName, {
      ...previewEntry.action.params,
      user,
    });
  }

  function openCard(card: RealWorkbenchCard) {
    if (!isWorkbenchCardOpen(card)) return;

    if (card.key === 'settings') {
      navigation.navigate('SchedulingMasterData', { user });
      return;
    }

    if (card.key === 'employeeProfiles') {
      navigation.navigate('SchedulingEmployeeProfilesReadiness', { user });
      return;
    }

    if (
      card.key === 'availability' ||
      card.key === 'exceptions' ||
      card.key === 'periodOverrides' ||
      card.key === 'demand' ||
      card.key === 'analyzer' ||
      card.key === 'draftScheduler' ||
      card.key === 'reviewDraft' ||
      card.key === 'publish' ||
      card.key === 'activeSchedule' ||
      card.key === 'rollback'
    ) {
      navigation.navigate('SchedulingOwnerWorkflow', { user, mode: card.key });
      return;
    }

    openSchedulingPreview();
  }

  function openRelatedAction(key: RealWorkbenchCard['key']) {
    const card = getWorkbenchCardByKey(key);
    if (card) openCard(card);
  }

  function renderCard(card: RealWorkbenchCard & { reason?: string }) {
    const tone = getStatusTone(card.status);
    const open = isWorkbenchCardOpen(card);

    return (
      <TouchableOpacity
        key={card.key}
        activeOpacity={open ? 0.88 : 1}
        disabled={!open}
        onPress={() => openCard(card)}
      >
        <PremiumCard style={!open ? s.inactiveCard : s.card}>
          <View style={s.cardTop}>
            <View style={[s.iconWrap, open && s.iconWrapActive]}>
              {card.stepNumber ? (
                <Text style={open ? s.stepNumber : s.stepNumberMuted}>{card.stepNumber}</Text>
              ) : (
                <Ionicons name={card.icon} size={21} color={open ? colors.coral : colors.mutedText} />
              )}
            </View>
            <View style={s.cardCopy}>
              <Text style={s.cardTitle}>{card.title}</Text>
              <Text style={s.cardSubtitle}>{card.subtitle}</Text>
              {card.reason ? <Text style={s.cardReason}>{card.reason}</Text> : null}
              {card.helperText ? <Text style={s.cardHelper}>{card.helperText}</Text> : null}
            </View>
            {open ? <Ionicons name="chevron-forward" size={21} color={colors.mutedText} /> : null}
          </View>
          {card.relatedActions?.length ? (
            <View style={s.relatedActions}>
              {card.relatedActions.map((action) => (
                <TouchableOpacity
                  key={action.key}
                  activeOpacity={0.86}
                  style={s.relatedActionButton}
                  onPress={(event) => {
                    event.stopPropagation();
                    openRelatedAction(action.key);
                  }}
                >
                  <Text style={s.relatedActionText}>{action.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <View style={s.cardFooter}>
            <View style={[s.statusBadge, { backgroundColor: tone.bg }]}> 
              <Text style={[s.statusText, { color: tone.fg }]}>{card.status}</Text>
            </View>
            <Text style={open ? s.openAction : s.disabledAction}>{getAccessLabel(card)}</Text>
          </View>
        </PremiumCard>
      </TouchableOpacity>
    );
  }

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.blockedWrap}>
          <PremiumCard style={s.blockedCard}>
            <View style={s.blockedIcon}>
              <Ionicons name="lock-closed-outline" size={28} color={colors.red} />
            </View>
            <Text style={s.blockedTitle}>Owner access only</Text>
            <Text style={s.blockedText}>
              Scheduling Engine preview is restricted to the Owner role while the real workflow is being validated.
            </Text>
            <TouchableOpacity style={s.backButton} activeOpacity={0.88} onPress={() => navigation.goBack()}>
              <Text style={s.backButtonText}>Back</Text>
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
        <AppHeader
          title="Scheduling Engine"
          subtitle="Guided owner workflow for preparing, drafting, and publishing schedules."
          user={user}
        />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroIconWrap}>
            <Ionicons name="calendar-clear-outline" size={26} color="#fff" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroEyebrow}>{readiness.progressLabel}</Text>
            <Text style={s.heroTitle}>Build the schedule step by step</Text>
            <Text style={s.heroText}>
              {readiness.progressHelper}
            </Text>
            <TouchableOpacity style={s.heroButton} activeOpacity={0.88} onPress={() => openCard(readiness.nextStep)}>
              {readinessLoading ? <ActivityIndicator size="small" color={colors.navy} /> : null}
              <Text style={s.heroButtonText}>Continue next step</Text>
              <Ionicons name="arrow-forward" size={17} color={colors.navy} />
            </TouchableOpacity>
          </View>
        </PremiumCard>
        {readinessError ? (
          <View style={s.readinessError}>
            <Ionicons name="warning-outline" size={16} color={colors.amber} />
            <Text style={s.readinessErrorText}>{readinessError}</Text>
          </View>
        ) : null}

        <View style={s.safetyRow}>
          <View style={s.safetyPill}>
            <Ionicons name="shield-checkmark-outline" size={15} color={colors.sage} />
            <Text style={s.safetyText}>Guided workflow</Text>
          </View>
          <View style={s.safetyPill}>
            <Ionicons name="lock-closed-outline" size={15} color={colors.sage} />
            <Text style={s.safetyText}>Owner only</Text>
          </View>
          <View style={s.safetyPill}>
            <Ionicons name="construct-outline" size={15} color={colors.sage} />
            <Text style={s.safetyText}>Safe approvals</Text>
          </View>
        </View>

        <Text style={s.sectionLabel}>Owner Workflow</Text>
        {readiness.steps.map(renderCard)}

        <Text style={[s.sectionLabel, s.advancedLabel]}>Advanced Diagnostics</Text>
        <Text style={s.advancedIntro}>
          Validation and troubleshooting tools stay separate from the required owner flow.
        </Text>
        {previewEntry.isVisible ? (
          <TouchableOpacity
            activeOpacity={0.9}
            disabled={!previewEntry.isEnabled}
            onPress={openSchedulingPreview}
            style={[s.previewEntryCard, !previewEntry.isEnabled && s.previewEntryCardDisabled]}
          >
            <View style={s.previewEntryIcon}>
              <Ionicons name="eye-outline" size={22} color="#fff" />
            </View>
            <View style={s.previewEntryCopy}>
              <Text style={s.previewEntryTitle}>Scheduling Diagnostics</Text>
              <Text style={s.previewEntrySubtitle}>{previewEntry.subtitle}</Text>
            </View>
            <View style={s.previewEntryBadge}>
              <Text style={s.previewEntryBadgeText}>Advanced</Text>
            </View>
          </TouchableOpacity>
        ) : null}
        {readiness.advancedCards.map(renderCard)}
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
    width: 52,
    height: 52,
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
  heroEyebrow: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontWeight: '900',
    marginBottom: 5,
    textTransform: 'uppercase',
  },
  heroText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
  },
  heroButton: {
    marginTop: 13,
    minHeight: 44,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 16,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  heroButtonText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '900',
  },
  safetyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  safetyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.sageSoft,
  },
  safetyText: {
    color: colors.sage,
    fontSize: 12,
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
  previewEntryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginBottom: 10,
    borderRadius: 20,
    backgroundColor: colors.navy,
    ...shadow.soft,
  },
  previewEntryCardDisabled: {
    opacity: 0.58,
  },
  previewEntryIcon: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  previewEntryCopy: {
    flex: 1,
    minWidth: 0,
  },
  previewEntryTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 3,
  },
  previewEntrySubtitle: {
    color: 'rgba(255,255,255,0.76)',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  previewEntryBadge: {
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  previewEntryBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
  },
  card: {
    padding: 14,
    marginBottom: 10,
  },
  inactiveCard: {
    opacity: 0.72,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 43,
    height: 43,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cream2,
  },
  iconWrapActive: {
    backgroundColor: colors.coralSoft,
  },
  stepNumber: {
    color: colors.coral,
    fontSize: 16,
    fontWeight: '900',
  },
  stepNumberMuted: {
    color: colors.mutedText,
    fontSize: 16,
    fontWeight: '900',
  },
  cardCopy: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: 4,
  },
  cardSubtitle: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  cardReason: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '900',
    lineHeight: 16,
    marginTop: 6,
  },
  cardHelper: {
    color: colors.coral,
    fontSize: 11,
    fontWeight: '900',
    lineHeight: 16,
    marginTop: 5,
  },
  relatedActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingLeft: 55,
  },
  relatedActionButton: {
    minHeight: 36,
    borderRadius: 999,
    backgroundColor: colors.cream2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  relatedActionText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '900',
  },
  cardFooter: {
    marginTop: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '900',
  },
  openAction: {
    color: colors.coral,
    fontSize: 12,
    fontWeight: '900',
  },
  disabledAction: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
  },
  advancedLabel: {
    marginTop: 12,
  },
  advancedIntro: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginLeft: 4,
    marginBottom: 10,
  },
  readinessError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 16,
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  readinessErrorText: {
    flex: 1,
    color: colors.amber,
    fontSize: 12,
    fontWeight: '900',
    lineHeight: 17,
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
  blockedIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.redSoft,
    marginBottom: 10,
  },
  blockedTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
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
  backButton: {
    minHeight: 44,
    minWidth: 120,
    borderRadius: 15,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  backButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
});


