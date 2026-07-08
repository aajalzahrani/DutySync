import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import {
  EMPLOYEE_PROFILE_READINESS_ITEMS,
  type EmployeeProfileReadinessItem,
} from './schedulingEngine/realWorkbenchWorkflow';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import { colors, shadow } from './theme';

function getItemTone(status: EmployeeProfileReadinessItem['status']) {
  if (status === 'Required') return { bg: colors.coralSoft, fg: colors.coral };
  if (status === 'Review') return { bg: colors.amberSoft, fg: colors.amber };
  return { bg: colors.blueSoft, fg: colors.blue };
}

export default function SchedulingEmployeeProfilesReadinessScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const allowed = canOwnerPreviewSchedulingEngine(roleKey(user?.role) === 'owner');

  function renderReadinessItem(item: EmployeeProfileReadinessItem) {
    const tone = getItemTone(item.status);

    return (
      <PremiumCard key={item.key} style={s.itemCard}>
        <View style={s.itemTopRow}>
          <View style={s.checkIcon}>
            <Ionicons name="checkmark-circle-outline" size={21} color={colors.sage} />
          </View>
          <View style={s.itemCopy}>
            <Text style={s.itemTitle}>{item.title}</Text>
            <Text style={s.itemDescription}>{item.description}</Text>
          </View>
        </View>
        <View style={[s.itemBadge, { backgroundColor: tone.bg }]}>
          <Text style={[s.itemBadgeText, { color: tone.fg }]}>{item.status}</Text>
        </View>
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
            <Text style={s.heroTitle}>Profile Review First</Text>
            <Text style={s.heroText}>
              This is the first real workflow step. Profiles must be reviewed before Booking, Exceptions, Demand, Analyzer, or Draft Scheduler can be trusted.
            </Text>
          </View>
        </PremiumCard>

        <View style={s.summaryGrid}>
          <PremiumCard style={s.summaryCard}>
            <Text style={s.summaryValue}>Owner</Text>
            <Text style={s.summaryLabel}>Access</Text>
          </PremiumCard>
          <PremiumCard style={s.summaryCard}>
            <Text style={s.summaryValue}>Read-only</Text>
            <Text style={s.summaryLabel}>Mode</Text>
          </PremiumCard>
          <PremiumCard style={s.summaryCard}>
            <Text style={s.summaryValue}>No write</Text>
            <Text style={s.summaryLabel}>Firebase</Text>
          </PremiumCard>
        </View>

        <PremiumCard style={s.workflowCard}>
          <Text style={s.workflowTitle}>What this step owns</Text>
          <Text style={s.workflowText}>
            Scheduling Profile is the source of scheduling decisions. Staff Directory stays the identity source. Working Areas are suggestions only.
          </Text>
          <TouchableOpacity
            style={s.primaryButton}
            activeOpacity={0.88}
            onPress={() => navigation.navigate('SchedulingProfileReview', { user })}
          >
            <Ionicons name="open-outline" size={18} color="#fff" />
            <Text style={s.primaryButtonText}>Open current Profile Review</Text>
          </TouchableOpacity>
        </PremiumCard>

        <Text style={s.sectionLabel}>Readiness checklist</Text>
        {EMPLOYEE_PROFILE_READINESS_ITEMS.map(renderReadinessItem)}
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
    fontSize: 14,
    fontWeight: '900',
    textAlign: 'center',
  },
  summaryLabel: {
    color: colors.mutedText,
    fontSize: 11,
    fontWeight: '900',
    marginTop: 3,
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
  sectionLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginLeft: 4,
    textTransform: 'uppercase',
  },
  itemCard: {
    padding: 14,
    marginBottom: 10,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
  },
  checkIcon: {
    width: 36,
    height: 36,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sageSoft,
  },
  itemCopy: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    marginBottom: 4,
  },
  itemDescription: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  itemBadge: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 12,
  },
  itemBadgeText: {
    fontSize: 11,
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
