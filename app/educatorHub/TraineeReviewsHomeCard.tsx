import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { loadTraineeReviewHomeAvailability, loadTraineeReviewHomeHint } from './educatorHubService';

function ReviewStackGraphic() {
  return (
    <View style={s.graphic} pointerEvents="none">
      <View style={s.graphicHalo} />
      <View style={s.sheetBack} />
      <View style={s.sheetFront}><View style={s.sheetLineA} /><View style={s.sheetLineB} /><View style={s.sheetLineC} /></View>
      <View style={s.peopleBadge}><Ionicons name="people-outline" size={22} color="#FFFFFF" /></View>
      <View style={s.signal}><Ionicons name="eye-outline" size={15} color="#FFFFFF" /></View>
    </View>
  );
}

export default function TraineeReviewsHomeCard({ cacheIdentity, activeTrainer, onPress }: { cacheIdentity: string; activeTrainer: boolean; onPress: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.12;
  const [localAccessUntil, setLocalAccessUntil] = useState(0);
  const [serverAvailable, setServerAvailable] = useState(false);

  useEffect(() => {
    const key = String(cacheIdentity || '').trim();
    if (!key) { setLocalAccessUntil(0); setServerAvailable(false); return; }
    let active = true;
    const hintPromise = loadTraineeReviewHomeHint(key).catch(() => 0);
    // Always ask the server. Daily Clinical Progress requests are intentionally
    // independent of today's active trainee assignment and do not expire.
    const availabilityPromise = loadTraineeReviewHomeAvailability(key).catch(() => ({ hasReviews: false, availableUntilMs: 0 }));
    void Promise.all([hintPromise, availabilityPromise]).then(([hintUntil, availability]) => {
      if (!active) return;
      setLocalAccessUntil(Number(hintUntil || availability.availableUntilMs || 0));
      setServerAvailable(availability.hasReviews === true);
    });
    return () => { active = false; };
  }, [activeTrainer, cacheIdentity]);

  const visible = activeTrainer || serverAvailable || localAccessUntil > Date.now();
  if (!visible) return null;
  return (
    <TouchableOpacity
      testID="trainee-reviews-home-card"
      onPress={onPress}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel="Orientee Reviews. Daily Statistics and Evaluation, Spot Checks and Summative Evaluations."
    >
      <LinearGradient colors={['#142A4A', '#21466A', '#172A51']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.card}>
        <View style={s.orbA} /><View style={s.orbB} />
        <View style={[s.copy, compact && s.copyCompact]}>
          <View style={s.titleRow}>
            <View style={s.icon}><Ionicons name="people-outline" size={19} color="#FFFFFF" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.kicker}>PRECEPTOR EXPERIENCE</Text><Text style={s.title}>Orientee Reviews</Text></View>
          </View>
          <View style={s.statusRow}><View style={s.statusDot} /><Text style={s.statusText}>Reviews available</Text></View>
          <View style={s.metaRow}><Text style={s.meta} numberOfLines={1}>Daily Progress + Spot + Summative</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></View>
        </View>
        {!compact && <ReviewStackGraphic />}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { minHeight: 136, borderRadius: 27, paddingHorizontal: 15, paddingVertical: 13, marginBottom: 12, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  orbA: { position: 'absolute', width: 170, height: 170, borderRadius: 85, right: -62, top: -86, backgroundColor: 'rgba(104,190,230,0.11)' },
  orbB: { position: 'absolute', width: 118, height: 118, borderRadius: 59, left: 76, bottom: -84, backgroundColor: 'rgba(244,116,99,0.10)' },
  copy: { width: '68%', minHeight: 108, justifyContent: 'space-between' }, copyCompact: { width: '100%' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 }, icon: { width: 39, height: 39, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  kicker: { color: '#BFDFF1', fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }, title: { color: '#FFFFFF', fontSize: 18.5, lineHeight: 22, fontWeight: '900', marginTop: 1 },
  statusRow: { minHeight: 26, alignSelf: 'flex-start', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 }, statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#80D1A8' }, statusText: { color: '#F2F8FF', fontSize: 10.5, fontWeight: '900' },
  metaRow: { minHeight: 27, flexDirection: 'row', alignItems: 'center', gap: 8 }, meta: { flex: 1, color: 'rgba(255,255,255,0.74)', fontSize: 11.25, fontWeight: '800' },
  graphic: { position: 'absolute', right: 10, bottom: 13, width: 104, height: 98 }, graphicHalo: { position: 'absolute', width: 92, height: 92, borderRadius: 46, right: -6, top: 3, backgroundColor: 'rgba(255,255,255,0.05)' }, sheetBack: { position: 'absolute', width: 55, height: 69, borderRadius: 14, right: 17, top: 13, backgroundColor: 'rgba(255,255,255,0.12)', transform: [{ rotate: '8deg' }] }, sheetFront: { position: 'absolute', width: 59, height: 72, borderRadius: 15, right: 26, top: 6, backgroundColor: 'rgba(255,255,255,0.19)', padding: 11 }, sheetLineA: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.80)', width: '76%' }, sheetLineB: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.42)', width: '100%', marginTop: 8 }, sheetLineC: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.42)', width: '68%', marginTop: 7 }, peopleBadge: { position: 'absolute', width: 40, height: 40, borderRadius: 15, right: 0, bottom: 0, backgroundColor: '#F47463', alignItems: 'center', justifyContent: 'center' }, signal: { position: 'absolute', width: 29, height: 29, borderRadius: 11, left: 0, top: 0, backgroundColor: '#2D7658', alignItems: 'center', justifyContent: 'center' },
});
