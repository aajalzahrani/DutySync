import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import { canOwnerPreviewSchedulingEngine } from './schedulingEngine/features';
import {
  SCHEDULING_HOME_GROUP_OPTIONS,
  SCHEDULING_RELIGION_OPTIONS,
  autoFillMissingSchedulingProfiles,
  bulkMarkSchedulingProfilesReady,
  bulkSetSchedulingProfileHomeGroup,
  bulkSetSchedulingProfileReligion,
  loadSchedulingProfileReadinessSnapshot,
  syncSchedulingProfilesFromStaffDirectory,
  type SchedulingProfileReadinessRow,
  type SchedulingProfileReadinessSnapshot,
} from './schedulingProfileService';
import { colors, shadow } from './theme';
import type { ReligionGroup, SchedulingHomeGroupValue } from './schedulingEngine/types';

type ProfileFilter = 'all' | 'needsReview' | 'missingHomeGroup' | 'unknownReligion' | 'ready';

const FILTERS: Array<{ key: ProfileFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'needsReview', label: 'Needs Review' },
  { key: 'missingHomeGroup', label: 'Missing Home Group' },
  { key: 'unknownReligion', label: 'Unknown Religion' },
  { key: 'ready', label: 'Ready' },
];

function homeGroupLabel(value: SchedulingHomeGroupValue): string {
  return value.replace(/_/g, ' ');
}

function actorFromUser(user: any) {
  return {
    employeeId: user?.employeeId || user?.staffId || user?.id || null,
    email: user?.email || null,
  };
}

function rowMatchesFilter(row: SchedulingProfileReadinessRow, filter: ProfileFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'ready') return row.ready;
  if (filter === 'needsReview') return row.profile.reviewStatus !== 'confirmed';
  if (filter === 'missingHomeGroup') return row.profile.homeGroup === 'UNASSIGNED';
  if (filter === 'unknownReligion') return row.religionGroup === 'Unknown';
  return true;
}

function rowMatchesSearch(row: SchedulingProfileReadinessRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    row.displayName,
    row.displayId,
    row.profile.employeeId,
    row.profile.employeeIdNormalized,
    row.profile.homeGroup,
    row.profile.scheduleType,
    row.religionGroup,
  ].some((value) => String(value || '').toLowerCase().includes(needle));
}

