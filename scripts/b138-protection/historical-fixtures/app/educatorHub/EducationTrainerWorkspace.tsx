import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { roleKey } from '../DutySyncUI';
import { colors } from '../theme';
import { formatOrienteeShiftLabel, linkedOrienteeDisplayCode, normalizeOrienteeAreaKey } from '../orienteeUtils';
import { isViewAsActive } from '../viewAs/viewAsRuntime';
import { isExecutiveShowcaseRuntimeActive } from '../showcase/executiveShowcaseRuntime';
import { isDemoUser } from '../demoData';
import { initialEventWorkflowState } from '../events/eventWorkflow';
import { loadEventScheduleContext } from '../events/eventScheduleContext';
import { selectAvailableShiftCodeTargets, selectCodeChangeEligibilityAssignments, type ShiftCodeTarget } from '../events/shiftCodeAvailability';
import { createOperationalShiftEvent, ShiftEventOperationalMutationError } from '../events/shiftEventMutation';
import { normalizeCoverageEmployeeId } from '../dashboard/coverage/coverageSelectors';
import {
  buildEducationOrienteeDetailsRows,
  educationOrienteeManualDocId,
  formatEducationTrainerAreaLabel,
  getEducationTileDefaultShift,
  selectAvailableEducationTrainersForOrientee,
  type EducationTrainerCandidate,
} from '../educationOperations/educationTrainerDomain';
import {
  educationManualAssignmentServerTimestamp,
  loadOrienteeManualAssignmentsForDate,
  saveOrienteeManualAssignmentVerified,
} from '../educationOperations/educationTrainerRepository';
import type { OnDutyStaffMember, OrienteeDetailRow, OrienteeManualAssignment, SelectedCoverageTile } from '../dashboard/coverage/coverageTypes';
import { loadTraineeEventDayStatus } from './educatorHubService';
import type { TraineeEventItem } from './educatorHubTypes';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

function codeChangeConflictMessage(error: ShiftEventOperationalMutationError | null) {
  const code = String(error?.mutationCode || '').trim();
  if (code === 'duplicate_event') return 'This employee already has the same active Event for this shift.';
  if (code === 'employee_unavailable' || code === 'employee_remove_conflict') return 'This employee is unavailable on the selected shift.';
  if (code === 'employee_not_working') return 'Code Change is only available while the employee is working on the selected shift.';
  if (code === 'code_change_source_changed' || code === 'stale_revision') return 'The employee assignment changed. Refresh and try again.';
  if (code === 'code_change_noop') return 'Choose a different assignment. This employee is already on that shift code.';
  if (code === 'code_change_history_locked') return 'A later Code Change already exists. Update the latest change instead.';
  if (code === 'source_shift_mismatch' || code === 'target_shift_mismatch') return 'The selected shift does not match the employee schedule.';
  if (code === 'employee_assignment_conflict' || code === 'employee_slot_conflict') return 'Another active assignment change already exists for this employee.';
  if (code === 'code_slot_conflict') return 'That shift code is already occupied.';
  if (code === 'trainee_coverage_required' || code === 'replacement_trainer_unavailable') return 'Choose an available preceptor for each affected orientee day.';
  return 'This Code Change could not be saved. Review the selected assignment and try again.';
}

