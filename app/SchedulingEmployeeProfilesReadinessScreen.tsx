import Ionicons from './icons/DutySyncIonicons';
import DateTimePicker from './components/SemanticDateTimePicker';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import { pickUserFacingErrorCopy } from './ui/userFacingError';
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
  schedulingCategoryDisplayLabel,
  SCHEDULING_CROSS_COVERAGE_OPTIONS,
  SCHEDULING_RELIGION_OPTIONS,
  autoFillMissingSchedulingProfiles,
  bulkMarkSchedulingProfilesReady,
  bulkSetSchedulingProfileHomeGroup,
  bulkSetSchedulingProfileReligion,
  bulkClearSchedulingProfileReligionOverride,
  bulkSetSchedulingProfileCategory,
  bulkSetSchedulingProfileCrossCoverage,
  bulkConfirmSuggestedSchedulingProfileHomeArea,
  bulkSetSchedulingProfilePeriodParticipation,
  loadSchedulingProfileReadinessSnapshot,
  SCHEDULING_PERIOD_EXCLUSION_REASON_OPTIONS,
  syncSchedulingProfilesFromStaffDirectory,
  type SchedulingProfileReadinessRow,
  type SchedulingProfileReadinessSnapshot,
} from './schedulingProfileService';
import { colors, shadow } from './theme';
import type { ReligionGroup, SchedulingHomeGroupValue } from './schedulingEngine/types';
import type { CrossCoverageEligibility, SchedulingCategory, SchedulingPeriodExclusionReason } from './schedulingEngine/types';
import { schedulingProfileCategory, schedulingProfileCrossCoverage, schedulingProfileHomeArea } from './schedulingEngine/employeeSchedulingProfileBulkTools';
import { formatLocalIsoDate } from './schedulingEngine/schedulingPeriodUtils';

type ProfileFilter = 'all' | 'needsReview' | 'missingHomeGroup' | 'missingCategory' | 'crossCoverageReview' | 'missingFirstDate' | 'invalidDates' | 'unmatchedId' | 'ambiguousId' | 'statusConflict' | 'historicalTokenConflict' | 'unknownReligion' | 'ready' | 'readyCC' | 'readyGC' | 'excluded' | 'fullExclusionPlan' | 'historicalWorkbookOnly' | 'inactive' | 'suggestedCC' | 'suggestedGC' | 'nineHour' | 'trainee' | 'specialRole' | 'notScheduled';

const FILTERS: Array<{ key: ProfileFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'readyCC', label: 'Ready 12-Hour CC' },
  { key: 'readyGC', label: 'Ready 12-Hour GC' },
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
  { key: 'excluded', label: 'Period Excluded' },
  { key: 'fullExclusionPlan', label: 'Full-Exclusion Plan' },
  { key: 'historicalWorkbookOnly', label: 'Historical Workbook Only' },
  { key: 'inactive', label: 'Inactive' },
  { key: 'suggestedCC', label: 'Suggested CC' },
  { key: 'suggestedGC', label: 'Suggested GC' },
  { key: 'nineHour', label: '9-Hour Staff' },
  { key: 'trainee', label: 'Orientee / Student' },
  { key: 'specialRole', label: 'Special Role' },
  { key: 'notScheduled', label: 'Not Scheduled' },
  { key: 'ready', label: 'Ready for Scheduling' },
];

function homeGroupLabel(value: SchedulingHomeGroupValue): string {
  return value.replace(/_/g, ' ');
}

function actorFromUser(user: any) {
  return {
    employeeId: user?.employeeId || user?.staffId || user?.id || null,
    email: user?.email || null,
    role: roleKey(user?.role),
  };
}

