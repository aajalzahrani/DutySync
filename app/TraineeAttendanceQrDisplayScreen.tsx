import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useReviewedSurface } from './appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from './appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';
import { colors, shadow } from './theme';
import EducationalQrCode from './educationalActivities/EducationalQrCode';
import { goBackOrFallback, useAndroidNoHistoryBackFallback } from './navigation/navigationBackPolicy';
import { AttendanceQrSignalGraphic } from './traineeAttendance/AttendancePremiumVisuals';
import { attendanceActionLabel, issueTraineeAttendanceQrBundle } from './traineeAttendance/traineeAttendanceService';
import type { TraineeAttendanceAction, TraineeAttendanceQrBundle } from './traineeAttendance/traineeAttendanceTypes';
import { useAppSession } from './session/AppSessionContext';

export default function TraineeAttendanceQrDisplayScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.attendanceQrDisplay);
  const styles = appearance.styles;
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const purpose = String(route?.params?.purpose || 'check_in') as TraineeAttendanceAction;
  const dateKey = String(route?.params?.dateKey || '');
  const sessionId = String(route?.params?.sessionId || '');
  const traineeName = String(route?.params?.traineeName || '');
  const fallback = useMemo(() => ({ name: 'TraineeAttendance', params: { user, mode: 'trainer' } }), [user]);
  useAndroidNoHistoryBackFallback(navigation, fallback);

  const [bundle, setBundle] = useState<TraineeAttendanceQrBundle | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refreshingRef = useRef(false);

  const load = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setError('');
    try {
      const localBefore = Date.now();
      const next = await issueTraineeAttendanceQrBundle({ purpose, dateKey, sessionId: sessionId || undefined });
      const localAfter = Date.now();
      const localMidpoint = localBefore + ((localAfter - localBefore) / 2);
      setOffset(next.serverNowMs - localMidpoint);
      setBundle(next);
    } catch (loadError: any) {
      console.log('Attendance QR display load error:', loadError);
      setBundle(null);
      setError('Could not open this attendance code. Try again.');
    } finally {
      refreshingRef.current = false;
      setLoading(false);
    }
  }, [dateKey, purpose, sessionId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  const serverNow = clock + offset;
  useEffect(() => {
    if (bundle && serverNow >= bundle.bundleExpiresAtMs - 5000) void load();
  }, [bundle, load, serverNow]);

  const visible = useMemo(() => {
    if (!bundle) return null;
    return bundle.tokens.find((item) => serverNow >= item.validFromMs && serverNow < item.expiresAtMs)
      || bundle.tokens.find((item) => serverNow < item.validFromMs)
      || null;
  }, [bundle, serverNow]);

  const seconds = visible && serverNow >= visible.validFromMs ? Math.max(0, Math.ceil((visible.expiresAtMs - serverNow) / 1000)) : 15;
  const close = () => goBackOrFallback(navigation, fallback);
  const title = purpose === 'early_leave' ? 'Early Leave QR' : `${attendanceActionLabel(purpose)} QR`;
  const tone = purpose === 'check_out' ? 'sage' as const : 'coral' as const;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.shell}>
        <LinearGradient colors={['#071C38', '#0B2B52', '#173B66']} style={styles.hero}>
          <View pointerEvents="none" style={styles.heroOrb} />
          <View style={styles.heroTop}>
            <TouchableOpacity style={styles.backButton} onPress={close} accessibilityRole="button" accessibilityLabel="Back to attendance">
              <Ionicons name="arrow-back" size={21} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={styles.livePill}><View style={styles.liveDot} /><Text style={styles.livePillText}>SECURE LIVE CODE</Text></View>
            <View style={styles.heroSpacer} />
          </View>
          <View style={styles.heroMain}>
            <View style={styles.heroCopy}>
              <Text style={styles.kicker}>ORIENTEE ATTENDANCE</Text>
              <Text style={styles.heroTitle}>{title}</Text>
              <Text style={styles.heroSubtitle}>{purpose === 'early_leave' ? 'Approved request · 15-second code' : 'Live code · 15 seconds'}</Text>
            </View>
            <AttendanceQrSignalGraphic tone={tone} />
          </View>
        </LinearGradient>

        <View style={styles.body}>
          {loading ? (
            <View style={styles.loading}><ActivityIndicator color={appearanceColor(colors.coral, 'accent')} size="large" /><Text style={styles.loadingText}>Preparing secure attendance code</Text></View>
          ) : error ? (
            <View style={styles.errorCard}>
              <View style={styles.errorIcon}><Ionicons name="shield-outline" size={31} color={appearanceColor(colors.coral, 'accent')} /></View>
              <Text style={styles.errorTitle}>Code unavailable</Text>
              <Text style={styles.errorCopy}>{error}</Text>
              <TouchableOpacity style={styles.retry} onPress={() => void load()}><Text style={styles.retryText}>Try Again</Text></TouchableOpacity>
            </View>
          ) : visible ? (
            <>
              {purpose === 'early_leave' ? (
                <View style={styles.contextCard}>
                  <View style={styles.contextIcon}><Ionicons name="person-outline" size={22} color={appearanceColor(colors.coral, 'accent')} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.contextKicker}>APPROVED FOR</Text>
                    <Text style={styles.contextTitle}>{traineeName || 'Orientee'}</Text>
                  </View>
                </View>
              ) : null}

              <View style={styles.qrCard}>
                <View style={styles.qrTopRow}>
                  <View>
                    <Text style={styles.qrKicker}>ACTIVE CODE</Text>
                    <Text style={styles.qrTitle}>{attendanceActionLabel(purpose)}</Text>
                  </View>
                  <View style={styles.liveStatus}><View style={styles.liveDotDark} /><Text style={styles.liveStatusText}>LIVE</Text></View>
                </View>
                <View style={styles.qrStage}><EducationalQrCode value={visible.token} size={268} /></View>
                <View style={[styles.timeoutRow, seconds <= 5 && styles.timeoutRowUrgent]}>
                  <Text style={[styles.timeoutLabel, seconds <= 5 && styles.timeoutTextUrgent]}>TIME OUT</Text>
                  <Text style={[styles.timeoutValue, seconds <= 5 && styles.timeoutTextUrgent]}>{seconds}s</Text>
                </View>
              </View>
            </>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

const baseReviewedStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  shell: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 },
  hero: { minHeight: 182, borderRadius: 30, padding: 17, overflow: 'hidden', ...shadow.soft },
  heroOrb: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -72, top: -86, backgroundColor: 'rgba(110,159,229,0.12)' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  heroSpacer: { width: 44, height: 44 },
  livePill: { minHeight: 29, borderRadius: 15, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#70D59B' },
  livePillText: { color: '#EAF2FC', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.45 },
  heroMain: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  heroCopy: { flex: 1, minWidth: 0 },
  kicker: { color: '#FFB2AA', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 0.95 },
  heroTitle: { marginTop: 3, color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900', letterSpacing: -0.3 },
  heroSubtitle: { marginTop: 5, color: '#D9E7F7', fontSize: 12.5, lineHeight: 17, fontWeight: '700' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 14 },
  loading: { minHeight: 300, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { color: colors.mutedText, fontSize: 12, fontWeight: '800' },
  contextCard: { width: '100%', maxWidth: 470, marginBottom: 10, padding: 12, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, flexDirection: 'row', alignItems: 'center', gap: 11, ...shadow.soft },
  contextIcon: { width: 43, height: 43, borderRadius: 15, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  contextKicker: { color: colors.coral, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.7 },
  contextTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 1 },
  qrCard: { width: '100%', maxWidth: 470, borderRadius: 28, padding: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  qrTopRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  qrKicker: { color: colors.mutedText, fontSize: 8.5, fontWeight: '900', letterSpacing: 0.65 },
  qrTitle: { color: colors.text, fontSize: 16, fontWeight: '900', marginTop: 1 },
  liveStatus: { minHeight: 31, borderRadius: 999, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.sageSoft },
  liveDotDark: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.sage },
  liveStatusText: { color: '#2B7655', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.6 },
  qrStage: { alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#FFFDFC', paddingVertical: 8 },
  timeoutRow: { minHeight: 44, marginTop: 9, borderRadius: 15, backgroundColor: '#F0F8F3', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  timeoutRowUrgent: { backgroundColor: '#FFF0EE' },
  timeoutLabel: { color: '#2B7655', fontSize: 10, fontWeight: '900', letterSpacing: 1.0 },
  timeoutValue: { minWidth: 28, color: '#2B7655', fontSize: 16, lineHeight: 20, fontWeight: '900', textAlign: 'center' },
  timeoutTextUrgent: { color: '#B9443A' },
  errorCard: { width: '100%', maxWidth: 430, padding: 24, borderRadius: 26, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', gap: 9, ...shadow.soft },
  errorIcon: { width: 62, height: 62, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  errorTitle: { color: colors.text, fontSize: 20, fontWeight: '900' },
  errorCopy: { color: colors.mutedText, textAlign: 'center', lineHeight: 19, fontWeight: '700' },
  retry: { marginTop: 5, minHeight: 46, borderRadius: 16, paddingHorizontal: 22, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  retryText: { color: '#FFFFFF', fontWeight: '900', fontSize: 12.5 },
});
