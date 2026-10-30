import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Ionicons from './icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from './theme';
import { goBackOrFallback } from './navigation/navigationBackPolicy';
import {
  checkInEducationalSession,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTimeRange,
} from './educationalActivities/educationalActivityService';
import {
  EducationalScanError,
  normalizeEducationalScanError,
  parseEducationalAttendanceQr,
} from './educationalActivities/educationalAttendanceQr';
import { EducationalButton, useEducationalStyles } from './educationalActivities/EducationalActivitiesUI';
import { useAppSession } from './session/AppSessionContext';

type ScannerState = 'camera' | 'processing' | 'error' | 'success';

export default function EducationalActivityQrScannerScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationQrScanner);
  const styles = appearance.styles;
  const educationalStyles = useEducationalStyles();
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const [permission, requestPermission] = useCameraPermissions();
  const [scannerState, setScannerState] = useState<ScannerState>('camera');
  const [scanError, setScanError] = useState<EducationalScanError | null>(null);
  const [checkedInAt, setCheckedInAt] = useState<any>(null);
  const activityId = String(route?.params?.activityId || '').trim();
  const sessionId = String(route?.params?.sessionId || '').trim();
  const bookingId = String(route?.params?.bookingId || '').trim();
  const activityTitle = String(route?.params?.activityTitle || 'Educational Activity').trim();
  const startsAt = route?.params?.startsAt || null;
  const endsAt = route?.params?.endsAt || null;

  function backToBooking() {
    goBackOrFallback(navigation, {
      name: 'EducationalActivityDetails',
      params: { user, activityId, sessionId, bookingId },
    });
  }

  function showScanError(error: EducationalScanError) {
    setScanError(error);
    setScannerState('error');
  }

  async function handleScan(event: { data?: string }) {
    if (scannerState !== 'camera' || !event?.data) return;
    setScannerState('processing');
    const parsed = parseEducationalAttendanceQr(event.data);
    if (!parsed) {
      showScanError(normalizeEducationalScanError(new Error('Invalid QR code.')));
      return;
    }
    if (parsed.sessionId !== sessionId) {
      showScanError(normalizeEducationalScanError(new Error('This QR belongs to another session.')));
      return;
    }
    try {
      const result = await checkInEducationalSession({
        qrPayload: event.data,
        activityId,
        sessionId,
        bookingId,
        user,
      });
      setCheckedInAt(result.checkedInAt || new Date().toISOString());
      setScannerState('success');
    } catch (error) {
      showScanError(normalizeEducationalScanError(error));
    }
  }

  function scanAgain() {
    setScanError(null);
    setScannerState('camera');
  }

  if (!activityId || !sessionId) {
    return (
      <ScannerMessageScreen
        activityTitle={activityTitle}
        startsAt={startsAt}
        endsAt={endsAt}
        icon="calendar-outline"
        title="Booking unavailable"
        message="This booking is no longer active."
        actionTitle="Back to Booking"
        onAction={backToBooking}
      />
    );
  }

  if (!permission) {
    return (
      <SafeAreaView style={educationalStyles.screen}>
        <ScannerHeader onClose={backToBooking} />
        <ScannerContext activityTitle={activityTitle} startsAt={startsAt} endsAt={endsAt} />
        <View style={styles.centerState}>
          <ActivityIndicator color={appearanceColor(colors.coral, 'accent')} />
        </View>
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
        <ScannerHeader onClose={backToBooking} />
        <ScannerContext activityTitle={activityTitle} startsAt={startsAt} endsAt={endsAt} />
        <View style={styles.permission}>
          <Ionicons name="camera-outline" size={42} color={appearanceColor(colors.coral, 'accent')} />
          <Text style={styles.permissionTitle}>Camera access is required</Text>
          <Text style={styles.permissionMessage}>Allow camera access to scan the Session QR.</Text>
          {permission.canAskAgain && (
            <EducationalButton
              title="Allow Camera"
              onPress={() => void requestPermission()}
              icon="camera-outline"
              accessibilityLabel="Request Camera Permission"
            />
          )}
          <EducationalButton
            title="Back to Booking"
            onPress={backToBooking}
            secondary
            accessibilityLabel="Cancel Scanner"
          />
        </View>
      </SafeAreaView>
    );
  }

  if (scannerState === 'success') {
    return (
      <ScannerMessageScreen
        activityTitle={activityTitle}
        startsAt={startsAt}
        endsAt={endsAt}
        icon="checkmark-circle"
        title="Attendance Confirmed"
        message={`Present${checkedInAt ? ` · ${formatEducationalDateTime(checkedInAt)}` : ''}`}
        actionTitle="Done"
        onAction={backToBooking}
        success
      />
    );
  }

  if (scannerState === 'error' && scanError) {
    return (
      <ScannerMessageScreen
        activityTitle={activityTitle}
        startsAt={startsAt}
        endsAt={endsAt}
        icon="alert-circle-outline"
        title={scanError.title}
        message={scanError.message}
        actionTitle={scanError.recoverable ? 'Scan Again' : 'Back to Booking'}
        onAction={scanError.recoverable ? scanAgain : backToBooking}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={scannerState === 'camera' ? handleScan : undefined}
        onMountError={() => showScanError({
          title: 'Camera unavailable',
          message: 'Could not start the camera.',
          recoverable: true,
        })}
      />
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <ScannerHeader onClose={backToBooking} light />
        <View style={styles.cameraContext}>
          <Text style={styles.cameraTitle} numberOfLines={2}>{activityTitle}</Text>
          <Text style={styles.cameraMeta}>{formatEducationalDate(startsAt)}</Text>
          <Text style={styles.cameraMeta}>{formatEducationalTimeRange(startsAt, endsAt)}</Text>
        </View>
        <View style={styles.scannerBody}>
          <View style={styles.frame}>
            <View style={[styles.corner, styles.cornerTopLeft]} />
            <View style={[styles.corner, styles.cornerTopRight]} />
            <View style={[styles.corner, styles.cornerBottomLeft]} />
            <View style={[styles.corner, styles.cornerBottomRight]} />
            {scannerState === 'processing' && (
              <View style={styles.processing}>
                <ActivityIndicator color={colors.white} />
                <Text style={styles.processingText}>Confirming attendance...</Text>
              </View>
            )}
          </View>
          <Text style={styles.instruction}>Align the Session QR inside the frame</Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

function ScannerHeader({ onClose, light = false }: { onClose: () => void; light?: boolean }) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationQrScanner);
  const styles = appearance.styles;
  return (
    <View style={[styles.header, !light && styles.headerSolid]}>
      <Text style={[styles.headerTitle, light && styles.lightText]}>Scan Attendance QR</Text>
      <TouchableOpacity
        style={[styles.close, light && styles.closeDark]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Cancel Scanner"
      >
        <Ionicons name="close" size={24} color={light ? colors.white : appearanceColor(colors.text, 'text')} />
      </TouchableOpacity>
    </View>
  );
}

function ScannerContext({
  activityTitle,
  startsAt,
  endsAt,
}: {
  activityTitle: string;
  startsAt: any;
  endsAt: any;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationQrScanner);
  const styles = appearance.styles;
  const educationalStyles = useEducationalStyles();
  return (
    <View style={styles.contextCard}>
      <Text style={styles.contextTitle}>{activityTitle}</Text>
      <Text style={educationalStyles.muted}>{formatEducationalDate(startsAt)}</Text>
      <Text style={educationalStyles.muted}>{formatEducationalTimeRange(startsAt, endsAt)}</Text>
    </View>
  );
}

function ScannerMessageScreen({
  activityTitle,
  startsAt,
  endsAt,
  icon,
  title,
  message,
  actionTitle,
  onAction,
  success = false,
}: {
  activityTitle: string;
  startsAt: any;
  endsAt: any;
  icon: any;
  title: string;
  message: string;
  actionTitle: string;
  onAction: () => void;
  success?: boolean;
}) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.educationQrScanner);
  const styles = appearance.styles;
  const educationalStyles = useEducationalStyles();
  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <View style={styles.messageScreen}>
        <View style={[styles.messageIcon, success && styles.successIcon]}>
          <Ionicons name={icon} size={46} color={success ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.coral, 'accent')} />
        </View>
        <Text
          style={styles.messageTitle}
          accessibilityRole="header"
          accessibilityLabel={success ? 'Attendance Confirmed' : title}
        >
          {title}
        </Text>
        <Text style={styles.messageText}>{message}</Text>
        <View style={styles.messageContext}>
          <ScannerContext activityTitle={activityTitle} startsAt={startsAt} endsAt={endsAt} />
        </View>
        <EducationalButton
          title={actionTitle}
          onPress={onAction}
          accessibilityLabel={actionTitle}
        />
      </View>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1 },
  header: { minHeight: 64, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerSolid: { backgroundColor: colors.cream },
  headerTitle: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '900' },
  lightText: { color: colors.white },
  close: { width: 44, height: 44, borderRadius: 8, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  closeDark: { backgroundColor: 'rgba(0,0,0,0.58)' },
  cameraContext: { marginHorizontal: 18, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.66)', padding: 12 },
  cameraTitle: { color: colors.white, fontSize: 16, fontWeight: '900', lineHeight: 21 },
  cameraMeta: { color: 'rgba(255,255,255,0.84)', fontSize: 13, fontWeight: '800', marginTop: 3 },
  scannerBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 70 },
  frame: { width: 270, height: 270, borderRadius: 8, position: 'relative' },
  corner: { position: 'absolute', width: 54, height: 54, borderColor: colors.coral },
  cornerTopLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 8 },
  cornerTopRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 8 },
  cornerBottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 8 },
  cornerBottomRight: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 8 },
  processing: { ...StyleSheet.absoluteFillObject, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.64)', alignItems: 'center', justifyContent: 'center', gap: 10 },
  processingText: { color: colors.white, fontSize: 14, fontWeight: '900' },
  instruction: { color: colors.white, fontSize: 15, fontWeight: '900', textAlign: 'center', marginTop: 24, backgroundColor: 'rgba(0,0,0,0.66)', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  permission: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'stretch', gap: 12 },
  permissionTitle: { color: colors.text, fontSize: 20, fontWeight: '900', textAlign: 'center', marginTop: 8 },
  permissionMessage: { color: colors.mutedText, fontSize: 14, fontWeight: '700', lineHeight: 20, textAlign: 'center', marginBottom: 8 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  contextCard: { marginHorizontal: 18, marginTop: 8, backgroundColor: colors.white, borderRadius: 8, borderWidth: 1, borderColor: colors.lightBorder, padding: 14 },
  contextTitle: { color: colors.text, fontSize: 16, fontWeight: '900', lineHeight: 21, marginBottom: 6 },
  messageScreen: { flex: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 24 },
  messageIcon: { width: 76, height: 76, borderRadius: 8, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  successIcon: { backgroundColor: colors.sageSoft },
  messageTitle: { color: colors.text, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 18 },
  messageText: { color: colors.mutedText, fontSize: 15, fontWeight: '700', lineHeight: 21, textAlign: 'center', marginTop: 8 },
  messageContext: { marginHorizontal: -18, marginVertical: 18 },
});
