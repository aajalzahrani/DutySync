import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  submitSelfTraineeAttendance,
  submitTraineeBreak,
  submitPreceptorChangeRequest,
} from './traineeAttendance/traineeAttendanceService';
import type { PreceptorChangeRequest, AttendanceVerificationMode, AttendanceVerificationSettings, TraineeAttendanceAction, TraineeAttendanceSession } from './traineeAttendance/traineeAttendanceTypes';

function verificationPolicyMode(settings: AttendanceVerificationSettings | null, action: 'check_in' | 'check_out'): AttendanceVerificationMode {
  const specific = action === 'check_in' ? settings?.checkInMode : settings?.checkOutMode;
  if (specific === 'DIRECT' || specific === 'QR' || specific === 'RANDOM') return specific;
  return settings?.mode === 'DIRECT' ? 'DIRECT' : 'QR';
}

function verificationRequiredMethod(session: TraineeAttendanceSession | undefined, settings: AttendanceVerificationSettings | null, action: 'check_in' | 'check_out') {
  if (!session) return 'QR' as const;
  if (session.selfAttendanceAllowed === true) return 'DIRECT' as const;
  const resolved = action === 'check_in' ? session.checkInVerificationRequired : session.checkOutVerificationRequired;
  if (resolved === 'DIRECT' || resolved === 'QR') return resolved;
  return verificationPolicyMode(settings, action) === 'DIRECT' ? 'DIRECT' as const : 'QR' as const;
}

