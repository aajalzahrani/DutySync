import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as XLSX from 'xlsx';

import { AppHeader, PremiumCard, roleKey, ui } from './DutySyncUI';
import {
  applyScheduleBuilderManualEdit,
  addScheduleBuilderCoverageAdjustment,
  addScheduleBuilderException,
  addScheduleBuilderOtherPlan,
  connectActivePreviousSchedule,
  connectPreviousExcelRows,
  describeLatestDraft,
  generateScheduleBuilderDraft,
  loadScheduleBuilderData,
  publishScheduleBuilderDraft,
  rollbackScheduleBuilderPeriod,
  restoreLatestScheduleBuilderDraft,
  saveScheduleBuilderDraft,
  saveScheduleBuilderInputs,
  syncScheduleBuilderStaff,
  undoScheduleBuilderManualEdit,
  updateScheduleBuilderData,
  type ScheduleBuilderData,
} from './scheduleBuilderService';
import type { AuditActor, CoverageRange, OtherPlanEffectType, ProductionScheduleDraft, ScheduleAssignment, SchedulingIssue, ShiftScope } from './schedulingEngine/production/schedulingBusinessTypes';
import { validateCodeCatalog } from './schedulingEngine/production/schedulingCodeCatalog';
import { formatLocalIsoDate } from './schedulingEngine/schedulingPeriodUtils';
import { colors } from './theme';

const STEPS = [
  ['Schedule Dates', 'Choose the exact dates this schedule will cover.'],
  ['Employees Included', 'Confirm the CC and GC workforce found from Employee Directory Working Area.'],
  ['Working Hours & Rules', 'Review the effective hours, work pattern, rotation, and weekend rules.'],
  ['Coverage Needed', 'Set the minimum and maximum staff for Day and Night in each Unit.'],
  ['Planned Leave & Other Plans', 'Review Bookings, capacity deductions, and operational plans.'],
  ['Special Restrictions', 'Review employee and code restrictions that affect placement.'],
  ['Previous Schedule', 'Connect the schedule immediately before this one so rotation and rest continue correctly.'],
  ['Ready to Build', 'Check the complete input summary and resolve only true blockers.'],
  ['Generate Schedule', 'Build regular work blocks, assign Units, balance weekends, and check the result.'],
  ['Review & Adjust', 'Review by Date, Unit, Employee, or Issue and record any manual override.'],
  ['Owner Approval', 'Save the prepared draft, then let an Owner approve and publish it.'],
] as const;

type ReviewMode = 'Date' | 'Unit' | 'Employee' | 'Issues';

function addDays(date: Date, days: number): Date { const next = new Date(date); next.setDate(next.getDate() + days); return next; }
function numberText(value: number): string { return Number.isInteger(value) ? String(value) : value.toFixed(1); }

function actorFromUser(user: any): AuditActor {
  return { employeeId: String(user?.employeeId || user?.id || '').trim() || null, email: String(user?.email || '').trim() || null, fullName: String(user?.fullName || user?.employeeName || '').trim() || null, role: roleKey(user?.role) };
}

function PrimaryButton({ label, onPress, disabled, loading, icon = 'arrow-forward-outline' }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean; icon?: keyof typeof Ionicons.glyphMap }) {
  return <TouchableOpacity style={[s.primaryButton, disabled && s.disabled]} disabled={disabled || loading} onPress={onPress} activeOpacity={0.88}>
    {loading ? <ActivityIndicator color="#fff" /> : <Ionicons name={icon} size={19} color="#fff" />}
    <Text style={s.primaryButtonText}>{label}</Text>
  </TouchableOpacity>;
}

function SecondaryButton({ label, onPress, disabled, icon = 'create-outline' }: { label: string; onPress: () => void; disabled?: boolean; icon?: keyof typeof Ionicons.glyphMap }) {
  return <TouchableOpacity style={[s.secondaryButton, disabled && s.disabled]} disabled={disabled} onPress={onPress} activeOpacity={0.88}>
    <Ionicons name={icon} size={18} color={colors.navy} /><Text style={s.secondaryButtonText}>{label}</Text>
  </TouchableOpacity>;
}

function Metric({ label, value, tone = 'normal' }: { label: string; value: string | number; tone?: 'normal' | 'good' | 'warn' | 'bad' }) {
  const color = tone === 'good' ? colors.sage : tone === 'warn' ? colors.amber : tone === 'bad' ? colors.red : colors.navy;
  return <View style={s.metric}><Text style={[s.metricValue, { color }]}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>;
}

function Issues({ items, onOpenStep }: { items: SchedulingIssue[]; onOpenStep: (step: number) => void }) {
  if (!items.length) return <Text style={s.goodText}>No issues in this section.</Text>;
  return <View style={s.issueList}>{items.map((item) => <View key={item.issueId} style={[s.issue, item.severity === 'blocker' ? s.issueBad : item.severity === 'warning' ? s.issueWarn : s.issueInfo]}>
    <View style={s.issueTitleRow}><Ionicons name={item.severity === 'blocker' ? 'alert-circle' : item.severity === 'warning' ? 'warning' : 'information-circle'} size={18} color={item.severity === 'blocker' ? colors.red : item.severity === 'warning' ? colors.amber : colors.blue} /><Text style={s.issueTitle}>{item.title}</Text></View>
    <Text style={s.issueText}>{item.explanation}</Text>
    {item.step ? <TouchableOpacity onPress={() => onOpenStep(item.step!)}><Text style={s.issueAction}>{item.actionLabel || 'Review'}</Text></TouchableOpacity> : null}
  </View>)}</View>;
}

function NumericField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <View style={s.numericField}><Text style={s.fieldLabel}>{label}</Text><TextInput style={s.numberInput} keyboardType="numeric" value={String(value)} onChangeText={(text) => onChange(Math.max(0, Number(text.replace(/[^0-9.]/g, '')) || 0))} /></View>;
}

function ChoiceRow({ values, value, onChange }: { values: readonly string[]; value: string; onChange: (value: any) => void }) {
  return <View style={s.choiceRow}>{values.map((item) => <TouchableOpacity key={item} style={[s.choice, item === value && s.choiceActive]} onPress={() => onChange(item)}><Text style={[s.choiceText, item === value && s.choiceTextActive]}>{item.replaceAll('_', ' ')}</Text></TouchableOpacity>)}</View>;
}

