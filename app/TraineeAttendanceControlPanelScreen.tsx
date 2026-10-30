import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import AdaptiveGrid from './components/AdaptiveGrid';
import DutySyncDateRangeCalendar from './components/DutySyncDateRangeCalendar';
import DateTimePicker from './components/SemanticDateTimePicker';
import { EmptyBox } from './DutySyncUI';
import { colors, shadow } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { goBackOrFallback } from './navigation/navigationBackPolicy';
import { AttendanceControlGraphic } from './traineeAttendance/AttendancePremiumVisuals';
import { correctTraineeAttendance, decideTraineeAttendanceLateness, formatAttendanceTime, loadTraineeAttendanceDayReport, loadTraineeAttendanceHistoryReport, searchAttendanceControlTrainees, setTraineeAttendanceVerificationMode } from './traineeAttendance/traineeAttendanceService';
import type { AttendanceControlTraineeSearchResult, AttendanceVerificationMode, TraineeAttendanceDayReport, TraineeAttendanceHistoryReport, TraineeAttendanceHistoryRow, TraineeAttendanceSession } from './traineeAttendance/traineeAttendanceTypes';

type TimePickerTarget = 'checkIn' | 'checkOut' | null;
type WorkspaceMode = 'daily' | 'trainee';

function riyadhDateKey(ms: number) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function clockValue(ms: number) {
  return ms ? formatAttendanceTime(ms) : '';
}

function parseClock(dateKey: string, value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) return 0;
  return Date.parse(`${dateKey}T${value.trim()}:00+03:00`);
}

function statusLabel(status: string) {
  if (status === 'CHECKED_IN') return 'Checked in';
  if (status === 'CHECKED_OUT') return 'Completed';
  if (status === 'EARLY_LEAVE_APPROVED') return 'Early Leave';
  if (status === 'AUTO_CHECKED_OUT') return 'Auto checkout';
  if (status === 'ABSENT') return 'Absent';
  if (status === 'EVENT_ADJUSTED') return 'Event adjusted';
  return 'Not checked in';
}

function dateFromKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date();
  return new Date(`${value}T12:00:00`);
}