export default function TraineeAttendanceScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const mode = route?.params?.mode === 'trainee' ? 'trainee' : 'trainer';
  const viewAsPreview = appSession.isViewAsActive && isViewAsEmployeePreview();
  useAndroidNoHistoryBackFallback(navigation, APP_HOME_FALLBACK);

  const [sessions, setSessions] = useState<TraineeAttendanceSession[]>([]);
  const [dateKey, setDateKey] = useState('');
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [verificationSettings, setVerificationSettings] = useState<AttendanceVerificationSettings | null>(null);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [lastServerSyncMs, setLastServerSyncMs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [change, setChange] = useState<PreceptorChangeRequest | null>(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeReason, setChangeReason] = useState('');
  const [changeMessage, setChangeMessage] = useState('');
  const [reason, setReason] = useState('');
  const [selfLateModalOpen, setSelfLateModalOpen] = useState(false);
  const [selfLateReason, setSelfLateReason] = useState('');
  const [mutationBusy, setMutationBusy] = useState('');
  const [mutationError, setMutationError] = useState('');
  const [dailyProgressBlock, setDailyProgressBlock] = useState<{ dateKey: string; status: string } | null>(null);
  const mutationRequestIds = useRef<Record<string, string>>({});

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      if (mode === 'trainee') {
        const result = await loadTraineeAttendanceHome('', !viewAsPreview);
        setChange(result.preceptorChange || null);
        setDateKey(result.dateKey);
        setServerOffsetMs(result.serverNowMs - Date.now());
        setLastServerSyncMs(result.serverNowMs);
        setVerificationSettings(result.verificationSettings || null);
        setSessions([result.session]);
      } else {
        const result = await loadTrainerAttendanceHome();
        setDateKey(result.dateKey);
        setServerOffsetMs(result.serverNowMs - Date.now());
        setLastServerSyncMs(result.serverNowMs);
        setVerificationSettings(result.verificationSettings || null);
        setSessions(result.sessions);
      }
    } catch (loadError: any) {
      console.log('Attendance load error:', loadError); setError('Attendance is unavailable right now.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [mode, viewAsPreview]);

  useEffect(() => {
    void load();
    const unsubscribe = navigation?.addListener?.('focus', () => { void load(true); });
    return () => unsubscribe?.();
  }, [load, navigation]);

  useEffect(() => {
    const timer = setInterval(() => setClockNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const checkedIn = useMemo(() => sessions.filter((item) => item.status === 'CHECKED_IN'), [sessions]);
  const qrCheckInSessions = useMemo(() => sessions.filter((item) => item.status === 'NOT_CHECKED_IN' && verificationRequiredMethod(item, verificationSettings, 'check_in') === 'QR'), [sessions, verificationSettings]);
  const qrCheckedIn = useMemo(() => checkedIn.filter((item) => verificationRequiredMethod(item, verificationSettings, 'check_out') === 'QR'), [checkedIn, verificationSettings]);
  const completed = useMemo(() => sessions.filter((item) => item.status === 'CHECKED_OUT' || item.status === 'EARLY_LEAVE_APPROVED' || item.status === 'AUTO_CHECKED_OUT'), [sessions]);
  const serverNowMs = clockNowMs + serverOffsetMs;
  const checkInQrAvailable = qrCheckInSessions.some((item) => serverNowMs >= item.checkInQrOpensAtMs && serverNowMs < item.checkInQrClosesAtMs);
  const nextCheckInOpen = qrCheckInSessions.filter((item) => serverNowMs < item.checkInQrOpensAtMs).sort((a, b) => a.checkInQrOpensAtMs - b.checkInQrOpensAtMs)[0];
  const normalCheckoutAvailable = qrCheckedIn.some((item) => serverNowMs >= item.normalCheckoutOpensAtMs && serverNowMs < item.normalCheckoutClosesAtMs);
  const breakRefreshRef = useRef('');

  useEffect(() => {
    const active = mode === 'trainee' ? sessions[0] : undefined;
    if (!active?.breakOnGoing || !active.activeBreakAutoEndAtMs || serverNowMs < active.activeBreakAutoEndAtMs) return;
    const key = `${active.sessionId}:${active.activeBreakId}:${active.activeBreakAutoEndAtMs}`;
    if (breakRefreshRef.current === key) return;
    breakRefreshRef.current = key;
    void load(true);
  }, [load, mode, serverNowMs, sessions]);

  async function sendChangeRequest() {
    const session = sessions[0];
    if (!session || !changeReason.trim() || mutationBusy || viewAsPreview || change?.status !== 'available') return;
    setMutationBusy('preceptor_change'); setChangeMessage('');
    try { const result = await submitPreceptorChangeRequest({ dateKey: session.date || dateKey, sessionId: session.sessionId, reason: changeReason.trim() });
      setChange(result.request); setChangeOpen(false); setChangeReason('');
    } catch { setChangeMessage('Could not verify the current Supervisor or assignment. Refresh and try again, or contact Education.'); }
    finally { setMutationBusy(''); }
  }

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

  function canUseDirectAttendance(session: TraineeAttendanceSession | undefined, action: 'check_in' | 'check_out') {
    return verificationRequiredMethod(session, verificationSettings, action) === 'DIRECT';
  }

  function replaceSession(next: TraineeAttendanceSession) {
    setSessions((current) => current.map((item) => item.sessionId === next.sessionId ? next : item));
  }

  async function submitSelfAttendance(session: TraineeAttendanceSession, attendanceAction: 'check_in' | 'check_out', lateJustification = '') {
    if (viewAsPreview || mode !== 'trainee' || !canUseDirectAttendance(session, attendanceAction) || mutationBusy) return;
    const key = `self_${attendanceAction}_${session.sessionId}`;
    setMutationBusy(key);
    setMutationError('');
    try {
      const result = await submitSelfTraineeAttendance({
        dateKey: session.date || dateKey,
        sessionId: session.sessionId,
        attendanceAction,
        clientRequestId: mutationRequestId(key),
        lateJustification: lateJustification.trim(),
      });
      replaceSession(result.session);
      finishMutation(key);
      if (attendanceAction === 'check_in') {
        setSelfLateReason('');
        setSelfLateModalOpen(false);
      }
    } catch (selfError: any) {
      console.log('Attendance action error:', selfError);
      const rawMessage = String(selfError?.message || '');
      const message = `Could not ${attendanceAction === 'check_in' ? 'check in' : 'check out'} right now.`;
      const details = selfError?.details && typeof selfError.details === 'object' ? selfError.details : {};
      const reasonCode = String(details?.code || '').trim().toLowerCase();
      // The message fallback is only for old deployed backends that do not yet send structured codes.
      const legacy = !reasonCode;
      const progressRequired = reasonCode === 'daily_clinical_progress_required'
        || (legacy && /(?:Daily Clinical Progress|Daily Statistics and Evaluation).*before checking out/i.test(rawMessage));
      const qrRequired = reasonCode === 'attendance_qr_required' || reasonCode === 'attendance_verification_changed'
        || (legacy && /QR verification is required|Attendance verification changed/i.test(rawMessage));
      const lateReasonRequired = reasonCode === 'attendance_late_justification_required'
        || (legacy && /justification.*required|reason.*required/i.test(rawMessage));
      if (attendanceAction === 'check_out' && progressRequired) {
        setMutationError('');
        setDailyProgressBlock({ dateKey: String(details?.dateKey || session.date || dateKey || '').trim(), status: String(details?.status || 'not_started') });
      } else if (qrRequired) {
        await load(true);
        setMutationError('Attendance method changed. Use the option now shown.');
      } else if (attendanceAction === 'check_in' && !lateJustification.trim() && lateReasonRequired) {
        setSelfLateModalOpen(true);
        setMutationError('Add a reason to check in.');
      } else {
        setMutationError(message);
      }
    } finally {
      setMutationBusy('');
    }
  }

  async function submitBreak(session: TraineeAttendanceSession, breakAction: 'start' | 'end') {
    if (viewAsPreview || mode !== 'trainee' || mutationBusy) return;
    const key = `break_${breakAction}_${session.sessionId}`;
    setMutationBusy(key);
    setMutationError('');
    try {
      const result = await submitTraineeBreak({
        dateKey: session.date || dateKey,
        sessionId: session.sessionId,
        breakAction,
        clientRequestId: mutationRequestId(key),
      });
      replaceSession(result.session);
      if (result.serverNowMs) {
        setServerOffsetMs(result.serverNowMs - Date.now());
        setLastServerSyncMs(result.serverNowMs);
      } else {
        setLastServerSyncMs(Date.now() + serverOffsetMs);
      }
      finishMutation(key);
    } catch (breakError: any) {
      console.log('Attendance break error:', breakError); setMutationError(`Could not ${breakAction === 'start' ? 'start' : 'end'} break right now.`);
    } finally {
      setMutationBusy('');
    }
  }

  function beginSelfCheckIn(session: TraineeAttendanceSession) {
    if (viewAsPreview || mode !== 'trainee' || !canUseDirectAttendance(session, 'check_in') || mutationBusy) return;
    setMutationError('');
    if (serverNowMs >= session.scheduledStartMs + 60 * 1000) {
      setSelfLateReason('');
      setSelfLateModalOpen(true);
      return;
    }
    void submitSelfAttendance(session, 'check_in');
  }

  function closeSelfLateModal() {
    if (mutationBusy) return;
    const session = sessions[0];
    if (session) finishMutation(`self_check_in_${session.sessionId}`);
    setSelfLateReason('');
    setMutationError('');
    setSelfLateModalOpen(false);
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
      console.log('Early Leave request error:', requestError); setMutationError('Could not send the Early Leave request.');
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
      console.log('Early Leave cancel error:', cancelError); setMutationError('Could not cancel the Early Leave request.');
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
      console.log('Early Leave decision error:', decisionError); setMutationError(`Could not ${decision} this Early Leave request.`);
    } finally {
      setMutationBusy('');
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={appearanceColor(colors.coral, 'accent')} />}
        showsVerticalScrollIndicator={false}
      >
        <AttendanceHero
          mode={mode}
          assigned={sessions.length}
          checkedIn={checkedIn.length}
          completed={completed.length}
          preview={viewAsPreview}
          directAttendance={mode === 'trainee' && !!sessions[0] && canUseDirectAttendance(sessions[0], sessions[0].status === 'CHECKED_IN' ? 'check_out' : 'check_in')}
          independentRotation={mode === 'trainee' && sessions[0]?.selfAttendanceAllowed === true}
          onBack={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
        />

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
            <Text style={styles.loadingCopy}>Loading today&apos;s attendance</Text>
          </View>
        ) : error ? (
          <View style={styles.notice}>
            <View style={styles.noticeIcon}><Ionicons name="alert-circle-outline" size={27} color={appearanceColor(colors.coral, 'accent')} /></View>
            <Text style={styles.noticeTitle}>Attendance unavailable</Text>
            <Text style={styles.noticeCopy}>{error}</Text>
            <ActionButton label="Try Again" onPress={() => void load()} secondary />
          </View>
        ) : mode === 'trainer' ? (
          <>
            <View style={styles.stationHeader}>
              <View style={styles.stationIcon}><Ionicons name="radio-outline" size={19} color={appearanceColor(colors.coral, 'accent')} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionKicker}>ATTENDANCE STATION</Text>
                <Text style={styles.stationTitle}>Today&apos;s attendance</Text>
              </View>
            </View>

            <View style={styles.actionRow}>
              <ActionButton
                label="Check-in QR"
                subtitle={checkInQrAvailable ? 'Ready for orientees requiring QR' : nextCheckInOpen ? `Opens ${formatAttendanceTime(nextCheckInOpen.checkInQrOpensAtMs)}` : 'No orientee currently requires QR'}
                icon="qr-code-outline"
                onPress={() => openQr('check_in')}
                disabled={viewAsPreview || !checkInQrAvailable}
              />
              <ActionButton
                label="Check-out QR"
                subtitle={normalCheckoutAvailable ? 'Ready for orientees requiring QR' : qrCheckedIn.length ? 'Opens at scheduled shift end' : 'No orientee currently requires QR'}
                icon="exit-outline"
                onPress={() => openQr('check_out')}
                disabled={viewAsPreview || !normalCheckoutAvailable}
                secondary
              />
            </View>

            {!qrCheckInSessions.length && !qrCheckedIn.length ? (
              <View style={styles.directModeNotice}>
                <View style={styles.directModeIcon}><Ionicons name="phone-portrait-outline" size={18} color={appearanceColor("#345EA8", 'info')} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.directModeKicker}>ATTENDANCE METHOD</Text>
                  <Text style={styles.directModeText}>No QR needed for today&apos;s attendance.</Text>
                </View>
                <View style={styles.directModeBadge}><Text style={styles.directModeBadgeText}>ACTIVE</Text></View>
              </View>
            ) : null}

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>Assigned orientees</Text>
                <Text style={styles.sectionSubtitle}>{sessions.length ? `${sessions.length} expected today` : 'No orientees assigned today'}</Text>
              </View>
              <View style={styles.sectionCount}><Text style={styles.sectionCountText}>{sessions.length}</Text></View>
            </View>

            {!!mutationError && (
              <View style={styles.mutationError}>
                <Ionicons name="alert-circle-outline" size={16} color={appearanceColor("#B9443A", 'danger')} />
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
                <Ionicons name="alert-circle-outline" size={16} color={appearanceColor("#B9443A", 'danger')} />
                <Text style={styles.mutationErrorText}>{mutationError}</Text>
              </View>
            )}
            {!change && !!sessions[0]?.trainerEmployeeId && !sessions[0].selfAttendanceAllowed && <View style={styles.notice}>
              <Text style={styles.noticeTitle}>Assigned Preceptor</Text>
              <Text style={styles.noticeCopy}>{sessions[0].trainerName} · ID {sessions[0].trainerEmployeeId}</Text>
            </View>}
            {!!change && !viewAsPreview && <View style={styles.notice}>
              <Text style={styles.noticeTitle}>Preceptor change</Text>
              <Text style={styles.noticeCopy}>{change.preceptorName} · ID {change.preceptorEmployeeId} · {change.area.toUpperCase()} {change.shift}</Text>
              <Text style={styles.noticeCopy}>Supervisor On Duty: {change.supervisorName}</Text>
              {change.status === 'available' ? <ActionButton label="Request Preceptor Change" secondary disabled={!!mutationBusy} onPress={() => { setChangeReason(''); setChangeMessage(''); setChangeOpen(true); }} /> : <ActionButton label={change.status === 'pending' ? 'View pending request' : 'View request'} secondary onPress={() => navigation.navigate('PreceptorChangeRequest', { requestId: change.id })} />}
            </View>}
            {sessions[0] && !sessions[0].selfAttendanceAllowed && (!sessions[0].trainerEmployeeId || sessions[0].authorityStatus === 'TRAINER_REASSIGNMENT_REQUIRED') ? <View style={styles.notice}><Text style={styles.noticeTitle}>Preceptor assignment required</Text><Text style={styles.noticeCopy}>{change ? 'Your Supervisor can help restore your assignment. Attendance will be available once the assignment is confirmed.' : 'Contact Education or your Supervisor to confirm your assignment.'}</Text><ActionButton label="Refresh assignment" onPress={() => void load(true)} secondary /></View> : <TraineePanel
              session={sessions[0]}
              serverNowMs={serverNowMs}
              readOnly={viewAsPreview}
              busy={mutationBusy}
              syncedAtMs={lastServerSyncMs}
              checkInDirectEnabled={canUseDirectAttendance(sessions[0], 'check_in')}
              checkOutDirectEnabled={canUseDirectAttendance(sessions[0], 'check_out')}
              onScan={openScanner}
              onBreak={(session, action) => void submitBreak(session, action)}
              onSelfCheckIn={beginSelfCheckIn}
              onSelfCheckOut={(session) => void submitSelfAttendance(session, 'check_out')}
              onRequest={() => { setMutationError(''); setReason(''); setRequestModalOpen(true); }}
              onCancelRequest={(session) => void cancelRequest(session)}
            />}
          </>
        )}
      </ScrollView>

      <Modal visible={changeOpen} transparent animationType="fade" onRequestClose={() => { if (!mutationBusy) setChangeOpen(false); }}>
        <View style={styles.modalBackdrop}><View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Request Preceptor Change</Text>
          <Text style={styles.noticeCopy}>Your request goes to the Supervisor On Duty for your Preceptor's roster. Your current assignment will not change until an authorized response.</Text>
          <TextInput value={changeReason} onChangeText={setChangeReason} maxLength={500} multiline editable={!mutationBusy} placeholder="Reason for change (required)" accessibilityLabel="Reason for change" style={{ borderWidth: 1, borderColor: appearanceColor('#D8DCE7','border'), color: appearanceColor(colors.text,'text'), minHeight: 92, borderRadius: 14, padding: 12, marginVertical: 12 }} />
          {!!changeMessage && <Text style={styles.modalError}>{changeMessage}</Text>}
          <ActionButton label={mutationBusy === 'preceptor_change' ? 'Sending...' : 'Send request'} disabled={!!mutationBusy || !changeReason.trim()} onPress={() => void sendChangeRequest()} />
          <ActionButton label="Cancel" secondary disabled={!!mutationBusy} onPress={() => setChangeOpen(false)} />
        </View></View>
      </Modal>

      <Modal
        visible={!!dailyProgressBlock}
        transparent
        animationType="fade"
        onRequestClose={() => setDailyProgressBlock(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <View style={[styles.modalIcon, { backgroundColor: appearanceColor('#F0ECFF', 'violetSoft') }]}><Ionicons name="school-outline" size={24} color={appearanceColor(colors.purple, 'violet')} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalKicker, { color: appearanceColor(colors.purple, 'violet') }]}>CHECK-OUT REQUIREMENT</Text>
                <Text style={styles.modalTitle}>Complete Daily Statistics and Evaluation</Text>
              </View>
            </View>
            <Text style={styles.modalCopy}>Complete and submit today&apos;s Daily Statistics and Evaluation before checking out.</Text>
            <View style={styles.modalContext}>
              <ContextFact label="Clinical date" value={dailyProgressBlock?.dateKey || dateKey || 'Today'} />
              <ContextFact label="Progress" value={dailyProgressBlock?.status === 'returned_to_trainee' ? 'Update required' : dailyProgressBlock?.status === 'draft' ? 'In progress' : 'Not submitted'} />
            </View>
            <ActionButton
              label="Complete Progress"
              icon="school-outline"
              onPress={() => {
                const targetDate = dailyProgressBlock?.dateKey || dateKey;
                setDailyProgressBlock(null);
                navigation.navigate('DailyClinicalProgress', targetDate ? { dateKey: targetDate } : undefined);
              }}
            />
            <ActionButton label="Not Now" onPress={() => setDailyProgressBlock(null)} secondary />
          </View>
        </View>
      </Modal>

      <Modal
        visible={selfLateModalOpen}
        transparent
        animationType="fade"
        onRequestClose={closeSelfLateModal}
      >
        <KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <View style={[styles.modalIcon, styles.selfModalIcon]}><Ionicons name="time-outline" size={24} color={appearanceColor("#3868B3", 'info')} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalKicker, styles.selfModalKicker]}>LATE CHECK-IN</Text>
                <Text style={styles.modalTitle}>Add a quick note</Text>
              </View>
            </View>
            <View style={styles.modalContext}>
              <ContextFact label="Scheduled start" value={formatAttendanceTime(sessions[0]?.scheduledStart)} />
              <ContextFact label="Current time" value={formatAttendanceTime(serverNowMs)} />
            </View>
            <Text style={styles.inputLabel}>Reason *</Text>
            <TextInput
              value={selfLateReason}
              onChangeText={(value) => { setSelfLateReason(value); if (mutationError) setMutationError(''); }}
              placeholder="Brief reason for the late check-in"
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
              style={styles.input}
              multiline
              maxLength={500}
              textAlignVertical="top"
              editable={!mutationBusy}
            />
            <View style={styles.inputMeta}><Text style={styles.inputCount}>{selfLateReason.length}/500</Text></View>
            {!!mutationError && <Text style={styles.modalError}>{mutationError}</Text>}
            <ActionButton
              label={mutationBusy ? 'Checking in...' : 'Check In'}
              icon="log-in-outline"
              onPress={() => sessions[0] && void submitSelfAttendance(sessions[0], 'check_in', selfLateReason)}
              disabled={!selfLateReason.trim() || !!mutationBusy || !canUseDirectAttendance(sessions[0], 'check_in')}
            />
            <ActionButton label="Cancel" onPress={closeSelfLateModal} secondary disabled={!!mutationBusy} />
            </View>
          </ScrollView>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={requestModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!mutationBusy) setRequestModalOpen(false); }}
      >
        <KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.modalBackdrop}>
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <View style={styles.modalIcon}><Ionicons name="time-outline" size={24} color={appearanceColor(colors.coral, 'accent')} /></View>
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
              placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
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
          </ScrollView>
        </View>
        </KeyboardAvoidingView>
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
  directAttendance,
  independentRotation,
  onBack,
}: {
  mode: 'trainer' | 'trainee';
  assigned: number;
  checkedIn: number;
  completed: number;
  preview: boolean;
  directAttendance: boolean;
  independentRotation: boolean;
  onBack: () => void;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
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
          <Text style={styles.modeText}>{mode === 'trainer' ? 'PRECEPTOR STATION' : independentRotation ? 'SELF ATTENDANCE' : directAttendance ? 'DIRECT ATTENDANCE' : 'MY ATTENDANCE'}</Text>
        </View>
        <View style={styles.heroSpacer} />
      </View>
      <View style={styles.heroMain}>
        <View style={styles.heroCopy}>
          <Text style={styles.heroEyebrow}>ORIENTEE ATTENDANCE</Text>
          <Text style={[styles.heroTitle, compact && styles.heroTitleCompact]}>{mode === 'trainer' ? 'Attendance Station' : 'My Attendance'}</Text>
          <Text style={styles.heroSubtitle}>{mode === 'trainer' ? 'Attendance for today\'s assigned orientees.' : independentRotation ? 'Check in and out directly for your independent rotation.' : directAttendance ? 'Check in and out directly from your DutySync account.' : 'Check in, check out, or request Early Leave.'}</Text>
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
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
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
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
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
          <Ionicons name={complete ? 'checkmark' : active ? 'pulse-outline' : 'person-outline'} size={18} color={complete || active ? '#FFFFFF' : appearanceColor(colors.navy, 'text')} />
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
                <Ionicons name="close" size={16} color={appearanceColor("#A8433B", 'danger')} />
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
          <Ionicons name="time-outline" size={14} color={appearanceColor(colors.mutedText, 'secondary')} />
          <Text style={styles.sessionTimeText}>{session.checkInAtMs ? `Checked in ${formatAttendanceTime(session.checkInAtMs)}` : attendanceStatusLabel(session.status)}</Text>
        </View>
      </View>
    </View>
  );
}

