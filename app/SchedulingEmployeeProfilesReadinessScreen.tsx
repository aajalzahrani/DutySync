import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import {
  buildBulkActionPreview,
  buildPrepareStaffRepairPlan,
  choosePrepareStaffNextIssue,
  hasSearchOrFilterActive,
  type BulkActionPreview,
  type PrepareStaffRepairIssueKey,
} from './schedulingEngine/prepareStaffRepairModel';
import {
  SCHEDULING_HOME_GROUP_OPTIONS,
  SCHEDULING_CATEGORY_OPTIONS,
  SCHEDULING_CROSS_COVERAGE_OPTIONS,
  SCHEDULING_RELIGION_OPTIONS,
  autoFillMissingSchedulingProfiles,
  bulkMarkSchedulingProfilesReady,
  bulkSetSchedulingProfileHomeGroup,
  bulkSetSchedulingProfileReligion,
  bulkSetSchedulingProfileCategory,
  bulkSetSchedulingProfileCrossCoverage,
  loadSchedulingProfileReadinessSnapshot,
  syncSchedulingProfilesFromStaffDirectory,
  type SchedulingProfileReadinessRow,
  type SchedulingProfileReadinessSnapshot,
} from './schedulingProfileService';
import { colors, shadow } from './theme';
import type { ReligionGroup, SchedulingHomeGroupValue } from './schedulingEngine/types';
import type { CrossCoverageEligibility, SchedulingCategory } from './schedulingEngine/types';
import { schedulingProfileCategory, schedulingProfileCrossCoverage, schedulingProfileHomeArea } from './schedulingEngine/employeeSchedulingProfileBulkTools';

type ProfileFilter = 'all' | 'needsReview' | 'missingHomeGroup' | 'missingCategory' | 'crossCoverageReview' | 'missingFirstDate' | 'invalidDates' | 'unmatchedId' | 'ambiguousId' | 'statusConflict' | 'historicalTokenConflict' | 'unknownReligion' | 'ready';