function dateToKey(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function displayDate(value: string) {
  const date = dateFromKey(value);
  if (Number.isNaN(date.getTime())) return value || 'Today';
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function timePickerDate(value: string, fallback: string) {
  const source = /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
  const [hour, minute] = source.split(':').map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date;
}

function timeFromDate(value: Date) {
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

function addDaysKey(value: string, delta: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + delta, 12, 0, 0));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function rangeDaysInclusive(fromDate: string, toDate: string) {
  const start = Date.parse(`${fromDate}T00:00:00Z`);
  const end = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

function latenessStatusLabel(status: string) {
  if (status === 'ACCEPTED') return 'Accepted';
  if (status === 'REJECTED') return 'Rejected';
  if (status === 'PENDING') return 'Pending';
  return 'On time';
}

function checkInAttemptPresentation(status: string) {
  if (status === 'COMPLETED') return { title: 'Check-in completed', icon: 'checkmark-circle-outline' as const, color: '#2B7655', background: '#EAF7EF' };
  if (status === 'TECHNICAL_FAILURE') return { title: 'Check-in issue', icon: 'warning-outline' as const, color: '#B54539', background: '#FFF0ED' };
  if (status === 'RETRY_REQUIRED' || status === 'NOT_COMPLETED') return { title: 'Check-in not completed', icon: 'refresh-circle-outline' as const, color: '#8F5A00', background: '#FFF7E5' };
  if (status === 'NONE') return { title: 'No check-in attempt recorded', icon: 'remove-circle-outline' as const, color: '#65758A', background: '#F2F5F8' };
  return { title: 'Check-in attempt received', icon: 'radio-button-on-outline' as const, color: '#345EA8', background: '#EDF4FF' };
}

export default function TraineeAttendanceControlPanelScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const blocked = session.isViewAsActive || isViewAsEmployeePreview() || (session as any).isShowcaseActive === true;
  const fallback = useMemo(() => ({ name: 'EducatorHub', params: { user } }), [user]);
  const [dateKey, setDateKey] = useState('');
  const [report, setReport] = useState<TraineeAttendanceDayReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [editing, setEditing] = useState<TraineeAttendanceSession | null>(null);
  const [checkInText, setCheckInText] = useState('');
  const [checkOutText, setCheckOutText] = useState('');
  const [timePickerTarget, setTimePickerTarget] = useState<TimePickerTarget>(null);
  const correctionRequiresCheckout = !!editing && ['CHECKED_OUT', 'EARLY_LEAVE_APPROVED', 'AUTO_CHECKED_OUT', 'ABSENT'].includes(editing.status);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('daily');
  const [latenessBusy, setLatenessBusy] = useState('');
  const [latenessError, setLatenessError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchResults, setSearchResults] = useState<AttendanceControlTraineeSearchResult[]>([]);
  const [selectedTrainee, setSelectedTrainee] = useState<AttendanceControlTraineeSearchResult | null>(null);
  const [reportFromDate, setReportFromDate] = useState('');
  const [reportToDate, setReportToDate] = useState('');
  const [rangeCalendarOpen, setRangeCalendarOpen] = useState(false);
  const [historyReport, setHistoryReport] = useState<TraineeAttendanceHistoryReport | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationError, setVerificationError] = useState('');

  const load = useCallback(async (requestedDate: string | undefined = undefined, refresh = false) => {
    if (blocked) { setLoading(false); return; }
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const targetDate = requestedDate === undefined ? dateKey : requestedDate;
      const result = await loadTraineeAttendanceDayReport(targetDate);
      setReport(result);
      setDateKey(result.dateKey);
    } catch (loadError: any) {
      console.log('Attendance control load error:', loadError); setError('Attendance report is unavailable right now.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [blocked, dateKey]);

  useEffect(() => { void load(''); }, []); // callable resolves Riyadh today
  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => { if (dateKey) void load(dateKey, true); });
    return () => unsubscribe?.();
  }, [dateKey, load, navigation]);

  useEffect(() => {
    if (!dateKey || reportToDate) return;
    setReportToDate(dateKey);
    setReportFromDate(addDaysKey(dateKey, -29));
  }, [dateKey, reportToDate]);

  const summary = report?.summary;
  const rows = report?.rows || [];

  async function reviewLateness(row: TraineeAttendanceSession, decision: 'accept' | 'reject') {
    if (latenessBusy) return;
    const key = `${row.sessionId}:${decision}`;
    setLatenessBusy(key);
    setLatenessError('');
    try {
      const result = await decideTraineeAttendanceLateness({
        dateKey: row.date,
        sessionId: row.sessionId,
        expectedRevision: row.revision,
        decision,
        clientRequestId: `lateness_${decision}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
      });
      setReport((current) => current ? {
        ...current,
        rows: current.rows.map((item) => item.sessionId === result.sessionId ? {
          ...item,
          revision: result.revision,
          actualLateMinutes: result.actualLateMinutes,
          countedLateMinutes: result.countedLateMinutes,
          latenessReviewStatus: result.latenessReviewStatus,
          lateJustification: result.lateJustification,
          latenessReviewedAtMs: result.latenessReviewedAtMs,
          latenessReviewedByEmployeeId: result.latenessReviewedByEmployeeId,
          latenessReviewedByName: result.latenessReviewedByName,
        } : item),
      } : current);
      setHistoryReport((current) => current ? {
        ...current,
        summary: {
          ...current.summary,
          acceptedLateness: current.rows.filter((item) => item.sessionId === result.sessionId ? result.latenessReviewStatus === 'ACCEPTED' : item.latenessReviewStatus === 'ACCEPTED').length,
          rejectedLateness: current.rows.filter((item) => item.sessionId === result.sessionId ? result.latenessReviewStatus === 'REJECTED' : item.latenessReviewStatus === 'REJECTED').length,
          pendingLateness: current.rows.filter((item) => item.actualLateMinutes > 0 && (item.sessionId === result.sessionId ? result.latenessReviewStatus === 'PENDING' : item.latenessReviewStatus === 'PENDING')).length,
          countedLateMinutes: current.rows.reduce((sum, item) => sum + (item.sessionId === result.sessionId ? result.countedLateMinutes : item.countedLateMinutes), 0),
        },
        rows: current.rows.map((item) => item.sessionId === result.sessionId ? { ...item, countedLateMinutes: result.countedLateMinutes, latenessReviewStatus: result.latenessReviewStatus, lateJustification: result.lateJustification } : item),
      } : current);
    } catch (actionError: any) {
      console.log('Lateness review error:', actionError); setLatenessError('Could not update lateness review.');
    } finally {
      setLatenessBusy('');
    }
  }

  async function runTraineeSearch() {
    const query = searchText.trim();
    if (query.length < 2 || searching) {
      if (query.length < 2) setSearchError('Enter at least 2 characters.');
      return;
    }
    setSearching(true);
    setSearchError('');
    setHistoryError('');
    try {
      const result = await searchAttendanceControlTrainees(query);
      setSearchResults(result.results);
      if (!result.results.length) setSearchError('No matching orientee found.');
    } catch (searchFailure: any) {
      setSearchResults([]);
      console.log('Attendance orientee search error:', searchFailure); setSearchError('Could not search orientees.');
    } finally {
      setSearching(false);
    }
  }

  async function generateTraineeReport() {
    if (!selectedTrainee || historyLoading) return;
    const days = rangeDaysInclusive(reportFromDate, reportToDate);
    if (!days) { setHistoryError('Choose a valid date range.'); return; }
    if (days > 366) { setHistoryError('Choose up to 366 days.'); return; }
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const result = await loadTraineeAttendanceHistoryReport({
        employeeId: selectedTrainee.employeeId,
        fromDate: reportFromDate,
        toDate: reportToDate,
      });
      setHistoryReport(result);
    } catch (historyFailure: any) {
      setHistoryReport(null);
      console.log('Attendance history error:', historyFailure); setHistoryError('Could not load orientee history.');
    } finally {
      setHistoryLoading(false);
    }
  }

  function openEdit(row: TraineeAttendanceSession) {
    setEditing(row);
    setCheckInText(clockValue(row.checkInAtMs));
    setCheckOutText(clockValue(row.checkOutAtMs));
    setTimePickerTarget(null);
    setNote('');
    setEditError('');
  }

  function closeEdit() {
    if (saving) return;
    if (timePickerTarget) {
      setTimePickerTarget(null);
      return;
    }
    setEditing(null);
    setNote('');
    setEditError('');
  }

  function handleTimeChange(target: Exclude<TimePickerTarget, null>, event: any, selected?: Date) {
    if (Platform.OS !== 'ios') setTimePickerTarget(null);
    if (event?.type === 'dismissed' || !selected) return;
    const next = timeFromDate(selected);
    if (target === 'checkIn') setCheckInText(next);
    else setCheckOutText(next);
    setEditError('');
  }

  async function updateVerificationMode(operation: 'check_in' | 'check_out', mode: AttendanceVerificationMode) {
    const current = report?.verificationSettings;
    const currentMode = operation === 'check_in' ? (current?.checkInMode || current?.mode) : (current?.checkOutMode || current?.mode);
    if (!current?.canManage || Number(current.contractVersion || 0) < 2 || verificationBusy || currentMode === mode) return;
    setVerificationBusy(true);
    setVerificationError('');
    try {
      const result = await setTraineeAttendanceVerificationMode(operation, mode, `attendance_verification_${operation}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
      setReport((value) => value ? { ...value, verificationSettings: result.settings } : value);
    } catch (modeError: any) {
      console.log('Attendance verification error:', modeError); setVerificationError('Could not update attendance verification.');
    } finally {
      setVerificationBusy(false);
    }
  }

  async function saveCorrection() {
    if (!editing || saving) return;
    const checkInDate = riyadhDateKey(editing.scheduledStartMs);
    const checkOutDate = riyadhDateKey(editing.scheduledEndMs);
    const checkInAtMs = parseClock(checkInDate, checkInText);
    const checkOutAtMs = checkOutText.trim() ? parseClock(checkOutDate, checkOutText) : 0;
    if (!checkInAtMs) { setEditError('Select a check-in time.'); return; }
    if (correctionRequiresCheckout && !checkOutText.trim()) { setEditError('Select a check-out time for this completed attendance record.'); return; }
    if (checkOutText.trim() && !checkOutAtMs) { setEditError('Select a valid check-out time.'); return; }
    if (!note.trim()) { setEditError('Correction Note is required.'); return; }
    setSaving(true);
    setEditError('');
    try {
      await correctTraineeAttendance({
        dateKey: editing.date,
        sessionId: editing.sessionId,
        expectedRevision: editing.revision,
        checkInAtMs,
        checkOutAtMs: checkOutAtMs || undefined,
        note: note.trim(),
        clientRequestId: `attendance_correction_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
      });
      setEditing(null);
      setTimePickerTarget(null);
      setNote('');
      setHistoryReport(null);
      setHistoryError('');
      await load(dateKey, true);
    } catch (saveError: any) {
      console.log('Attendance correction error:', saveError); setEditError('Could not save attendance correction.');
    } finally {
      setSaving(false);
    }
  }

  if (blocked) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <View style={styles.blocked}>
          <View style={styles.blockedIcon}><Ionicons name="shield-outline" size={31} color={appearanceColor(colors.coral, 'accent')} /></View>
          <Text style={styles.blockedTitle}>Attendance Control unavailable</Text>
          <Text style={styles.blockedText}>Available after exiting View As.</Text>
          <TouchableOpacity style={styles.blockedBack} onPress={() => goBackOrFallback(navigation, fallback)}>
            <Ionicons name="arrow-back" size={17} color="#FFFFFF" />
            <Text style={styles.blockedBackText}>Back to Educator Hub</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(dateKey, true)} tintColor={appearanceColor(colors.coral, 'accent')} />}
        showsVerticalScrollIndicator={false}
      >
        <ControlHero
          summary={summary}
          onBack={() => goBackOrFallback(navigation, fallback)}
        />

        <View style={styles.workspaceTabs}>
          <TouchableOpacity style={[styles.workspaceTab, workspaceMode === 'daily' && styles.workspaceTabActive]} onPress={() => setWorkspaceMode('daily')} activeOpacity={0.86}>
            <Ionicons name="today-outline" size={16} color={workspaceMode === 'daily' ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} />
            <Text style={[styles.workspaceTabText, workspaceMode === 'daily' && styles.workspaceTabTextActive]}>Daily</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.workspaceTab, workspaceMode === 'trainee' && styles.workspaceTabActive]} onPress={() => setWorkspaceMode('trainee')} activeOpacity={0.86}>
            <Ionicons name="analytics-outline" size={16} color={workspaceMode === 'trainee' ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} />
            <Text style={[styles.workspaceTabText, workspaceMode === 'trainee' && styles.workspaceTabTextActive]}>Orientee Report</Text>
          </TouchableOpacity>
        </View>

        {!!report?.verificationSettings ? (
          <VerificationModeCard
            settings={report.verificationSettings}
            busy={verificationBusy}
            error={verificationError}
            onChange={(operation, nextMode) => void updateVerificationMode(operation, nextMode)}
          />
        ) : null}

        {workspaceMode === 'daily' ? <>
        <View style={styles.dateCard}>
          <TouchableOpacity style={styles.dateMain} onPress={() => setCalendarOpen(true)} activeOpacity={0.87} accessibilityRole="button" accessibilityLabel="Choose attendance report date">
            <View style={styles.dateIcon}><Ionicons name="calendar-outline" size={20} color={appearanceColor(colors.coral, 'accent')} /></View>
            <View style={styles.dateCopy}>
              <Text style={styles.dateKicker}>REPORT DATE</Text>
              <Text style={styles.dateTitle}>{displayDate(dateKey)}</Text>
                          </View>
            <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.todayButton}
            onPress={() => void load('')}
            activeOpacity={0.84}
            accessibilityRole="button"
            accessibilityLabel="Open today attendance report"
          >
            <Text style={styles.todayText}>Today</Text>
          </TouchableOpacity>
        </View>

        {loading && !report ? (
          <View style={styles.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /><Text style={styles.loadingText}>Loading attendance report</Text></View>
        ) : error ? (
          <View style={styles.errorCard}>
            <View style={styles.errorIcon}><Ionicons name="alert-circle-outline" size={24} color={appearanceColor(colors.coral, 'accent')} /></View>
            <Text style={styles.errorTitle}>Report unavailable</Text>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => void load(dateKey)}><Text style={styles.retryText}>Try Again</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <AdaptiveGrid minItemWidth={104} maxColumns={3} gap={8} style={styles.summaryGrid}>
              <Metric label="Scheduled" value={summary?.scheduled || summary?.expected || 0} tone="navy" />
              <Metric label="Present" value={summary?.present || 0} tone="sage" />
              <Metric label="Absent" value={summary?.absent || 0} tone="coral" />
              <Metric label="Auto checkout" value={summary?.autoCheckout || 0} tone="amber" />
              <Metric label="Event adjusted" value={summary?.eventAdjusted || 0} tone="blue" />
              <Metric label="Early Leave" value={summary?.earlyLeave || 0} tone="coral" />
              <Metric label="Attempted" value={summary?.attempted || 0} tone="blue" />
              <Metric label="Check-in issues" value={summary?.technicalFailures || 0} tone="amber" />
            </AdaptiveGrid>

            {report?.attemptMonitorAvailable === false ? (
              <View style={styles.attemptMonitorNotice}><Ionicons name="cloud-offline-outline" size={16} color={appearanceColor("#8F5A00", 'warning')} /><Text style={styles.attemptMonitorNoticeText}>Check-in attempts are temporarily unavailable.</Text></View>
            ) : report?.attemptMonitorTruncated ? (
              <View style={styles.attemptMonitorNotice}><Ionicons name="information-circle-outline" size={16} color={appearanceColor("#8F5A00", 'warning')} /><Text style={styles.attemptMonitorNoticeText}>Check-in attempt history is limited for this date.</Text></View>
            ) : null}

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>Orientees</Text>
                <Text style={styles.sectionSubtitle}>{rows.length} attendance record{rows.length === 1 ? '' : 's'} for this date</Text>
              </View>
              <View style={styles.sectionBadge}><Text style={styles.sectionBadgeText}>{rows.length}</Text></View>
            </View>

            {!!latenessError && <View style={styles.inlineError}><Ionicons name="alert-circle-outline" size={16} color={appearanceColor("#B9443A", 'danger')} /><Text style={styles.inlineErrorText}>{latenessError}</Text></View>}
            {rows.length ? rows.map((row) => <AttendanceRow key={row.sessionId} row={row} onEdit={() => openEdit(row)} onLatenessDecision={(decision) => void reviewLateness(row, decision)} latenessBusy={latenessBusy.startsWith(`${row.sessionId}:`)} />) : <EmptyBox title="No orientee duties" subtitle="No expected orientee attendance was found for this date." />}
          </>
        )}
        </> : (
          <TraineeReportWorkspace
            searchText={searchText}
            onSearchTextChange={(value) => { setSearchText(value); setSearchError(''); }}
            onSearch={() => void runTraineeSearch()}
            searching={searching}
            searchError={searchError}
            searchResults={searchResults}
            selectedTrainee={selectedTrainee}
            onSelectTrainee={(item) => { setSelectedTrainee(item); setSearchResults([]); setHistoryReport(null); setHistoryError(''); }}
            fromDate={reportFromDate}
            toDate={reportToDate}
            onOpenRange={() => setRangeCalendarOpen(true)}
            onGenerate={() => void generateTraineeReport()}
            loading={historyLoading}
            error={historyError}
            report={historyReport}
          />
        )}
      </ScrollView>

      <Modal visible={calendarOpen} transparent animationType="fade" onRequestClose={() => setCalendarOpen(false)}>
        <View style={styles.calendarBackdrop}>
          <View style={styles.calendarSheet}>
            <DutySyncDateRangeCalendar
              key={`attendance-report-date:${dateKey}`}
              mode="single"
              title="Attendance Report Date"
              subtitle="Choose a date."
              singleLabel="Report date"
              singleDate={dateKey ? dateFromKey(dateKey) : undefined}
              fallbackDate={dateKey ? dateFromKey(dateKey) : new Date()}
              applyLabel="Open Report"
              onApplyDate={(date) => {
                const next = dateToKey(date);
                setCalendarOpen(false);
                void load(next);
              }}
              onClose={() => setCalendarOpen(false)}
            />
          </View>
        </View>
      </Modal>

      <Modal visible={rangeCalendarOpen} transparent animationType="fade" onRequestClose={() => setRangeCalendarOpen(false)}>
        <View style={styles.calendarBackdrop}>
          <View style={styles.calendarSheet}>
            <DutySyncDateRangeCalendar
              key={`attendance-trainee-range:${reportFromDate}:${reportToDate}`}
              mode="range"
              title="Orientee Report Range"
              subtitle="Choose the reporting period."
              startDate={reportFromDate ? dateFromKey(reportFromDate) : undefined}
              endDate={reportToDate ? dateFromKey(reportToDate) : undefined}
              fallbackDate={reportToDate ? dateFromKey(reportToDate) : new Date()}
              initialField="start"
              startLabel="From"
              endLabel="To"
              applyLabel="Apply Range"
              onApplyRange={(startDate, endDate) => {
                setReportFromDate(dateToKey(startDate));
                setReportToDate(dateToKey(endDate));
                setRangeCalendarOpen(false);
                setHistoryReport(null);
                setHistoryError('');
              }}
              onClose={() => setRangeCalendarOpen(false)}
            />
          </View>
        </View>
      </Modal>

      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={closeEdit}>
        <KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <View style={styles.modalIcon}><Ionicons name="create-outline" size={21} color={appearanceColor(colors.coral, 'accent')} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalKicker}>ATTENDANCE CORRECTION</Text>
                <Text style={styles.modalTitle} numberOfLines={1}>{editing?.traineeName}</Text>
                <Text style={styles.modalMeta}>{editing ? `${editing.area.toUpperCase()} \u00B7 ${editing.startTime}\u2013${editing.endTime}` : ''}</Text>
              </View>
              <TouchableOpacity style={styles.modalClose} hitSlop={4} onPress={closeEdit} disabled={saving} accessibilityRole="button" accessibilityLabel="Close attendance correction">
                <Ionicons name="close" size={20} color={appearanceColor(colors.text, 'text')} />
              </TouchableOpacity>
            </View>

            <Text style={styles.formSectionLabel}>CORRECTED TIMES</Text>
            <View style={styles.timeRow}>
              <TimePickerField label="Check in *" value={checkInText} icon="enter-outline" onPress={() => setTimePickerTarget('checkIn')} />
              <TimePickerField label={correctionRequiresCheckout ? "Check out *" : "Check out"} value={checkOutText} icon="exit-outline" onPress={() => setTimePickerTarget('checkOut')} onClear={!correctionRequiresCheckout && checkOutText ? () => { setCheckOutText(''); setEditError(''); } : undefined} />
            </View>

            {!!timePickerTarget && (
              <View style={styles.timePickerPanel}>
                <View style={styles.timePickerHead}>
                  <View>
                    <Text style={styles.timePickerKicker}>{timePickerTarget === 'checkIn' ? 'CHECK IN' : 'CHECK OUT'}</Text>
                    <Text style={styles.timePickerTitle}>Select time</Text>
                  </View>
                  {Platform.OS === 'ios' ? (
                    <TouchableOpacity style={styles.timePickerDone} onPress={() => setTimePickerTarget(null)}><Text style={styles.timePickerDoneText}>Done</Text></TouchableOpacity>
                  ) : null}
                </View>
                <DateTimePicker
                  value={timePickerDate(timePickerTarget === 'checkIn' ? checkInText : checkOutText, timePickerTarget === 'checkIn' ? (editing?.startTime || '07:00') : (editing?.endTime || '19:00'))}
                  mode="time"
                  is24Hour
                  minuteInterval={1}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(event: any, selected?: Date) => handleTimeChange(timePickerTarget, event, selected)}
                />
              </View>
            )}

            <Text style={styles.formSectionLabel}>Correction Note *</Text>
            <TextInput
              value={note}
              onChangeText={(value) => { setNote(value); if (value.trim()) setEditError(''); }}
              placeholder="Add a clear correction note"
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
              multiline
              maxLength={500}
              textAlignVertical="top"
              style={styles.noteInput}
            />
            <View style={styles.noteMeta}><Text style={styles.noteHint}>Required note</Text><Text style={styles.noteCount}>{note.length}/500</Text></View>

            {!!editing?.earlyLeaveNote && (
              <View style={styles.earlyNote}>
                <View style={styles.earlyNoteIcon}><Ionicons name="time-outline" size={16} color={appearanceColor("#A65338", 'warning')} /></View>
                <View style={{ flex: 1 }}><Text style={styles.earlyNoteLabel}>EARLY LEAVE NOTE</Text><Text style={styles.earlyNoteText}>{editing.earlyLeaveNote}</Text></View>
              </View>
            )}

            {!!editError && <View style={styles.editError}><Ionicons name="alert-circle-outline" size={16} color={appearanceColor("#B9443A", 'danger')} /><Text style={styles.editErrorText}>{editError}</Text></View>}

            <TouchableOpacity style={[styles.saveButton, (saving || !note.trim() || !checkInText || (correctionRequiresCheckout && !checkOutText)) && styles.disabled]} onPress={() => void saveCorrection()} disabled={saving || !note.trim() || !checkInText || (correctionRequiresCheckout && !checkOutText)}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <><Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" /><Text style={styles.saveText}>Save Correction</Text></>}
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelButton} onPress={closeEdit} disabled={saving}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
            </View>
          </ScrollView>
        </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function ControlHero({ summary, onBack }: { summary?: TraineeAttendanceDayReport['summary']; onBack: () => void }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  return (
    <LinearGradient colors={['#071C38', '#292953', '#3B326E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, compact && styles.heroCompact]}>
      <View pointerEvents="none" style={styles.heroOrbA} />
      <View pointerEvents="none" style={styles.heroOrbB} />
      <View style={styles.heroTop}>
        <TouchableOpacity style={styles.heroBack} onPress={onBack} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel="Back to Educator Hub"><Ionicons name="arrow-back" size={21} color="#FFFFFF" /></TouchableOpacity>
        <View style={styles.heroPill}><View style={styles.heroPillDot} /><Text style={styles.heroPillText}>EDUCATOR CONTROL</Text></View>
        <View style={styles.heroSpacer} />
      </View>
      <View style={styles.heroMain}>
        <View style={styles.heroCopy}>
          <Text style={styles.heroEyebrow}>ORIENTEE ATTENDANCE</Text>
          <Text style={[styles.heroTitle, compact && styles.heroTitleCompact]}>Attendance Control</Text>
          <Text style={styles.heroSubtitle}>Daily attendance and corrections.</Text>
        </View>
        <AttendanceControlGraphic />
      </View>
      <View style={styles.heroSignalStrip}>
        <View style={styles.heroSignal}><Ionicons name="people-outline" size={15} color="#D9E7F7" /><Text style={styles.heroSignalText}>{summary?.expected || 0} expected</Text></View>
        <View style={styles.heroSignalDivider} />
        <View style={styles.heroSignal}><View style={styles.liveDot} /><Text style={styles.heroSignalText}>{summary?.checkedIn || 0} on duty</Text></View>
        <View style={styles.heroSignalDivider} />
        <View style={styles.heroSignal}><Ionicons name="checkmark-circle-outline" size={15} color="#A8E9C4" /><Text style={styles.heroSignalText}>{summary?.completed || 0} complete</Text></View>
      </View>
    </LinearGradient>
  );
}

function VerificationModeCard({
  settings,
  busy,
  error,
  onChange,
}: {
  settings: NonNullable<TraineeAttendanceDayReport['verificationSettings']>;
  busy: boolean;
  error: string;
  onChange: (operation: 'check_in' | 'check_out', mode: AttendanceVerificationMode) => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const checkInMode = settings.checkInMode || (settings.mode === 'DIRECT' ? 'DIRECT' : 'QR');
  const checkOutMode = settings.checkOutMode || (settings.mode === 'DIRECT' ? 'DIRECT' : 'QR');
  const contractReady = Number(settings.contractVersion || 0) >= 2;
  const modeLabel = (mode: AttendanceVerificationMode) => mode === 'DIRECT' ? 'Direct' : mode === 'QR' ? 'QR' : 'Random';
  const modeIcon = (mode: AttendanceVerificationMode) => mode === 'DIRECT' ? 'phone-portrait-outline' as const : mode === 'QR' ? 'qr-code-outline' as const : 'shuffle-outline' as const;

  const renderOperation = (operation: 'check_in' | 'check_out', label: string, mode: AttendanceVerificationMode) => (
    <View style={styles.verificationOperation}>
      <View style={styles.verificationOperationHead}>
        <View style={styles.verificationOperationTitleRow}>
          <Ionicons name={operation === 'check_in' ? 'log-in-outline' : 'log-out-outline'} size={16} color={appearanceColor(colors.navy, 'text')} />
          <Text style={styles.verificationOperationTitle}>{label}</Text>
        </View>
        <View style={styles.verificationOperationBadge}>
          <Ionicons name={modeIcon(mode)} size={13} color={appearanceColor("#4B4E73", 'secondary')} />
          <Text style={styles.verificationOperationBadgeText}>{modeLabel(mode)}</Text>
        </View>
      </View>

      {settings.canManage && contractReady ? (
        <View style={styles.verificationOptions}>
          {(['DIRECT', 'QR', 'RANDOM'] as AttendanceVerificationMode[]).map((option) => {
            const active = mode === option;
            return (
              <TouchableOpacity
                key={`${operation}:${option}`}
                style={[styles.verificationOption, active && styles.verificationOptionActive]}
                onPress={() => onChange(operation, option)}
                disabled={busy}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel={`${label} ${modeLabel(option)} verification`}
              >
                <Ionicons name={modeIcon(option)} size={14} color={active ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} />
                <Text style={[styles.verificationOptionText, active && styles.verificationOptionTextActive]}>{modeLabel(option)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <Text style={styles.verificationReadOnly}>{mode === 'DIRECT' ? 'No QR needed.' : mode === 'QR' ? 'QR required.' : 'Method varies.'}</Text>
      )}
    </View>
  );

  return (
    <View style={styles.verificationCard}>
      <View style={styles.verificationTop}>
        <View style={[styles.verificationIcon, styles.verificationIconQr]}>
          <Ionicons name="shield-checkmark-outline" size={20} color={appearanceColor("#5A45B8", 'violet')} />
        </View>
        <View style={styles.verificationCopy}>
          <Text style={styles.verificationKicker}>ATTENDANCE METHOD</Text>
          <Text style={styles.verificationTitle}>Attendance method</Text>
          <Text style={styles.verificationText}>Choose how orientees check in and out.</Text>
        </View>
        {busy ? <ActivityIndicator size="small" color={appearanceColor(colors.coral, 'accent')} /> : null}
      </View>

      {!contractReady && settings.canManage ? (
        <View style={styles.verificationUpgradeNotice}>
          <Ionicons name="sync-outline" size={15} color={appearanceColor("#8F5A00", 'warning')} />
          <Text style={styles.verificationUpgradeText}>Method selection is temporarily unavailable.</Text>
        </View>
      ) : null}

      <View style={styles.verificationOperations}>
        {renderOperation('check_in', 'Check In', checkInMode)}
        {renderOperation('check_out', 'Check Out', checkOutMode)}
      </View>

      {!!settings.updatedByName && settings.updatedAtMs > 0 ? (
        <Text style={styles.verificationMeta}>Last changed by {settings.updatedByName} · {formatAttendanceTime(settings.updatedAtMs)}</Text>
      ) : null}
      {!!error ? <Text style={styles.verificationError}>{error}</Text> : null}
    </View>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone: 'navy' | 'blue' | 'sage' | 'coral' | 'amber' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const tones = {
    navy: { bg: '#F4F7FB', icon: '#E7EDF5', fg: colors.navy, glyph: 'people-outline' as const },
    blue: { bg: '#EFF6FD', icon: '#E1EEF9', fg: '#345EA8', glyph: 'pulse-outline' as const },
    sage: { bg: '#F0F8F3', icon: '#E2F2E8', fg: '#2B7655', glyph: 'checkmark-circle-outline' as const },
    coral: { bg: '#FFF4F0', icon: '#FFE5DD', fg: '#B54539', glyph: 'time-outline' as const },
    amber: { bg: '#FFF8EA', icon: '#FFF0CD', fg: '#8F5A00', glyph: 'hourglass-outline' as const },
  };
  const config = tones[tone];
  return (
      <View style={[styles.metric, { backgroundColor: appearance.color(config.bg, tone === 'navy' ? 'elevated' : tone === 'sage' ? 'successSoft' : tone === 'coral' ? 'dangerSoft' : tone === 'amber' ? 'warningSoft' : 'infoSoft') }]}>
      <View style={[styles.metricIcon, { backgroundColor: appearance.color(config.icon, tone === 'navy' ? 'surface' : tone === 'sage' ? 'successSoft' : tone === 'coral' ? 'dangerSoft' : tone === 'amber' ? 'warningSoft' : 'infoSoft') }]}><Ionicons name={config.glyph} size={15} color={appearance.color(config.fg, tone === 'navy' ? 'text' : tone === 'sage' ? 'success' : tone === 'coral' ? 'danger' : tone === 'amber' ? 'warning' : 'info')} /></View>
      <Text style={[styles.metricValue, { color: appearance.color(config.fg, tone === 'navy' ? 'text' : tone === 'sage' ? 'success' : tone === 'coral' ? 'danger' : tone === 'amber' ? 'warning' : 'info') }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function TimePickerField({ label, value, icon, onPress, onClear }: { label: string; value: string; icon: any; onPress: () => void; onClear?: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  return (
    <View style={styles.timeField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity style={styles.timeButton} onPress={onPress} activeOpacity={0.84} accessibilityRole="button">
        <View style={styles.timeButtonIcon}><Ionicons name={icon} size={16} color={appearanceColor(colors.coral, 'accent')} /></View>
        <Text style={[styles.timeButtonText, !value && styles.timeButtonPlaceholder]}>{value || 'Select time'}</Text>
        <Ionicons name="chevron-down" size={16} color={appearanceColor(colors.mutedText, 'secondary')} />
      </TouchableOpacity>
      {onClear ? <TouchableOpacity onPress={onClear} style={styles.clearTime}><Text style={styles.clearTimeText}>Clear check-out</Text></TouchableOpacity> : null}
    </View>
  );
}

function TraineeReportWorkspace({
  searchText,
  onSearchTextChange,
  onSearch,
  searching,
  searchError,
  searchResults,
  selectedTrainee,
  onSelectTrainee,
  fromDate,
  toDate,
  onOpenRange,
  onGenerate,
  loading,
  error,
  report,
}: {
  searchText: string;
  onSearchTextChange: (value: string) => void;
  onSearch: () => void;
  searching: boolean;
  searchError: string;
  searchResults: AttendanceControlTraineeSearchResult[];
  selectedTrainee: AttendanceControlTraineeSearchResult | null;
  onSelectTrainee: (item: AttendanceControlTraineeSearchResult) => void;
  fromDate: string;
  toDate: string;
  onOpenRange: () => void;
  onGenerate: () => void;
  loading: boolean;
  error: string;
  report: TraineeAttendanceHistoryReport | null;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const summary = report?.summary;
  const rows = report?.rows || [];
  return (
    <View>
      <LinearGradient colors={['#0B284D', '#2B315F', '#4A3971']} style={styles.reportHeroCard}>
        <View pointerEvents="none" style={styles.reportHeroOrb} />
        <View style={styles.reportHeroIcon}><Ionicons name="analytics-outline" size={21} color="#FFFFFF" /></View>
        <Text style={styles.reportHeroKicker}>ORIENTEE REPORT</Text>
        <Text style={styles.reportHeroTitle}>Attendance at a glance</Text>
        <Text style={styles.reportHeroSubtitle}>Search, choose a period, then generate the report.</Text>
      </LinearGradient>

      <View style={styles.searchCard}>
        <Text style={styles.searchLabel}>Find orientee</Text>
        <View style={styles.searchRow}>
          <View style={styles.searchInputShell}>
            <Ionicons name="search-outline" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
            <TextInput
              value={searchText}
              onChangeText={onSearchTextChange}
              onSubmitEditing={onSearch}
              placeholder="Name or Employee ID"
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
              style={styles.searchInput}
              returnKeyType="search"
              autoCapitalize="none"
            />
          </View>
          <TouchableOpacity style={[styles.searchButton, (searching || searchText.trim().length < 2) && styles.disabled]} onPress={onSearch} disabled={searching || searchText.trim().length < 2} activeOpacity={0.86}>
            {searching ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.searchButtonText}>Search</Text>}
          </TouchableOpacity>
        </View>
        {!!searchError && <Text style={styles.searchError}>{searchError}</Text>}
        {!!searchResults.length && (
          <View style={styles.searchResults}>
            {searchResults.map((item) => (
              <TouchableOpacity key={item.employeeId} style={styles.searchResultRow} onPress={() => onSelectTrainee(item)} activeOpacity={0.86}>
                <View style={styles.searchResultAvatar}><Text style={styles.searchResultAvatarText}>{item.employeeName.slice(0, 1).toUpperCase()}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.searchResultTitleRow}>
                    <Text style={styles.searchResultName} numberOfLines={1}>{item.employeeName}</Text>
                    {!!item.level && <View style={styles.levelPill}><Text style={styles.levelPillText}>{item.level}</Text></View>}
                  </View>
                  <Text style={styles.searchResultMeta}>{item.employeeId}{item.department ? ` \u00B7 ${item.department}` : ''}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={appearanceColor(colors.mutedText, 'secondary')} />
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {!!selectedTrainee && (
        <View style={styles.selectedTraineeCard}>
          <View style={styles.selectedTraineeAvatar}><Text style={styles.selectedTraineeAvatarText}>{selectedTrainee.employeeName.slice(0, 1).toUpperCase()}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.selectedTraineeKicker}>SELECTED ORIENTEE</Text>
            <View style={styles.selectedTraineeTitleRow}>
              <Text style={styles.selectedTraineeName} numberOfLines={1}>{selectedTrainee.employeeName}</Text>
              {!!selectedTrainee.level && <View style={styles.levelPillStrong}><Text style={styles.levelPillStrongText}>{selectedTrainee.level}</Text></View>}
            </View>
            <Text style={styles.selectedTraineeMeta}>{selectedTrainee.employeeId}{selectedTrainee.department ? ` \u00B7 ${selectedTrainee.department}` : ''}</Text>
          </View>
          <Ionicons name="checkmark-circle" size={24} color={appearanceColor(colors.sage, 'success')} />
        </View>
      )}

      <TouchableOpacity style={styles.rangeCard} onPress={onOpenRange} activeOpacity={0.86}>
        <View style={styles.rangeIcon}><Ionicons name="calendar-outline" size={19} color={appearanceColor(colors.coral, 'accent')} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.rangeKicker}>REPORT PERIOD</Text>
          <Text style={styles.rangeTitle}>{fromDate && toDate ? `${displayDate(fromDate)} \u2192 ${displayDate(toDate)}` : 'Choose date range'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={19} color={appearanceColor(colors.mutedText, 'secondary')} />
      </TouchableOpacity>

      <TouchableOpacity style={[styles.generateButton, (!selectedTrainee || !fromDate || !toDate || loading) && styles.disabled]} onPress={onGenerate} disabled={!selectedTrainee || !fromDate || !toDate || loading} activeOpacity={0.86}>
        {loading ? <ActivityIndicator color={appearanceColor(colors.navy, 'onFilledAction')} /> : <><Ionicons name="sparkles-outline" size={18} color={appearanceColor(colors.navy, 'onFilledAction')} /><Text style={styles.generateButtonText}>Generate Report</Text></>}
      </TouchableOpacity>

      {!!error && <View style={styles.inlineError}><Ionicons name="alert-circle-outline" size={16} color={appearanceColor("#B9443A", 'danger')} /><Text style={styles.inlineErrorText}>{error}</Text></View>}

      {!!report && (
        <>
          <AdaptiveGrid minItemWidth={104} maxColumns={3} gap={8} style={styles.reportSummaryGrid}>
            <ReportMetric label="Scheduled" value={summary?.scheduledShifts || 0} icon="calendar-outline" tone="navy" />
            <ReportMetric label="Present" value={summary?.present || 0} icon="checkmark-circle-outline" tone="sage" />
            <ReportMetric label="Absent" value={summary?.absent || 0} icon="close-circle-outline" tone="coral" />
            <ReportMetric label="Auto checkout" value={summary?.autoCheckouts || 0} icon="time-outline" tone="amber" />
            <ReportMetric label="Event adjusted" value={summary?.eventAdjustedShifts || 0} icon="swap-horizontal-outline" tone="purple" />
            <ReportMetric label="Attended" value={summary?.attendedShifts || 0} icon="checkmark-circle-outline" tone="sage" />
            <ReportMetric label="Late" value={summary?.lateOccurrences || 0} icon="time-outline" tone="coral" />
            <ReportMetric label="Late min" value={summary?.actualLateMinutes || 0} icon="timer-outline" tone="amber" />
            <ReportMetric label="Accepted" value={summary?.acceptedLateness || 0} icon="checkmark-done-outline" tone="sage" />
            <ReportMetric label="Rejected" value={summary?.rejectedLateness || 0} icon="close-circle-outline" tone="coral" />
            <ReportMetric label="Pending" value={summary?.pendingLateness || 0} icon="hourglass-outline" tone="amber" />
            <ReportMetric label="Counted min" value={summary?.countedLateMinutes || 0} icon="calculator-outline" tone="navy" />
            <ReportMetric label="Early Leave" value={summary?.earlyLeaveOccurrences || 0} icon="exit-outline" tone="purple" />
            <ReportMetric label="Early Leave min" value={summary?.earlyLeaveMinutes || 0} icon="stopwatch-outline" tone="purple" />
          </AdaptiveGrid>

          <View style={styles.sectionHeading}>
            <View><Text style={styles.sectionTitle}>Attendance history</Text><Text style={styles.sectionSubtitle}>{rows.length} recorded shift{rows.length === 1 ? '' : 's'}</Text></View>
            <View style={styles.sectionBadge}><Text style={styles.sectionBadgeText}>{rows.length}</Text></View>
          </View>
          {rows.length ? rows.map((row) => <HistoryRow key={row.sessionId} row={row} />) : <EmptyBox title="No attendance records" subtitle="No attendance was recorded in this period." />}
        </>
      )}
    </View>
  );
}

function ReportMetric({ label, value, icon, tone }: { label: string; value: number; icon: any; tone: 'navy' | 'sage' | 'coral' | 'amber' | 'purple' }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const tones = {
    navy: { bg: '#F4F7FB', fg: colors.navy },
    sage: { bg: '#F0F8F3', fg: '#2B7655' },
    coral: { bg: '#FFF4F0', fg: '#B54539' },
    amber: { bg: '#FFF8EA', fg: '#8F5A00' },
    purple: { bg: '#F5F2FF', fg: colors.purple },
  };
  const config = tones[tone];
  return <View style={[styles.reportMetric, { backgroundColor: appearance.color(config.bg, tone === 'navy' ? 'elevated' : tone === 'sage' ? 'successSoft' : tone === 'coral' ? 'dangerSoft' : tone === 'amber' ? 'warningSoft' : 'violetSoft') }]}><Ionicons name={icon} size={16} color={appearance.color(config.fg, tone === 'navy' ? 'text' : tone === 'sage' ? 'success' : tone === 'coral' ? 'danger' : tone === 'amber' ? 'warning' : 'violet')} /><Text style={[styles.reportMetricValue, { color: appearance.color(config.fg, tone === 'navy' ? 'text' : tone === 'sage' ? 'success' : tone === 'coral' ? 'danger' : tone === 'amber' ? 'warning' : 'violet') }]}>{value}</Text><Text style={styles.reportMetricLabel}>{label}</Text></View>;
}

function breakDurationLabel(valueMs: number) {
  const totalSeconds = Math.max(0, Math.round(Number(valueMs || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes} min`;
}

function BreakTimeline({ breaks, usedMs, active = false }: { breaks?: Array<{ id: string; startedAtMs: number; endedAtMs: number; durationMs: number; autoEnded: boolean }>; usedMs?: number; active?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const entries = Array.isArray(breaks) ? breaks : [];
  const totalUsedMs = Math.max(0, Number(usedMs || 0));
  return (
    <View style={[styles.breakTimeline, active && styles.breakTimelineActive]}>
      <View style={styles.breakTimelineHead}>
        <View style={[styles.breakTimelineIcon, active && styles.breakTimelineIconActive]}><Ionicons name={active ? 'hourglass-outline' : 'cafe-outline'} size={16} color={active ? '#FFFFFF' : appearanceColor('#5A45B8', 'violet')} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.breakTimelineTitle}>{active ? 'Break in progress' : 'Breaks'}</Text>
          <Text style={styles.breakTimelineMeta}>{breakDurationLabel(totalUsedMs)} used · {entries.length} break{entries.length === 1 ? '' : 's'}</Text>
        </View>
        <View style={styles.breakTimelineTotal}><Text style={styles.breakTimelineTotalValue}>{Math.min(60, Math.floor(totalUsedMs / 60000))}</Text><Text style={styles.breakTimelineTotalLabel}>MIN</Text></View>
      </View>
      {entries.length ? (
        <View style={styles.breakTimelineList}>
          {entries.map((item, index) => {
            const ongoing = !item.endedAtMs;
            return (
              <View key={item.id || `break-${index}`} style={styles.breakTimelineRow}>
                <Text style={styles.breakTimelineIndex}>B{index + 1}</Text>
                <Text style={styles.breakTimelineTimes}>{formatAttendanceTime(item.startedAtMs)} {'→'} {ongoing ? 'Now' : formatAttendanceTime(item.endedAtMs)}</Text>
                <Text style={[styles.breakTimelineDuration, ongoing && styles.breakTimelineDurationActive]}>{ongoing ? 'ON BREAK' : breakDurationLabel(item.durationMs)}</Text>
              </View>
            );
          })}
        </View>
      ) : (
        <Text style={styles.breakTimelineEmpty}>No break recorded</Text>
      )}
    </View>
  );
}

function HistoryRow({ row }: { row: TraineeAttendanceHistoryRow }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const late = row.actualLateMinutes > 0;
  const justification = String(row.lateJustification || '').trim();
  return (
    <View style={styles.historyCard}>
      <View style={styles.historyTop}>
        <View style={styles.historyDateIcon}><Ionicons name="calendar-outline" size={16} color={appearanceColor(colors.purple, 'violet')} /></View>
        <View style={{ flex: 1 }}><Text style={styles.historyDate}>{displayDate(row.date)}</Text><Text style={styles.historyMeta}>{row.area.toUpperCase()} {'·'} {row.shift === 'night' ? 'Night' : 'Day'}{row.shiftCode ? ` · ${row.shiftCode}` : ''}</Text></View>
        {late ? <View style={[styles.lateStatusPill, row.latenessReviewStatus === 'ACCEPTED' && styles.lateStatusAccepted, row.latenessReviewStatus === 'REJECTED' && styles.lateStatusRejected]}><Text style={[styles.lateStatusText, row.latenessReviewStatus === 'ACCEPTED' && styles.lateStatusTextAccepted, row.latenessReviewStatus === 'REJECTED' && styles.lateStatusTextRejected]}>{latenessStatusLabel(row.latenessReviewStatus)}</Text></View> : null}
      </View>
      <View style={styles.historyStats}>
        <TimeStat label="CHECK IN" value={row.checkInAtMs ? formatAttendanceTime(row.checkInAtMs) : '\u2014'} />
        <TimeStat label="CHECK OUT" value={row.autoCheckoutOccurred && !row.checkOutAtMs ? 'Auto' : row.checkOutAtMs ? formatAttendanceTime(row.checkOutAtMs) : '\u2014'} />
        <TimeStat label="LATE" value={late ? `${row.actualLateMinutes} min` : '\u2014'} />
      </View>
      <BreakTimeline breaks={row.breaks} usedMs={row.breakUsedMs} active={!!row.breaks?.some((item) => !item.endedAtMs)} />
      {late ? <View style={styles.historyLateLine}><Text style={styles.historyLateKey}>Counted</Text><Text style={styles.historyLateValue}>{row.countedLateMinutes} min</Text><View style={styles.historyJustificationBlock}><Text style={styles.historyJustificationLabel}>Justification</Text><Text style={[styles.historyJustification, !justification && styles.historyJustificationEmpty]} numberOfLines={3}>{justification || 'No justification recorded'}</Text></View></View> : null}
      {row.status === 'EARLY_LEAVE_APPROVED' ? <View style={styles.historyEarlyLine}><Ionicons name="exit-outline" size={15} color={appearanceColor("#A65338", 'warning')} /><Text style={styles.historyEarlyText}>Early Leave {'·'} {row.earlyLeaveMinutes} min</Text></View> : null}
      {row.autoCheckoutOccurred ? <View style={styles.historyEarlyLine}><Ionicons name="time-outline" size={15} color={appearanceColor("#8F5A00", 'warning')} /><Text style={styles.historyEarlyText}>Auto checkout · No checkout recorded</Text></View> : null}
      {!!row.eventContext ? <View style={styles.historyEarlyLine}><Ionicons name="calendar-outline" size={15} color={appearanceColor(colors.purple, 'violet')} /><Text style={styles.historyEarlyText}>{row.eventContext.eventTypeLabel}{row.eventContext.impactKind === 'code_change' && row.baseShiftCode !== row.shiftCode ? ` · ${row.baseShiftCode} → ${row.shiftCode}` : ''}</Text></View> : null}
    </View>
  );
}

function AttendanceRow({ row, onEdit, onLatenessDecision, latenessBusy }: { row: TraineeAttendanceSession; onEdit: () => void; onLatenessDecision: (decision: 'accept' | 'reject') => void; latenessBusy: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const early = row.status === 'EARLY_LEAVE_APPROVED';
  const late = row.actualLateMinutes > 0;
  const justification = String(row.lateJustification || '').trim();
  const attempt = row.checkInAttempt || { status: 'NONE', attemptCount: 0, lastAttemptAtMs: 0 };
  const attemptPresentation = checkInAttemptPresentation(attempt.status);
  return (
    <View style={styles.rowCard}>
      <View style={styles.rowTop}>
        <View style={styles.rowAvatar}><Text style={styles.rowAvatarText}>{String(row.traineeName || 'T').trim().slice(0, 1).toUpperCase()}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.rowName}>{row.traineeName}</Text>
          <Text style={styles.rowMeta}>{row.area.toUpperCase()} {'\u00B7'} {row.shift === 'night' ? 'Night Shift' : 'Day Shift'} {'\u00B7'} {row.startTime}{'\u2013'}{row.endTime}</Text>
        </View>
        <TouchableOpacity style={styles.editButton} hitSlop={{ top: 3, bottom: 3, left: 3, right: 3 }} onPress={onEdit} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel={`Correct attendance for ${row.traineeName}`}>
          <Ionicons name="create-outline" size={16} color={appearanceColor(colors.navy, 'text')} />
          <Text style={styles.editText}>Correct</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.timeStrip}>
        <TimeStat label="CHECK IN" value={row.checkInAtMs ? formatAttendanceTime(row.checkInAtMs) : '\u2014'} />
        <TimeStat label="CHECK OUT" value={row.autoCheckoutOccurred && !row.checkOutAtMs ? 'Auto' : row.checkOutAtMs ? formatAttendanceTime(row.checkOutAtMs) : '\u2014'} />
        <TimeStat label="STATUS" value={statusLabel(row.status)} status={row.status} />
      </View>
      <BreakTimeline breaks={row.breaks} usedMs={row.breakUsedMs} active={row.breakOnGoing === true} />
      <View style={[styles.attemptBox, { backgroundColor: appearance.color(attemptPresentation.background, attempt.status === 'COMPLETED' ? 'successSoft' : attempt.status === 'TECHNICAL_FAILURE' ? 'dangerSoft' : attempt.status === 'RETRY_REQUIRED' || attempt.status === 'NOT_COMPLETED' ? 'warningSoft' : attempt.status === 'NONE' ? 'elevated' : 'infoSoft') }]}>
        <Ionicons name={attemptPresentation.icon} size={17} color={appearance.color(attemptPresentation.color, attempt.status === 'COMPLETED' ? 'success' : attempt.status === 'TECHNICAL_FAILURE' ? 'danger' : attempt.status === 'RETRY_REQUIRED' || attempt.status === 'NOT_COMPLETED' ? 'warning' : attempt.status === 'NONE' ? 'secondary' : 'info')} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.attemptTitle, { color: appearance.color(attemptPresentation.color, attempt.status === 'COMPLETED' ? 'success' : attempt.status === 'TECHNICAL_FAILURE' ? 'danger' : attempt.status === 'RETRY_REQUIRED' || attempt.status === 'NOT_COMPLETED' ? 'warning' : attempt.status === 'NONE' ? 'secondary' : 'info') }]}>{attemptPresentation.title}</Text>
          {attempt.attemptCount > 0 ? (
            <Text style={styles.attemptMeta}>
              {attempt.lastAttemptAtMs ? `Last attempt ${formatAttendanceTime(attempt.lastAttemptAtMs)} · ` : ''}{attempt.attemptCount} attempt{attempt.attemptCount === 1 ? '' : 's'}
            </Text>
          ) : null}
        </View>
      </View>
      {row.autoCheckoutOccurred ? <View style={styles.historyEarlyLine}><Ionicons name="time-outline" size={15} color={appearanceColor("#8F5A00", 'warning')} /><Text style={styles.historyEarlyText}>Auto checkout · No checkout recorded</Text></View> : null}
      {!!row.eventContext ? <View style={styles.historyEarlyLine}><Ionicons name="calendar-outline" size={15} color={appearanceColor(colors.purple, 'violet')} /><Text style={styles.historyEarlyText}>{row.eventContext.eventTypeLabel}{row.eventContext.impactKind === 'code_change' && row.baseShiftCode !== row.shiftCode ? ` · ${row.baseShiftCode} → ${row.shiftCode}` : ''}</Text></View> : null}
      {late ? (
        <View style={styles.latenessBox}>
          <View style={styles.latenessHead}>
            <View style={styles.latenessIcon}><Ionicons name="time-outline" size={17} color={appearanceColor("#B54539", 'danger')} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.latenessTitle}>{row.actualLateMinutes} min late</Text>
              <Text style={styles.latenessMeta}>Counted {row.countedLateMinutes} min {'·'} {latenessStatusLabel(row.latenessReviewStatus)}</Text>
            </View>
            <View style={[styles.lateStatusPill, row.latenessReviewStatus === 'ACCEPTED' && styles.lateStatusAccepted, row.latenessReviewStatus === 'REJECTED' && styles.lateStatusRejected]}>
              <Text style={[styles.lateStatusText, row.latenessReviewStatus === 'ACCEPTED' && styles.lateStatusTextAccepted, row.latenessReviewStatus === 'REJECTED' && styles.lateStatusTextRejected]}>{latenessStatusLabel(row.latenessReviewStatus)}</Text>
            </View>
          </View>
          <View style={[styles.latenessReasonCard, !justification && styles.latenessReasonCardEmpty]}>
            <View style={styles.latenessReasonHead}>
              <View style={[styles.latenessReasonIcon, !justification && styles.latenessReasonIconEmpty]}>
                <Ionicons name={justification ? 'document-text-outline' : 'information-circle-outline'} size={15} color={justification ? appearanceColor('#8F5A00', 'warning') : appearanceColor(colors.mutedText, 'secondary')} />
              </View>
              <Text style={styles.latenessReasonLabel}>Justification</Text>
            </View>
            <Text style={[styles.latenessJustification, !justification && styles.latenessJustificationEmpty]}>{justification || 'No justification recorded'}</Text>
          </View>
          <View style={styles.latenessActions}>
            <TouchableOpacity style={[styles.acceptLateButton, latenessBusy && styles.disabled]} onPress={() => onLatenessDecision('accept')} disabled={latenessBusy} activeOpacity={0.86}>
              <Ionicons name="checkmark" size={16} color={appearanceColor("#2B7655", 'success')} /><Text style={styles.acceptLateText}>Accept Lateness</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.rejectLateButton, latenessBusy && styles.disabled]} onPress={() => onLatenessDecision('reject')} disabled={latenessBusy} activeOpacity={0.86}>
              <Ionicons name="close" size={16} color={appearanceColor("#B54539", 'danger')} /><Text style={styles.rejectLateText}>Reject Lateness</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {row.earlyLeaveRequest && ['PENDING', 'APPROVED_WAITING_SCAN'].includes(row.earlyLeaveRequest.status) ? (
        <View style={[styles.requestStateBox, row.earlyLeaveRequest.status === 'APPROVED_WAITING_SCAN' && styles.requestStateBoxApproved]}>
          <View style={styles.requestStateHead}>
            <View style={[styles.requestStateDot, row.earlyLeaveRequest.status === 'APPROVED_WAITING_SCAN' && styles.requestStateDotApproved]} />
            <Text style={[styles.requestStateLabel, row.earlyLeaveRequest.status === 'APPROVED_WAITING_SCAN' && styles.requestStateLabelApproved]}>
              {row.earlyLeaveRequest.status === 'APPROVED_WAITING_SCAN' ? 'EARLY LEAVE APPROVED · WAITING FOR SCAN' : 'EARLY LEAVE REQUEST · PENDING'}
            </Text>
          </View>
          <Text style={styles.requestStateReason}>{row.earlyLeaveRequest.reason}</Text>
        </View>
      ) : null}
      {early ? (
        <View style={styles.earlyBox}>
          <Ionicons name="time-outline" size={16} color={appearanceColor("#A65338", 'warning')} />
          <View style={{ flex: 1 }}>
            <Text style={styles.earlyMinutes}>Left {row.earlyLeaveMinutes} min early</Text>
            {!!row.earlyLeaveNote && <Text style={styles.earlyCopy}>{row.earlyLeaveNote}</Text>}
          </View>
        </View>
      ) : null}
      {!!row.lastManualCorrectionAtMs && <Text style={styles.corrected}>Corrected by {row.lastManualCorrectionByName || row.lastManualCorrectionByEmployeeId} {'\u00B7'} {formatAttendanceTime(row.lastManualCorrectionAtMs)}</Text>}
    </View>
  );
}

function TimeStat({ label, value, status }: { label: string; value: string; status?: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceControl);
  const styles = appearance.styles;
  const statusColor = status === 'CHECKED_IN' ? '#345EA8' : status === 'CHECKED_OUT' || status === 'EARLY_LEAVE_APPROVED' || status === 'AUTO_CHECKED_OUT' ? '#2B7655' : status === 'ABSENT' ? '#B54539' : status === 'EVENT_ADJUSTED' ? colors.purple : colors.text;
  return <View style={styles.timeStat}><Text style={styles.timeLabel}>{label}</Text><Text style={[styles.timeValue, status ? { color: statusColor } : null]} numberOfLines={2}>{value}</Text></View>;
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 48, width: '100%', maxWidth: 960, alignSelf: 'center' },

  hero: { minHeight: 238, borderRadius: 30, padding: 18, overflow: 'hidden', marginBottom: 14, ...shadow.soft },
  heroCompact: { minHeight: 222, padding: 16, borderRadius: 27 },
  heroOrbA: { position: 'absolute', width: 235, height: 235, borderRadius: 118, right: -88, top: -100, backgroundColor: 'rgba(157,141,234,0.13)' },
  heroOrbB: { position: 'absolute', width: 106, height: 106, borderRadius: 53, left: -42, bottom: -48, backgroundColor: 'rgba(255,111,97,0.09)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroBack: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroSpacer: { width: 46, height: 46 },
  heroPill: { minHeight: 30, borderRadius: 15, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  heroPillDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#9D8DEA' },
  heroPillText: { color: '#EAF2FC', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.4 },
  heroMain: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  heroCopy: { flex: 1, minWidth: 0 },
  heroEyebrow: { color: '#FFB2AA', fontSize: 10.5, lineHeight: 13, fontWeight: '900', letterSpacing: 1.05 },
  heroTitle: { color: '#FFFFFF', fontSize: 29, lineHeight: 34, fontWeight: '900', letterSpacing: -0.45, marginTop: 4 },
  heroTitleCompact: { fontSize: 25, lineHeight: 30 },
  heroSubtitle: { color: '#D9E7F7', fontSize: 12.8, lineHeight: 18, fontWeight: '700', marginTop: 6, maxWidth: 470 },
  heroSignalStrip: { minHeight: 44, borderRadius: 16, backgroundColor: 'rgba(4,20,42,0.28)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', flexDirection: 'row', alignItems: 'center', marginTop: 8, paddingHorizontal: 8 },
  heroSignal: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  heroSignalText: { color: '#D9E7F7', fontSize: 9.5, lineHeight: 12, fontWeight: '900' },
  heroSignalDivider: { width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.10)' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#70D59B' },

  verificationCard: { borderRadius: 22, padding: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 12, ...shadow.soft },
  verificationTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  verificationIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  verificationIconDirect: { backgroundColor: '#E7F1FC' },
  verificationIconQr: { backgroundColor: '#EEE9FF' },
  verificationCopy: { flex: 1, minWidth: 0 },
  verificationKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  verificationTitle: { marginTop: 2, color: colors.text, fontSize: 15, lineHeight: 19, fontWeight: '900' },
  verificationText: { marginTop: 2, color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700' },
  verificationOperations: { marginTop: 12, gap: 9 },
  verificationOperation: { borderRadius: 18, padding: 10, backgroundColor: '#F7F9FC', borderWidth: 1, borderColor: '#E6ECF4' },
  verificationOperationHead: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  verificationOperationTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  verificationOperationTitle: { color: colors.text, fontSize: 12.5, fontWeight: '900' },
  verificationOperationBadge: { minHeight: 25, paddingHorizontal: 8, borderRadius: 999, backgroundColor: '#EEF1F7', flexDirection: 'row', alignItems: 'center', gap: 5 },
  verificationOperationBadgeText: { color: '#4B4E73', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.35 },
  verificationOptions: { marginTop: 8, minHeight: 44, padding: 4, borderRadius: 15, backgroundColor: '#EDF1F6', flexDirection: 'row', alignItems: 'center', gap: 4 },
  verificationOption: { flex: 1, minHeight: 36, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  verificationOptionActive: { backgroundColor: colors.navy },
  verificationOptionText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  verificationOptionTextActive: { color: '#FFFFFF' },
  verificationReadOnly: { marginTop: 6, color: colors.mutedText, fontSize: 10, lineHeight: 14, fontWeight: '700' },
  verificationUpgradeNotice: { marginTop: 10, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#FFF8EA', flexDirection: 'row', alignItems: 'center', gap: 7 },
  verificationUpgradeText: { flex: 1, color: '#8F5A00', fontSize: 9.5, lineHeight: 13, fontWeight: '800' },
  verificationMeta: { marginTop: 9, color: colors.mutedText, fontSize: 9.5, fontWeight: '700' },
  verificationError: { marginTop: 8, color: '#B9443A', fontSize: 10.5, lineHeight: 14, fontWeight: '800' },

  workspaceTabs: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 12, ...shadow.soft },
  workspaceTab: { flex: 1, minHeight: 44, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  workspaceTabActive: { backgroundColor: colors.navy },
  workspaceTabText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  workspaceTabTextActive: { color: '#FFFFFF' },
  dateCard: { minHeight: 78, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, paddingHorizontal: 9, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 13, ...shadow.soft },
  dateMain: { flex: 1, minWidth: 0, minHeight: 58, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 3 },
  dateIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  dateCopy: { flex: 1, minWidth: 0 },
  dateKicker: { color: colors.coral, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.85 },
  dateTitle: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900', marginTop: 2 },
  dateSub: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 1 },
  todayButton: { minHeight: 38, paddingHorizontal: 11, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  todayText: { color: '#B54539', fontSize: 11.5, fontWeight: '900' },

  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 9 },
  loadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  errorCard: { marginTop: 4, borderRadius: 24, padding: 22, backgroundColor: '#FFFFFF', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  errorIcon: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  errorTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  errorText: { color: colors.mutedText, textAlign: 'center', lineHeight: 19, fontWeight: '700' },
  retryButton: { minHeight: 44, borderRadius: 15, paddingHorizontal: 18, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  retryText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },

  summaryGrid: { marginBottom: 9 },
  attemptMonitorNotice: { minHeight: 42, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF7E5', borderWidth: 1, borderColor: '#F0D9A4' },
  attemptMonitorNoticeText: { flex: 1, color: '#8F5A00', fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  metric: { minHeight: 96, borderRadius: 20, padding: 11, borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)' },
  metricIcon: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 23, lineHeight: 27, fontWeight: '900', marginTop: 6 },
  metricLabel: { color: '#53657B', fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 1 },

  sectionHeading: { minHeight: 56, marginTop: 6, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900' },
  sectionSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  sectionBadge: { minWidth: 34, height: 34, borderRadius: 13, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  sectionBadgeText: { color: colors.purple, fontSize: 13, fontWeight: '900' },

  attemptBox: { minHeight: 51, borderRadius: 15, marginTop: 9, paddingHorizontal: 11, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 9 },
  attemptTitle: { fontSize: 12.5, lineHeight: 16, fontWeight: '900' },
  attemptMeta: { color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700', marginTop: 1 },

  reportHeroCard: { minHeight: 150, borderRadius: 24, padding: 17, overflow: 'hidden', marginBottom: 12, ...shadow.soft },
  reportHeroOrb: { position: 'absolute', width: 170, height: 170, borderRadius: 85, right: -54, top: -70, backgroundColor: 'rgba(255,111,97,0.11)' },
  reportHeroIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  reportHeroKicker: { marginTop: 12, color: '#FFB2AA', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.9 },
  reportHeroTitle: { marginTop: 3, color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  reportHeroSubtitle: { marginTop: 5, color: '#D9E7F7', fontSize: 12, lineHeight: 17, fontWeight: '700' },
  searchCard: { borderRadius: 22, padding: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 10, ...shadow.soft },
  searchLabel: { color: colors.text, fontSize: 12, fontWeight: '900', marginBottom: 8 },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchInputShell: { flex: 1, minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: colors.cream, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, minHeight: 46, color: colors.text, fontSize: 13.5, fontWeight: '800', paddingVertical: 0 },
  searchButton: { minWidth: 88, minHeight: 50, borderRadius: 16, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  searchButtonText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  searchError: { marginTop: 8, color: '#B9443A', fontSize: 11.5, fontWeight: '800' },
  searchResults: { marginTop: 10, gap: 7 },
  searchResultRow: { minHeight: 60, borderRadius: 17, padding: 10, backgroundColor: '#F8FAFD', flexDirection: 'row', alignItems: 'center', gap: 9 },
  searchResultAvatar: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  searchResultAvatarText: { color: colors.purple, fontSize: 14, fontWeight: '900' },
  searchResultTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  searchResultName: { flexShrink: 1, color: colors.text, fontSize: 13.5, fontWeight: '900' },
  levelPill: { minHeight: 20, paddingHorizontal: 7, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEE9FF', borderWidth: 1, borderColor: 'rgba(102,81,199,0.14)' },
  levelPillText: { color: colors.purple, fontSize: 8, fontWeight: '900', letterSpacing: 0.25 },
  searchResultMeta: { marginTop: 2, color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  selectedTraineeCard: { minHeight: 76, borderRadius: 21, padding: 12, backgroundColor: '#F5F2FF', borderWidth: 1, borderColor: 'rgba(102,81,199,0.18)', flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  selectedTraineeAvatar: { width: 46, height: 46, borderRadius: 17, backgroundColor: '#E9E3FF', alignItems: 'center', justifyContent: 'center' },
  selectedTraineeAvatarText: { color: colors.purple, fontSize: 17, fontWeight: '900' },
  selectedTraineeKicker: { color: colors.purple, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  selectedTraineeTitleRow: { marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 7 },
  selectedTraineeName: { flexShrink: 1, color: colors.text, fontSize: 15.5, fontWeight: '900' },
  levelPillStrong: { minHeight: 22, paddingHorizontal: 8, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E7F6EE', borderWidth: 1, borderColor: 'rgba(49,139,91,0.14)' },
  levelPillStrongText: { color: colors.sage, fontSize: 8, fontWeight: '900', letterSpacing: 0.3 },
  selectedTraineeMeta: { marginTop: 2, color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  rangeCard: { minHeight: 72, borderRadius: 21, padding: 11, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10, ...shadow.soft },
  rangeIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  rangeKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  rangeTitle: { marginTop: 3, color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  generateButton: { minHeight: 52, borderRadius: 17, backgroundColor: colors.coral, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginBottom: 10, ...shadow.soft },
  generateButtonText: { color: colors.navy, fontSize: 13.5, fontWeight: '900' },
  inlineError: { marginBottom: 10, borderRadius: 14, padding: 10, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 7 },
  inlineErrorText: { flex: 1, color: '#B9443A', fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  reportSummaryGrid: { marginTop: 2, marginBottom: 8 },
  reportMetric: { minHeight: 94, borderRadius: 19, padding: 11, borderWidth: 1, borderColor: 'rgba(16,33,61,0.05)' },
  reportMetricValue: { marginTop: 7, fontSize: 22, fontWeight: '900' },
  reportMetricLabel: { marginTop: 2, color: '#53657B', fontSize: 10, lineHeight: 13, fontWeight: '800' },
  historyCard: { marginBottom: 9, borderRadius: 21, padding: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  historyTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  historyDateIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: colors.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  historyDate: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  historyMeta: { marginTop: 2, color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  historyStats: { marginTop: 10, flexDirection: 'row', gap: 7 },
  historyLateLine: { marginTop: 9, minHeight: 38, borderRadius: 13, backgroundColor: '#FFF8EA', paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  historyLateKey: { color: '#8F5A00', fontSize: 10, fontWeight: '900' },
  historyLateValue: { color: colors.text, fontSize: 11, fontWeight: '900' },
  historyJustificationBlock: { width: '100%', marginTop: 2 },
  historyJustificationLabel: { color: '#8F5A00', fontSize: 8.5, lineHeight: 11, fontWeight: '900', letterSpacing: 0.45, textTransform: 'uppercase' },
  historyJustification: { marginTop: 3, color: '#6A5B3A', fontSize: 10.5, lineHeight: 15, fontWeight: '700' },
  historyJustificationEmpty: { color: colors.mutedText, fontStyle: 'italic', fontWeight: '700' },
  historyEarlyLine: { marginTop: 8, borderRadius: 13, backgroundColor: '#FFF2EA', padding: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  historyEarlyText: { color: '#A65338', fontSize: 10.5, fontWeight: '900' },

  rowCard: { marginBottom: 10, borderRadius: 22, padding: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowAvatar: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  rowAvatarText: { color: colors.purple, fontSize: 15, fontWeight: '900' },
  rowName: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900' },
  rowMeta: { marginTop: 3, color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  editButton: { minHeight: 38, paddingHorizontal: 9, borderRadius: 13, backgroundColor: colors.cream2, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.lightBorder },
  editText: { color: colors.navy, fontSize: 10.5, fontWeight: '900' },
  timeStrip: { marginTop: 11, flexDirection: 'row', gap: 7 },
  timeStat: { flex: 1, minWidth: 0, minHeight: 60, borderRadius: 15, padding: 9, backgroundColor: '#F8FAFD', justifyContent: 'center' },
  timeLabel: { color: colors.mutedText, fontSize: 8.5, lineHeight: 11, fontWeight: '900', letterSpacing: 0.55 },
  timeValue: { marginTop: 4, color: colors.text, fontSize: 12, lineHeight: 15, fontWeight: '900' },
  breakTimeline: { marginTop: 10, borderRadius: 17, padding: 10, backgroundColor: '#F7F5FF', borderWidth: 1, borderColor: '#DED8FA' },
  breakTimelineActive: { backgroundColor: '#F2EEFF', borderColor: '#CFC4FF' },
  breakTimelineHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  breakTimelineIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E8E3FF' },
  breakTimelineIconActive: { backgroundColor: '#6651C7' },
  breakTimelineTitle: { color: colors.text, fontSize: 11.5, lineHeight: 14, fontWeight: '900' },
  breakTimelineMeta: { marginTop: 2, color: colors.mutedText, fontSize: 9.5, lineHeight: 12, fontWeight: '700' },
  breakTimelineTotal: { alignItems: 'flex-end' },
  breakTimelineTotalValue: { color: '#5A45B8', fontSize: 16, lineHeight: 18, fontWeight: '900' },
  breakTimelineTotalLabel: { color: colors.mutedText, fontSize: 7.5, lineHeight: 9, fontWeight: '900', letterSpacing: 0.5 },
  breakTimelineList: { marginTop: 9, gap: 6 },
  breakTimelineRow: { minHeight: 30, borderRadius: 11, paddingHorizontal: 8, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 7 },
  breakTimelineIndex: { color: '#5A45B8', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.35 },
  breakTimelineTimes: { flex: 1, color: colors.text, fontSize: 10.5, fontWeight: '800' },
  breakTimelineDuration: { color: colors.mutedText, fontSize: 9.5, fontWeight: '900' },
  breakTimelineDurationActive: { color: '#5A45B8' },
  breakTimelineEmpty: { marginTop: 8, color: colors.mutedText, fontSize: 10, lineHeight: 13, fontWeight: '700' },

  latenessBox: { marginTop: 10, borderRadius: 17, padding: 11, backgroundColor: '#FFF8EA', borderWidth: 1, borderColor: '#F0D9A7' },
  latenessHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  latenessIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#FFE8D9', alignItems: 'center', justifyContent: 'center' },
  latenessTitle: { color: '#8F4A32', fontSize: 12.5, fontWeight: '900' },
  latenessMeta: { marginTop: 2, color: '#7B6B45', fontSize: 10.5, fontWeight: '700' },
  latenessReasonCard: { marginTop: 10, borderRadius: 14, padding: 10, backgroundColor: '#FFFDF7', borderWidth: 1, borderColor: '#EED9AC' },
  latenessReasonCardEmpty: { backgroundColor: '#FBFAF6', borderColor: '#E8E4D9' },
  latenessReasonHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  latenessReasonIcon: { width: 28, height: 28, borderRadius: 10, backgroundColor: '#FFF0CD', alignItems: 'center', justifyContent: 'center' },
  latenessReasonIconEmpty: { backgroundColor: '#F0F2F5' },
  latenessReasonLabel: { color: '#7D5B18', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.55, textTransform: 'uppercase' },
  latenessJustification: { marginTop: 7, color: colors.text, fontSize: 11.5, lineHeight: 17, fontWeight: '800' },
  latenessJustificationEmpty: { color: colors.mutedText, fontStyle: 'italic', fontWeight: '700' },
  latenessActions: { marginTop: 10, flexDirection: 'row', gap: 7 },
  acceptLateButton: { flex: 1, minHeight: 42, borderRadius: 14, backgroundColor: '#EAF6EF', borderWidth: 1, borderColor: '#CBE6D6', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  acceptLateText: { color: '#2B7655', fontSize: 10.5, fontWeight: '900' },
  rejectLateButton: { flex: 1, minHeight: 42, borderRadius: 14, backgroundColor: '#FFF0EE', borderWidth: 1, borderColor: '#F1C8C2', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  rejectLateText: { color: '#B54539', fontSize: 10.5, fontWeight: '900' },
  lateStatusPill: { minHeight: 27, borderRadius: 999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0CD' },
  lateStatusAccepted: { backgroundColor: '#E2F2E8' },
  lateStatusRejected: { backgroundColor: '#FFE5DD' },
  lateStatusText: { color: '#8F5A00', fontSize: 8.5, fontWeight: '900' },
  lateStatusTextAccepted: { color: '#2B7655' },
  lateStatusTextRejected: { color: '#B54539' },
  requestStateBox: { marginTop: 10, borderRadius: 15, padding: 10, backgroundColor: '#FFF6F2', borderWidth: 1, borderColor: '#F2D3C9' },
  requestStateBoxApproved: { backgroundColor: '#EFF8F3', borderColor: '#CFE8D8' },
  requestStateHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  requestStateDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.coral },
  requestStateDotApproved: { backgroundColor: colors.sage },
  requestStateLabel: { color: '#A65338', fontSize: 9, lineHeight: 12, fontWeight: '900', letterSpacing: 0.45 },
  requestStateLabelApproved: { color: '#2B7655' },
  requestStateReason: { marginTop: 5, color: colors.text, fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  earlyBox: { marginTop: 10, borderRadius: 15, padding: 10, backgroundColor: '#FFF2EA', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  earlyMinutes: { color: '#A65338', fontSize: 11.5, fontWeight: '900' },
  earlyCopy: { marginTop: 3, color: '#6B5046', fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  corrected: { marginTop: 9, color: colors.mutedText, fontSize: 10.5, lineHeight: 14, fontWeight: '700' },

  blocked: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 },
  blockedIcon: { width: 68, height: 68, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  blockedTitle: { marginTop: 14, color: colors.text, fontSize: 20, fontWeight: '900' },
  blockedText: { marginTop: 5, color: colors.mutedText, textAlign: 'center', fontWeight: '700' },
  blockedBack: { minHeight: 48, marginTop: 18, borderRadius: 16, paddingHorizontal: 16, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', gap: 7 },
  blockedBackText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },

  calendarBackdrop: { flex: 1, backgroundColor: 'rgba(7,22,40,0.58)', alignItems: 'center', justifyContent: 'center', padding: 14 },
  calendarSheet: { width: '100%', maxWidth: 520 },
  modalKeyboard: { flex: 1 },
  modalScroll: { alignSelf: 'stretch', maxHeight: '94%', flexGrow: 0 },
  modalScrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(7,22,40,0.60)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modalCard: { width: '100%', maxWidth: 500, borderRadius: 28, backgroundColor: colors.cream, padding: 17, ...shadow.soft },
  modalHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  modalKicker: { color: colors.coral, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.85 },
  modalTitle: { marginTop: 2, color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900' },
  modalMeta: { marginTop: 2, color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700' },
  modalClose: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  formSectionLabel: { color: colors.navy, fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.75, marginTop: 15, marginBottom: 7 },
  timeRow: { flexDirection: 'row', gap: 8 },
  timeField: { flex: 1, minWidth: 0 },
  fieldLabel: { color: colors.text, fontSize: 11, lineHeight: 14, fontWeight: '900', marginBottom: 6 },
  timeButton: { minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 7 },
  timeButtonIcon: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  timeButtonText: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '900' },
  timeButtonPlaceholder: { color: colors.mutedText, fontWeight: '700' },
  clearTime: { alignSelf: 'flex-start', minHeight: 28, justifyContent: 'center', marginTop: 2 },
  clearTimeText: { color: colors.coral, fontSize: 9.5, fontWeight: '900' },
  timePickerPanel: { marginTop: 10, borderRadius: 18, padding: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  timePickerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Platform.OS === 'ios' ? 4 : 0 },
  timePickerKicker: { color: colors.coral, fontSize: 9, fontWeight: '900', letterSpacing: 0.7 },
  timePickerTitle: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 1 },
  timePickerDone: { minHeight: 34, borderRadius: 12, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  timePickerDoneText: { color: '#B54539', fontSize: 11, fontWeight: '900' },
  noteInput: { minHeight: 88, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', padding: 12, color: colors.text, fontSize: 12.8, lineHeight: 18, fontWeight: '700' },
  noteMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 5 },
  noteHint: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700' },
  noteCount: { color: colors.mutedText, fontSize: 10.5, fontWeight: '900' },
  earlyNote: { marginTop: 10, borderRadius: 15, padding: 10, backgroundColor: '#FFF2EA', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  earlyNoteIcon: { width: 30, height: 30, borderRadius: 11, backgroundColor: '#FFE4D7', alignItems: 'center', justifyContent: 'center' },
  earlyNoteLabel: { color: '#A65338', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.55 },
  earlyNoteText: { marginTop: 3, color: '#6B5046', fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  editError: { marginTop: 9, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 7 },
  editErrorText: { flex: 1, color: '#B9443A', fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  saveButton: { minHeight: 51, marginTop: 12, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 7 },
  saveText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900' },
  cancelButton: { minHeight: 46, marginTop: 8, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
  disabled: { opacity: 0.42 },
});
