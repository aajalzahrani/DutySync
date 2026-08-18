import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { useNotificationCenter } from './NotificationProvider';

const SUPERVISOR_CODES = new Set(['DS', 'AD', 'PD', 'GDS', 'NS', 'AN', 'PN', 'GNS']);

export default function NotificationPermissionRecoveryCard({ shiftCode = '' }: { shiftCode?: string }) {
  const { currentDeviceState, refreshCurrentDevice } = useNotificationCenter();
  const [checking, setChecking] = useState(false);
  const denied = Platform.OS !== 'web' && currentDeviceState?.permissionStatus === 'denied';
  const onDutySupervisor = useMemo(
    () => SUPERVISOR_CODES.has(String(shiftCode || '').trim().toUpperCase()),
    [shiftCode],
  );

  if (!denied) return null;

  async function recheck() {
    if (checking) return;
    try {
      setChecking(true);
      await refreshCurrentDevice(false);
    } finally {
      setChecking(false);
    }
  }

  return (
    <LinearGradient
      colors={['#071C38', '#102D52', '#173861']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.card}
      accessibilityRole="summary"
    >
      <View style={s.orbLarge} />
      <View style={s.orbSmall} />
      <View style={s.headerRow}>
        <View style={s.iconHalo}>
          <View style={s.iconCore}>
            <Ionicons name="notifications-off-outline" size={25} color="#FFFDFC" />
          </View>
        </View>
        <View style={s.badge}>
          <View style={s.badgeDot} />
          <Text style={s.badgeText}>{onDutySupervisor ? 'OPERATIONAL ALERTS AT RISK' : 'ACTION NEEDED'}</Text>
        </View>
      </View>

      <Text style={s.title}>Turn DutySync notifications back on</Text>
      <Text style={s.body}>
        {onDutySupervisor
          ? 'You are scheduled in a supervisor role. Load Stats reminders and other operational push alerts cannot reach this device while notification permission is blocked.'
          : 'Push notifications are blocked for DutySync on this device. Open system settings to restore request, schedule, and operational alerts.'}
      </Text>

      <View style={s.signalRow}>
        <View style={s.signalChip}>
          <Ionicons name="shield-outline" size={16} color="#FFD7D1" />
          <Text style={s.signalText}>Permission denied</Text>
        </View>
        <View style={s.signalChip}>
          <Ionicons name="phone-portrait-outline" size={16} color="#DCEAFB" />
          <Text style={s.signalText}>{Platform.OS === 'ios' ? 'iPhone settings' : 'Android settings'}</Text>
        </View>
      </View>

      <View style={s.actions}>
        <TouchableOpacity
          style={s.primaryButton}
          onPress={() => Linking.openSettings()}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel="Open DutySync notification settings"
        >
          <Ionicons name="settings-outline" size={19} color="#071C38" />
          <Text style={s.primaryText}>Open Settings</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={s.secondaryButton}
          onPress={recheck}
          disabled={checking}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel="Check notification permission again"
          accessibilityState={{ busy: checking, disabled: checking }}
        >
          {checking
            ? <ActivityIndicator size="small" color="#FFFDFC" />
            : <Ionicons name="refresh-outline" size={18} color="#FFFDFC" />}
          <Text style={s.secondaryText}>{checking ? 'Checking...' : 'Check Again'}</Text>
        </TouchableOpacity>
      </View>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 26,
    padding: 18,
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    ...shadow,
  },
  orbLarge: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    right: -78,
    top: -90,
    backgroundColor: 'rgba(244,116,99,0.15)',
  },
  orbSmall: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    right: 54,
    bottom: -44,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  iconHalo: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(244,116,99,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,215,209,0.22)',
  },
  iconCore: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F47463',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    minHeight: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  badgeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#F47463' },
  badgeText: { color: '#FFD7D1', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.65 },
  title: { marginTop: 16, color: '#FFFDFC', fontSize: 19, lineHeight: 24, fontWeight: '900' },
  body: { marginTop: 7, color: '#DCE6F2', fontSize: 13.5, lineHeight: 20, fontWeight: '600' },
  signalRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  signalChip: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  signalText: { color: '#E8F0FA', fontSize: 11.5, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  primaryButton: {
    minHeight: 48,
    flex: 1,
    borderRadius: 16,
    backgroundColor: '#FFFDFC',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  primaryText: { color: '#071C38', fontSize: 14, fontWeight: '900' },
  secondaryButton: {
    minHeight: 48,
    minWidth: 118,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.07)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 13,
  },
  secondaryText: { color: '#FFFDFC', fontSize: 13, fontWeight: '900' },
});
