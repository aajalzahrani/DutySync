import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';

const HIT_SLOP_10 = { top: 10, bottom: 10, left: 10, right: 10 } as const;

type DashboardHeroProps = {
  portal?: boolean;
  showBack?: boolean;
  onBack?: () => void;
  roleLabel: string;
  dateLabel: string;
  shiftLabel: 'Day' | 'Night' | string;
  totalActive: number;
  ccCount: number;
  gcCount: number;
  erCount: number;
  refreshing: boolean;
  canRefresh: boolean;
  lastRefreshLabel: string;
  nextRefreshLabel?: string;
  onRefresh: () => void;
};

export function OperationsDashboardHero({
  portal = false,
  showBack = false,
  onBack,
  roleLabel,
  dateLabel,
  shiftLabel,
  totalActive,
  ccCount,
  gcCount,
  erCount,
  refreshing,
  canRefresh,
  lastRefreshLabel,
  nextRefreshLabel,
  onRefresh,
}: DashboardHeroProps) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.dashboardExperience);
  const styles = appearance.styles;
  const isNight = String(shiftLabel).toLowerCase() === 'night';
  const { width } = useWindowDimensions();
  const compact = !portal && width < 370;
  return (
    <LinearGradient
      colors={[colors.navy3, colors.navy, '#173E74']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.hero, compact && styles.heroCompact, portal && styles.heroPortal]}
    >
      <View pointerEvents="none" style={styles.heroOrbLarge} />
      <View pointerEvents="none" style={styles.heroOrbSmall} />
      <View pointerEvents="none" style={styles.heroHalo} />

      <View style={styles.heroTopRow}>
        <View style={styles.heroIdentityRail}>
          {showBack && !!onBack && (
            <TouchableOpacity
              style={styles.heroBackButton}
              onPress={onBack}
              activeOpacity={0.84}
              hitSlop={HIT_SLOP_10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          )}
          <View style={styles.brandPill}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>DS</Text></View>
            <Text style={styles.brandText}>DutySync</Text>
          </View>
        </View>
        <View style={styles.topActions}>
          <View style={styles.rolePill}>
            <Ionicons name="shield-checkmark-outline" size={13} color="#DDEBFF" />
            <Text style={styles.roleText} numberOfLines={1}>{roleLabel}</Text>
          </View>
          <TouchableOpacity
            style={[styles.refreshButton, (!canRefresh || refreshing) && styles.refreshButtonDisabled]}
            onPress={onRefresh}
            disabled={refreshing || !canRefresh}
            activeOpacity={0.84}
            hitSlop={HIT_SLOP_10}
            accessibilityRole="button"
            accessibilityLabel={refreshing ? 'Refreshing dashboard' : 'Refresh dashboard'}
            accessibilityState={{ disabled: refreshing || !canRefresh, busy: refreshing }}
          >
            {refreshing
              ? <ActivityIndicator size="small" color="#FFFFFF" />
              : <Ionicons name="refresh" size={18} color="#FFFFFF" />}
          </TouchableOpacity>
        </View>
      </View>

      <View style={[styles.heroContentRow, compact && styles.heroContentRowCompact, portal && styles.heroContentRowPortal]}>
        <View style={styles.heroCopy}>
          <Text style={styles.kicker}>OPERATIONS COMMAND</Text>
          <Text style={[styles.title, compact && styles.titleCompact, portal && styles.titlePortal]}>Dashboard</Text>
          <Text style={[styles.subtitle, compact && styles.subtitleCompact]}>Live staffing, coverage and workforce signals</Text>
          <View style={styles.shiftIdentity}>
            <View style={[styles.shiftIdentityIcon, isNight ? styles.shiftNight : styles.shiftDay]}>
              <Ionicons name={isNight ? 'moon-outline' : 'sunny-outline'} size={15} color={isNight ? '#D9D1FF' : '#FFE2A8'} />
            </View>
            <View style={{ minWidth: 0, flexShrink: 1 }}>
              <Text style={styles.shiftIdentityText}>{shiftLabel} Shift</Text>
              <Text style={styles.shiftIdentityMeta} numberOfLines={1}>{dateLabel}</Text>
            </View>
          </View>
        </View>

        <OperationsPulseGraphic
          portal={portal}
          compact={compact}
          totalActive={totalActive}
          ccCount={ccCount}
          gcCount={gcCount}
          erCount={erCount}
        />
      </View>

      <View style={[styles.signalRail, portal && styles.signalRailPortal]}>
        <HeroSignal
          icon="people-outline"
          label="On duty"
          value={String(totalActive)}
          tone="sage"
        />
        <View style={styles.signalDivider} />
        <HeroSignal
          icon="time-outline"
          label="Updated"
          value={lastRefreshLabel}
          secondary={nextRefreshLabel}
          tone="blue"
          compactValue
        />
      </View>
    </LinearGradient>
  );
}

