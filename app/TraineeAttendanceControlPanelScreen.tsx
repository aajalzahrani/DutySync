import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { correctTraineeAttendance, formatAttendanceTime, loadTraineeAttendanceDayReport } from './traineeAttendance/traineeAttendanceService';
import type { TraineeAttendanceDayReport, TraineeAttendanceSession } from './traineeAttendance/traineeAttendanceTypes';

type TimePickerTarget = 'checkIn' | 'checkOut' | null;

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

export default function TraineeAttendanceControlPanelScreen({ navigation, route }: any) {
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
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');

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
      setError(String(loadError?.message || 'Attendance report is unavailable.'));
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

  const summary = report?.summary;
  const rows = report?.rows || [];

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

  async function saveCorrection() {
    if (!editing || saving) return;
    const checkInDate = riyadhDateKey(editing.scheduledStartMs);
    const checkOutDate = riyadhDateKey(editing.scheduledEndMs);
    const checkInAtMs = parseClock(checkInDate, checkInText);
    const checkOutAtMs = checkOutText.trim() ? parseClock(checkOutDate, checkOutText) : 0;
    if (!checkInAtMs) { setEditError('Select a check-in time.'); return; }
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
      await load(dateKey, true);
    } catch (saveError: any) {
      setEditError(String(saveError?.message || 'Could not save attendance correction.'));
    } finally {
      setSaving(false);
    }
  }

  if (blocked) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <View style={styles.blocked}>
          <View style={styles.blockedIcon}><Ionicons name="shield-outline" size={31} color={colors.coral} /></View>
          <Text style={styles.blockedTitle}>Attendance Control unavailable</Text>
          <Text style={styles.blockedText}>This control is disabled in preview mode.</Text>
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
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(dateKey, true)} tintColor={colors.coral} />}
        showsVerticalScrollIndicator={false}
      >
        <ControlHero
          summary={summary}
          onBack={() => goBackOrFallback(navigation, fallback)}
        />

        <View style={styles.dateCard}>
          <TouchableOpacity style={styles.dateMain} onPress={() => setCalendarOpen(true)} activeOpacity={0.87} accessibilityRole="button" accessibilityLabel="Choose attendance report date">
            <View style={styles.dateIcon}><Ionicons name="calendar-outline" size={20} color={colors.coral} /></View>
            <View style={styles.dateCopy}>
              <Text style={styles.dateKicker}>REPORT DATE</Text>
              <Text style={styles.dateTitle}>{displayDate(dateKey)}</Text>
                          </View>
            <Ionicons name="chevron-forward" size={19} color={colors.mutedText} />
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
          <View style={styles.loading}><ActivityIndicator color={colors.coral} /><Text style={styles.loadingText}>Loading attendance report</Text></View>
        ) : error ? (
          <View style={styles.errorCard}>
            <View style={styles.errorIcon}><Ionicons name="alert-circle-outline" size={24} color={colors.coral} /></View>
            <Text style={styles.errorTitle}>Report unavailable</Text>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => void load(dateKey)}><Text style={styles.retryText}>Try Again</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <AdaptiveGrid minItemWidth={104} maxColumns={3} gap={8} style={styles.summaryGrid}>
              <Metric label="Expected" value={summary?.expected || 0} tone="navy" />
              <Metric label="On duty" value={summary?.checkedIn || 0} tone="blue" />
              <Metric label="Completed" value={summary?.completed || 0} tone="sage" />
              <Metric label="Early Leave" value={summary?.earlyLeave || 0} tone="coral" />
              <Metric label="Not checked in" value={summary?.pending || 0} tone="amber" />
            </AdaptiveGrid>

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>Trainees</Text>
                <Text style={styles.sectionSubtitle}>{rows.length} attendance record{rows.length === 1 ? '' : 's'} for this date</Text>
              </View>
              <View style={styles.sectionBadge}><Text style={styles.sectionBadgeText}>{rows.length}</Text></View>
            </View>

            {rows.length ? rows.map((row) => <AttendanceRow key={row.sessionId} row={row} onEdit={() => openEdit(row)} />) : <EmptyBox title="No trainee duties" subtitle="No expected trainee attendance was found for this date." />}
          </>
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

      <Modal visible={!!editing} transparent animationType="fade" onRequestClose={closeEdit}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <View style={styles.modalIcon}><Ionicons name="create-outline" size={21} color={colors.coral} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalKicker}>ATTENDANCE CORRECTION</Text>
                <Text style={styles.modalTitle} numberOfLines={1}>{editing?.traineeName}</Text>
                <Text style={styles.modalMeta}>{editing ? `${editing.area.toUpperCase()} \u00B7 ${editing.startTime}\u2013${editing.endTime}` : ''}</Text>
              </View>
              <TouchableOpacity style={styles.modalClose} onPress={closeEdit} disabled={saving} accessibilityRole="button" accessibilityLabel="Close attendance correction">
                <Ionicons name="close" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.formSectionLabel}>CORRECTED TIMES</Text>
            <View style={styles.timeRow}>
              <TimePickerField label="Check in *" value={checkInText} icon="enter-outline" onPress={() => setTimePickerTarget('checkIn')} />
              <TimePickerField label="Check out" value={checkOutText} icon="exit-outline" onPress={() => setTimePickerTarget('checkOut')} onClear={checkOutText ? () => { setCheckOutText(''); setEditError(''); } : undefined} />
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
              placeholderTextColor={colors.mutedText}
              multiline
              maxLength={500}
              textAlignVertical="top"
              style={styles.noteInput}
            />
            <View style={styles.noteMeta}><Text style={styles.noteHint}>Required for the audit trail</Text><Text style={styles.noteCount}>{note.length}/500</Text></View>

            {!!editing?.earlyLeaveNote && (
              <View style={styles.earlyNote}>
                <View style={styles.earlyNoteIcon}><Ionicons name="time-outline" size={16} color="#A65338" /></View>
                <View style={{ flex: 1 }}><Text style={styles.earlyNoteLabel}>EARLY LEAVE NOTE</Text><Text style={styles.earlyNoteText}>{editing.earlyLeaveNote}</Text></View>
              </View>
            )}

            {!!editError && <View style={styles.editError}><Ionicons name="alert-circle-outline" size={16} color="#B9443A" /><Text style={styles.editErrorText}>{editError}</Text></View>}

            <TouchableOpacity style={[styles.saveButton, (saving || !note.trim() || !checkInText) && styles.disabled]} onPress={() => void saveCorrection()} disabled={saving || !note.trim() || !checkInText}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <><Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" /><Text style={styles.saveText}>Save Correction</Text></>}
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelButton} onPress={closeEdit} disabled={saving}><Text style={styles.cancelText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function ControlHero({ summary, onBack }: { summary?: TraineeAttendanceDayReport['summary']; onBack: () => void }) {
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
          <Text style={styles.heroEyebrow}>TRAINEE ATTENDANCE</Text>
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

function Metric({ label, value, tone }: { label: string; value: number; tone: 'navy' | 'blue' | 'sage' | 'coral' | 'amber' }) {
  const tones = {
    navy: { bg: '#F4F7FB', icon: '#E7EDF5', fg: colors.navy, glyph: 'people-outline' as const },
    blue: { bg: '#EFF6FD', icon: '#E1EEF9', fg: '#345EA8', glyph: 'pulse-outline' as const },
    sage: { bg: '#F0F8F3', icon: '#E2F2E8', fg: '#2B7655', glyph: 'checkmark-circle-outline' as const },
    coral: { bg: '#FFF4F0', icon: '#FFE5DD', fg: '#B54539', glyph: 'time-outline' as const },
    amber: { bg: '#FFF8EA', icon: '#FFF0CD', fg: '#8F5A00', glyph: 'hourglass-outline' as const },
  };
  const config = tones[tone];
  return (
    <View style={[styles.metric, { backgroundColor: config.bg }]}>
      <View style={[styles.metricIcon, { backgroundColor: config.icon }]}><Ionicons name={config.glyph} size={15} color={config.fg} /></View>
      <Text style={[styles.metricValue, { color: config.fg }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function TimePickerField({ label, value, icon, onPress, onClear }: { label: string; value: string; icon: any; onPress: () => void; onClear?: () => void }) {
  return (
    <View style={styles.timeField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity style={styles.timeButton} onPress={onPress} activeOpacity={0.84} accessibilityRole="button">
        <View style={styles.timeButtonIcon}><Ionicons name={icon} size={16} color={colors.coral} /></View>
        <Text style={[styles.timeButtonText, !value && styles.timeButtonPlaceholder]}>{value || 'Select time'}</Text>
        <Ionicons name="chevron-down" size={16} color={colors.mutedText} />
      </TouchableOpacity>
      {onClear ? <TouchableOpacity onPress={onClear} style={styles.clearTime}><Text style={styles.clearTimeText}>Clear check-out</Text></TouchableOpacity> : null}
    </View>
  );
}

function AttendanceRow({ row, onEdit }: { row: TraineeAttendanceSession; onEdit: () => void }) {
  const early = row.status === 'EARLY_LEAVE_APPROVED';
  return (
    <View style={styles.rowCard}>
      <View style={styles.rowTop}>
        <View style={styles.rowAvatar}><Text style={styles.rowAvatarText}>{String(row.traineeName || 'T').trim().slice(0, 1).toUpperCase()}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.rowName}>{row.traineeName}</Text>
          <Text style={styles.rowMeta}>{row.area.toUpperCase()} {'\u00B7'} {row.shift === 'night' ? 'Night Shift' : 'Day Shift'} {'\u00B7'} {row.startTime}{'\u2013'}{row.endTime}</Text>
        </View>
        <TouchableOpacity style={styles.editButton} onPress={onEdit} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel={`Correct attendance for ${row.traineeName}`}>
          <Ionicons name="create-outline" size={16} color={colors.navy} />
          <Text style={styles.editText}>Correct</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.timeStrip}>
        <TimeStat label="CHECK IN" value={row.checkInAtMs ? formatAttendanceTime(row.checkInAtMs) : '\u2014'} />
        <TimeStat label="CHECK OUT" value={row.checkOutAtMs ? formatAttendanceTime(row.checkOutAtMs) : '\u2014'} />
        <TimeStat label="STATUS" value={statusLabel(row.status)} status={row.status} />
      </View>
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
          <Ionicons name="time-outline" size={16} color="#A65338" />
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
  const statusColor = status === 'CHECKED_IN' ? '#345EA8' : status === 'CHECKED_OUT' || status === 'EARLY_LEAVE_APPROVED' ? '#2B7655' : colors.text;
  return <View style={styles.timeStat}><Text style={styles.timeLabel}>{label}</Text><Text style={[styles.timeValue, status ? { color: statusColor } : null]} numberOfLines={2}>{value}</Text></View>;
}

const styles = StyleSheet.create({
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
  metric: { minHeight: 96, borderRadius: 20, padding: 11, borderWidth: 1, borderColor: 'rgba(16,33,61,0.06)' },
  metricIcon: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 23, lineHeight: 27, fontWeight: '900', marginTop: 6 },
  metricLabel: { color: '#53657B', fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 1 },

  sectionHeading: { minHeight: 56, marginTop: 6, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900' },
  sectionSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  sectionBadge: { minWidth: 34, height: 34, borderRadius: 13, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  sectionBadgeText: { color: colors.purple, fontSize: 13, fontWeight: '900' },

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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(7,22,40,0.60)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modalCard: { width: '100%', maxWidth: 500, maxHeight: '94%', borderRadius: 28, backgroundColor: colors.cream, padding: 17, ...shadow.soft },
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