export default function SchedulingEmployeeProfilesReadinessScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const allowed = canOwnerPreviewSchedulingEngine(roleKey(user?.role) === 'owner');
  const [snapshot, setSnapshot] = useState<SchedulingProfileReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProfileFilter>('all');
  const [query, setQuery] = useState('');
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);

  const rows = snapshot?.rows || [];
  const summary = snapshot?.summary || {
    totalProfiles: 0,
    ready: 0,
    needsReview: 0,
    missingHomeGroup: 0,
    unknownReligion: 0,
    inactive: 0,
  };

  const visibleRows = useMemo(
    () => rows
      .filter((row) => rowMatchesFilter(row, filter))
      .filter((row) => (showOnlyIssues ? !row.ready : true))
      .filter((row) => rowMatchesSearch(row, query)),
    [filter, query, rows, showOnlyIssues],
  );

  const targetIds = visibleRows.map((row) => row.profile.employeeId);
  const canRunBulk = targetIds.length > 0 && !actionLoading;

  const refreshSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await loadSchedulingProfileReadinessSnapshot());
    } catch (error: any) {
      Alert.alert('Load failed', error?.message || 'Could not load Scheduling Profiles.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (allowed) {
      refreshSnapshot();
    }
  }, [allowed, refreshSnapshot]));

  async function runConfirmedAction(
    title: string,
    message: string,
    actionKey: string,
    run: () => Promise<number | { written: number; snapshot: SchedulingProfileReadinessSnapshot }>,
  ) {
    if (!canRunBulk && actionKey !== 'sync') return;

    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        onPress: async () => {
          setActionLoading(actionKey);
          try {
            const result = await run();
            if (typeof result === 'object') {
              setSnapshot(result.snapshot);
              Alert.alert('Done', `${result.written} Scheduling Profile(s) synced from Staff Directory.`);
            } else {
              await refreshSnapshot();
              Alert.alert('Done', `${result} Scheduling Profile(s) updated.`);
            }
          } catch (error: any) {
            Alert.alert('Action failed', error?.message || 'Could not complete the action.');
          } finally {
            setActionLoading(null);
          }
        },
      },
    ]);
  }

  function renderSummaryCard(label: string, value: number, tone?: 'ready' | 'warn' | 'blocked') {
    const color = tone === 'ready' ? colors.sage : tone === 'blocked' ? colors.red : colors.text;
    return (
      <PremiumCard style={s.summaryCard} key={label}>
        <Text style={[s.summaryValue, { color }]}>{value}</Text>
        <Text style={s.summaryLabel}>{label}</Text>
      </PremiumCard>
    );
  }

  function renderActionButton(label: string, icon: keyof typeof Ionicons.glyphMap, onPress: () => void, disabled = false) {
    return (
      <TouchableOpacity
        style={[s.actionButton, disabled && s.disabledButton]}
        activeOpacity={0.88}
        disabled={disabled}
        onPress={onPress}
      >
        {actionLoading === label ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name={icon} size={17} color="#fff" />}
        <Text style={s.actionButtonText}>{label}</Text>
      </TouchableOpacity>
    );
  }

  function renderPill(label: string, active: boolean, onPress: () => void) {
    return (
      <TouchableOpacity key={label} style={[s.pill, active && s.pillActive]} activeOpacity={0.86} onPress={onPress}>
        <Text style={[s.pillText, active && s.pillTextActive]}>{label}</Text>
      </TouchableOpacity>
    );
  }

  function renderProfileRow(row: SchedulingProfileReadinessRow) {
    const readyColor = row.ready ? colors.sage : colors.amber;
    return (
      <PremiumCard key={row.id} style={s.profileRow}>
        <View style={s.profileTop}>
          <View style={s.profileNameWrap}>
            <Text style={s.profileName} numberOfLines={1}>{row.displayName}</Text>
            <Text style={s.profileId}>KFMC {row.displayId}</Text>
          </View>
          <View style={[s.readyBadge, { backgroundColor: row.ready ? colors.sageSoft : colors.amberSoft }]}>
            <Text style={[s.readyBadgeText, { color: readyColor }]}>{row.ready ? 'Ready' : 'Review'}</Text>
          </View>
        </View>
        <View style={s.profileMetaGrid}>
          <Text style={s.profileMeta}>Home: {homeGroupLabel(row.profile.homeGroup)}</Text>
          <Text style={s.profileMeta}>Type: {row.profile.scheduleType}</Text>
          <Text style={s.profileMeta}>Religion: {row.religionGroup}</Text>
          <Text style={s.profileMeta}>Status: {row.profile.reviewStatus.replace(/_/g, ' ')}</Text>
        </View>
        {row.issues.length > 0 ? <Text style={s.issueText}>{row.issues.join(' • ')}</Text> : null}
        <TouchableOpacity
          style={s.quickEditButton}
          activeOpacity={0.88}
          onPress={() => navigation.navigate('SchedulingEmployeeProfileEditor', { user, employeeId: row.profile.employeeId })}
        >
          <Ionicons name="create-outline" size={16} color={colors.navy} />
          <Text style={s.quickEditText}>Quick edit</Text>
        </TouchableOpacity>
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
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refreshSnapshot} />}
      >
        <AppHeader title="Employee Profiles" subtitle="Staff Directory connected scheduling profiles" user={user} />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroIconWrap}>
            <Ionicons name="people-outline" size={27} color="#fff" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroTitle}>Scheduling Profile Control</Text>
            <Text style={s.heroText}>
              Sync active staff, fill missing scheduling fields, and review profiles before Demand and Draft Scheduler.
            </Text>
          </View>
        </PremiumCard>

        <View style={s.summaryGrid}>
          {renderSummaryCard('Total Profiles', summary.totalProfiles)}
          {renderSummaryCard('Ready', summary.ready, 'ready')}
          {renderSummaryCard('Need Review', summary.needsReview, 'warn')}
          {renderSummaryCard('Missing Home Group', summary.missingHomeGroup, 'blocked')}
          {renderSummaryCard('Unknown Religion', summary.unknownReligion, 'blocked')}
          {renderSummaryCard('Inactive', summary.inactive)}
        </View>

        <PremiumCard style={s.workflowCard}>
          <Text style={s.workflowTitle}>Owner actions</Text>
          <Text style={s.workflowText}>
            These actions update Scheduling Profiles only. Staff Directory remains the source for identity data.
          </Text>
          <View style={s.actionGrid}>
            {renderActionButton('Sync from Staff Directory', 'cloud-download-outline', () => runConfirmedAction(
              'Sync from Staff Directory',
              'Create or refresh Scheduling Profiles from active Staff Directory records. Existing confirmed scheduling decisions are preserved.',
              'sync',
              () => syncSchedulingProfilesFromStaffDirectory(actorFromUser(user)),
            ))}
            {renderActionButton('Auto-fill Missing', 'sparkles-outline', () => runConfirmedAction(
              'Auto-fill Missing',
              `Auto-fill missing fields for ${targetIds.length} visible profile(s).`,
              'Auto-fill Missing',
              () => autoFillMissingSchedulingProfiles(targetIds, actorFromUser(user)),
            ), !canRunBulk)}
            {renderActionButton('Mark Ready', 'checkmark-done-outline', () => runConfirmedAction(
              'Mark Ready',
              `Mark eligible visible profiles as ready. Profiles with missing Home Group or Unknown religion will stay under review.`,
              'Mark Ready',
              () => bulkMarkSchedulingProfilesReady(targetIds, actorFromUser(user)),
            ), !canRunBulk)}
          </View>
        </PremiumCard>

        <PremiumCard style={s.bulkCard}>
          <Text style={s.workflowTitle}>Bulk Set Religion</Text>
          <View style={s.pillWrap}>
            {SCHEDULING_RELIGION_OPTIONS.map((religion) => renderPill(religion, false, () => runConfirmedAction(
              'Bulk Set Religion',
              `Set religion to ${religion} for ${targetIds.length} visible profile(s).`,
              `religion-${religion}`,
              () => bulkSetSchedulingProfileReligion(targetIds, religion as ReligionGroup, actorFromUser(user)),
            )))}
          </View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Home Group</Text>
          <View style={s.pillWrap}>
            {SCHEDULING_HOME_GROUP_OPTIONS.map((group) => renderPill(homeGroupLabel(group), false, () => runConfirmedAction(
              'Bulk Set Home Group',
              `Set Home Group to ${homeGroupLabel(group)} for ${targetIds.length} visible profile(s).`,
              `home-${group}`,
              () => bulkSetSchedulingProfileHomeGroup(targetIds, group, actorFromUser(user)),
            )))}
          </View>
        </PremiumCard>

        <PremiumCard style={s.filterCard}>
          <View style={s.searchBox}>
            <Ionicons name="search-outline" size={18} color={colors.mutedText} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search by name, KFMC ID, group, or religion"
              placeholderTextColor={colors.mutedText}
              style={s.searchInput}
              autoCapitalize="none"
            />
            {query ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                onPress={() => setQuery('')}
              >
                <Ionicons name="close-circle" size={20} color={colors.mutedText} />
              </TouchableOpacity>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterScroll}>
            {FILTERS.map((item) => renderPill(item.label, filter === item.key, () => setFilter(item.key)))}
            {renderPill('Show Only Issues', showOnlyIssues, () => setShowOnlyIssues((value) => !value))}
          </ScrollView>
          <Text style={s.resultCount}>{visibleRows.length} visible profile(s)</Text>
        </PremiumCard>

        {loading && !snapshot ? (
          <PremiumCard style={s.loadingCard}>
            <ActivityIndicator size="small" color={colors.coral} />
            <Text style={s.loadingText}>Loading Scheduling Profiles...</Text>
          </PremiumCard>
        ) : null}

        {visibleRows.length === 0 && snapshot ? (
          <PremiumCard style={s.loadingCard}>
            <Text style={s.loadingText}>No matching Scheduling Profiles.</Text>
          </PremiumCard>
        ) : null}

        <View style={s.listWrap}>
          {visibleRows.slice(0, 150).map(renderProfileRow)}
        </View>

        <PremiumCard style={s.nextStepCard}>
          <View style={s.nextStepTop}>
            <Ionicons name={summary.needsReview === 0 && summary.missingHomeGroup === 0 ? 'rocket-outline' : 'shield-checkmark-outline'} size={22} color={summary.needsReview === 0 ? colors.sage : colors.amber} />
            <Text style={s.nextStepTitle}>{summary.ready === summary.totalProfiles && summary.totalProfiles > 0 ? 'Ready for Demand' : 'Demand is not ready yet'}</Text>
          </View>
          <Text style={s.nextStepText}>
            Demand stays blocked until active profiles are confirmed, assigned to a Home Group, and clear of review blockers.
          </Text>
          <View style={s.workflowActions}>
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
    flexWrap: 'wrap',
    gap: 9,
    marginBottom: 12,
  },
  summaryCard: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 102,
    padding: 12,
    alignItems: 'center',
  },
  summaryValue: {
    color: colors.text,
    fontSize: 19,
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
    marginBottom: 12,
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
    marginTop: 12,
    gap: 10,
  },
  actionGrid: {
    gap: 9,
  },
  actionButton: {
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
  },
  disabledButton: {
    opacity: 0.45,
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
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
  bulkCard: {
    padding: 16,
    marginBottom: 12,
  },
  bulkSubTitle: {
    marginTop: 13,
  },
  pillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  pillActive: {
    backgroundColor: colors.navy,
    borderColor: colors.navy,
  },
  pillText: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '900',
  },
  pillTextActive: {
    color: '#fff',
  },
  filterCard: {
    padding: 14,
    marginBottom: 12,
  },
  searchBox: {
    minHeight: 44,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    backgroundColor: colors.cream,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    paddingVertical: 9,
  },
  filterScroll: {
    gap: 8,
    paddingRight: 10,
  },
  resultCount: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 10,
  },
  loadingCard: {
    padding: 16,
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  loadingText: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
  },
  listWrap: {
    gap: 10,
  },
  profileRow: {
    padding: 14,
  },
  profileTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  profileNameWrap: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
  },
  profileId: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  readyBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  readyBadgeText: {
    fontSize: 11,
    fontWeight: '900',
  },
  profileMetaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  profileMeta: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    minWidth: '45%',
  },
  issueText: {
    color: colors.red,
    fontSize: 12,
    fontWeight: '900',
    marginTop: 9,
  },
  quickEditButton: {
    minHeight: 40,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 12,
  },
  quickEditText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '900',
  },
  nextStepCard: {
    padding: 16,
    marginTop: 12,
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
