import React from 'react';
import { StyleSheet, View } from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { colors } from '../theme';
import type { ExcellenceCategory } from './excellenceTypes';

export function ExcellenceTrophyGraphic({ compact = false }: { compact?: boolean }) {
  return (
    <View pointerEvents="none" style={[s.trophyStage, compact && s.trophyStageCompact]} accessibilityElementsHidden>
      <View style={s.haloA} />
      <View style={s.haloB} />
      <View style={s.podiumBack} />
      <View style={s.trophyCup}>
        <Ionicons name="trophy" size={compact ? 28 : 36} color="#FFD88A" />
      </View>
      <View style={s.podiumFront} />
      <View style={[s.spark, s.sparkA]} />
      <View style={[s.spark, s.sparkB]} />
      <View style={[s.spark, s.sparkC]} />
      <View style={s.waveLineA} />
      <View style={s.waveLineB} />
    </View>
  );
}

export function ChallengeCategoryGraphic({ category }: { category: ExcellenceCategory }) {
  const map: Record<ExcellenceCategory, { icon: any; accent: string; soft: string }> = {
    Clinical: { icon: 'pulse-outline', accent: '#4E79BD', soft: '#E9F1FF' },
    Readiness: { icon: 'hardware-chip-outline', accent: '#318E8A', soft: '#E7F6F5' },
    Safety: { icon: 'shield-checkmark-outline', accent: '#4D8B60', soft: '#E8F6EE' },
    Education: { icon: 'school-outline', accent: '#6651C7', soft: '#EEEAFE' },
    Innovation: { icon: 'bulb-outline', accent: '#C68A2A', soft: '#FFF1D9' },
    Team: { icon: 'people-outline', accent: '#C55B4F', soft: '#FFE8E3' },
    General: { icon: 'sparkles-outline', accent: colors.coral, soft: '#FFF0EB' },
  };
  const cfg = map[category];
  return (
    <View pointerEvents="none" style={s.categoryGraphic} accessibilityElementsHidden>
      <View style={[s.categoryHalo, { backgroundColor: cfg.soft }]} />
      <View style={[s.categoryBadge, { backgroundColor: cfg.accent }]}>
        <Ionicons name={cfg.icon} size={23} color="#FFFFFF" />
      </View>
      <View style={s.categoryLineOne} />
      <View style={s.categoryLineTwo} />
      <View style={[s.categoryDot, { backgroundColor: cfg.accent }]} />
    </View>
  );
}

const s = StyleSheet.create({
  trophyStage: { width: 150, height: 128, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  trophyStageCompact: { width: 112, height: 96, transform: [{ scale: 0.92 }] },
  haloA: { position: 'absolute', width: 118, height: 118, borderRadius: 59, backgroundColor: 'rgba(255,216,138,0.10)' },
  haloB: { position: 'absolute', width: 74, height: 74, borderRadius: 37, backgroundColor: 'rgba(255,255,255,0.06)' },
  trophyCup: { width: 62, height: 62, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)', zIndex: 3 },
  podiumBack: { position: 'absolute', width: 94, height: 28, borderRadius: 12, bottom: 17, backgroundColor: 'rgba(84,128,183,0.18)', transform: [{ rotate: '-4deg' }] },
  podiumFront: { position: 'absolute', width: 108, height: 23, borderRadius: 10, bottom: 9, backgroundColor: 'rgba(255,111,97,0.16)', transform: [{ rotate: '3deg' }] },
  spark: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFD88A' },
  sparkA: { top: 18, right: 19 },
  sparkB: { top: 35, left: 16, width: 5, height: 5 },
  sparkC: { top: 12, left: 53, width: 4, height: 4 },
  waveLineA: { position: 'absolute', width: 34, height: 3, borderRadius: 2, right: 2, bottom: 35, backgroundColor: 'rgba(126,196,230,0.34)', transform: [{ rotate: '-7deg' }] },
  waveLineB: { position: 'absolute', width: 25, height: 3, borderRadius: 2, left: 2, bottom: 44, backgroundColor: 'rgba(112,213,155,0.28)', transform: [{ rotate: '8deg' }] },
  categoryGraphic: { width: 92, height: 74, position: 'relative' },
  categoryHalo: { position: 'absolute', right: 0, top: 2, width: 58, height: 58, borderRadius: 29, opacity: 0.9 },
  categoryBadge: { position: 'absolute', right: 11, top: 13, width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: 'rgba(255,255,255,0.86)' },
  categoryLineOne: { position: 'absolute', left: 3, bottom: 21, width: 31, height: 5, borderRadius: 3, backgroundColor: 'rgba(16,33,61,0.10)' },
  categoryLineTwo: { position: 'absolute', left: 9, bottom: 10, width: 42, height: 5, borderRadius: 3, backgroundColor: 'rgba(16,33,61,0.07)' },
  categoryDot: { position: 'absolute', left: 0, top: 17, width: 8, height: 8, borderRadius: 4, opacity: 0.66 },
});
