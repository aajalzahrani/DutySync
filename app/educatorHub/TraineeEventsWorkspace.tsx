import { useAppearanceColor } from '../appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useEffect, useRef, useState } from 'react';
import { TextInput } from '../components/AppearanceTextInput';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import AdaptiveGrid from '../components/AdaptiveGrid';
import DutySyncDateRangeCalendar from '../components/DutySyncDateRangeCalendar';
import { EmptyBox, PremiumCard, useDutySyncUI } from '../DutySyncUI';
import { EVENT_TYPE_OPTIONS, iconForEventType } from '../events/eventTypes';
import Ionicons from '../icons/DutySyncIonicons';
import { keyboardAwareScrollProps } from '../layout/keyboardAwareScroll';
import { colors } from '../theme';
import { useAppSession } from '../session/AppSessionContext';
import { isViewAsEmployeePreview } from '../viewAs/viewAsRuntime';
import {
  cancelTraineeEvent,
  loadEducatorHubTrainee,
  loadTraineeEventFormContext,
  loadTraineeEventOverviewReport,
  loadTraineeEvents,
  saveTraineeEvent,
  searchEducatorHubOrientees,
} from './educatorHubService';
import { exportTraineeEventOverviewWorkbook } from './traineeEventsReport';
import type {
  OrienteeHubRecord,
  TraineeEventFormContext,
  TraineeEventItem,
  TraineeEventOverviewReport,
  TraineeEventOverviewRow,
  TraineeEventReportPeriod,
} from './educatorHubTypes';

const TRAINEE_EVENT_KEYS = ['sick_leave', 'emergency_leave', 'death_leave', 'absence', 'code_change', 'early_leave', 'late_coming'] as const;
const TRAINEE_EVENT_KEY_SET = new Set<string>(TRAINEE_EVENT_KEYS);
const EVENT_TYPE_META = EVENT_TYPE_OPTIONS.map((item) => ({ ...item, key: String(item.key) })).filter((item) => TRAINEE_EVENT_KEY_SET.has(item.key));
const REPORT_EVENT_META = [
  { key: 'sick_leave', label: 'Sick Leave', shortLabel: 'Sick', tone: '#B54539', bg: '#FFF0EE' },
  { key: 'emergency_leave', label: 'Emergency Leave', shortLabel: 'Emergency', tone: '#C85F4A', bg: '#FFF3EE' },
  { key: 'death_leave', label: 'Death Leave', shortLabel: 'Death', tone: '#596375', bg: '#F1F3F6' },
  { key: 'absence', label: 'Absence', shortLabel: 'Absence', tone: '#9B6A22', bg: '#FFF7E7' },
  { key: 'code_change', label: 'Code Change', shortLabel: 'Code', tone: '#6651C7', bg: '#EEEAFE' },
  { key: 'early_leave', label: 'Early Leave', shortLabel: 'Early', tone: '#3D6FA8', bg: '#EAF4FC' },
  { key: 'late_coming', label: 'Late Coming', shortLabel: 'Late', tone: '#2B7655', bg: '#EAF6EE' },
] as const;
const DEFAULT_EVENT_TYPE = 'sick_leave';
const MAX_PERIODS = 8;

function dateToIso(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isoToDate(value: string) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

function addDays(value: string, offset: number) {
  const date = isoToDate(value);
  date.setDate(date.getDate() + offset);
  return dateToIso(date);
}

function rangeDays(startDate: string, endDate: string) {
  const start = isoToDate(startDate);
  const end = isoToDate(endDate);
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
}

function monthRange() {
  const now = new Date();
  return {
    startDate: dateToIso(new Date(now.getFullYear(), now.getMonth(), 1, 12)),
    endDate: dateToIso(new Date(now.getFullYear(), now.getMonth() + 1, 0, 12)),
  };
}

function trailingDaysRange(days: number) {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - Math.max(0, days - 1));
  return { startDate: dateToIso(start), endDate: dateToIso(end) };
}

function yearRange() {
  const now = new Date();
  return {
    startDate: dateToIso(new Date(now.getFullYear(), 0, 1, 12)),
    endDate: dateToIso(new Date(now.getFullYear(), 11, 31, 12)),
  };
}

function trainingMonthsLabel(row: TraineeEventOverviewRow) {
  if (!row.trainee.startDate) return 'Start date unavailable';
  if (row.trainingMonths <= 0) return '<1 month';
  return `${row.trainingMonths} ${row.trainingMonths === 1 ? 'month' : 'months'}`;
}

