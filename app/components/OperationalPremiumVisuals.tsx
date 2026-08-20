import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { APP_HOME_FALLBACK, goBackOrFallback } from '../navigation/navigationBackPolicy';

const TAP_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;
type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

export function EquipmentHero({ navigation, mode, setMode }: { navigation: any; mode: string; setMode: (mode: any) => void }) {
  const menu = mode === 'menu';
  const goBack = () => (menu ? goBackOrFallback(navigation, APP_HOME_FALLBACK) : setMode('menu'));
  return (
    <LinearGradient colors={[colors.navy, '#0A2A52']} style={[s.hero, !menu && s.heroCompact]}>
      <View style={s.heroTop}>
        <TouchableOpacity
          style={s.heroBack}
          onPress={goBack}
          activeOpacity={0.82}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={menu ? 'Go back' : 'Back to equipment tools'}
        >
          <Ionicons name="arrow-back" size={21} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroHeading}>
          <Text style={s.heroKicker}>DEVICE FLOW</Text>
          <Text style={s.heroTitle}>{menu ? 'Respiratory Equipment' : equipmentModeTitle(mode)}</Text>
          <Text style={s.heroSubtitle}>{menu ? 'Scan, locate and keep devices ready.' : equipmentModeSubtitle(mode)}</Text>
        </View>
        <View style={s.heroStatus}>
          <Ionicons name="scan-outline" size={18} color="#fff" />
          <Text style={s.heroStatusText}>Scan ready</Text>
        </View>
      </View>

      {menu ? (
        <View style={s.equipmentVisual} pointerEvents="none">
          <View style={s.equipmentRadarOuter}>
            <View style={s.equipmentRadarMid}>
              <View style={s.equipmentRadarCore}>
                <Ionicons name="medical-outline" size={24} color="#fff" />
              </View>
            </View>
          </View>
          <View style={s.equipmentPulseLine}>
            <View style={[s.equipmentPulseNode, { left: '10%' }]} />
            <View style={[s.equipmentPulseNode, s.equipmentPulseNodeCoral, { left: '47%' }]} />
            <View style={[s.equipmentPulseNode, s.equipmentPulseNodeSage, { left: '84%' }]} />
          </View>
          <View style={s.equipmentVisualCopy}>
            <Text style={s.equipmentVisualKicker}>SCAN / VERIFY / LOCATE</Text>
            <Text style={s.equipmentVisualTitle}>One device, one clear status.</Text>
            <Text style={s.equipmentVisualSub}>Fast lookup, readable readiness, and safe location updates.</Text>
          </View>
        </View>
      ) : null}
    </LinearGradient>
  );
}

export function EquipmentMenuCard({ icon, title, subtitle, tone, onPress, loading }: {
  icon: IoniconName;
  title: string;
  subtitle: string;
  tone: 'coral' | 'blue' | 'sage' | 'purple';
  onPress: () => void;
  loading?: boolean;
}) {
  const palette = equipmentTone(tone);
  return (
    <TouchableOpacity
      style={[s.menuCard, { backgroundColor: palette.bg, borderColor: palette.border }]}
      onPress={onPress}
      activeOpacity={0.84}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
    >
      <View style={s.menuCardTop}>
        <View style={[s.menuIcon, { backgroundColor: palette.iconBg }]}>
          <Ionicons name={icon} size={22} color={palette.fg} />
        </View>
        <Ionicons name="arrow-forward" size={17} color={palette.fg} />
      </View>
      <View style={s.menuMiniGraphic} pointerEvents="none">
        <View style={[s.menuMiniBar, { width: '62%', backgroundColor: palette.graphic }]} />
        <View style={[s.menuMiniBar, { width: '42%', backgroundColor: palette.graphicSoft }]} />
        <View style={[s.menuMiniDot, { backgroundColor: palette.fg }]} />
      </View>
      <Text style={s.menuTitle}>{title}</Text>
      <Text style={s.menuSubtitle}>{subtitle}</Text>
      {loading ? <View style={s.menuLoading}><View style={[s.menuLoadingDot, { backgroundColor: palette.fg }]} /><Text style={[s.menuLoadingText, { color: palette.fg }]}>Loading</Text></View> : null}
    </TouchableOpacity>
  );
}

