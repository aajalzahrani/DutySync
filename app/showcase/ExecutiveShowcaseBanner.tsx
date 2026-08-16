import React, { useEffect, useMemo, useRef } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Ionicons from '../icons/DutySyncIonicons';
import { useAppSession } from '../session/AppSessionContext';
import { colors } from '../theme';

function formatRemaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export default function ExecutiveShowcaseBanner({ onExit, onReset }: { onExit?: () => void; onReset?: () => void }) {
  const session = useAppSession();
  const wasActiveRef = useRef(session.isShowcaseActive);
  const wasAssignedRef = useRef(session.isAssignedShowcaseSession);

  useEffect(() => {
    if (wasActiveRef.current && !session.isShowcaseActive && !wasAssignedRef.current) onExit?.();
    wasActiveRef.current = session.isShowcaseActive;
    wasAssignedRef.current = session.isAssignedShowcaseSession;
  }, [onExit, session.isAssignedShowcaseSession, session.isShowcaseActive]);

  const remaining = useMemo(() => formatRemaining(session.showcaseRemainingMs), [session.showcaseRemainingMs]);
  if (!session.isShowcaseActive) return null;

  function confirmReset() {
    Alert.alert('Reset Showcase Data', 'Restore the original local showcase records and stay in this session?', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: async () => { await session.resetExecutiveShowcaseData(); onReset?.(); } },
    ]);
  }

  function confirmExit() {
    Alert.alert('End Executive Showcase', 'Delete the local preview session and return to your real Owner account?', [
      { text: 'Keep Showing', style: 'cancel' },
      { text: 'End Showcase', style: 'destructive', onPress: async () => { wasActiveRef.current = false; await session.exitExecutiveShowcase(); onExit?.(); } },
    ]);
  }

  const assigned = session.isAssignedShowcaseSession;

  return (
    <SafeAreaView pointerEvents="box-none" style={s.safe} edges={['top']}>
      <View style={s.banner}>
        <View style={s.left}>
          <View style={s.dot} />
          <View>
            <Text style={s.title}>EXECUTIVE SHOWCASE</Text>
            <Text style={s.subtitle}>{assigned ? 'Assigned local sandbox' : 'Owner preview'} · {remaining}</Text>
          </View>
        </View>
        <View style={s.actions}>
          <TouchableOpacity style={s.action} onPress={confirmReset} accessibilityLabel="Reset showcase data"><Ionicons name="refresh" size={18} color="#fff" /></TouchableOpacity>
          {!assigned && (
            <TouchableOpacity style={[s.action, s.endAction]} onPress={confirmExit} accessibilityLabel="End executive showcase"><Ionicons name="close" size={20} color="#fff" /></TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 9999 },
  banner: { marginHorizontal: 12, marginTop: 5, minHeight: 54, borderRadius: 18, backgroundColor: colors.navy, paddingLeft: 15, paddingRight: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  left: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  dot: { width: 9, height: 9, borderRadius: 99, backgroundColor: colors.coral, marginRight: 10 },
  title: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 1.3 },
  subtitle: { color: '#CDD7E4', fontSize: 11, fontWeight: '800', marginTop: 1 },
  actions: { flexDirection: 'row', gap: 6 },
  action: { width: 38, height: 38, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  endAction: { backgroundColor: colors.coral },
});
