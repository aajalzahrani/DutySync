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
    const availabilityPromise = activeTrainer
      ? Promise.resolve({ hasReviews: false, availableUntilMs: 0 })
      : loadTraineeReviewHomeAvailability(key).catch(() => ({ hasReviews: false, availableUntilMs: 0 }));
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
      accessibilityLabel="Trainee Reviews. Spot Checks and Summative Evaluations for your trainees."
    >
      <LinearGradient colors={['#142A4A', '#21466A', '#172A51']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.card}>
        <View style={s.orbA} /><View style={s.orbB} />
        <View style={[s.copy, compact && s.copyCompact]}>
          <View style={s.titleRow}>
            <View style={s.icon}><Ionicons name="people-outline" size={19} color="#FFFFFF" /></View>
            <View style={{ flex: 1, minWidth: 0 }}><Text style={s.kicker}>TRAINER EXPERIENCE</Text><Text style={s.title}>Trainee Reviews</Text></View>
          </View>
          <View style={s.statusRow}><View style={s.statusDot} /><Text style={s.statusText}>Reviews available</Text></View>
          <View style={s.metaRow}><Text style={s.meta} numberOfLines={1}>Spot Checks + Summative Evaluations</Text><Ionicons name="arrow-forward" size={16} color="#FFFFFF" /></View>
        </View>
        {!compact && <ReviewStackGraphic />}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { minHeight: 166, borderRadius: 28, padding: 16, marginBottom: 13, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  orbA: { position: 'absolute', width: 170, height: 170, borderRadius: 85, right: -62, top: -86, backgroundColor: 'rgba(104,190,230,0.11)' },
  orbB: { position: 'absolute', width: 118, height: 118, borderRadius: 59, left: 76, bottom: -84, backgroundColor: 'rgba(244,116,99,0.10)' },
  copy: { width: '64%', minHeight: 132, justifyContent: 'space-between' }, copyCompact: { width: '100%' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 }, icon: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  kicker: { color: '#BFDFF1', fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }, title: { color: '#FFFFFF', fontSize: 19, lineHeight: 24, fontWeight: '900', marginTop: 2 },
  statusRow: { minHeight: 28, alignSelf: 'flex-start', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.09)', paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 6 }, statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#80D1A8' }, statusText: { color: '#EAF6FF', fontSize: 10.5, fontWeight: '900' },
  metaRow: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8 }, meta: { flex: 1, color: 'rgba(255,255,255,0.70)', fontSize: 11.5, fontWeight: '800' },
  graphic: { position: 'absolute', right: 14, bottom: 18, width: 126, height: 118 }, graphicHalo: { position: 'absolute', width: 110, height: 110, borderRadius: 55, right: -8, top: 4, backgroundColor: 'rgba(255,255,255,0.05)' }, sheetBack: { position: 'absolute', width: 66, height: 82, borderRadius: 16, right: 20, top: 16, backgroundColor: 'rgba(255,255,255,0.12)', transform: [{ rotate: '8deg' }] }, sheetFront: { position: 'absolute', width: 70, height: 86, borderRadius: 17, right: 31, top: 7, backgroundColor: 'rgba(255,255,255,0.19)', padding: 13 }, sheetLineA: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.80)', width: '76%' }, sheetLineB: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.42)', width: '100%', marginTop: 10 }, sheetLineC: { height: 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.42)', width: '68%', marginTop: 8 }, peopleBadge: { position: 'absolute', width: 46, height: 46, borderRadius: 17, right: 0, bottom: 0, backgroundColor: '#F47463', alignItems: 'center', justifyContent: 'center' }, signal: { position: 'absolute', width: 32, height: 32, borderRadius: 12, left: 0, top: 0, backgroundColor: '#2D7658', alignItems: 'center', justifyContent: 'center' },
});