export default function EducationTrainerWorkspace({ selected, user, navigation, onChanged, onClose }: { selected: SelectedCoverageTile | null; user: any; navigation?: any; onChanged: () => void; onClose: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationTrainer);
  const s = appearance.styles;
  const insets = useSafeAreaInsets();
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const [manualAssignments, setManualAssignments] = useState<OrienteeManualAssignment[]>([]);
  const [traineeEventsById, setTraineeEventsById] = useState<Record<string, TraineeEventItem>>({});
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState('');
  const [assignOrientee, setAssignOrientee] = useState<OrienteeDetailRow | null>(null);
  const [pending, setPending] = useState<{ row: OrienteeDetailRow; trainer: OnDutyStaffMember } | null>(null);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'duty' | 'matches'>('duty');
  const [actionMember, setActionMember] = useState<OnDutyStaffMember | null>(null);
  const [quickCodeChangeMember, setQuickCodeChangeMember] = useState<OnDutyStaffMember | null>(null);
  const [quickCodeChangeTarget, setQuickCodeChangeTarget] = useState<ShiftCodeTarget | null>(null);
  const [quickCodeChangeReason, setQuickCodeChangeReason] = useState('');
  const [quickCodeChangeConflict, setQuickCodeChangeConflict] = useState<ShiftEventOperationalMutationError | null>(null);
  const [savingQuickCodeChange, setSavingQuickCodeChange] = useState(false);
  const pendingNavigationRef = useRef<{ screen: string; params: any } | null>(null);
  const currentRole = roleKey(user?.role);
  const canManageByRole = ['owner', 'operation', 'line_manager', 'supervisor'].includes(currentRole);
  const viewAsReadOnly = isViewAsActive();
  const showcaseBlocked = isExecutiveShowcaseRuntimeActive();
  const canManage = canManageByRole && !viewAsReadOnly && !showcaseBlocked;
  const canUseStaffActions = canManageByRole;
  const canWriteStaffEvents = canManageByRole && !viewAsReadOnly && !showcaseBlocked;
  const rows = useMemo(() => buildEducationOrienteeDetailsRows(selected, manualAssignments), [selected, manualAssignments]);
  const onDutyStaff = useMemo(() => [...(selected?.staff || [])].sort((left, right) => String(left.employeeName || '').localeCompare(String(right.employeeName || ''), 'en')), [selected?.staff]);
  const matched = rows.filter((row) => row.status === 'matched' || row.status === 'manual').length;
  const unmatched = rows.filter((row) => row.status === 'unmatched').length;
  const unassigned = rows.filter((row) => row.status === 'unassigned').length;
  const legacyTrainerMatchColumns = screenWidth >= 560 ? 3 : 2;
  const trainerMatchColumns = screenWidth >= 960 && fontScale <= 1.15 ? 3 : 2;
  const dutyColumns = screenWidth >= 960 && fontScale <= 1.15 ? 3 : 2;
  const quickCodeChangeTargets = useMemo<ShiftCodeTarget[]>(() => {
    if (!selected?.coverageDay) return [];
    return selectAvailableShiftCodeTargets({
      days: [selected.coverageDay],
      shift: getEducationTileDefaultShift(selected),
      excludedEmployeeId: quickCodeChangeMember?.employeeIdNormalized || quickCodeChangeMember?.employeeId || '',
      includeSupervisor: true,
      includeAmbulatoryCodeChange: true,
    });
  }, [selected, quickCodeChangeMember?.employeeId, quickCodeChangeMember?.employeeIdNormalized]);
  const candidates = useMemo(() => selectAvailableEducationTrainersForOrientee(assignOrientee, selected), [assignOrientee, selected, manualAssignments]);
  const filteredCandidates = useMemo(() => { const needle = search.trim().replace(/\s+/g,' ').toLowerCase(); if (!needle) return candidates; return candidates.filter((trainer) => [trainer.employeeName,trainer.employeeId,trainer.employeeIdNormalized,trainer.area,trainer.category,trainer.rosterType,trainer.shiftCode].filter(Boolean).join(' ').toLowerCase().includes(needle)); }, [candidates, search]);

  async function loadAssignments(refresh = false) {
    if (!selected?.date) { setManualAssignments([]); setTraineeEventsById({}); return; }
    if (refresh) setRefreshing(true); else setLoading(true);
    try {
      const [items, eventStatus] = await Promise.all([
        loadOrienteeManualAssignmentsForDate(selected.date, selected),
        loadTraineeEventDayStatus(selected.date).catch((error) => {
          console.log('Education orientee event status load error:', error);
          return { dateKey: selected.date, items: [] as TraineeEventItem[] };
        }),
      ]);
      setManualAssignments(items);
      const nextEvents: Record<string, TraineeEventItem> = {};
      for (const event of eventStatus.items || []) {
        const key = normalizeCoverageEmployeeId(event.orienteeId || '');
        if (!key) continue;
        const existing = nextEvents[key];
        if (!existing || (existing.impactKind !== 'unavailable' && event.impactKind === 'unavailable') || (existing.impactKind === 'support' && event.impactKind === 'code_change')) nextEvents[key] = event;
      }
      setTraineeEventsById(nextEvents);
      setMessage(refresh ? 'Matches refreshed.' : '');
    }
    catch (error) { console.log('Education preceptor assignment load error:', error); setMessage('Could not refresh preceptor matches.'); if (!refresh) { setManualAssignments([]); setTraineeEventsById({}); } }
    finally { setLoading(false); setRefreshing(false); }
  }
  useEffect(() => { setAssignOrientee(null); setPending(null); setSearch(''); setMessage(''); setActiveTab('duty'); setActionMember(null); setQuickCodeChangeMember(null); setQuickCodeChangeTarget(null); setQuickCodeChangeReason(''); setQuickCodeChangeConflict(null); setSavingQuickCodeChange(false); pendingNavigationRef.current = null; void loadAssignments(false); }, [selected?.date, selected?.shift, selected?.area]);

  async function saveAssignment(row: OrienteeDetailRow, trainer: OnDutyStaffMember) {
    if (!selected || saving || !canManage) return;
    const candidate = trainer as EducationTrainerCandidate;
    if (candidate.__currentTrainer) { setAssignOrientee(null); setPending(null); return; }
    const trainerId = normalizeCoverageEmployeeId(trainer.employeeIdNormalized || trainer.employeeId || '');
    const prior = row.manualAssignment;
    const expectedRevision = prior ? ((prior as any).revision == null ? 1 : Number((prior as any).revision)) : 0;
    if (!trainerId || (prior && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1))) {
      setMessage('Preceptor identity or assignment revision is not verified. Refresh matches.');
      setPending(null);
      return;
    }
    try {
      setSaving(true);
      const assignment: OrienteeManualAssignment = {
        date:selected.date,status:'active',orienteeKey:row.key,orienteeName:row.orienteeName,orienteeCode:row.orienteeCode,
        orienteeEmployeeId:row.entry?.employeeId || row.entry?.employeeIdNormalized || '', orienteeEmployeeIdNormalized:row.entry?.employeeIdNormalized || row.entry?.employeeId || '',
        sourceArea:row.sourceArea,targetArea:row.targetArea,targetShift:row.targetShift,
        trainerEmployeeId:trainer.employeeId || trainer.employeeIdNormalized || '', trainerEmployeeIdNormalized:trainer.employeeIdNormalized || trainer.employeeId || '',
        trainerName:trainer.employeeName,trainerShiftCode:trainer.shiftCode,trainerArea:normalizeOrienteeAreaKey(trainer.area || trainer.category || trainer.rosterType),
        assignedBy:user?.employeeId || user?.email || '', assignedByName:user?.fullName || user?.name || '', assignedAt:educationManualAssignmentServerTimestamp(),
      };
      const docId = row.manualAssignment?.id || educationOrienteeManualDocId(selected.date, row.key);
      const persisted = await saveOrienteeManualAssignmentVerified(docId, assignment, { expectedRevision });
      setManualAssignments((current) => [...current.filter((item) => item.orienteeKey !== row.key && item.id !== docId), persisted]);
      setPending(null); setAssignOrientee(null); setSearch(''); setMessage('Preceptor assignment verified.'); onChanged();
    } catch (error: any) {
      const code = String(error?.code || error?.name || 'unknown').slice(0,80);
      const knownMessages: Record<string, string> = {
        'view-as/read-only': "This action isn't available in View As.",
        'executive-showcase/production-blocked': 'Preceptor assignment is unavailable during Executive Showcase.',
        'trainer-assignment/revision-unverified': 'Refresh preceptor matches before assigning.',
        'trainer-assignment/readback-missing': 'The save could not be verified. Refresh matches before retrying.',
        'functions/aborted': 'This assignment or duty context changed. Refresh matches before retrying.',
        'functions/not-found': 'This orientee is not in the current duty roster. Refresh matches.',
        'functions/permission-denied': 'Your current access does not allow this assignment.',
        'functions/unauthenticated': 'Your session expired. Sign in again.',
        'functions/unavailable': 'Connection unavailable. Please try again.',
        'functions/deadline-exceeded': 'The request timed out. Refresh before retrying.',
        'functions/failed-precondition': 'This preceptor is not available for the current duty. Refresh matches.',
      };
      setMessage(knownMessages[code] || 'Could not assign preceptor. Refresh matches and verify the current duty.');
    } finally { setSaving(false); }
  }

  function normalizeAssignableShiftCode(value: any) {
    return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function showMemberActions(member: OnDutyStaffMember) {
    if (!canUseStaffActions) return;
    setActionMember(member);
  }

  function closeQuickCodeChange() {
    if (savingQuickCodeChange) return;
    setQuickCodeChangeMember(null);
    setQuickCodeChangeTarget(null);
    setQuickCodeChangeReason('');
    setQuickCodeChangeConflict(null);
  }

  function handleRequestClose() {
    if (saving || savingQuickCodeChange) return;
    if (quickCodeChangeMember) { closeQuickCodeChange(); return; }
    if (actionMember) { setActionMember(null); return; }
    if (pending) { setPending(null); return; }
    if (assignOrientee) { setAssignOrientee(null); setSearch(''); return; }
    onClose();
  }

  function navigateAfterWorkspaceDismiss(screen: string, params: any) {
    if (Platform.OS === 'ios') {
      pendingNavigationRef.current = { screen, params };
      onClose();
      return;
    }
    onClose();
    navigation?.navigate?.(screen, params);
  }

  function handleWorkspaceDismiss() {
    const pendingNavigation = pendingNavigationRef.current;
    if (!pendingNavigation) return;
    pendingNavigationRef.current = null;
    navigation?.navigate?.(pendingNavigation.screen, pendingNavigation.params);
  }

  function openEventShortcut(member: OnDutyStaffMember) {
    if (!selected || !canWriteStaffEvents) {
      if (viewAsReadOnly) setMessage("This action isn't available in View As.");
      else if (showcaseBlocked) setMessage('Event actions are unavailable while Executive Showcase is active.');
      return;
    }
    const targetShift = getEducationTileDefaultShift(selected) === 'night' ? 'night' : 'day';
    const shiftCode = String(member.shiftCode || '').trim();
    const employeeId = String(member.employeeId || member.employeeIdNormalized || '').trim();
    const employeeName = String(member.employeeName || employeeId || 'Staff').trim();
    setActionMember(null);
    navigateAfterWorkspaceDismiss('EventsTab', {
      user,
      eventPrefill: {
        source: 'education_hub',
        employeeId,
        employeeName,
        date: selected.date,
        shift: targetShift,
        area: 'education',
        code: shiftCode,
        scheduleAssignment: String(member.shiftLabel || member.categoryLabel || member.areaLabel || shiftCode || '').trim(),
      },
    });
  }

  function openQuickCodeChange(member: OnDutyStaffMember) {
    if (!selected || !canWriteStaffEvents) {
      if (viewAsReadOnly) setMessage("This action isn't available in View As.");
      else if (showcaseBlocked) setMessage('Code Change is unavailable while Executive Showcase is active.');
      return;
    }
    const originalCode = normalizeAssignableShiftCode(member.shiftCode);
    const originalArea = 'education';
    const preferred = quickCodeChangeTargets.find((item) => item.code !== originalCode || String(item.area) !== originalArea) || quickCodeChangeTargets[0] || null;
    setActionMember(null);
    setQuickCodeChangeMember(member);
    setQuickCodeChangeTarget(preferred);
    setQuickCodeChangeReason('');
    setQuickCodeChangeConflict(null);
  }

  async function saveQuickCodeChange() {
    if (!selected || !quickCodeChangeMember || !quickCodeChangeTarget || savingQuickCodeChange || !canWriteStaffEvents) return;
    const employeeId = String(quickCodeChangeMember.employeeId || quickCodeChangeMember.employeeIdNormalized || '').trim();
    const employeeName = String(quickCodeChangeMember.employeeName || employeeId || 'Staff').trim();
    const originalShiftCode = normalizeAssignableShiftCode(quickCodeChangeMember.shiftCode);
    const newShiftCode = normalizeAssignableShiftCode(quickCodeChangeTarget.code);
    const originalArea = 'education';
    const reason = quickCodeChangeReason.trim();
    const targetShift = getEducationTileDefaultShift(selected) === 'night' ? 'night' : 'day';

    setQuickCodeChangeConflict(null);
    if (!employeeId && !employeeName) { Alert.alert('Missing employee', 'Could not identify this staff member.'); return; }
    if (!newShiftCode) { Alert.alert('Missing code', 'Select the new shift code.'); return; }
    if (originalShiftCode === newShiftCode && originalArea === String(quickCodeChangeTarget.area)) { Alert.alert('No change selected', 'Pick a different code or area before saving.'); return; }
    if (isDemoUser(user)) { Alert.alert('Demo mode', "Changes aren't available in Demo mode."); return; }
    if (viewAsReadOnly) { Alert.alert('View As', "This action isn't available in View As."); return; }
    if (showcaseBlocked) { Alert.alert('Unavailable', 'Code Change is unavailable while Executive Showcase is active.'); return; }

    const initialWorkflow = initialEventWorkflowState('code_change');
    try {
      setSavingQuickCodeChange(true);
      const freshContext = await loadEventScheduleContext({ employeeId, dates: [selected.date] });
      const freshAssignment = selectCodeChangeEligibilityAssignments(freshContext, [selected.date])[0];
      if (!freshAssignment?.isWorking) { Alert.alert('Code Change unavailable', 'Code Change is only available while the employee is scheduled to work.'); return; }
      const freshTargets = selectAvailableShiftCodeTargets({ days: freshContext.days, shift: targetShift, excludedEmployeeId: employeeId, includeSupervisor: true, includeAmbulatoryCodeChange: true });
      const targetStillAvailable = freshTargets.some((target) => target.area === quickCodeChangeTarget.area && target.code === newShiftCode);
      if (!targetStillAvailable) { Alert.alert('Code no longer available', 'This code is no longer available. Choose another available code.'); return; }
      await createOperationalShiftEvent({
        employeeId,
        employeeIdNormalized: normalizeCoverageEmployeeId(employeeId),
        employeeName,
        lineManagerId: String((quickCodeChangeMember as any).lineManagerId || '').trim(),
        lineManagerName: String((quickCodeChangeMember as any).lineManagerName || '').trim(),
        eventType: 'code_change',
        eventTypeLabel: 'Code Change',
        status: initialWorkflow.status,
        startDate: selected.date,
        endDate: selected.date,
        affectedDates: [selected.date],
        durationDays: 1,
        shift: targetShift,
        area: quickCodeChangeTarget.area,
        originalArea,
        originalShiftCode,
        newShiftCode,
        code: '',
        hours: 0,
        reason,
        notes: '',
        affectsCoverage: true,
        requiresOperationApproval: initialWorkflow.requiresOperationApproval,
        requiresHrEntry: false,
        hrEntryStatus: 'not_required',
        closurePath: 'operation_closure',
        source: 'education_hub_quick_code_change',
        scheduleImpactStatus: 'active',
        followUpStatus: 'not_started',
        scheduleAssignment: String(quickCodeChangeMember.shiftLabel || quickCodeChangeMember.categoryLabel || quickCodeChangeMember.areaLabel || originalShiftCode || '').trim(),
      });
      setQuickCodeChangeMember(null);
      setQuickCodeChangeTarget(null);
      setQuickCodeChangeReason('');
      setQuickCodeChangeConflict(null);
      onChanged();
      Alert.alert('Applied', 'Code change was saved and applied without an approval step.');
    } catch (error) {
      console.log('Education 9D Quick Code Change save error:', error);
      if (error instanceof ShiftEventOperationalMutationError) setQuickCodeChangeConflict(error);
      else Alert.alert('Save failed', 'Could not save this code change.');
    } finally {
      setSavingQuickCodeChange(false);
    }
  }

  if (!selected) return null;
  const readOnlyMessage = viewAsReadOnly ? '' : showcaseBlocked ? 'Preceptor assignment is unavailable during Executive Showcase.' : !canManageByRole ? 'Preceptor assignment is not available for this account.' : '';
  const dismissMode = Platform.OS === 'ios' ? 'interactive' : 'on-drag';
  return (
    <Modal visible transparent animationType="slide" onRequestClose={handleRequestClose} onDismiss={handleWorkspaceDismiss} statusBarTranslucent>
      <View style={s.backdrop}>
        <KeyboardAvoidingView style={s.keyboardAvoider} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0}>
          <SafeAreaView style={[s.safe,{paddingBottom:Math.max(8,insets.bottom)}]} edges={['top','bottom']}>
            <View style={s.sheet} testID="educator-hub-trainer-workspace">
              <View style={s.head}>
                <View style={s.headCopy}>
                  <Text style={s.title}>{selected.title}</Text>
                  <Text style={s.sub}>{selected.date}</Text>
                </View>
                <TouchableOpacity style={[s.close,(saving||savingQuickCodeChange)&&s.disabled]} onPress={handleRequestClose} disabled={saving||savingQuickCodeChange} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close 9D workspace" accessibilityState={{disabled:saving||savingQuickCodeChange}}>
                  <Ionicons name="close" size={22} color={appearanceColor(colors.text, 'text')}/>
                </TouchableOpacity>
              </View>

              <View style={s.metrics}>
                {[["9D",String(selected.value||0)],["Matched",String(matched)],["Needs review",String(unmatched+unassigned)]].map(([label,value])=><View key={label} style={s.metric}><Text style={s.metricValue}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>)}
              </View>

              {!!readOnlyMessage && <View style={s.readOnly}><Ionicons name="lock-closed-outline" size={17} color={appearanceColor(colors.coral, 'accent')}/><Text style={s.readOnlyText}>{readOnlyMessage}</Text></View>}
              {!!message && <Text style={s.message}>{message}</Text>}

              {assignOrientee ? (
                <View style={s.assignPane}>
                  <View style={s.assignHeader}>
                    <TouchableOpacity style={s.back} onPress={()=>{if(!saving){setPending(null);setAssignOrientee(null);setSearch('')}}} disabled={saving} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Back to preceptor matches"><Ionicons name="arrow-back" size={19} color={appearanceColor(colors.navy, 'text')}/></TouchableOpacity>
                    <View style={{flex:1,minWidth:0}}><Text style={s.assignTitle}>{assignOrientee.status==='matched'||assignOrientee.status==='manual'?'Change Preceptor':'Select Preceptor'}</Text><Text style={s.assignSub}>{assignOrientee.orienteeName} · {linkedOrienteeDisplayCode(assignOrientee.orienteeCode, assignOrientee.trainerCode, assignOrientee.hasTrainer && (assignOrientee.status === 'matched' || assignOrientee.status === 'manual'))}</Text></View>
                  </View>
                  {pending ? (
                    <View style={s.confirm}>
                      <Text style={s.confirmTitle}>Confirm preceptor assignment</Text>
                      <Text style={s.confirmLine}>Orientee: {pending.row.orienteeName} ({linkedOrienteeDisplayCode(pending.row.orienteeCode, pending.trainer.shiftCode, true)})</Text>
                      <Text style={s.confirmLine}>Preceptor: {pending.trainer.employeeName}</Text>
                      <View style={s.confirmActions}><TouchableOpacity style={[s.confirmButton,s.cancel]} onPress={()=>!saving&&setPending(null)} disabled={saving}><Text style={s.cancelText}>Cancel</Text></TouchableOpacity><TouchableOpacity style={[s.confirmButton,s.primary]} onPress={()=>void saveAssignment(pending.row,pending.trainer)} disabled={saving}>{saving?<ActivityIndicator color="#fff"/>:<Text style={s.primaryText}>Confirm</Text>}</TouchableOpacity></View>
                    </View>
                  ) : (
                    <>
                      <View style={s.searchBox}><Ionicons name="search-outline" size={17} color={appearanceColor(colors.mutedText, 'secondary')}/><TextInput value={search} onChangeText={setSearch} placeholder="Search preceptors" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchInput} autoCorrect={false} autoCapitalize="none" returnKeyType="search" accessibilityLabel="Search preceptors"/></View>
                      <ScrollView style={s.bodyScroll} contentContainerStyle={s.candidateList} keyboardShouldPersistTaps="handled" keyboardDismissMode={dismissMode}>
                        {filteredCandidates.length?filteredCandidates.map((trainer)=>{const candidate=trainer as EducationTrainerCandidate;const disabled=!canManage||candidate.__currentTrainer||saving||!normalizeCoverageEmployeeId(trainer.employeeIdNormalized||trainer.employeeId||'');return <TouchableOpacity key={String(trainer.employeeIdNormalized||trainer.employeeId||trainer.employeeName)} style={[s.candidate,disabled&&s.disabled]} onPress={()=>!disabled&&setPending({row:assignOrientee,trainer})} disabled={disabled} activeOpacity={0.86} accessibilityRole="button"><View style={s.avatar}><Text style={s.avatarText}>{String(trainer.employeeName||'?').trim().slice(0,2).toUpperCase()}</Text></View><View style={s.candidateCopy}><Text style={s.candidateName}>{trainer.employeeName}</Text><Text style={s.candidateMeta}>{formatEducationTrainerAreaLabel(trainer.area||trainer.category)} · {trainer.shiftCode||'No code'} · {formatOrienteeShiftLabel(trainer.shift)}</Text><View style={s.badges}>{candidate.__currentTrainer?<Text style={[s.badge,s.badgeCurrent]}>Current</Text>:null}{candidate.__suggestedTrainer?<Text style={[s.badge,s.badgeSuggested]}>Suggested</Text>:!candidate.__currentTrainer?<Text style={[s.badge,s.badgeAvailable]}>Available</Text>:null}</View></View><Ionicons name={candidate.__currentTrainer?'checkmark':'chevron-forward'} size={18} color={candidate.__currentTrainer?appearanceColor(colors.sage, 'success'):appearanceColor(colors.navy, 'text')}/></TouchableOpacity>}):<Text style={s.empty}>No preceptors found</Text>}
                      </ScrollView>
                    </>
                  )}
                </View>
              ) : (
                <>
                  <View style={s.segment}>
                    <TouchableOpacity testID="education-9d-on-duty-tab" style={[s.segmentButton,activeTab==='duty'&&s.segmentButtonActive]} onPress={()=>setActiveTab('duty')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{selected:activeTab==='duty'}} accessibilityLabel={`9D On Duty, ${onDutyStaff.length} staff`}>
                      <Ionicons name="people-outline" size={17} color={activeTab==='duty'?appearanceColor(colors.navy, 'text'):appearanceColor(colors.mutedText, 'secondary')}/><Text style={[s.segmentText,activeTab==='duty'&&s.segmentTextActive]}>9D On Duty</Text><View style={[s.segmentCount,activeTab==='duty'&&s.segmentCountActive]}><Text style={[s.segmentCountText,activeTab==='duty'&&s.segmentCountTextActive]}>{onDutyStaff.length}</Text></View>
                    </TouchableOpacity>
                    <TouchableOpacity testID="education-trainer-matches-tab" style={[s.segmentButton,activeTab==='matches'&&s.segmentButtonActive]} onPress={()=>setActiveTab('matches')} activeOpacity={0.86} accessibilityRole="tab" accessibilityState={{selected:activeTab==='matches'}} accessibilityLabel={`Preceptor Matches, ${rows.length} orientees`}>
                      <Ionicons name="git-compare-outline" size={17} color={activeTab==='matches'?appearanceColor(colors.navy, 'text'):appearanceColor(colors.mutedText, 'secondary')}/><Text style={[s.segmentText,activeTab==='matches'&&s.segmentTextActive]}>Preceptor Matches</Text><View style={[s.segmentCount,activeTab==='matches'&&s.segmentCountActive]}><Text style={[s.segmentCountText,activeTab==='matches'&&s.segmentCountTextActive]}>{rows.length}</Text></View>
                    </TouchableOpacity>
                  </View>

                  {activeTab === 'duty' ? (
                    <>
                      <ScrollView testID="education-9d-on-duty-list" style={s.bodyScroll} contentContainerStyle={s.dutyList} keyboardShouldPersistTaps="handled" keyboardDismissMode={dismissMode}>
                        {onDutyStaff.length ? (
                          <View style={s.dutyGrid}>
                            {onDutyStaff.map((member,index)=>{const employeeId=String(member.employeeId||member.employeeIdNormalized||'').trim();const shiftCode=String(member.shiftCode||'9D').trim()||'9D';const initials=String(member.employeeName||'?').trim().split(/\s+/).filter(Boolean).slice(0,2).map((part)=>part[0]).join('').toUpperCase()||'?';return <TouchableOpacity key={`${member.employeeIdNormalized||member.employeeId||member.employeeName||'staff'}-${index}`} testID={`education-9d-staff-card-${index}`} style={[s.dutyCard,dutyColumns===3?s.dutyThree:s.dutyTwo]} onPress={()=>showMemberActions(member)} disabled={!canUseStaffActions} activeOpacity={canUseStaffActions?0.84:1} accessibilityRole={canUseStaffActions?'button':undefined} accessibilityLabel={`${member.employeeName||'Staff member'}, ${shiftCode}, ${employeeId?`ID ${employeeId}`:'employee ID unavailable'}`} accessibilityHint={canUseStaffActions?'Open staff actions':undefined}><View style={s.dutyCardTop}><View style={s.dutyAvatar}><Text style={s.dutyAvatarText}>{initials}</Text></View><View style={s.dutyCopy}><Text style={s.dutyName} numberOfLines={2}>{member.employeeName||'Staff member'}</Text><Text style={s.dutyId} numberOfLines={1}>{employeeId?`ID ${employeeId}`:'ID unavailable'}</Text></View></View><View style={s.dutyCardBottom}>{canUseStaffActions?<View style={s.cardActionMark}><Ionicons name="ellipsis-horizontal" size={15} color={appearanceColor(colors.navy, 'text')}/></View>:<View/>}<View style={s.codePill}><Text style={s.codePillText}>{shiftCode}</Text></View></View></TouchableOpacity>})}
                          </View>
                        ) : (
                          <View style={s.emptyState}><View style={s.emptyIcon}><Ionicons name="people-outline" size={24} color={appearanceColor(colors.purple, 'violet')}/></View><Text style={s.emptyTitle}>No 9D staff on duty</Text></View>
                        )}
                      </ScrollView>
                    </>
                  ) : (
                    <>
                      <View style={s.toolbar}><View style={s.dutyToolbarCopy}><Text style={s.toolbarText}>Preceptor Matches</Text></View><TouchableOpacity style={s.refresh} onPress={()=>void loadAssignments(true)} disabled={refreshing||loading} accessibilityRole="button" accessibilityLabel="Refresh preceptor matches">{refreshing||loading?<ActivityIndicator size="small" color={appearanceColor(colors.navy, 'text')}/>:<Ionicons name="refresh-outline" size={19} color={appearanceColor(colors.navy, 'text')}/>}</TouchableOpacity></View>
                      <ScrollView testID="education-trainer-matches-list" style={s.bodyScroll} contentContainerStyle={s.rows} keyboardShouldPersistTaps="handled" keyboardDismissMode={dismissMode}>
                        {loading&&!rows.length?<View style={s.loading}><ActivityIndicator color={appearanceColor(colors.purple, 'violet')}/><Text style={s.empty}>Loading preceptor matches...</Text></View>:rows.length?<View style={s.rowGrid}>{rows.map((row)=>{const change=row.status==='matched'||row.status==='manual';const rowId=normalizeCoverageEmployeeId(row.entry?.employeeIdNormalized||row.entry?.employeeId||'');const traineeEvent=rowId?traineeEventsById[rowId]:undefined;const unavailable=traineeEvent?.impactKind==='unavailable';const effectiveCode=traineeEvent?.impactKind==='code_change'&&traineeEvent.newShiftCode?traineeEvent.newShiftCode:linkedOrienteeDisplayCode(row.orienteeCode,row.trainerCode,!unavailable&&row.hasTrainer&&(row.status==='matched'||row.status==='manual'));return <View key={row.key} style={[s.matchRow,unavailable&&s.matchRowEvent,trainerMatchColumns===3?s.rowThree:trainerMatchColumns===2?s.rowTwo:s.rowOne]}><View style={s.rowTop}><View style={s.orienteeIcon}><Ionicons name={traineeEvent?'calendar-outline':'person-outline'} size={17} color={traineeEvent?appearanceColor(colors.coral, 'accent'):appearanceColor(colors.purple, 'violet')}/></View><View style={{flex:1,minWidth:0}}><Text style={s.rowName}>{row.orienteeName}</Text><Text style={s.rowMeta}>{effectiveCode} · {row.targetAreaLabel} {row.targetShiftLabel}</Text></View></View>{traineeEvent?<View style={s.traineeEventPill}><Ionicons name={traineeEvent.impactKind==='code_change'?'swap-horizontal-outline':'calendar-outline'} size={13} color={appearanceColor(colors.coral, 'accent')}/><Text style={s.traineeEventPillText}>{traineeEvent.eventTypeLabel}</Text></View>:null}<Text style={s.trainerName}>Preceptor: {unavailable?'Not on duty':row.trainerName}</Text><Text style={s.trainerMeta}>Target: {row.targetAreaLabel} {row.targetShiftLabel}</Text><Text style={[s.status,unavailable||row.status==='unmatched'||row.status==='unassigned'?s.statusWarn:s.statusGood]}>{unavailable?'Orientee event':row.status==='manual'?'Manual':row.status==='matched'?'Matched':row.status==='unmatched'?'Preceptor unavailable':'Not assigned'}</Text><TouchableOpacity style={[s.action,(!canManage||unavailable)&&s.disabled]} onPress={()=>canManage&&!unavailable&&setAssignOrientee(row)} disabled={!canManage||unavailable} accessibilityRole="button"><Text style={s.actionText}>{unavailable?'Unavailable':change?'Change':'Assign'}</Text></TouchableOpacity></View>})}</View>:<Text style={s.empty}>No orientees for this date.</Text>}
                      </ScrollView>
                    </>
                  )}
                </>
              )}

              {!!actionMember && (
                <View style={[StyleSheet.absoluteFillObject,s.inlineActionOverlay]} accessibilityViewIsModal>
                  <View style={s.actionPanel}>
                    <View style={s.actionHandle}/>
                    <View style={s.actionHead}><View style={s.actionIcon}><Ionicons name="calendar-number-outline" size={22} color={appearanceColor(colors.coral, 'accent')}/></View><View style={s.actionHeadCopy}><Text style={s.actionTitle} numberOfLines={2}>{actionMember.employeeName||'Staff'}</Text><Text style={s.actionMeta} numberOfLines={1}>{String(actionMember.shiftCode||'9D')}</Text></View><TouchableOpacity style={s.actionClose} onPress={()=>setActionMember(null)} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close staff actions"><Ionicons name="close" size={20} color={appearanceColor(colors.text, 'text')}/></TouchableOpacity></View>
                    {!canWriteStaffEvents?<View style={s.actionReadOnly}><Ionicons name="lock-closed-outline" size={16} color={appearanceColor(colors.coral, 'accent')}/><Text style={s.actionReadOnlyText}>{viewAsReadOnly?'Actions unavailable':showcaseBlocked?'Actions unavailable during Executive Showcase':'Event actions are unavailable.'}</Text></View>:null}
                    <View style={s.actionButtons}>
                      <TouchableOpacity testID="education-9d-quick-code-change" style={[s.actionButton,s.actionPrimary,!canWriteStaffEvents&&s.disabled]} onPress={()=>openQuickCodeChange(actionMember)} disabled={!canWriteStaffEvents} activeOpacity={0.86} accessibilityRole="button"><Ionicons name="swap-horizontal-outline" size={18} color="#fff"/><Text style={s.actionPrimaryText}>Quick Code Change</Text></TouchableOpacity>
                      <TouchableOpacity testID="education-9d-add-event" style={[s.actionButton,s.actionSecondary,!canWriteStaffEvents&&s.disabled]} onPress={()=>openEventShortcut(actionMember)} disabled={!canWriteStaffEvents} activeOpacity={0.86} accessibilityRole="button"><Ionicons name="calendar-outline" size={18} color={appearanceColor(colors.navy, 'text')}/><Text style={s.actionSecondaryText}>Add Event</Text></TouchableOpacity>
                      <TouchableOpacity style={[s.actionButton,s.actionCancel]} onPress={()=>setActionMember(null)} activeOpacity={0.86} accessibilityRole="button"><Text style={s.actionCancelText}>Cancel</Text></TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}

              {!!quickCodeChangeMember && (
                <View style={[StyleSheet.absoluteFillObject,s.inlineActionOverlay]} accessibilityViewIsModal>
                  <View style={s.quickPanel}>
                    <View style={s.actionHandle}/>
                    <View style={s.actionHead}><View style={s.actionIcon}><Ionicons name="swap-horizontal-outline" size={22} color={appearanceColor(colors.coral, 'accent')}/></View><View style={s.actionHeadCopy}><Text style={s.actionTitle}>Quick Code Change</Text><Text style={s.actionMeta} numberOfLines={1}>{quickCodeChangeMember.employeeName||'Staff'} · {normalizeAssignableShiftCode(quickCodeChangeMember.shiftCode)||'No code'}</Text></View><TouchableOpacity style={s.actionClose} onPress={closeQuickCodeChange} disabled={savingQuickCodeChange} hitSlop={HIT_SLOP} accessibilityRole="button" accessibilityLabel="Close code change"><Ionicons name="close" size={20} color={appearanceColor(colors.text, 'text')}/></TouchableOpacity></View>
                    <ScrollView style={s.quickScroll} contentContainerStyle={s.quickContent} keyboardShouldPersistTaps="handled" keyboardDismissMode={dismissMode} showsVerticalScrollIndicator={false}>
                      <Text style={s.quickLabel}>New code</Text>
                      {quickCodeChangeTargets.length?<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.codeRail} keyboardShouldPersistTaps="handled">{quickCodeChangeTargets.map((target)=>{const selectedTarget=quickCodeChangeTarget?.key===target.key;return <TouchableOpacity key={target.key} style={[s.targetPill,selectedTarget&&s.targetPillActive]} onPress={()=>{setQuickCodeChangeTarget(target);setQuickCodeChangeConflict(null)}} disabled={savingQuickCodeChange} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{selected:selectedTarget}}><Text style={[s.targetPillText,selectedTarget&&s.targetPillTextActive]}>{target.label}</Text></TouchableOpacity>})}</ScrollView>:<View style={s.noTargets}><Ionicons name="information-circle-outline" size={20} color={appearanceColor(colors.mutedText, 'secondary')}/><Text style={s.noTargetsText}>No code options available for this shift.</Text></View>}
                      {!!quickCodeChangeConflict&&<View style={s.conflict}><Ionicons name="shield-outline" size={18} color={appearanceColor(colors.coral, 'accent')}/><View style={{flex:1,minWidth:0}}><Text style={s.conflictTitle}>Schedule conflict</Text><Text style={s.conflictText}>{codeChangeConflictMessage(quickCodeChangeConflict)}</Text></View></View>}
                      <Text style={s.quickLabel}>Reason (optional)</Text>
                      <TextInput value={quickCodeChangeReason} onChangeText={(value)=>{setQuickCodeChangeReason(value);setQuickCodeChangeConflict(null)}} placeholder="Add context if helpful" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.reasonInput} multiline editable={!savingQuickCodeChange} returnKeyType="done" blurOnSubmit accessibilityLabel="Code change reason"/>
                      <View style={s.quickActions}><TouchableOpacity style={[s.quickButton,s.quickCancel,savingQuickCodeChange&&s.disabled]} onPress={closeQuickCodeChange} disabled={savingQuickCodeChange} activeOpacity={0.86}><Text style={s.quickCancelText}>Cancel</Text></TouchableOpacity><TouchableOpacity testID="education-9d-apply-code-change" style={[s.quickButton,s.quickApply,(!quickCodeChangeTarget||savingQuickCodeChange)&&s.disabled]} onPress={()=>void saveQuickCodeChange()} disabled={!quickCodeChangeTarget||savingQuickCodeChange} activeOpacity={0.86}>{savingQuickCodeChange?<ActivityIndicator color="#fff"/>:<Text style={s.quickApplyText}>Apply Code Change</Text>}</TouchableOpacity></View>
                    </ScrollView>
                  </View>
                </View>
              )}
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const baseReviewedStyles=StyleSheet.create({
  backdrop:{flex:1,backgroundColor:'rgba(12,24,44,0.42)',justifyContent:'flex-end'},
  keyboardAvoider:{flex:1,justifyContent:'flex-end'},
  safe:{height:'92%',maxHeight:'92%',backgroundColor:'transparent'},
  sheet:{flex:1,maxHeight:'100%',borderTopLeftRadius:28,borderTopRightRadius:28,backgroundColor:'#FFFDFC',paddingHorizontal:14,paddingTop:14,overflow:'hidden'},
  head:{flexDirection:'row',alignItems:'center',gap:10},headCopy:{flex:1,minWidth:0},title:{color:colors.text,fontSize:20,lineHeight:25,fontWeight:'900',marginTop:2},sub:{color:colors.mutedText,fontSize:12,lineHeight:16,fontWeight:'800',marginTop:2},close:{width:44,height:44,borderRadius:15,backgroundColor:colors.cream2,alignItems:'center',justifyContent:'center'},
  metrics:{minHeight:66,borderRadius:18,backgroundColor:'#F8F6FF',flexDirection:'row',marginTop:12,marginBottom:10},metric:{flex:1,alignItems:'center',justifyContent:'center',padding:6},metricValue:{color:colors.text,fontSize:20,lineHeight:24,fontWeight:'900'},metricLabel:{color:colors.mutedText,fontSize:10.5,lineHeight:13,fontWeight:'900',marginTop:2,textAlign:'center'},
  readOnly:{minHeight:44,borderRadius:14,backgroundColor:'#FFF4F1',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:10,marginBottom:8},readOnlyText:{flex:1,color:colors.coral,fontSize:11.5,lineHeight:16,fontWeight:'800'},message:{color:colors.mutedText,fontSize:11.5,lineHeight:16,fontWeight:'800',marginBottom:7},disabled:{opacity:0.58},
  segment:{minHeight:52,borderRadius:17,backgroundColor:'#F3F0EA',padding:4,flexDirection:'row',gap:4,marginBottom:8},segmentButton:{flex:1,minWidth:0,minHeight:44,borderRadius:14,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:7},segmentButtonActive:{backgroundColor:'#FFFDFC',shadowColor:'#14243A',shadowOpacity:0.07,shadowRadius:7,shadowOffset:{width:0,height:2},elevation:2},segmentText:{flexShrink:1,color:colors.mutedText,fontSize:11.5,lineHeight:15,fontWeight:'900',textAlign:'center'},segmentTextActive:{color:colors.navy},segmentCount:{minWidth:24,height:24,borderRadius:12,backgroundColor:'#E5E1DA',alignItems:'center',justifyContent:'center',paddingHorizontal:5},segmentCountActive:{backgroundColor:'#EEF0FF'},segmentCountText:{color:colors.mutedText,fontSize:10.5,lineHeight:13,fontWeight:'900'},segmentCountTextActive:{color:colors.purple},
  toolbar:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},toolbarText:{color:colors.text,fontSize:15.5,lineHeight:20,fontWeight:'900'},refresh:{width:44,height:44,borderRadius:14,backgroundColor:colors.cream2,alignItems:'center',justifyContent:'center'},dutyToolbar:{minHeight:52,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},dutyToolbarCopy:{flex:1,minWidth:0},adjustedPill:{minHeight:30,borderRadius:999,backgroundColor:'#EAF6EE',flexDirection:'row',alignItems:'center',gap:5,paddingHorizontal:9},adjustedPillText:{color:colors.sage,fontSize:10.5,lineHeight:13,fontWeight:'900'},
  bodyScroll:{flex:1,minHeight:0},dutyList:{paddingTop:4,paddingBottom:24},dutyGrid:{flexDirection:'row',flexWrap:'wrap',gap:10},dutyCard:{borderRadius:18,backgroundColor:'#FBF8F3',borderWidth:1,borderColor:'#EFE8DE',padding:10,minHeight:108},dutyOne:{width:'100%'},dutyTwo:{width:'48%'},dutyThree:{width:'31.8%'},dutyCardTop:{flexDirection:'row',alignItems:'center',gap:8},dutyAvatar:{width:42,height:42,borderRadius:15,backgroundColor:'#EEEAFE',alignItems:'center',justifyContent:'center'},dutyAvatarText:{color:colors.purple,fontSize:12.5,lineHeight:16,fontWeight:'900'},dutyCopy:{flex:1,minWidth:0},dutyName:{color:colors.text,fontSize:13.5,lineHeight:17,fontWeight:'900'},dutyId:{color:colors.mutedText,fontSize:10.5,lineHeight:14,fontWeight:'800',marginTop:2},dutyCardBottom:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,marginTop:9},cardActionMark:{width:30,height:30,borderRadius:11,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'},codePill:{minWidth:42,minHeight:30,borderRadius:999,backgroundColor:colors.navy,alignItems:'center',justifyContent:'center',paddingHorizontal:9},codePillText:{color:'#fff',fontSize:11,lineHeight:14,fontWeight:'900'},
  emptyState:{minHeight:180,alignItems:'center',justifyContent:'center',paddingHorizontal:24},emptyIcon:{width:50,height:50,borderRadius:18,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'},emptyTitle:{color:colors.text,fontSize:15,lineHeight:20,fontWeight:'900',marginTop:10},
  rows:{paddingBottom:24},rowGrid:{flexDirection:'row',flexWrap:'wrap',gap:10},matchRow:{borderRadius:17,backgroundColor:'#FBFAFF',padding:10,minHeight:176},matchRowEvent:{backgroundColor:'#FFF7F3'},rowOne:{width:'100%'},rowTwo:{width:'48%'},rowThree:{width:'31.5%'},rowTop:{flexDirection:'row',alignItems:'center',gap:8},orienteeIcon:{width:34,height:34,borderRadius:12,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'},rowName:{color:colors.text,fontSize:13,lineHeight:17,fontWeight:'900'},rowMeta:{color:colors.mutedText,fontSize:10.5,lineHeight:14,fontWeight:'800',marginTop:2},trainerName:{color:colors.text,fontSize:12,lineHeight:16,fontWeight:'900',marginTop:8},trainerMeta:{color:colors.mutedText,fontSize:10.5,lineHeight:14,fontWeight:'800',marginTop:2},traineeEventPill:{alignSelf:'flex-start',marginTop:7,borderRadius:999,backgroundColor:'#FFF0EB',paddingHorizontal:8,paddingVertical:5,flexDirection:'row',alignItems:'center',gap:4},traineeEventPillText:{color:colors.coral,fontSize:9.5,lineHeight:12,fontWeight:'900'},status:{fontSize:10.5,lineHeight:14,fontWeight:'900',marginTop:6},statusGood:{color:colors.sage},statusWarn:{color:colors.coral},action:{width:'100%',minHeight:44,borderRadius:14,backgroundColor:colors.navy,alignItems:'center',justifyContent:'center',paddingHorizontal:7,marginTop:8},actionText:{color:'#fff',fontSize:11.5,lineHeight:15,fontWeight:'900'},loading:{minHeight:160,alignItems:'center',justifyContent:'center',gap:8},empty:{color:colors.mutedText,fontSize:12.5,lineHeight:17,fontWeight:'800',textAlign:'center',paddingVertical:20},
  assignPane:{flex:1,minHeight:320},assignHeader:{minHeight:52,flexDirection:'row',alignItems:'center',gap:9},back:{width:44,height:44,borderRadius:14,backgroundColor:colors.cream2,alignItems:'center',justifyContent:'center'},assignTitle:{color:colors.text,fontSize:17,lineHeight:21,fontWeight:'900'},assignSub:{color:colors.mutedText,fontSize:11.5,lineHeight:15,fontWeight:'800',marginTop:2},searchBox:{minHeight:46,borderRadius:15,backgroundColor:'#F8F6F2',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:11,marginVertical:9},searchInput:{flex:1,minWidth:0,color:colors.text,fontSize:13,fontWeight:'800',paddingVertical:0},candidateList:{gap:9,paddingBottom:24},candidate:{width:'100%',minHeight:70,borderRadius:16,backgroundColor:'#FBF8F3',padding:10,flexDirection:'row',alignItems:'center',gap:10},avatar:{width:38,height:38,borderRadius:14,backgroundColor:'#F0EDFF',alignItems:'center',justifyContent:'center'},avatarText:{color:colors.purple,fontSize:12.5,lineHeight:16,fontWeight:'900'},candidateCopy:{flex:1,minWidth:0},candidateName:{color:colors.text,fontSize:14.5,lineHeight:19,fontWeight:'900'},candidateMeta:{color:colors.mutedText,fontSize:12,lineHeight:16,fontWeight:'800',marginTop:2},badges:{flexDirection:'row',flexWrap:'wrap',gap:4,marginTop:4},badge:{borderRadius:999,paddingHorizontal:7,paddingVertical:3,fontSize:10.5,lineHeight:14,fontWeight:'900'},badgeCurrent:{color:'#fff',backgroundColor:colors.navy},badgeSuggested:{color:colors.sage,backgroundColor:'#E7F5EC'},badgeAvailable:{color:colors.navy,backgroundColor:'#EAF6FE'},
  confirm:{borderRadius:18,backgroundColor:'#FBF8F3',padding:14,gap:10,marginTop:10},confirmTitle:{color:colors.text,fontSize:18,lineHeight:22,fontWeight:'900',textAlign:'center'},confirmLine:{color:colors.text,fontSize:13,lineHeight:18,fontWeight:'800'},confirmActions:{flexDirection:'row',gap:10,marginTop:3},confirmButton:{flex:1,minHeight:52,borderRadius:18,alignItems:'center',justifyContent:'center',paddingHorizontal:12},cancel:{backgroundColor:colors.cream2},primary:{backgroundColor:colors.navy},cancelText:{color:colors.mutedText,fontSize:12,fontWeight:'900'},primaryText:{color:'#fff',fontSize:12,fontWeight:'900'},
  inlineActionOverlay:{zIndex:50,backgroundColor:'rgba(12,24,44,0.34)',justifyContent:'flex-end'},actionPanel:{backgroundColor:'#FFFDFC',borderTopLeftRadius:24,borderTopRightRadius:24,paddingHorizontal:14,paddingTop:8,paddingBottom:14,shadowColor:'#14243A',shadowOpacity:0.16,shadowRadius:18,shadowOffset:{width:0,height:-4},elevation:12},quickPanel:{maxHeight:'88%',backgroundColor:'#FFFDFC',borderTopLeftRadius:24,borderTopRightRadius:24,paddingHorizontal:14,paddingTop:8,paddingBottom:Math.max(10,8)},actionHandle:{alignSelf:'center',width:42,height:5,borderRadius:3,backgroundColor:'#D9D4CC',marginBottom:8},actionHead:{minHeight:48,flexDirection:'row',alignItems:'center',gap:9},actionIcon:{width:40,height:40,borderRadius:14,backgroundColor:'#FFF0EC',alignItems:'center',justifyContent:'center'},actionHeadCopy:{flex:1,minWidth:0},actionTitle:{color:colors.text,fontSize:17,lineHeight:21,fontWeight:'900'},actionMeta:{color:colors.mutedText,fontSize:11.5,lineHeight:15,fontWeight:'800',marginTop:2},actionClose:{width:44,height:44,borderRadius:14,backgroundColor:colors.cream2,alignItems:'center',justifyContent:'center'},actionReadOnly:{minHeight:44,borderRadius:14,backgroundColor:'#FFF4F1',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:10,marginTop:8},actionReadOnlyText:{flex:1,color:colors.coral,fontSize:11.5,lineHeight:16,fontWeight:'800'},actionButtons:{gap:8,marginTop:12},actionButton:{minHeight:50,borderRadius:16,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:12},actionPrimary:{backgroundColor:colors.navy},actionSecondary:{backgroundColor:'#F0EDFF'},actionCancel:{backgroundColor:colors.cream2},actionPrimaryText:{color:'#fff',fontSize:12.5,lineHeight:16,fontWeight:'900'},actionSecondaryText:{color:colors.navy,fontSize:12.5,lineHeight:16,fontWeight:'900'},actionCancelText:{color:colors.mutedText,fontSize:12.5,lineHeight:16,fontWeight:'900'},quickScroll:{minHeight:0},quickContent:{paddingBottom:8},quickLabel:{color:colors.text,fontSize:12,lineHeight:16,fontWeight:'900',marginTop:10,marginBottom:7},codeRail:{gap:7,paddingRight:12},targetPill:{minHeight:42,borderRadius:14,backgroundColor:'#F5F2EC',borderWidth:1,borderColor:'#EAE4DA',alignItems:'center',justifyContent:'center',paddingHorizontal:12},targetPillActive:{backgroundColor:colors.navy,borderColor:colors.navy},targetPillText:{color:colors.text,fontSize:11.5,lineHeight:15,fontWeight:'900'},targetPillTextActive:{color:'#fff'},noTargets:{minHeight:58,borderRadius:15,backgroundColor:'#F8F6F2',flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:11},noTargetsText:{flex:1,color:colors.mutedText,fontSize:11.5,lineHeight:16,fontWeight:'800'},reasonInput:{minHeight:72,maxHeight:118,borderRadius:15,backgroundColor:'#F8F6F2',color:colors.text,fontSize:12.5,lineHeight:18,fontWeight:'700',paddingHorizontal:11,paddingTop:11,paddingBottom:11,textAlignVertical:'top'},conflict:{minHeight:62,borderRadius:15,backgroundColor:'#FFF4F1',flexDirection:'row',alignItems:'flex-start',gap:8,padding:10,marginTop:10},conflictTitle:{color:colors.coral,fontSize:11.5,lineHeight:15,fontWeight:'900'},conflictText:{color:colors.text,fontSize:11.5,lineHeight:16,fontWeight:'800',marginTop:2},quickActions:{flexDirection:'row',gap:8,marginTop:12},quickButton:{minHeight:50,borderRadius:16,alignItems:'center',justifyContent:'center',paddingHorizontal:12},quickCancel:{minWidth:96,backgroundColor:colors.cream2},quickApply:{flex:1,backgroundColor:colors.navy},quickCancelText:{color:colors.mutedText,fontSize:12,fontWeight:'900'},quickApplyText:{color:'#fff',fontSize:12,fontWeight:'900'}
});
