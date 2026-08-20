import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '../icons/DutySyncIonicons';
import { shadow } from '../theme';
import {
  ProfileDetailHeroGraphic,
  type ProfileDetailHeroKind,
} from './ProfilePremiumVisuals';

export type ProfileJourneyTone = 'blue' | 'sage' | 'coral' | 'lavender' | 'teal' | 'amber';

const TONES: Record<ProfileJourneyTone, {
  accent: string;
  gradient: readonly [string, string, string];
}> = {
  blue: { accent: '#6E9FE5', gradient: ['#071C38', '#0B2B52', '#173B66'] },
  sage: { accent: '#65AF82', gradient: ['#071C38', '#103A3B', '#174C43'] },
  coral: { accent: '#F18A78', gradient: ['#071C38', '#3A2638', '#67352E'] },
  lavender: { accent: '#9D8DEA', gradient: ['#071C38', '#292953', '#3B326E'] },
  teal: { accent: '#62BDB7', gradient: ['#071C38', '#123C49', '#19565A'] },
  amber: { accent: '#E6B75E', gradient: ['#071C38', '#3A3020', '#604622'] },
};

const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 } as const;

export default function ProfileJourneyHero({
  title,
  subtitle,
  eyebrow,
  kind,
  tone = 'blue',
  onBack,
  backLabel,
  rightAccessory,
  preview = false,
}: {
  title: string;
  subtitle: string;
  eyebrow: string;
  kind: ProfileDetailHeroKind;
  tone?: ProfileJourneyTone;
  onBack?: () => void;
  backLabel?: string;
  rightAccessory?: React.ReactNode;
  preview?: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 370 || fontScale > 1.16;
  const palette = TONES[tone];

  return (
    <LinearGradient
      colors={palette.gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.hero, compact && styles.heroCompact]}
    >
      <View pointerEvents="none" style={[styles.orb, { backgroundColor: `${palette.accent}24` }]} />
      <View pointerEvents="none" style={[styles.orbSmall, { backgroundColor: `${palette.accent}18` }]} />

      <View style={styles.topRow}>
        {onBack ? (
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.86}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={backLabel || `Back from ${title}`}
          >
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={styles.backSpacer} />}

        <View style={styles.modePill}>
          <View style={[styles.modeDot, { backgroundColor: palette.accent }]} />
          <Text style={styles.modeText}>{preview ? 'READ-ONLY PREVIEW' : eyebrow}</Text>
        </View>

        {rightAccessory ? <View style={styles.accessory}>{rightAccessory}</View> : <View style={styles.accessorySpacer} />}
      </View>

      <View style={styles.mainRow}>
        <View style={styles.copy}>
          <Text style={[styles.title, compact && styles.titleCompact]}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <View style={[styles.graphic, compact && styles.graphicCompact]}>
          <ProfileDetailHeroGraphic kind={kind} tone={tone} compact={compact} />
        </View>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  hero: {
    minHeight: 178,
    borderRadius: 30,
    padding: 18,
    overflow: 'hidden',
    ...shadow.soft,
  },
  heroCompact: {
    minHeight: 166,
    padding: 16,
    borderRadius: 27,
  },
  orb: {
    position: 'absolute',
    width: 230,
    height: 230,
    borderRadius: 115,
    right: -86,
    top: -104,
  },
  orbSmall: {
    position: 'absolute',
    width: 92,
    height: 92,
    borderRadius: 46,
    left: -36,
    bottom: -42,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backButton: {
    width: 46,
    height: 46,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  backSpacer: { width: 46, height: 46 },
  modePill: {
    minHeight: 30,
    borderRadius: 15,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modeDot: { width: 7, height: 7, borderRadius: 4 },
  modeText: { color: '#EAF2FC', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.4 },
  accessory: { minWidth: 46, minHeight: 46, alignItems: 'flex-end', justifyContent: 'center' },
  accessorySpacer: { width: 46, height: 46 },
  mainRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
  },
  copy: { flex: 1, minWidth: 0, paddingBottom: 3 },
  title: { color: '#FFFFFF', fontSize: 28, lineHeight: 33, fontWeight: '900', letterSpacing: -0.35 },
  titleCompact: { fontSize: 25, lineHeight: 30 },
  subtitle: { color: '#D9E7F7', fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 6, maxWidth: 520 },
  graphic: { width: 160, alignItems: 'center', justifyContent: 'center' },
  graphicCompact: { width: 112 },
});
