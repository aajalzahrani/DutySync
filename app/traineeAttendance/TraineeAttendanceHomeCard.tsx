import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '../icons/DutySyncIonicons';
import { roleKey } from '../DutySyncUI';
import { colors, shadow } from '../theme';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';
import { loadTraineeAttendanceHome, loadTrainerAttendanceHome } from './traineeAttendanceService';

function AttendanceSignalGraphic({ trainer }: { trainer: boolean }) {
  return (
    <View pointerEvents="none" style={styles.graphic} accessibilityElementsHidden>
      <View style={styles.graphicHalo} />
      <View style={styles.scanFrame}>
        <View style={[styles.corner, styles.cornerTopLeft]} />
        <View style={[styles.corner, styles.cornerTopRight]} />
        <View style={[styles.corner, styles.cornerBottomLeft]} />
        <View style={[styles.corner, styles.cornerBottomRight]} />
        <Ionicons name={trainer ? 'people-outline' : 'person-outline'} size={22} color="#FFFFFF" />
      </View>
      <View style={styles.signalDot}>
        <Ionicons name="checkmark" size={13} color="#FFFFFF" />
      </View>
      <View style={styles.signalLine} />
    </View>
  );
}

export default function TraineeAttendanceHomeCard({ user, navigation }: { user: any; navigation: any }) {
  const { palette, resolved } = usePremiumAppearance();
  const dark = resolved === 'dark';
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  const largeText = fontScale > 1.45;
  const [mode, setMode] = useState<'trainer' | 'trainee' | ''>('');
  const [count, setCount] = useState(0);
  const [statusLine, setStatusLine] = useState('');
  const refresh = useCallback(async () => {
    const trainee = roleKey(user?.role) === 'orientee' || roleKey(user?.effectivePersonType) === 'orientee';
    try {
      if (trainee) {
        const result = await loadTraineeAttendanceHome('', true);
        setMode('trainee');
        setCount(1);
        const requestStatus = result.session.earlyLeaveRequest?.status || '';
        setStatusLine(
          result.preceptorChange?.status === 'pending' ? 'Preceptor change requested'
            : !result.session.selfAttendanceAllowed && !result.session.trainerEmployeeId ? 'Preceptor assignment needs attention'
            : requestStatus === 'PENDING'
            ? 'Early Leave request pending'
            : requestStatus === 'APPROVED_WAITING_SCAN'
              ? 'Early Leave approved · scan QR'
              : 'Check in or complete your duty',
        );
      } else {
        const result = await loadTrainerAttendanceHome();
        const pendingRequests = result.sessions.filter((item) => item.earlyLeaveRequest?.status === 'PENDING').length;
        const approvedWaiting = result.sessions.filter((item) => item.earlyLeaveRequest?.status === 'APPROVED_WAITING_SCAN').length;
        setMode(result.sessions.length ? 'trainer' : '');
        setCount(result.sessions.length);
        setStatusLine(
          pendingRequests
            ? `${pendingRequests} Early Leave request${pendingRequests === 1 ? '' : 's'} pending`
            : approvedWaiting
              ? `${approvedWaiting} approved · waiting for scan`
              : `${result.sessions.length} orientee${result.sessions.length === 1 ? '' : 's'} assigned today`,
        );
      }
    } catch {
      setMode('');
      setCount(0);
      setStatusLine('');
    }
  }, [user?.role, user?.effectivePersonType, user?.employeeId, user?.employeeIdNormalized]);

  useEffect(() => {
    void refresh();
    const unsubscribe = navigation?.addListener?.('focus', () => { void refresh(); });
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { unsubscribe?.(); appState.remove(); };
  }, [navigation, refresh]);

  if (!mode) return null;

  const trainer = mode === 'trainer';
  const title = trainer ? 'Orientee Attendance' : 'My Attendance';
  const subtitle = statusLine || (trainer
    ? `${count} orientee${count === 1 ? '' : 's'} assigned today`
    : 'Check in or complete your duty');
  const open = () => {
    const root = navigation.getParent?.();
    const params = { user, mode };
    if (root?.navigate) root.navigate('TraineeAttendance', params);
    else navigation.navigate('TraineeAttendance', params);
  };

  const cardGradient: [string, string, string] = dark
    ? trainer ? ['#102C32', '#163D41', '#143044'] : ['#1B2340', '#26294F', '#152C46']
    : trainer ? ['#FFFDFC', '#F2F8F6', '#EEF5FF'] : ['#FFFDFC', '#F7F3FF', '#EEF6FF'];

  return (
    <TouchableOpacity
      style={styles.shell}
      activeOpacity={0.88}
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
    >
      <LinearGradient
        colors={cardGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, compact && styles.cardCompact, dark && { borderColor: palette.border }]}
      >
        <View pointerEvents="none" style={[styles.orb, dark && { backgroundColor: 'rgba(214,229,248,0.07)' }]} />
        <View style={[styles.icon, trainer && styles.iconTrainer, dark && { backgroundColor: trainer ? palette.successSoft : palette.violetSoft, borderColor: palette.border }]}>
          <Ionicons name="scan-outline" size={22} color={dark ? (trainer ? palette.success : palette.violet) : trainer ? '#2F7557' : '#6651C7'} />
        </View>
        <View style={styles.copy}>
          <Text style={[styles.kicker, trainer && styles.kickerTrainer, dark && { color: trainer ? palette.success : palette.violet }]}>TODAY</Text>
          <Text style={[styles.title, dark && { color: palette.text }]}>{title}</Text>
          <Text style={[styles.subtitle, dark && { color: palette.secondary }]} numberOfLines={compact ? undefined : 1}>{subtitle}</Text>
        </View>
        {!largeText && <View style={compact && styles.graphicCompact}><AttendanceSignalGraphic trainer={trainer} /></View>}
        <View style={[styles.trailing, dark && { backgroundColor: palette.elevated, borderColor: palette.border }]}>
          <Ionicons name="arrow-forward" size={17} color={dark ? palette.text : colors.navy} />
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderRadius: 24,
    marginBottom: 12,
    ...shadow.soft,
    shadowOpacity: 0.09,
    shadowRadius: 13,
    elevation: 3,
  },
  card: {
    minHeight: 104,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(16,33,61,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    overflow: 'hidden',
  },
  cardCompact: { gap: 8, paddingHorizontal: 12 },
  graphicCompact: { width: 48, alignItems: 'center', transform: [{ scale: 0.78 }] },
  orb: {
    position: 'absolute',
    width: 122,
    height: 122,
    borderRadius: 61,
    right: 14,
    top: -61,
    backgroundColor: 'rgba(102,81,199,0.055)',
  },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EEEAFE',
    borderWidth: 1,
    borderColor: '#E0DAFA',
  },
  iconTrainer: {
    backgroundColor: '#E8F6EE',
    borderColor: '#D4EBDD',
  },
  copy: { flex: 1, minWidth: 0, zIndex: 2 },
  kicker: {
    color: '#6651C7',
    fontSize: 9.5,
    lineHeight: 12,
    fontWeight: '900',
    letterSpacing: 1.0,
  },
  kickerTrainer: { color: '#2F7557' },
  title: {
    marginTop: 2,
    color: colors.navy,
    fontSize: 17.5,
    lineHeight: 22,
    fontWeight: '900',
    letterSpacing: -0.25,
  },
  subtitle: {
    marginTop: 3,
    color: '#5F6F87',
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
  },
  graphic: {
    width: 70,
    height: 66,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  graphicHalo: {
    position: 'absolute',
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: 'rgba(7,28,56,0.055)',
  },
  scanFrame: {
    width: 43,
    height: 43,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0B274A',
  },
  corner: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderColor: '#BFD9F6',
  },
  cornerTopLeft: { left: 6, top: 6, borderLeftWidth: 2, borderTopWidth: 2, borderTopLeftRadius: 3 },
  cornerTopRight: { right: 6, top: 6, borderRightWidth: 2, borderTopWidth: 2, borderTopRightRadius: 3 },
  cornerBottomLeft: { left: 6, bottom: 6, borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 3 },
  cornerBottomRight: { right: 6, bottom: 6, borderRightWidth: 2, borderBottomWidth: 2, borderBottomRightRadius: 3 },
  signalDot: {
    position: 'absolute',
    right: 2,
    bottom: 3,
    width: 24,
    height: 24,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sage,
    borderWidth: 2,
    borderColor: '#F7FBFD',
  },
  signalLine: {
    position: 'absolute',
    left: 1,
    top: 10,
    width: 16,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.coral,
    transform: [{ rotate: '-18deg' }],
  },
  trailing: {
    width: 30,
    height: 30,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(16,33,61,0.07)',
    flexShrink: 0,
  },
});