function OperationsPulseGraphic({
  portal,
  compact,
  totalActive,
  ccCount,
  gcCount,
  erCount,
}: {
  portal: boolean;
  compact: boolean;
  totalActive: number;
  ccCount: number;
  gcCount: number;
  erCount: number;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.dashboardExperience);
  const styles = appearance.styles;
  return (
    <View style={[styles.visual, compact && styles.visualCompact, portal && styles.visualPortal]} pointerEvents="none" accessibilityElementsHidden>
      <View style={styles.orbitOuter} />
      <View style={styles.orbitInner} />
      <View style={styles.connectorHorizontal} />
      <View style={styles.connectorVertical} />

      <View style={[styles.groupCard, styles.ccCard]}>
        <View style={[styles.miniIcon, styles.miniIconCc]}><Ionicons name="medical-outline" size={13} color="#B9443A" /></View>
        <Text style={styles.groupCardValue}>{ccCount}</Text>
        <Text style={styles.groupCardLabel}>CC</Text>
      </View>

      <View style={[styles.groupCard, styles.gcCard]}>
        <View style={[styles.miniIcon, styles.miniIconGc]}><Ionicons name="people-outline" size={13} color="#2563A6" /></View>
        <Text style={styles.groupCardValue}>{gcCount}</Text>
        <Text style={styles.groupCardLabel}>GC</Text>
      </View>

      <View style={[styles.groupCard, styles.erCard]}>
        <View style={[styles.miniIcon, styles.miniIconEr]}><Ionicons name="flash-outline" size={13} color="#5A49AF" /></View>
        <Text style={styles.groupCardValue}>{erCount}</Text>
        <Text style={styles.groupCardLabel}>ER</Text>
      </View>

      <View style={styles.centerNode}>
        <View style={styles.centerPulse}>
          <Ionicons name="pulse-outline" size={19} color="#FFFFFF" />
        </View>
        <Text style={styles.centerValue}>{totalActive}</Text>
        <Text style={styles.centerLabel}>ON DUTY</Text>
      </View>

      <View style={styles.statusNode}><View style={styles.statusDot} /></View>
      <View style={styles.sparkOne} />
      <View style={styles.sparkTwo} />
    </View>
  );
}

function HeroSignal({
  icon,
  label,
  value,
  secondary,
  tone,
  compactValue = false,
}: {
  icon: any;
  label: string;
  value: string;
  secondary?: string;
  tone: 'sage' | 'coral' | 'blue';
  compactValue?: boolean;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.dashboardExperience);
  const styles = appearance.styles;
  const iconStyle = tone === 'sage'
    ? styles.signalIconSage
    : tone === 'blue'
      ? styles.signalIconBlue
      : styles.signalIconCoral;
  const iconColor = tone === 'sage' ? '#B9F0D1' : tone === 'blue' ? '#A9D8FF' : '#FFB1A7';
  return (
    <View style={styles.signalItem}>
      <View style={[styles.signalIcon, iconStyle]}><Ionicons name={icon} size={14} color={iconColor} /></View>
      <View style={styles.signalCopy}>
        <Text style={styles.signalLabel}>{label}</Text>
        <Text style={[styles.signalValue, compactValue && styles.signalValueCompact]} numberOfLines={1}>{value}</Text>
        {!!secondary && <Text style={styles.signalSecondary} numberOfLines={1}>{secondary}</Text>}
      </View>
    </View>
  );
}

