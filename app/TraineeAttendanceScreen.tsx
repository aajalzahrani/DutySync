import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
import { colors, shadow } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { isViewAsEmployeePreview } from './viewAs/viewAsRuntime';
import { APP_HOME_FALLBACK, goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { AttendanceStationGraphic } from './traineeAttendance/AttendancePremiumVisuals';
import {
  attendanceStatusLabel,
  cancelEarlyLeaveRequest,
  decideEarlyLeaveRequest,
  formatAttendanceTime,
  loadTraineeAttendanceHome,
  loadTrainerAttendanceHome,
  requestEarlyLeave,
} from './traineeAttendance/traineeAttendanceService';
import type { TraineeAttendanceAction, TraineeAttendanceSession } from './traineeAttendance/traineeAttendanceTypes';

export default function TraineeAttendanceScreen({ navigation, route }: any) {
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const mode = route?.params?.mode === 'trainee' ? 'trainee' : 'trainer';
  const viewAsPreview = appSession.isViewAsActive && isViewAsEmployeePreview();
  useAndroidNoHistoryBackFallback(navigation, APP_HOME_FALLBACK);

  const [sessions, setSessions] = useState<TraineeAttendanceSession[]>([]);
  const [dateKey, setDateKey] = useState('');
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [mutationBusy, setMutationBusy] = useState('');
  const [mutationError, setMutationError] = useState('');
  const mutationRequestIds = useRef<Record<string, string>>({});

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      if (mode === 'trainee') {
        const result = await loadTraineeAttendanceHome();
        setDateKey(result.dateKey);
        setServerOffsetMs(result.serverNowMs - Date.now());
        setSessions([result.session]);
      } else {
        const result = await loadTrainerAttendanceHome();
        setDateKey(result.dateKey);
        setServerOffsetMs(result.serverNowMs - Date.now());
        setSessions(result.sessions);
      }
    } catch (loadError: any) {
      setError(String(loadError?.message || 'Attendance is unavailable right now.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [mode]);

  useEffect(() => {
    void load();
    const unsubscribe = navigation?.addListener?.('focus', () => { void load(true); });
    return () => unsubscribe?.();
  }, [load, navigation]);

  useEffect(() => {
    const timer = setInterval(() => setClockNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const checkedIn = useMemo(() => sessions.filter((item) => item.status === 'CHECKED_IN'), [sessions]);
  const completed = useMemo(() => sessions.filter((item) => item.status === 'CHECKED_OUT' || item.status === 'EARLY_LEAVE_APPROVED' || item.status === 'AUTO_CHECKED_OUT'), [sessions]);
  const serverNowMs = clockNowMs + serverOffsetMs;
  const checkInQrAvailable = sessions.some((item) => item.status === 'NOT_CHECKED_IN' && serverNowMs >= item.checkInQrOpensAtMs && serverNowMs < item.checkInQrClosesAtMs);
  const nextCheckInOpen = sessions.filter((item) => item.status === 'NOT_CHECKED_IN' && serverNowMs < item.checkInQrOpensAtMs).sort((a, b) => a.checkInQrOpensAtMs - b.checkInQrOpensAtMs)[0];
  const normalCheckoutAvailable = checkedIn.some((item) => serverNowMs >= item.normalCheckoutOpensAtMs && serverNowMs < item.normalCheckoutClosesAtMs);

  function openQr(purpose: TraineeAttendanceAction, session?: TraineeAttendanceSession) {
    if (viewAsPreview) return;
    navigation.navigate('TraineeAttendanceQrDisplay', {
      user,
      purpose,
      dateKey,
      sessionId: session?.sessionId || '',
      traineeName: session?.traineeName || '',
    });
  }

  function openScanner(expectedPurpose: TraineeAttendanceAction) {
    if (viewAsPreview) return;
    navigation.navigate('TraineeAttendanceQrScanner', { user, expectedPurpose, dateKey });
  }

  function mutationRequestId(key: string) {
    if (!mutationRequestIds.current[key]) {
      mutationRequestIds.current[key] = `attendance_${key}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
    return mutationRequestIds.current[key];
  }

  function finishMutation(key: string) {
    delete mutationRequestIds.current[key];
  }

  function replaceSession(next: TraineeAttendanceSession) {
    setSessions((current) => current.map((item) => item.sessionId === next.sessionId ? next : item));
  }

  async function submitEarlyLeaveRequest() {
    const session = sessions[0];
    const requestReason = reason.trim();
    if (viewAsPreview || mode !== 'trainee' || !session || !requestReason || mutationBusy) return;
    const key = `request_${session.sessionId}`;
    setMutationBusy(key);
    setMutationError('');
    try {
      const result = await requestEarlyLeave({
        dateKey: session.date || dateKey,
        sessionId: session.sessionId,
        reason: requestReason,
        clientRequestId: mutationRequestId(key),
      });
      replaceSession(result.session);
      finishMutation(key);
      setReason('');
      setRequestModalOpen(false);
    } catch (requestError: any) {
      setMutationError(String(requestError?.message || 'Could not send the Early Leave request.'));
    } finally {
      setMutationBusy('');
    }
  }

  async function cancelRequest(session: TraineeAttendanceSession) {
    const request = session.earlyLeaveRequest;
    if (viewAsPreview || !request || request.status !== 'PENDING' || mutationBusy) return;
    const key = `cancel_${session.sessionId}_${request.revision}`;
    setMutationBusy(key);
    setMutationError('');
    try {
      const result = await cancelEarlyLeaveRequest({
        dateKey: session.date || dateKey,
        sessionId: session.sessionId,
        expectedRequestRevision: request.revision,
        clientRequestId: mutationRequestId(key),
      });
      replaceSession(result.session);
      finishMutation(key);
    } catch (cancelError: any) {
      setMutationError(String(cancelError?.message || 'Could not cancel the Early Leave request.'));
    } finally {
      setMutationBusy('');
    }
  }

  async function decideRequest(session: TraineeAttendanceSession, decision: 'approve' | 'reject') {
    const request = session.earlyLeaveRequest;
    if (viewAsPreview || !request || request.status !== 'PENDING' || mutationBusy) return;
    const key = `${decision}_${session.sessionId}_${request.revision}`;
    setMutationBusy(key);
    setMutationError('');
    try {
      const result = await decideEarlyLeaveRequest({
        dateKey: session.date || dateKey,
        sessionId: session.sessionId,
        expectedRequestRevision: request.revision,
        decision,
        clientRequestId: mutationRequestId(key),
      });
      replaceSession(result.session);
      finishMutation(key);
      if (decision === 'approve') openQr('early_leave', result.session);
    } catch (decisionError: any) {
      setMutationError(String(decisionError?.message || `Could not ${decision} this Early Leave request.`));
    } finally {
      setMutationBusy('');
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.coral} />}
        showsVerticalScrollIndicator={false}
      >
        <AttendanceHero
          mode={mode}
          assigned={sessions.length}
          checkedIn={checkedIn.length}
          completed={completed.length}
          preview={viewAsPreview}
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
        />

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.coral} />
            <Text style={styles.loadingCopy}>Syncing today&apos;s attendance</Text>
          </View>
        ) : error ? (
          <View style={styles.notice}>
            <View style={styles.noticeIcon}><Ionicons name="alert-circle-outline" size={27} color={colors.coral} /></View>
            <Text style={styles.noticeTitle}>Attendance unavailable</Text>
            <Text style={styles.noticeCopy}>{error}</Text>
            <ActionButton label="Try Again" onPress={() => void load()} secondary />
          </View>
        ) : mode === 'trainer' ? (
          <>
            <View style={styles.stationHeader}>
              <View style={styles.stationIcon}><Ionicons name="radio-outline" size={19} color={colors.coral} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionKicker}>ATTENDANCE STATION</Text>
                <Text style={styles.stationTitle}>Today&apos;s attendance</Text>
              </View>
            </View>

            <View style={styles.actionRow}>
              <ActionButton
                label="Check-in QR"
                subtitle={checkInQrAvailable ? 'Ready for assigned trainees' : nextCheckInOpen ? `Opens ${formatAttendanceTime(nextCheckInOpen.checkInQrOpensAtMs)}` : 'Not available now'}
                icon="qr-code-outline"
                onPress={() => openQr('check_in')}
                disabled={viewAsPreview || !checkInQrAvailable}
              />
              <ActionButton
                label="Check-out QR"
                subtitle={normalCheckoutAvailable ? 'Shift-end window is open' : checkedIn.length ? 'Opens at scheduled shift end' : 'No checked-in trainees'}
                icon="exit-outline"
                onPress={() => openQr('check_out')}
                disabled={viewAsPreview || !normalCheckoutAvailable}
                secondary
              />
            </View>

            {viewAsPreview ? (
              <View style={styles.readOnlyNotice}>
                <Ionicons name="eye-outline" size={17} color={colors.purple} />
                <Text style={styles.readOnlyText}>Read-only preview</Text>
              </View>
            ) : null}

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>Assigned trainees</Text>
                <Text style={styles.sectionSubtitle}>{sessions.length ? `${sessions.length} expected today` : 'No trainees assigned today'}</Text>
              </View>
              <View style={styles.sectionCount}><Text style={styles.sectionCountText}>{sessions.length}</Text></View>
            </View>

            {!!mutationError && (
              <View style={styles.mutationError}>
                <Ionicons name="alert-circle-outline" size={16} color="#B9443A" />
                <Text style={styles.mutationErrorText}>{mutationError}</Text>
              </View>
            )}

            {sessions.map((session) => (
              <SessionCard
                key={session.sessionId}
                session={session}
                serverNowMs={serverNowMs}
                readOnly={viewAsPreview}
                busy={mutationBusy.includes(session.sessionId) ? mutationBusy : ''}
                onApprove={() => void decideRequest(session, 'approve')}
                onReject={() => void decideRequest(session, 'reject')}
                onShowQr={() => openQr('early_leave', session)}
              />
            ))}
          </>
        ) : (
          <>
            {!!mutationError && (
              <View style={styles.mutationError}>
                <Ionicons name="alert-circle-outline" size={16} color="#B9443A" />
                <Text style={styles.mutationErrorText}>{mutationError}</Text>
              </View>
            )}
            <TraineePanel
              session={sessions[0]}
              serverNowMs={serverNowMs}
              readOnly={viewAsPreview}
              busy={mutationBusy}
              onScan={openScanner}
              onRequest={() => { setMutationError(''); setReason(''); setRequestModalOpen(true); }}
              onCancelRequest={(session) => void cancelRequest(session)}
            />
          </>
        )}
      </ScrollView>

      <Modal
        visible={requestModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!mutationBusy) setRequestModalOpen(false); }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <View style={styles.modalIcon}><Ionicons name="time-outline" size={24} color={colors.coral} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalKicker}>EARLY LEAVE</Text>
                <Text style={styles.modalTitle}>Request Early Leave</Text>
              </View>
            </View>
            <View style={styles.modalContext}>
              <ContextFact label="Scheduled end" value={formatAttendanceTime(sessions[0]?.scheduledEnd)} />
              <ContextFact label="Current time" value={formatAttendanceTime(serverNowMs)} />
            </View>
            <Text style={styles.inputLabel}>Reason *</Text>
            <TextInput
              value={reason}
              onChangeText={(value) => { setReason(value); if (mutationError) setMutationError(''); }}
              placeholder="Enter reason"
              placeholderTextColor={colors.mutedText}
              style={styles.input}
              multiline
              maxLength={500}
              textAlignVertical="top"
              editable={!mutationBusy}
            />
            <View style={styles.inputMeta}><Text style={styles.inputCount}>{reason.length}/500</Text></View>
            {!!mutationError && <Text style={styles.modalError}>{mutationError}</Text>}
            <ActionButton
              label={mutationBusy ? 'Sending...' : 'Send Request'}
              icon="paper-plane-outline"
              onPress={() => void submitEarlyLeaveRequest()}
              disabled={!reason.trim() || !!mutationBusy}
            />
            <ActionButton label="Cancel" onPress={() => setRequestModalOpen(false)} secondary disabled={!!mutationBusy} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function AttendanceHero({
  mode,
  assigned,
  checkedIn,
  completed,
  preview,
  onBack,
}: {
  mode: 'trainer' | 'trainee';
  assigned: number;
  checkedIn: number;
  completed: number;
  preview: boolean;
  onBack: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  return (
    <LinearGradient colors={['#071C38', '#0B2B52', '#173B66']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.hero, compact && styles.heroCompact]}>
      <View pointerEvents="none" style={styles.heroOrbA} />
      <View pointerEvents="none" style={styles.heroOrbB} />
      <View style={styles.heroTop}>
        <TouchableOpacity style={styles.heroBack} onPress={onBack} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={21} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={[styles.modePill, preview && styles.previewPill]}>
          <View style={[styles.modeDot, { backgroundColor: preview ? '#9D8DEA' : '#65AF82' }]} />
          <Text style={styles.modeText}>{preview ? 'READ-ONLY PREVIEW' : mode === 'trainer' ? 'TRAINER STATION' : 'MY ATTENDANCE'}</Text>
        </View>
        <View style={styles.heroSpacer} />
      </View>
      <View style={styles.heroMain}>
        <View style={styles.heroCopy}>
          <Text style={styles.heroEyebrow}>TRAINEE ATTENDANCE</Text>
          <Text style={[styles.heroTitle, compact && styles.heroTitleCompact]}>{mode === 'trainer' ? 'Attendance Station' : 'My Attendance'}</Text>
          <Text style={styles.heroSubtitle}>{mode === 'trainer' ? 'Attendance for today\'s assigned trainees.' : 'Check in, check out, or request Early Leave.'}</Text>
        </View>
        {!compact ? <AttendanceStationGraphic /> : <AttendanceStationGraphic compact />}
      </View>
      {mode === 'trainer' ? (
        <View style={styles.heroMetrics}>
          <HeroMetric value={assigned} label="ASSIGNED" />
          <View style={styles.heroMetricDivider} />
          <HeroMetric value={checkedIn} label="ON DUTY" accent />
          <View style={styles.heroMetricDivider} />
          <HeroMetric value={completed} label="COMPLETE" />
        </View>
      ) : null}
    </LinearGradient>
  );
}

function HeroMetric({ value, label, accent = false }: { value: number; label: string; accent?: boolean }) {
  return <View style={styles.heroMetric}><Text style={[styles.heroMetricValue, accent && styles.heroMetricValueAccent]}>{value}</Text><Text style={styles.heroMetricLabel}>{label}</Text></View>;
}

function SessionCard({
  session,
  serverNowMs,
  readOnly,
  busy,
  onApprove,
  onReject,
  onShowQr,
}: {
  session: TraineeAttendanceSession;
  serverNowMs: number;
  readOnly: boolean;
  busy: string;
  onApprove: () => void;
  onReject: () => void;
  onShowQr: () => void;
}) {
  const active = session.status === 'CHECKED_IN';
  const complete = session.status === 'CHECKED_OUT' || session.status === 'EARLY_LEAVE_APPROVED' || session.status === 'AUTO_CHECKED_OUT';
  const request = session.earlyLeaveRequest;
  const requestStatus = request
    && (request.status === 'PENDING' || request.status === 'APPROVED_WAITING_SCAN')
    && serverNowMs >= session.scheduledEndMs
      ? 'EXPIRED'
      : request?.status || '';
  const pendingRequest = active && requestStatus === 'PENDING';
  const approvedRequest = active && requestStatus === 'APPROVED_WAITING_SCAN';
  const tone = complete ? 'complete' : active ? 'active' : 'pending';
  return (
    <View style={styles.sessionCard}>
      <View style={styles.sessionTop}>
        <View style={[styles.sessionAvatar, tone === 'active' && styles.sessionAvatarActive, tone === 'complete' && styles.sessionAvatarComplete]}>
          <Ionicons name={complete ? 'checkmark' : active ? 'pulse-outline' : 'person-outline'} size={18} color={complete || active ? '#FFFFFF' : colors.navy} />
        </View>
        <View style={styles.sessionCopy}>
          <Text style={styles.sessionName}>{session.traineeName}</Text>
          <Text style={styles.sessionMeta}>{session.area.toUpperCase()} {'\u00B7'} {session.shift === 'night' ? 'Night Shift' : 'Day Shift'} {'\u00B7'} {session.startTime}{'\u2013'}{session.endTime}</Text>
        </View>
        <StatusPill status={session.status} />
      </View>

      {(pendingRequest || approvedRequest) && request ? (
        <View style={[styles.requestCard, approvedRequest && styles.requestCardApproved]}>
          <View style={styles.requestCardHead}>
            <View style={[styles.requestStateDot, approvedRequest && styles.requestStateDotApproved]} />
            <Text style={[styles.requestStateText, approvedRequest && styles.requestStateTextApproved]}>
              {approvedRequest ? 'APPROVED \u00B7 WAITING FOR SCAN' : 'EARLY LEAVE REQUEST'}
            </Text>
          </View>
          <Text style={styles.requestReason}>{request.reason}</Text>
          {!readOnly && pendingRequest ? (
            <View style={styles.requestActions}>
              <TouchableOpacity style={[styles.requestDecision, styles.requestApprove, !!busy && styles.disabled]} onPress={onApprove} disabled={!!busy} activeOpacity={0.84} accessibilityRole="button">
                {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="checkmark" size={16} color="#FFFFFF" />}
                <Text style={styles.requestApproveText}>Approve</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.requestDecision, styles.requestReject, !!busy && styles.disabled]} onPress={onReject} disabled={!!busy} activeOpacity={0.84} accessibilityRole="button">
                <Ionicons name="close" size={16} color="#A8433B" />
                <Text style={styles.requestRejectText}>Reject</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {!readOnly && approvedRequest ? (
            <TouchableOpacity style={[styles.showQrButton, !!busy && styles.disabled]} onPress={onShowQr} disabled={!!busy} activeOpacity={0.84} accessibilityRole="button">
              <Ionicons name="qr-code-outline" size={17} color="#FFFFFF" />
              <Text style={styles.showQrText}>Show QR</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <View style={styles.sessionFooter}>
        <View style={styles.sessionTime}>
          <Ionicons name="time-outline" size={14} color={colors.mutedText} />
          <Text style={styles.sessionTimeText}>{session.checkInAtMs ? `Checked in ${formatAttendanceTime(session.checkInAtMs)}` : attendanceStatusLabel(session.status)}</Text>
        </View>
      </View>
    </View>
  );
}

function StatusPill({ status }: { status: string }) {
  const complete = status === 'CHECKED_OUT' || status === 'EARLY_LEAVE_APPROVED' || status === 'AUTO_CHECKED_OUT';
  const active = status === 'CHECKED_IN';
  const absent = status === 'ABSENT';
  const eventAdjusted = status === 'EVENT_ADJUSTED';
  const bg = complete ? '#E8F6EE' : active ? '#E7F6FD' : absent ? '#FFF0EE' : eventAdjusted ? '#F0EDFF' : '#FFF1D9';
  const fg = complete ? '#2B7655' : active ? '#345EA8' : absent ? '#B54539' : eventAdjusted ? colors.purple : '#8F5A00';
  const label = status === 'AUTO_CHECKED_OUT' ? 'AUTO' : absent ? 'ABSENT' : eventAdjusted ? 'EVENT' : complete ? 'DONE' : active ? 'ON DUTY' : 'WAITING';
  return <View style={[styles.statusPill, { backgroundColor: bg }]}><View style={[styles.statusPillDot, { backgroundColor: fg }]} /><Text style={[styles.statusPillText, { color: fg }]}>{label}</Text></View>;
}

function TraineePanel({
  session,
  serverNowMs,
  readOnly,
  busy,
  onScan,
  onRequest,
  onCancelRequest,
}: {
  session?: TraineeAttendanceSession;
  serverNowMs: number;
  readOnly: boolean;
  busy: string;
  onScan: (purpose: TraineeAttendanceAction) => void;
  onRequest: () => void;
  onCancelRequest: (session: TraineeAttendanceSession) => void;
}) {
  if (!session) return null;
  const checkedIn = session.status === 'CHECKED_IN';
  const autoCheckout = session.status === 'AUTO_CHECKED_OUT';
  const absent = session.status === 'ABSENT';
  const eventAdjusted = session.status === 'EVENT_ADJUSTED';
  const complete = session.status === 'CHECKED_OUT' || session.status === 'EARLY_LEAVE_APPROVED' || autoCheckout;
  const terminal = complete || absent || eventAdjusted;
  const request = session.earlyLeaveRequest;
  const requestStatus = request
    && (request.status === 'PENDING' || request.status === 'APPROVED_WAITING_SCAN')
    && serverNowMs >= session.scheduledEndMs
      ? 'EXPIRED'
      : request?.status || '';
  const title = session.status === 'EARLY_LEAVE_APPROVED' ? 'Early Leave completed' : autoCheckout ? 'Auto checkout' : session.status === 'CHECKED_OUT' ? 'Shift complete' : absent ? 'Absent' : eventAdjusted ? (session.eventContext?.eventTypeLabel || 'Schedule adjusted') : checkedIn ? 'Checked in' : 'Ready to check in';
  const timestamp = autoCheckout ? session.autoCheckoutAtMs : complete ? session.checkOutAtMs : session.checkInAtMs;
  const tone = complete ? '#3C9B73' : absent ? '#B54539' : eventAdjusted ? '#6651C7' : checkedIn ? '#6651C7' : colors.coral;
  const normalCheckoutOpen = checkedIn && serverNowMs >= session.normalCheckoutOpensAtMs && serverNowMs < session.normalCheckoutClosesAtMs;
  const beforeShiftEnd = checkedIn && serverNowMs < session.scheduledEndMs;
  const earlyLeaveOpen = checkedIn && serverNowMs >= session.scheduledStartMs && serverNowMs < session.scheduledEndMs;

  return (
    <>
      <View style={styles.traineeStatusCard}>
        <LinearGradient colors={complete ? ['#0E3C37', '#165A4D', '#1D6C58'] : ['#071C38', '#0B2B52', '#173B66']} style={StyleSheet.absoluteFillObject} />
        <View pointerEvents="none" style={[styles.traineeStatusOrb, { backgroundColor: `${tone}22` }]} />
        <View style={[styles.traineeStatusIcon, { backgroundColor: tone }]}>
          <Ionicons name={complete ? 'checkmark-circle-outline' : checkedIn ? 'pulse-outline' : 'scan-outline'} size={28} color="#FFFFFF" />
        </View>
        <Text style={styles.traineeStatusKicker}>TODAY&apos;S ATTENDANCE</Text>
        <Text style={styles.traineeStatusTitle}>{title}</Text>
        {!!timestamp && <Text style={styles.traineeStatusTime}>{formatAttendanceTime(timestamp)}</Text>}
        <Text style={styles.traineeStatusMeta}>{session.area.toUpperCase()} {'\u00B7'} {session.shift === 'night' ? 'Night Shift' : 'Day Shift'} {'\u00B7'} {session.startTime}{'\u2013'}{session.endTime}</Text>
        {session.status === 'EARLY_LEAVE_APPROVED' ? <Text style={styles.traineeStatusNote}>Scheduled until {formatAttendanceTime(session.scheduledEnd)}</Text> : null}
        {autoCheckout ? <Text style={styles.traineeStatusNote}>No checkout scan recorded</Text> : null}
        {!!session.eventContext ? <Text style={styles.traineeStatusNote}>{session.eventContext.eventTypeLabel}{session.eventContext.impactKind === 'code_change' && session.baseShiftCode !== session.shiftCode ? ` · ${session.baseShiftCode} → ${session.shiftCode}` : ''}</Text> : null}
      </View>

      {readOnly ? (
        <View style={styles.readOnlyNotice}>
          <Ionicons name="eye-outline" size={17} color={colors.purple} />
          <Text style={styles.readOnlyText}>Read-only preview</Text>
        </View>
      ) : null}

      {!terminal && !checkedIn ? (
        <ActionButton label="Scan Check-in QR" icon="camera-outline" onPress={() => onScan('check_in')} disabled={readOnly} />
      ) : null}

      {!terminal && normalCheckoutOpen ? (
        <ActionButton label="Scan Check-out QR" icon="camera-outline" onPress={() => onScan('check_out')} disabled={readOnly} />
      ) : null}

      {!terminal && beforeShiftEnd && requestStatus === 'PENDING' && request ? (
        <View style={styles.traineeRequestCard}>
          <View style={styles.traineeRequestHead}>
            <View style={styles.requestStateDot} />
            <Text style={styles.requestStateText}>PENDING TRAINER APPROVAL</Text>
          </View>
          <Text style={styles.requestReason}>{request.reason}</Text>
          {!readOnly ? (
            <TouchableOpacity style={[styles.cancelRequestButton, !!busy && styles.disabled]} onPress={() => onCancelRequest(session)} disabled={!!busy} activeOpacity={0.84} accessibilityRole="button">
              <Text style={styles.cancelRequestText}>{busy ? 'Cancelling...' : 'Cancel Request'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {!terminal && beforeShiftEnd && requestStatus === 'APPROVED_WAITING_SCAN' && request ? (
        <View style={[styles.traineeRequestCard, styles.requestCardApproved]}>
          <View style={styles.traineeRequestHead}>
            <View style={[styles.requestStateDot, styles.requestStateDotApproved]} />
            <Text style={[styles.requestStateText, styles.requestStateTextApproved]}>EARLY LEAVE APPROVED</Text>
          </View>
          <Text style={styles.requestReason}>{request.reason}</Text>
          <ActionButton label="Scan Early Leave QR" icon="camera-outline" onPress={() => onScan('early_leave')} disabled={readOnly} />
        </View>
      ) : null}

      {!terminal && earlyLeaveOpen && !['PENDING', 'APPROVED_WAITING_SCAN'].includes(requestStatus) ? (
        <ActionButton label="Request Early Leave" icon="time-outline" onPress={onRequest} secondary disabled={readOnly || !!busy} />
      ) : null}

      {!terminal && checkedIn && serverNowMs >= session.normalCheckoutClosesAtMs ? (
        <View style={styles.windowClosed}>
          <Ionicons name="information-circle-outline" size={18} color="#8F5A00" />
          <Text style={styles.windowClosedText}>Check-out window closed. Contact Education if correction is needed.</Text>
        </View>
      ) : null}
    </>
  );
}

function ActionButton({ label, subtitle, icon, onPress, secondary = false, disabled = false }: { label: string; subtitle?: string; icon?: any; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return (
    <TouchableOpacity
      style={[styles.actionButton, secondary && styles.actionSecondary, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.86}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <View style={[styles.actionIcon, secondary && styles.actionIconSecondary]}>
        <Ionicons name={icon || 'arrow-forward'} size={20} color={secondary ? colors.navy : '#FFFFFF'} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.actionText, secondary && styles.actionTextSecondary]}>{label}</Text>
        {!!subtitle && <Text style={[styles.actionSub, secondary && styles.actionSubSecondary]}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={secondary ? colors.mutedText : 'rgba(255,255,255,0.82)'} />
    </TouchableOpacity>
  );
}

function ContextFact({ label, value }: { label: string; value: string }) {
  return <View style={styles.contextFact}><Text style={styles.contextLabel}>{label}</Text><Text style={styles.contextValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 46, width: '100%', maxWidth: 960, alignSelf: 'center' },
  center: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingCopy: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800' },

  hero: { minHeight: 244, borderRadius: 30, padding: 18, overflow: 'hidden', marginBottom: 16, ...shadow.soft },
  heroCompact: { minHeight: 226, padding: 16, borderRadius: 27 },
  heroOrbA: { position: 'absolute', width: 230, height: 230, borderRadius: 115, right: -92, top: -94, backgroundColor: 'rgba(110,159,229,0.12)' },
  heroOrbB: { position: 'absolute', width: 110, height: 110, borderRadius: 55, left: -44, bottom: -50, backgroundColor: 'rgba(255,111,97,0.10)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroBack: { width: 46, height: 46, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroSpacer: { width: 46, height: 46 },
  modePill: { minHeight: 30, borderRadius: 15, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  previewPill: { backgroundColor: 'rgba(157,141,234,0.16)' },
  modeDot: { width: 7, height: 7, borderRadius: 4 },
  modeText: { color: '#EAF2FC', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.45 },
  heroMain: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 9 },
  heroCopy: { flex: 1, minWidth: 0 },
  heroEyebrow: { color: '#FFB2AA', fontSize: 10.5, lineHeight: 13, fontWeight: '900', letterSpacing: 1.05 },
  heroTitle: { color: '#FFFFFF', fontSize: 29, lineHeight: 34, fontWeight: '900', letterSpacing: -0.45, marginTop: 4 },
  heroTitleCompact: { fontSize: 25, lineHeight: 30 },
  heroSubtitle: { color: '#D9E7F7', fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 6, maxWidth: 470 },
  heroMetrics: { marginTop: 10, minHeight: 52, borderRadius: 18, backgroundColor: 'rgba(4,20,42,0.32)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', flexDirection: 'row', alignItems: 'center' },
  heroMetric: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heroMetricValue: { color: '#FFFFFF', fontSize: 19, lineHeight: 22, fontWeight: '900' },
  heroMetricValueAccent: { color: '#A8E9C4' },
  heroMetricLabel: { color: 'rgba(255,255,255,0.56)', fontSize: 8.5, lineHeight: 11, fontWeight: '900', letterSpacing: 0.55, marginTop: 2 },
  heroMetricDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.10)' },

  stationHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 10, paddingHorizontal: 2 },
  stationIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  sectionKicker: { color: colors.coral, fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.85 },
  stationTitle: { color: colors.text, fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 1 },
  stationSub: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  actionRow: { gap: 9, marginBottom: 10 },
  actionButton: { minHeight: 64, borderRadius: 20, backgroundColor: colors.navy, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10, ...shadow.soft },
  actionSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  actionIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral },
  actionIconSecondary: { backgroundColor: colors.coralSoft },
  actionText: { color: '#FFFFFF', fontSize: 14.5, lineHeight: 18, fontWeight: '900' },
  actionTextSecondary: { color: colors.text },
  actionSub: { color: 'rgba(255,255,255,0.66)', fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  actionSubSecondary: { color: colors.mutedText },
  disabled: { opacity: 0.42 },

  readOnlyNotice: { minHeight: 48, borderRadius: 17, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.purpleSoft, borderWidth: 1, borderColor: 'rgba(102,81,199,0.14)', flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 11 },
  readOnlyText: { flex: 1, color: '#5B4DB2', fontSize: 11.8, lineHeight: 16, fontWeight: '800' },
  sectionHeading: { minHeight: 52, marginTop: 6, marginBottom: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionTitle: { color: colors.text, fontSize: 19, lineHeight: 23, fontWeight: '900' },
  sectionSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  sectionCount: { minWidth: 34, height: 34, borderRadius: 13, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  sectionCountText: { color: '#B54539', fontSize: 13, fontWeight: '900' },

  sessionCard: { marginBottom: 10, padding: 13, borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  sessionTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sessionAvatar: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream2 },
  sessionAvatarActive: { backgroundColor: '#4E79BD' },
  sessionAvatarComplete: { backgroundColor: '#3C9B73' },
  sessionCopy: { flex: 1, minWidth: 0 },
  sessionName: { color: colors.text, fontSize: 15.5, lineHeight: 19, fontWeight: '900' },
  sessionMeta: { marginTop: 3, color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700' },
  statusPill: { minHeight: 27, borderRadius: 999, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusPillDot: { width: 6, height: 6, borderRadius: 3 },
  statusPillText: { fontSize: 8.5, fontWeight: '900', letterSpacing: 0.4 },
  sessionFooter: { minHeight: 36, marginTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  requestCard: { marginTop: 11, borderRadius: 17, padding: 11, backgroundColor: '#FFF6F2', borderWidth: 1, borderColor: '#F2D3C9' },
  requestCardApproved: { backgroundColor: '#EFF8F3', borderColor: '#CFE8D8' },
  requestCardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  traineeRequestHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  requestStateDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.coral },
  requestStateDotApproved: { backgroundColor: colors.sage },
  requestStateText: { color: '#A65338', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.6 },
  requestStateTextApproved: { color: '#2B7655' },
  requestReason: { marginTop: 6, color: colors.text, fontSize: 12.5, lineHeight: 17, fontWeight: '800' },
  requestActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  requestDecision: { flex: 1, minHeight: 42, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  requestApprove: { backgroundColor: colors.navy },
  requestReject: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#F0CDC8' },
  requestApproveText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  requestRejectText: { color: '#A8433B', fontSize: 11.5, fontWeight: '900' },
  showQrButton: { minHeight: 42, marginTop: 10, borderRadius: 14, backgroundColor: colors.navy, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  showQrText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '900' },
  sessionTime: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  sessionTimeText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '800', flexShrink: 1 },
  earlyButton: { minHeight: 32, paddingHorizontal: 9, borderRadius: 12, backgroundColor: '#FFF0E9', flexDirection: 'row', alignItems: 'center', gap: 5 },
  earlyButtonText: { color: '#B84D2F', fontSize: 10.5, fontWeight: '900' },

  traineeStatusCard: { minHeight: 238, borderRadius: 30, padding: 20, alignItems: 'center', overflow: 'hidden', marginBottom: 13, ...shadow.soft },
  traineeStatusOrb: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -74, top: -88 },
  traineeStatusIcon: { width: 62, height: 62, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: 'rgba(255,255,255,0.16)' },
  traineeStatusKicker: { marginTop: 13, color: '#FFB2AA', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.95 },
  traineeStatusTitle: { marginTop: 3, color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900', textAlign: 'center' },
  traineeStatusTime: { marginTop: 4, color: '#FFFFFF', fontSize: 34, lineHeight: 38, fontWeight: '900' },
  traineeStatusMeta: { marginTop: 7, color: '#D9E7F7', fontSize: 12.5, lineHeight: 17, fontWeight: '800', textAlign: 'center' },
  traineeStatusNote: { marginTop: 6, color: '#BFF2D7', fontSize: 11.5, lineHeight: 15, fontWeight: '900' },
  traineeRequestCard: { marginBottom: 10, borderRadius: 20, padding: 12, backgroundColor: '#FFF6F2', borderWidth: 1, borderColor: '#F2D3C9' },
  cancelRequestButton: { minHeight: 40, marginTop: 10, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#F0CDC8' },
  cancelRequestText: { color: '#A8433B', fontSize: 11.5, fontWeight: '900' },
  mutationError: { minHeight: 44, marginBottom: 10, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 9, backgroundColor: '#FFF0EE', flexDirection: 'row', alignItems: 'center', gap: 7 },
  mutationErrorText: { flex: 1, color: '#A8433B', fontSize: 11.5, lineHeight: 16, fontWeight: '800' },
  hint: { marginTop: 10, textAlign: 'center', color: colors.mutedText, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  windowClosed: { marginTop: 8, minHeight: 52, borderRadius: 17, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.amberSoft, flexDirection: 'row', alignItems: 'center', gap: 8 },
  windowClosedText: { flex: 1, color: '#6E4B12', fontSize: 11.8, lineHeight: 17, fontWeight: '800' },

  notice: { marginTop: 8, borderRadius: 24, backgroundColor: '#FFFFFF', padding: 22, alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  noticeIcon: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  noticeTitle: { fontSize: 18, fontWeight: '900', color: colors.text },
  noticeCopy: { color: colors.mutedText, textAlign: 'center', lineHeight: 19, fontWeight: '700' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(7,22,40,0.58)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  modalCard: { width: '100%', maxWidth: 460, borderRadius: 28, backgroundColor: colors.cream, padding: 18, ...shadow.soft },
  modalHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  modalIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  modalKicker: { color: colors.coral, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.85 },
  modalTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 2 },
  modalContext: { flexDirection: 'row', gap: 8, marginTop: 14 },
  contextFact: { flex: 1, minHeight: 58, borderRadius: 17, padding: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder },
  contextLabel: { color: colors.mutedText, fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.5 },
  contextValue: { color: colors.text, fontSize: 15, lineHeight: 19, fontWeight: '900', marginTop: 4 },
  inputLabel: { color: colors.text, fontSize: 11.5, fontWeight: '900', marginTop: 14, marginBottom: 6 },
  input: { minHeight: 86, borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 17, padding: 12, color: colors.text, backgroundColor: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  inputMeta: { minHeight: 24, alignItems: 'flex-end', justifyContent: 'center' },
  inputCount: { color: colors.mutedText, fontSize: 10.5, fontWeight: '800' },
  modalError: { color: '#A8433B', fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginBottom: 2 },
});