const FILTERS: Array<{ key: ProfileFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'needsReview', label: 'Needs Review' },
  { key: 'missingHomeGroup', label: 'Missing Home Area' },
  { key: 'missingCategory', label: 'Missing Scheduling Category' },
  { key: 'crossCoverageReview', label: 'Cross Coverage Needs Review' },
  { key: 'missingFirstDate', label: 'Missing First/Hiring Date' },
  { key: 'invalidDates', label: 'Invalid Employment Dates' },
  { key: 'unmatchedId', label: 'Unmatched Employee ID' },
  { key: 'ambiguousId', label: 'Ambiguous Employee ID' },
  { key: 'statusConflict', label: 'Status Conflict' },
  { key: 'historicalTokenConflict', label: 'Historical Token Conflict' },
  { key: 'unknownReligion', label: 'Unknown Religion / Ramadan' },
  { key: 'ready', label: 'Ready for Scheduling' },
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
  if (filter === 'missingHomeGroup') return schedulingProfileHomeArea(row.profile) === 'Needs Review';
  if (filter === 'missingCategory') return schedulingProfileCategory(row.profile) === 'Needs Review';
  if (filter === 'crossCoverageReview') return schedulingProfileCrossCoverage(row.profile) === 'Needs Review';
  if (filter === 'missingFirstDate') return !row.profile.firstWorkingDateOverride && !row.employee?.respiratoryHiringDate;
  if (filter === 'invalidDates') return Boolean(row.employee?.lastWorkingDate && (row.profile.firstWorkingDateOverride || row.employee.respiratoryHiringDate) && row.employee.lastWorkingDate < (row.profile.firstWorkingDateOverride || row.employee.respiratoryHiringDate || ''));
  if (filter === 'unmatchedId') return row.issues.includes('Unmatched Employee ID');
  if (filter === 'ambiguousId') return row.issues.includes('Ambiguous Employee ID');
  if (filter === 'historicalTokenConflict') return row.issues.includes('Historical Token Conflict');
  if (filter === 'statusConflict') return row.issues.includes('Status Conflict');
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
  const allowed = ['owner', 'operation'].includes(roleKey(user?.role));
  const [snapshot, setSnapshot] = useState<SchedulingProfileReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProfileFilter>('all');
  const [query, setQuery] = useState('');
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);
  const [pendingPreview, setPendingPreview] = useState<BulkActionPreview | null>(null);

  const rows = snapshot?.rows || [];
  const summary = snapshot?.summary || {
    totalProfiles: 0,
    ready: 0,
    needsReview: 0,
    missingHomeGroup: 0,
    missingScheduleType: 0,
    missingSchedulingCategory: 0,
    crossCoverageNeedsReview: 0,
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
  const filterActive = hasSearchOrFilterActive({ query, filter, showOnlyIssues });
  const repairPlan = useMemo(() => buildPrepareStaffRepairPlan(rows), [rows]);
  const nextRepairIssue = useMemo(() => choosePrepareStaffNextIssue(rows), [rows]);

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

  async function runSyncFromStaffDirectory() {
    Alert.alert('Sync from Staff Directory', 'Create or refresh staff profiles. Existing Owner-confirmed decisions are preserved.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        onPress: async () => {
          setActionLoading('sync');
          try {
            const result = await syncSchedulingProfilesFromStaffDirectory(actorFromUser(user));
            setSnapshot(result.snapshot);
            Alert.alert('Done', `${result.written} staff profile(s) synced from Staff Directory.`);
          } catch (error: any) {
            Alert.alert('Action failed', error?.message || 'Could not save staff profiles. Check Firestore access and try again.');
          } finally {
            setActionLoading(null);
          }
        },
      },
    ]);
  }

  function openBulkPreview(action: BulkActionPreview['action'], value?: ReligionGroup | SchedulingHomeGroupValue) {
    const preview = buildBulkActionPreview({
      action,
      value,
      visibleRows,
      allRows: rows,
      filterActive,
    });

    if (preview.affectedCount === 0 && preview.skippedCount === 0) {
      Alert.alert('Nothing to update', 'No matching staff profiles need this action.');
      return;
    }

    setPendingPreview(preview);
  }

  async function confirmBulkPreview() {
    if (!pendingPreview || pendingPreview.affectedCount === 0) return;
    const preview = pendingPreview;
    setActionLoading(preview.actionName);
    try {
      let written = 0;
      if (preview.action === 'religion') {
        const value = preview.actionName.replace('Bulk Set Religion: ', '') as ReligionGroup;
        written = await bulkSetSchedulingProfileReligion(preview.targetEmployeeIds, value, actorFromUser(user));
      } else if (preview.action === 'homeGroup') {
        const value = preview.actionName.replace('Bulk Set Assigned Team: ', '') as SchedulingHomeGroupValue;
        written = await bulkSetSchedulingProfileHomeGroup(preview.targetEmployeeIds, value, actorFromUser(user));
      } else if (preview.action === 'markReady') {
        written = await bulkMarkSchedulingProfilesReady(preview.targetEmployeeIds, actorFromUser(user));
      } else {
        written = await autoFillMissingSchedulingProfiles(preview.targetEmployeeIds, actorFromUser(user));
      }
      setPendingPreview(null);
      await refreshSnapshot();
      Alert.alert('Done', `${written} staff profile(s) updated.`);
    } catch (error: any) {
      Alert.alert('Action failed', error?.message || 'Could not save staff profiles. Check Firestore access and try again.');
    } finally {
      setActionLoading(null);
    }
  }

  function confirmStructuredBulk(label: string, run: () => Promise<number>) {
    if (!targetIds.length) return;
    Alert.alert(label, `${targetIds.length} visible employee profile(s) will be reviewed and updated.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', onPress: async () => { setActionLoading(label); try { const written = await run(); await refreshSnapshot(); Alert.alert('Done', `${written} profile(s) updated.`); } catch (error: any) { Alert.alert('Action failed', error?.message || 'Could not update profiles.'); } finally { setActionLoading(null); } } },
    ]);
  }

  function runContinueStaffRepair() {
    if (nextRepairIssue === 'syncStaff') {
      runSyncFromStaffDirectory();
      return;
    }
    if (nextRepairIssue === 'missingAssignedTeam' || nextRepairIssue === 'missingScheduleType') {
      openBulkPreview('autoFill');
      return;
    }
    if (nextRepairIssue === 'unknownReligion') {
      setFilter('unknownReligion');
      setShowOnlyIssues(false);
      Alert.alert('Review needed', 'Filter applied. Choose a Religion / Ramadan Category to preview updates.');
      return;
    }
    if (nextRepairIssue === 'needsReview' || nextRepairIssue === 'readyToMarkReady') {
      openBulkPreview('markReady');
      return;
    }
    Alert.alert('Staff Ready', 'Staff profiles look ready. Continue to Rules & Codes from the Scheduling Engine Workbench.');
  }

  function handleRepairItemPress(key: PrepareStaffRepairIssueKey) {
    if (key === 'syncStaff') runSyncFromStaffDirectory();
    else if (key === 'missingAssignedTeam') setFilter('missingHomeGroup');
    else if (key === 'missingScheduleType') openBulkPreview('autoFill');
    else if (key === 'unknownReligion') setFilter('unknownReligion');
    else if (key === 'needsReview') setFilter('needsReview');
    else if (key === 'readyToMarkReady') openBulkPreview('markReady');
    else setFilter('ready');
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

  function renderRepairItem(item: ReturnType<typeof buildPrepareStaffRepairPlan>[number]) {
    const toneColor = item.tone === 'ready' ? colors.sage : item.tone === 'blocked' ? colors.red : item.tone === 'warn' ? colors.amber : colors.blue;
    const bgColor = item.tone === 'ready' ? colors.sageSoft : item.tone === 'blocked' ? colors.redSoft : item.tone === 'warn' ? colors.amberSoft : colors.blueSoft;
    return (
      <View key={item.key} style={s.repairItem}>
        <View style={[s.repairCountBadge, { backgroundColor: bgColor }]}>
          <Text style={[s.repairCount, { color: toneColor }]}>{item.count}</Text>
        </View>
        <View style={s.repairCopy}>
          <Text style={s.repairTitle}>{item.title}</Text>
          <Text style={s.repairText}>{item.explanation}</Text>
          <Text style={s.repairActionText}>Action: {item.recommendedAction}</Text>
        </View>
        <TouchableOpacity style={s.repairButton} activeOpacity={0.86} onPress={() => handleRepairItemPress(item.key)}>
          <Text style={s.repairButtonText}>{item.buttonLabel}</Text>
        </TouchableOpacity>
      </View>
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
          <Text style={s.profileMeta}>Assigned Team: {homeGroupLabel(row.profile.homeGroup)}</Text>
          <Text style={s.profileMeta}>Home Area: {schedulingProfileHomeArea(row.profile)}</Text>
          <Text style={s.profileMeta}>Category: {schedulingProfileCategory(row.profile)}</Text>
          <Text style={s.profileMeta}>Cross Coverage: {schedulingProfileCrossCoverage(row.profile)}</Text>
          <Text style={s.profileMeta}>Schedule Type: {row.profile.scheduleType || 'Missing'}</Text>
          <Text style={s.profileMeta}>Religion / Ramadan: {row.religionGroup}</Text>
          <Text style={s.profileMeta}>Review Status: {row.profile.reviewStatus.replace(/_/g, ' ')}</Text>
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
            <Text style={s.blockedTitle}>Scheduling access required</Text>
            <Text style={s.blockedText}>
              Employee Scheduling Profiles are available to Owner and Operation roles.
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
      <Modal visible={Boolean(pendingPreview)} transparent animationType="fade" onRequestClose={() => setPendingPreview(null)}>
        <View style={s.modalBackdrop}>
          <View style={[s.previewSheet, { paddingBottom: Math.max(insets.bottom + 16, 28) }]}>
            <View style={s.previewHeader}>
              <View style={s.previewHeaderCopy}>
                <Text style={s.previewTitle}>{pendingPreview?.actionName}</Text>
                <Text style={s.previewSubtitle}>{pendingPreview?.scopeLabel}</Text>
              </View>
              <TouchableOpacity
                style={s.previewClose}
                activeOpacity={0.86}
                onPress={() => setPendingPreview(null)}
                disabled={Boolean(actionLoading)}
              >
                <Ionicons name="close" size={22} color={colors.navy} />
              </TouchableOpacity>
            </View>

            <View style={s.previewStats}>
              <View style={s.previewStat}>
                <Text style={s.previewStatValue}>{pendingPreview?.affectedCount || 0}</Text>
                <Text style={s.previewStatLabel}>Will update</Text>
              </View>
              <View style={s.previewStat}>
                <Text style={[s.previewStatValue, { color: colors.amber }]}>{pendingPreview?.skippedCount || 0}</Text>
                <Text style={s.previewStatLabel}>Skipped</Text>
              </View>
            </View>

            <Text style={s.previewSectionTitle}>First 5 affected staff</Text>
            <View style={s.previewList}>
              {pendingPreview?.sample.length ? pendingPreview.sample.map((row) => (
                <View key={`${row.employeeId}-${row.name}`} style={s.previewRow}>
                  <View style={s.previewRowCopy}>
                    <Text style={s.previewRowName} numberOfLines={1}>{row.name}</Text>
                    <Text style={s.previewRowMeta}>KFMC {row.employeeId}</Text>
                    <Text style={s.previewRowMeta}>Current: {row.currentValue}</Text>
                    <Text style={row.skipReason ? s.previewSkipText : s.previewNewText}>
                      {row.skipReason ? `Skipped: ${row.skipReason}` : `New: ${row.newValue}`}
                    </Text>
                  </View>
                </View>
              )) : (
                <Text style={s.previewEmpty}>No staff profiles will be updated.</Text>
              )}
            </View>

            <View style={s.previewActions}>
              <TouchableOpacity
                style={s.previewCancelButton}
                activeOpacity={0.86}
                onPress={() => setPendingPreview(null)}
                disabled={Boolean(actionLoading)}
              >
                <Text style={s.previewCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.previewConfirmButton, (!pendingPreview?.affectedCount || Boolean(actionLoading)) && s.disabledButton]}
                activeOpacity={0.86}
                onPress={confirmBulkPreview}
                disabled={!pendingPreview?.affectedCount || Boolean(actionLoading)}
              >
                {actionLoading ? <ActivityIndicator size="small" color="#fff" /> : null}
                <Text style={s.previewConfirmText}>Confirm Update</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <ScrollView
        contentContainerStyle={[s.scrollContent, { paddingBottom: Math.max(insets.bottom + 120, 152) }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refreshSnapshot} />}
      >
        <AppHeader title="Prepare Staff" subtitle="Sync staff, fix missing scheduling details, and mark ready profiles." user={user} />

        <PremiumCard style={s.heroCard}>
          <View style={s.heroIconWrap}>
            <Ionicons name="people-outline" size={27} color="#fff" />
          </View>
          <View style={s.heroCopy}>
            <Text style={s.heroTitle}>Prepare staff for scheduling</Text>
            <Text style={s.heroText}>
              Staff Directory provides identity. Prepare Staff keeps the scheduling decisions: assigned team, schedule type, and Ramadan category.
            </Text>
          </View>
        </PremiumCard>

        <View style={s.summaryGrid}>
          {renderSummaryCard('Total Profiles', summary.totalProfiles)}
          {renderSummaryCard('Ready', summary.ready, 'ready')}
          {renderSummaryCard('Need Review', summary.needsReview, 'warn')}
          {renderSummaryCard('Missing Team', summary.missingHomeGroup, 'blocked')}
          {renderSummaryCard('Missing Type', summary.missingScheduleType, 'blocked')}
          {renderSummaryCard('Missing Category', summary.missingSchedulingCategory, 'blocked')}
          {renderSummaryCard('Cross Cover Review', summary.crossCoverageNeedsReview, 'warn')}
          {renderSummaryCard('Unknown Ramadan', summary.unknownReligion, 'warn')}
          {renderSummaryCard('Inactive', summary.inactive)}
        </View>

        <PremiumCard style={s.repairCard}>
          <View style={s.repairHeader}>
            <View>
              <Text style={s.workflowTitle}>Repair Plan</Text>
              <Text style={s.workflowText}>Work through the highest-impact staff issues before planning demand.</Text>
            </View>
            <TouchableOpacity style={s.continueButton} activeOpacity={0.88} onPress={runContinueStaffRepair}>
              <Text style={s.continueButtonText}>{nextRepairIssue === 'staffReady' ? 'Staff Ready' : 'Continue Staff Repair'}</Text>
            </TouchableOpacity>
          </View>
          <View style={s.repairList}>
            {repairPlan.map(renderRepairItem)}
          </View>
        </PremiumCard>

        <PremiumCard style={s.workflowCard}>
          <Text style={s.workflowTitle}>Owner actions</Text>
          <Text style={s.workflowText}>
            These actions update staff scheduling profiles only. Preview bulk changes before saving.
          </Text>
          <View style={s.actionGrid}>
            {renderActionButton('Sync from Staff Directory', 'cloud-download-outline', runSyncFromStaffDirectory)}
            {renderActionButton('Auto-fill Missing', 'sparkles-outline', () => openBulkPreview('autoFill'), !canRunBulk)}
            {renderActionButton('Mark Ready', 'checkmark-done-outline', () => openBulkPreview('markReady'), !canRunBulk)}
          </View>
        </PremiumCard>

        <PremiumCard style={s.bulkCard}>
          <Text style={s.workflowTitle}>Bulk Set Religion / Ramadan Category</Text>
          <View style={s.pillWrap}>
            {SCHEDULING_RELIGION_OPTIONS.map((religion) => renderPill(religion, false, () => openBulkPreview('religion', religion as ReligionGroup)))}
          </View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Assigned Team</Text>
          <View style={s.pillWrap}>
            {SCHEDULING_HOME_GROUP_OPTIONS.map((group) => renderPill(homeGroupLabel(group), false, () => openBulkPreview('homeGroup', group)))}
          </View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Scheduling Category</Text>
          <View style={s.pillWrap}>{SCHEDULING_CATEGORY_OPTIONS.map((category) => renderPill(category, false, () => confirmStructuredBulk(`Set ${category}`, () => bulkSetSchedulingProfileCategory(targetIds, category as SchedulingCategory, actorFromUser(user)))))}</View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Cross Coverage</Text>
          <View style={s.pillWrap}>{SCHEDULING_CROSS_COVERAGE_OPTIONS.map((value) => renderPill(value, false, () => confirmStructuredBulk(`Set Cross Coverage ${value}`, () => bulkSetSchedulingProfileCrossCoverage(targetIds, value as CrossCoverageEligibility, actorFromUser(user)))))}</View>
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
            <Text style={s.loadingText}>Loading staff preparation details...</Text>
          </PremiumCard>
        ) : null}

        {visibleRows.length === 0 && snapshot ? (
          <PremiumCard style={s.loadingCard}>
            <Text style={s.loadingText}>{rows.length === 0 ? 'Start by syncing from Staff Directory.' : 'No matching staff profiles.'}</Text>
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
            Demand becomes reliable after active staff are reviewed, assigned to a team, and have a schedule type.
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
  repairCard: {
    padding: 16,
    marginBottom: 12,
  },
  repairHeader: {
    gap: 12,
    marginBottom: 12,
  },
  continueButton: {
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  continueButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
  repairList: {
    gap: 10,
  },
  repairItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: colors.cream,
    padding: 10,
  },
  repairCountBadge: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  repairCount: {
    fontSize: 16,
    fontWeight: '900',
  },
  repairCopy: {
    flex: 1,
    minWidth: 0,
  },
  repairTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '900',
  },
  repairText: {
    color: colors.mutedText,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
    marginTop: 2,
  },
  repairActionText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '900',
    lineHeight: 15,
    marginTop: 4,
  },
  repairButton: {
    minHeight: 38,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
  },
  repairButtonText: {
    color: colors.navy,
    fontSize: 11,
    fontWeight: '900',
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
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(7, 22, 45, 0.46)',
  },
  previewSheet: {
    maxHeight: '82%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.cream,
    padding: 18,
    ...shadow.soft,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 14,
  },
  previewHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },
  previewTitle: {
    color: colors.text,
    fontSize: 21,
    fontWeight: '900',
  },
  previewSubtitle: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
    marginTop: 4,
  },
  previewClose: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  previewStats: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  previewStat: {
    flex: 1,
    borderRadius: 18,
    backgroundColor: '#fff',
    padding: 13,
    borderWidth: 1,
    borderColor: colors.lightBorder,
  },
  previewStatValue: {
    color: colors.sage,
    fontSize: 21,
    fontWeight: '900',
  },
  previewStatLabel: {
    color: colors.mutedText,
    fontSize: 11,
    fontWeight: '900',
    marginTop: 3,
  },
  previewSectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
    marginBottom: 8,
  },
  previewList: {
    gap: 8,
    marginBottom: 14,
  },
  previewRow: {
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    padding: 12,
  },
  previewRowCopy: {
    minWidth: 0,
  },
  previewRowName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '900',
  },
  previewRowMeta: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  previewNewText: {
    color: colors.sage,
    fontSize: 12,
    fontWeight: '900',
    marginTop: 5,
  },
  previewSkipText: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: '900',
    marginTop: 5,
  },
  previewEmpty: {
    color: colors.mutedText,
    fontSize: 13,
    fontWeight: '800',
  },
  previewActions: {
    flexDirection: 'row',
    gap: 10,
  },
  previewCancelButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCancelText: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '900',
  },
  previewConfirmButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  previewConfirmText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '900',
  },
});
