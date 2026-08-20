import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { EmptyBox, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  PersonnelFileItem,
  PersonnelFileRecord,
  loadPersonnelFileForUser,
  normalizePersonnelStatus,
  personnelStatusLabel,
} from './personnelFileService';
import AdaptiveGrid from './components/AdaptiveGrid';

type FilterKey = 'all' | 'action' | 'expired' | 'expiring' | 'active' | 'booked';
type MetricTone = 'ok' | 'warn' | 'bad' | 'missing' | 'info';

const TAP_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

export default function PersonnelFileScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const [record, setRecord] = useState<PersonnelFileRecord | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('all');

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        setLoading(true);
        const result = await loadPersonnelFileForUser(user);
        if (!mounted) return;
        setEnabled(result.settings.enabled || result.settings.employeeHomeCardEnabled);
        setRecord(result.file);
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    const unsub = navigation?.addListener?.('focus', load);
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [navigation, user?.employeeId, user?.id]);

  const items = useMemo(() => {
    const source = Array.isArray(record?.items) ? record.items : [];
    return source.filter((item) => matchesFilter(item, filter));
  }, [record?.items, filter]);

  const summary = record?.summary || {};
  const hasAction = Number(summary.expired || 0) > 0 || Number(summary.missingRequired || 0) > 0 || Number(summary.actionNeeded || 0) > 0;
  const attentionLabel = buildAttentionLabel(summary);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        {loading ? (
          <>
            <PersonnelHero navigation={navigation} state="loading" />
            <View style={s.loader}><ActivityIndicator color={colors.coral} /><Text style={s.loaderText}>Updating your personnel file…</Text></View>
          </>
        ) : !enabled ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="Personnel File unavailable" subtitle="This feature is currently disabled." />
          </>
        ) : !record ? (
          <>
            <PersonnelHero navigation={navigation} state="neutral" />
            <EmptyBox title="No personnel file found" subtitle="Your personnel file will appear here after the next sync." />
          </>
        ) : (
          <>
            <PersonnelHero
              navigation={navigation}
              state={hasAction ? 'action' : 'healthy'}
              syncedAt={record.lastSyncedAt || record.updatedAt || record.sourceUpdatedAt}
            />

            <AdaptiveGrid minItemWidth={100} maxColumns={3} gap={10} testID="personnel-status-grid">
              <Metric label="Active" value={summary.active || 0} tone="ok" icon="checkmark-circle-outline" />
              <Metric label="Expiring" value={summary.nearlyExpired || 0} tone="warn" icon="time-outline" />
              <Metric label="Expired" value={summary.expired || 0} tone="bad" icon="alert-circle-outline" />
              <Metric label="Missing" value={summary.missingRequired || 0} tone="missing" icon="help-circle-outline" />
              <Metric label="Booked" value={summary.booked || 0} tone="info" icon="ticket-outline" />
            </AdaptiveGrid>

            {hasAction ? (
              <TouchableOpacity
                style={s.attentionCard}
                onPress={() => setFilter('action')}
                activeOpacity={0.84}
                accessibilityRole="button"
                accessibilityLabel={`Review priority personnel file items. ${attentionLabel}`}
              >
                <View style={s.attentionIcon}><Ionicons name="warning-outline" size={22} color={colors.coral} /></View>
                <View style={s.attentionBody}>
                  <Text style={s.attentionKicker}>PRIORITY ATTENTION</Text>
                  <Text style={s.attentionTitle}>Review items that need action</Text>
                  <Text style={s.attentionSub}>{attentionLabel}</Text>
                </View>
                <View style={s.attentionAction}>
                  <Text style={s.attentionActionText}>Review</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.coral} />
                </View>
              </TouchableOpacity>
            ) : (
              <View style={s.healthyRibbon}>
                <View style={s.healthyRibbonIcon}><Ionicons name="shield-checkmark-outline" size={21} color={colors.sage} /></View>
                <View style={s.healthyRibbonBody}>
                  <Text style={s.healthyRibbonTitle}>Compliance looks current</Text>
                  <Text style={s.healthyRibbonSub}>No expired or missing required items are flagged.</Text>
                </View>
              </View>
            )}

            <View style={s.credentialsHead}>
              <View>
                <Text style={s.credentialsKicker}>CREDENTIALS</Text>
                <Text style={s.credentialsTitle}>Your records</Text>
              </View>
              <Text style={s.credentialsCount}>{items.length}</Text>
            </View>

            <View style={s.filterRow}>
              {([
                ['all', 'All'],
                ['action', 'Action'],
                ['expired', 'Expired'],
                ['expiring', 'Expiring'],
                ['active', 'Active'],
                ['booked', 'Booked'],
              ] as Array<[FilterKey, string]>).map(([key, label]) => (
                <TouchableOpacity
                  key={key}
                  style={[s.filterChip, filter === key && s.filterChipActive]}
                  onPress={() => setFilter(key)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityState={{ selected: filter === key }}
                  accessibilityLabel={`Show ${label.toLowerCase()} personnel file items`}
                >
                  <Text style={[s.filterText, filter === key && s.filterTextActive]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {items.length ? (
              <View style={s.itemsWrap}>
                {items.map((item, index) => <CertificateRow key={`${item.certificateKey || item.certificateName || index}-${index}`} item={item} />)}
              </View>
            ) : (
              <EmptyBox title="No items" subtitle="No certificates match this filter." />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function PersonnelHero({ navigation, state, syncedAt }: { navigation: any; state: 'healthy' | 'action' | 'loading' | 'neutral'; syncedAt?: any }) {
  const hasAction = state === 'action';
  const healthy = state === 'healthy';
  const loading = state === 'loading';
  const statusIcon = hasAction ? 'warning-outline' : healthy ? 'shield-checkmark-outline' : loading ? 'sync-outline' : 'document-text-outline';
  const statusText = hasAction ? 'Action needed' : healthy ? 'Up to date' : loading ? 'Checking' : 'Not available';
  const messageKicker = hasAction ? 'ATTENTION' : healthy ? 'YOUR STATUS' : loading ? 'STATUS CHECK' : 'PERSONNEL FILE';
  const messageTitle = hasAction
    ? 'Keep your credentials ready for work.'
    : healthy
      ? 'Your compliance passport is in good shape.'
      : loading
        ? 'Updating your compliance passport.'
        : 'Your records are not available yet.';
  const messageSub = hasAction
    ? 'Expired or missing required records need review.'
    : healthy
      ? 'Important credentials remain easy to scan below.'
      : loading
        ? 'Your current records will appear here shortly.'
        : 'DutySync will show your credentials here when the file is available.';
  return (
    <LinearGradient colors={[colors.navy, '#0A2A52']} style={s.hero}>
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
          <Text style={s.heroKicker}>COMPLIANCE PASSPORT</Text>
          <Text style={s.heroTitle}>Personnel File</Text>
          <Text style={s.heroSubtitle}>{loading ? 'Checking your current records' : syncedAt ? `Last synced ${formatHumanDate(syncedAt)}` : 'Certificates and expiry status'}</Text>
        </View>
        <View style={[s.heroStatus, hasAction ? s.heroStatusAlert : healthy ? s.heroStatusHealthy : s.heroStatusNeutral]}>
          <Ionicons name={statusIcon} size={18} color="#fff" />
          <Text style={s.heroStatusText}>{statusText}</Text>
        </View>
      </View>

      <View style={s.heroBody}>
        <View style={s.heroMessage}>
          <Text style={s.heroMessageKicker}>{messageKicker}</Text>
          <Text style={s.heroMessageTitle}>{messageTitle}</Text>
          <Text style={s.heroMessageSub}>{messageSub}</Text>
        </View>
        <PassportArt state={state} />
      </View>
    </LinearGradient>
  );
}

function PassportArt({ state }: { state: 'healthy' | 'action' | 'loading' | 'neutral' }) {
  const hasAction = state === 'action';
  const healthy = state === 'healthy';
  return (
    <View style={s.passportArt} pointerEvents="none">
      <View style={s.passportGlow} />
      <View style={[s.passportSheet, s.passportSheetBack]} />
      <View style={s.passportSheet}>
        <View style={s.passportBand} />
        <View style={s.passportPhoto}><Ionicons name="person-outline" size={22} color="#667B96" /></View>
        <View style={s.passportLines}>
          <View style={[s.passportLine, { width: '82%' }]} />
          <View style={[s.passportLine, { width: '64%' }]} />
          <View style={[s.passportLine, { width: '72%' }]} />
        </View>
      </View>
      <View style={[s.passportBadge, hasAction ? s.passportBadgeAlert : healthy ? s.passportBadgeHealthy : s.passportBadgeNeutral]}>
        <Ionicons name={hasAction ? 'alert-outline' : healthy ? 'checkmark' : state === 'loading' ? 'sync-outline' : 'document-text-outline'} size={23} color="#fff" />
      </View>
    </View>
  );
}

function Metric({ label, value, tone, icon }: { label: string; value: any; tone: MetricTone; icon: any }) {
  const visual = metricVisual(tone);
  return (
    <View style={[s.metricCard, { backgroundColor: visual.surface, borderColor: visual.border }]}>
      <View style={[s.metricIcon, { backgroundColor: visual.iconSurface }]}><Ionicons name={icon} size={18} color={visual.color} /></View>
      <Text style={[s.metricValue, { color: visual.color }]}>{String(value || 0)}</Text>
      <Text style={s.metricLabel}>{label}</Text>
      <View style={[s.metricSignal, { backgroundColor: visual.color }]} />
    </View>
  );
}

function CertificateRow({ item }: { item: PersonnelFileItem }) {
  const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
  const visual = statusVisual(status);
  const title = String(item.certificateName || item.displayName || item.certificate || item.certificateKey || 'Certificate');
  const expiryAvailable = !!item.expiryDate;
  return (
    <View style={[s.itemCard, { borderColor: visual.border, backgroundColor: visual.surface }]}>
      <View style={[s.itemIcon, { backgroundColor: visual.iconSurface }]}>
        <Ionicons name={visual.icon as any} size={21} color={visual.color} />
      </View>
      <View style={s.itemBody}>
        <View style={s.itemTop}>
          <Text style={s.itemTitle} numberOfLines={2}>{title}</Text>
          <View style={[s.statusPill, { backgroundColor: visual.pillSurface }]}>
            <Ionicons name={visual.icon as any} size={13} color={visual.color} />
            <Text style={[s.statusText, { color: visual.color }]}>{personnelStatusLabel(item.status || item.employeeVisibleStatus)}</Text>
          </View>
        </View>
        <View style={s.itemMetaRow}>
          <View style={s.itemMeta}>
            <Ionicons name="calendar-outline" size={15} color={colors.mutedText} />
            <Text style={s.itemSub}>{expiryAvailable ? `Expires ${formatHumanDate(item.expiryDate)}` : 'Expiry not on file'}</Text>
          </View>
          {!!item.bookingDate && (
            <View style={s.itemMeta}>
              <Ionicons name="ticket-outline" size={15} color={colors.mutedText} />
              <Text style={s.itemSub}>Booked {formatHumanDate(item.bookingDate)}</Text>
            </View>
          )}
        </View>
        {!!item.itemType && <Text style={s.itemType}>{String(item.itemType)}</Text>}
      </View>
    </View>
  );
}

function matchesFilter(item: PersonnelFileItem, filter: FilterKey) {
  const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
  if (filter === 'all') return true;
  if (filter === 'action') return status === 'expired' || status === 'missing' || status === 'nearly_expired';
  if (filter === 'expired') return status === 'expired' || status === 'missing';
  if (filter === 'expiring') return status === 'nearly_expired';
  if (filter === 'active') return status === 'active';
  if (filter === 'booked') return status === 'booked';
  return true;
}

function buildAttentionLabel(summary: PersonnelFileRecord['summary'] = {}) {
  const parts: string[] = [];
  const expired = Number(summary?.expired || 0);
  const missing = Number(summary?.missingRequired || 0);
  const expiring = Number(summary?.nearlyExpired || 0);
  if (expired > 0) parts.push(`${expired} expired`);
  if (missing > 0) parts.push(`${missing} missing required`);
  if (expiring > 0) parts.push(`${expiring} expiring soon`);
  return parts.length ? parts.join(' • ') : 'Review the records currently flagged for action.';
}

function metricVisual(tone: MetricTone) {
  if (tone === 'ok') return { color: '#2B7655', surface: '#F0F8F3', border: 'rgba(60,155,115,0.15)', iconSurface: '#DFF2E7' };
  if (tone === 'warn') return { color: '#9A6500', surface: '#FFF8EA', border: 'rgba(245,166,35,0.18)', iconSurface: '#FFEBC4' };
  if (tone === 'bad') return { color: '#B9443A', surface: '#FFF2EF', border: 'rgba(228,82,74,0.17)', iconSurface: '#FFE0DB' };
  if (tone === 'missing') return { color: '#A64D45', surface: '#FFF5F2', border: 'rgba(255,111,97,0.17)', iconSurface: '#FFE8E3' };
  return { color: '#5C4DAF', surface: '#F7F4FE', border: 'rgba(102,81,199,0.16)', iconSurface: '#EAE5FC' };
}

function statusVisual(status: string) {
  if (status === 'active') {
    return { color: '#2B7655', surface: '#FFFFFF', border: 'rgba(60,155,115,0.14)', iconSurface: colors.sageSoft, pillSurface: '#EAF6EF', icon: 'checkmark-circle-outline' };
  }
  if (status === 'expired') {
    return { color: '#B9443A', surface: '#FFFDFC', border: 'rgba(228,82,74,0.22)', iconSurface: '#FFE6E2', pillSurface: '#FFEAE7', icon: 'alert-circle-outline' };
  }
  if (status === 'missing') {
    return { color: '#B9443A', surface: '#FFFDFC', border: 'rgba(228,82,74,0.22)', iconSurface: '#FFE6E2', pillSurface: '#FFEAE7', icon: 'help-circle-outline' };
  }
  if (status === 'booked') {
    return { color: '#5C4DAF', surface: '#FFFFFF', border: 'rgba(102,81,199,0.15)', iconSurface: colors.purpleSoft, pillSurface: '#F0ECFC', icon: 'ticket-outline' };
  }
  return { color: '#8F5A00', surface: '#FFFFFF', border: 'rgba(245,166,35,0.18)', iconSurface: colors.amberSoft, pillSurface: '#FFF3DB', icon: 'time-outline' };
}

const s = StyleSheet.create({
  scrollContent: { paddingBottom: 44, gap: 14 },
  loader: { minHeight: 130, backgroundColor: '#fff', borderRadius: 26, borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loaderText: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },

  hero: { borderRadius: 30, padding: 18, overflow: 'hidden', ...shadow.soft },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  heroBack: { width: 46, height: 46, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  heroHeading: { flex: 1, minWidth: 0, paddingTop: 1 },
  heroKicker: { color: '#A7B9CF', fontSize: 10.5, fontWeight: '900', letterSpacing: 1.25 },
  heroTitle: { color: '#fff', fontSize: 24, fontWeight: '900', marginTop: 3, letterSpacing: -0.4 },
  heroSubtitle: { color: '#B9C8DB', fontSize: 12.5, fontWeight: '700', marginTop: 4, lineHeight: 17 },
  heroStatus: { minHeight: 40, borderRadius: 16, paddingHorizontal: 11, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  heroStatusAlert: { backgroundColor: 'rgba(255,111,97,0.18)', borderColor: 'rgba(255,140,128,0.25)' },
  heroStatusHealthy: { backgroundColor: 'rgba(60,155,115,0.16)', borderColor: 'rgba(126,217,170,0.25)' },
  heroStatusNeutral: { backgroundColor: 'rgba(157,180,207,0.14)', borderColor: 'rgba(185,200,219,0.20)' },
  heroStatusText: { color: '#fff', fontSize: 11.5, fontWeight: '900' },
  heroBody: { minHeight: 144, marginTop: 13, flexDirection: 'row', alignItems: 'center' },
  heroMessage: { flex: 1, minWidth: 0, paddingRight: 10 },
  heroMessageKicker: { color: '#FF8C80', fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  heroMessageTitle: { color: '#fff', fontSize: 20, lineHeight: 24, fontWeight: '900', marginTop: 4, letterSpacing: -0.3 },
  heroMessageSub: { color: '#B9C8DB', fontSize: 12.5, lineHeight: 18, fontWeight: '700', marginTop: 7 },
  passportArt: { width: 132, height: 128, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  passportGlow: { position: 'absolute', width: 122, height: 122, borderRadius: 61, backgroundColor: 'rgba(102,81,199,0.13)' },
  passportSheet: { position: 'absolute', width: 94, height: 76, borderRadius: 15, backgroundColor: '#F7F4FE', right: 11, bottom: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', padding: 9 },
  passportSheetBack: { right: 21, bottom: 29, opacity: 0.28, transform: [{ rotate: '-7deg' }] },
  passportBand: { height: 9, width: 28, borderRadius: 5, backgroundColor: '#8575D8', marginBottom: 7 },
  passportPhoto: { width: 31, height: 31, borderRadius: 11, backgroundColor: '#E8E3FA', alignItems: 'center', justifyContent: 'center' },
  passportLines: { position: 'absolute', left: 48, right: 9, top: 29, gap: 6 },
  passportLine: { height: 4, borderRadius: 2, backgroundColor: '#B9B5D6' },
  passportBadge: { position: 'absolute', right: 0, bottom: 8, width: 43, height: 43, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.navy },
  passportBadgeAlert: { backgroundColor: colors.coral },
  passportBadgeHealthy: { backgroundColor: colors.sage },
  passportBadgeNeutral: { backgroundColor: '#71859D' },

  metricCard: { minHeight: 120, borderRadius: 24, padding: 13, borderWidth: 1, overflow: 'hidden' },
  metricIcon: { width: 36, height: 36, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 26, fontWeight: '900', marginTop: 12, letterSpacing: -0.7 },
  metricLabel: { color: colors.text, fontSize: 12.5, fontWeight: '900', marginTop: 2 },
  metricSignal: { position: 'absolute', left: 13, right: 13, bottom: 10, height: 4, borderRadius: 2, opacity: 0.65 },

  attentionCard: { minHeight: 92, borderRadius: 25, backgroundColor: '#FFF5F1', borderWidth: 1, borderColor: 'rgba(255,111,97,0.2)', padding: 13, flexDirection: 'row', alignItems: 'center', gap: 11 },
  attentionIcon: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.coralSoft, alignItems: 'center', justifyContent: 'center' },
  attentionBody: { flex: 1, minWidth: 0 },
  attentionKicker: { color: colors.coral, fontSize: 10.5, fontWeight: '900', letterSpacing: 0.9 },
  attentionTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginTop: 2 },
  attentionSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800', lineHeight: 17, marginTop: 4 },
  attentionAction: { minHeight: 44, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 2, borderWidth: 1, borderColor: colors.lightBorder },
  attentionActionText: { color: colors.coral, fontSize: 12, fontWeight: '900' },
  healthyRibbon: { minHeight: 76, borderRadius: 23, backgroundColor: '#F1F8F4', borderWidth: 1, borderColor: 'rgba(60,155,115,0.15)', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11 },
  healthyRibbonIcon: { width: 46, height: 46, borderRadius: 17, backgroundColor: '#E0F2E7', alignItems: 'center', justifyContent: 'center' },
  healthyRibbonBody: { flex: 1, minWidth: 0 },
  healthyRibbonTitle: { color: colors.text, fontSize: 14.5, fontWeight: '900' },
  healthyRibbonSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800', lineHeight: 17, marginTop: 3 },

  credentialsHead: { minHeight: 50, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 3 },
  credentialsKicker: { color: colors.purple, fontSize: 10.5, fontWeight: '900', letterSpacing: 1 },
  credentialsTitle: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 2, letterSpacing: -0.4 },
  credentialsCount: { color: colors.mutedText, fontSize: 13, fontWeight: '900', paddingBottom: 3 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center' },
  filterChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { color: colors.mutedText, fontSize: 12.5, fontWeight: '900' },
  filterTextActive: { color: '#fff' },

  itemsWrap: { gap: 10 },
  itemCard: { minHeight: 102, borderRadius: 24, borderWidth: 1, padding: 13, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  itemIcon: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  itemBody: { flex: 1, minWidth: 0 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' },
  itemTitle: { flex: 1, color: colors.text, fontSize: 15.5, lineHeight: 20, fontWeight: '900' },
  statusPill: { minHeight: 30, borderRadius: 999, paddingHorizontal: 9, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center' },
  statusText: { fontSize: 11.5, fontWeight: '900' },
  itemMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  itemMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  itemSub: { color: colors.mutedText, fontSize: 12.5, fontWeight: '800' },
  itemType: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', marginTop: 7, opacity: 0.8 },
});