export default function ScheduleBuilderScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const actor = useMemo(() => actorFromUser(user), [user]);
  const insets = useSafeAreaInsets();
  const allowed = actor.role === 'owner' || actor.role === 'operation';
  const isOwner = actor.role === 'owner';
  const [step, setStep] = useState(1);
  const [startDate, setStartDate] = useState(formatLocalIsoDate(new Date()));
  const [endDate, setEndDate] = useState(formatLocalIsoDate(addDays(new Date(), 41)));
  const [data, setData] = useState<ScheduleBuilderData | null>(null);
  const [draft, setDraft] = useState<ProductionScheduleDraft | null>(null);
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [generationStage, setGenerationStage] = useState('');
  const [reviewMode, setReviewMode] = useState<ReviewMode>('Date');
  const [publishText, setPublishText] = useState('');
  const [rollbackText, setRollbackText] = useState('');
  const [selectedAssignment, setSelectedAssignment] = useState<ScheduleAssignment | null>(null);
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editLocked, setEditLocked] = useState(false);
  const [adjustmentCoverageId, setAdjustmentCoverageId] = useState('');
  const [adjustmentStart, setAdjustmentStart] = useState(startDate);
  const [adjustmentEnd, setAdjustmentEnd] = useState(endDate);
  const [adjustmentShift, setAdjustmentShift] = useState<ShiftScope>('Both');
  const [adjustmentMinimum, setAdjustmentMinimum] = useState(0);
  const [adjustmentMaximum, setAdjustmentMaximum] = useState(0);
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [planEmployeeId, setPlanEmployeeId] = useState('');
  const [planTitle, setPlanTitle] = useState('');
  const [planStart, setPlanStart] = useState(startDate);
  const [planEnd, setPlanEnd] = useState(endDate);
  const [planShift, setPlanShift] = useState<ShiftScope>('Both');
  const [planEffect, setPlanEffect] = useState<OtherPlanEffectType>('FULL_EXCLUSION');
  const [planHours, setPlanHours] = useState(0);
  const [planReason, setPlanReason] = useState('');
  const [exceptionScope, setExceptionScope] = useState<'employee' | 'code'>('employee');
  const [exceptionEmployeeId, setExceptionEmployeeId] = useState('');
  const [exceptionCode, setExceptionCode] = useState('');
  const [exceptionUnit, setExceptionUnit] = useState('');
  const [exceptionShift, setExceptionShift] = useState<ShiftScope>('Both');
  const [exceptionReason, setExceptionReason] = useState('');

  const blockers = data?.issues.filter((item) => item.severity === 'blocker') || [];
  const warnings = data?.issues.filter((item) => item.severity === 'warning') || [];
  const report = draft?.report;

  async function action(task: () => Promise<void>, fallback: string) {
    setBusy(true);
    try { await task(); } catch (error: any) { Alert.alert('Schedule Builder', error?.message || fallback); } finally { setBusy(false); setGenerationStage(''); }
  }

  async function loadPeriod() {
    await action(async () => { const next = await loadScheduleBuilderData(startDate, endDate); setData(next); setDraft(null); setSavedDraftId(null); setStep(2); }, 'Could not load schedule inputs.');
  }

  async function syncStaff() {
    await action(async () => { await syncScheduleBuilderStaff(actor); setData(await loadScheduleBuilderData(startDate, endDate)); Alert.alert('Employees refreshed', 'Scheduling details were refreshed from Employee Directory. Employee IDs remain unchanged.'); }, 'Could not refresh employees.');
  }

  function patchSettings(key: keyof ScheduleBuilderData['settings'], value: number) {
    if (!data) return; setData(updateScheduleBuilderData(data, { settings: { ...data.settings, [key]: value } })); setDraft(null); setSavedDraftId(null);
  }

  function patchCoverage(id: string, patch: Partial<CoverageRange>) {
    if (!data) return;
    const ranges = data.coverageRanges.map((item) => item.coverageId === id ? { ...item, ...patch } : item).map((item) => ({ ...item, dayMaximum: Math.max(item.dayMinimum, item.dayMaximum), nightMaximum: Math.max(item.nightMinimum, item.nightMaximum) }));
    setData(updateScheduleBuilderData(data, { coverageRanges: ranges })); setDraft(null); setSavedDraftId(null);
  }

  async function persistInputs(nextStep: number) {
    if (!data) return;
    await action(async () => { await saveScheduleBuilderInputs(data, actor); setStep(nextStep); }, 'Could not save schedule settings.');
  }

  async function saveCoverageAdjustment() {
    if (!data) return;
    const range = data.coverageRanges.find((item) => item.coverageId === adjustmentCoverageId);
    if (!range || !adjustmentReason.trim() || adjustmentStart > adjustmentEnd || adjustmentMaximum < adjustmentMinimum) {
      Alert.alert('Complete the temporary change', 'Choose a Unit, valid dates, a minimum and maximum, and explain the operational reason.'); return;
    }
    await action(async () => {
      const id = `coverage_${range.workforceGroup}_${range.unit}_${adjustmentStart}_${adjustmentEnd}_${adjustmentShift}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const next = await addScheduleBuilderCoverageAdjustment(data, { adjustmentId: id, startDate: adjustmentStart, endDate: adjustmentEnd, workforceGroup: range.workforceGroup, unit: range.unit, shift: adjustmentShift, adjustedMinimum: adjustmentMinimum, adjustedMaximum: adjustmentMaximum, reason: adjustmentReason.trim(), notes: null, active: true, createdBy: actor.employeeId || actor.email, createdAt: new Date().toISOString(), updatedBy: actor.employeeId || actor.email, updatedAt: new Date().toISOString() }, actor);
      setData(next); setAdjustmentReason('');
    }, 'The temporary coverage change could not be saved.');
  }

  async function saveOtherPlan() {
    if (!data) return;
    const employeeId = planEmployeeId.trim();
    if (!data.workforce.included.some((item) => item.employeeId === employeeId) || !planTitle.trim() || !planReason.trim() || planStart > planEnd) {
      Alert.alert('Complete the Other Plan', 'Use an included employee ID, valid dates, a title, and an operational reason.'); return;
    }
    await action(async () => {
      const planId = `plan_${employeeId}_${planTitle}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const segmentId = `${planId}_${planStart}_${planEnd}_${planEffect}_${Date.now()}`;
      const next = await addScheduleBuilderOtherPlan(data, { planId, employeeId, title: planTitle.trim(), reason: planReason.trim(), details: '', active: true, segments: [{ segmentId, startDate: planStart, endDate: planEnd, shift: planShift, effectType: planEffect, deductedHours: planEffect === 'CAPACITY_REDUCTION' ? planHours : null, deductedShifts: null, affectedCodes: [], affectedAreas: [], notes: null, active: true }], createdBy: actor.employeeId || actor.email, createdAt: new Date().toISOString(), updatedBy: actor.employeeId || actor.email, updatedAt: new Date().toISOString() }, actor);
      setData(next); setPlanReason('');
    }, 'The Other Plan could not be saved.');
  }

  async function saveException() {
    if (!data || !exceptionReason.trim()) { Alert.alert('Complete the restriction', 'Explain why this restriction is required.'); return; }
    if (exceptionScope === 'employee' && !data.workforce.included.some((item) => item.employeeId === exceptionEmployeeId.trim())) { Alert.alert('Employee not found', 'Use an included CC or GC employee ID.'); return; }
    if (exceptionScope === 'code' && !exceptionCode.trim() && !exceptionUnit.trim()) { Alert.alert('Choose a code or Unit', 'A code restriction needs at least one affected code or Unit.'); return; }
    await action(async () => {
      const id = `exception_${exceptionScope}_${exceptionEmployeeId || exceptionCode || exceptionUnit}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const next = await addScheduleBuilderException(data, { exceptionId: id, scope: exceptionScope, employeeId: exceptionScope === 'employee' ? exceptionEmployeeId.trim() : null, codeIds: exceptionCode.trim() ? [exceptionCode.trim().toUpperCase()] : [], areaIds: exceptionUnit.trim() ? [exceptionUnit.trim()] : [], allowedEmployeeIds: [], allowedWorkforceGroups: [], requiredGender: null, startDate, endDate, shift: exceptionShift, restriction: 'prohibit', reason: exceptionReason.trim(), details: '', active: true }, actor);
      setData(next); setExceptionReason('');
    }, 'The restriction could not be saved.');
  }

  function patchSurplus(key: 'plannedLeaveShifts' | 'otherPlanShifts' | 'bufferShifts', value: number) {
    if (!data) return;
    setData(updateScheduleBuilderData(data, { surplusAllocation: { ...data.surplusAllocation, [key]: value, confirmed: false } }));
  }

  async function uploadPreviousExcel() {
    if (!data) return;
    await action(async () => {
      const result = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = result.assets[0];
      const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const workbook = XLSX.read(base64, { type: 'base64', cellDates: true });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: false, dateNF: 'yyyy-mm-dd' });
      const next = connectPreviousExcelRows(data, rows, file.name || 'Previous schedule.xlsx');
      setData(next);
      Alert.alert('Previous schedule connected', `${Object.keys(next.previousSchedule.employees).length} employees matched. ${next.previousSchedule.unresolvedEmployeeIds.length} need review.`);
    }, 'The previous schedule could not be read. Check that employee IDs and date columns are present.');
  }

  function useActiveSchedule() {
    if (!data) return;
    try { setData(connectActivePreviousSchedule(data)); } catch (error: any) { Alert.alert('Previous schedule', error?.message || 'No compatible active schedule was found.'); }
  }

  function openSavedDraft() {
    if (!data) return;
    try { const restored = restoreLatestScheduleBuilderDraft(data); setDraft(restored.draft); setSavedDraftId(restored.draftId); setStep(10); if (data.inputsChangedAfterDraft) Alert.alert('Inputs changed', 'You are reviewing the saved snapshot. Recalculate separately if you want to use the latest Directory, Booking, rule, or restriction data.'); }
    catch (error: any) { Alert.alert('Saved draft', error?.message || 'The saved draft could not be opened.'); }
  }

  async function generate() {
    if (!data) return;
    await action(async () => {
      setGenerationStage('Preparing employees and applying leave and plans');
      await Promise.resolve();
      setGenerationStage('Building Day and Night work blocks');
      const next = generateScheduleBuilderDraft(data);
      setGenerationStage('Checking coverage, weekends, and restrictions');
      setDraft(next); setSavedDraftId(null); setStep(10);
    }, 'The schedule could not be generated.');
  }

  async function saveDraft(goToApproval = false) {
    if (!data || !draft) return;
    await action(async () => { const id = await saveScheduleBuilderDraft({ data, draft, actor }); setSavedDraftId(id); if (goToApproval) setStep(11); Alert.alert('Draft saved', isOwner ? 'The draft is ready for Owner review and approval.' : 'The draft is saved and waiting for Owner approval.'); }, 'The draft could not be saved.');
  }

  function selectForEdit(assignment: ScheduleAssignment) {
    setSelectedAssignment(assignment); setEditEmployeeId(assignment.employeeId); setEditCode(assignment.code); setEditUnit(assignment.unit); setEditReason(''); setEditLocked(assignment.locked);
  }

  function applyEdit() {
    if (!data || !draft || !selectedAssignment) return;
    const employee = data.workforce.included.find((item) => item.employeeId === editEmployeeId.trim());
    if (!employee) { Alert.alert('Employee not found', 'Enter an included CC or GC employee ID. Leading zeros must match the Directory ID.'); return; }
    try {
      const next = applyScheduleBuilderManualEdit({ data, draft, assignmentId: selectedAssignment.assignmentId, patch: { employeeId: employee.employeeId, employeeName: employee.employeeName, workforceGroup: employee.workforceGroup, code: editCode.trim().toUpperCase(), unit: editUnit.trim(), locked: editLocked }, reason: editReason, actor });
      setDraft(next); setSelectedAssignment(null);
      const newWarnings = next.report.issues.filter((item) => item.employeeId === employee.employeeId).length;
      Alert.alert('Change kept and checked', newWarnings ? `The schedule now has ${newWarnings} related issue(s) to review. Your reason was recorded.` : 'No new rule issues were found. Your reason was recorded.');
    } catch (error: any) { Alert.alert('Explain this change', error?.message || 'The change could not be applied.'); }
  }

  function undoEdit() { if (data && draft) setDraft(undoScheduleBuilderManualEdit(data, draft)); }

  function regenerateDraft() {
    if (!data || !draft) return;
    Alert.alert('Regenerate schedule', 'Choose whether to keep locked manual assignments.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Rebuild entire schedule', style: 'destructive', onPress: () => { const nextData = updateScheduleBuilderData(data, { lockedAssignments: [], manualEdits: [] }); setData(nextData); setDraft(generateScheduleBuilderDraft(nextData)); setSavedDraftId(null); } },
      { text: 'Keep locked changes', onPress: () => { const lockedAssignments = draft.assignments.filter((item) => item.locked); const nextData = updateScheduleBuilderData(data, { lockedAssignments, manualEdits: draft.manualEdits }); setData(nextData); setDraft(generateScheduleBuilderDraft(nextData)); setSavedDraftId(null); } },
    ]);
  }

  async function publish() {
    if (!savedDraftId) return;
    await action(async () => { const version = await publishScheduleBuilderDraft(savedDraftId, actor, publishText); Alert.alert('Schedule published', `Active schedule version ${version} is now available.`); }, 'The schedule could not be published.');
  }

  async function rollback() {
    await action(async () => { await rollbackScheduleBuilderPeriod(`period_${startDate}_${endDate}`, actor, rollbackText); Alert.alert('Schedule restored', 'The previous published version is active again.'); }, 'The previous schedule could not be restored.');
  }

  if (!allowed) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><PremiumCard style={s.blockedCard}><Ionicons name="lock-closed" size={30} color={colors.red} /><Text style={s.cardTitle}>Scheduling access required</Text><Text style={s.body}>Schedule Builder is available to Owner and Operation roles.</Text><SecondaryButton label="Back" onPress={() => navigation.goBack()} icon="arrow-back-outline" /></PremiumCard></View></SafeAreaView>;

  const renderStep = () => {
    if (step === 1) return <><Text style={s.fieldLabel}>Start date</Text><TextInput style={s.input} value={startDate} onChangeText={(value) => { setStartDate(value); setData(null); }} placeholder="YYYY-MM-DD" /><Text style={s.fieldLabel}>End date</Text><TextInput style={s.input} value={endDate} onChangeText={(value) => { setEndDate(value); setData(null); }} placeholder="YYYY-MM-DD" /><Text style={s.help}>Recommended starting period: six weeks. Partial periods are calculated by exact calendar days.</Text><PrimaryButton label="Load Schedule Period" onPress={loadPeriod} loading={busy} icon="calendar-outline" /></>;
    if (!data) return <PrimaryButton label="Load Schedule Period" onPress={() => setStep(1)} />;

    if (step === 2) return <><View style={s.metrics}><Metric label="CC employees" value={data.workforce.ccCount} tone="good" /><Metric label="GC employees" value={data.workforce.gcCount} tone="good" /><Metric label="Needs review" value={data.workforce.needsReview.length} tone={data.workforce.needsReview.length ? 'warn' : 'good'} /><Metric label="Excluded" value={data.workforce.excluded.length} /></View><Text style={s.body}>Employees are included only when their Employee Directory Working Area resolves clearly to CC or GC. Scheduling Profile team selections do not override this rule.</Text>{data.workforce.needsReview.slice(0, 8).map((item) => <View key={item.employeeId} style={s.listRow}><Text style={s.rowTitle}>{item.employeeName} ({item.employeeId})</Text><Text style={s.rowSub}>{item.sourceWorkingArea || 'Working Area missing'} - {item.reason}</Text></View>)}{data.latestDraft ? <SecondaryButton label="Open Latest Saved Draft" onPress={openSavedDraft} icon="folder-open-outline" /> : null}<SecondaryButton label="Open Employee Directory" onPress={() => navigation.navigate('StaffDirectory', { user })} icon="people-outline" /><SecondaryButton label="Refresh from Employee Directory" onPress={syncStaff} disabled={busy} icon="refresh-outline" /><PrimaryButton label="Continue to Working Hours" onPress={() => setStep(3)} /></>;

    if (step === 3) return <><View style={s.settingsGrid}><NumericField label="Weekly hours" value={data.settings.weeklyTargetHours} onChange={(value) => patchSettings('weeklyTargetHours', value)} /><NumericField label="Shift hours" value={data.settings.shiftDurationHours} onChange={(value) => patchSettings('shiftDurationHours', value)} /><NumericField label="Planned work days" value={data.settings.plannedWorkingDays} onChange={(value) => patchSettings('plannedWorkingDays', value)} /><NumericField label="Minimum work block" value={data.settings.workBlockMinimum} onChange={(value) => patchSettings('workBlockMinimum', value)} /><NumericField label="Maximum work block" value={data.settings.workBlockMaximum} onChange={(value) => patchSettings('workBlockMaximum', value)} /><NumericField label="Minimum Off days" value={data.settings.offBlockMinimum} onChange={(value) => patchSettings('offBlockMinimum', value)} /><NumericField label="Schedules before rotation" value={data.settings.periodsBeforeRotation} onChange={(value) => patchSettings('periodsBeforeRotation', value)} /><NumericField label="Night to Day rest" value={data.settings.nightToDayRestDays} onChange={(value) => patchSettings('nightToDayRestDays', value)} /><NumericField label="Day to Night rest" value={data.settings.dayToNightRestDays} onChange={(value) => patchSettings('dayToNightRestDays', value)} /><NumericField label="Weekend goal" value={data.settings.targetWeekendScore} onChange={(value) => patchSettings('targetWeekendScore', value)} /></View><View style={s.explain}><Text style={s.rowTitle}>How this was calculated</Text><Text style={s.rowSub}>These values apply only to {startDate} through {endDate}. Employee overrides take precedence where present.</Text></View>{isOwner && validateCodeCatalog(data.catalog).length ? <SecondaryButton label="Open Scheduling Settings" onPress={() => navigation.navigate('SchedulingMasterData', { user })} icon="settings-outline" /> : null}<PrimaryButton label="Save and Set Coverage" onPress={() => persistInputs(4)} loading={busy} /></>;

    if (step === 4) return <><Text style={s.help}>Minimum is required coverage. Maximum is the desired limit when capacity remains. Values are never hardcoded by the generator.</Text>{data.coverageRanges.map((range) => <View key={range.coverageId} style={s.coverageRow}><Text style={s.cardTitle}>{range.workforceGroup} - {range.unit}</Text><View style={s.settingsGrid}><NumericField label="Day minimum" value={range.dayMinimum} onChange={(value) => patchCoverage(range.coverageId, { dayMinimum: value })} /><NumericField label="Day maximum" value={range.dayMaximum} onChange={(value) => patchCoverage(range.coverageId, { dayMaximum: value })} /><NumericField label="Night minimum" value={range.nightMinimum} onChange={(value) => patchCoverage(range.coverageId, { nightMinimum: value })} /><NumericField label="Night maximum" value={range.nightMaximum} onChange={(value) => patchCoverage(range.coverageId, { nightMaximum: value })} /></View></View>)}<View style={s.formSection}><Text style={s.cardTitle}>Temporary coverage change</Text><Text style={s.help}>Use this for Ramadan, Eid, closure, reduced service, or another date-range change.</Text><View style={s.unitChoices}>{data.coverageRanges.map((range) => <TouchableOpacity key={range.coverageId} style={[s.unitChoice, adjustmentCoverageId === range.coverageId && s.unitChoiceActive]} onPress={() => setAdjustmentCoverageId(range.coverageId)}><Text style={[s.unitChoiceText, adjustmentCoverageId === range.coverageId && s.unitChoiceTextActive]}>{range.workforceGroup} {range.unit}</Text></TouchableOpacity>)}</View><View style={s.settingsGrid}><NumericField label="Adjusted minimum" value={adjustmentMinimum} onChange={setAdjustmentMinimum} /><NumericField label="Adjusted maximum" value={adjustmentMaximum} onChange={setAdjustmentMaximum} /></View><Text style={s.fieldLabel}>Applies to</Text><ChoiceRow values={['Day', 'Night', 'Both'] as const} value={adjustmentShift} onChange={setAdjustmentShift} /><Text style={s.fieldLabel}>Start date</Text><TextInput style={s.input} value={adjustmentStart} onChangeText={setAdjustmentStart} /><Text style={s.fieldLabel}>End date</Text><TextInput style={s.input} value={adjustmentEnd} onChangeText={setAdjustmentEnd} /><Text style={s.fieldLabel}>Reason</Text><TextInput style={s.input} value={adjustmentReason} onChangeText={setAdjustmentReason} placeholder="Example: Eid reduced service" /><SecondaryButton label="Save Temporary Change" onPress={saveCoverageAdjustment} disabled={busy} icon="calendar-number-outline" /></View>{data.coverageAdjustments.map((item) => <View key={item.adjustmentId} style={s.listRow}><Text style={s.rowTitle}>{item.unit} - {item.shift}: {item.adjustedMinimum}-{item.adjustedMaximum}</Text><Text style={s.rowSub}>{item.startDate} to {item.endDate} - {item.reason}</Text></View>)}<PrimaryButton label="Save Coverage and Continue" onPress={() => persistInputs(5)} loading={busy} /></>;

    if (step === 5) { const leaveHours = data.capacities.reduce((sum, item) => sum + item.leaveHours, 0); const planHours = data.capacities.reduce((sum, item) => sum + item.otherPlanHours, 0); const minimum = data.requirements.reduce((sum, item) => sum + item.minimum, 0); const surplus = Math.max(0, data.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0) - minimum); const allocated = data.surplusAllocation.plannedLeaveShifts + data.surplusAllocation.otherPlanShifts + data.surplusAllocation.bufferShifts; return <><View style={s.metrics}><Metric label="Bookings used" value={data.bookings.length} /><Metric label="Leave hours" value={numberText(leaveHours)} /><Metric label="Other plans" value={data.otherPlans.length} /><Metric label="Available surplus" value={surplus} tone={allocated > surplus ? 'bad' : 'good'} /></View><Text style={s.body}>Booking segments are read automatically. Complete seven-day runs remove one weekly target; remaining days use weekly hours divided by planned work days. Booking documents are never modified here.</Text><View style={s.formSection}><Text style={s.cardTitle}>Confirm surplus allocation</Text><Text style={s.help}>The suggested starting point is the leave and plan impact already loaded, with the remainder held as buffer. Change it deliberately; recommendations are not applied automatically.</Text><View style={s.settingsGrid}><NumericField label="Planned leave shifts" value={data.surplusAllocation.plannedLeaveShifts} onChange={(value) => patchSurplus('plannedLeaveShifts', value)} /><NumericField label="Other plan shifts" value={data.surplusAllocation.otherPlanShifts} onChange={(value) => patchSurplus('otherPlanShifts', value)} /><NumericField label="Operational buffer" value={data.surplusAllocation.bufferShifts} onChange={(value) => patchSurplus('bufferShifts', value)} /></View><TouchableOpacity style={s.checkRow} onPress={() => setData(updateScheduleBuilderData(data, { surplusAllocation: { ...data.surplusAllocation, confirmed: !data.surplusAllocation.confirmed } }))}><Ionicons name={data.surplusAllocation.confirmed ? 'checkbox' : 'square-outline'} size={22} color={colors.coral} /><Text style={s.rowTitle}>I confirm this allocation ({allocated}/{surplus} shifts)</Text></TouchableOpacity></View><View style={s.formSection}><Text style={s.cardTitle}>Add an Other Plan segment</Text><Text style={s.fieldLabel}>Employee ID</Text><TextInput style={s.input} value={planEmployeeId} onChangeText={setPlanEmployeeId} /><Text style={s.fieldLabel}>Plan title</Text><TextInput style={s.input} value={planTitle} onChangeText={setPlanTitle} placeholder="Example: Training program" /><Text style={s.fieldLabel}>Effect</Text><ChoiceRow values={['FULL_EXCLUSION', 'CAPACITY_REDUCTION', 'CODE_RESTRICTION', 'SHIFT_RESTRICTION'] as const} value={planEffect} onChange={setPlanEffect} /><Text style={s.fieldLabel}>Shift</Text><ChoiceRow values={['Day', 'Night', 'Both'] as const} value={planShift} onChange={setPlanShift} /><Text style={s.fieldLabel}>Start and end dates</Text><View style={s.settingsGrid}><TextInput style={[s.input, s.flexInput]} value={planStart} onChangeText={setPlanStart} /><TextInput style={[s.input, s.flexInput]} value={planEnd} onChangeText={setPlanEnd} /></View>{planEffect === 'CAPACITY_REDUCTION' ? <NumericField label="Hours deducted" value={planHours} onChange={setPlanHours} /> : null}<Text style={s.fieldLabel}>Reason</Text><TextInput style={s.input} value={planReason} onChangeText={setPlanReason} /><SecondaryButton label="Save Other Plan Segment" onPress={saveOtherPlan} disabled={busy} icon="add-circle-outline" /></View>{data.otherPlans.slice(0, 12).map((plan) => <View key={plan.planId} style={s.listRow}><Text style={s.rowTitle}>{plan.title} - {plan.employeeId}</Text><Text style={s.rowSub}>{plan.segments.length} segment(s): {plan.reason}</Text></View>)}<PrimaryButton label="Continue to Restrictions" onPress={() => setStep(6)} /></>; }

    if (step === 6) return <><View style={s.metrics}><Metric label="Active restrictions" value={data.exceptions.length} tone={data.exceptions.length ? 'warn' : 'good'} /><Metric label="Employees affected" value={new Set(data.exceptions.map((item) => item.employeeId).filter(Boolean)).size} /></View><Text style={s.body}>Explicit employee prohibitions take priority over code rules. Permanent and date-range restrictions are applied before any assignment.</Text><View style={s.formSection}><Text style={s.cardTitle}>Add a special restriction</Text><ChoiceRow values={['employee', 'code'] as const} value={exceptionScope} onChange={setExceptionScope} />{exceptionScope === 'employee' ? <><Text style={s.fieldLabel}>Employee ID</Text><TextInput style={s.input} value={exceptionEmployeeId} onChangeText={setExceptionEmployeeId} /></> : <><Text style={s.fieldLabel}>Code, Unit, or both</Text><View style={s.settingsGrid}><TextInput style={[s.input, s.flexInput]} value={exceptionCode} onChangeText={setExceptionCode} placeholder="D15" /><TextInput style={[s.input, s.flexInput]} value={exceptionUnit} onChangeText={setExceptionUnit} placeholder="PICU" /></View></>}<Text style={s.fieldLabel}>Shift</Text><ChoiceRow values={['Day', 'Night', 'Both'] as const} value={exceptionShift} onChange={setExceptionShift} /><Text style={s.fieldLabel}>Reason</Text><TextInput style={s.input} value={exceptionReason} onChangeText={setExceptionReason} /><SecondaryButton label="Save Restriction" onPress={saveException} disabled={busy} icon="shield-checkmark-outline" /></View>{data.exceptions.slice(0, 12).map((item) => <View key={item.exceptionId} style={s.listRow}><Text style={s.rowTitle}>{item.reason}</Text><Text style={s.rowSub}>{item.employeeId ? `Employee ${item.employeeId}` : 'Code restriction'} - {item.shift}</Text></View>)}<PrimaryButton label="Connect Previous Schedule" onPress={() => setStep(7)} /></>;

    if (step === 7) return <><View style={s.sourceBox}><Text style={s.cardTitle}>{data.previousSchedule.source === 'none' ? 'Not connected' : data.previousSchedule.sourceLabel}</Text><Text style={s.rowSub}>{Object.keys(data.previousSchedule.employees).length} employees matched - {data.previousSchedule.unresolvedEmployeeIds.length} unresolved</Text></View><PrimaryButton label="Upload Previous Excel Schedule" onPress={uploadPreviousExcel} loading={busy} icon="document-attach-outline" /><SecondaryButton label="Use Active Schedule from App" onPress={useActiveSchedule} icon="cloud-done-outline" />{data.previousSchedule.unresolvedEmployeeIds.slice(0, 12).map((id) => <Text key={id} style={s.badText}>Unmatched employee ID: {id}</Text>)}<PrimaryButton label="Check Readiness" onPress={() => setStep(8)} disabled={data.previousSchedule.source === 'none'} /></>;

    if (step === 8) { const totalTarget = data.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0); const minimum = data.requirements.reduce((sum, item) => sum + item.minimum, 0); const maximum = data.requirements.reduce((sum, item) => sum + item.maximum, 0); return <><View style={[s.readiness, blockers.length ? s.readinessBad : warnings.length ? s.readinessWarn : s.readinessGood]}><Text style={s.readinessTitle}>{blockers.length ? 'Needs Fixes' : warnings.length ? 'Can Build with Warnings' : 'Ready to Build'}</Text><Text style={s.readinessText}>{startDate} to {endDate}</Text></View><View style={s.metrics}><Metric label="CC staff" value={data.workforce.ccCount} /><Metric label="GC staff" value={data.workforce.gcCount} /><Metric label="Target shifts" value={totalTarget} /><Metric label="Minimum needed" value={minimum} tone={totalTarget < minimum ? 'bad' : 'good'} /><Metric label="Maximum desired" value={maximum} /><Metric label="Restrictions" value={data.exceptions.length} /><Metric label="Leave bookings" value={data.bookings.length} /><Metric label="Expected shortage" value={Math.max(0, minimum - totalTarget)} tone={minimum > totalTarget ? 'warn' : 'good'} /></View><Text style={s.sectionLabel}>Must Fix</Text><Issues items={blockers} onOpenStep={setStep} /><Text style={s.sectionLabel}>Review Recommended</Text><Issues items={warnings} onOpenStep={setStep} />{describeLatestDraft(data) ? <View style={s.explain}><Text style={s.rowTitle}>Saved draft</Text><Text style={s.rowSub}>{describeLatestDraft(data)}</Text></View> : null}<PrimaryButton label={blockers.length ? `Fix ${blockers.length} Issue${blockers.length === 1 ? '' : 's'}` : 'Continue to Generate'} onPress={() => blockers.length && blockers[0].step ? setStep(blockers[0].step) : setStep(9)} /></>; }

    if (step === 9) return <><View style={s.generationBox}><Ionicons name="calendar" size={34} color={colors.coral} /><Text style={s.cardTitle}>{generationStage || 'Ready to generate the real schedule'}</Text><Text style={s.body}>The same inputs and generation seed produce the same result. Locked manual assignments remain fixed.</Text></View><PrimaryButton label="Generate Schedule" onPress={generate} disabled={blockers.length > 0} loading={busy} icon="sparkles-outline" /></>;

    if (step === 10) return <>{!draft ? <PrimaryButton label="Generate Schedule" onPress={() => setStep(9)} /> : <><View style={s.segmented}>{(['Date', 'Unit', 'Employee', 'Issues'] as ReviewMode[]).map((mode) => <TouchableOpacity key={mode} style={[s.segment, reviewMode === mode && s.segmentActive]} onPress={() => setReviewMode(mode)}><Text style={[s.segmentText, reviewMode === mode && s.segmentTextActive]}>{mode === 'Date' ? 'By Date' : mode === 'Unit' ? 'By Unit' : mode === 'Employee' ? 'By Employee' : 'Issues'}</Text></TouchableOpacity>)}</View>{reviewMode === 'Issues' ? <Issues items={report?.issues || []} onOpenStep={setStep} /> : reviewMode === 'Employee' ? report?.employeeSummaries.slice(0, 100).map((item) => <View key={item.employeeId} style={s.listRow}><Text style={s.rowTitle}>{item.employeeName} ({item.employeeId})</Text><Text style={s.rowSub}>{item.shiftMode} - {item.scheduledShifts}/{item.roundedTargetShifts} shifts - {numberText(item.weekendScore)} weekend score - {numberText(item.remainingHours)} hour balance</Text></View>) : reviewMode === 'Unit' ? report?.coverage.filter((item) => item.assigned || item.minimum).slice(0, 120).map((item) => <View key={item.requirementId} style={s.listRow}><Text style={s.rowTitle}>{item.unit} - {item.shift}</Text><Text style={s.rowSub}>{item.date}: {item.assigned} assigned, minimum {item.minimum}, maximum {item.maximum}</Text></View>) : draft.assignments.slice(0, 150).map((item) => <TouchableOpacity key={item.assignmentId} style={s.listRow} onPress={() => selectForEdit(item)}><Text style={s.rowTitle}>{item.date} - {item.shift} - {item.unit} - {item.code}</Text><Text style={s.rowSub}>{item.employeeName} ({item.employeeId}){item.locked ? ' - Locked' : ''}</Text></TouchableOpacity>)}{selectedAssignment ? <View style={s.editBox}><Text style={s.cardTitle}>Adjust assignment</Text><Text style={s.fieldLabel}>Employee ID</Text><TextInput style={s.input} value={editEmployeeId} onChangeText={setEditEmployeeId} /><Text style={s.fieldLabel}>Code</Text><TextInput style={s.input} value={editCode} onChangeText={setEditCode} /><Text style={s.fieldLabel}>Unit</Text><TextInput style={s.input} value={editUnit} onChangeText={setEditUnit} /><Text style={s.fieldLabel}>Why is this override needed?</Text><TextInput style={[s.input, s.multiline]} multiline value={editReason} onChangeText={setEditReason} /><TouchableOpacity style={s.checkRow} onPress={() => setEditLocked((value) => !value)}><Ionicons name={editLocked ? 'checkbox' : 'square-outline'} size={22} color={colors.coral} /><Text style={s.rowTitle}>Lock this assignment during regeneration</Text></TouchableOpacity><PrimaryButton label="Keep Change" onPress={applyEdit} /><SecondaryButton label="Cancel" onPress={() => setSelectedAssignment(null)} icon="close-outline" /></View> : null}{draft.manualEdits.length ? <SecondaryButton label="Undo Last Manual Change" onPress={undoEdit} icon="arrow-undo-outline" /> : null}<SecondaryButton label="Regenerate Schedule" onPress={regenerateDraft} icon="refresh-outline" /><PrimaryButton label="Save Draft" onPress={() => saveDraft(true)} loading={busy} /></>}</>;

    return <><View style={s.metrics}><Metric label="Assignments" value={report?.assignmentsGenerated || 0} /><Metric label="Coverage gaps" value={report?.coverage.filter((item) => item.minimumShortage > 0).length || 0} tone={report?.coverage.some((item) => item.minimumShortage > 0) ? 'warn' : 'good'} /><Metric label="Manual changes" value={draft?.manualEdits.length || 0} /><Metric label="Rule blockers" value={report?.issues.filter((item) => item.severity === 'blocker').length || 0} tone={report?.issues.some((item) => item.severity === 'blocker') ? 'bad' : 'good'} /></View>{!savedDraftId ? <PrimaryButton label="Save Draft for Approval" onPress={saveDraft} loading={busy} disabled={!draft} /> : <Text style={s.goodText}>Draft saved and ready for approval.</Text>}{!isOwner ? <View style={s.waiting}><Ionicons name="time-outline" size={26} color={colors.amber} /><Text style={s.cardTitle}>Waiting for Owner approval</Text><Text style={s.body}>The schedule is ready, but only an Owner can approve and publish it.</Text></View> : <><Text style={s.fieldLabel}>Final approval confirmation</Text><TextInput style={s.input} value={publishText} onChangeText={setPublishText} placeholder="Type ISSUE SCHEDULE" /><PrimaryButton label="Approve and Publish" onPress={publish} disabled={!savedDraftId || publishText !== 'ISSUE SCHEDULE' || Boolean(report?.issues.some((item) => item.severity === 'blocker'))} loading={busy} icon="cloud-upload-outline" /><View style={s.rollbackBox}><Text style={s.cardTitle}>Restore previous published version</Text><Text style={s.body}>Use only when the current published version must be replaced by its predecessor.</Text><TextInput style={s.input} value={rollbackText} onChangeText={setRollbackText} placeholder="Type ROLLBACK SCHEDULE" /><SecondaryButton label="Rollback Schedule" onPress={rollback} disabled={rollbackText !== 'ROLLBACK SCHEDULE' || busy} icon="return-up-back-outline" /></View></>}</>;
  };

  return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.screen}><ScrollView contentContainerStyle={[s.content, { paddingBottom: Math.max(insets.bottom + 150, 170) }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}><AppHeader title="Schedule Builder" subtitle={`Step ${step} of ${STEPS.length}`} user={user} /><View style={s.progressTrack}><View style={[s.progressFill, { width: `${(step / STEPS.length) * 100}%` }]} /></View><PremiumCard style={s.stepCard}><View style={s.stepTop}><View style={s.stepNumber}><Text style={s.stepNumberText}>{step}</Text></View><View style={s.stepCopy}><Text style={s.stepTitle}>{STEPS[step - 1][0]}</Text><Text style={s.stepText}>{STEPS[step - 1][1]}</Text></View></View>{renderStep()}</PremiumCard></ScrollView><View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}><TouchableOpacity style={[s.footerBack, step === 1 && s.disabled]} disabled={step === 1 || busy} onPress={() => setStep((value) => Math.max(1, value - 1))}><Ionicons name="arrow-back" size={20} color={colors.navy} /><Text style={s.footerBackText}>Back</Text></TouchableOpacity><Text style={s.footerSaved}>{savedDraftId ? 'Draft saved' : data ? 'Inputs loaded' : 'Not started'}</Text></View></View></SafeAreaView>;
}

const s = StyleSheet.create({
  screen: { flex: 1 }, content: { paddingHorizontal: 16, paddingTop: 12 }, center: { flex: 1, justifyContent: 'center', padding: 18 }, blockedCard: { padding: 22, alignItems: 'center', gap: 12 },
  progressTrack: { height: 5, backgroundColor: colors.lightBorder, marginVertical: 12, overflow: 'hidden' }, progressFill: { height: 5, backgroundColor: colors.coral },
  stepCard: { padding: 16, borderRadius: 8 }, stepTop: { flexDirection: 'row', gap: 12, marginBottom: 18 }, stepNumber: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, stepNumberText: { color: '#fff', fontSize: 16, fontWeight: '900' }, stepCopy: { flex: 1 }, stepTitle: { color: colors.navy, fontSize: 21, fontWeight: '900' }, stepText: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 3 },
  cardTitle: { color: colors.navy, fontSize: 16, fontWeight: '900' }, body: { color: colors.mutedText, fontSize: 13, lineHeight: 19, fontWeight: '700', marginBottom: 10 }, help: { color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '700', marginBottom: 12 }, fieldLabel: { color: colors.navy, fontSize: 12, fontWeight: '900', marginBottom: 5 }, input: { minHeight: 48, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 13, color: colors.navy, fontWeight: '800', marginBottom: 12 }, multiline: { minHeight: 82, paddingTop: 12, textAlignVertical: 'top' },
  primaryButton: { minHeight: 50, borderRadius: 8, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, marginTop: 10 }, primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '900' }, secondaryButton: { minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, marginTop: 10 }, secondaryButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' }, disabled: { opacity: 0.45 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }, metric: { width: '47%', minHeight: 76, flexGrow: 1, backgroundColor: colors.cream2, borderRadius: 8, padding: 11 }, metricValue: { fontSize: 21, fontWeight: '900' }, metricLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  listRow: { paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.lightBorder }, rowTitle: { color: colors.navy, fontSize: 13, fontWeight: '900' }, rowSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 3 }, goodText: { color: colors.sage, fontSize: 13, fontWeight: '900', marginVertical: 8 }, badText: { color: colors.red, fontSize: 12, fontWeight: '800', marginVertical: 3 },
  settingsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, numericField: { width: '47%', flexGrow: 1 }, numberInput: { minHeight: 46, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 12, color: colors.navy, fontWeight: '900', marginBottom: 8 }, explain: { backgroundColor: colors.cream2, borderRadius: 8, padding: 12, marginVertical: 10 }, coverageRow: { borderBottomWidth: 1, borderBottomColor: colors.lightBorder, paddingVertical: 13 },
  formSection: { borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, padding: 13, marginVertical: 14, backgroundColor: colors.cream2 }, choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }, choice: { minHeight: 40, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', flexGrow: 1 }, choiceActive: { backgroundColor: colors.navy, borderColor: colors.navy }, choiceText: { color: colors.navy, fontSize: 11, fontWeight: '900', textAlign: 'center' }, choiceTextActive: { color: '#fff' }, unitChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }, unitChoice: { borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: '#fff' }, unitChoiceActive: { backgroundColor: colors.coral, borderColor: colors.coral }, unitChoiceText: { color: colors.navy, fontSize: 11, fontWeight: '800' }, unitChoiceTextActive: { color: '#fff' }, flexInput: { flex: 1, minWidth: 125 },
  issueList: { gap: 8, marginVertical: 8 }, issue: { borderLeftWidth: 4, borderRadius: 6, padding: 11 }, issueBad: { borderLeftColor: colors.red, backgroundColor: colors.redSoft }, issueWarn: { borderLeftColor: colors.amber, backgroundColor: colors.cream2 }, issueInfo: { borderLeftColor: colors.blue, backgroundColor: colors.blueSoft }, issueTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 }, issueTitle: { flex: 1, color: colors.navy, fontSize: 13, fontWeight: '900' }, issueText: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 5 }, issueAction: { color: colors.coral, fontSize: 12, fontWeight: '900', marginTop: 7 }, sectionLabel: { color: colors.navy, fontSize: 15, fontWeight: '900', marginTop: 12 },
  sourceBox: { padding: 14, backgroundColor: colors.cream2, borderRadius: 8, marginBottom: 8 }, readiness: { padding: 16, borderRadius: 8, marginBottom: 12 }, readinessBad: { backgroundColor: colors.redSoft }, readinessWarn: { backgroundColor: colors.cream2 }, readinessGood: { backgroundColor: colors.sageSoft }, readinessTitle: { color: colors.navy, fontSize: 22, fontWeight: '900' }, readinessText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 }, generationBox: { alignItems: 'center', gap: 9, paddingVertical: 18 },
  segmented: { flexDirection: 'row', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, overflow: 'hidden', marginBottom: 12 }, segment: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, backgroundColor: '#fff' }, segmentActive: { backgroundColor: colors.navy }, segmentText: { color: colors.navy, fontSize: 11, fontWeight: '900', textAlign: 'center' }, segmentTextActive: { color: '#fff' }, editBox: { borderWidth: 1, borderColor: colors.coral, borderRadius: 8, padding: 13, marginTop: 14 }, checkRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  waiting: { alignItems: 'center', padding: 18, backgroundColor: colors.cream2, borderRadius: 8, gap: 8, marginTop: 12 }, rollbackBox: { borderTopWidth: 1, borderTopColor: colors.lightBorder, marginTop: 22, paddingTop: 16 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: 62, borderTopWidth: 1, borderTopColor: colors.lightBorder, backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, footerBack: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 }, footerBackText: { color: colors.navy, fontWeight: '900' }, footerSaved: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
});
