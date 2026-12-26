import Ionicons from './icons/DutySyncIonicons';
import DateTimePicker from './components/SemanticDateTimePicker';
import SemanticTextInput from './components/SemanticTextInput';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import React, { useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as XLSX from 'xlsx';

import { AppHeader, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { keyboardAwareScrollProps } from './layout/keyboardAwareScroll';
import {
  applyScheduleBuilderManualEdit,
  addScheduleBuilderManualAssignment,
  addScheduleBuilderCoverageAdjustment,
  addScheduleBuilderException,
  replaceScheduleBuilderOtherPlan,
  approveScheduleBuilderDraft,
  connectActivePreviousSchedule,
  connectBestPreviousSchedule,
  connectSyncedPreviousSchedule,
  connectPreviousExcelWorkbooks,
  confirmPreviousScheduleEmployee,
  describeLatestDraft,
  generateScheduleBuilderDraft,
  getScheduleBuilderCandidates,
  loadScheduleBuilderData,
  loadScheduleBuilderWorkflow,
  publishScheduleBuilderDraft,
  requestScheduleBuilderChanges,
  rollbackScheduleBuilderPeriod,
  restoreLatestScheduleBuilderDraft,
  saveScheduleBuilderDraft,
  saveScheduleBuilderInputs,
  syncScheduleBuilderStaff,
  submitScheduleBuilderForOwnerReview,
  undoScheduleBuilderManualEdit,
  updateScheduleBuilderData,
  type ScheduleBuilderData,
} from './scheduleBuilderService';
import EmployeeSearchPicker from './components/EmployeeSearchPicker';
import { exportApprovedSchedule, type SchedulingExportScope } from './schedulingApprovedExport';
import { schedulingStatusLabel } from './schedulingEngine/production/schedulingReviewLifecycle';
import { isScheduleGenerationSafetyError } from './schedulingEngine/production/schedulingGenerationSafety';
import { groupSchedulingIssues, reviewCrossCoverageLoad, type SchedulingIssueGroup, type SchedulingIssueGroupKey } from './schedulingEngine/production/schedulingReviewPresentation';
import type { SchedulingChangeRequestCategory } from './schedulingOwnerWorkflowRuntime';
import type { AuditActor, CoverageRange, OtherPlanEffectType, ProductionScheduleDraft, ScheduleAssignment, SchedulingIssue, SchedulingReport, ShiftScope } from './schedulingEngine/production/schedulingBusinessTypes';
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

type ReviewMode = 'Summary' | 'Date' | 'Unit' | 'Employee' | 'Issues';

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

function CrossCoverageMetrics({ report }: { report: SchedulingReport | null | undefined }) {
  if (!report) return null;
  const cross = report.crossCoverage;
  return <View style={s.formSection}>
    <Text style={s.cardTitle}>Cross Coverage result</Text>
    <View style={s.metrics}>
      <Metric label="Shortage before" value={cross.shortageBefore} />
      <Metric label="Shortage after" value={cross.shortageAfter} tone={cross.shortageAfter ? 'warn' : 'good'} />
      <Metric label="CC to GC shifts" value={cross.ccToGcAssignments} />
      <Metric label="GC to CC shifts" value={cross.gcToCcAssignments} />
    </View>
    <Text style={s.rowSub}>{cross.employeesUsed} employee(s) used across areas. Home Area hours and weekend totals still include these shifts once.</Text>
  </View>;
}

function Issues({ items, onOpenStep }: { items: SchedulingIssue[]; onOpenStep: (step: number) => void }) {
  if (!items.length) return <Text style={s.goodText}>No issues in this section.</Text>;
  return <View style={s.issueList}>{items.map((item) => <View key={item.issueId} style={[s.issue, item.severity === 'blocker' ? s.issueBad : item.severity === 'warning' ? s.issueWarn : s.issueInfo]}>
    <View style={s.issueTitleRow}><Ionicons name={item.severity === 'blocker' ? 'alert-circle' : item.severity === 'warning' ? 'warning' : 'information-circle'} size={18} color={item.severity === 'blocker' ? colors.red : item.severity === 'warning' ? colors.amber : colors.blue} /><Text style={s.issueTitle}>{item.title}</Text></View>
    <Text style={s.issueText}>{item.explanation}</Text>
    {item.step ? <TouchableOpacity onPress={() => onOpenStep(item.step!)}><Text style={s.issueAction}>{item.actionLabel || 'Review'}</Text></TouchableOpacity> : null}
  </View>)}</View>;
}

function IssueGroupCards({ groups, onSelect }: { groups: SchedulingIssueGroup[]; onSelect: (key: SchedulingIssueGroupKey) => void }) {
  if (!groups.length) return <Text style={s.goodText}>No issues require review.</Text>;
  return <View style={s.issueGroupList}>{groups.map((group) => {
    const icon = group.severity === 'blocker' ? 'alert-circle' : group.severity === 'warning' ? 'warning' : 'information-circle';
    const color = group.severity === 'blocker' ? colors.red : group.severity === 'warning' ? colors.amber : colors.blue;
    return <TouchableOpacity key={group.key} style={[s.issueGroupCard, group.severity === 'blocker' ? s.issueBad : group.severity === 'warning' ? s.issueWarn : s.issueInfo]} onPress={() => onSelect(group.key)} activeOpacity={0.85}>
      <View style={s.issueGroupHeader}><View style={s.issueCountBubble}><Text style={s.issueCountText}>{group.count}</Text></View><Ionicons name={icon} size={20} color={color} /><View style={{ flex: 1 }}><Text style={s.issueTitle}>{group.title}</Text><Text style={s.issueText}>{group.explanation}</Text></View><Ionicons name="chevron-forward" size={18} color={colors.mutedText} /></View>
      <Text style={s.issueAction}>{group.actionLabel}</Text>
    </TouchableOpacity>;
  })}</View>;
}


function NumericField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <View style={[s.numericField, { minWidth: 160 }]}><Text style={s.fieldLabel}>{label}</Text><View style={s.stepper}><TouchableOpacity style={s.stepperButton} onPress={() => onChange(Math.max(0, value - 1))}><Ionicons name="remove" size={18} color={colors.navy} /></TouchableOpacity><SemanticTextInput semanticType="number" minimum={0} step="any" style={s.stepperInput} keyboardType="decimal-pad" value={String(value)} onChangeText={(text) => onChange(Math.max(0, Number(text.replace(/[^0-9.]/g, '')) || 0))} /><TouchableOpacity style={s.stepperButton} onPress={() => onChange(value + 1)}><Ionicons name="add" size={18} color={colors.navy} /></TouchableOpacity></View></View>;
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date();
  return <View style={s.dateField}><Text style={s.fieldLabel}>{label}</Text><TouchableOpacity style={s.dateButton} onPress={() => setOpen(true)}><Ionicons name="calendar-outline" size={18} color={colors.coral} /><Text style={s.dateButtonText}>{value}</Text></TouchableOpacity>{open ? <DateTimePicker value={date} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={(_, selected) => { if (Platform.OS !== 'ios') setOpen(false); if (selected) onChange(formatLocalIsoDate(selected)); }} /> : null}</View>;
}

function ChoiceRow({ values, value, onChange }: { values: readonly string[]; value: string; onChange: (value: any) => void }) {
  return <View style={s.choiceRow}>{values.map((item) => <TouchableOpacity key={item} style={[s.choice, item === value && s.choiceActive]} onPress={() => onChange(item)}><Text style={[s.choiceText, item === value && s.choiceTextActive]}>{item.replaceAll('_', ' ')}</Text></TouchableOpacity>)}</View>;
}

export default function ScheduleBuilderScreen({ navigation, route }: any) {
  const ui = useDutySyncUI();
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
  const [reviewMode, setReviewMode] = useState<ReviewMode>('Summary');
  const [publishText, setPublishText] = useState('');
  const [replaceOverlappingActivePeriods, setReplaceOverlappingActivePeriods] = useState(false);
  const [rollbackText, setRollbackText] = useState('');
  const [workflowStatus, setWorkflowStatus] = useState('draft');
  const [revisionNumber, setRevisionNumber] = useState(1);
  const [changeCategory, setChangeCategory] = useState<SchedulingChangeRequestCategory>('coverage');
  const [changeNote, setChangeNote] = useState('');
  const [latestChangeRequest, setLatestChangeRequest] = useState<{ category: string; note: string | null } | null>(null);
  const [exportScope, setExportScope] = useState<SchedulingExportScope>('summary');
  const [selectedAssignment, setSelectedAssignment] = useState<ScheduleAssignment | null>(null);
  const [generationFailureIssues, setGenerationFailureIssues] = useState<SchedulingIssue[]>([]);
  const [selectedIssueGroup, setSelectedIssueGroup] = useState<SchedulingIssueGroupKey | null>(null);
  const [expandedReviewDate, setExpandedReviewDate] = useState<string | null>(null);
  const [expandedReviewUnit, setExpandedReviewUnit] = useState<string | null>(null);
  const [expandedReviewEmployee, setExpandedReviewEmployee] = useState<string | null>(null);
  const [showAllEmployees, setShowAllEmployees] = useState(false);
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editLocked, setEditLocked] = useState(false);
  const [unfilledRequirementId, setUnfilledRequirementId] = useState('');
  const [unfilledEmployeeId, setUnfilledEmployeeId] = useState('');
  const [unfilledReason, setUnfilledReason] = useState('');
  const [unfilledLocked, setUnfilledLocked] = useState(false);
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
  const [planId, setPlanId] = useState('');
  const [planSegmentId, setPlanSegmentId] = useState('');
  const [planCodes, setPlanCodes] = useState<string[]>([]);
  const [planAreas, setPlanAreas] = useState<string[]>([]);
  const [planCatalogSearch, setPlanCatalogSearch] = useState('');
  const [exceptionScope, setExceptionScope] = useState<'employee' | 'code'>('employee');
  const [exceptionEmployeeId, setExceptionEmployeeId] = useState('');
  const [exceptionCode, setExceptionCode] = useState('');
  const [exceptionUnit, setExceptionUnit] = useState('');
  const [exceptionCatalogSearch, setExceptionCatalogSearch] = useState('');
  const [exceptionShift, setExceptionShift] = useState<ShiftScope>('Both');
  const [exceptionReason, setExceptionReason] = useState('');
  const [exceptionStart, setExceptionStart] = useState(startDate);
  const [exceptionEnd, setExceptionEnd] = useState(endDate);

  const blockers = data?.issues.filter((item) => item.severity === 'blocker') || [];
  const warnings = data?.issues.filter((item) => item.severity === 'warning') || [];
  const report = draft?.report;
  const reviewIssueGroups = useMemo(() => groupSchedulingIssues(report?.issues || []), [report?.issues]);
  const generationFailureGroups = useMemo(() => groupSchedulingIssues(generationFailureIssues), [generationFailureIssues]);
  const crossCoverageLoad = useMemo(() => report ? reviewCrossCoverageLoad(report) : null, [report]);
  const reviewDates = useMemo(() => {
    if (!draft || !report) return [] as Array<{ date: string; assignments: ScheduleAssignment[]; day: number; night: number; issueCount: number; gapCount: number }>;
    const map = new Map<string, ScheduleAssignment[]>();
    draft.assignments.forEach((assignment) => map.set(assignment.date, [...(map.get(assignment.date) || []), assignment]));
    const issueDates = new Map<string, number>();
    report.issues.forEach((issue) => { if (issue.date) issueDates.set(issue.date, (issueDates.get(issue.date) || 0) + 1); });
    const gapDates = new Map<string, number>();
    report.coverage.forEach((coverage) => { if (coverage.minimumShortage > 0) gapDates.set(coverage.date, (gapDates.get(coverage.date) || 0) + 1); });
    return [...map.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([date, assignments]) => ({
      date,
      assignments: assignments.sort((left, right) => `${left.shift}:${left.unit}:${left.code}`.localeCompare(`${right.shift}:${right.unit}:${right.code}`)),
      day: assignments.filter((item) => item.shift === 'Day').length,
      night: assignments.filter((item) => item.shift === 'Night').length,
      issueCount: issueDates.get(date) || 0,
      gapCount: gapDates.get(date) || 0,
    }));
  }, [draft, report]);
  const reviewUnits = useMemo(() => {
    if (!report) return [] as Array<{ unit: string; coverage: SchedulingReport['coverage']; assigned: number; minimum: number; maximum: number; gaps: number; aboveMaximum: number }>;
    const map = new Map<string, SchedulingReport['coverage']>();
    report.coverage.forEach((coverage) => map.set(coverage.unit, [...(map.get(coverage.unit) || []), coverage]));
    return [...map.entries()].map(([unit, coverage]) => ({
      unit,
      coverage: coverage.sort((left, right) => `${left.date}:${left.shift}`.localeCompare(`${right.date}:${right.shift}`)),
      assigned: coverage.reduce((sum, item) => sum + item.assigned, 0),
      minimum: coverage.reduce((sum, item) => sum + item.minimum, 0),
      maximum: coverage.reduce((sum, item) => sum + item.maximum, 0),
      gaps: coverage.filter((item) => item.minimumShortage > 0).length,
      aboveMaximum: coverage.filter((item) => item.assigned > item.maximum).length,
    })).sort((left, right) => right.gaps - left.gaps || right.aboveMaximum - left.aboveMaximum || left.unit.localeCompare(right.unit));
  }, [report]);
  const reviewEmployees = useMemo(() => {
    if (!report) return [] as Array<SchedulingReport['employeeSummaries'][number] & { issueCount: number }>;
    const issueCounts = new Map<string, number>();
    report.issues.forEach((issue) => { if (issue.employeeId) issueCounts.set(issue.employeeId, (issueCounts.get(issue.employeeId) || 0) + 1); });
    const shiftHours = data?.settings.shiftDurationHours || 12;
    return report.employeeSummaries.map((item) => ({ ...item, issueCount: issueCounts.get(item.employeeId) || 0 }))
      .filter((item) => showAllEmployees || item.issueCount > 0 || Math.abs(item.remainingHours) >= shiftHours / 2)
      .sort((left, right) => right.issueCount - left.issueCount || Math.abs(right.remainingHours) - Math.abs(left.remainingHours) || left.employeeName.localeCompare(right.employeeName));
  }, [report, data?.settings.shiftDurationHours, showAllEmployees]);
  const unfilledCandidates = useMemo(() => data && draft && unfilledRequirementId ? getScheduleBuilderCandidates(data, draft, unfilledRequirementId) : [], [data, draft, unfilledRequirementId]);

  function openIssueGroup(key: SchedulingIssueGroupKey) {
    setSelectedIssueGroup(key);
    setReviewMode('Issues');
  }

  async function action(task: () => Promise<void>, fallback: string) {
    setBusy(true);
    try { await task(); } catch (error: any) { Alert.alert('Schedule Builder', error?.message || fallback); } finally { setBusy(false); setGenerationStage(''); }
  }

  async function loadPeriod() {
    await action(async () => { const next = await loadScheduleBuilderData(startDate, endDate); setData(next); setDraft(null); setSavedDraftId(null); setWorkflowStatus('draft'); setStep(2); }, 'Could not load schedule inputs.');
  }

  async function syncStaff() {
    await action(async () => { await syncScheduleBuilderStaff(actor); setData(await loadScheduleBuilderData(startDate, endDate)); Alert.alert('Employees refreshed', 'Scheduling details were refreshed from Employee Directory. Employee IDs remain unchanged.'); }, 'Could not refresh employees.');
  }

  function patchSettings(key: keyof ScheduleBuilderData['settings'], value: ScheduleBuilderData['settings'][keyof ScheduleBuilderData['settings']]) {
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
    if (planEffect === 'CAPACITY_REDUCTION' && planHours <= 0) { Alert.alert('Add a reduction', 'Capacity Reduction requires positive hours.'); return; }
    if (planEffect === 'CODE_RESTRICTION' && !planCodes.length && !planAreas.length) { Alert.alert('Choose a code or Unit', 'Code Restriction requires at least one selected code or Unit.'); return; }
    await action(async () => {
      const stablePlanId = planId || `plan_${employeeId}_${planTitle}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const existing = data.otherPlans.find((item) => item.planId === stablePlanId);
      const segmentId = planSegmentId || `${stablePlanId}_${planStart}_${planEnd}_${planEffect}_${Date.now()}`;
      const segment = { segmentId, startDate: planStart, endDate: planEnd, shift: planEffect === 'FULL_EXCLUSION' ? 'Both' as const : planShift, effectType: planEffect, deductedHours: planEffect === 'CAPACITY_REDUCTION' ? planHours : null, deductedShifts: null, affectedCodes: planEffect === 'CODE_RESTRICTION' ? planCodes : [], affectedAreas: planEffect === 'CODE_RESTRICTION' ? planAreas : [], notes: null, active: true };
      const segments = existing ? [...existing.segments.filter((item) => item.segmentId !== segmentId), segment] : [segment];
      const nextPlan = { ...(existing || {}), planId: stablePlanId, employeeId, title: planTitle.trim(), reason: planReason.trim(), details: existing?.details || '', active: existing?.active !== false, segments, createdBy: existing?.createdBy || actor.employeeId || actor.email, createdAt: existing?.createdAt || new Date().toISOString(), updatedBy: actor.employeeId || actor.email, updatedAt: new Date().toISOString() };
      const next = await replaceScheduleBuilderOtherPlan(data, nextPlan, actor);
      setData(next); setPlanId(stablePlanId); setPlanSegmentId(''); setPlanCodes([]); setPlanAreas([]);
    }, 'The Other Plan could not be saved.');
  }

  function editPlanSegment(plan: any, segment: any) {
    setPlanId(plan.planId); setPlanEmployeeId(plan.employeeId); setPlanTitle(plan.title); setPlanReason(plan.reason); setPlanSegmentId(segment.segmentId); setPlanStart(segment.startDate); setPlanEnd(segment.endDate); setPlanShift(segment.effectType === 'FULL_EXCLUSION' ? 'Both' : segment.shift); setPlanEffect(segment.effectType); setPlanHours(segment.deductedHours || 0); setPlanCodes(segment.affectedCodes || []); setPlanAreas(segment.affectedAreas || []);
  }

  async function mutateOtherPlan(plan: any, segments: any[], active = plan.active) {
    if (!data) return;
    if (!segments.length && active) { Alert.alert('Plan needs a segment', 'Deactivate the plan or keep at least one effective segment.'); return; }
    await action(async () => setData(await replaceScheduleBuilderOtherPlan(data, { ...plan, active, segments, updatedBy: actor.employeeId || actor.email, updatedAt: new Date().toISOString() }, actor)), 'The Other Plan could not be updated.');
  }

  async function saveException() {
    if (!data || !exceptionReason.trim()) { Alert.alert('Complete the restriction', 'Explain why this restriction is required.'); return; }
    if (exceptionScope === 'employee' && !data.workforce.included.some((item) => item.employeeId === exceptionEmployeeId.trim())) { Alert.alert('Employee not found', 'Use an included CC or GC employee ID.'); return; }
    if (exceptionScope === 'code' && !exceptionCode.trim() && !exceptionUnit.trim()) { Alert.alert('Choose a code or Unit', 'A code restriction needs at least one affected code or Unit.'); return; }
    await action(async () => {
      const id = `exception_${exceptionScope}_${exceptionEmployeeId || exceptionCode || exceptionUnit}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const next = await addScheduleBuilderException(data, { exceptionId: id, scope: exceptionScope, employeeId: exceptionScope === 'employee' ? exceptionEmployeeId.trim() : null, codeIds: exceptionCode.trim() ? [exceptionCode.trim().toUpperCase()] : [], areaIds: exceptionUnit.trim() ? [exceptionUnit.trim()] : [], allowedEmployeeIds: [], allowedWorkforceGroups: [], requiredGender: null, startDate: exceptionStart, endDate: exceptionEnd, shift: exceptionShift, restriction: 'prohibit', reason: exceptionReason.trim(), details: '', active: true }, actor);
      setData(next); setExceptionReason(''); setExceptionCode(''); setExceptionUnit(''); setExceptionCatalogSearch('');
    }, 'The restriction could not be saved.');
  }

  function patchSurplus(key: 'plannedLeaveShifts' | 'otherPlanShifts' | 'bufferShifts', value: number) {
    if (!data) return;
    setData(updateScheduleBuilderData(data, { surplusAllocation: { ...data.surplusAllocation, [key]: value, confirmed: false } }));
  }

  async function uploadPreviousExcel() {
    if (!data) return;
    await action(async () => {
      const result = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'], copyToCacheDirectory: true, multiple: true });
      if (result.canceled) return;
      const workbooks = await Promise.all(result.assets.map(async (file) => {
        const base64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
        const workbook = XLSX.read(base64, { type: 'base64', cellDates: true });
        return {
          sourceLabel: file.name || 'Previous schedule.xlsx',
          sheets: workbook.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: false, defval: null }) })),
        };
      }));
      const next = connectPreviousExcelWorkbooks(data, workbooks);
      setData(next);
      const activityReviews = Object.values(next.previousSchedule.employees).filter((employee) => employee.requiresManualReview).length;
      Alert.alert('Previous schedule connected', `${Object.keys(next.previousSchedule.employees).length} employees matched. ${next.previousSchedule.unresolvedEmployeeIds.length} are unmatched and ${activityReviews} have final activities to review.`);
    }, 'The previous schedule could not be read. Check that employee IDs and date columns are present.');
  }

  function useBestPreviousSchedule() {
    if (!data) return;
    try {
      const next = connectBestPreviousSchedule(data);
      setData(next);
      Alert.alert('Previous schedule loaded', next.previousSchedule.source === 'active_schedule' ? 'Using the latest compatible published Scheduling Engine schedule.' : 'Using the latest completed OneDrive synchronization. Any overlapping dates were excluded automatically.');
    } catch (error: any) {
      Alert.alert('Previous schedule', error?.message || 'No compatible previous schedule was found.');
    }
  }

  function usePublishedPreviousSchedule() {
    if (!data) return;
    try { setData(connectActivePreviousSchedule(data)); } catch (error: any) { Alert.alert('Previous schedule', error?.message || 'No compatible previous published schedule was found.'); }
  }

  function useSyncedPreviousSchedule() {
    if (!data) return;
    try { setData(connectSyncedPreviousSchedule(data)); } catch (error: any) { Alert.alert('Previous schedule', error?.message || 'No completed OneDrive synchronization was found.'); }
  }

  function openSavedDraft() {
    if (!data) return;
    try {
      const restored = restoreLatestScheduleBuilderDraft(data);
      setDraft(restored.draft); setSavedDraftId(restored.draftId); setWorkflowStatus(restored.workflowStatus); setRevisionNumber(restored.revisionNumber); setLatestChangeRequest(restored.latestChangeRequest); setStep(restored.workflowStatus === 'draft' ? 10 : 11);
      if (restored.workflowStatus === 'changesRequested' && restored.latestChangeRequest) Alert.alert('Owner requested changes', `${restored.latestChangeRequest.category.replace(/([A-Z])/g, ' $1')}${restored.latestChangeRequest.note ? `\n\n${restored.latestChangeRequest.note}` : ''}`);
      else if (data.inputsChangedAfterDraft) Alert.alert('Inputs changed', 'You are reviewing the saved snapshot. Recalculate separately if you want to use the latest Directory, Booking, rule, or restriction data.');
    }
    catch (error: any) { Alert.alert('Saved draft', error?.message || 'The saved draft could not be opened.'); }
  }

  function showGenerationFailure(error: unknown): boolean {
    if (!isScheduleGenerationSafetyError(error)) return false;
    setGenerationFailureIssues(error.issues);
    setDraft(null);
    setSavedDraftId(null);
    setWorkflowStatus('draft');
    setReviewMode('Summary');
    setSelectedIssueGroup(null);
    setStep(9);
    Alert.alert('Schedule stopped safely', `${error.issues.length} hard scheduling rule${error.issues.length === 1 ? '' : 's'} could not be satisfied. No draft was created. Review the grouped causes below.`);
    return true;
  }

  async function generate() {
    if (!data) return;
    setBusy(true);
    setGenerationFailureIssues([]);
    try {
      setGenerationStage('Preparing employees and applying leave and plans');
      await Promise.resolve();
      setGenerationStage('Building safe Day and Night work blocks');
      const next = generateScheduleBuilderDraft(data);
      setGenerationStage('Checking coverage, weekends, and restrictions');
      setDraft(next); setSavedDraftId(null); setWorkflowStatus('draft'); setReviewMode('Summary'); setSelectedIssueGroup(null); setStep(10);
    } catch (error: any) {
      if (!showGenerationFailure(error)) Alert.alert('Schedule Builder', error?.message || 'The schedule could not be generated.');
    } finally {
      setBusy(false);
      setGenerationStage('');
    }
  }

  async function saveDraft(goToApproval = false) {
    if (!data || !draft) return;
    await action(async () => { const id = await saveScheduleBuilderDraft({ data, draft, actor }); const record = await loadScheduleBuilderWorkflow(id); setSavedDraftId(id); setWorkflowStatus('draft'); setRevisionNumber(record.revisionNumber || 1); if (goToApproval) setStep(11); Alert.alert('Draft saved', 'The revision is saved. Send it to the Owner when review is complete.'); }, 'The draft could not be saved.');
  }

  async function submitForReview() {
    if (!savedDraftId) return;
    await action(async () => { await submitScheduleBuilderForOwnerReview(savedDraftId, actor); setWorkflowStatus('awaitingOwnerReview'); Alert.alert('Sent to Owner', 'The exact saved revision is now awaiting Owner review.'); }, 'The schedule could not be sent for review.');
  }

  async function approve() {
    if (!savedDraftId) return;
    await action(async () => { await approveScheduleBuilderDraft(savedDraftId, actor); setWorkflowStatus('approvedNotPublished'); Alert.alert('Schedule approved', 'This exact revision is approved and has not been published to employees.'); }, 'The schedule could not be approved.');
  }

  async function requestChanges() {
    if (!savedDraftId) return;
    await action(async () => { await requestScheduleBuilderChanges(savedDraftId, actor, changeCategory, changeNote); setWorkflowStatus('changesRequested'); setChangeNote(''); Alert.alert('Changes requested', 'Operation can now prepare a new revision. This reviewed revision remains in history.'); }, 'The change request could not be saved.');
  }

  async function exportSchedule(format: 'excel' | 'pdf') {
    if (!savedDraftId) return;
    await action(async () => { await exportApprovedSchedule({ draftId: savedDraftId, actor, format, scope: exportScope }); Alert.alert('Approved schedule ready', `The ${format === 'excel' ? 'Excel' : 'PDF'} file was prepared from the exact approved revision.`); }, 'The file could not be created. Your approved schedule has not been changed.');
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
      setDraft(next); setSelectedAssignment(null); setSavedDraftId(null); setWorkflowStatus('draft');
      const newWarnings = next.report.issues.filter((item) => item.employeeId === employee.employeeId).length;
      Alert.alert('Change kept and checked', newWarnings ? `The schedule now has ${newWarnings} related issue(s) to review. Your reason was recorded.` : 'No new rule issues were found. Your reason was recorded.');
    } catch (error: any) { Alert.alert('Explain this change', error?.message || 'The change could not be applied.'); }
  }

  function undoEdit() { if (data && draft) setDraft(undoScheduleBuilderManualEdit(data, draft)); }

  function placeUnfilledEmployee() {
    if (!data || !draft || !unfilledRequirementId || !unfilledEmployeeId) return;
    try {
      const next = addScheduleBuilderManualAssignment({ data, draft, requirementId: unfilledRequirementId, employeeId: unfilledEmployeeId, reason: unfilledReason, locked: unfilledLocked, actor });
      setDraft(next); setSavedDraftId(null); setWorkflowStatus('draft'); setUnfilledRequirementId(''); setUnfilledEmployeeId(''); setUnfilledReason('');
      Alert.alert('Employee added and schedule checked', 'Coverage, hours, blocks, rest, restrictions, and weekends were revalidated.');
    } catch (error: any) { Alert.alert('Assignment needs review', error?.message || 'The employee could not be added.'); }
  }

  function regenerateWithData(nextData: ScheduleBuilderData) {
    try {
      const next = generateScheduleBuilderDraft(nextData);
      setData(nextData); setDraft(next); setSavedDraftId(null); setWorkflowStatus('draft'); setGenerationFailureIssues([]); setReviewMode('Summary'); setSelectedIssueGroup(null);
    } catch (error: any) {
      setData(nextData);
      showGenerationFailure(error) || Alert.alert('Regeneration failed', error?.message || 'The schedule could not be regenerated.');
    }
  }

  function regenerateDraft() {
    if (!data || !draft) return;
    Alert.alert('Regenerate schedule', 'Choose whether to keep locked manual assignments.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Rebuild entire schedule', style: 'destructive', onPress: () => regenerateWithData(updateScheduleBuilderData(data, { lockedAssignments: [], manualEdits: [] })) },
      { text: 'Keep my manual changes', onPress: () => { const lockedAssignments = draft.assignments.filter((item) => item.locked); regenerateWithData(updateScheduleBuilderData(data, { lockedAssignments, manualEdits: draft.manualEdits })); } },
    ]);
  }

  async function publish() {
    if (!savedDraftId) return;
    await action(async () => { await publishScheduleBuilderDraft(savedDraftId, actor, publishText, replaceOverlappingActivePeriods); setWorkflowStatus('published'); Alert.alert('Schedule published', 'Employees can now view their own assignments in the Schedule Calendar on Home.'); }, 'The schedule could not be published.');
  }

  async function rollback() {
    await action(async () => { await rollbackScheduleBuilderPeriod(`period_${startDate}_${endDate}`, actor, rollbackText); Alert.alert('Schedule restored', 'The previous published version is active again.'); }, 'The previous schedule could not be restored.');
  }

  if (!allowed) return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}><View style={s.center}><PremiumCard style={s.blockedCard}><Ionicons name="lock-closed" size={30} color={colors.red} /><Text style={s.cardTitle}>Scheduling access required</Text><Text style={s.body}>Schedule Builder is available to Owner and Operation roles.</Text><SecondaryButton label="Back" onPress={() => navigation.goBack()} icon="arrow-back-outline" /></PremiumCard></View></SafeAreaView>;

  function renderGenerationStep() {
    if (!data) return null;
    const totalTarget = data.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0);
    const minimum = data.requirements.reduce((sum, item) => sum + item.minimum, 0);
    const sourceName = data.previousSchedule.source === 'active_schedule'
      ? 'Previous published schedule'
      : data.previousSchedule.source === 'onedrive_sync'
        ? 'Synced OneDrive schedule'
        : data.previousSchedule.source === 'excel'
          ? 'Uploaded Excel schedule'
          : 'No previous schedule';
    return <>
      <View style={s.generationBox}>
        <Ionicons name={generationFailureIssues.length ? 'shield-outline' : 'calendar'} size={34} color={generationFailureIssues.length ? colors.red : colors.coral} />
        <Text style={s.cardTitle}>{generationFailureIssues.length ? 'Generation stopped safely' : generationStage || 'Ready to generate the real schedule'}</Text>
        <Text style={s.body}>{generationFailureIssues.length ? 'No draft was created because hard scheduling rules were detected. Review the grouped causes before trying again.' : 'The same inputs and generation seed produce the same result. Locked manual assignments remain fixed.'}</Text>
      </View>
      <View style={s.metrics}>
        <Metric label="CC employees" value={data.workforce.ccCount} />
        <Metric label="GC employees" value={data.workforce.gcCount} />
        <Metric label="Target shifts" value={totalTarget} />
        <Metric label="Minimum needed" value={minimum} tone={totalTarget < minimum ? 'warn' : 'good'} />
        <Metric label="Leave bookings" value={data.bookings.length} />
        <Metric label="Cross Coverage" value={data.settings.crossCoverageMode === 'Disabled' ? 'Off' : 'On'} />
      </View>
      <View style={s.sourceBox}>
        <Text style={s.rowTitle}>Previous schedule source</Text>
        <Text style={s.rowSub}>{sourceName}</Text>
        {data.previousSchedule.sourceLabel ? <Text style={s.rowSub}>{data.previousSchedule.sourceLabel}</Text> : null}
        {data.previousSchedule.overlap?.detected ? <Text style={s.warningText}>Overlapping source dates were excluded through {data.previousSchedule.overlap.usedThroughDate}.</Text> : null}
      </View>
      {generationFailureIssues.length ? <>
        <Text style={s.sectionLabel}>Why generation stopped</Text>
        <IssueGroupCards groups={generationFailureGroups} onSelect={() => setStep(8)} />
        <SecondaryButton label="Review Previous Schedule" onPress={() => setStep(7)} icon="calendar-outline" />
        <SecondaryButton label="Review Rules and Coverage" onPress={() => setStep(3)} icon="options-outline" />
      </> : null}
      <PrimaryButton label={generationFailureIssues.length ? 'Try Generation Again' : 'Generate Schedule'} onPress={generate} disabled={blockers.length > 0} loading={busy} icon="sparkles-outline" />
    </>;
  }

  function renderReviewSummary() {
    if (!draft || !report || !data) return null;
    const blockerIssues = report.issues.filter((item) => item.severity === 'blocker');
    const warningIssues = report.issues.filter((item) => item.severity === 'warning');
    const gapCount = report.coverage.filter((item) => item.minimumShortage > 0).length;
    const underTarget = report.employeeSummaries.filter((item) => item.remainingHours >= data.settings.shiftDurationHours / 2).length;
    return <>
      <View style={[s.reviewHero, blockerIssues.length ? s.readinessBad : s.readinessGood]}>
        <Ionicons name={blockerIssues.length ? 'alert-circle' : 'checkmark-circle'} size={28} color={blockerIssues.length ? colors.red : colors.sage} />
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{blockerIssues.length ? 'Schedule needs fixes' : 'Schedule generated safely'}</Text>
          <Text style={s.rowSub}>{blockerIssues.length ? `${blockerIssues.length} hard issue(s) must be fixed before saving.` : 'Start with the grouped operational reviews below. Details are available only when needed.'}</Text>
        </View>
      </View>
      <View style={s.metrics}>
        <Metric label="Assignments" value={report.assignmentsGenerated} />
        <Metric label="Hard issues" value={blockerIssues.length} tone={blockerIssues.length ? 'bad' : 'good'} />
        <Metric label="Review items" value={warningIssues.length} tone={warningIssues.length ? 'warn' : 'good'} />
        <Metric label="Coverage gaps" value={gapCount} tone={gapCount ? 'warn' : 'good'} />
        <Metric label="Employees under target" value={underTarget} tone={underTarget ? 'warn' : 'good'} />
        <Metric label="Cross Coverage shifts" value={(report.crossCoverage.ccToGcAssignments + report.crossCoverage.gcToCcAssignments)} />
      </View>
      {crossCoverageLoad?.excessive ? <View style={s.operationalWarning}><Ionicons name="swap-horizontal" size={22} color={colors.amber} /><View style={{ flex: 1 }}><Text style={s.rowTitle}>High Cross Coverage use</Text><Text style={s.rowSub}>{crossCoverageLoad.message}</Text><Text style={s.help}>This is an operational review threshold, not a hard scheduling violation.</Text></View></View> : null}
      <Text style={s.sectionLabel}>Start here</Text>
      <IssueGroupCards groups={reviewIssueGroups} onSelect={openIssueGroup} />
      {!reviewIssueGroups.length ? <Text style={s.goodText}>No schedule issues were found.</Text> : null}
      <View style={s.quickActions}>
        {gapCount ? <SecondaryButton label="Review Coverage Gaps" onPress={() => setReviewMode('Unit')} icon="medical-outline" /> : null}
        <SecondaryButton label="Review Employees" onPress={() => setReviewMode('Employee')} icon="people-outline" />
        <SecondaryButton label="Review by Date" onPress={() => setReviewMode('Date')} icon="calendar-outline" />
      </View>
    </>;
  }

  function renderDateReview() {
    return <View style={s.reviewGroupList}>{reviewDates.map((item) => {
      const expanded = expandedReviewDate === item.date;
      return <View key={item.date} style={s.reviewGroupCard}>
        <TouchableOpacity style={s.reviewGroupHeader} onPress={() => setExpandedReviewDate(expanded ? null : item.date)}>
          <View style={{ flex: 1 }}><Text style={s.rowTitle}>{item.date}</Text><Text style={s.rowSub}>{item.assignments.length} assignments - {item.day} Day - {item.night} Night</Text></View>
          {item.gapCount ? <View style={s.warningBadge}><Text style={s.warningBadgeText}>{item.gapCount} gaps</Text></View> : null}
          {item.issueCount ? <View style={s.issueBadge}><Text style={s.issueBadgeText}>{item.issueCount}</Text></View> : null}
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedText} />
        </TouchableOpacity>
        {expanded ? <View style={s.expandedSection}>{item.assignments.map((assignment) => <TouchableOpacity key={assignment.assignmentId} style={s.compactAssignment} onPress={() => selectForEdit(assignment)}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{assignment.shift} - {assignment.unit} - {assignment.code}</Text><Text style={s.rowSub}>{assignment.employeeName}{assignment.isCrossCoverage ? ` - Cross Coverage from ${assignment.homeArea}` : ''}{assignment.locked ? ' - Locked' : ''}</Text></View><Ionicons name="create-outline" size={18} color={colors.coral} /></TouchableOpacity>)}</View> : null}
      </View>;
    })}</View>;
  }

  function renderUnitReview() {
    return <View style={s.reviewGroupList}>{reviewUnits.map((item) => {
      const expanded = expandedReviewUnit === item.unit;
      return <View key={item.unit} style={s.reviewGroupCard}>
        <TouchableOpacity style={s.reviewGroupHeader} onPress={() => setExpandedReviewUnit(expanded ? null : item.unit)}>
          <View style={{ flex: 1 }}><Text style={s.rowTitle}>{item.unit}</Text><Text style={s.rowSub}>{item.assigned} assigned - minimum {item.minimum} - maximum {item.maximum}</Text></View>
          {item.gaps ? <View style={s.warningBadge}><Text style={s.warningBadgeText}>{item.gaps} gaps</Text></View> : null}
          {item.aboveMaximum ? <View style={s.issueBadge}><Text style={s.issueBadgeText}>{item.aboveMaximum} over</Text></View> : null}
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedText} />
        </TouchableOpacity>
        {expanded ? <View style={s.expandedSection}>{item.coverage.filter((coverage) => coverage.assigned || coverage.minimum).map((coverage) => <View key={coverage.requirementId} style={s.compactCoverage}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{coverage.date} - {coverage.shift}</Text><Text style={s.rowSub}>{coverage.assigned} assigned, minimum {coverage.minimum}, maximum {coverage.maximum}</Text></View>{coverage.minimumShortage > 0 ? <SecondaryButton label={`Add ${coverage.minimumShortage}`} onPress={() => { setUnfilledRequirementId(coverage.requirementId); setUnfilledEmployeeId(''); setUnfilledReason(''); }} icon="person-add-outline" /> : null}</View>)}</View> : null}
      </View>;
    })}</View>;
  }

  function renderEmployeeReview() {
    if (!draft || !report) return null;
    return <>
      <View style={s.filterBar}><Text style={s.rowSub}>{showAllEmployees ? `${report.employeeSummaries.length} employees` : `${reviewEmployees.length} employees needing attention`}</Text><TouchableOpacity onPress={() => setShowAllEmployees((value) => !value)}><Text style={s.issueAction}>{showAllEmployees ? 'Show attention only' : 'Show all employees'}</Text></TouchableOpacity></View>
      <View style={s.reviewGroupList}>{reviewEmployees.map((item) => {
        const expanded = expandedReviewEmployee === item.employeeId;
        const employeeAssignments = draft.assignments.filter((assignment) => assignment.employeeId === item.employeeId).sort((left, right) => left.date.localeCompare(right.date));
        const employeeIssues = report.issues.filter((issue) => issue.employeeId === item.employeeId);
        return <View key={item.employeeId} style={s.reviewGroupCard}>
          <TouchableOpacity style={s.reviewGroupHeader} onPress={() => setExpandedReviewEmployee(expanded ? null : item.employeeId)}>
            <View style={{ flex: 1 }}><Text style={s.rowTitle}>{item.employeeName}</Text><Text style={s.rowSub}>{item.shiftMode} - {item.scheduledShifts}/{item.roundedTargetShifts} shifts - {numberText(item.remainingHours)} hour balance</Text></View>
            {item.issueCount ? <View style={s.issueBadge}><Text style={s.issueBadgeText}>{item.issueCount}</Text></View> : null}
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedText} />
          </TouchableOpacity>
          {expanded ? <View style={s.expandedSection}>{employeeIssues.length ? <Issues items={employeeIssues} onOpenStep={setStep} /> : <Text style={s.goodText}>No rule issues for this employee.</Text>}{employeeAssignments.map((assignment) => <TouchableOpacity key={assignment.assignmentId} style={s.compactAssignment} onPress={() => selectForEdit(assignment)}><View style={{ flex: 1 }}><Text style={s.rowTitle}>{assignment.date} - {assignment.shift} - {assignment.unit}</Text><Text style={s.rowSub}>{assignment.code}{assignment.isCrossCoverage ? ` - Cross Coverage to ${assignment.assignedArea}` : ''}</Text></View><Ionicons name="create-outline" size={18} color={colors.coral} /></TouchableOpacity>)}</View> : null}
        </View>;
      })}</View>
    </>;
  }

  function renderIssueReview() {
    const selected = selectedIssueGroup ? reviewIssueGroups.find((group) => group.key === selectedIssueGroup) || null : null;
    if (!selected) return <IssueGroupCards groups={reviewIssueGroups} onSelect={openIssueGroup} />;
    return <>
      <TouchableOpacity style={s.inlineBack} onPress={() => setSelectedIssueGroup(null)}><Ionicons name="arrow-back" size={18} color={colors.navy} /><Text style={s.rowTitle}>All issue groups</Text></TouchableOpacity>
      <View style={[s.issueGroupCard, selected.severity === 'blocker' ? s.issueBad : selected.severity === 'warning' ? s.issueWarn : s.issueInfo]}><Text style={s.cardTitle}>{selected.title}</Text><Text style={s.rowSub}>{selected.count} item(s). {selected.explanation}</Text></View>
      <Issues items={selected.issues.slice(0, 60)} onOpenStep={setStep} />
      {selected.issues.length > 60 ? <Text style={s.help}>Showing the first 60 of {selected.issues.length}. Use Date, Unit, or Employee view to narrow the remaining items.</Text> : null}
    </>;
  }

  function renderReviewStep() {
    if (!draft || !report) return null;
    const labels: Record<ReviewMode, string> = { Summary: 'Summary', Date: 'By Date', Unit: 'By Unit', Employee: 'By Employee', Issues: 'Issues' };
    return <>
      <View style={s.reviewTabs}>{(['Summary', 'Date', 'Unit', 'Employee', 'Issues'] as ReviewMode[]).map((mode) => <TouchableOpacity key={mode} style={[s.reviewTab, reviewMode === mode && s.reviewTabActive]} onPress={() => { setReviewMode(mode); if (mode !== 'Issues') setSelectedIssueGroup(null); }}><Text style={[s.reviewTabText, reviewMode === mode && s.reviewTabTextActive]}>{labels[mode]}</Text></TouchableOpacity>)}</View>
      {reviewMode === 'Summary' ? renderReviewSummary() : reviewMode === 'Date' ? renderDateReview() : reviewMode === 'Unit' ? renderUnitReview() : reviewMode === 'Employee' ? renderEmployeeReview() : renderIssueReview()}
      {draft.manualEdits.length ? <SecondaryButton label="Undo Last Manual Change" onPress={() => { undoEdit(); setSavedDraftId(null); setWorkflowStatus('draft'); }} icon="arrow-undo-outline" /> : null}
      <SecondaryButton label="Regenerate Schedule" onPress={regenerateDraft} icon="refresh-outline" />
      <PrimaryButton label="Save Draft" onPress={() => saveDraft(true)} loading={busy} disabled={Boolean(report.issues.some((item) => item.severity === 'blocker'))} />
    </>;
  }

  const renderStep = () => {
    if (step === 1) return <><DateField label="Start date" value={startDate} onChange={(value) => { setStartDate(value); setData(null); }} /><DateField label="End date" value={endDate} onChange={(value) => { setEndDate(value); setData(null); }} /><SecondaryButton label="Use Six Weeks" onPress={() => setEndDate(formatLocalIsoDate(addDays(new Date(`${startDate}T12:00:00`), 41)))} icon="calendar-number-outline" /><Text style={s.help}>Six weeks is recommended. Partial periods use their exact calendar days.</Text><PrimaryButton label="Load Schedule Period" onPress={loadPeriod} loading={busy} icon="calendar-outline" /></>;
    if (!data) return <PrimaryButton label="Load Schedule Period" onPress={() => setStep(1)} />;
    if (step === 7) { const activityReviews = Object.values(data.previousSchedule.employees).filter((employee) => employee.requiresManualReview); const previousBlockers = data.previousContextIssues.filter((issue) => issue.blocksGeneration); const historicalCount = data.previousContextIssues.filter((issue) => issue.issueType === 'historical_identity').length; const sourceName = data.previousSchedule.source === 'active_schedule' ? 'Previous Published Schedule' : data.previousSchedule.source === 'onedrive_sync' ? 'Synced OneDrive Schedule' : data.previousSchedule.source === 'excel' ? 'Uploaded Excel Schedule' : 'Not connected'; return <><View style={s.sourceBox}><Text style={s.cardTitle}>{sourceName}</Text><Text style={s.rowSub}>{data.previousSchedule.source === 'none' ? 'Load the best available source automatically.' : data.previousSchedule.sourceLabel}</Text><Text style={s.rowSub}>{Object.keys(data.previousSchedule.employees).length} current employees matched - {historicalCount} historical-only - {activityReviews.length} review recommended</Text>{data.previousSchedule.sourceUpdatedAt ? <Text style={s.rowSub}>Source updated: {new Date(data.previousSchedule.sourceUpdatedAt).toLocaleString()}</Text> : null}{data.previousSchedule.overlap?.detected ? <View style={s.overlapWarning}><Ionicons name="warning-outline" size={18} color={colors.amber} /><View style={{ flex: 1 }}><Text style={s.rowTitle}>Schedule date overlap detected</Text><Text style={s.rowSub}>The source overlaps {data.previousSchedule.overlap.overlapStartDate} to {data.previousSchedule.overlap.overlapEndDate}. Those dates were excluded. Previous context uses dates through {data.previousSchedule.overlap.usedThroughDate} only.</Text></View></View> : null}</View><PrimaryButton label="Load Previous Schedule Automatically" onPress={useBestPreviousSchedule} loading={busy} icon="cloud-download-outline" /><SecondaryButton label="Use Synced OneDrive Schedule" onPress={useSyncedPreviousSchedule} icon="sync-outline" /><SecondaryButton label="Use Previous Published Schedule" onPress={usePublishedPreviousSchedule} icon="cloud-done-outline" /><SecondaryButton label="Upload Excel Manually" onPress={uploadPreviousExcel} icon="document-attach-outline" />{historicalCount ? <Text style={s.help}>{historicalCount} historical roster identity row(s) are not in the current Employee Directory. They are excluded and do not block generation.</Text> : null}{activityReviews.map((context) => { const employee = data.workforce.included.find((item) => item.employeeId === context.employeeId); return <View key={context.employeeId} style={s.formSection}><Text style={s.rowTitle}>{employee?.employeeName || 'Current employee needs review'}</Text><Text style={s.rowSub}>Choose the usable previous shift context. No usable context uses the configured deterministic fallback and records low confidence.</Text><ChoiceRow values={['Day', 'Night', 'No usable previous context'] as const} value={context.userConfirmedNoContext ? 'No usable previous context' : context.lastShift || ''} onChange={(choice) => setData(confirmPreviousScheduleEmployee(data, context.employeeId, choice))} /></View>; })}{previousBlockers.map((issue) => <Text key={issue.issueId} style={s.badText}>{issue.message}</Text>)}<PrimaryButton label="Check Readiness" onPress={() => setStep(8)} disabled={previousBlockers.length > 0} /></>; }

    if (step === 4) return <><Text style={s.help}>Minimum is required coverage. Maximum is the desired limit when capacity remains.</Text>{data.coverageRanges.map((range) => <View key={range.coverageId} style={s.coverageRow}><Text style={s.cardTitle}>{range.workforceGroup} - {range.unit}</Text><View style={s.settingsGrid}><NumericField label="Day minimum" value={range.dayMinimum} onChange={(value) => patchCoverage(range.coverageId, { dayMinimum: value })} /><NumericField label="Day maximum" value={range.dayMaximum} onChange={(value) => patchCoverage(range.coverageId, { dayMaximum: value })} /><NumericField label="Night minimum" value={range.nightMinimum} onChange={(value) => patchCoverage(range.coverageId, { nightMinimum: value })} /><NumericField label="Night maximum" value={range.nightMaximum} onChange={(value) => patchCoverage(range.coverageId, { nightMaximum: value })} /></View></View>)}<View style={s.formSection}><Text style={s.cardTitle}>Temporary coverage change</Text><View style={s.unitChoices}>{data.coverageRanges.map((range) => <TouchableOpacity key={range.coverageId} style={[s.unitChoice, adjustmentCoverageId === range.coverageId && s.unitChoiceActive]} onPress={() => setAdjustmentCoverageId(range.coverageId)}><Text style={[s.unitChoiceText, adjustmentCoverageId === range.coverageId && s.unitChoiceTextActive]}>{range.workforceGroup} {range.unit}</Text></TouchableOpacity>)}</View><View style={s.settingsGrid}><NumericField label="Adjusted minimum" value={adjustmentMinimum} onChange={setAdjustmentMinimum} /><NumericField label="Adjusted maximum" value={adjustmentMaximum} onChange={setAdjustmentMaximum} /></View><ChoiceRow values={['Day', 'Night', 'Both'] as const} value={adjustmentShift} onChange={setAdjustmentShift} /><DateField label="Start date" value={adjustmentStart} onChange={setAdjustmentStart} /><DateField label="End date" value={adjustmentEnd} onChange={setAdjustmentEnd} /><Text style={s.fieldLabel}>Reason</Text><ChoiceRow values={['Eid', 'Ramadan', 'Reduced service', 'Closure', 'Operational event'] as const} value={adjustmentReason} onChange={setAdjustmentReason} /><SecondaryButton label="Save Temporary Change" onPress={saveCoverageAdjustment} disabled={busy} icon="calendar-number-outline" /></View>{data.coverageAdjustments.map((item) => <View key={item.adjustmentId} style={s.listRow}><Text style={s.rowTitle}>{item.unit} - {item.shift}: {item.adjustedMinimum}-{item.adjustedMaximum}</Text><Text style={s.rowSub}>{item.startDate} to {item.endDate} - {item.reason}</Text></View>)}<PrimaryButton label="Save Coverage and Continue" onPress={() => persistInputs(5)} loading={busy} /></>;

    if (step === 5) { const leaveHours = data.capacities.reduce((sum, item) => sum + item.leaveHours, 0); const planHours = data.capacities.reduce((sum, item) => sum + item.otherPlanHours, 0); const minimum = data.requirements.reduce((sum, item) => sum + item.minimum, 0); const surplus = Math.max(0, data.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0) - minimum); const allocated = data.surplusAllocation.plannedLeaveShifts + data.surplusAllocation.otherPlanShifts + data.surplusAllocation.bufferShifts; return <><View style={s.metrics}><Metric label="Bookings used" value={data.bookings.length} /><Metric label="Leave hours" value={numberText(leaveHours)} /><Metric label="Other plans" value={data.otherPlans.length} /><Metric label="Available surplus" value={surplus} tone={allocated > surplus ? 'bad' : 'good'} /></View><Text style={s.body}>Confirmed Bookings are applied automatically and never modified here.</Text><View style={s.formSection}><Text style={s.cardTitle}>Confirm surplus allocation</Text><View style={s.settingsGrid}><NumericField label="Planned leave shifts" value={data.surplusAllocation.plannedLeaveShifts} onChange={(value) => patchSurplus('plannedLeaveShifts', value)} /><NumericField label="Other plan shifts" value={data.surplusAllocation.otherPlanShifts} onChange={(value) => patchSurplus('otherPlanShifts', value)} /><NumericField label="Operational buffer" value={data.surplusAllocation.bufferShifts} onChange={(value) => patchSurplus('bufferShifts', value)} /></View><TouchableOpacity style={s.checkRow} onPress={() => setData(updateScheduleBuilderData(data, { surplusAllocation: { ...data.surplusAllocation, confirmed: !data.surplusAllocation.confirmed } }))}><Ionicons name={data.surplusAllocation.confirmed ? 'checkbox' : 'square-outline'} size={22} color={colors.coral} /><Text style={s.rowTitle}>Confirm allocation ({allocated}/{surplus} shifts)</Text></TouchableOpacity></View><View style={s.formSection}><Text style={s.cardTitle}>Add Other Plan segment</Text><EmployeeSearchPicker employees={data.workforce.included} selected={data.workforce.included.find((item) => item.employeeId === planEmployeeId)} title="Employee" onSelect={(employee) => setPlanEmployeeId(employee.employeeId)} /><Text style={s.fieldLabel}>Plan name</Text><TextInput style={s.input} value={planTitle} onChangeText={setPlanTitle} placeholder="Training, temporary assignment, or another plan" /><ChoiceRow values={['FULL_EXCLUSION', 'CAPACITY_REDUCTION', 'CODE_RESTRICTION', 'SHIFT_RESTRICTION'] as const} value={planEffect} onChange={(value) => { setPlanEffect(value); if (value === 'FULL_EXCLUSION') setPlanShift('Both'); }} />{planEffect === 'FULL_EXCLUSION' ? <Text style={s.help}>Full Exclusion always removes the full calendar day. Use Shift Restriction when only Day or Night must be blocked.</Text> : <ChoiceRow values={['Day', 'Night', 'Both'] as const} value={planShift} onChange={setPlanShift} />}<DateField label="Start date" value={planStart} onChange={setPlanStart} /><DateField label="End date" value={planEnd} onChange={setPlanEnd} /><SecondaryButton label="Use Full Schedule Period" onPress={() => { setPlanStart(startDate); setPlanEnd(endDate); }} icon="calendar-outline" />{planEffect === 'CAPACITY_REDUCTION' ? <NumericField label="Hours deducted" value={planHours} onChange={setPlanHours} /> : null}{planEffect === 'CODE_RESTRICTION' ? <><TextInput style={s.input} value={planCatalogSearch} onChangeText={setPlanCatalogSearch} placeholder="Search code or Unit" /><Text style={s.fieldLabel}>Selected codes</Text><View style={s.unitChoices}>{data.catalog.filter((entry) => !planCatalogSearch.trim() || `${entry.dayCode} ${entry.nightCode} ${entry.unit}`.toLowerCase().includes(planCatalogSearch.trim().toLowerCase())).slice(0, 24).flatMap((entry) => [entry.dayCode, entry.nightCode].filter(Boolean).map((code) => <TouchableOpacity key={code} style={[s.unitChoice, planCodes.includes(code) && s.unitChoiceActive]} onPress={() => setPlanCodes((values) => values.includes(code) ? values.filter((item) => item !== code) : [...values, code])}><Text style={[s.unitChoiceText, planCodes.includes(code) && s.unitChoiceTextActive]}>{code}</Text></TouchableOpacity>))}</View><Text style={s.fieldLabel}>Selected Units</Text><View style={s.unitChoices}>{[...new Set(data.catalog.filter((entry) => !planCatalogSearch.trim() || entry.unit.toLowerCase().includes(planCatalogSearch.trim().toLowerCase())).map((entry) => entry.unit))].slice(0, 24).map((unit) => <TouchableOpacity key={unit} style={[s.unitChoice, planAreas.includes(unit) && s.unitChoiceActive]} onPress={() => setPlanAreas((values) => values.includes(unit) ? values.filter((item) => item !== unit) : [...values, unit])}><Text style={[s.unitChoiceText, planAreas.includes(unit) && s.unitChoiceTextActive]}>{unit}</Text></TouchableOpacity>)}</View></> : null}<Text style={s.fieldLabel}>Reason</Text><ChoiceRow values={['Training', 'Temporary assignment', 'Reduced availability', 'Approved operational plan'] as const} value={planReason} onChange={setPlanReason} /><SecondaryButton label="Save Other Plan Segment" onPress={saveOtherPlan} disabled={busy} icon="add-circle-outline" /></View>{data.otherPlans.slice(0, 12).map((plan) => <View key={plan.planId} style={s.listRow}><Text style={s.rowTitle}>{plan.title}</Text><Text style={s.rowSub}>{plan.segments.length} segment(s) - {plan.reason} - {plan.active ? 'Active' : 'Inactive'}</Text><SecondaryButton label="Add Another Segment" onPress={() => { setPlanId(plan.planId); setPlanEmployeeId(plan.employeeId); setPlanTitle(plan.title); setPlanReason(plan.reason); setPlanSegmentId(''); }} icon="add-circle-outline" /><SecondaryButton label={plan.active ? 'Deactivate Plan' : 'Activate Plan'} onPress={() => mutateOtherPlan(plan, plan.segments, !plan.active)} icon={plan.active ? 'pause-circle-outline' : 'play-circle-outline'} />{plan.segments.map((segment) => <View key={segment.segmentId} style={s.explain}><Text style={s.rowTitle}>{segment.startDate} to {segment.endDate} - {segment.effectType}</Text><Text style={s.rowSub}>{segment.shift} - {segment.active ? 'Active' : 'Inactive'}{segment.affectedCodes.length ? ` - ${segment.affectedCodes.join(', ')}` : ''}{segment.affectedAreas.length ? ` - ${segment.affectedAreas.join(', ')}` : ''}</Text><View style={s.settingsGrid}><SecondaryButton label="Edit" onPress={() => editPlanSegment(plan, segment)} icon="create-outline" /><SecondaryButton label="Duplicate" onPress={() => mutateOtherPlan(plan, [...plan.segments, { ...segment, segmentId: `${segment.segmentId}_copy_${Date.now()}` }])} icon="copy-outline" /><SecondaryButton label={segment.active ? 'Disable' : 'Enable'} onPress={() => mutateOtherPlan(plan, plan.segments.map((item) => item.segmentId === segment.segmentId ? { ...item, active: !item.active } : item))} icon={segment.active ? 'pause-outline' : 'play-outline'} /><SecondaryButton label="Remove" onPress={() => mutateOtherPlan(plan, plan.segments.length === 1 ? plan.segments.map((item) => ({ ...item, active: false })) : plan.segments.filter((item) => item.segmentId !== segment.segmentId), plan.segments.length === 1 ? false : plan.active)} icon="trash-outline" /></View></View>)}</View>)}<PrimaryButton label="Continue to Restrictions" onPress={() => setStep(6)} /></>; }

    if (step === 6) return <><View style={s.metrics}><Metric label="Active restrictions" value={data.exceptions.length} tone={data.exceptions.length ? 'warn' : 'good'} /><Metric label="Employees affected" value={new Set(data.exceptions.map((item) => item.employeeId).filter(Boolean)).size} /></View><Text style={s.body}>Explicit employee prohibitions take priority over code rules.</Text><View style={s.formSection}><Text style={s.cardTitle}>Add restriction</Text><ChoiceRow values={['employee', 'code'] as const} value={exceptionScope} onChange={setExceptionScope} />{exceptionScope === 'employee' ? <EmployeeSearchPicker employees={data.workforce.included} selected={data.workforce.included.find((item) => item.employeeId === exceptionEmployeeId)} title="Employee" onSelect={(employee) => setExceptionEmployeeId(employee.employeeId)} /> : <><TextInput style={s.input} value={exceptionCatalogSearch} onChangeText={setExceptionCatalogSearch} placeholder="Search code or Unit" /><Text style={s.fieldLabel}>Affected code</Text><View style={s.unitChoices}>{[...new Set(data.catalog.filter((entry) => !exceptionCatalogSearch.trim() || `${entry.dayCode} ${entry.nightCode} ${entry.unit}`.toLowerCase().includes(exceptionCatalogSearch.trim().toLowerCase())).flatMap((entry) => [entry.dayCode, entry.nightCode]).filter(Boolean))].slice(0, 30).map((code) => <TouchableOpacity key={code} style={[s.unitChoice, exceptionCode === code && s.unitChoiceActive]} onPress={() => setExceptionCode((value) => value === code ? '' : code)}><Text style={[s.unitChoiceText, exceptionCode === code && s.unitChoiceTextActive]}>{code}</Text></TouchableOpacity>)}</View><Text style={s.fieldLabel}>Affected Unit</Text><View style={s.unitChoices}>{[...new Set(data.coverageRanges.filter((item) => !exceptionCatalogSearch.trim() || `${item.workforceGroup} ${item.unit}`.toLowerCase().includes(exceptionCatalogSearch.trim().toLowerCase())).map((item) => item.unit))].map((unit) => <TouchableOpacity key={unit} style={[s.unitChoice, exceptionUnit === unit && s.unitChoiceActive]} onPress={() => setExceptionUnit((value) => value === unit ? '' : unit)}><Text style={[s.unitChoiceText, exceptionUnit === unit && s.unitChoiceTextActive]}>{unit}</Text></TouchableOpacity>)}</View><Text style={s.help}>A Prohibit restriction blocks every matching assignment. Select a code, a Unit, or both.</Text></>}<ChoiceRow values={['Day', 'Night', 'Both'] as const} value={exceptionShift} onChange={setExceptionShift} /><DateField label="Effective start" value={exceptionStart} onChange={setExceptionStart} /><DateField label="Effective end" value={exceptionEnd} onChange={setExceptionEnd} /><Text style={s.fieldLabel}>Reason</Text><ChoiceRow values={['Approved restriction', 'Qualification requirement', 'Temporary limitation', 'Operational classification'] as const} value={exceptionReason} onChange={setExceptionReason} /><SecondaryButton label="Save Restriction" onPress={saveException} disabled={busy} icon="shield-checkmark-outline" /></View>{data.exceptions.slice(0, 12).map((item) => <View key={item.exceptionId} style={s.listRow}><Text style={s.rowTitle}>{item.reason}</Text><Text style={s.rowSub}>{item.employeeId ? 'Employee restriction' : `${[...item.codeIds, ...item.areaIds].join(', ') || 'Matching assignment'} restriction`} - {item.shift}</Text></View>)}<PrimaryButton label="Connect Previous Schedule" onPress={() => setStep(7)} /></>;

    if (step === 2) return <><View style={s.metrics}><Metric label="Active 12-hour CC" value={data.workforce.ccCount} tone="good" /><Metric label="Active 12-hour GC" value={data.workforce.gcCount} tone="good" /><Metric label="Needs review" value={data.workforce.needsReview.length} tone={data.workforce.needsReview.length ? 'warn' : 'good'} /><Metric label="Cross Coverage eligible" value={data.workforce.crossCoverageEligibleCount} /><Metric label="Starting in period" value={data.workforce.startingDuringPeriod} /><Metric label="Leaving in period" value={data.workforce.leavingDuringPeriod} /><Metric label="Excluded" value={data.workforce.excluded.length} /></View><Text style={s.body}>Automatic generation includes active 12-hour staff with a valid Home Schedule Area and employment window. Cross Coverage Needs Review remains available at Home but cannot be borrowed until approved.</Text>{Object.entries(data.workforce.exclusionCounts).map(([reason, count]) => <View key={reason} style={s.listRow}><Text style={s.rowTitle}>{reason}</Text><Text style={s.rowSub}>{count} employee(s)</Text></View>)}{data.workforce.needsReview.slice(0, 8).map((item) => <View key={item.employeeId} style={s.listRow}><Text style={s.rowTitle}>{item.employeeName}</Text><Text style={s.rowSub}>{item.reason}</Text></View>)}{data.latestDraft ? <SecondaryButton label="Open Latest Saved Draft" onPress={openSavedDraft} icon="folder-open-outline" /> : null}<SecondaryButton label="Review Scheduling Profiles" onPress={() => navigation.navigate('SchedulingEmployeeProfilesReadiness', { user, startDate, endDate, fullExclusionEmployeeIds: data.workforce.excluded.filter((employee) => employee.reason === 'Full-period Other Plan exclusion').map((employee) => employee.employeeId), historicalWorkbookOnlyCount: data.previousSchedule.unresolvedEmployeeIds.length })} icon="people-outline" /><SecondaryButton label="Open Employee Directory" onPress={() => navigation.navigate('StaffDirectory', { user })} icon="id-card-outline" /><SecondaryButton label="Refresh from Employee Directory" onPress={syncStaff} disabled={busy} icon="refresh-outline" /><PrimaryButton label="Continue to Working Hours" onPress={() => setStep(3)} /></>;

    if (step === 3) return <><Text style={s.fieldLabel}>Cross Coverage</Text><ChoiceRow values={['Disabled', 'Minimum Coverage Only', 'Minimum and Maximum Coverage'] as const} value={data.settings.crossCoverageMode} onChange={(value) => patchSettings('crossCoverageMode', value)} /><Text style={s.help}>Minimum Coverage Only is recommended. Cross Coverage runs after Home Area assignments and never reduces a donor Unit below minimum.</Text><View style={s.settingsGrid}><NumericField label="Weekly hours" value={data.settings.weeklyTargetHours} onChange={(value) => patchSettings('weeklyTargetHours', value)} /><NumericField label="Shift hours" value={data.settings.shiftDurationHours} onChange={(value) => patchSettings('shiftDurationHours', value)} /><NumericField label="Planned work days" value={data.settings.plannedWorkingDays} onChange={(value) => patchSettings('plannedWorkingDays', value)} /><NumericField label="Minimum work block" value={data.settings.workBlockMinimum} onChange={(value) => patchSettings('workBlockMinimum', value)} /><NumericField label="Maximum work block" value={data.settings.workBlockMaximum} onChange={(value) => patchSettings('workBlockMaximum', value)} /><NumericField label="Minimum Off days" value={data.settings.offBlockMinimum} onChange={(value) => patchSettings('offBlockMinimum', value)} /><NumericField label="Schedules before rotation" value={data.settings.periodsBeforeRotation} onChange={(value) => patchSettings('periodsBeforeRotation', value)} /><NumericField label="Night to Day rest" value={data.settings.nightToDayRestDays} onChange={(value) => patchSettings('nightToDayRestDays', value)} /><NumericField label="Day to Night rest" value={data.settings.dayToNightRestDays} onChange={(value) => patchSettings('dayToNightRestDays', value)} /><NumericField label="Weekend goal" value={data.settings.targetWeekendScore} onChange={(value) => patchSettings('targetWeekendScore', value)} /></View><View style={s.explain}><Text style={s.rowTitle}>How this was calculated</Text><Text style={s.rowSub}>Employment-window hours use weekly hours divided by seven calendar days. Planned leave keeps its separate planned-working-days rule.</Text></View>{isOwner && validateCodeCatalog(data.catalog).length ? <SecondaryButton label="Open Scheduling Settings" onPress={() => navigation.navigate('SchedulingMasterData', { user })} icon="settings-outline" /> : null}<PrimaryButton label="Save and Set Coverage" onPress={() => persistInputs(4)} loading={busy} /></>;





    if (step === 8) { const totalTarget = data.capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0); const minimum = data.requirements.reduce((sum, item) => sum + item.minimum, 0); const maximum = data.requirements.reduce((sum, item) => sum + item.maximum, 0); return <><View style={[s.readiness, blockers.length ? s.readinessBad : warnings.length ? s.readinessWarn : s.readinessGood]}><Text style={s.readinessTitle}>{blockers.length ? 'Needs Fixes' : warnings.length ? 'Can Build with Warnings' : 'Ready to Build'}</Text><Text style={s.readinessText}>{startDate} to {endDate}</Text></View><View style={s.metrics}><Metric label="CC staff" value={data.workforce.ccCount} /><Metric label="GC staff" value={data.workforce.gcCount} /><Metric label="Target shifts" value={totalTarget} /><Metric label="Minimum needed" value={minimum} tone={totalTarget < minimum ? 'bad' : 'good'} /><Metric label="Maximum desired" value={maximum} /><Metric label="Restrictions" value={data.exceptions.length} /><Metric label="Leave bookings" value={data.bookings.length} /><Metric label="Expected shortage" value={Math.max(0, minimum - totalTarget)} tone={minimum > totalTarget ? 'warn' : 'good'} /></View><Text style={s.sectionLabel}>Must Fix</Text><Issues items={blockers} onOpenStep={setStep} /><Text style={s.sectionLabel}>Review Recommended</Text><Issues items={warnings} onOpenStep={setStep} />{describeLatestDraft(data) ? <View style={s.explain}><Text style={s.rowTitle}>Saved draft</Text><Text style={s.rowSub}>{describeLatestDraft(data)}</Text></View> : null}<PrimaryButton label={blockers.length ? `Fix ${blockers.length} Issue${blockers.length === 1 ? '' : 's'}` : 'Continue to Generate'} onPress={() => blockers.length && blockers[0].step ? setStep(blockers[0].step) : setStep(9)} /></>; }

    if (step === 9) return renderGenerationStep();

    if (step === 10 && draft) return renderReviewStep();

    if (step === 11) return <><View style={s.readiness}><Text style={s.readinessTitle}>{schedulingStatusLabel(workflowStatus)}</Text><Text style={s.readinessText}>Revision {revisionNumber} - {startDate} to {endDate}</Text></View><View style={s.metrics}><Metric label="Assignments" value={report?.assignmentsGenerated || 0} /><Metric label="Minimum gaps" value={report?.coverage.filter((item) => item.minimumShortage > 0).length || 0} tone={report?.coverage.some((item) => item.minimumShortage > 0) ? 'warn' : 'good'} /><Metric label="CC employees" value={report?.workforce.cc || 0} /><Metric label="GC employees" value={report?.workforce.gc || 0} /><Metric label="Exact hours" value={numberText(report?.capacity.exactHours || 0)} /><Metric label="Rounding balance" value={numberText(report?.capacity.roundingBalanceHours || 0)} /></View><Text style={s.sectionLabel}>Must Fix</Text><Issues items={(report?.issues || []).filter((item) => item.severity === 'blocker')} onOpenStep={setStep} /><Text style={s.sectionLabel}>Review Recommended</Text><Issues items={(report?.issues || []).filter((item) => item.severity === 'warning').slice(0, 20)} onOpenStep={setStep} />{workflowStatus === 'draft' ? <PrimaryButton label="Send to Owner for Review" onPress={submitForReview} disabled={!savedDraftId || Boolean(report?.issues.some((item) => item.severity === 'blocker'))} loading={busy} icon="send-outline" /> : null}{workflowStatus === 'changesRequested' ? <><View style={s.waiting}><Ionicons name="create-outline" size={26} color={colors.amber} /><Text style={s.cardTitle}>Owner requested changes</Text><Text style={s.body}>Return to Review & Adjust, make the requested changes, save a new revision, and send it again.</Text></View><PrimaryButton label="Return to Review & Adjust" onPress={() => setStep(10)} /></> : null}{workflowStatus === 'awaitingOwnerReview' && !isOwner ? <View style={s.waiting}><Ionicons name="time-outline" size={26} color={colors.amber} /><Text style={s.cardTitle}>Waiting for Owner review</Text><Text style={s.body}>The submitted revision is read-only until the Owner approves it or requests changes.</Text></View> : null}{workflowStatus === 'awaitingOwnerReview' && isOwner ? <><PrimaryButton label="Approve Schedule" onPress={approve} disabled={Boolean(report?.issues.some((item) => item.severity === 'blocker'))} loading={busy} icon="checkmark-circle-outline" /><View style={s.formSection}><Text style={s.cardTitle}>Request Changes</Text><ChoiceRow values={['coverage', 'assignments', 'weekends', 'hours', 'leavePlans', 'restrictions', 'previousContext', 'manualOverrides', 'other'] as const} value={changeCategory} onChange={setChangeCategory} />{changeCategory === 'other' ? <TextInput style={s.input} value={changeNote} onChangeText={setChangeNote} placeholder="Short explanation" /> : null}<SecondaryButton label="Send Change Request" onPress={requestChanges} disabled={changeCategory === 'other' && !changeNote.trim()} icon="return-down-back-outline" /></View></> : null}{['approvedNotPublished', 'published'].includes(workflowStatus) && isOwner ? <><View style={s.formSection}><Text style={s.cardTitle}>Export approved revision</Text><ChoiceRow values={['schedule', 'summary', 'full'] as const} value={exportScope} onChange={setExportScope} /><View style={s.settingsGrid}><SecondaryButton label="Export Excel" onPress={() => exportSchedule('excel')} icon="document-outline" /><SecondaryButton label="Export PDF" onPress={() => exportSchedule('pdf')} icon="print-outline" /></View></View>{workflowStatus === 'approvedNotPublished' ? <><Text style={s.body}>Publish Later keeps this schedule approved and invisible to employee calendars.</Text><Text style={s.fieldLabel}>Type ISSUE SCHEDULE to publish</Text><TextInput style={s.input} value={publishText} onChangeText={setPublishText} placeholder="ISSUE SCHEDULE" /><TouchableOpacity style={s.checkRow} onPress={() => setReplaceOverlappingActivePeriods((value) => !value)}><Ionicons name={replaceOverlappingActivePeriods ? 'checkbox' : 'square-outline'} size={22} color={colors.coral} /><Text style={s.rowTitle}>Replace any overlapping active schedule after validation</Text></TouchableOpacity><PrimaryButton label="Publish to Employees Now" onPress={publish} disabled={publishText !== 'ISSUE SCHEDULE'} loading={busy} icon="cloud-upload-outline" /><SecondaryButton label="Publish Later" onPress={() => Alert.alert('Publish later', 'The approved schedule remains unchanged and is not visible to employees.')} icon="time-outline" /></> : <Text style={s.goodText}>Employees can view their own assignments in Schedule Calendar.</Text>}<View style={s.rollbackBox}><Text style={s.cardTitle}>Restore previous published version</Text><TextInput style={s.input} value={rollbackText} onChangeText={setRollbackText} placeholder="ROLLBACK SCHEDULE" /><SecondaryButton label="Rollback Schedule" onPress={rollback} disabled={rollbackText !== 'ROLLBACK SCHEDULE' || busy} icon="return-up-back-outline" /></View></> : null}</>;


    return <><View style={s.metrics}><Metric label="Assignments" value={report?.assignmentsGenerated || 0} /><Metric label="Coverage gaps" value={report?.coverage.filter((item) => item.minimumShortage > 0).length || 0} tone={report?.coverage.some((item) => item.minimumShortage > 0) ? 'warn' : 'good'} /><Metric label="Manual changes" value={draft?.manualEdits.length || 0} /><Metric label="Rule blockers" value={report?.issues.filter((item) => item.severity === 'blocker').length || 0} tone={report?.issues.some((item) => item.severity === 'blocker') ? 'bad' : 'good'} /></View>{!savedDraftId ? <PrimaryButton label="Save Draft for Approval" onPress={saveDraft} loading={busy} disabled={!draft} /> : <Text style={s.goodText}>Draft saved and ready for approval.</Text>}{!isOwner ? <View style={s.waiting}><Ionicons name="time-outline" size={26} color={colors.amber} /><Text style={s.cardTitle}>Waiting for Owner approval</Text><Text style={s.body}>The schedule is ready, but only an Owner can approve and publish it.</Text></View> : <><Text style={s.fieldLabel}>Final approval confirmation</Text><TextInput style={s.input} value={publishText} onChangeText={setPublishText} placeholder="Type ISSUE SCHEDULE" /><PrimaryButton label="Approve and Publish" onPress={publish} disabled={!savedDraftId || publishText !== 'ISSUE SCHEDULE' || Boolean(report?.issues.some((item) => item.severity === 'blocker'))} loading={busy} icon="cloud-upload-outline" /><View style={s.rollbackBox}><Text style={s.cardTitle}>Restore previous published version</Text><Text style={s.body}>Use only when the current published version must be replaced by its predecessor.</Text><TextInput style={s.input} value={rollbackText} onChangeText={setRollbackText} placeholder="Type ROLLBACK SCHEDULE" /><SecondaryButton label="Rollback Schedule" onPress={rollback} disabled={rollbackText !== 'ROLLBACK SCHEDULE' || busy} icon="return-up-back-outline" /></View></>}</>;
  };

  return <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
    <View style={s.screen}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={[s.content, { paddingBottom: Math.max(insets.bottom + 150, 170) }]} showsVerticalScrollIndicator={false}>
        <AppHeader title="Schedule Builder" subtitle={`Step ${step} of ${STEPS.length}`} user={user} />
        <View style={s.progressTrack}><View style={[s.progressFill, { width: `${(step / STEPS.length) * 100}%` }]} /></View>
        <PremiumCard style={s.stepCard}>
          <View style={s.stepTop}><View style={s.stepNumber}><Text style={s.stepNumberText}>{step}</Text></View><View style={s.stepCopy}><Text style={s.stepTitle}>{STEPS[step - 1][0]}</Text><Text style={s.stepText}>{STEPS[step - 1][1]}</Text></View></View>
          {renderStep()}
          {step >= 10 ? <CrossCoverageMetrics report={report} /> : null}
        </PremiumCard>
      </ScrollView>
      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}><TouchableOpacity style={[s.footerBack, step === 1 && s.disabled]} disabled={step === 1 || busy} onPress={() => setStep((value) => Math.max(1, value - 1))}><Ionicons name="arrow-back" size={20} color={colors.navy} /><Text style={s.footerBackText}>Back</Text></TouchableOpacity><Text style={s.footerSaved}>{savedDraftId ? 'Draft saved' : data ? 'Inputs loaded' : 'Not started'}</Text></View>

      <Modal visible={Boolean(selectedAssignment)} animationType="slide" transparent onRequestClose={() => setSelectedAssignment(null)}>
        <View style={s.modalBackdrop}>
          <SafeAreaView style={s.modalSafeArea} edges={['bottom']}>
            <View style={s.modalSheet}>
              <View style={s.modalHandle} />
              <View style={s.modalHeader}><Text style={s.cardTitle}>Adjust assignment</Text><TouchableOpacity onPress={() => setSelectedAssignment(null)}><Ionicons name="close" size={24} color={colors.navy} /></TouchableOpacity></View>
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {selectedAssignment && data ? <>
                  <Text style={s.rowSub}>{selectedAssignment.date} - {selectedAssignment.shift} - {selectedAssignment.unit} - {selectedAssignment.code}</Text>
                  <EmployeeSearchPicker employees={data.workforce.included} selected={data.workforce.included.find((item) => item.employeeId === editEmployeeId)} title="Employee" onSelect={(employee) => setEditEmployeeId(employee.employeeId)} />
                  <Text style={s.fieldLabel}>Unit</Text>
                  <View style={s.unitChoices}>{data.coverageRanges.filter((item) => item.workforceGroup === selectedAssignment.workforceGroup).map((item) => <TouchableOpacity key={item.coverageId} style={[s.unitChoice, editUnit === item.unit && s.unitChoiceActive]} onPress={() => { setEditUnit(item.unit); const code = data.catalog.find((entry) => entry.workforceGroup === selectedAssignment.workforceGroup && entry.unit === item.unit); if (code) setEditCode(selectedAssignment.shift === 'Day' ? code.dayCode : code.nightCode); }}><Text style={[s.unitChoiceText, editUnit === item.unit && s.unitChoiceTextActive]}>{item.unit}</Text></TouchableOpacity>)}</View>
                  <Text style={s.fieldLabel}>Override reason, only when a rule is broken</Text>
                  <ChoiceRow values={['Operational coverage need', 'Employee request', 'Approved exception', 'Training or assignment', 'Supervisor decision'] as const} value={editReason} onChange={setEditReason} />
                  <TouchableOpacity style={s.checkRow} onPress={() => setEditLocked((value) => !value)}><Ionicons name={editLocked ? 'checkbox' : 'square-outline'} size={22} color={colors.coral} /><Text style={s.rowTitle}>Keep this change during regeneration</Text></TouchableOpacity>
                  <PrimaryButton label="Apply and Recheck" onPress={applyEdit} />
                  <SecondaryButton label="Cancel" onPress={() => setSelectedAssignment(null)} icon="close-outline" />
                </> : null}
              </ScrollView>
            </View>
          </SafeAreaView>
        </View>
      </Modal>

      <Modal visible={Boolean(unfilledRequirementId)} animationType="slide" transparent onRequestClose={() => setUnfilledRequirementId('')}>
        <View style={s.modalBackdrop}>
          <SafeAreaView style={s.modalSafeArea} edges={['bottom']}>
            <View style={s.modalSheet}>
              <View style={s.modalHandle} />
              <View style={s.modalHeader}><Text style={s.cardTitle}>Fill coverage gap</Text><TouchableOpacity onPress={() => setUnfilledRequirementId('')}><Ionicons name="close" size={24} color={colors.navy} /></TouchableOpacity></View>
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <EmployeeSearchPicker employees={unfilledCandidates.filter((item) => item.eligible)} selected={unfilledCandidates.find((item) => item.employeeId === unfilledEmployeeId)} title="Employee" placeholder="Search available employees by name" onSelect={(employee) => setUnfilledEmployeeId(employee.employeeId)} />
                {unfilledEmployeeId ? <Text style={s.rowSub}>{unfilledCandidates.find((item) => item.employeeId === unfilledEmployeeId)?.status}: {unfilledCandidates.find((item) => item.employeeId === unfilledEmployeeId)?.explanation}</Text> : null}
                <Text style={s.fieldLabel}>Override reason, only when required</Text>
                <ChoiceRow values={['Operational coverage need', 'Employee request', 'Approved exception', 'Training or assignment', 'Supervisor decision'] as const} value={unfilledReason} onChange={setUnfilledReason} />
                <TouchableOpacity style={s.checkRow} onPress={() => setUnfilledLocked((value) => !value)}><Ionicons name={unfilledLocked ? 'checkbox' : 'square-outline'} size={22} color={colors.coral} /><Text style={s.rowTitle}>Lock this manual assignment</Text></TouchableOpacity>
                <PrimaryButton label="Add Employee" onPress={placeUnfilledEmployee} disabled={!unfilledEmployeeId} />
                <SecondaryButton label="Cancel" onPress={() => setUnfilledRequirementId('')} icon="close-outline" />
              </ScrollView>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  screen: { flex: 1 }, content: { paddingHorizontal: 16, paddingTop: 12 }, center: { flex: 1, justifyContent: 'center', padding: 18 }, blockedCard: { padding: 22, alignItems: 'center', gap: 12 },
  progressTrack: { height: 5, backgroundColor: colors.lightBorder, marginVertical: 12, overflow: 'hidden' }, progressFill: { height: 5, backgroundColor: colors.coral },
  stepCard: { padding: 16, borderRadius: 8 }, stepTop: { flexDirection: 'row', gap: 12, marginBottom: 18 }, stepNumber: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, stepNumberText: { color: '#fff', fontSize: 16, fontWeight: '900' }, stepCopy: { flex: 1 }, stepTitle: { color: colors.navy, fontSize: 21, fontWeight: '900' }, stepText: { color: colors.mutedText, fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 3 },
  cardTitle: { color: colors.navy, fontSize: 16, fontWeight: '900' }, body: { color: colors.mutedText, fontSize: 13, lineHeight: 19, fontWeight: '700', marginBottom: 10 }, help: { color: colors.mutedText, fontSize: 12, lineHeight: 18, fontWeight: '700', marginBottom: 12 }, fieldLabel: { color: colors.navy, fontSize: 12, fontWeight: '900', marginBottom: 5 }, input: { minHeight: 48, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 13, color: colors.navy, fontWeight: '800', marginBottom: 12 }, multiline: { minHeight: 82, paddingTop: 12, textAlignVertical: 'top' },
  primaryButton: { minHeight: 50, borderRadius: 8, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, marginTop: 10 }, primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '900' }, secondaryButton: { minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, marginTop: 10 }, secondaryButtonText: { color: colors.navy, fontSize: 14, fontWeight: '900' }, disabled: { opacity: 0.45 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }, metric: { flexBasis: '47%', minWidth: 120, minHeight: 76, flexGrow: 1, backgroundColor: colors.cream2, borderRadius: 8, padding: 11 }, metricValue: { fontSize: 21, fontWeight: '900' }, metricLabel: { color: colors.mutedText, fontSize: 11, fontWeight: '800', marginTop: 3 },
  listRow: { paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.lightBorder }, rowTitle: { color: colors.navy, fontSize: 13, fontWeight: '900' }, rowSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 3 }, goodText: { color: colors.sage, fontSize: 13, fontWeight: '900', marginVertical: 8 }, badText: { color: colors.red, fontSize: 12, fontWeight: '800', marginVertical: 3 },
  settingsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, numericField: { width: '47%', flexGrow: 1 }, numberInput: { minHeight: 46, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 12, color: colors.navy, fontWeight: '900', marginBottom: 8 }, stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, backgroundColor: '#fff', marginBottom: 8, overflow: 'hidden' }, stepperButton: { width: 42, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 }, stepperInput: { flex: 1, minHeight: 44, textAlign: 'center', color: colors.navy, fontWeight: '900' }, dateField: { marginBottom: 10 }, dateButton: { minHeight: 48, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13 }, dateButtonText: { color: colors.navy, fontWeight: '900' }, explain: { backgroundColor: colors.cream2, borderRadius: 8, padding: 12, marginVertical: 10 }, coverageRow: { borderBottomWidth: 1, borderBottomColor: colors.lightBorder, paddingVertical: 13 },
  formSection: { borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, padding: 13, marginVertical: 14, backgroundColor: colors.cream2 }, choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }, choice: { minHeight: 40, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', flexGrow: 1 }, choiceActive: { backgroundColor: colors.navy, borderColor: colors.navy }, choiceText: { color: colors.navy, fontSize: 11, fontWeight: '900', textAlign: 'center' }, choiceTextActive: { color: '#fff' }, unitChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }, unitChoice: { borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: '#fff' }, unitChoiceActive: { backgroundColor: colors.coral, borderColor: colors.coral }, unitChoiceText: { color: colors.navy, fontSize: 11, fontWeight: '800' }, unitChoiceTextActive: { color: '#fff' }, flexInput: { flex: 1, minWidth: 125 },
  issueList: { gap: 8, marginVertical: 8 }, issue: { borderLeftWidth: 4, borderRadius: 6, padding: 11 }, issueBad: { borderLeftColor: colors.red, backgroundColor: colors.redSoft }, issueWarn: { borderLeftColor: colors.amber, backgroundColor: colors.cream2 }, issueInfo: { borderLeftColor: colors.blue, backgroundColor: colors.blueSoft }, issueTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 }, issueTitle: { flex: 1, color: colors.navy, fontSize: 13, fontWeight: '900' }, issueText: { color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 5 }, issueAction: { color: colors.coral, fontSize: 12, fontWeight: '900', marginTop: 7 }, sectionLabel: { color: colors.navy, fontSize: 15, fontWeight: '900', marginTop: 12 },
  issueGroupList: { gap: 9, marginVertical: 8 }, issueGroupCard: { borderLeftWidth: 4, borderRadius: 8, padding: 12 }, issueGroupHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, issueCountBubble: { minWidth: 28, height: 28, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 }, issueCountText: { color: '#fff', fontSize: 12, fontWeight: '900' },
  reviewHero: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 8, padding: 13, marginBottom: 12 }, operationalWarning: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, backgroundColor: colors.amberSoft, borderRadius: 8, padding: 12, marginBottom: 12 }, warningText: { color: colors.amber, fontSize: 12, lineHeight: 17, fontWeight: '800', marginTop: 5 }, quickActions: { marginTop: 4 },
  reviewTabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }, reviewTab: { minHeight: 40, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', flexGrow: 1, minWidth: '30%' }, reviewTabActive: { backgroundColor: colors.navy, borderColor: colors.navy }, reviewTabText: { color: colors.navy, fontSize: 11, fontWeight: '900' }, reviewTabTextActive: { color: '#fff' },
  reviewGroupList: { gap: 9 }, reviewGroupCard: { borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, backgroundColor: '#fff', overflow: 'hidden' }, reviewGroupHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 9 }, expandedSection: { borderTopWidth: 1, borderTopColor: colors.lightBorder, paddingHorizontal: 10, paddingBottom: 8, backgroundColor: colors.cream2 }, compactAssignment: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.lightBorder }, compactCoverage: { minHeight: 58, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.lightBorder }, warningBadge: { borderRadius: 12, backgroundColor: colors.amberSoft, paddingHorizontal: 8, paddingVertical: 4 }, warningBadgeText: { color: colors.amber, fontSize: 10, fontWeight: '900' }, issueBadge: { borderRadius: 12, backgroundColor: colors.redSoft, paddingHorizontal: 8, paddingVertical: 4 }, issueBadgeText: { color: colors.red, fontSize: 10, fontWeight: '900' }, filterBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }, inlineBack: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, marginBottom: 8 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(3, 25, 49, 0.45)' }, modalSafeArea: { maxHeight: '88%' }, modalSheet: { maxHeight: '88%', backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 }, modalHandle: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.lightBorder, alignSelf: 'center', marginBottom: 10 }, modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sourceBox: { padding: 14, backgroundColor: colors.cream2, borderRadius: 8, marginBottom: 8 }, overlapWarning: { marginTop: 12, padding: 10, borderRadius: 8, backgroundColor: colors.amberSoft, flexDirection: 'row', gap: 8, alignItems: 'flex-start' }, readiness: { padding: 16, borderRadius: 8, marginBottom: 12 }, readinessBad: { backgroundColor: colors.redSoft }, readinessWarn: { backgroundColor: colors.cream2 }, readinessGood: { backgroundColor: colors.sageSoft }, readinessTitle: { color: colors.navy, fontSize: 22, fontWeight: '900' }, readinessText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 }, generationBox: { alignItems: 'center', gap: 9, paddingVertical: 18 },
  segmented: { flexDirection: 'row', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 8, overflow: 'hidden', marginBottom: 12 }, segment: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, backgroundColor: '#fff' }, segmentActive: { backgroundColor: colors.navy }, segmentText: { color: colors.navy, fontSize: 11, fontWeight: '900', textAlign: 'center' }, segmentTextActive: { color: '#fff' }, editBox: { borderWidth: 1, borderColor: colors.coral, borderRadius: 8, padding: 13, marginTop: 14 }, checkRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  waiting: { alignItems: 'center', padding: 18, backgroundColor: colors.cream2, borderRadius: 8, gap: 8, marginTop: 12 }, rollbackBox: { borderTopWidth: 1, borderTopColor: colors.lightBorder, marginTop: 22, paddingTop: 16 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: 62, borderTopWidth: 1, borderTopColor: colors.lightBorder, backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, footerBack: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 }, footerBackText: { color: colors.navy, fontWeight: '900' }, footerSaved: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
});