export function DashboardChapter({
  eyebrow,
  title,
  subtitle,
  icon,
  tone = 'coral',
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: any;
  tone?: 'coral' | 'sage' | 'purple' | 'blue';
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.dashboardExperience);
  const styles = appearance.styles;
  const iconToneStyle = tone === 'sage'
    ? styles.chapterIconSage
    : tone === 'purple'
      ? styles.chapterIconPurple
      : tone === 'blue'
        ? styles.chapterIconBlue
        : styles.chapterIconCoral;
  const eyebrowToneStyle = tone === 'sage'
    ? styles.chapterEyebrowSage
    : tone === 'purple'
      ? styles.chapterEyebrowPurple
      : tone === 'blue'
        ? styles.chapterEyebrowBlue
        : styles.chapterEyebrowCoral;
  const iconColor = tone === 'sage'
    ? '#2B7655'
    : tone === 'purple'
      ? colors.purple
      : tone === 'blue'
        ? colors.blue
        : '#B9443A';
  return (
    <View style={styles.chapter}>
      <View style={[styles.chapterIcon, iconToneStyle]}><Ionicons name={icon} size={18} color={appearance.color(iconColor, tone === 'sage' ? 'success' : tone === 'purple' ? 'violet' : tone === 'blue' ? 'info' : 'accent')} /></View>
      <View style={styles.chapterCopy}>
        <Text style={[styles.chapterEyebrow, eyebrowToneStyle]}>{eyebrow}</Text>
        <Text style={styles.chapterTitle}>{title}</Text>
        <Text style={styles.chapterSubtitle}>{subtitle}</Text>
      </View>
      <View style={styles.chapterRule} />
    </View>
  );
}

