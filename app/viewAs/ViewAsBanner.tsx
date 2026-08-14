import * as Updates from 'expo-updates';
import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { useAppSession } from '../session/AppSessionContext';

export default function ViewAsBanner() {
  const session = useAppSession();
  const insets = useSafeAreaInsets();
  const [exiting, setExiting] = useState(false);
  if (!session.isViewAsActive) return null;

  const role = String(session.viewerCanonicalRole || 'employee').replace(/_/g, ' ');
  const roleLabel = role.split(/\s+/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
  const label = session.viewAsLabel || session.viewerUser?.fullName || session.viewerUser?.employeeName || roleLabel;

  async function exitPreview() {
    if (exiting) return;
    setExiting(true);
    try {
      if (Platform.OS === 'web') {
        const reload = (globalThis as any)?.location?.reload;
        if (typeof reload !== 'function') throw new Error('Web reload is unavailable.');
        reload.call((globalThis as any).location);
        return;
      }
      await Updates.reloadAsync();
    } catch (error) {
      console.log('View As exit reload failed:', error);
      setExiting(false);
      Alert.alert('View As is still active', 'DutySync could not safely reload. Preview remains read-only. Close and reopen the app to return to your real account.');
    }
  }

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFillObject}>
      <View style={[s.banner, { top: Math.max(insets.top, Platform.OS === 'web' ? 8 : 4) + 6 }]}>
        <View style={s.iconWrap}><Ionicons name="eye" size={16} color="#fff" /></View>
        <View style={s.copy}>
          <Text numberOfLines={1} style={s.label}>VIEW AS · {label}</Text>
          <Text numberOfLines={1} style={s.meta}>{roleLabel} · READ ONLY</Text>
        </View>
        <TouchableOpacity style={[s.exitButton, exiting && s.exitButtonDisabled]} onPress={() => void exitPreview()} disabled={exiting} accessibilityRole="button" accessibilityLabel="Exit View As" accessibilityState={{ disabled: exiting }}>
          <Text style={s.exitText}>{exiting ? 'Exiting' : 'Exit'}</Text>
          <Ionicons name={exiting ? 'hourglass-outline' : 'close'} size={16} color={colors.navy} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  banner: { position: 'absolute', left: 12, right: 12, minHeight: 50, borderRadius: 18, backgroundColor: colors.navy, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 9, zIndex: 10000, elevation: 30, ...shadow.soft },
  iconWrap: { width: 32, height: 32, borderRadius: 11, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  label: { color: '#fff', fontSize: 12, fontWeight: '900', letterSpacing: 0.2 },
  meta: { color: 'rgba(255,255,255,0.68)', fontSize: 10, fontWeight: '800', marginTop: 2 },
  exitButton: { minHeight: 34, paddingHorizontal: 10, borderRadius: 12, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 4 },
  exitButtonDisabled: { opacity: 0.72 },
  exitText: { color: colors.navy, fontSize: 11, fontWeight: '900' },
});
