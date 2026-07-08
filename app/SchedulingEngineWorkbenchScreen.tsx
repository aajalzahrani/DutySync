import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import {
  REAL_WORKBENCH_CARDS,
  isWorkbenchCardOpen,
  type RealWorkbenchCard,
  type RealWorkbenchStatus,
} from './schedulingEngine/realWorkbenchWorkflow';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import { buildSchedulingWorkbenchPreviewEntry } from './schedulingEngine/schedulingWorkbenchPreviewRouteGate';
import { colors, shadow } from './theme';

function getStatusTone(status: RealWorkbenchStatus) {
  if (status === 'Setup Needed') return { bg: colors.amberSoft, fg: colors.amber };
  if (status === 'Needs Review') return { bg: colors.purpleSoft, fg: colors.purple };
  if (status === 'Ready') return { bg: colors.sageSoft, fg: colors.sage };
  if (status === 'Planned') return { bg: colors.blueSoft, fg: colors.blue };
  if (status === 'Locked') return { bg: colors.redSoft, fg: colors.red };
  return { bg: colors.lightBorder, fg: colors.mutedText };
}

function getAccessLabel(card: RealWorkbenchCard) {
  if (card.access === 'enabled') return 'Open';
  if (card.access === 'readinessOnly') return 'Readiness only';
  if (card.access === 'locked') return 'Locked';
  return 'Locked';
}

export default function SchedulingEngineWorkbenchScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const isOwner = roleKey(user?.role) === 'owner';
  const allowed = canOwnerPreviewSchedulingEngine(isOwner);
  const previewEntry = buildSchedulingWorkbenchPreviewEntry({
    isOwner,
    isReadOnlyPreviewEnabled: true,
    hasPreviewScreen: true,
  });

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

  function renderCard(card: RealWorkbenchCard) {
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
              <Ionicons name={card.icon} size={22} color={open ? colors.coral : colors.mutedText} />
            </View>
            <View style={s.cardCopy}>
              <Text style={s.cardTitle}>{card.title}</Text>
              <Text style={s.cardSubtitle}>{card.subtitle}</Text>
            </View>
            {open ? <Ionicons name="chevron-forward" size={21} color={colors.mutedText} /> : null}
          </View>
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
        <AppHeader title="Scheduling Engine" subtitle="Owner-only real workflow shell" user={user} />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroIconWrap}>
            <Ionicons name="calendar-clear-outline" size={26} color="#fff" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroTitle}>Real Scheduling Workflow</Text>
            <Text style={s.heroText}>
              This is the owner preview path for the real workflow. It does not generate schedules, write to Firebase, publish drafts, or change the current schedule.
            </Text>
          </View>
        </PremiumCard>

        <View style={s.safetyRow}>
          <View style={s.safetyPill}>
            <Ionicons name="shield-checkmark-outline" size={15} color={colors.sage} />
            <Text style={s.safetyText}>No production write</Text>
          </View>
          <View style={s.safetyPill}>
            <Ionicons name="lock-closed-outline" size={15} color={colors.sage} />
            <Text style={s.safetyText}>Owner only</Text>
          </View>
          <View style={s.safetyPill}>
            <Ionicons name="construct-outline" size={15} color={colors.sage} />
            <Text style={s.safetyText}>Step-by-step</Text>
          </View>
        </View>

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
              <Text style={s.previewEntryTitle}>{previewEntry.title}</Text>
              <Text style={s.previewEntrySubtitle}>{previewEntry.subtitle}</Text>
            </View>
            <View style={s.previewEntryBadge}>
              <Text style={s.previewEntryBadgeText}>{previewEntry.badgeLabel}</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        <Text style={s.sectionLabel}>Workflow</Text>
        {REAL_WORKBENCH_CARDS.map(renderCard)}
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
  heroText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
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
    marginBottom: 16,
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