function StatusPill({ status }: { status: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
  const complete = status === 'CHECKED_OUT' || status === 'EARLY_LEAVE_APPROVED' || status === 'AUTO_CHECKED_OUT';
  const active = status === 'CHECKED_IN';
  const absent = status === 'ABSENT';
  const eventAdjusted = status === 'EVENT_ADJUSTED';
  const bg = complete ? '#E8F6EE' : active ? '#E7F6FD' : absent ? '#FFF0EE' : eventAdjusted ? '#F0EDFF' : '#FFF1D9';
  const fg = complete ? '#2B7655' : active ? '#345EA8' : absent ? '#B54539' : eventAdjusted ? colors.purple : '#8F5A00';
  const label = status === 'AUTO_CHECKED_OUT' ? 'AUTO' : absent ? 'ABSENT' : eventAdjusted ? 'EVENT' : complete ? 'DONE' : active ? 'ON DUTY' : 'WAITING';
  return <View style={[styles.statusPill, { backgroundColor: appearance.color(bg, complete ? 'successSoft' : active ? 'infoSoft' : absent ? 'dangerSoft' : eventAdjusted ? 'violetSoft' : 'warningSoft') }]}><View style={[styles.statusPillDot, { backgroundColor: appearance.color(fg, complete ? 'success' : active ? 'info' : absent ? 'danger' : eventAdjusted ? 'violet' : 'warning') }]} /><Text style={[styles.statusPillText, { color: appearance.color(fg, complete ? 'success' : active ? 'info' : absent ? 'danger' : eventAdjusted ? 'violet' : 'warning') }]}>{label}</Text></View>;
}

function TraineePanel({
  session,
  serverNowMs,
  readOnly,
  busy,
  syncedAtMs,
  checkInDirectEnabled,
  checkOutDirectEnabled,
  onScan,
  onBreak,
  onSelfCheckIn,
  onSelfCheckOut,
  onRequest,
  onCancelRequest,
}: {
  session?: TraineeAttendanceSession;
  serverNowMs: number;
  readOnly: boolean;
  busy: string;
  syncedAtMs: number;
  checkInDirectEnabled: boolean;
  checkOutDirectEnabled: boolean;
  onScan: (purpose: TraineeAttendanceAction) => void;
  onBreak: (session: TraineeAttendanceSession, action: 'start' | 'end') => void;
  onSelfCheckIn: (session: TraineeAttendanceSession) => void;
  onSelfCheckOut: (session: TraineeAttendanceSession) => void;
  onRequest: () => void;
  onCancelRequest: (session: TraineeAttendanceSession) => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
  if (!session) return null;
  const independentRotation = session.selfAttendanceAllowed === true;
  const checkedIn = session.status === 'CHECKED_IN';
  const directAttendance = independentRotation || (checkedIn ? checkOutDirectEnabled : checkInDirectEnabled);
  const directCheckIn = independentRotation || checkInDirectEnabled;
  const directCheckOut = independentRotation || checkOutDirectEnabled;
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
  const selfCheckInOpen = !checkedIn && !terminal && serverNowMs >= session.checkInQrOpensAtMs && serverNowMs < session.checkInQrClosesAtMs;
  const normalCheckoutOpen = checkedIn && serverNowMs >= session.normalCheckoutOpensAtMs && serverNowMs < session.normalCheckoutClosesAtMs;
  const beforeShiftEnd = checkedIn && serverNowMs < session.scheduledEndMs;
  const earlyLeaveOpen = !independentRotation && checkedIn && serverNowMs >= session.scheduledStartMs && serverNowMs < session.scheduledEndMs;

  return (
    <>
      <View style={styles.traineeStatusCard}>
        <LinearGradient colors={complete ? ['#0E3C37', '#165A4D', '#1D6C58'] : ['#071C38', '#0B2B52', '#173B66']} style={StyleSheet.absoluteFillObject} />
        <View pointerEvents="none" style={[styles.traineeStatusOrb, { backgroundColor: `${tone}22` }]} />
        <View style={[styles.traineeStatusIcon, { backgroundColor: tone }]}>
          <Ionicons name={complete ? 'checkmark-circle-outline' : checkedIn ? 'pulse-outline' : directAttendance ? 'finger-print-outline' : 'scan-outline'} size={28} color="#FFFFFF" />
        </View>
        <Text style={styles.traineeStatusKicker}>TODAY&apos;S ATTENDANCE</Text>
        <Text style={styles.traineeStatusTitle}>{title}</Text>
        {!!timestamp && <Text style={styles.traineeStatusTime}>{formatAttendanceTime(timestamp)}</Text>}
        <Text style={styles.traineeStatusMeta}>{session.area.toUpperCase()} {'\u00B7'} {session.shift === 'night' ? 'Night Shift' : 'Day Shift'} {'\u00B7'} {session.startTime}{'\u2013'}{session.endTime}</Text>
        {session.status === 'EARLY_LEAVE_APPROVED' ? <Text style={styles.traineeStatusNote}>Scheduled until {formatAttendanceTime(session.scheduledEnd)}</Text> : null}
        {autoCheckout ? <Text style={styles.traineeStatusNote}>No checkout recorded</Text> : null}
        {!!session.eventContext ? <Text style={styles.traineeStatusNote}>{session.eventContext.eventTypeLabel}{session.eventContext.impactKind === 'code_change' && session.baseShiftCode !== session.shiftCode ? ` · ${session.baseShiftCode} → ${session.shiftCode}` : ''}</Text> : null}
      </View>

      {directAttendance ? (
        <View style={styles.independentCard}>
          <View style={styles.independentIcon}>
            <Ionicons name={independentRotation ? "sparkles-outline" : "phone-portrait-outline"} size={20} color={appearanceColor("#3868B3", 'info')} />
          </View>
          <View style={styles.independentCopy}>
            <Text style={styles.independentKicker}>{independentRotation ? 'INDEPENDENT ROTATION' : 'ATTENDANCE MODE'}</Text>
            <Text style={styles.independentTitle}>{independentRotation ? 'Self attendance' : 'Direct'}</Text>
            <Text style={styles.independentText}>{independentRotation ? 'Check in and out here — no QR scan needed.' : 'No QR needed for this step.'}</Text>
          </View>
          <View style={styles.independentBadge}><Text style={styles.independentBadgeText}>DIRECT</Text></View>
        </View>
      ) : null}

      {(checkedIn || session.breaks?.length) ? (
        <BreakBalanceCard
          session={session}
          serverNowMs={serverNowMs}
          syncedAtMs={syncedAtMs}
          readOnly={readOnly}
          busy={!!busy}
          onStart={() => onBreak(session, 'start')}
          onEnd={() => onBreak(session, 'end')}
        />
      ) : null}

      {!terminal && !checkedIn ? (
        directCheckIn ? (
          <ActionButton
            label="Check In"
            subtitle={selfCheckInOpen ? 'Start today\'s attendance' : serverNowMs < session.checkInQrOpensAtMs ? `Opens ${formatAttendanceTime(session.checkInQrOpensAtMs)}` : 'Check-in window closed'}
            icon="log-in-outline"
            onPress={() => onSelfCheckIn(session)}
            disabled={readOnly || !!busy || !selfCheckInOpen}
          />
        ) : (
          <ActionButton label="Scan Check-in QR" icon="camera-outline" onPress={() => onScan('check_in')} disabled={readOnly} />
        )
      ) : null}

      {!terminal && checkedIn ? (
        directCheckOut ? (
          <ActionButton
            label="Check Out"
            subtitle={normalCheckoutOpen ? 'Complete today\'s attendance' : beforeShiftEnd ? `Opens ${formatAttendanceTime(session.normalCheckoutOpensAtMs)}` : 'Check-out window closed'}
            icon="log-out-outline"
            onPress={() => onSelfCheckOut(session)}
            disabled={readOnly || !!busy || !normalCheckoutOpen}
            secondary
          />
        ) : normalCheckoutOpen ? (
          <ActionButton label="Scan Check-out QR" icon="camera-outline" onPress={() => onScan('check_out')} disabled={readOnly} />
        ) : null
      ) : null}

      {!independentRotation && !terminal && beforeShiftEnd && requestStatus === 'PENDING' && request ? (
        <View style={styles.traineeRequestCard}>
          <View style={styles.traineeRequestHead}>
            <View style={styles.requestStateDot} />
            <Text style={styles.requestStateText}>PENDING PRECEPTOR APPROVAL</Text>
          </View>
          <Text style={styles.requestReason}>{request.reason}</Text>
          {!readOnly ? (
            <TouchableOpacity style={[styles.cancelRequestButton, !!busy && styles.disabled]} onPress={() => onCancelRequest(session)} disabled={!!busy} activeOpacity={0.84} accessibilityRole="button">
              <Text style={styles.cancelRequestText}>{busy ? 'Cancelling...' : 'Cancel Request'}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {!independentRotation && !terminal && beforeShiftEnd && requestStatus === 'APPROVED_WAITING_SCAN' && request ? (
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
          <Ionicons name="information-circle-outline" size={18} color={appearanceColor("#8F5A00", 'warning')} />
          <Text style={styles.windowClosedText}>Check-out window closed. Contact Education if correction is needed.</Text>
        </View>
      ) : null}
    </>
  );
}

function formatBreakCountdown(valueMs: number) {
  const totalSeconds = Math.max(0, Math.ceil(Number(valueMs || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatBreakDuration(valueMs: number) {
  const totalSeconds = Math.max(0, Math.round(Number(valueMs || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes} min`;
}

function BreakBalanceCard({
  session,
  serverNowMs,
  syncedAtMs,
  readOnly,
  busy,
  onStart,
  onEnd,
}: {
  session: TraineeAttendanceSession;
  serverNowMs: number;
  syncedAtMs: number;
  readOnly: boolean;
  busy: boolean;
  onStart: () => void;
  onEnd: () => void;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
  const onBreak = session.breakOnGoing === true && !!session.activeBreakStartedAtMs;
  const elapsedSinceSync = onBreak && syncedAtMs > 0 ? Math.max(0, serverNowMs - syncedAtMs) : 0;
  const remainingMs = onBreak
    ? Math.max(0, Number(session.breakRemainingMs || 0) - elapsedSinceSync)
    : Math.max(0, Number(session.breakRemainingMs || 0));
  const usedMs = Math.max(0, Number(session.breakAllowanceMs || 0) - remainingMs);
  const allowanceMs = Math.max(1, Number(session.breakAllowanceMs || 60 * 60 * 1000));
  const progress = Math.min(1, usedMs / allowanceMs);
  const shiftActive = session.status === 'CHECKED_IN' && serverNowMs < session.scheduledEndMs;
  const canStart = !onBreak && shiftActive && remainingMs > 0 && session.breakAvailable !== false;
  const recentBreaks = (session.breaks || []).slice(-3).reverse();
  const completedCount = (session.breaks || []).filter((item) => item.endedAtMs > 0).length;

  return (
    <View style={[styles.breakCard, onBreak && styles.breakCardActive]}>
      <View style={styles.breakHeader}>
        <View style={[styles.breakIcon, onBreak && styles.breakIconActive]}>
          <Ionicons name={onBreak ? 'hourglass-outline' : 'cafe-outline'} size={21} color={onBreak ? '#FFFFFF' : appearanceColor('#3868B3', 'info')} />
        </View>
        <View style={styles.breakHeaderCopy}>
          <Text style={[styles.breakKicker, onBreak && styles.breakKickerActive]}>BREAK BALANCE</Text>
          <Text style={styles.breakTitle}>{onBreak ? 'Break in progress' : remainingMs > 0 ? 'Ready when you are' : 'Break complete'}</Text>
        </View>
        <View style={[styles.breakBadge, onBreak && styles.breakBadgeActive]}>
          <Text style={[styles.breakBadgeText, onBreak && styles.breakBadgeTextActive]}>{completedCount + (onBreak ? 1 : 0)} BREAK{completedCount + (onBreak ? 1 : 0) === 1 ? '' : 'S'}</Text>
        </View>
      </View>

      <View style={styles.breakTimerRow}>
        <View>
          <Text style={styles.breakTimerLabel}>{onBreak ? 'TIME REMAINING' : 'REMAINING TODAY'}</Text>
          <Text style={[styles.breakTimerValue, onBreak && styles.breakTimerValueActive]}>{formatBreakCountdown(remainingMs)}</Text>
        </View>
        <View style={styles.breakUsedBlock}>
          <Text style={styles.breakUsedValue}>{Math.min(60, Math.floor(usedMs / 60000))}</Text>
          <Text style={styles.breakUsedLabel}>MIN USED</Text>
        </View>
      </View>

      <View style={styles.breakProgressTrack}>
        <View style={[styles.breakProgressFill, { width: `${Math.max(0, Math.min(100, progress * 100))}%` }]} />
      </View>

      {recentBreaks.length ? (
        <View style={styles.breakHistory}>
          {recentBreaks.map((item) => {
            const activeItem = !item.endedAtMs && onBreak && item.id === session.activeBreakId;
            const durationMs = activeItem ? Math.max(0, serverNowMs - item.startedAtMs) : item.durationMs;
            return (
              <View key={item.id} style={styles.breakHistoryRow}>
                <View style={[styles.breakHistoryDot, activeItem && styles.breakHistoryDotActive]} />
                <Text style={styles.breakHistoryTime}>{formatAttendanceTime(item.startedAtMs)}{item.endedAtMs ? `–${formatAttendanceTime(item.endedAtMs)}` : ''}</Text>
                <Text style={styles.breakHistoryDuration}>{activeItem ? 'Now' : formatBreakDuration(durationMs)}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {onBreak ? (
        <TouchableOpacity style={[styles.breakPrimaryButton, busy && styles.disabled]} onPress={onEnd} disabled={readOnly || busy} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel="End break">
          <Ionicons name="stop-circle-outline" size={18} color="#FFFFFF" />
          <Text style={styles.breakPrimaryButtonText}>{busy ? 'Ending...' : 'End Break'}</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={[styles.breakStartButton, (!canStart || busy) && styles.disabled]} onPress={onStart} disabled={readOnly || busy || !canStart} activeOpacity={0.86} accessibilityRole="button" accessibilityLabel="Start break">
          <Ionicons name="play-circle-outline" size={18} color={appearanceColor("#3868B3", 'info')} />
          <Text style={styles.breakStartButtonText}>{busy ? 'Starting...' : 'Start Break'}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function ActionButton({ label, subtitle, icon, onPress, secondary = false, disabled = false }: { label: string; subtitle?: string; icon?: any; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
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
        <Ionicons name={icon || 'arrow-forward'} size={20} color={secondary ? appearanceColor(colors.navy, 'text') : '#FFFFFF'} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.actionText, secondary && styles.actionTextSecondary]}>{label}</Text>
        {!!subtitle && <Text style={[styles.actionSub, secondary && styles.actionSubSecondary]}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color={secondary ? appearanceColor(colors.mutedText, 'secondary') : 'rgba(255,255,255,0.82)'} />
    </TouchableOpacity>
  );
}

function ContextFact({ label, value }: { label: string; value: string }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendance);
  const styles = appearance.styles;
  return <View style={styles.contextFact}><Text style={styles.contextLabel}>{label}</Text><Text style={styles.contextValue}>{value}</Text></View>;
}

const baseReviewedStyles = StyleSheet.create({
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
  directModeNotice: { minHeight: 72, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10, backgroundColor: '#EEF5FD', borderWidth: 1, borderColor: '#D8E7F8', flexDirection: 'row', alignItems: 'center', gap: 10, ...shadow.soft },
  directModeIcon: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#DFECFA', alignItems: 'center', justifyContent: 'center' },
  directModeKicker: { color: '#345EA8', fontSize: 9, fontWeight: '900', letterSpacing: 0.7 },
  directModeText: { marginTop: 3, color: colors.text, fontSize: 12, lineHeight: 16, fontWeight: '800' },
  directModeBadge: { minHeight: 25, paddingHorizontal: 8, borderRadius: 999, backgroundColor: '#E2F2E8', alignItems: 'center', justifyContent: 'center' },
  directModeBadgeText: { color: '#2B7655', fontSize: 8, fontWeight: '900', letterSpacing: 0.5 },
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

  independentCard: { minHeight: 82, marginBottom: 12, borderRadius: 22, paddingHorizontal: 13, paddingVertical: 12, backgroundColor: '#F2F7FF', borderWidth: 1, borderColor: '#D5E3F8', flexDirection: 'row', alignItems: 'center', gap: 11, ...shadow.soft },
  independentIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2ECFB' },
  independentCopy: { flex: 1, minWidth: 0 },
  independentKicker: { color: '#3868B3', fontSize: 9, lineHeight: 11, fontWeight: '900', letterSpacing: 0.75 },
  independentTitle: { color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900', marginTop: 2 },
  independentText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 15, fontWeight: '700', marginTop: 2 },
  independentBadge: { minHeight: 26, borderRadius: 999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2ECFB' },
  independentBadgeText: { color: '#3868B3', fontSize: 8.5, lineHeight: 10, fontWeight: '900', letterSpacing: 0.45 },

  breakCard: { marginBottom: 12, borderRadius: 24, padding: 14, backgroundColor: '#F8FBFF', borderWidth: 1, borderColor: '#D7E4F4', ...shadow.soft },
  breakCardActive: { backgroundColor: '#F4F1FF', borderColor: '#D9D0FF' },
  breakHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  breakIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4EEF9' },
  breakIconActive: { backgroundColor: '#6651C7' },
  breakHeaderCopy: { flex: 1, minWidth: 0 },
  breakKicker: { color: '#3868B3', fontSize: 9, lineHeight: 11, fontWeight: '900', letterSpacing: 0.8 },
  breakKickerActive: { color: '#6651C7' },
  breakTitle: { marginTop: 2, color: colors.text, fontSize: 14.5, lineHeight: 18, fontWeight: '900' },
  breakBadge: { minHeight: 26, borderRadius: 999, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E4EEF9' },
  breakBadgeActive: { backgroundColor: '#E4DEFF' },
  breakBadgeText: { color: '#3868B3', fontSize: 8, fontWeight: '900', letterSpacing: 0.45 },
  breakBadgeTextActive: { color: '#5A45B8' },
  breakTimerRow: { marginTop: 14, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  breakTimerLabel: { color: colors.mutedText, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.65 },
  breakTimerValue: { marginTop: 2, color: colors.navy, fontSize: 32, lineHeight: 36, fontWeight: '900', letterSpacing: 0.4 },
  breakTimerValueActive: { color: '#5A45B8' },
  breakUsedBlock: { alignItems: 'flex-end', paddingBottom: 3 },
  breakUsedValue: { color: colors.text, fontSize: 20, lineHeight: 23, fontWeight: '900' },
  breakUsedLabel: { color: colors.mutedText, fontSize: 8, lineHeight: 10, fontWeight: '900', letterSpacing: 0.55 },
  breakProgressTrack: { height: 6, borderRadius: 999, overflow: 'hidden', backgroundColor: '#E6ECF3', marginTop: 10 },
  breakProgressFill: { height: '100%', borderRadius: 999, backgroundColor: '#6651C7' },
  breakHistory: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.07)', gap: 7 },
  breakHistoryRow: { minHeight: 23, flexDirection: 'row', alignItems: 'center', gap: 7 },
  breakHistoryDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#8DA4BF' },
  breakHistoryDotActive: { backgroundColor: '#6651C7' },
  breakHistoryTime: { flex: 1, color: colors.text, fontSize: 10.5, fontWeight: '800' },
  breakHistoryDuration: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  breakPrimaryButton: { minHeight: 48, marginTop: 12, borderRadius: 16, backgroundColor: '#6651C7', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  breakPrimaryButtonText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  breakStartButton: { minHeight: 48, marginTop: 12, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#C9D9EC', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  breakStartButtonText: { color: '#3868B3', fontSize: 12.5, fontWeight: '900' },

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

  modalKeyboard: { flex: 1 },
  modalScroll: { alignSelf: 'stretch', maxHeight: '94%', flexGrow: 0 },
  modalScrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(7,22,40,0.58)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  modalCard: { width: '100%', maxWidth: 460, borderRadius: 28, backgroundColor: colors.cream, padding: 18, ...shadow.soft },
  modalHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  modalIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  selfModalIcon: { backgroundColor: '#E2ECFB' },
  modalKicker: { color: colors.coral, fontSize: 9.5, fontWeight: '900', letterSpacing: 0.85 },
  selfModalKicker: { color: '#3868B3' },
  modalTitle: { color: colors.text, fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 2 },
  modalCopy: { color: colors.mutedText, fontSize: 11.5, lineHeight: 17, fontWeight: '700', marginTop: 10 },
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
