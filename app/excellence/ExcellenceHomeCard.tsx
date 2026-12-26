import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { ExcellenceTrophyGraphic } from './ExcellenceVisuals';

export default function ExcellenceHomeCard({
  onPress,
  variant = 'default',
}: {
  onPress: () => void;
  variant?: 'default' | 'paired';
}) {
  const { width, fontScale } = useWindowDimensions();
  const paired = variant === 'paired';
  const compact = paired || width < 390 || fontScale > 1.12;
  const tight = !paired && (width < 350 || fontScale > 1.28);
  const pairedLargeText = paired && fontScale > 1.08;
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      style={[s.shell, paired && s.shellPaired, pairedLargeText && s.shellPairedLargeText, tight && s.shellTight]}
      accessibilityRole="button"
      accessibilityLabel="Open RCA Challenges"
      accessibilityHint="Opens challenges, rankings, rewards and achievements"
    >
      <LinearGradient
        colors={['#071C38', '#0B2A52', '#112F58']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <View pointerEvents="none" style={s.orbA} />
      <View pointerEvents="none" style={s.orbB} />
      <View style={[s.copy, paired && s.copyPaired]}>
        <View style={s.kickerRow}>
          <View style={s.kickerIcon}><Ionicons name="sparkles" size={14} color="#FFD88A" /></View>
          <Text style={s.kicker}>RCA CHALLENGES</Text>
        </View>
        <Text style={[s.title, compact && s.titleCompact, paired && s.titlePaired]} numberOfLines={paired ? 3 : 2}>Compete. Learn. Achieve.</Text>
        <Text style={[s.subtitle, paired && s.subtitlePaired]} numberOfLines={paired ? 3 : 2}>Clinical challenges, achievements and meaningful recognition.</Text>
        <View style={[s.openRow, paired && s.openRowPaired]}>
          <Text style={[s.openText, paired && s.openTextPaired]} numberOfLines={paired ? 2 : 1}>Explore Challenges</Text>
          <View style={[s.arrow, paired && s.arrowPaired]}><Ionicons name="arrow-forward" size={paired ? 14 : 15} color={colors.navy} /></View>
        </View>
      </View>
      <View style={[s.graphicWrap, compact && s.graphicWrapCompact, paired && s.graphicWrapPaired, tight && s.graphicWrapTight]}>
        <ExcellenceTrophyGraphic compact={compact} />
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  shell: { minHeight: 174, borderRadius: 28, marginTop: 12, marginBottom: 12, overflow: 'hidden', padding: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)', flexDirection: 'row', alignItems: 'center', ...shadow.soft },
  shellPaired: { minHeight: 232, marginTop: 0, marginBottom: 12, borderRadius: 23, padding: 14, alignItems: 'stretch' },
  shellPairedLargeText: { minHeight: 246 },
  shellTight: { paddingHorizontal: 15, paddingVertical: 17 },
  orbA: { position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -116, top: -115, backgroundColor: 'rgba(255,111,97,0.11)' },
  orbB: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: -80, bottom: -95, backgroundColor: 'rgba(102,81,199,0.11)' },
  copy: { flex: 1, minWidth: 0, zIndex: 2, paddingRight: 4 },
  copyPaired: { paddingRight: 0, justifyContent: 'space-between' },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  kickerIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  kicker: { color: '#C9DBF2', fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.95 },
  title: { color: '#FFFFFF', fontSize: 20, lineHeight: 25, fontWeight: '900', letterSpacing: -0.25, marginTop: 11, flexShrink: 1 },
  titleCompact: { fontSize: 18, lineHeight: 23 },
  titlePaired: { fontSize: 17, lineHeight: 21.5, marginTop: 9, maxWidth: '84%' },
  subtitle: { color: '#D6E5F5', fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 5, maxWidth: 250 },
  subtitlePaired: { fontSize: 11.5, lineHeight: 15.5, maxWidth: '82%', marginTop: 4 },
  openRow: { marginTop: 13, flexDirection: 'row', alignItems: 'center', gap: 8 },
  openRowPaired: { marginTop: 11, gap: 6, maxWidth: '88%' },
  openText: { color: '#FFFFFF', fontSize: 12.5, lineHeight: 17, fontWeight: '900' },
  openTextPaired: { flexShrink: 1, fontSize: 11.5, lineHeight: 15 },
  arrow: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coral },
  arrowPaired: { width: 26, height: 26, borderRadius: 9, flexShrink: 0 },
  graphicWrap: { width: 136, alignItems: 'flex-end', justifyContent: 'center', marginRight: -8 },
  graphicWrapCompact: { width: 96, marginRight: -14 },
  graphicWrapPaired: { position: 'absolute', width: 112, height: 96, right: -32, top: 58, marginRight: 0, opacity: 0.38, transform: [{ scale: 0.78 }] },
  graphicWrapTight: { width: 76, marginRight: -18, opacity: 0.92 },
});
