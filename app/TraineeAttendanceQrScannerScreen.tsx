import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { colors, shadow } from './theme';
import { useAppSession } from './session/AppSessionContext';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { AttendanceQrSignalGraphic } from './traineeAttendance/AttendancePremiumVisuals';
import { attendanceActionLabel, confirmTraineeAttendance, formatAttendanceTime, previewTraineeAttendanceQr } from './traineeAttendance/traineeAttendanceService';
import type { TraineeAttendanceAction, TraineeAttendancePreview } from './traineeAttendance/traineeAttendanceTypes';

type State = 'camera' | 'processing' | 'preview' | 'confirming' | 'success' | 'error';

export default function TraineeAttendanceQrScannerScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceScanner);
  const styles = appearance.styles;
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const expectedPurpose = String(route?.params?.expectedPurpose || 'check_in') as TraineeAttendanceAction;
  const fallback = useMemo(() => ({ name: 'TraineeAttendance', params: { user, mode: 'trainee' } }), [user]);
  useAndroidNoHistoryBackFallback(navigation, fallback);

  const [permission, requestPermission] = useCameraPermissions();
  const [state, setState] = useState<State>('camera');
  const [preview, setPreview] = useState<TraineeAttendancePreview | null>(null);
  const [confirmationToken, setConfirmationToken] = useState('');
  const [message, setMessage] = useState('');
  const [progressRequiredDateKey, setProgressRequiredDateKey] = useState('');
  const [lateJustification, setLateJustification] = useState('');
  const requestIdRef = useRef('');
  const close = () => goBackOrFallback(navigation, fallback);

  async function scan(event: { data?: string }) {
    if (state !== 'camera' || !event?.data) return;
    setState('processing');
    try {
      const result = await previewTraineeAttendanceQr(event.data, expectedPurpose);
      setPreview(result.preview);
      setConfirmationToken(result.confirmationToken);
      if (!result.preview.requiresLateJustification) setLateJustification('');
      setState('preview');
    } catch (error: any) {
      console.log('Attendance QR preview error:', error);
      setMessage('This attendance code could not be verified.');
      setState('error');
    }
  }

  async function confirm() {
    if (!confirmationToken || state !== 'preview') return;
    setState('confirming');
    if (!requestIdRef.current) requestIdRef.current = `attendance_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    try {
      const result = await confirmTraineeAttendance(confirmationToken, requestIdRef.current, lateJustification.trim());
      setPreview((current) => current ? { ...current, ...result.session } : current);
      setState('success');
    } catch (error: any) {
      console.log('Attendance QR confirmation error:', error);
      const rawMessage = String(error?.message || '');
      const details = error?.details && typeof error.details === 'object' ? error.details : {};
      if (expectedPurpose === 'check_out' && (details?.code === 'daily_clinical_progress_required' || /(?:Daily Clinical Progress|Daily Statistics and Evaluation).*before checking out/i.test(rawMessage))) {
        setProgressRequiredDateKey(String(details?.dateKey || preview?.date || route?.params?.dateKey || '').trim());
        setMessage('Complete and submit your Daily Statistics and Evaluation before checking out.');
      } else {
        setProgressRequiredDateKey('');
        setMessage('Attendance could not be confirmed. Try again.');
      }
      setState('error');
    }
  }

  if (!permission) {
    return <MessageLayout title="Starting camera" eyebrow="MY ATTENDANCE"><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} /></MessageLayout>;
  }

  if (!permission.granted) {
    return (
      <MessageLayout title="Camera access is required" eyebrow="SCANNER PERMISSION" message="Allow camera access to scan attendance QR.">
        {permission.canAskAgain ? <PrimaryButton label="Allow Camera" icon="camera-outline" onPress={() => void requestPermission()} /> : null}
        <PrimaryButton label="Back" icon="arrow-back" onPress={close} secondary />
      </MessageLayout>
    );
  }

  if (state === 'preview' || state === 'confirming') {
    return <AttendancePreview preview={preview!} busy={state === 'confirming'} justification={lateJustification} onJustificationChange={setLateJustification} onConfirm={() => void confirm()} onCancel={() => { setPreview(null); setConfirmationToken(''); setLateJustification(''); setState('camera'); }} />;
  }

  if (state === 'success') {
    const title = expectedPurpose === 'early_leave' ? 'Early Leave completed' : expectedPurpose === 'check_out' ? 'Checked out' : 'Checked in';
    const timestamp = preview ? formatAttendanceTime(expectedPurpose === 'check_in' ? preview.checkInAtMs : preview.checkOutAtMs) : '';
    const detail = preview ? `${timestamp} \u00B7 ${preview.area.toUpperCase()} \u00B7 ${preview.shift === 'night' ? 'Night Shift' : 'Day Shift'}` : '';
    return <MessageLayout title={title} eyebrow="ATTENDANCE CONFIRMED" message={detail} success><PrimaryButton label="Done" icon="checkmark" onPress={close} /></MessageLayout>;
  }

  if (state === 'error') {
    const progressBlocked = !!progressRequiredDateKey;
    return (
      <MessageLayout title={progressBlocked ? 'Statistics and evaluation required' : 'Code not accepted'} eyebrow={progressBlocked ? 'CHECK-OUT BLOCKED' : 'SCAN FAILED'} message={message}>
        {progressBlocked ? (
          <PrimaryButton label="Complete Daily Statistics and Evaluation" icon="school-outline" onPress={() => navigation.navigate('DailyClinicalProgress', { dateKey: progressRequiredDateKey })} />
        ) : (
          <PrimaryButton label="Scan Again" icon="scan-outline" onPress={() => { setMessage(''); setPreview(null); setConfirmationToken(''); requestIdRef.current = ''; setState('camera'); }} />
        )}
        <PrimaryButton label="Back" icon="arrow-back" onPress={close} secondary />
      </MessageLayout>
    );
  }

  return (
    <View style={styles.cameraScreen}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={state === 'camera' ? scan : undefined}
        onMountError={() => { setMessage('Could not start the camera.'); setState('error'); }}
      />
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.cameraHeader}>
          <TouchableOpacity style={styles.cameraBack} onPress={close} accessibilityRole="button" accessibilityLabel="Back to My Attendance"><Ionicons name="arrow-back" size={21} color="#FFFFFF" /></TouchableOpacity>
          <View style={styles.cameraTitleWrap}>
            <Text style={styles.cameraKicker}>MY ATTENDANCE</Text>
            <Text style={styles.cameraTitle}>Scan {attendanceActionLabel(expectedPurpose)} QR</Text>
          </View>
          <View style={styles.securePill}><Ionicons name="shield-checkmark-outline" size={14} color="#C9F5DA" /><Text style={styles.securePillText}>SECURE</Text></View>
        </View>

        <View style={styles.cameraBody}>
          <View style={styles.frameGlow}>
            <View style={styles.frame}>
              <FrameCorner style={styles.cornerTL} />
              <FrameCorner style={styles.cornerTR} />
              <FrameCorner style={styles.cornerBL} />
              <FrameCorner style={styles.cornerBR} />
              <View style={styles.scanLine} />
              {state === 'processing' ? (
                <View style={styles.processing}><ActivityIndicator color="#FFFFFF" /><Text style={styles.processingText}>Verifying code...</Text></View>
              ) : (
                <View style={styles.frameCenter}><Ionicons name="qr-code-outline" size={34} color="rgba(255,255,255,0.44)" /></View>
              )}
            </View>
          </View>
          <Text style={styles.instruction}>Scan the preceptor QR</Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

function FrameCorner({ style }: { style: any }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceScanner);
  const styles = appearance.styles;
  return <View style={[styles.corner, style]} />;
}

function AttendancePreview({ preview, busy, justification, onJustificationChange, onConfirm, onCancel }: { preview: TraineeAttendancePreview; busy: boolean; justification: string; onJustificationChange: (value: string) => void; onConfirm: () => void; onCancel: () => void }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceScanner);
  const styles = appearance.styles;
  const late = preview.action === 'check_in' && preview.requiresLateJustification;
  const [clockOffsetMs] = useState(() => Number(preview.serverNowMs || 0) - Date.now());
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!late || !preview.confirmationExpiresAtMs) return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [late, preview.confirmationExpiresAtMs]);
  const remainingSeconds = late && preview.confirmationExpiresAtMs
    ? Math.max(0, Math.ceil((preview.confirmationExpiresAtMs - (nowTick + clockOffsetMs)) / 1000))
    : 0;
  const remainingLabel = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const confirmDisabled = busy || (late && !justification.trim());
  const title = late ? 'Late Check-in' : attendanceActionLabel(preview.action);
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.previewShell} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <LinearGradient colors={late ? ['#321D26', '#5A2B31', '#774039'] : ['#071C38', '#0B2B52', '#173B66']} style={styles.previewHero}>
            <View pointerEvents="none" style={styles.previewOrb} />
            <View style={styles.previewHeroTop}>
              <View style={[styles.reviewPill, late && styles.reviewPillLate]}><Ionicons name={late ? 'time-outline' : 'shield-checkmark-outline'} size={14} color={late ? '#FFD5C8' : '#C9F5DA'} /><Text style={[styles.reviewPillText, late && styles.reviewPillTextLate]}>{late ? 'CHECK-IN CAPTURED' : 'REVIEW & CONFIRM'}</Text></View>
              <AttendanceQrSignalGraphic tone="coral" />
            </View>
            <Text style={styles.previewKicker}>{late ? 'JUSTIFICATION REQUIRED' : 'ATTENDANCE PREVIEW'}</Text>
            <Text style={styles.previewTitle}>{title}</Text>
            <Text style={styles.previewSubtitle}>{late ? 'Add your justification to complete check-in.' : 'Check the details, then confirm.'}</Text>
            {late ? (
              <View style={styles.captureRail}>
                <View style={styles.captureItem}><Text style={styles.captureLabel}>CAPTURED</Text><Text style={styles.captureValue}>{formatAttendanceTime(preview.capturedCheckInAtMs)}</Text></View>
                <View style={styles.captureDivider} />
                <View style={styles.captureItem}><Text style={styles.captureLabel}>LATE BY</Text><Text style={styles.captureValue}>{preview.actualLateMinutes} min</Text></View>
                <View style={styles.captureDivider} />
                <View style={styles.captureItem}><Text style={styles.captureLabel}>COMPLETE IN</Text><Text style={[styles.captureValue, remainingSeconds <= 60 && styles.captureValueUrgent]}>{remainingSeconds ? remainingLabel : '0:00'}</Text></View>
              </View>
            ) : null}
          </LinearGradient>

          <View style={styles.details}>
            <Detail label="Orientee" value={preview.traineeName} icon="person-outline" />
            <Detail label="Preceptor" value={preview.trainerName} icon="school-outline" />
            <Detail label="Placement" value={preview.area.toUpperCase()} icon="medical-outline" />
            <Detail label="Shift" value={`${preview.shift === 'night' ? 'Night' : 'Day'} \u00B7 ${preview.startTime}\u2013${preview.endTime}`} icon="time-outline" />
            <Detail label="Date" value={preview.date} icon="calendar-outline" last={preview.action !== 'early_leave'} />
            {preview.action === 'early_leave' && preview.earlyLeaveRequest?.reason ? <Detail label="Reason" value={preview.earlyLeaveRequest.reason} icon="document-text-outline" /> : null}
            {preview.action === 'early_leave' ? <Detail label="Leaving early" value={`${preview.earlyLeaveMinutes} minutes`} icon="exit-outline" /> : null}
            {preview.action === 'early_leave' ? <Detail label="Scheduled end" value={formatAttendanceTime(preview.scheduledEnd)} icon="flag-outline" last /> : null}
          </View>

          {late ? (
            <View style={styles.justificationCard}>
              <View style={styles.justificationHead}>
                <View style={styles.justificationIcon}><Ionicons name="document-text-outline" size={18} color={appearanceColor(colors.coral, 'accent')} /></View>
                <View style={{ flex: 1 }}><Text style={styles.justificationLabel}>Justification *</Text><Text style={styles.justificationHint}>Required to complete check-in</Text></View>
                <Text style={styles.justificationCount}>{justification.length}/500</Text>
              </View>
              <TextInput
                value={justification}
                onChangeText={onJustificationChange}
                placeholder="Add a brief reason"
                placeholderTextColor={appearanceColor(colors.mutedText, 'secondary')}
                multiline
                maxLength={500}
                textAlignVertical="top"
                style={styles.justificationInput}
              />
            </View>
          ) : null}

          <PrimaryButton label={busy ? 'Confirming...' : `Confirm ${attendanceActionLabel(preview.action)}`} icon="checkmark-circle-outline" onPress={onConfirm} disabled={confirmDisabled} />
          <PrimaryButton label="Cancel" icon="close" onPress={onCancel} secondary disabled={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Detail({ label, value, icon, last = false }: { label: string; value: string; icon: any; last?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceScanner);
  const styles = appearance.styles;
  return (
    <View style={[styles.detailRow, last && styles.detailRowLast]}>
      <View style={styles.detailIcon}><Ionicons name={icon} size={16} color={appearanceColor(colors.purple, 'violet')} /></View>
      <View style={{ flex: 1 }}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>
    </View>
  );
}

function PrimaryButton({ label, icon, onPress, secondary = false, disabled = false }: { label: string; icon?: any; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceScanner);
  const styles = appearance.styles;
  return (
    <TouchableOpacity style={[styles.button, secondary && styles.buttonSecondary, disabled && styles.buttonDisabled]} onPress={onPress} disabled={disabled} activeOpacity={0.86} accessibilityRole="button" accessibilityState={{ disabled }}>
      {!!icon && <Ionicons name={icon} size={18} color={secondary ? appearanceColor(colors.navy, 'text') : '#FFFFFF'} />}
      <Text style={[styles.buttonText, secondary && styles.buttonTextSecondary]}>{label}</Text>
    </TouchableOpacity>
  );
}

function MessageLayout({ title, eyebrow, message = '', success = false, children }: { title: string; eyebrow: string; message?: string; success?: boolean; children?: React.ReactNode }) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceScanner);
  const styles = appearance.styles;
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.messageShell}>
        <LinearGradient colors={success ? ['#0E3C37', '#165A4D', '#1D6C58'] : ['#071C38', '#0B2B52', '#173B66']} style={styles.messageHero}>
          <View pointerEvents="none" style={styles.messageOrb} />
          <AttendanceQrSignalGraphic tone={success ? 'sage' : 'coral'} />
          <Text style={styles.messageEyebrow}>{eyebrow}</Text>
          <Text style={styles.messageTitle}>{title}</Text>
          {!!message && <Text style={styles.messageCopy}>{message}</Text>}
        </LinearGradient>
        <View style={styles.messageActions}>{children}</View>
      </View>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  cameraScreen: { flex: 1, backgroundColor: '#07182A' },
  overlay: { flex: 1, backgroundColor: 'rgba(4,18,34,0.42)' },
  cameraHeader: { paddingHorizontal: 16, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  cameraBack: { width: 44, height: 44, borderRadius: 16, backgroundColor: 'rgba(2,15,29,0.56)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  cameraTitleWrap: { flex: 1, minWidth: 0 },
  cameraKicker: { color: '#FFB2AA', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.95 },
  cameraTitle: { marginTop: 2, color: '#FFFFFF', fontSize: 19, fontWeight: '900' },
  securePill: { minHeight: 30, borderRadius: 15, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(4,20,42,0.48)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  securePillText: { color: '#C9F5DA', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.5 },
  cameraBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26 },
  frameGlow: { width: 306, height: 306, borderRadius: 38, padding: 10, backgroundColor: 'rgba(255,111,97,0.08)', borderWidth: 1, borderColor: 'rgba(255,111,97,0.22)' },
  frame: { flex: 1, borderRadius: 29, backgroundColor: 'rgba(255,255,255,0.035)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  corner: { position: 'absolute', width: 54, height: 54, borderColor: '#FFFFFF' },
  cornerTL: { left: 0, top: 0, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 23 },
  cornerTR: { right: 0, top: 0, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 23 },
  cornerBL: { left: 0, bottom: 0, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 23 },
  cornerBR: { right: 0, bottom: 0, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 23 },
  scanLine: { position: 'absolute', left: 26, right: 26, top: '50%', height: 2, backgroundColor: colors.coral, shadowColor: colors.coral, shadowOpacity: 0.8, shadowRadius: 8, elevation: 3 },
  frameCenter: { width: 72, height: 72, borderRadius: 24, backgroundColor: 'rgba(4,20,42,0.44)', alignItems: 'center', justifyContent: 'center' },
  processing: { borderRadius: 18, paddingHorizontal: 18, paddingVertical: 16, backgroundColor: 'rgba(4,20,38,0.86)', alignItems: 'center', gap: 9 },
  processingText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
  instruction: { marginTop: 24, color: '#FFFFFF', fontSize: 14, fontWeight: '900', textAlign: 'center' },

  previewShell: { flexGrow: 1, width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18, justifyContent: 'center' },
  previewHero: { minHeight: 210, borderRadius: 30, padding: 18, overflow: 'hidden', ...shadow.soft },
  previewOrb: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -76, top: -90, backgroundColor: 'rgba(110,159,229,0.12)' },
  previewHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewPill: { minHeight: 30, borderRadius: 15, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  reviewPillText: { color: '#C9F5DA', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.45 },
  reviewPillLate: { backgroundColor: 'rgba(255,168,143,0.12)', borderColor: 'rgba(255,206,190,0.20)' },
  reviewPillTextLate: { color: '#FFD5C8' },
  previewKicker: { marginTop: -8, color: '#FFB2AA', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.95 },
  previewTitle: { marginTop: 3, color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900' },
  previewSubtitle: { marginTop: 5, maxWidth: 460, color: '#D9E7F7', fontSize: 12.5, lineHeight: 17, fontWeight: '700' },
  captureRail: { minHeight: 54, borderRadius: 17, marginTop: 12, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  captureItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  captureLabel: { color: 'rgba(255,255,255,0.58)', fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  captureValue: { marginTop: 3, color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  captureValueUrgent: { color: '#FFD5C8' },
  captureDivider: { width: 1, height: 28, backgroundColor: 'rgba(255,255,255,0.12)' },
  details: { marginVertical: 11, borderRadius: 24, paddingHorizontal: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  detailRow: { minHeight: 58, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(16,33,61,0.08)' },
  detailRowLast: { borderBottomWidth: 0 },
  detailIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  detailLabel: { color: colors.mutedText, fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.45 },
  detailValue: { color: colors.text, fontSize: 13, lineHeight: 17, fontWeight: '900', marginTop: 2 },
  justificationCard: { marginBottom: 4, borderRadius: 22, padding: 13, backgroundColor: '#FFF8F5', borderWidth: 1, borderColor: '#F2D7CE', ...shadow.soft },
  justificationHead: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  justificationIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  justificationLabel: { color: colors.text, fontSize: 13.5, fontWeight: '900' },
  justificationHint: { color: colors.mutedText, fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  justificationCount: { color: colors.mutedText, fontSize: 10, fontWeight: '900' },
  justificationInput: { minHeight: 98, borderRadius: 17, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingTop: 11, paddingBottom: 11, color: colors.text, fontSize: 13, lineHeight: 18, fontWeight: '700' },

  button: { minHeight: 52, marginTop: 8, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, flexDirection: 'row', gap: 7, ...shadow.soft },
  buttonSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, shadowOpacity: 0, elevation: 0 },
  buttonDisabled: { opacity: 0.48 },
  buttonText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '900' },
  buttonTextSecondary: { color: colors.navy },

  messageShell: { flex: 1, width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 16, justifyContent: 'center' },
  messageHero: { minHeight: 300, borderRadius: 32, padding: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow.soft },
  messageOrb: { position: 'absolute', width: 250, height: 250, borderRadius: 125, right: -90, top: -100, backgroundColor: 'rgba(110,159,229,0.10)' },
  messageEyebrow: { marginTop: 5, color: '#FFB2AA', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.95 },
  messageTitle: { marginTop: 4, color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900', textAlign: 'center' },
  messageCopy: { marginTop: 8, maxWidth: 430, color: '#D9E7F7', fontSize: 12.5, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
  messageActions: { width: '100%', marginTop: 8 },
});