export function DashboardLoadingState() {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.dashboardExperience);
  const styles = appearance.styles;
  return (
    <View style={styles.loadingWrap} accessibilityRole="progressbar" accessibilityLabel="Loading dashboard">
      <LinearGradient colors={['#0A2344', '#173E74']} style={styles.loadingHero}>
        <View style={styles.loadingBrandLine} />
        <View style={styles.loadingTitleLine} />
        <View style={styles.loadingSubtitleLine} />
        <View style={styles.loadingPulseWrap}>
          <ActivityIndicator color="#FFFFFF" />
          <Text style={styles.loadingText}>Preparing live operations</Text>
        </View>
      </LinearGradient>
      <View style={styles.loadingCardRow}>
        <View style={styles.loadingCard}><View style={styles.loadingCardLineWide} /><View style={styles.loadingCardLine} /></View>
        <View style={styles.loadingCard}><View style={styles.loadingCardLineWide} /><View style={styles.loadingCardLine} /></View>
      </View>
      <View style={[styles.loadingCard, styles.loadingCardLarge]}><View style={styles.loadingCardLineWide} /><View style={styles.loadingCardLine} /><View style={styles.loadingCardLineShort} /></View>
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  hero: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 30,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    ...shadow.soft,
  },
  heroCompact: { paddingHorizontal: 15 },
  heroPortal: { borderRadius: 24, padding: 22, marginBottom: 20 },
  heroOrbLarge: { position: 'absolute', width: 240, height: 240, borderRadius: 120, right: -126, top: -132, backgroundColor: 'rgba(255,111,97,0.16)' },
  heroOrbSmall: { position: 'absolute', width: 150, height: 150, borderRadius: 75, left: -92, bottom: -106, backgroundColor: 'rgba(102,81,199,0.16)' },
  heroHalo: { position: 'absolute', width: 260, height: 260, borderRadius: 130, right: -34, top: 32, borderWidth: 1, borderColor: 'rgba(169,216,255,0.09)' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroIdentityRail: { minWidth: 0, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroBackButton: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  brandPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  brandMark: { width: 24, height: 24, borderRadius: 9, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' },
  brandText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
  topActions: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  rolePill: { flexShrink: 1, maxWidth: 150, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.11)' },
  roleText: { flexShrink: 1, color: '#E3ECF8', fontSize: 12, lineHeight: 16, fontWeight: '900' },
  refreshButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center' },
  refreshButtonDisabled: { backgroundColor: 'rgba(255,255,255,0.14)' },
  heroContentRow: { minHeight: 144, flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  heroContentRowCompact: { minHeight: 138 },
  heroContentRowPortal: { minHeight: 166 },
  heroCopy: { flex: 1, minWidth: 0, paddingRight: 4 },
  kicker: { color: '#FFB1A7', fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 1.05 },
  title: { color: '#FFFFFF', fontSize: 34, lineHeight: 39, fontWeight: '900', letterSpacing: -1.1, marginTop: 3 },
  titleCompact: { fontSize: 30, lineHeight: 35, letterSpacing: -0.9 },
  titlePortal: { fontSize: 38, lineHeight: 43 },
  subtitle: { color: 'rgba(255,255,255,0.82)', fontSize: 13.5, lineHeight: 19, fontWeight: '700', marginTop: 4, maxWidth: 270 },
  subtitleCompact: { fontSize: 12.5, lineHeight: 17, maxWidth: 170 },
  shiftIdentity: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)' },
  shiftIdentityIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  shiftDay: { backgroundColor: 'rgba(245,166,35,0.18)' },
  shiftNight: { backgroundColor: 'rgba(102,81,199,0.22)' },
  shiftIdentityText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  shiftIdentityMeta: { color: 'rgba(255,255,255,0.72)', fontSize: 12, lineHeight: 16, fontWeight: '800', marginTop: 1 },
  visual: { width: 140, height: 136, marginLeft: 4, marginRight: -2, position: 'relative' },
  visualCompact: { width: 118, height: 130, marginLeft: -2, marginRight: -6, transform: [{ scale: 0.90 }] },
  visualPortal: { width: 180, height: 154, marginRight: 8, transform: [{ scale: 1 }] },
  orbitOuter: { position: 'absolute', width: 116, height: 116, borderRadius: 58, right: 4, top: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  orbitInner: { position: 'absolute', width: 82, height: 82, borderRadius: 41, right: 21, top: 25, borderWidth: 1, borderColor: 'rgba(255,156,143,0.24)' },
  connectorHorizontal: { position: 'absolute', width: 94, height: 1, right: 12, top: 66, backgroundColor: 'rgba(255,255,255,0.10)', transform: [{ rotate: '-18deg' }] },
  connectorVertical: { position: 'absolute', width: 1, height: 88, right: 61, top: 22, backgroundColor: 'rgba(255,255,255,0.09)', transform: [{ rotate: '22deg' }] },
  groupCard: { position: 'absolute', width: 46, minHeight: 48, borderRadius: 14, backgroundColor: '#FFF9F2', borderWidth: 0, padding: 6, shadowOpacity: 0, elevation: 0 },
  ccCard: { left: 0, top: 18, backgroundColor: '#FFF3EF', transform: [{ rotate: '-4deg' }] },
  gcCard: { right: 0, top: 4, backgroundColor: '#EDF7FE', transform: [{ rotate: '4deg' }] },
  erCard: { right: 0, bottom: 3, backgroundColor: '#F3F0FF', transform: [{ rotate: '-3deg' }] },
  miniIcon: { width: 20, height: 20, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  miniIconCc: { backgroundColor: '#FFE1DA' },
  miniIconGc: { backgroundColor: '#DDEFFF' },
  miniIconEr: { backgroundColor: '#EAE5FF' },
  groupCardValue: { color: colors.text, fontSize: 15.5, lineHeight: 18, fontWeight: '900', marginTop: 3 },
  groupCardLabel: { color: '#5F6B7C', fontSize: 10.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.4 },
  centerNode: { position: 'absolute', width: 70, height: 70, borderRadius: 25, right: 35, top: 35, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,27,53,0.94)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', shadowOpacity: 0, elevation: 0 },
  centerPulse: { position: 'absolute', top: -11, width: 30, height: 30, borderRadius: 11, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#173E74' },
  centerValue: { color: '#FFFFFF', fontSize: 23, lineHeight: 26, fontWeight: '900', marginTop: 8 },
  centerLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 10.5, lineHeight: 13, fontWeight: '900', letterSpacing: 0.45 },
  statusNode: { position: 'absolute', width: 19, height: 19, borderRadius: 10, right: 12, top: 18, backgroundColor: 'rgba(255,255,255,0.13)', alignItems: 'center', justifyContent: 'center' },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#65D49B' },
  sparkOne: { position: 'absolute', width: 6, height: 6, borderRadius: 3, right: 4, top: 60, backgroundColor: '#A9D8FF' },
  sparkTwo: { position: 'absolute', width: 5, height: 5, borderRadius: 3, left: 24, bottom: 8, backgroundColor: '#FF9C8F' },
  signalRail: { flexDirection: 'row', alignItems: 'stretch', borderRadius: 18, padding: 5, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  signalRailPortal: { maxWidth: 720 },
  signalItem: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: 6 },
  signalDivider: { width: 1, marginVertical: 7, backgroundColor: 'rgba(255,255,255,0.10)' },
  signalIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  signalIconSage: { backgroundColor: 'rgba(60,155,115,0.18)' },
  signalIconCoral: { backgroundColor: 'rgba(255,111,97,0.18)' },
  signalIconBlue: { backgroundColor: 'rgba(37,99,235,0.18)' },
  signalCopy: { flex: 1, minWidth: 0 },
  signalLabel: { color: 'rgba(255,255,255,0.68)', fontSize: 11.5, lineHeight: 15, fontWeight: '800' },
  signalValue: { color: '#FFFFFF', fontSize: 15, lineHeight: 18, fontWeight: '900', marginTop: 1 },
  signalValueCompact: { fontSize: 12.5, lineHeight: 16 },
  signalSecondary: { color: 'rgba(255,255,255,0.68)', fontSize: 10.5, lineHeight: 14, fontWeight: '800', marginTop: 1 },

  chapter: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5, marginBottom: 6, paddingHorizontal: 2 },
  chapterIcon: { width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  chapterIconCoral: { backgroundColor: '#FFF0EC', borderColor: '#F7D2CB' },
  chapterIconSage: { backgroundColor: '#EEF8F2', borderColor: '#CFE8D9' },
  chapterIconPurple: { backgroundColor: '#F3F0FF', borderColor: '#DED8FA' },
  chapterIconBlue: { backgroundColor: '#EDF7FE', borderColor: '#CFE9F7' },
  chapterCopy: { minWidth: 0, flexShrink: 1 },
  chapterEyebrow: { fontSize: 10.5, lineHeight: 14, fontWeight: '900', letterSpacing: 0.9 },
  chapterEyebrowCoral: { color: '#B9443A' },
  chapterEyebrowSage: { color: '#2B7655' },
  chapterEyebrowPurple: { color: colors.purple },
  chapterEyebrowBlue: { color: colors.blue },
  chapterTitle: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '900', letterSpacing: -0.3, marginTop: 1 },
  chapterSubtitle: { color: '#5F6B7C', fontSize: 12.5, lineHeight: 17, fontWeight: '700', marginTop: 1 },
  chapterRule: { flex: 1, height: 1, minWidth: 18, marginLeft: 4, backgroundColor: 'rgba(16,33,61,0.08)' },

  loadingWrap: { paddingTop: 8 },
  loadingHero: { minHeight: 190, borderRadius: 28, padding: 18, overflow: 'hidden' },
  loadingBrandLine: { width: 76, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.12)' },
  loadingTitleLine: { width: '48%', height: 30, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.16)', marginTop: 26 },
  loadingSubtitleLine: { width: '68%', height: 13, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.10)', marginTop: 10 },
  loadingPulseWrap: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 26 },
  loadingText: { color: 'rgba(255,255,255,0.78)', fontSize: 13, fontWeight: '800' },
  loadingCardRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  loadingCard: { flex: 1, minHeight: 92, borderRadius: 20, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#FFFFFF', padding: 14 },
  loadingCardLarge: { minHeight: 126, marginTop: 10 },
  loadingCardLineWide: { width: '58%', height: 13, borderRadius: 7, backgroundColor: colors.cream2 },
  loadingCardLine: { width: '80%', height: 11, borderRadius: 6, backgroundColor: '#F0F2F5', marginTop: 12 },
  loadingCardLineShort: { width: '42%', height: 11, borderRadius: 6, backgroundColor: '#F0F2F5', marginTop: 10 },
});