function formatDate(value: string) {
  const date = isoToDate(value);
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function eventTone(item: Pick<TraineeEventItem, 'impactKind' | 'status'>) {
  if (item.status === 'cancelled') return { bg: '#F0EEEA', fg: '#7B7E85' };
  if (item.impactKind === 'unavailable') return { bg: '#FFF0EE', fg: '#B54539' };
  if (item.impactKind === 'code_change') return { bg: '#EEEAFE', fg: '#6651C7' };
  if (item.impactKind === 'support') return { bg: '#EAF6EE', fg: '#2B7655' };
  return { bg: '#EAF4FC', fg: '#3D6FA8' };
}

function eventSubtitle(item: TraineeEventItem) {
  const range = item.startDate === item.endDate ? formatDate(item.startDate) : `${formatDate(item.startDate)} → ${formatDate(item.endDate)}`;
  const schedule = item.impactKind === 'code_change' && item.newShiftCode
    ? `${item.originalShiftCode || 'Schedule'} ${String(item.shift || '').toLowerCase() === 'night' ? 'Night' : 'Day'} → ${item.newShiftCode} ${String(item.newShift || item.shift || '').toLowerCase() === 'night' ? 'Night' : 'Day'}`
    : item.eventType === 'late_coming' ? `${item.lateMinutes ?? Math.round(item.hours * 60)} min` : item.hours > 0 ? `${item.hours}h` : `${item.durationDays} ${item.durationDays === 1 ? 'day' : 'days'}`;
  return `${range} · ${schedule}`;
}

function Metric({ value, label, tone = colors.navy }: { value: string | number; label: string; tone?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEvents);
  const s = appearance.styles;
  return (
    <View style={s.metric}>
      <Text style={[s.metricValue, { color: tone }]}>{value}</Text>
      <Text style={s.metricLabel}>{label}</Text>
    </View>
  );
}

function Stepper({ label, value, suffix, onMinus, onPlus, disabled }: { label: string; value: string | number; suffix?: string; onMinus: () => void; onPlus: () => void; disabled?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEvents);
  const s = appearance.styles;
  return (
    <View style={s.stepperShell}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={s.stepper}>
        <TouchableOpacity style={[s.stepperButton, disabled && s.disabled]} onPress={onMinus} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Decrease ${label}`}>
          <Ionicons name="remove" size={19} color={appearanceColor(colors.navy, 'text')} />
        </TouchableOpacity>
        <View style={s.stepperValueWrap}>
          <Text style={s.stepperValue}>{value}</Text>
          {!!suffix && <Text style={s.stepperSuffix}>{suffix}</Text>}
        </View>
        <TouchableOpacity style={[s.stepperButton, disabled && s.disabled]} onPress={onPlus} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Increase ${label}`}>
          <Ionicons name="add" size={19} color={appearanceColor(colors.navy, 'text')} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function OverviewTypeBar({ item, value, maximum }: { item: (typeof REPORT_EVENT_META)[number]; value: number; maximum: number }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEvents);
  const s = appearance.styles;
  const width = maximum > 0 ? Math.max(value > 0 ? 7 : 0, Math.round((value / maximum) * 100)) : 0;
  return (
    <View style={s.breakdownRow}>
      <View style={[s.breakdownIcon, { backgroundColor: appearance.color(item.bg, 'elevated') }]}><Ionicons name={iconForEventType(item.key) as any} size={15} color={appearance.color(item.tone, item.key === 'sick_leave' ? 'danger' : item.key === 'emergency_leave' ? 'accent' : item.key === 'death_leave' ? 'secondary' : item.key === 'absence' ? 'warning' : item.key === 'code_change' ? 'violet' : item.key === 'early_leave' ? 'info' : 'success')} /></View>
      <Text style={s.breakdownLabel} numberOfLines={1}>{item.label}</Text>
      <View style={s.breakdownTrack}><View style={[s.breakdownFill, { width: `${width}%` as any, backgroundColor: item.tone }]} /></View>
      <Text style={[s.breakdownValue, { color: appearance.color(item.tone, item.key === 'sick_leave' ? 'danger' : item.key === 'emergency_leave' ? 'accent' : item.key === 'death_leave' ? 'secondary' : item.key === 'absence' ? 'warning' : item.key === 'code_change' ? 'violet' : item.key === 'early_leave' ? 'info' : 'success') }]}>{value}</Text>
    </View>
  );
}

function TraineeOverviewCard({ row, width, onPress }: { row: TraineeEventOverviewRow; width: number; onPress: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEvents);
  const s = appearance.styles;
  const compact = width < 430;
  const columns = width >= 900 ? 7 : width >= 640 ? 4 : 2;
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Open ${row.trainee.displayName} Orientee Events`}>
      <PremiumCard style={s.overviewTraineeCard}>
        <View style={s.overviewTraineeHead}>
          <View style={s.overviewAvatar}><Text style={s.overviewAvatarText}>{(row.trainee.displayName || row.trainee.orienteeId || 'T').slice(0, 2).toUpperCase()}</Text></View>
          <View style={s.overviewTraineeCopy}>
            <Text style={[s.overviewTraineeName, compact && s.overviewTraineeNameCompact]} numberOfLines={1}>{row.trainee.displayName || 'Orientee'}</Text>
            <Text style={s.overviewTraineeMeta} numberOfLines={1}>{[row.trainee.orienteeId, row.trainee.level].filter(Boolean).join(' · ')}</Text>
          </View>
          <View style={s.trainingAgePill}><Text style={s.trainingAgeValue}>{trainingMonthsLabel(row)}</Text><Text style={s.trainingAgeLabel}>in training</Text></View>
          <View style={s.totalPill}><Text style={s.totalPillValue}>{row.eventCount}</Text><Text style={s.totalPillLabel}>events</Text><Text style={s.totalPillLabel}>{row.lateMinutes ?? 0} min late</Text></View>
          <Ionicons name="chevron-forward" size={17} color={appearanceColor(colors.mutedText, 'secondary')} />
        </View>
        <AdaptiveGrid minItemWidth={compact ? 118 : 102} maxColumns={columns} gap={7} style={s.overviewEventGrid}>
          {REPORT_EVENT_META.map((item) => {
            const value = Number(row.typeTotals?.[item.key] || 0);
            return (
              <View key={item.key} style={[s.overviewEventMetric, { backgroundColor: appearance.color(item.bg, 'elevated') }]}>
                <View style={s.overviewEventMetricTop}><Ionicons name={iconForEventType(item.key) as any} size={14} color={appearance.color(item.tone, item.key === 'sick_leave' ? 'danger' : item.key === 'emergency_leave' ? 'accent' : item.key === 'death_leave' ? 'secondary' : item.key === 'absence' ? 'warning' : item.key === 'code_change' ? 'violet' : item.key === 'early_leave' ? 'info' : 'success')} /><Text style={[s.overviewEventMetricValue, { color: appearance.color(item.tone, item.key === 'sick_leave' ? 'danger' : item.key === 'emergency_leave' ? 'accent' : item.key === 'death_leave' ? 'secondary' : item.key === 'absence' ? 'warning' : item.key === 'code_change' ? 'violet' : item.key === 'early_leave' ? 'info' : 'success') }]}>{value}</Text></View>
                <Text style={s.overviewEventMetricLabel} numberOfLines={1}>{item.shortLabel}</Text>
              </View>
            );
          })}
        </AdaptiveGrid>
      </PremiumCard>
    </TouchableOpacity>
  );
}

function EventCard({ item, onEdit, readOnly }: { item: TraineeEventItem; onEdit: () => void; readOnly: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEvents);
  const s = appearance.styles;
  const tone = eventTone(item);
  return (
    <PremiumCard style={s.eventCard}>
      <View style={s.eventTop}>
        <View style={[s.eventIcon, { backgroundColor: tone.bg }]}><Ionicons name={iconForEventType(item.eventType) as any} size={20} color={tone.fg} /></View>
        <View style={s.eventCopy}>
          <View style={s.eventTitleRow}>
            <Text style={s.eventTitle}>{item.eventTypeLabel}</Text>
            <View style={[s.eventStatus, { backgroundColor: tone.bg }]}><Text style={[s.eventStatusText, { color: tone.fg }]}>{item.status === 'cancelled' ? 'CANCELLED' : 'ACTIVE'}</Text></View>
          </View>
          <Text style={s.eventMeta}>{eventSubtitle(item)}</Text>
        </View>
      </View>
      {!!item.reason && <Text style={s.eventReason} numberOfLines={2}>{item.reason}</Text>}
      {!readOnly && item.status !== 'cancelled' && (
        <View style={s.eventFooter}>
          <TouchableOpacity onPress={onEdit} style={s.smallAction} accessibilityRole="button"><Ionicons name="create-outline" size={15} color={appearanceColor(colors.navy, 'text')} /><Text style={s.smallActionText}>Manage</Text></TouchableOpacity>
        </View>
      )}
    </PremiumCard>
  );
}

export default function TraineeEventsWorkspace({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.traineeEvents);
  const s = appearance.styles;
  const ui = useDutySyncUI();
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const readOnly = session.isViewAsActive && isViewAsEmployeePreview();
  const blocked = (session.isViewAsActive && !readOnly) || (session as any).isShowcaseActive === true;
  const initialDirectoryId = String(route?.params?.directoryId || route?.params?.trainee?.directoryId || '').trim();
  const { width } = useWindowDimensions();
  const compactLayout = width < 430;
  const wideLayout = width >= 768;
  const today = dateToIso(new Date());
  const [mode, setMode] = useState<'manage' | 'report'>('manage');
  const [queryText, setQueryText] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<OrienteeHubRecord[]>([]);
  const [selected, setSelected] = useState<OrienteeHubRecord | null>((route?.params?.trainee as OrienteeHubRecord) || null);
  const [loadingSelected, setLoadingSelected] = useState(false);
  const [items, setItems] = useState<TraineeEventItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<TraineeEventItem | null>(null);
  const [eventType, setEventType] = useState(DEFAULT_EVENT_TYPE);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [context, setContext] = useState<TraineeEventFormContext | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [newShiftCode, setNewShiftCode] = useState('');
  const [newShift, setNewShift] = useState<'day' | 'night'>('day');
  const [hours, setHours] = useState(1);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [reportPeriods, setReportPeriods] = useState<TraineeEventReportPeriod[]>(() => [{ id: 'period_1', ...monthRange() }]);
  const [reportCalendarOpen, setReportCalendarOpen] = useState(false);
  const [overview, setOverview] = useState<TraineeEventOverviewReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const requestRef = useRef(0);
  const itemsRequestRef = useRef(0);
  const reportRequestRef = useRef(0);

  useEffect(() => {
    if (!initialDirectoryId || selected?.directoryId === initialDirectoryId || blocked) return;
    let active = true;
    setLoadingSelected(true);
    loadEducatorHubTrainee(initialDirectoryId)
      .then((bundle) => { if (active) setSelected(bundle.trainee); })
      .catch((loadError: any) => { if (active) { console.log('Orientee Event orientee load error:', loadError); setError('Could not load orientee.'); } })
      .finally(() => { if (active) setLoadingSelected(false); });
    return () => { active = false; };
  }, [initialDirectoryId, selected?.directoryId, blocked]);

  useEffect(() => {
    if (!selected?.directoryId || blocked) { ++itemsRequestRef.current; setItems([]); setLoadingItems(false); return; }
    void refreshItems();
    return () => { ++itemsRequestRef.current; };
  }, [selected?.directoryId, blocked]);

  useEffect(() => {
    if (mode !== 'report' || blocked || !reportPeriods.length) return;
    const periods = reportPeriods.map((period) => ({ ...period }));
    const timer = setTimeout(() => { void generateReport(periods); }, 180);
    return () => clearTimeout(timer);
  }, [mode, blocked, reportPeriods]);

  useEffect(() => {
    if (!editorOpen || !selected?.directoryId || !startDate || blocked) return;
    let active = true;
    setContextLoading(true);
    loadTraineeEventFormContext(selected.directoryId, startDate)
      .then((result) => {
        if (!active) return;
        setContext(result);
        if (!editing && eventType === 'code_change') {
          if (!newShiftCode) {
            const firstAlternative = (result.schedule.codeSuggestions || []).find((code) => code !== result.schedule.shiftCode);
            setNewShiftCode(firstAlternative || '');
          }
          const scheduleShift = String(result.schedule.shift || '').toLowerCase();
          if (scheduleShift === 'day' || scheduleShift === 'night') setNewShift(scheduleShift);
        }
      })
      .catch((loadError: any) => { if (active) { console.log('Orientee Event schedule load error:', loadError); setError('Could not load orientee schedule.'); } })
      .finally(() => { if (active) setContextLoading(false); });
    return () => { active = false; };
  }, [editorOpen, selected?.directoryId, startDate, blocked]);

  async function runSearch() {
    const query = queryText.trim();
    if (query.length < 2 || searching || blocked) return;
    const requestId = ++requestRef.current;
    setSearching(true);
    try {
      const response = await searchEducatorHubOrientees(query);
      if (requestId !== requestRef.current) return;
      setResults(Array.isArray(response?.items) ? response.items : []);
      setError('');
    } catch (searchError: any) {
      if (requestId === requestRef.current) { console.log('Orientee Event search error:', searchError); setError('Could not search orientees.'); }
    } finally {
      if (requestId === requestRef.current) setSearching(false);
    }
  }

  async function refreshItems() {
    if (!selected?.directoryId) return;
    const requestId = ++itemsRequestRef.current;
    setLoadingItems(true);
    try {
      const response = await loadTraineeEvents({ directoryId: selected.directoryId });
      if (requestId !== itemsRequestRef.current) return;
      setItems(Array.isArray(response?.items) ? response.items : []);
      setError('');
    } catch (loadError: any) {
      if (requestId === itemsRequestRef.current) { console.log('Orientee Events load error:', loadError); setError('Could not load Orientee Events.'); }
    } finally { if (requestId === itemsRequestRef.current) setLoadingItems(false); }
  }

  function chooseTrainee(trainee: OrienteeHubRecord) {
    ++requestRef.current;
    setSearching(false);
    ++itemsRequestRef.current;
    setItems([]);
    setLoadingItems(false);
    setSelected(trainee);
    setResults([]);
    setQueryText('');
    setEditorOpen(false);
    setEditing(null);
  }

  function resetEditor(item?: TraineeEventItem | null) {
    const editingItem = item || null;
    setEditing(editingItem);
    setEventType(editingItem?.eventType || DEFAULT_EVENT_TYPE);
    setStartDate(editingItem?.startDate || today);
    setEndDate(editingItem?.endDate || today);
    setNewShiftCode(editingItem?.newShiftCode || '');
    const editingShift = String(editingItem?.newShift || editingItem?.shift || '').toLowerCase();
    setNewShift(editingShift === 'night' ? 'night' : 'day');
    setHours(editingItem?.hours > 0 ? editingItem.hours : 1);
    setReason(editingItem?.reason || '');
    setNotes(editingItem?.notes || '');
    setCancelOpen(false);
    setCancelReason('');
    setContext(null);
    setEditorOpen(true);
  }

  function setDuration(next: number) {
    const safe = Math.max(1, Math.min(120, Math.round(next)));
    setEndDate(addDays(startDate, safe - 1));
  }

  const duration = rangeDays(startDate, endDate);
  const isCodeChange = eventType === 'code_change';
  const usesHours = ['early_leave', 'late_coming'].includes(eventType);
  const selectedEventMeta = EVENT_TYPE_META.find((item) => item.key === eventType);
  const codeSuggestions = context?.schedule?.codeSuggestions || [];
  const currentScheduleShift = String(context?.schedule?.shift || '').toLowerCase();
  const canSave = !!selected && !saving && !readOnly && reason.length <= 4000 && notes.length <= 4000
    && (!isCodeChange || (
      !!newShiftCode
      && (newShiftCode !== context?.schedule?.shiftCode || newShift !== currentScheduleShift)
      && (newShift === 'day' || newShift === 'night')
    ))
    && (!usesHours || hours > 0);

  async function commitSave() {
    if (!selected || !canSave) return;
    const run = async () => {
      try {
        setSaving(true);
        const clientRequestId = editing?.id ? `edit_${editing.id}_${Date.now()}` : `trainee_event_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        await saveTraineeEvent({
          eventId: editing?.id,
          expectedRevision: editing?.revision,
          clientRequestId,
          directoryId: selected.directoryId,
          eventType,
          startDate,
          endDate: isCodeChange ? startDate : endDate,
          newShiftCode: isCodeChange ? newShiftCode : '',
          newShift: isCodeChange ? newShift : '',
          code: usesHours ? selectedEventMeta?.label || '' : '',
          hours: usesHours ? hours : 0,
          ...(eventType === 'late_coming' ? { lateMinutes: Math.round(hours * 60) } : {}),
          reason,
          notes,
        });
        setEditorOpen(false);
        setEditing(null);
        await refreshItems();
      } catch (saveError: any) {
        console.log('Orientee Event save error:', saveError); setError('Could not save Orientee Event.');
      } finally { setSaving(false); }
    };
    Alert.alert(editing ? 'Update Orientee Event?' : 'Create Orientee Event?', `${selected.displayName}\n${selectedEventMeta?.label || 'Event'} · ${formatDate(startDate)}${isCodeChange || startDate === endDate ? '' : ` → ${formatDate(endDate)}`}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: editing ? 'Update' : 'Create', onPress: () => void run() },
    ]);
  }

  async function commitCancel() {
    if (!editing || cancelReason.trim().length < 5 || saving) return;
    try {
      setSaving(true);
      await cancelTraineeEvent(editing.id, editing.revision, cancelReason.trim());
      setEditorOpen(false);
      setEditing(null);
      await refreshItems();
    } catch (cancelError: any) {
      console.log('Orientee Event cancel error:', cancelError); setError('Could not cancel Orientee Event.');
    } finally { setSaving(false); }
  }

  async function generateReport(periods: TraineeEventReportPeriod[] = reportPeriods) {
    if (!periods.length) return;
    const requestId = ++reportRequestRef.current;
    setReportLoading(true);
    try {
      const result = await loadTraineeEventOverviewReport({ periods });
      if (requestId !== reportRequestRef.current) return;
      setOverview(result);
      setError('');
    } catch (reportError: any) {
      if (requestId === reportRequestRef.current) { console.log('Orientee Event overview error:', reportError); setError('Could not load orientee overview.'); }
    } finally {
      if (requestId === reportRequestRef.current) setReportLoading(false);
    }
  }

  async function exportReport() {
    if (!overview || exporting) return;
    try {
      setExporting(true);
      await exportTraineeEventOverviewWorkbook(overview);
    } catch (exportError: any) {
      console.log('Orientee Event export error:', exportError); setError('Could not export overview.');
    } finally { setExporting(false); }
  }

  function replaceReportPeriod(range: { startDate: string; endDate: string }) {
    setReportPeriods([{ id: 'period_1', ...range }]);
    setOverview(null);
  }

  function addReportPeriod(start: Date, end: Date) {
    if (reportPeriods.length >= MAX_PERIODS) return;
    setReportPeriods((current) => [...current, { id: `period_${Date.now()}`, startDate: dateToIso(start), endDate: dateToIso(end) }]);
    setReportCalendarOpen(false);
    setOverview(null);
  }

  if (blocked) {
    return <SafeAreaView style={ui.screen}><View style={s.centerState}><Ionicons name="lock-closed-outline" size={28} color={appearanceColor(colors.coral, 'accent')} /><Text style={s.centerTitle}>Orientee Events unavailable</Text><Text style={s.centerText}>Available after exiting View As.</Text></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'left', 'right']}>
      <ScrollView {...keyboardAwareScrollProps} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.shell}>
          <LinearGradient colors={['#061B35', '#123865', '#071A31']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
            <View style={s.heroOrbA} /><View style={s.heroOrbB} />
            <View style={s.heroTop}>
              <TouchableOpacity style={s.heroBack} onPress={() => navigation.navigate('EducatorHub', { user })} accessibilityRole="button"><Ionicons name="arrow-back" size={20} color="#FFFFFF" /></TouchableOpacity>
              <View style={s.heroSignal}><View style={s.signalDot} /><View style={s.signalLine} /><View style={s.signalDot} /><View style={s.signalLine} /><View style={[s.signalDot, { backgroundColor: '#FF8A78' }]} /></View>
            </View>
            <Text style={[s.heroTitle, compactLayout && s.heroTitleCompact, wideLayout && s.heroTitleWide]}>Orientee Events</Text>
            <Text style={[s.heroSub, compactLayout && s.heroSubCompact, wideLayout && s.heroSubWide]}>Manage orientee events and reports in one place.</Text>
            <AdaptiveGrid minItemWidth={92} maxColumns={3} gap={8} style={s.heroMetrics}>
              <View style={s.heroMetric}><Text style={s.heroMetricValue}>{mode === 'report' ? (overview?.summary.traineeCount ?? '—') : selected ? items.filter((item) => item.status === 'active').length : '—'}</Text><Text style={s.heroMetricLabel}>{mode === 'report' ? 'Orientees' : 'Active'}</Text></View>
              <View style={s.heroMetric}><Text style={s.heroMetricValue}>{mode === 'report' ? (overview?.summary.eventCount ?? '—') : selected ? items.length : '—'}</Text><Text style={s.heroMetricLabel}>Events</Text></View>
              <View style={s.heroMetric}><Text style={s.heroMetricValue}>{mode === 'report' ? reportPeriods.length : (selected?.orienteeId || 'Select')}</Text><Text style={s.heroMetricLabel}>{mode === 'report' ? (reportPeriods.length === 1 ? 'Period' : 'Periods') : 'Orientee ID'}</Text></View>
            </AdaptiveGrid>
          </LinearGradient>

          <View style={s.segment}>
            <TouchableOpacity style={[s.segmentButton, mode === 'manage' && s.segmentButtonOn]} onPress={() => setMode('manage')} accessibilityState={{ selected: mode === 'manage' }}><Ionicons name="calendar-outline" size={17} color={mode === 'manage' ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentText, mode === 'manage' && s.segmentTextOn]}>Manage</Text></TouchableOpacity>
            <TouchableOpacity style={[s.segmentButton, mode === 'report' && s.segmentButtonOn]} onPress={() => setMode('report')} accessibilityState={{ selected: mode === 'report' }}><Ionicons name="analytics-outline" size={17} color={mode === 'report' ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} /><Text style={[s.segmentText, mode === 'report' && s.segmentTextOn]}>Reports</Text></TouchableOpacity>
          </View>

          {mode === 'manage' && <PremiumCard style={s.selectorCard}>
            <View style={s.selectorHeader}>
              <View style={s.selectorIcon}><Ionicons name="person-outline" size={20} color={appearanceColor(colors.purple, 'violet')} /></View>
              <View style={{ flex: 1 }}><Text style={s.selectorTitle}>{selected ? selected.displayName : 'Select orientee'}</Text><Text style={s.selectorSub}>{selected ? [selected.orienteeId, selected.level].filter(Boolean).join(' · ') : 'Search by orientee name or orientee ID.'}</Text></View>
              {loadingSelected ? <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /> : null}
            </View>
            <View style={s.searchRow}>
              <TextInput value={queryText} onChangeText={setQueryText} placeholder="Name or orientee ID" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.searchInput} returnKeyType="search" onSubmitEditing={() => void runSearch()} />
              <TouchableOpacity style={[s.searchButton, (queryText.trim().length < 2 || searching) && s.disabled]} disabled={queryText.trim().length < 2 || searching} onPress={() => void runSearch()}>{searching ? <ActivityIndicator color="#fff" /> : <Ionicons name="search" size={18} color="#fff" />}</TouchableOpacity>
            </View>
            {!!results.length && <View style={s.searchResults}>{results.map((trainee) => <TouchableOpacity key={trainee.directoryId} style={s.searchResult} onPress={() => chooseTrainee(trainee)}><View style={s.resultAvatar}><Text style={s.resultAvatarText}>{(trainee.displayName || trainee.orienteeId).slice(0, 2).toUpperCase()}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text style={s.resultName}>{trainee.displayName}</Text><Text style={s.resultMeta}>{[trainee.orienteeId, trainee.level].filter(Boolean).join(' · ')}</Text></View><Ionicons name="chevron-forward" size={17} color={appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity>)}</View>}
          </PremiumCard>}

          {!!error && <View style={s.error}><Ionicons name="alert-circle-outline" size={18} color={appearanceColor("#B54539", 'danger')} /><Text style={s.errorText}>{error}</Text><TouchableOpacity onPress={() => setError('')}><Ionicons name="close" size={17} color={appearanceColor("#B54539", 'danger')} /></TouchableOpacity></View>}

          {mode === 'manage' ? (
            !selected ? <EmptyBox title="Choose an orientee" subtitle="Events will appear here." /> : <>
              <View style={s.sectionHead}><View><Text style={s.sectionTitle}>Events</Text></View>{!readOnly && <TouchableOpacity style={s.primaryMini} onPress={() => resetEditor(null)}><Ionicons name="add" size={17} color="#fff" /><Text style={s.primaryMiniText}>Add Event</Text></TouchableOpacity>}</View>

              {editorOpen && (
                <PremiumCard style={s.editorCard}>
                  <View style={s.editorHead}><View style={s.editorHeadIcon}><Ionicons name={editing ? 'create-outline' : 'sparkles-outline'} size={20} color={appearanceColor(colors.purple, 'violet')} /></View><View style={{ flex: 1 }}><Text style={s.editorKicker}>{editing ? 'EDIT EVENT' : 'NEW ORIENTEE EVENT'}</Text><Text style={s.editorTitle}>{selected.displayName}</Text></View><TouchableOpacity style={s.close} onPress={() => setEditorOpen(false)} disabled={saving}><Ionicons name="close" size={20} color={appearanceColor(colors.navy, 'text')} /></TouchableOpacity></View>

                  <Text style={s.fieldLabel}>Event type</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRail}>
                    {EVENT_TYPE_META.map((option) => {
                      const active = eventType === option.key;
                      return <TouchableOpacity key={option.key} style={[s.typeChip, active && s.typeChipOn]} onPress={() => { setEventType(option.key); if (option.key === 'code_change') { setEndDate(startDate); if (!newShiftCode) { const nextCode = codeSuggestions.find((code) => code !== context?.schedule?.shiftCode); if (nextCode) setNewShiftCode(nextCode); } } }}><Ionicons name={option.icon as any} size={15} color={active ? '#fff' : appearanceColor(colors.navy, 'text')} /><Text style={[s.typeChipText, active && s.typeChipTextOn]}>{option.label}</Text></TouchableOpacity>;
                    })}
                  </ScrollView>

                  <TouchableOpacity style={s.dateButton} onPress={() => setCalendarOpen(true)} accessibilityRole="button">
                    <View style={s.dateIcon}><Ionicons name="calendar-outline" size={19} color={appearanceColor(colors.purple, 'violet')} /></View>
                    <View style={{ flex: 1 }}><Text style={s.fieldLabel}>Event period</Text><Text style={s.dateValue}>{formatDate(startDate)}{isCodeChange || startDate === endDate ? '' : ` → ${formatDate(endDate)}`}</Text></View><Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
                  </TouchableOpacity>
                  {calendarOpen && <DutySyncDateRangeCalendar mode={isCodeChange ? 'single' : 'range'} title={isCodeChange ? 'Code Change Date' : 'Orientee Event Period'} subtitle={isCodeChange ? 'Select the date.' : 'Select the event period.'} startDate={isoToDate(startDate)} endDate={isoToDate(endDate)} singleDate={isoToDate(startDate)} fallbackDate={isoToDate(startDate)} onApplyDate={(date) => { const next = dateToIso(date); setStartDate(next); setEndDate(next); setCalendarOpen(false); }} onApplyRange={(start, end) => { setStartDate(dateToIso(start)); setEndDate(dateToIso(end)); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)} />}

                  {!isCodeChange && <Stepper label="Duration" value={duration} suffix={duration === 1 ? 'day' : 'days'} onMinus={() => setDuration(duration - 1)} onPlus={() => setDuration(duration + 1)} disabled={saving} />}

                  {isCodeChange && <View style={s.contextBox}>
                    <View style={s.contextTop}><View style={s.contextIcon}><Ionicons name="git-branch-outline" size={17} color={appearanceColor(colors.sage, 'success')} /></View><View style={{ flex: 1 }}><Text style={s.contextTitle}>Current schedule</Text><Text style={s.contextSub}>{contextLoading ? 'Loading…' : context?.schedule?.matched ? [context.schedule.shiftCode, context.schedule.shift].filter(Boolean).join(' · ') : 'Schedule unavailable'}</Text></View>{contextLoading && <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} />}</View>
                  </View>}

                  {isCodeChange && (
                    <View>
                      <Text style={s.fieldLabel}>New code</Text>
                      {!!codeSuggestions.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRail}>{codeSuggestions.map((code) => <TouchableOpacity key={code} style={[s.codeChip, newShiftCode === code && s.codeChipOn]} onPress={() => setNewShiftCode(code)}><Text style={[s.codeChipText, newShiftCode === code && s.codeChipTextOn]}>{code}</Text></TouchableOpacity>)}</ScrollView>}
                      <TextInput value={newShiftCode} onChangeText={(value) => setNewShiftCode(value.toUpperCase().replace(/\s+/g, ''))} placeholder="Orientee code" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} style={s.textInput} autoCapitalize="characters" maxLength={20} />
                      {!!context?.schedule?.shiftCode && <Text style={s.helper}>Current: {context.schedule.shiftCode}</Text>}
                      <Text style={s.fieldLabel}>Effective shift</Text>
                      <View style={s.shiftChoiceRow}>
                        {(['day', 'night'] as const).map((shiftOption) => {
                          const active = newShift === shiftOption;
                          return <TouchableOpacity key={shiftOption} style={[s.shiftChoice, active && s.shiftChoiceOn]} onPress={() => setNewShift(shiftOption)} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ selected: active }}><Ionicons name={shiftOption === 'night' ? 'moon-outline' : 'sunny-outline'} size={16} color={active ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} /><Text style={[s.shiftChoiceText, active && s.shiftChoiceTextOn]}>{shiftOption === 'night' ? 'Night' : 'Day'}</Text></TouchableOpacity>;
                        })}
                      </View>
                    </View>
                  )}

                  {eventType === 'late_coming' ? <Stepper label="Minutes" value={String(Math.round(hours * 60))} suffix="min" onMinus={() => setHours(v => Math.max(1, Math.round(v * 60) - 1) / 60)} onPlus={() => setHours(v => Math.min(1440, Math.round(v * 60) + 1) / 60)} disabled={saving} /> : usesHours && <Stepper label="Hours" value={hours.toFixed(2).replace(/\.00$/, '')} suffix="hours" onMinus={() => setHours((value) => Math.max(0.25, Math.round((value - 0.25) * 4) / 4))} onPlus={() => setHours((value) => Math.min(24, Math.round((value + 0.25) * 4) / 4))} disabled={saving} />}

                  <Text style={s.fieldLabel}>Reason <Text style={s.optional}>optional</Text></Text>
                  <TextInput value={reason} onChangeText={setReason} style={s.longInput} placeholder="Add context only when useful" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} multiline maxLength={4000} textAlignVertical="top" />
                  {reason.length > 0 && <Text style={s.counter}>{reason.length}/4000</Text>}

                  {editing && !readOnly && <TouchableOpacity style={s.cancelLink} onPress={() => setCancelOpen((value) => !value)}><Ionicons name="close-circle-outline" size={17} color={appearanceColor("#B54539", 'danger')} /><Text style={s.cancelLinkText}>Cancel this event</Text></TouchableOpacity>}
                  {cancelOpen && <View style={s.cancelPanel}><Text style={s.cancelTitle}>Cancellation reason</Text><TextInput value={cancelReason} onChangeText={setCancelReason} style={s.longInput} placeholder="At least 5 characters" placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')} multiline maxLength={4000} /><View style={s.actionRow}><TouchableOpacity style={s.secondaryAction} onPress={() => setCancelOpen(false)}><Text style={s.secondaryActionText}>Keep Event</Text></TouchableOpacity><TouchableOpacity style={[s.dangerAction, cancelReason.trim().length < 5 && s.disabled]} disabled={cancelReason.trim().length < 5 || saving} onPress={() => void commitCancel()}>{saving ? <ActivityIndicator color="#fff" /> : <Text style={s.dangerActionText}>Confirm Cancel</Text>}</TouchableOpacity></View></View>}

                  {!readOnly && <TouchableOpacity style={[s.saveButton, !canSave && s.disabled]} disabled={!canSave} onPress={() => void commitSave()}>{saving ? <ActivityIndicator color="#fff" /> : <><Ionicons name="checkmark-circle-outline" size={18} color="#fff" /><Text style={s.saveText}>{editing ? 'Update Event' : 'Create Event'}</Text></>}</TouchableOpacity>}
                </PremiumCard>
              )}

              {loadingItems ? <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading Orientee Events…</Text></View> : items.length ? items.map((item) => <EventCard key={item.id} item={item} readOnly={readOnly} onEdit={() => resetEditor(item)} />) : <EmptyBox title="No Orientee Events" subtitle="Add the first event for this orientee." />}
            </>
          ) : (
            <>
              <View style={s.sectionHead}><View><Text style={s.sectionTitle}>All Orientees</Text><Text style={s.sectionCaption}>A simple event count for every active orientee.</Text></View></View>
              <PremiumCard style={s.reportControls}>
                <View style={s.reportControlHead}>
                  <View style={s.reportControlIcon}><Ionicons name="calendar-outline" size={19} color={appearanceColor(colors.purple, 'violet')} /></View>
                  <View style={{ flex: 1 }}><Text style={s.reportControlTitle}>Report period</Text><Text style={s.reportControlSub}>Choose one period or combine several.</Text></View>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.presetRail}>
                  <TouchableOpacity style={s.presetChip} onPress={() => replaceReportPeriod(monthRange())}><Text style={s.presetText}>This month</Text></TouchableOpacity>
                  <TouchableOpacity style={s.presetChip} onPress={() => replaceReportPeriod(trailingDaysRange(30))}><Text style={s.presetText}>30 days</Text></TouchableOpacity>
                  <TouchableOpacity style={s.presetChip} onPress={() => replaceReportPeriod(trailingDaysRange(90))}><Text style={s.presetText}>90 days</Text></TouchableOpacity>
                  <TouchableOpacity style={s.presetChip} onPress={() => replaceReportPeriod(yearRange())}><Text style={s.presetText}>This year</Text></TouchableOpacity>
                </ScrollView>
                <View style={s.periodList}>{reportPeriods.map((period, index) => <View key={period.id} style={s.periodPill}><View style={s.periodNumber}><Text style={s.periodNumberText}>{index + 1}</Text></View><Text style={s.periodText}>{formatDate(period.startDate)} → {formatDate(period.endDate)}</Text><TouchableOpacity disabled={reportPeriods.length <= 1} style={reportPeriods.length <= 1 && s.disabled} onPress={() => { setReportPeriods((current) => current.filter((item) => item.id !== period.id)); setOverview(null); }}><Ionicons name="close" size={16} color={appearanceColor(colors.mutedText, 'secondary')} /></TouchableOpacity></View>)}</View>
                <View style={s.reportActionRow}>
                  {reportPeriods.length < MAX_PERIODS && <TouchableOpacity style={s.addPeriod} onPress={() => setReportCalendarOpen(true)}><Ionicons name="add-circle-outline" size={17} color={appearanceColor(colors.purple, 'violet')} /><Text style={s.addPeriodText}>Add period</Text></TouchableOpacity>}
                  <TouchableOpacity style={[s.generateButton, s.reportGenerate, (!reportPeriods.length || reportLoading) && s.disabled]} disabled={!reportPeriods.length || reportLoading} onPress={() => void generateReport()}>{reportLoading ? <ActivityIndicator color="#fff" /> : <><Ionicons name="refresh" size={17} color="#fff" /><Text style={s.generateText}>Refresh overview</Text></>}</TouchableOpacity>
                </View>
                {reportCalendarOpen && <DutySyncDateRangeCalendar mode="range" title="Report Period" subtitle="Select a date range." fallbackDate={new Date()} onApplyRange={addReportPeriod} onClose={() => setReportCalendarOpen(false)} />}
              </PremiumCard>

              {reportLoading && !overview ? <View style={s.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={s.loadingText}>Loading orientee overview…</Text></View> : overview ? <>
                <LinearGradient colors={['#0A2340', '#173D68', '#4B3D92']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.overviewHero}>
                  <View style={s.overviewHeroOrb} />
                  <View style={s.overviewHeroTop}>
                    <View style={s.overviewHeroIcon}><Ionicons name="people-outline" size={22} color="#FFFFFF" /></View>
                    <View style={{ flex: 1 }}><Text style={s.overviewHeroKicker}>ORIENTEE OVERVIEW</Text><Text style={s.overviewHeroTitle}>Events at a glance</Text><Text style={s.overviewHeroSub}>{overview.periods.length} {overview.periods.length === 1 ? 'period' : 'periods'} · updated {formatDate(overview.asOfDate)}</Text></View>
                    <TouchableOpacity style={s.overviewExport} onPress={() => void exportReport()} disabled={exporting} accessibilityLabel="Export orientee events overview">{exporting ? <ActivityIndicator color="#fff" /> : <Ionicons name="share-outline" size={19} color="#fff" />}</TouchableOpacity>
                  </View>
                  <AdaptiveGrid minItemWidth={96} maxColumns={3} gap={8} style={s.overviewHeroMetrics}>
                    <View style={s.overviewHeroMetric}><Text style={s.overviewHeroMetricValue}>{overview.summary.traineeCount}</Text><Text style={s.overviewHeroMetricLabel}>Orientees</Text></View>
                    <View style={s.overviewHeroMetric}><Text style={s.overviewHeroMetricValue}>{overview.summary.eventCount}</Text><Text style={s.overviewHeroMetricLabel}>Events</Text></View>
                    <View style={s.overviewHeroMetric}><Text style={s.overviewHeroMetricValue}>{overview.summary.traineeCount ? (overview.summary.eventCount / overview.summary.traineeCount).toFixed(1) : '0.0'}</Text><Text style={s.overviewHeroMetricLabel}>Per orientee</Text></View>
                  </AdaptiveGrid>
                </LinearGradient>

                <PremiumCard style={s.breakdownCard}>
                  <View style={s.breakdownHead}><View><Text style={s.breakdownTitle}>Event mix</Text><Text style={s.breakdownSub}>Counts across the selected periods.</Text></View><View style={s.sevenTypePill}><Text style={s.sevenTypePillText}>7 TYPES</Text></View></View>
                  {REPORT_EVENT_META.map((item) => <OverviewTypeBar key={item.key} item={item} value={Number(overview.summary.typeTotals?.[item.key] || 0)} maximum={Math.max(1, ...REPORT_EVENT_META.map((meta) => Number(overview.summary.typeTotals?.[meta.key] || 0)))} />)}
                </PremiumCard>

                <View style={s.sectionHead}><View><Text style={s.sectionTitle}>Orientees</Text><Text style={s.sectionCaption}>Training months and event counts for each orientee.</Text></View><View style={s.countPill}><Text style={s.countPillText}>{overview.rows.length}</Text></View></View>
                {overview.rows.length ? overview.rows.map((row) => <TraineeOverviewCard key={row.trainee.directoryId} row={row} width={width} onPress={() => { chooseTrainee(row.trainee); setMode('manage'); }} />) : <EmptyBox title="No active orientees" subtitle="No orientees are available for this overview." />}
              </> : <EmptyBox title="Orientee overview" subtitle="Choose a period to view all orientees." />}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 34 },
  shell: { width: '100%', maxWidth: 1040, alignSelf: 'center' },
  hero: { minHeight: 246, borderRadius: 30, padding: 18, overflow: 'hidden', marginBottom: 12 },
  heroOrbA: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -82, top: -96, backgroundColor: 'rgba(115,191,236,0.12)' },
  heroOrbB: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: 74, bottom: -115, backgroundColor: 'rgba(244,116,99,0.10)' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, heroBack: { width: 44, height: 44, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' },
  heroSignal: { flexDirection: 'row', alignItems: 'center' }, signalDot: { width: 25, height: 25, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)' }, signalLine: { width: 18, height: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  heroKicker: { color: '#AFC9EE', fontSize: 10, fontWeight: '900', letterSpacing: 1.15, marginTop: 16 }, heroTitle: { color: '#FFFFFF', fontSize: 30, lineHeight: 35, fontWeight: '900', marginTop: 3 }, heroTitleCompact: { fontSize: 26, lineHeight: 31 }, heroTitleWide: { fontSize: 32, lineHeight: 38 }, heroSub: { color: '#D2E0F0', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 5, maxWidth: 600 }, heroSubCompact: { fontSize: 12, lineHeight: 17 }, heroSubWide: { fontSize: 13.5, lineHeight: 19 }, heroMetrics: { marginTop: 16 }, heroMetric: { minHeight: 58, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }, heroMetricValue: { color: '#FFFFFF', fontSize: 17, fontWeight: '900' }, heroMetricLabel: { color: '#ADC5E4', fontSize: 9.5, fontWeight: '900', marginTop: 2, letterSpacing: 0.4 },
  segment: { minHeight: 54, borderRadius: 19, backgroundColor: '#F2EFEA', padding: 5, flexDirection: 'row', gap: 5, marginBottom: 12 }, segmentButton: { flex: 1, minHeight: 44, borderRadius: 15, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' }, segmentButtonOn: { backgroundColor: colors.navy }, segmentText: { color: colors.navy, fontSize: 12, fontWeight: '900' }, segmentTextOn: { color: '#FFFFFF' },
  selectorCard: { marginBottom: 12 }, selectorHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 }, selectorIcon: { width: 43, height: 43, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, selectorTitle: { color: colors.text, fontSize: 16, fontWeight: '900' }, selectorSub: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 }, searchRow: { flexDirection: 'row', gap: 8, marginTop: 13 }, searchInput: { flex: 1, minHeight: 47, borderRadius: 16, backgroundColor: '#FBF8F4', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 13, color: colors.text, fontWeight: '800' }, searchButton: { width: 49, height: 47, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, searchResults: { marginTop: 10, borderTopWidth: 1, borderTopColor: '#EEE9E2', paddingTop: 7 }, searchResult: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6 }, resultAvatar: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#EEEAFE', alignItems: 'center', justifyContent: 'center' }, resultAvatarText: { color: colors.purple, fontSize: 12, fontWeight: '900' }, resultName: { color: colors.text, fontSize: 13.5, fontWeight: '900' }, resultMeta: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  error: { minHeight: 48, borderRadius: 16, backgroundColor: '#FFF0EE', borderWidth: 1, borderColor: '#FFD7D2', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 12 }, errorText: { flex: 1, color: '#A8433B', fontSize: 12, lineHeight: 16, fontWeight: '800' },
  sectionHead: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 2, marginTop: 3, marginBottom: 8 }, sectionKicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.85 }, sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '900', marginTop: 2 }, primaryMini: { minHeight: 42, borderRadius: 14, backgroundColor: colors.navy, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, primaryMiniText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  editorCard: { marginBottom: 12 }, editorHead: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 13 }, editorHeadIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, editorKicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.8 }, editorTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 2 }, close: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center' }, fieldLabel: { color: colors.text, fontSize: 11.5, lineHeight: 15, fontWeight: '900', marginTop: 10, marginBottom: 6 }, optional: { color: colors.mutedText, fontWeight: '700' }, chipRail: { gap: 7, paddingRight: 12 }, typeChip: { minHeight: 40, borderRadius: 14, backgroundColor: '#F5F2EC', borderWidth: 1, borderColor: '#E9E3DA', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10 }, typeChipOn: { backgroundColor: colors.navy, borderColor: colors.navy }, typeChipText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, typeChipTextOn: { color: '#FFFFFF' },
  dateButton: { minHeight: 66, borderRadius: 17, backgroundColor: '#FAF8F4', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, marginTop: 12 }, dateIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#EEEAFE', alignItems: 'center', justifyContent: 'center' }, dateValue: { color: colors.navy, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  stepperShell: { marginTop: 6 }, stepper: { minHeight: 52, borderRadius: 17, backgroundColor: '#F8F6F2', borderWidth: 1, borderColor: '#ECE5DB', flexDirection: 'row', alignItems: 'center' }, stepperButton: { width: 52, height: 50, alignItems: 'center', justifyContent: 'center' }, stepperValueWrap: { flex: 1, flexDirection: 'row', gap: 5, alignItems: 'baseline', justifyContent: 'center' }, stepperValue: { color: colors.navy, fontSize: 18, fontWeight: '900' }, stepperSuffix: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800' },
  contextBox: { minHeight: 64, borderRadius: 17, backgroundColor: '#F3F9F5', borderWidth: 1, borderColor: '#DDEEE2', padding: 10, marginTop: 12 }, contextTop: { flexDirection: 'row', alignItems: 'center', gap: 8 }, contextIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#E4F3E9', alignItems: 'center', justifyContent: 'center' }, contextTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' }, contextSub: { color: colors.mutedText, fontSize: 10.8, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  codeChip: { minWidth: 56, minHeight: 40, borderRadius: 13, backgroundColor: '#F5F2EC', borderWidth: 1, borderColor: '#E8E2D9', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 }, codeChipOn: { backgroundColor: colors.purple, borderColor: colors.purple }, codeChipText: { color: colors.navy, fontSize: 11, fontWeight: '900' }, codeChipTextOn: { color: '#FFFFFF' }, textInput: { minHeight: 47, borderRadius: 15, backgroundColor: '#F8F6F2', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, color: colors.text, fontSize: 13, fontWeight: '800', marginTop: 8 }, helper: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 4 }, shiftChoiceRow: { flexDirection: 'row', gap: 8 }, shiftChoice: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: '#F5F2EC', borderWidth: 1, borderColor: '#E8E2D9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, shiftChoiceOn: { backgroundColor: colors.navy, borderColor: colors.navy }, shiftChoiceText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' }, shiftChoiceTextOn: { color: '#FFFFFF' },
  longInput: { minHeight: 80, maxHeight: 150, borderRadius: 16, backgroundColor: '#F8F6F2', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '700' }, counter: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', textAlign: 'right', marginTop: 4 },
  saveButton: { minHeight: 52, borderRadius: 17, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 14 }, saveText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' }, readOnly: { minHeight: 46, borderRadius: 15, backgroundColor: '#F0EDFF', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, marginTop: 12 }, readOnlyText: { color: colors.purple, fontSize: 11.5, fontWeight: '800' }, cancelLink: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 10 }, cancelLinkText: { color: '#B54539', fontSize: 11.5, fontWeight: '900' }, cancelPanel: { borderRadius: 17, backgroundColor: '#FFF4F1', borderWidth: 1, borderColor: '#F3D5CF', padding: 11, marginTop: 5 }, cancelTitle: { color: '#A8433B', fontSize: 12.5, fontWeight: '900', marginBottom: 7 }, actionRow: { flexDirection: 'row', gap: 8, marginTop: 9 }, secondaryAction: { minHeight: 46, minWidth: 100, borderRadius: 15, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 11 }, secondaryActionText: { color: colors.navy, fontSize: 11.5, fontWeight: '900' }, dangerAction: { flex: 1, minHeight: 46, borderRadius: 15, backgroundColor: '#B54539', alignItems: 'center', justifyContent: 'center' }, dangerActionText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  eventCard: { marginBottom: 9 }, eventTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, eventIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, eventCopy: { flex: 1, minWidth: 0 }, eventTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 }, eventTitle: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '900' }, eventStatus: { minHeight: 25, borderRadius: 999, justifyContent: 'center', paddingHorizontal: 8 }, eventStatusText: { fontSize: 8.8, fontWeight: '900', letterSpacing: 0.45 }, eventMeta: { color: colors.mutedText, fontSize: 10.8, lineHeight: 15, fontWeight: '700', marginTop: 4 }, eventReason: { color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 10 }, eventFooter: { minHeight: 36, borderTopWidth: 1, borderTopColor: '#EEE9E2', marginTop: 10, paddingTop: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }, smallAction: { minHeight: 34, borderRadius: 12, backgroundColor: '#F0EDFF', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9 }, smallActionText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  loading: { minHeight: 110, borderRadius: 21, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFDFC', alignItems: 'center', justifyContent: 'center', gap: 8 }, loadingText: { color: colors.mutedText, fontSize: 11.5, fontWeight: '700' },
  reportControls: { marginBottom: 12 }, periodList: { gap: 6 }, periodPill: { minHeight: 45, borderRadius: 14, backgroundColor: '#F8F6F2', borderWidth: 1, borderColor: '#ECE5DC', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 9 }, periodNumber: { width: 27, height: 27, borderRadius: 10, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, periodNumberText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' }, periodText: { flex: 1, color: colors.text, fontSize: 11.5, fontWeight: '800' }, addPeriod: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 6 }, addPeriodText: { color: colors.purple, fontSize: 11.5, fontWeight: '900' }, toggleRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }, toggle: { width: 45, height: 26, borderRadius: 13, backgroundColor: '#D9D5CE', padding: 3 }, toggleOn: { backgroundColor: colors.sage }, toggleThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' }, toggleThumbOn: { marginLeft: 19 }, toggleTitle: { color: colors.text, fontSize: 12, fontWeight: '900' }, toggleSub: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, generateButton: { minHeight: 50, borderRadius: 16, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 9 }, generateText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' }, reportMetrics: { marginBottom: 10 }, metric: { minHeight: 70, borderRadius: 18, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', padding: 6 }, metricValue: { fontSize: 19, fontWeight: '900' }, metricLabel: { color: colors.mutedText, fontSize: 9.5, fontWeight: '800', marginTop: 2, textAlign: 'center' }, reportSummaryCard: { marginBottom: 10 }, reportTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 }, reportGraphic: { width: 46, height: 46, borderRadius: 16, backgroundColor: colors.purple, alignItems: 'center', justifyContent: 'center' }, reportKicker: { color: colors.purple, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.7 }, reportTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2 }, reportSub: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 }, exportButton: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }, periodSummary: { borderTopWidth: 1, borderTopColor: '#EEE9E2', marginTop: 10, paddingTop: 9 }, periodSummaryTitle: { color: colors.text, fontSize: 12, fontWeight: '900' }, periodSummaryRange: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 }, periodSummaryStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 6 }, periodSummaryStat: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  sectionCaption: { color: colors.mutedText, fontSize: 10.8, lineHeight: 15, fontWeight: '700', marginTop: 3 },
  reportControlHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }, reportControlIcon: { width: 43, height: 43, borderRadius: 15, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center' }, reportControlTitle: { color: colors.text, fontSize: 15, fontWeight: '900' }, reportControlSub: { color: colors.mutedText, fontSize: 10.8, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  presetRail: { gap: 7, paddingRight: 12, marginBottom: 10 }, presetChip: { minHeight: 38, borderRadius: 13, backgroundColor: '#F4F1EC', borderWidth: 1, borderColor: '#E9E2D9', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }, presetText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' }, reportActionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9, marginTop: 4 }, reportGenerate: { flex: 1, minWidth: 170, marginTop: 0 },
  overviewHero: { borderRadius: 27, padding: 17, overflow: 'hidden', marginBottom: 10 }, overviewHeroOrb: { position: 'absolute', width: 180, height: 180, borderRadius: 90, right: -70, top: -88, backgroundColor: 'rgba(255,255,255,0.08)' }, overviewHeroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 }, overviewHeroIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }, overviewHeroKicker: { color: '#B8D2F2', fontSize: 9, fontWeight: '900', letterSpacing: 0.85 }, overviewHeroTitle: { color: '#FFFFFF', fontSize: 19, lineHeight: 23, fontWeight: '900', marginTop: 2 }, overviewHeroSub: { color: '#D2E0F0', fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, overviewExport: { width: 43, height: 43, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.13)', alignItems: 'center', justifyContent: 'center' }, overviewHeroMetrics: { marginTop: 14 }, overviewHeroMetric: { minHeight: 58, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }, overviewHeroMetricValue: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' }, overviewHeroMetricLabel: { color: '#BDD0E8', fontSize: 9, fontWeight: '900', marginTop: 2 },
  breakdownCard: { marginBottom: 10 }, breakdownHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 11 }, breakdownTitle: { color: colors.text, fontSize: 15, fontWeight: '900' }, breakdownSub: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 2 }, sevenTypePill: { minHeight: 27, borderRadius: 999, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 }, sevenTypePillText: { color: colors.purple, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.55 }, breakdownRow: { minHeight: 39, flexDirection: 'row', alignItems: 'center', gap: 8 }, breakdownIcon: { width: 29, height: 29, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, breakdownLabel: { width: 100, color: colors.text, fontSize: 10.5, fontWeight: '800' }, breakdownTrack: { flex: 1, height: 7, borderRadius: 99, backgroundColor: '#EEEAE4', overflow: 'hidden' }, breakdownFill: { height: 7, borderRadius: 99 }, breakdownValue: { width: 28, textAlign: 'right', fontSize: 11.5, fontWeight: '900' }, countPill: { minWidth: 34, height: 30, borderRadius: 12, backgroundColor: '#F0EDFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }, countPillText: { color: colors.purple, fontSize: 11, fontWeight: '900' },
  overviewTraineeCard: { marginBottom: 9 }, overviewTraineeHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, overviewAvatar: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#EEEAFE', alignItems: 'center', justifyContent: 'center' }, overviewAvatarText: { color: colors.purple, fontSize: 11.5, fontWeight: '900' }, overviewTraineeCopy: { flex: 1, minWidth: 135 }, overviewTraineeName: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900' }, overviewTraineeNameCompact: { fontSize: 13.5, lineHeight: 17 }, overviewTraineeMeta: { color: colors.mutedText, fontSize: 10.3, fontWeight: '700', marginTop: 2 }, trainingAgePill: { minHeight: 37, borderRadius: 13, backgroundColor: '#F3F7FB', borderWidth: 1, borderColor: '#E1EAF2', justifyContent: 'center', paddingHorizontal: 9 }, trainingAgeValue: { color: colors.navy, fontSize: 10.3, fontWeight: '900' }, trainingAgeLabel: { color: colors.mutedText, fontSize: 8.3, fontWeight: '800', marginTop: 1 }, totalPill: { minWidth: 48, minHeight: 42, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7 }, totalPillValue: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' }, totalPillLabel: { color: '#C9D8EA', fontSize: 7.8, fontWeight: '900', marginTop: 1 }, overviewEventGrid: { marginTop: 10 }, overviewEventMetric: { minHeight: 54, borderRadius: 15, paddingHorizontal: 9, paddingVertical: 7, justifyContent: 'center' }, overviewEventMetricTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 }, overviewEventMetricValue: { fontSize: 15, fontWeight: '900' }, overviewEventMetricLabel: { color: colors.text, fontSize: 9.4, fontWeight: '800', marginTop: 4 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }, centerTitle: { color: colors.text, fontSize: 17, fontWeight: '900', marginTop: 10 }, centerText: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  disabled: { opacity: 0.43 },
});