export function LoadStatsHero({
  navigation,
  groupLabel,
  dateLabel,
  shiftLabel,
  contextLabel,
  readyCount,
  totalCount,
  loading,
  error,
}: {
  navigation: any;
  groupLabel: string;
  dateLabel: string;
  shiftLabel: string;
  contextLabel?: string;
  readyCount: number;
  totalCount: number;
  loading?: boolean;
  error?: boolean;
}) {
  const progress = totalCount > 0 ? Math.max(0, Math.min(1, readyCount / totalCount)) : 0;
  const progressWidth = `${Math.max(8, progress * 100)}%` as `${number}%`;
  const markerLeft = `${Math.max(4, Math.min(94, progress * 100))}%` as `${number}%`;
  const readyLabel = loading ? 'Loading' : error ? 'Needs retry' : `${readyCount}/${totalCount} ready`;
  return (
    <LinearGradient colors={[colors.navy, '#0A2A52']} style={s.loadHero}>
      <View style={s.heroTop}>
        <TouchableOpacity
          style={s.heroBack}
          onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
          activeOpacity={0.82}
          hitSlop={TAP_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={21} color="#fff" />
        </TouchableOpacity>
        <View style={s.heroHeading}>
          <Text style={s.heroKicker}>WORKING HOURS PULSE</Text>
          <Text style={s.heroTitle}>Load Stats</Text>
          <Text style={s.heroSubtitle}>{contextLabel || `${groupLabel} shift working hours`}</Text>
        </View>
        <View style={[s.heroStatus, error && s.heroStatusAlert]}>
          <Ionicons name={error ? 'alert-circle-outline' : 'pulse-outline'} size={18} color="#fff" />
          <Text style={s.heroStatusText}>{readyLabel}</Text>
        </View>
      </View>

      <View style={s.loadHeroBody}>
        <View style={s.loadContextCard}>
          <Text style={s.loadContextKicker}>{groupLabel}</Text>
          <Text style={s.loadContextTitle}>{shiftLabel}</Text>
          <Text style={s.loadContextMeta}>{dateLabel}</Text>
        </View>
        <View style={s.loadPulseGraphic} pointerEvents="none">
          <View style={s.loadPulseRail}>
            <View style={[s.loadPulseFill, { width: progressWidth }]} />
            <View style={[s.loadPulseMarker, { left: markerLeft }]} />
          </View>
          <View style={s.loadPulseBars}>
            {[0.34, 0.58, 0.82, 0.48, 0.72, 0.4, 0.64].map((height, index) => (
              <View key={index} style={[s.loadPulseBar, { height: 10 + (height * 26), opacity: 0.46 + (index * 0.06) }]} />
            ))}
          </View>
          <Text style={s.loadPulseCaption}>Selection progress updates from the form below.</Text>
        </View>
      </View>
    </LinearGradient>
  );
}

export function LoadSignalTile({ label, value, icon, tone }: { label: string; value: string | number; icon: IoniconName; tone: 'navy' | 'sage' | 'coral' | 'blue' | 'purple' }) {
  const palette = signalTone(tone);
  return (
    <View style={[s.signalTile, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <View style={[s.signalIcon, { backgroundColor: palette.iconBg }]}><Ionicons name={icon} size={17} color={palette.fg} /></View>
      <Text style={[s.signalValue, { color: palette.fg }]} numberOfLines={1}>{value}</Text>
      <Text style={s.signalLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function equipmentModeTitle(mode: string) {
  if (mode === 'update') return 'Update Device';
  if (mode === 'search') return 'Search Device';
  if (mode === 'report') return 'Current Report';
  if (mode === 'readiness') return 'Equipment Readiness';
  return 'Respiratory Equipment';
}

function equipmentModeSubtitle(mode: string) {
  if (mode === 'update') return 'Verify identity, status and location.';
  if (mode === 'search') return 'Find a device without losing context.';
  if (mode === 'report') return 'Review the current equipment picture.';
  if (mode === 'readiness') return 'See device readiness by type and state.';
  return 'Scan, locate and keep devices ready.';
}

function equipmentTone(tone: 'coral' | 'blue' | 'sage' | 'purple') {
  if (tone === 'coral') return { bg: '#FFF1EC', border: 'rgba(244,116,99,0.18)', fg: colors.coral, iconBg: '#FFE0D8', graphic: 'rgba(244,116,99,0.34)', graphicSoft: 'rgba(244,116,99,0.16)' };
  if (tone === 'sage') return { bg: '#EFF9F3', border: 'rgba(43,118,85,0.16)', fg: colors.sage, iconBg: '#DDF1E5', graphic: 'rgba(43,118,85,0.28)', graphicSoft: 'rgba(43,118,85,0.13)' };
  if (tone === 'purple') return { bg: '#F5F1FE', border: 'rgba(102,81,199,0.16)', fg: colors.purple, iconBg: '#E7E0FB', graphic: 'rgba(102,81,199,0.26)', graphicSoft: 'rgba(102,81,199,0.12)' };
  return { bg: '#EDF7FC', border: 'rgba(26,86,219,0.14)', fg: colors.blue, iconBg: '#DCEFF8', graphic: 'rgba(26,86,219,0.25)', graphicSoft: 'rgba(26,86,219,0.12)' };
}

function signalTone(tone: 'navy' | 'sage' | 'coral' | 'blue' | 'purple') {
  if (tone === 'sage') return { bg: colors.sageSoft, border: 'rgba(43,118,85,0.16)', fg: colors.sage, iconBg: '#D8EFE1' };
  if (tone === 'coral') return { bg: colors.coralSoft, border: 'rgba(244,116,99,0.18)', fg: colors.coral, iconBg: '#FFDAD2' };
  if (tone === 'blue') return { bg: colors.blueSoft, border: 'rgba(26,86,219,0.14)', fg: colors.blue, iconBg: '#D9EDF7' };
  if (tone === 'purple') return { bg: colors.purpleSoft, border: 'rgba(102,81,199,0.16)', fg: colors.purple, iconBg: '#E3DDF9' };
  return { bg: '#EEF2F8', border: 'rgba(7,28,56,0.12)', fg: colors.navy, iconBg: '#DEE7F1' };
}

const s = StyleSheet.create({
  hero: { borderRadius: 28, padding: 16, marginBottom: 14, overflow: 'hidden', ...shadow.soft },
  heroCompact: { paddingBottom: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  heroBack: { width: 44, height: 44, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' },
  heroHeading: { flex: 1, minWidth: 0 },
  heroKicker: { color: '#FFD8CC', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.9 },
  heroTitle: { color: '#fff', fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 2 },
  heroSubtitle: { color: 'rgba(255,255,255,0.68)', fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 3 },
  heroStatus: { minHeight: 38, maxWidth: 122, borderRadius: 14, paddingHorizontal: 10, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(60,155,115,0.22)', borderWidth: 1, borderColor: 'rgba(120,220,169,0.16)' },
  heroStatusAlert: { backgroundColor: 'rgba(244,116,99,0.20)', borderColor: 'rgba(255,180,166,0.16)' },
  heroStatusText: { flexShrink: 1, color: '#fff', fontSize: 10.5, fontWeight: '900', textAlign: 'center' },
  equipmentVisual: { minHeight: 122, marginTop: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', overflow: 'hidden', padding: 14, justifyContent: 'center' },
  equipmentRadarOuter: { position: 'absolute', right: 18, top: 14, width: 92, height: 92, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(191,226,255,0.24)', alignItems: 'center', justifyContent: 'center' },
  equipmentRadarMid: { width: 66, height: 66, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(191,226,255,0.30)', alignItems: 'center', justifyContent: 'center' },
  equipmentRadarCore: { width: 42, height: 42, borderRadius: 15, backgroundColor: 'rgba(244,116,99,0.88)', alignItems: 'center', justifyContent: 'center' },
  equipmentPulseLine: { position: 'absolute', left: 18, right: 20, bottom: 18, height: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  equipmentPulseNode: { position: 'absolute', top: -4, width: 10, height: 10, borderRadius: 999, backgroundColor: '#BFDFFF', borderWidth: 2, borderColor: colors.navy },
  equipmentPulseNodeCoral: { backgroundColor: '#FF8A78' },
  equipmentPulseNodeSage: { backgroundColor: '#79C9A5' },
  equipmentVisualCopy: { maxWidth: '66%', paddingBottom: 22 },
  equipmentVisualKicker: { color: '#BFDFFF', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.7 },
  equipmentVisualTitle: { color: '#fff', fontSize: 17, lineHeight: 21, fontWeight: '900', marginTop: 5 },
  equipmentVisualSub: { color: 'rgba(255,255,255,0.62)', fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 4 },
  menuCard: { minHeight: 164, borderRadius: 22, borderWidth: 1, padding: 14, overflow: 'hidden' },
  menuCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  menuIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  menuMiniGraphic: { height: 30, marginTop: 12, justifyContent: 'center', gap: 5 },
  menuMiniBar: { height: 5, borderRadius: 999 },
  menuMiniDot: { position: 'absolute', right: 4, top: 8, width: 10, height: 10, borderRadius: 999 },
  menuTitle: { color: colors.text, fontSize: 16, lineHeight: 20, fontWeight: '900', marginTop: 4 },
  menuSubtitle: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '800', marginTop: 5 },
  menuLoading: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  menuLoadingDot: { width: 7, height: 7, borderRadius: 999 },
  menuLoadingText: { fontSize: 10.5, fontWeight: '900' },
  loadHero: { borderRadius: 28, padding: 16, marginBottom: 12, overflow: 'hidden', ...shadow.soft },
  loadHeroBody: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 14 },
  loadContextCard: { width: 116, borderRadius: 20, padding: 12, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', justifyContent: 'center' },
  loadContextKicker: { color: '#FFD8CC', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.7 },
  loadContextTitle: { color: '#fff', fontSize: 17, fontWeight: '900', marginTop: 4 },
  loadContextMeta: { color: 'rgba(255,255,255,0.64)', fontSize: 10.5, lineHeight: 15, fontWeight: '800', marginTop: 4 },
  loadPulseGraphic: { flex: 1, minWidth: 0, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', padding: 12, justifyContent: 'space-between' },
  loadPulseRail: { height: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'visible' },
  loadPulseFill: { height: 7, borderRadius: 999, backgroundColor: '#FF8A78' },
  loadPulseMarker: { position: 'absolute', top: -4, width: 15, height: 15, borderRadius: 999, marginLeft: -7, backgroundColor: '#fff', borderWidth: 4, borderColor: '#FF8A78' },
  loadPulseBars: { height: 42, flexDirection: 'row', alignItems: 'flex-end', gap: 5, marginTop: 10 },
  loadPulseBar: { flex: 1, borderRadius: 5, backgroundColor: '#BFDFFF' },
  loadPulseCaption: { color: 'rgba(255,255,255,0.58)', fontSize: 9.5, lineHeight: 13, fontWeight: '800', marginTop: 7 },
  signalTile: { minHeight: 100, borderRadius: 20, borderWidth: 1, padding: 12 },
  signalIcon: { width: 34, height: 34, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  signalValue: { fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 8 },
  signalLabel: { color: colors.mutedText, fontSize: 11, lineHeight: 15, fontWeight: '900', marginTop: 2 },
});
