import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import { colors, shadow } from './theme';

type WorkbenchStatus = 'Setup Needed' | 'Needs Review' | 'Planned' | 'Disabled' | 'Locked';

type WorkbenchCard = {
  key: string;
  title: string;
  subtitle: string;
  status: WorkbenchStatus;
  icon: keyof typeof Ionicons.glyphMap;
};

const WORKBENCH_CARDS: WorkbenchCard[] = [
  {
    key: 'settings',
    title: 'Settings',
    subtitle: 'Organization profile, schedule groups, code dictionary, and coverage rules.',
    status: 'Setup Needed',
    icon: 'settings-outline',
  },
  {
    key: 'employeeProfiles',
    title: 'Employee Profiles',
    subtitle: 'Confirmed home group, role, schedule type, religion group, and warnings.',
    status: 'Needs Review',
    icon: 'people-outline',
  },
  {
    key: 'availability',
    title: 'Booking / Availability',
    subtitle: 'Leaves, courses, manual unavailable periods, and scheduling blockers.',
    status: 'Planned',
    icon: 'ticket-outline',
  },
  {
    key: 'exceptions',
    title: 'Exceptions',
    subtitle: 'Code exceptions and employee exceptions in one controlled area.',
    status: 'Planned',
    icon: 'shield-checkmark-outline',
  },
  {
    key: 'demand',
    title: 'Demand',
    subtitle: 'Date, group, shift, code, minimum coverage, role, and gender requirements.',
    status: 'Planned',
    icon: 'bar-chart-outline',
  },
  {
    key: 'periodOverrides',
    title: 'Period Overrides',
    subtitle: 'Ramadan, Eid, low census, and custom period rule overrides.',
    status: 'Planned',
    icon: 'calendar-number-outline',
  },
  {
    key: 'analyzer',
    title: 'Analyzer',
    subtitle: 'Readiness checks before any draft schedule can be generated.',
    status: 'Disabled',
    icon: 'analytics-outline',
  },
  {
    key: 'draftScheduler',
    title: 'Draft Scheduler',
    subtitle: 'Future draft-only schedule generation. No production schedule replacement.',
    status: 'Disabled',
    icon: 'calendar-outline',
  },
  {
    key: 'reviewDraft',
    title: 'Review Draft',
    subtitle: 'Future owner review board for conflicts, gaps, hours, and warnings.',
    status: 'Disabled',
    icon: 'clipboard-outline',
  },
  {
    key: 'publish',
    title: 'Publish',
    subtitle: 'Locked until draft review, audit, rollback, and owner approval are complete.',
    status: 'Locked',
    icon: 'cloud-upload-outline',
  },
];

function getStatusTone(status: WorkbenchStatus) {
  if (status === 'Setup Needed') return { bg: colors.amberSoft, fg: colors.amber };
  if (status === 'Needs Review') return { bg: colors.purpleSoft, fg: colors.purple };
  if (status === 'Planned') return { bg: colors.blueSoft, fg: colors.blue };
  if (status === 'Locked') return { bg: colors.redSoft, fg: colors.red };
  return { bg: colors.lightBorder, fg: colors.mutedText };
}

export default function SchedulingEngineWorkbenchScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const isOwner = roleKey(user?.role) === 'owner';
  const allowed = canOwnerPreviewSchedulingEngine(isOwner);

  function renderCard(card: WorkbenchCard) {
    const tone = getStatusTone(card.status);

    return (
      <PremiumCard key={card.key} style={s.card}>
        <View style={s.cardTop}>
          <View style={s.iconWrap}>
            <Ionicons name={card.icon} size={22} color={colors.coral} />
          </View>
          <View style={s.cardCopy}>
            <Text style={s.cardTitle}>{card.title}</Text>
            <Text style={s.cardSubtitle}>{card.subtitle}</Text>
          </View>
        </View>
        <View style={s.cardFooter}>
          <View style={[s.statusBadge, { backgroundColor: tone.bg }]}>
            <Text style={[s.statusText, { color: tone.fg }]}>{card.status}</Text>
          </View>
          <Text style={s.disabledAction}>Shell only</Text>
        </View>
      </PremiumCard>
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
              This screen is a safe shell only. It does not generate schedules, write to Firebase, publish drafts, or change the current schedule.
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
        </View>

        <Text style={s.sectionLabel}>Workflow</Text>
        {WORKBENCH_CARDS.map(renderCard)}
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
  card: {
    padding: 14,
    marginBottom: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconWrap: {
    width: 43,
    height: 43,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coralSoft,
  },
  cardCopy: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 4,
  },
  cardSubtitle: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 11,
    borderTopWidth: 1,
    borderTopColor: colors.lightBorder,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '900',
  },
  disabledAction: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
  },
  blockedWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: 18,
  },
  blockedCard: {
    alignItems: 'center',
    padding: 22,
  },
  blockedIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.redSoft,
    marginBottom: 12,
  },
  blockedTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '900',
    marginBottom: 8,
  },
  blockedText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 16,
  },
  backButton: {
    minWidth: 120,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 18,
    backgroundColor: colors.navy,
  },
  backButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
});
