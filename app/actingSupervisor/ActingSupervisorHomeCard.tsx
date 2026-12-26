import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import {
  actingSupervisorAreaLabel,
  actingSupervisorMinutesRemaining,
  actingSupervisorPhaseLabel,
  actingSupervisorShiftLabel,
  formatActingSupervisorExpiry,
  type ActingSupervisorAccess,
} from './actingSupervisorAccess';

export default function ActingSupervisorHomeCard({
  access,
  onPress,
}: {
  access: ActingSupervisorAccess;
  onPress: () => void;
}) {
  const isNight = access.assignment.shift === 'NIGHT';
  const remaining = actingSupervisorMinutesRemaining(access);
  const phaseLabel = actingSupervisorPhaseLabel(access.phase);

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.9}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open ${actingSupervisorAreaLabel(access.area)} Acting Supervisor dashboard`}
    >
      <View pointerEvents="none" style={styles.orbLarge} />
      <View pointerEvents="none" style={styles.orbSmall} />

      <View style={styles.topRow}>
        <View style={styles.iconWrap}>
          <Ionicons name={isNight ? 'moon' : 'sunny'} size={21} color="#FFFFFF" />
        </View>
        <View style={styles.titleWrap}>
          <Text style={styles.kicker}>ON-DUTY SUPERVISOR</Text>
          <Text style={styles.title}>
            {actingSupervisorAreaLabel(access.area)} · {actingSupervisorShiftLabel(access.assignment.shift)} Shift
          </Text>
        </View>
        <View style={styles.codeBadge}><Text style={styles.codeText}>{access.code}</Text></View>
      </View>

      <View style={styles.statusRail}>
        <View style={styles.statusPill}>
          <View style={styles.liveDot} />
          <Text style={styles.statusText}>{phaseLabel}</Text>
        </View>
        <Text style={styles.expiryText}>Access until {formatActingSupervisorExpiry(access)}</Text>
      </View>

      <View style={styles.divider} />

      <View style={styles.scopeRow}>
        <View style={styles.scopeItem}>
          <Text style={styles.scopeLabel}>CURRENT</Text>
          <Text style={styles.scopeValue}>{actingSupervisorShiftLabel(access.assignment.shift)}</Text>
        </View>
        <View style={styles.scopeArrow}>
          <Ionicons name="arrow-forward" size={16} color="rgba(255,255,255,0.62)" />
        </View>
        <View style={styles.scopeItem}>
          <Text style={styles.scopeLabel}>NEXT</Text>
          <Text style={styles.scopeValue}>{actingSupervisorShiftLabel(access.nextSlot.shift)}</Text>
        </View>
        <View style={styles.openPill}>
          <Text style={styles.openText}>Open</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.navy} />
        </View>
      </View>

      {access.phase === 'handover' && (
        <Text style={styles.handoverText}>Handover access · {remaining} min remaining</Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.navy,
    borderRadius: 28,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    ...shadow.soft,
  },
  orbLarge: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    right: -88,
    top: -104,
    backgroundColor: 'rgba(255,122,89,0.16)',
  },
  orbSmall: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    left: -38,
    bottom: -54,
    backgroundColor: 'rgba(102,81,199,0.14)',
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: { flex: 1, minWidth: 0 },
  kicker: { color: 'rgba(255,255,255,0.62)', fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', lineHeight: 22, marginTop: 3 },
  codeBadge: {
    minWidth: 48,
    height: 34,
    borderRadius: 12,
    paddingHorizontal: 10,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeText: { color: colors.navy, fontSize: 13, fontWeight: '900', letterSpacing: 0.6 },
  statusRail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 16 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.10)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#65D49B' },
  statusText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  expiryText: { color: 'rgba(255,255,255,0.68)', fontSize: 11, fontWeight: '800', flexShrink: 1, textAlign: 'right' },
  divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.09)', marginVertical: 14 },
  scopeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  scopeItem: { minWidth: 58 },
  scopeLabel: { color: 'rgba(255,255,255,0.48)', fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  scopeValue: { color: '#FFFFFF', fontSize: 13, fontWeight: '900', marginTop: 2 },
  scopeArrow: { marginHorizontal: 1 },
  openPill: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  openText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
  handoverText: { color: '#FFD9CC', fontSize: 10, fontWeight: '900', marginTop: 12 },
});
