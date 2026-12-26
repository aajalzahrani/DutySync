import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '../icons/DutySyncIonicons';
import { colors, shadow } from '../theme';
import { loadTimeBalanceHomeSummary } from './timeBalanceService';
import { useAppSession } from '../session/AppSessionContext';
import type { TimeBalanceHomeSummary } from './timeBalanceTypes';

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

function hours(minutes?: number) {
  const value = Number(minutes || 0) / 60;
  if (!Number.isFinite(value)) return '0h';
  const rounded = Number(value.toFixed(2));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}h`;
}

function balanceCopy(summary: TimeBalanceHomeSummary) {
  const available = Number(summary.account?.availableMinutes || 0);
  if (available > 0) return { value: hours(available), tone: 'positive' as const };
  if (available < 0) return { value: hours(Math.abs(available)), tone: 'negative' as const };
  return { value: '0h', tone: 'neutral' as const };
}

function OpportunityMiniGraphic() {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalanceEntry);
  const s = appearance.styles;
  return (
    <View pointerEvents="none" style={s.graphic}>
      <View style={[s.graphicStrip, s.graphicStripA]}><View style={s.dotLavender} /><View style={s.lineA} /></View>
      <View style={[s.graphicStrip, s.graphicStripB]}><View style={s.dotSage} /><View style={s.lineB} /></View>
      <View style={[s.graphicStrip, s.graphicStripC]}><View style={s.dotBlue} /><View style={s.lineC} /></View>
      <View style={s.graphicClock}><Ionicons name="time-outline" size={18} color={colors.white} /></View>
    </View>
  );
}

export default function TimeBalanceEntryCard({
  variant,
  onPress,
  disabled = false,
}: {
  variant: 'home' | 'profile';
  onPress: () => void;
  disabled?: boolean;
}) {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.timeBalanceEntry);
  const s = appearance.styles;
  const session = useAppSession();
  const directManagerEntry = !session.isViewAsActive
    && (session.canonicalRole === 'owner' || session.canonicalRole === 'operation');
  const needsSmartSummary = variant === 'home' && !directManagerEntry;
  const [summary, setSummary] = useState<TimeBalanceHomeSummary | null>(null);
  const [loading, setLoading] = useState(needsSmartSummary);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!needsSmartSummary) return;
    setLoading(true);
    setError('');
    try {
      setSummary(await loadTimeBalanceHomeSummary());
    } catch (e: any) {
      setError(String(e?.message || 'Time Balance is temporarily unavailable.'));
    } finally {
      setLoading(false);
    }
  }, [needsSmartSummary]);

  useEffect(() => {
    if (!needsSmartSummary) {
      setLoading(false);
      setError('');
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const next = await loadTimeBalanceHomeSummary();
        if (alive) setSummary(next);
      } catch (e: any) {
        if (alive) setError(String(e?.message || 'Time Balance is temporarily unavailable.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [needsSmartSummary]);

  const previewCanManage = summary?.management?.canManage === true || summary?.management?.allowed === true;
  const managerEntry = directManagerEntry || (session.isViewAsActive && previewCanManage);

  const hidden = useMemo(() => {
    if (variant === 'profile' || managerEntry || loading || error) return false;
    if (!summary?.eligible) return true;
    const available = Number(summary.account?.availableMinutes || 0);
    return available === 0
      && Number(summary.opportunityCount || 0) === 0
      && Number(summary.pendingTimeBackCount || 0) === 0
      && Number(summary.approvedTimeBackCount || 0) === 0
      && Number(summary.account?.reservedMinutes || 0) === 0;
  }, [error, loading, managerEntry, summary, variant]);

  if (summary?.excludedReason === 'orientee' || hidden) return null;

  if (variant === 'profile') {
    return (
      <TouchableOpacity
        activeOpacity={0.88}
        disabled={disabled}
        onPress={onPress}
        hitSlop={HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel="Open Time Balance"
        accessibilityHint="Shows coverage, Time Back and balance activity"
        style={[s.profileCard, disabled && s.disabled]}
      >
        <LinearGradient
          colors={['#071C38', '#0B2347', '#102F59']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFillObject}
        />
        <View pointerEvents="none" style={s.profileOrbA} />
        <View pointerEvents="none" style={s.profileOrbB} />
        <OpportunityMiniGraphic />
        <View style={s.profileCopy}>
          <View style={s.kickerRow}>
            <View style={s.kickerIcon}><Ionicons name="hourglass-outline" size={15} color="#C8DBF2" /></View>
            <Text style={s.profileKicker}>TIME · COVERAGE · CREDIT</Text>
          </View>
          <Text style={s.profileTitle}>Time Balance</Text>
          <Text style={s.profileSubtitle} numberOfLines={2}>
            {managerEntry
              ? 'Coverage management, Time Back and balance activity'
              : 'Coverage, Time Back and balance activity'}
          </Text>
          <View style={s.openRow}>
            <Text style={s.openText}>{managerEntry ? 'Open management workspace' : 'Open workspace'}</Text>
            <Ionicons name="arrow-forward" size={16} color="#DCEBFF" />
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  const balance = summary ? balanceCopy(summary) : null;
  const opportunityCount = Number(summary?.opportunityCount || 0);
  const pending = Number(summary?.pendingTimeBackCount || 0);
  const scheduled = Math.max(Number(summary?.account?.reservedMinutes || 0), 0);
  const title = managerEntry
    ? 'Coverage & Time Balance'
    : loading
      ? 'Checking your balance…'
      : error
        ? 'Time Balance unavailable'
        : opportunityCount > 0
          ? `${opportunityCount} coverage opportunit${opportunityCount === 1 ? 'y' : 'ies'} available`
          : pending > 0
            ? `${pending} Time Back request${pending === 1 ? '' : 's'} pending`
            : balance?.tone === 'negative'
              ? `${balance.value} to make up`
              : `${balance?.value || '0h'} available`;
  const subtitle = managerEntry
    ? 'Open management workspace'
    : error
      ? 'Tap to retry your Time Balance summary'
      : summary?.canRequestTimeBack
        ? 'Time Back request is available'
        : scheduled
          ? `${hours(scheduled)} currently reserved`
          : 'Coverage, Time Back and balance activity';

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      disabled={disabled || loading}
      onPress={error ? () => void load() : onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="button"
      accessibilityLabel={error ? 'Retry Time Balance summary' : 'Open Time Balance'}
      accessibilityHint={error ? 'Retries your Time Balance summary' : 'Opens coverage, Time Back and balance activity'}
      style={[s.homeCard, (disabled || loading) && s.disabled]}
    >
      <View style={s.homeIconWrap}>
        <View style={s.homeIcon}>{loading ? <ActivityIndicator size="small" color={appearance.color(colors.coral, 'accent')} /> : <Ionicons name={error ? 'refresh-outline' : 'time-outline'} size={22} color={appearance.color(colors.coral, 'accent')} />}</View>
        <View style={s.homeAccentDot} />
      </View>
      <View style={s.homeCopy}>
        <Text style={s.homeKicker}>TIME BALANCE</Text>
        <Text style={s.homeTitle}>{title}</Text>
        <Text style={s.homeSubtitle} numberOfLines={1}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={appearance.color(colors.navy, 'text')} />
    </TouchableOpacity>
  );
}

const baseReviewedStyles = StyleSheet.create({
  disabled: { opacity: 0.5 },
  profileCard: {
    minHeight: 164,
    borderRadius: 28,
    overflow: 'hidden',
    marginTop: 14,
    marginBottom: 19,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
    ...shadow.soft,
  },
  profileOrbA: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -105, top: -102, backgroundColor: 'rgba(244,116,99,0.13)' },
  profileOrbB: { position: 'absolute', width: 140, height: 140, borderRadius: 70, left: -75, bottom: -88, backgroundColor: 'rgba(107,94,207,0.12)' },
  profileCopy: { width: '68%', zIndex: 2 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  kickerIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  profileKicker: { color: '#BFD8F6', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.8 },
  profileTitle: { color: colors.white, fontSize: 25, lineHeight: 30, fontWeight: '900', marginTop: 8 },
  profileSubtitle: { color: '#D6E5F5', fontSize: 13.5, lineHeight: 19, fontWeight: '600', marginTop: 4 },
  openRow: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  openText: { color: '#EAF3FF', fontSize: 13, fontWeight: '800' },
  graphic: { position: 'absolute', right: 14, top: 20, width: 118, height: 116 },
  graphicStrip: { position: 'absolute', right: 0, height: 27, borderRadius: 10, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderWidth: 1 },
  graphicStripA: { top: 0, width: 91, backgroundColor: '#EEEAFE', borderColor: '#D8D1FA' },
  graphicStripB: { top: 34, width: 108, backgroundColor: '#E8F6EE', borderColor: '#CAE6D5' },
  graphicStripC: { top: 68, width: 78, backgroundColor: '#E7F6FD', borderColor: '#C8E6F4' },
  dotLavender: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#7663CF' },
  dotSage: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#5BA87E' },
  dotBlue: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#5B91C7' },
  lineA: { width: 48, height: 5, borderRadius: 3, marginLeft: 6, backgroundColor: 'rgba(11,35,71,0.14)' },
  lineB: { width: 58, height: 5, borderRadius: 3, marginLeft: 6, backgroundColor: 'rgba(11,35,71,0.14)' },
  lineC: { width: 36, height: 5, borderRadius: 3, marginLeft: 6, backgroundColor: 'rgba(11,35,71,0.14)' },
  graphicClock: { position: 'absolute', right: 7, bottom: 0, width: 40, height: 40, borderRadius: 14, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#163453' },
  homeCard: {
    minHeight: 88,
    borderRadius: 22,
    marginTop: 12,
    marginBottom: 12,
    paddingHorizontal: 15,
    paddingVertical: 14,
    backgroundColor: '#FFFDF9',
    borderWidth: 1,
    borderColor: '#E8DED7',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...shadow.soft,
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  homeIconWrap: { position: 'relative' },
  homeIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: '#FFF0EB', alignItems: 'center', justifyContent: 'center' },
  homeAccentDot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: '#2B7655', right: -2, bottom: -2, borderWidth: 2, borderColor: '#FFFDF9' },
  homeCopy: { flex: 1, minWidth: 0 },
  homeKicker: { color: colors.coral, fontSize: 9.5, lineHeight: 12, fontWeight: '900', letterSpacing: 0.8 },
  homeTitle: { color: colors.navy, fontSize: 16, lineHeight: 20, fontWeight: '900', marginTop: 2 },
  homeSubtitle: { color: '#68768A', fontSize: 12.5, lineHeight: 18, fontWeight: '600', marginTop: 3 },
});
