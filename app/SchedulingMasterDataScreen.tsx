import Ionicons from './icons/DutySyncIonicons';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import {
  getSchedulingMasterDataStatus,
  seedSchedulingMasterDataDefaults,
  SCHEDULING_MASTER_DATA_DEFAULT_TOTALS,
  type SchedulingMasterDataStatus,
} from './schedulingOwnerWorkflowService';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import { colors } from './theme';

function statusText(status: SchedulingMasterDataStatus | null) {
  if (!status) return 'Loading';
  const ready =
    status.codeCount >= SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.codes &&
    status.groupCount >= SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.groups &&
    status.workingAreaCount >= SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.workingAreas &&
    status.ruleSetExists;

  return ready ? 'Ready' : 'Setup needed';
}

export default function SchedulingMasterDataScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const allowed = canOwnerPreviewSchedulingEngine(roleKey(user?.role) === 'owner');
  const [status, setStatus] = useState<SchedulingMasterDataStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    try {
      setStatus(await getSchedulingMasterDataStatus());
    } catch (error: any) {
      Alert.alert('Could not load settings', error?.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  async function seedDefaults() {
    Alert.alert(
      'Seed scheduling defaults',
      'This creates or updates the default scheduling codes, groups, working areas, and rule set. It does not publish or change the active schedule.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Seed defaults',
          style: 'default',
          onPress: async () => {
            setSaving(true);
            try {
              const nextStatus = await seedSchedulingMasterDataDefaults(String(user?.employeeId || user?.employeeIdRaw || user?.email || 'owner'));
              setStatus(nextStatus);
              Alert.alert('Scheduling settings saved', 'Master data defaults are ready for Demand and Analyzer setup.');
            } catch (error: any) {
              Alert.alert('Save failed', error?.message || 'Please try again.');
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  }

  if (!allowed) {
    return (
      <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
        <View style={s.centerWrap}>
          <PremiumCard style={s.blockedCard}>
            <Ionicons name="lock-closed-outline" size={30} color={colors.red} />
            <Text style={s.title}>Owner access only</Text>
            <Text style={s.body}>Scheduling Settings are restricted to the Owner role.</Text>
            <TouchableOpacity style={s.secondaryButton} onPress={() => navigation.goBack()} activeOpacity={0.88}>
              <Text style={s.secondaryButtonText}>Back</Text>
            </TouchableOpacity>
          </PremiumCard>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: Math.max(insets.bottom + 96, 132) }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader title="Scheduling Settings" subtitle="Master data for codes, groups, areas, and rules" user={user} />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroTop}>
            <View>
              <Text style={s.kicker}>Master data</Text>
              <Text style={s.heroTitle}>{statusText(status)}</Text>
            </View>
            <View style={s.iconBadge}>
              <Ionicons name="settings-outline" size={24} color={colors.coral} />
            </View>
          </View>
          <Text style={s.body}>
            These records prepare the scheduling engine. Saving here writes only to approved scheduling setup paths and does not affect the current live schedule.
          </Text>
        </PremiumCard>

        {loading && !status ? (
          <View style={s.loadingRow}>
            <ActivityIndicator color={colors.coral} />
            <Text style={s.loadingText}>Loading scheduling settings...</Text>
          </View>
        ) : null}

        <View style={s.grid}>
          <PremiumCard style={s.metricCard}>
            <Text style={s.metricValue}>{status?.codeCount ?? 0}/{SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.codes}</Text>
            <Text style={s.metricLabel}>Codes</Text>
          </PremiumCard>
          <PremiumCard style={s.metricCard}>
            <Text style={s.metricValue}>{status?.groupCount ?? 0}/{SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.groups}</Text>
            <Text style={s.metricLabel}>Groups</Text>
          </PremiumCard>
          <PremiumCard style={s.metricCard}>
            <Text style={s.metricValue}>{status?.workingAreaCount ?? 0}/{SCHEDULING_MASTER_DATA_DEFAULT_TOTALS.workingAreas}</Text>
            <Text style={s.metricLabel}>Working areas</Text>
          </PremiumCard>
          <PremiumCard style={s.metricCard}>
            <Text style={s.metricValue}>{status?.ruleSetExists ? '1/1' : '0/1'}</Text>
            <Text style={s.metricLabel}>Rule set</Text>
          </PremiumCard>
        </View>

        <PremiumCard style={s.actionCard}>
          <Text style={s.title}>Default RCA setup</Text>
          <Text style={s.body}>
            Seed the accepted CC and GC Day/Night Code Catalog, workforce groups, working areas, and recommended base rules. Existing records are merged, not deleted.
          </Text>
          <TouchableOpacity style={[s.primaryButton, saving && s.disabledButton]} disabled={saving} onPress={seedDefaults} activeOpacity={0.88}>
            {saving ? <ActivityIndicator color="#fff" /> : <Ionicons name="cloud-upload-outline" size={18} color="#fff" />}
            <Text style={s.primaryButtonText}>{saving ? 'Saving...' : 'Seed / update defaults'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.secondaryButton} disabled={loading || saving} onPress={loadStatus} activeOpacity={0.88}>
            <Ionicons name="refresh-outline" size={18} color={colors.text} />
            <Text style={s.secondaryButtonText}>Refresh status</Text>
          </TouchableOpacity>
        </PremiumCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  content: {
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 12,
  },
  centerWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  blockedCard: {
    alignItems: 'center',
    gap: 10,
    padding: 20,
  },
  heroCard: {
    padding: 16,
    gap: 10,
    backgroundColor: colors.navy,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  kicker: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  heroTitle: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '900',
    marginTop: 3,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
  },
  body: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCard: {
    flexGrow: 1,
    minWidth: 145,
    padding: 14,
  },
  metricValue: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900',
  },
  metricLabel: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  actionCard: {
    padding: 16,
    gap: 12,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.coral,
  },
  disabledButton: {
    opacity: 0.65,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
  secondaryButton: {
    minHeight: 46,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  loadingText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
  },
});
