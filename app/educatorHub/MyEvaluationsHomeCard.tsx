import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from '@react-navigation/native';

import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import { loadMyEvaluationSummary } from './summativeService';
import type { MyEvaluationSummary } from './summativeTypes';

function ReviewGraphic({ pending }: { pending: boolean }) {
  return (
    <View style={s.graphic} pointerEvents="none">
      <View style={s.sheet}><View style={s.sheetLineA} /><View style={s.sheetLineB} /><View style={s.sheetLineC} /></View>
      <View style={s.medal}><Ionicons name="ribbon-outline" size={22} color="#FFFFFF" /></View>
      <View style={[s.signal, pending && s.signalPending]}><Ionicons name={pending ? 'hourglass-outline' : 'checkmark'} size={15} color="#FFFFFF" /></View>
    </View>
  );
}

export default function MyEvaluationsHomeCard({ cacheIdentity, onPress }: { cacheIdentity: string; onPress: () => void }) {
  const isFocused = useIsFocused();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  const [summary, setSummary] = useState<MyEvaluationSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isFocused) return;
    let active = true;
    setLoading((value) => value && !summary);
    loadMyEvaluationSummary(cacheIdentity)
      .then((value) => { if (active) setSummary(value); })
      .catch((error) => console.log('My Evaluations Home summary error:', error))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cacheIdentity, isFocused]);

  const pending = Number(summary?.pendingTraineeReviewCount || 0);
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={`My Evaluations. ${pending ? `${pending} Summative Evaluation${pending === 1 ? '' : 's'} awaiting your response.` : 'Open your clinical review history.'}`}>
      <LinearGradient colors={pending ? ['#321F42', '#5A304B', '#271B39'] : ['#102A42', '#173956', '#0A2439']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.card, pending > 0 && s.cardPending]}>
        <View style={[s.copy, compact && s.copyCompact]}>
          <View style={s.titleRow}>
            <View style={s.icon}><Ionicons name="ribbon-outline" size={19} color="#FFFFFF" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.kicker}>MY DEVELOPMENT</Text><Text style={s.title}>My Evaluations</Text></View>
          </View>
          <View style={s.statusRow}>
            {loading && !summary ? <ActivityIndicator size="small" color="#FFFFFF" /> : <>
              <View style={[s.statusDot, pending > 0 && s.statusDotPending]} />
              <Text style={s.statusText}>{pending > 0 ? `${pending} awaiting your response` : 'Open clinical reviews'}</Text>
            </>}
          </View>
          <View style={s.metaRow}><Text style={s.meta}>Summative + Spot Check history</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></View>
        </View>
        {!compact && <ReviewGraphic pending={pending > 0} />}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { minHeight: 146, borderRadius: 25, paddingHorizontal: 16, paddingVertical: 15, marginBottom: 12, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', shadowColor: '#061B35', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.13, shadowRadius: 20, elevation: 4 },
  cardPending: { borderColor: 'rgba(244,159,118,0.32)' },
  copy: { width: '70%', minWidth: 0, zIndex: 2 }, copyCompact: { width: '100%' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 }, icon: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  kicker: { color: '#BFD5EA', fontSize: 9, lineHeight: 11, fontWeight: '900', letterSpacing: 0.85 }, title: { color: '#FFFFFF', fontSize: 19, lineHeight: 23, fontWeight: '900', marginTop: 2 },
  statusRow: { minHeight: 32, marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }, statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#76C89A' }, statusDotPending: { backgroundColor: '#F0A071' }, statusText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  metaRow: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 7 }, meta: { color: 'rgba(255,255,255,0.68)', fontSize: 11.5, fontWeight: '800' },
  graphic: { position: 'absolute', right: 8, top: 16, width: 112, height: 112 }, sheet: { position: 'absolute', width: 62, height: 78, borderRadius: 15, right: 28, top: 8, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', paddingTop: 19, paddingHorizontal: 11 }, sheetLineA: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.36)' }, sheetLineB: { height: 4, width: '72%', borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', marginTop: 9 }, sheetLineC: { height: 4, width: '86%', borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)', marginTop: 9 }, medal: { position: 'absolute', width: 42, height: 42, borderRadius: 17, right: 2, top: 50, backgroundColor: '#6F5BC7', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' }, signal: { position: 'absolute', width: 32, height: 32, borderRadius: 13, right: 62, top: 75, backgroundColor: '#3B8B67', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' }, signalPending: { backgroundColor: colors.coral },
});