function rowMatchesFilter(row: SchedulingProfileReadinessRow, filter: ProfileFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'ready') return row.ready;
  if (filter === 'readyCC') return row.ready && schedulingProfileHomeArea(row.profile) === 'CC' && schedulingProfileCategory(row.profile) === '12-Hour Shift Staff';
  if (filter === 'readyGC') return row.ready && schedulingProfileHomeArea(row.profile) === 'GC' && schedulingProfileCategory(row.profile) === '12-Hour Shift Staff';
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
  if (filter === 'excluded') return row.participationExcluded;
  if (filter === 'fullExclusionPlan') return row.fullExclusionPlan;
  if (filter === 'historicalWorkbookOnly') return false;
  if (filter === 'inactive') return !row.active;
  if (filter === 'suggestedCC') return row.suggestions?.homeScheduleArea === 'CC';
  if (filter === 'suggestedGC') return row.suggestions?.homeScheduleArea === 'GC';
  if (filter === 'nineHour') return schedulingProfileCategory(row.profile) === '9-Hour Staff' || row.suggestions?.schedulingCategory === '9-Hour Staff';
  if (filter === 'trainee') return schedulingProfileCategory(row.profile) === 'Trainee / Student';
  if (filter === 'specialRole') return schedulingProfileCategory(row.profile) === 'Special Role' || row.suggestions?.schedulingCategory === 'Special Role';
  if (filter === 'notScheduled') return schedulingProfileCategory(row.profile) === 'Not Scheduled';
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

function ReadinessDateField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : formatLocalIsoDate(new Date());
  return <View style={s.periodDateField}><Text style={s.bulkHint}>{label}</Text><TouchableOpacity style={s.periodInput} onPress={() => setOpen(true)}><Ionicons name="calendar-outline" size={17} color={colors.coral} /><Text style={s.periodInputText}>{value || 'Select date'}</Text></TouchableOpacity>{open ? <DateTimePicker value={new Date(`${selected}T12:00:00`)} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, date) => { if (Platform.OS !== 'ios') setOpen(false); if (date) onChange(formatLocalIsoDate(date)); }} /> : null}</View>;
}

