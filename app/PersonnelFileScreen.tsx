import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from './icons/DutySyncIonicons';

import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  PersonnelFileItem,
  PersonnelFileRecord,
  loadPersonnelFileForUser,
  normalizePersonnelStatus,
  personnelStatusLabel,
} from './personnelFileService';

type FilterKey = 'all' | 'action' | 'expired' | 'expiring' | 'active' | 'booked';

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

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={[ui.scroll, s.scrollContent]} showsVerticalScrollIndicator={false}>
        <AppHeader title="Personnel File" subtitle="Certificates and expiry status" user={user} navigation={navigation} backFallback={APP_HOME_FALLBACK} showBack />

        {loading ? (
          <View style={s.loader}><ActivityIndicator color={colors.coral} /></View>
        ) : !enabled ? (
          <EmptyBox title="Personnel File unavailable" subtitle="This feature is currently disabled." />
        ) : !record ? (
          <EmptyBox title="No personnel file found" subtitle="Your personnel file will appear here after the next sync." />
        ) : (
          <>
            <View style={[s.summaryCard, hasAction ? s.summaryAlert : null]}>
              <View style={s.summaryTop}>
                <View>
                  <Text style={s.summaryTitle}>{hasAction ? 'Action needed' : 'File looks good'}</Text>
                  <Text style={s.summarySub}>Last synced {formatHumanDate(record.lastSyncedAt || record.updatedAt || record.sourceUpdatedAt)}</Text>
                </View>
                <View style={[s.statusIcon, hasAction ? s.statusIconAlert : s.statusIconOk]}>
                  <Ionicons name={hasAction ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={28} color={hasAction ? colors.red : colors.sage} />
                </View>
              </View>
              <View style={s.metricGrid}>
                <Metric label="Active" value={summary.active || 0} tone="ok" />
                <Metric label="Expiring" value={summary.nearlyExpired || 0} tone="warn" />
                <Metric label="Expired" value={summary.expired || 0} tone="bad" />
                <Metric label="Booked" value={summary.booked || 0} tone="info" />
              </View>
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
                <TouchableOpacity key={key} style={[s.filterChip, filter === key && s.filterChipActive]} onPress={() => setFilter(key)} activeOpacity={0.85}>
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

function Metric({ label, value, tone }: { label: string; value: any; tone: 'ok' | 'warn' | 'bad' | 'info' }) {
  const color = tone === 'ok' ? colors.sage : tone === 'bad' ? colors.red : tone === 'warn' ? colors.amber : colors.purple;
  return (
    <View style={s.metricCard}>
      <Text style={[s.metricValue, { color }]}>{String(value || 0)}</Text>
      <Text style={s.metricLabel}>{label}</Text>
    </View>
  );
}

function CertificateRow({ item }: { item: PersonnelFileItem }) {
  const status = normalizePersonnelStatus(item.status || item.employeeVisibleStatus);
  const tone = status === 'active' ? 'ok' : status === 'expired' || status === 'missing' ? 'bad' : status === 'booked' ? 'info' : 'warn';
  const color = tone === 'ok' ? colors.sage : tone === 'bad' ? colors.red : tone === 'info' ? colors.purple : colors.amber;
  const title = String(item.certificateName || item.displayName || item.certificate || item.certificateKey || 'Certificate');
  return (
    <View style={s.itemCard}>
      <View style={s.itemTop}>
        <Text style={s.itemTitle} numberOfLines={2}>{title}</Text>
        <View style={[s.statusPill, { backgroundColor: `${color}1A` }]}>
          <Text style={[s.statusText, { color }]}>{personnelStatusLabel(item.status || item.employeeVisibleStatus)}</Text>
        </View>
      </View>
      <View style={s.itemLine}><Ionicons name="calendar-outline" size={15} color={colors.mutedText} /><Text style={s.itemSub}>Expires: {formatHumanDate(item.expiryDate)}</Text></View>
      {!!item.bookingDate && <View style={s.itemLine}><Ionicons name="ticket-outline" size={15} color={colors.mutedText} /><Text style={s.itemSub}>Booking: {formatHumanDate(item.bookingDate)}</Text></View>}
      {!!item.itemType && <Text style={s.itemType}>{String(item.itemType)}</Text>}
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

const s = StyleSheet.create({
  scrollContent: { paddingBottom: 136 },
  loader: { paddingVertical: 34, alignItems: 'center' },
  summaryCard: { backgroundColor: '#fff', borderRadius: 28, padding: 20, borderWidth: 1, borderColor: colors.border, ...shadow.soft },
  summaryAlert: { borderColor: '#FFD4D1' },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
  summaryTitle: { color: colors.text, fontSize: 22, fontWeight: '900' },
  summarySub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 4 },
  statusIcon: { width: 54, height: 54, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  statusIconAlert: { backgroundColor: colors.redSoft },
  statusIconOk: { backgroundColor: colors.sageSoft },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.cream, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: colors.border },
  metricValue: { fontSize: 24, fontWeight: '900' },
  metricLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '900', marginTop: 2 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  filterChipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  filterText: { color: colors.mutedText, fontSize: 12, fontWeight: '900' },
  filterTextActive: { color: '#fff' },
  itemsWrap: { gap: 12, marginTop: 10 },
  itemCard: { backgroundColor: '#fff', borderRadius: 22, padding: 14, borderWidth: 1, borderColor: colors.border, ...shadow.soft },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' },
  itemTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '900' },
  statusPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  statusText: { fontSize: 11, fontWeight: '900' },
  itemLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  itemSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800' },
  itemType: { color: colors.mutedText, fontSize: 11, fontWeight: '700', marginTop: 7, opacity: 0.7 },
});