export default function SchedulingEmployeeProfilesReadinessScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
  const user = route?.params?.user || {};
  const insets = useSafeAreaInsets();
  const userRole = roleKey(user?.role);
  const allowed = ['owner', 'operation'].includes(userRole);
  const isOwner = userRole === 'owner';
  const [snapshot, setSnapshot] = useState<SchedulingProfileReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProfileFilter>('all');
  const [query, setQuery] = useState('');
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);
  const [pendingPreview, setPendingPreview] = useState<BulkActionPreview | null>(null);
  const [periodStart, setPeriodStart] = useState(String(route?.params?.startDate || ''));
  const [periodEnd, setPeriodEnd] = useState(String(route?.params?.endDate || ''));
  const [exclusionReason, setExclusionReason] = useState<SchedulingPeriodExclusionReason>('External Plan');
  const [exclusionNote, setExclusionNote] = useState('');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<Set<string>>(new Set());
  const [religionOverrideReason, setReligionOverrideReason] = useState('');
  const readinessContext = useMemo(() => ({
    fullExclusionEmployeeIds: Array.isArray(route?.params?.fullExclusionEmployeeIds) ? route.params.fullExclusionEmployeeIds.map(String) : [],
    historicalWorkbookOnlyCount: Math.max(0, Number(route?.params?.historicalWorkbookOnlyCount) || 0),
  }), [route?.params?.fullExclusionEmployeeIds, route?.params?.historicalWorkbookOnlyCount]);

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
    periodExcluded: 0,
    fullExclusionPlan: 0,
  };

  const visibleRows = useMemo(
    () => rows
      .filter((row) => rowMatchesFilter(row, filter))
      .filter((row) => (showOnlyIssues ? !row.ready : true))
      .filter((row) => rowMatchesSearch(row, query)),
    [filter, query, rows, showOnlyIssues],
  );

  const selectedRows = rows.filter((row) => selectedEmployeeIds.has(row.profile.employeeId));
  const actionRows = selectedRows.length ? selectedRows : visibleRows;
  const targetIds = actionRows.map((row) => row.profile.employeeId);
  const suggestedCcIds = actionRows.filter((row) => row.suggestions?.homeScheduleArea === 'CC').map((row) => row.profile.employeeId);
  const suggestedGcIds = actionRows.filter((row) => row.suggestions?.homeScheduleArea === 'GC').map((row) => row.profile.employeeId);
  const canRunBulk = targetIds.length > 0 && !actionLoading;
  const filterActive = hasSearchOrFilterActive({ query, filter, showOnlyIssues });
  const repairPlan = useMemo(() => buildPrepareStaffRepairPlan(rows), [rows]);
  const nextRepairIssue = useMemo(() => choosePrepareStaffNextIssue(rows), [rows]);

  const refreshSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await loadSchedulingProfileReadinessSnapshot(readinessContext));
    } catch (error: any) {
      Alert.alert('Load failed', pickUserFacingErrorCopy(error, 'Could not load Scheduling Profiles.'));
    } finally {
      setLoading(false);
    }
  }, [readinessContext]);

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
            await refreshSnapshot();
            Alert.alert(result.writeResult.totalFailed ? 'Completed with failures' : 'Done', `${result.written} staff profile(s) synced from Staff Directory.${result.writeResult.totalFailed ? ` ${result.writeResult.totalFailed} profile(s) remain unchanged and can be retried.` : ''}`);
          } catch (error: any) {
            Alert.alert('Action failed', pickUserFacingErrorCopy(error, 'Could not save staff profiles. Check your access and try again.'));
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
      visibleRows: actionRows,
      allRows: rows,
      filterActive: selectedRows.length > 0 || filterActive,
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
      let writeResult = { totalSucceeded: 0, totalFailed: 0, failedEmployeeIds: [] as string[] };
      if (preview.action === 'religion') {
        const value = preview.actionName.replace('Bulk Set Religion: ', '') as ReligionGroup;
        writeResult = await bulkSetSchedulingProfileReligion(preview.targetEmployeeIds, value, actorFromUser(user), religionOverrideReason.trim() || 'Scheduling readiness bulk override');
      } else if (preview.action === 'homeGroup') {
        const value = preview.actionName.replace('Bulk Set Assigned Team: ', '') as SchedulingHomeGroupValue;
        writeResult = await bulkSetSchedulingProfileHomeGroup(preview.targetEmployeeIds, value, actorFromUser(user));
      } else if (preview.action === 'markReady') {
        writeResult = await bulkMarkSchedulingProfilesReady(preview.targetEmployeeIds, actorFromUser(user));
      } else {
        writeResult = await autoFillMissingSchedulingProfiles(preview.targetEmployeeIds, actorFromUser(user));
      }
      setPendingPreview(writeResult.totalFailed ? { ...preview, targetEmployeeIds: writeResult.failedEmployeeIds, affectedCount: writeResult.failedEmployeeIds.length, skippedCount: 0 } : null);
      await refreshSnapshot();
      Alert.alert(writeResult.totalFailed ? 'Completed with failures' : 'Done', `${writeResult.totalSucceeded} staff profile(s) updated.${writeResult.totalFailed ? ` ${writeResult.totalFailed} profile(s) remain unchanged and can be retried.` : ''}`);
    } catch (error: any) {
      Alert.alert('Action failed', pickUserFacingErrorCopy(error, 'Could not save staff profiles. Check your access and try again.'));
    } finally {
      setActionLoading(null);
    }
  }

  function confirmStructuredBulk(label: string, run: () => Promise<{ totalSucceeded: number; totalFailed: number }>, effect = 'The selected profiles will be re-evaluated before entering automatic generation.', affectedCount = targetIds.length) {
    if (!affectedCount) { Alert.alert('Nothing to update', 'No visible employee matches this action.'); return; }
    Alert.alert(label, `${affectedCount} selected or filtered employee profile(s) will be updated. ${effect} The change can be reversed from this screen or the Profile Editor.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', onPress: async () => { setActionLoading(label); try { const result = await run(); await refreshSnapshot(); Alert.alert(result.totalFailed ? 'Completed with failures' : 'Done', `${result.totalSucceeded} profile(s) updated.${result.totalFailed ? ` ${result.totalFailed} profile(s) remain unchanged and can be retried.` : ''}`); } catch (error: any) { Alert.alert('Action failed', pickUserFacingErrorCopy(error, 'Could not update profiles.')); } finally { setActionLoading(null); } } },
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

  function toggleEmployeeSelection(employeeId: string) {
    setSelectedEmployeeIds((current) => {
      const next = new Set(current);
      if (next.has(employeeId)) next.delete(employeeId);
      else next.add(employeeId);
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedEmployeeIds(new Set(visibleRows.map((row) => row.profile.employeeId)));
  }

  function clearSelection() {
    setSelectedEmployeeIds(new Set());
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
    const statusLabel = !row.active ? 'Inactive' : row.participationExcluded || row.fullExclusionPlan ? 'Excluded' : row.ready ? 'Ready' : 'Review';
    return (
      <PremiumCard key={row.id} style={s.profileRow}>
        <View style={s.profileTop}>
          <TouchableOpacity style={s.selectionToggle} onPress={() => toggleEmployeeSelection(row.profile.employeeId)} accessibilityRole="checkbox" accessibilityState={{ checked: selectedEmployeeIds.has(row.profile.employeeId) }}>
            <Ionicons name={selectedEmployeeIds.has(row.profile.employeeId) ? 'checkbox' : 'square-outline'} size={23} color={selectedEmployeeIds.has(row.profile.employeeId) ? colors.coral : colors.mutedText} />
          </TouchableOpacity>
          <View style={s.profileNameWrap}>
            <Text style={s.profileName} numberOfLines={1}>{row.displayName}</Text>
            <Text style={s.profileId}>KFMC {row.displayId}</Text>
          </View>
          <View style={[s.readyBadge, { backgroundColor: row.ready ? colors.sageSoft : colors.amberSoft }]}>
            <Text style={[s.readyBadgeText, { color: readyColor }]}>{statusLabel}</Text>
          </View>
        </View>
        <View style={s.profileMetaGrid}>
          <Text style={s.profileMeta}>Assigned Team: {homeGroupLabel(row.profile.homeGroup)}</Text>
          <Text style={s.profileMeta}>Home Area: {schedulingProfileHomeArea(row.profile)}</Text>
          <Text style={s.profileMeta}>Category: {schedulingCategoryDisplayLabel(schedulingProfileCategory(row.profile))}</Text>
          <Text style={s.profileMeta}>Cross Coverage: {schedulingProfileCrossCoverage(row.profile)}</Text>
          <Text style={s.profileMeta}>Schedule Type: {row.profile.scheduleType || 'Missing'}</Text>
          <Text style={s.profileMeta}>Religion / Ramadan: {row.religionGroup}</Text>
          <Text style={s.profileMeta}>Directory Religion: {row.profile.sourceReligionGroup || row.employee?.religionGroup || 'Unknown'}</Text>
          <Text style={s.profileMeta}>Review Status: {row.profile.reviewStatus.replace(/_/g, ' ')}</Text>
          <Text style={s.profileMeta}>Directory Status: {row.active ? 'Active' : 'Inactive'}</Text>
          <Text style={s.profileMeta}>Participation: {row.profile.periodParticipation?.status || 'Automatic'}</Text>
        </View>
        {row.profile.religionOverride ? <Text style={s.overrideText}>Override active: {row.profile.religionOverride.value} — {row.profile.religionOverride.reason}</Text> : null}
        {row.suggestions ? <Text style={s.suggestionText}>Suggested: {row.suggestions.homeScheduleArea || 'Home Area review'}; {row.suggestions.schedulingCategory}; Cross Coverage {row.suggestions.crossCoverageEligible}. Confirm before use.</Text> : null}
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
        {...keyboardAwareScrollProps}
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
          {renderSummaryCard('Period Excluded', summary.periodExcluded, 'warn')}
          {renderSummaryCard('Full-Exclusion Plan', summary.fullExclusionPlan, 'warn')}
          {renderSummaryCard('Historical Only', snapshot?.historicalWorkbookOnlyCount || 0)}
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
          <Text style={s.workflowTitle}>Bulk Religion / Ramadan Override</Text>
          <Text style={s.bulkHint}>{selectedRows.length ? `${selectedRows.length} specifically selected employee(s)` : `${visibleRows.length} filtered employee(s)`}. Directory religion remains the source; this creates a visible scheduling override.</Text>
          {isOwner ? <>
            <TextInput style={s.noteInput} value={religionOverrideReason} onChangeText={setReligionOverrideReason} placeholder="Required reason for religion override" placeholderTextColor={colors.mutedText} />
            <View style={s.pillWrap}>
              {SCHEDULING_RELIGION_OPTIONS.map((religion) => renderPill(religion, false, () => {
                if (!religionOverrideReason.trim()) { Alert.alert('Reason required', 'Enter why this scheduling religion override is needed.'); return; }
                confirmStructuredBulk(`Set Religion Override: ${religion}`, () => bulkSetSchedulingProfileReligion(targetIds, religion as ReligionGroup, actorFromUser(user), religionOverrideReason.trim()), 'The Staff Directory value is not changed. The override remains visible and survives synchronization.');
              }))}
              {renderPill('Remove Religion Override', false, () => confirmStructuredBulk('Remove Religion Override', () => bulkClearSchedulingProfileReligionOverride(targetIds, actorFromUser(user)), 'Effective religion returns to the latest Staff Directory value.'))}
            </View>
          </> : <Text style={s.bulkHint}>Only an Owner can create or remove a Religion / Ramadan override. Operation may filter and review the affected profiles.</Text>}
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Assigned Team</Text>
          <View style={s.pillWrap}>
            {SCHEDULING_HOME_GROUP_OPTIONS.map((group) => renderPill(homeGroupLabel(group), false, () => openBulkPreview('homeGroup', group)))}
          </View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Confirm Directory Suggestions</Text>
          <View style={s.pillWrap}>
            {renderPill('Confirm suggested CC', false, () => confirmStructuredBulk('Confirm suggested CC', () => bulkConfirmSuggestedSchedulingProfileHomeArea(suggestedCcIds, 'CC', actorFromUser(user)), 'Only visible employees whose Directory department suggests CC will receive CC as Home Schedule Area.', suggestedCcIds.length))}
            {renderPill('Confirm suggested GC', false, () => confirmStructuredBulk('Confirm suggested GC', () => bulkConfirmSuggestedSchedulingProfileHomeArea(suggestedGcIds, 'GC', actorFromUser(user)), 'Only visible employees whose Directory department suggests GC will receive GC as Home Schedule Area.', suggestedGcIds.length))}
          </View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Scheduling Category</Text>
          <View style={s.pillWrap}>{SCHEDULING_CATEGORY_OPTIONS.map((category) => renderPill(schedulingCategoryDisplayLabel(category), false, () => confirmStructuredBulk(`Set ${schedulingCategoryDisplayLabel(category)}`, () => bulkSetSchedulingProfileCategory(targetIds, category as SchedulingCategory, actorFromUser(user)))))}</View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Bulk Set Cross Coverage</Text>
          <View style={s.pillWrap}>{SCHEDULING_CROSS_COVERAGE_OPTIONS.map((value) => renderPill(value, false, () => confirmStructuredBulk(`Set Cross Coverage ${value}`, () => bulkSetSchedulingProfileCrossCoverage(targetIds, value as CrossCoverageEligibility, actorFromUser(user)))))}</View>
          <Text style={[s.workflowTitle, s.bulkSubTitle]}>Period Participation</Text>
          <View style={s.periodDates}>
            <ReadinessDateField label="Start date" value={periodStart} onChange={setPeriodStart} />
            <ReadinessDateField label="End date" value={periodEnd} onChange={setPeriodEnd} />
          </View>
          <Text style={s.bulkHint}>Exclusion reason</Text>
          <View style={s.pillWrap}>{SCHEDULING_PERIOD_EXCLUSION_REASON_OPTIONS.map((value) => renderPill(value, exclusionReason === value, () => setExclusionReason(value)))}</View>
          {exclusionReason === 'Other' ? <TextInput style={s.noteInput} value={exclusionNote} onChangeText={setExclusionNote} placeholder="Required reason details" placeholderTextColor={colors.mutedText} /> : null}
          <View style={s.pillWrap}>
            {renderPill('Exclude selected period', false, () => {
              if (!periodStart || !periodEnd) { Alert.alert('Schedule period required', 'Enter the selected schedule start and end dates.'); return; }
              if (exclusionReason === 'Other' && !exclusionNote.trim()) { Alert.alert('Note required', 'Other exclusion requires a note.'); return; }
              confirmStructuredBulk('Exclude from selected period', () => bulkSetSchedulingProfilePeriodParticipation(targetIds, { status: 'Excluded', reason: exclusionReason, startDate: periodStart, endDate: periodEnd, note: exclusionNote.trim() || null }, actorFromUser(user)), `Target hours and all home or Cross Coverage availability will be removed from ${periodStart} through ${periodEnd}.`);
            })}
            {renderPill('Return to Automatic', false, () => confirmStructuredBulk('Return to Automatic participation', () => bulkSetSchedulingProfilePeriodParticipation(targetIds, { status: 'Automatic', reason: null, startDate: null, endDate: null, note: null }, actorFromUser(user)), 'Period exclusion metadata will be cleared; all hard eligibility rules still apply.'))}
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
          <View style={s.selectionBar}>
            <Text style={s.resultCount}>{visibleRows.length} filtered • {selectedRows.length} selected</Text>
            <View style={s.selectionActions}>
              <TouchableOpacity style={s.selectionButton} onPress={selectAllFiltered}><Text style={s.selectionButtonText}>Select all filtered</Text></TouchableOpacity>
              <TouchableOpacity style={s.selectionButton} onPress={clearSelection} disabled={!selectedRows.length}><Text style={s.selectionButtonText}>Clear</Text></TouchableOpacity>
            </View>
          </View>
        </PremiumCard>

        {loading && !snapshot ? (
          <PremiumCard style={s.loadingCard}>
            <ActivityIndicator size="small" color={colors.coral} />
            <Text style={s.loadingText}>Loading staff preparation details...</Text>
          </PremiumCard>
        ) : null}

        {filter === 'historicalWorkbookOnly' && snapshot ? (
          <PremiumCard style={s.loadingCard}>
            <Text style={s.loadingText}>{snapshot.historicalWorkbookOnlyCount} historical roster identity row(s) are not present in the current Employee Directory. They remain previous-context information only and receive no scheduling profile or current assignment.</Text>
          </PremiumCard>
        ) : visibleRows.length === 0 && snapshot ? (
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
  periodDates: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  periodInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    color: colors.text,
    fontWeight: '700',
  },
  periodDateField: { flex: 1, minWidth: 0 },
  periodInputText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  noteInput: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.lightBorder,
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingHorizontal: 11,
    color: colors.text,
    fontWeight: '700',
    marginTop: 8,
  },
  bulkHint: {
    color: colors.mutedText,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 10,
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
  selectionBar: { marginTop: 10, gap: 8 }, selectionActions: { flexDirection: 'row', gap: 8 }, selectionButton: { minHeight: 36, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }, selectionButtonText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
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
  selectionToggle: { paddingRight: 8, paddingVertical: 4 },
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
  overrideText: { color: colors.coral, fontSize: 12, fontWeight: '800', lineHeight: 17, marginTop: 8 },
  suggestionText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 18,
    marginTop: 10,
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
