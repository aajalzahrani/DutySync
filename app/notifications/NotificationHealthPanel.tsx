import { useReviewedSurface } from '../appearance/reviewedSurfaceAppearance';
import { reviewedSurfaceSpecs } from '../appearance/reviewedSurfaceSpecs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import Ionicons from '../icons/DutySyncIonicons';
import { auth, cloudFunctions } from '../firebaseConfig';
import { colors, shadow } from '../theme';
import { httpsCallable } from '../viewAs/guardedFunctions';

type HealthStatus = 'ready' | 'denied' | 'disabled' | 'no_device' | 'unavailable';

type HealthRow = {
  employeeId: string;
  employeeName: string;
  role: string;
  status: HealthStatus;
  permissionStatus: string;
  platform: string;
  deviceCount: number;
  activeDeviceCount: number;
  deniedDeviceCount: number;
  disabledReason: string;
  registrationStatus: string;
  lastSeenAt: number | null;
  onDutySupervisor: boolean;
  assignments: Array<{ group: string; shiftCode: string; serviceDate: string; shift: string }>;
};

type NotificationHealthResponse = {
  generatedAt: string;
  currentOperationalShift: { serviceDate: string; shift: string };
  scope: 'denied_global_plus_current_on_duty';
  counts: {
    visibleRows: number;
    denied: number;
    needsAttention: number;
    onDutyTotal: number;
    onDutyReady: number;
    onDutyAtRisk: number;
  };
  rows: HealthRow[];
};

const FILTERS = [
  { key: 'issues', label: 'Needs attention' },
  { key: 'denied', label: 'Denied' },
  { key: 'on_duty', label: 'On duty' },
  { key: 'ready', label: 'Ready' },
] as const;

type FilterKey = typeof FILTERS[number]['key'];

function statusPresentation(status: HealthStatus) {
  if (status === 'denied') return { label: 'Permission denied', icon: 'notifications-off-outline' as const, fg: '#B83A34', bg: '#FFEAE7' };
  if (status === 'no_device') return { label: 'No registered device', icon: 'phone-portrait-outline' as const, fg: '#9B5500', bg: '#FFF3DF' };
  if (status === 'disabled') return { label: 'Push disabled', icon: 'pause-circle-outline' as const, fg: '#9B5500', bg: '#FFF3DF' };
  if (status === 'unavailable') return { label: 'Registration unavailable', icon: 'alert-circle-outline' as const, fg: '#6651C7', bg: '#EEEAFE' };
  return { label: 'Push ready', icon: 'checkmark-circle-outline' as const, fg: '#2B7655', bg: '#E8F6EE' };
}

function roleLabel(value: string) {
  return String(value || 'employee')
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function initials(name: string) {
  return String(name || 'E')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'E';
}

function lastSeenLabel(value: number | null) {
  if (!value) return 'Never registered';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function NotificationHealthPanel() {
  const appearance = useReviewedSurface(baseReviewedStyles, reviewedSurfaceSpecs.notificationHealth);
  const s = appearance.styles;
  const [data, setData] = useState<NotificationHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterKey>('issues');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) throw new Error('Authentication is required.');
      const idToken = await currentAuthUser.getIdToken();
      const callable = httpsCallable(cloudFunctions, 'getNotificationHealth');
      const response: any = await callable({ idToken });
      const next = response?.data as NotificationHealthResponse;
      if (!next?.counts || !Array.isArray(next.rows)) throw new Error('Notification Health response is invalid.');
      setData(next);
    } catch (loadError: any) {
      console.log('Notification Health load error:', loadError);
      setError(String(loadError?.message || 'Could not load Notification Health.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const source = data?.rows || [];
    if (filter === 'denied') return source.filter((row) => row.status === 'denied');
    if (filter === 'on_duty') return source.filter((row) => row.onDutySupervisor);
    if (filter === 'ready') return source.filter((row) => row.status === 'ready');
    return source.filter((row) => row.status !== 'ready');
  }, [data?.rows, filter]);

  if (loading && !data) {
    return (
      <View style={s.loadingCard}>
        <ActivityIndicator color={appearance.color(colors.coral, 'accent')} />
        <Text style={s.loadingText}>Checking notification delivery health...</Text>
      </View>
    );
  }

  return (
    <View style={s.wrap}>
      <LinearGradient colors={['#071C38', '#0B2A50', '#163A65']} style={s.hero}>
        <View style={s.heroOrbA} />
        <View style={s.heroOrbB} />
        <View style={s.heroTop}>
          <View style={s.heroIcon}>
            <Ionicons name="pulse-outline" size={25} color="#FFFDFC" />
          </View>
          <View style={s.liveBadge}>
            <View style={s.liveDot} />
            <Text style={s.liveText}>LIVE DEVICE HEALTH</Text>
          </View>
        </View>
        <Text style={s.heroTitle}>Notification Health</Text>
        <Text style={s.heroSubtitle}>See permission-denied staff and the current on-duty supervisors who may miss operational push alerts.</Text>

        <View style={s.metricRow}>
          <View style={s.metricCard}>
            <Text style={s.metricValue}>{data?.counts.onDutyReady ?? 0}</Text>
            <Text style={s.metricLabel}>On-duty ready</Text>
          </View>
          <View style={s.metricCard}>
            <Text style={[s.metricValue, { color: '#FFD7D1' }]}>{data?.counts.denied ?? 0}</Text>
            <Text style={s.metricLabel}>Denied</Text>
          </View>
          <View style={s.metricCard}>
            <Text style={[s.metricValue, { color: '#FFE2A8' }]}>{data?.counts.onDutyAtRisk ?? 0}</Text>
            <Text style={s.metricLabel}>On-duty risk</Text>
          </View>
        </View>

        <View style={s.heroFooter}>
          <Text style={s.heroMeta}>
            {data ? `${data.currentOperationalShift.shift} · ${data.currentOperationalShift.serviceDate}` : 'Current operational shift'}
          </Text>
          <TouchableOpacity style={s.refreshButton} onPress={load} disabled={loading} activeOpacity={0.88}>
            {loading ? <ActivityIndicator size="small" color="#FFFDFC" /> : <Ionicons name="refresh-outline" size={17} color="#FFFDFC" />}
            <Text style={s.refreshText}>{loading ? 'Refreshing' : 'Refresh'}</Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {!!error && (
        <View style={s.errorCard}>
          <Ionicons name="alert-circle-outline" size={21} color={appearance.color("#B83A34", 'danger')} />
          <View style={{ flex: 1 }}>
            <Text style={s.errorTitle}>Could not refresh health</Text>
            <Text style={s.errorText}>{error}</Text>
          </View>
        </View>
      )}

      {(data?.counts.denied || 0) > 0 && (
        <View style={s.guidanceCard}>
          <View style={s.guidanceIcon}>
            <Ionicons name="settings-outline" size={21} color={appearance.color("#B83A34", 'danger')} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.guidanceTitle}>Permission denied needs device settings</Text>
            <Text style={s.guidanceText}>Ask the employee to open DutySync → Profile → Notifications → Open Settings. Logging out will not reset the system permission.</Text>
          </View>
        </View>
      )}

      <View style={s.filters}>
        {FILTERS.map((item) => (
          <TouchableOpacity
            key={item.key}
            style={[s.filterChip, filter === item.key && s.filterChipActive]}
            onPress={() => setFilter(item.key)}
            activeOpacity={0.86}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === item.key }}
          >
            <Text style={[s.filterText, filter === item.key && s.filterTextActive]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={s.sectionHeader}>
        <Text style={s.sectionTitle}>{filter === 'issues' ? 'Needs attention' : FILTERS.find((item) => item.key === filter)?.label}</Text>
        <Text style={s.sectionCount}>{rows.length}</Text>
      </View>

      {rows.length === 0 ? (
        <View style={s.emptyCard}>
          <View style={s.emptyIcon}><Ionicons name="checkmark-circle-outline" size={28} color={appearance.color("#2B7655", 'success')} /></View>
          <Text style={s.emptyTitle}>Nothing to review here</Text>
          <Text style={s.emptyText}>No employees match this filter right now.</Text>
        </View>
      ) : rows.map((row) => {
        const tone = statusPresentation(row.status);
        return (
          <View key={row.employeeId} style={[s.personCard, row.onDutySupervisor && s.personCardOnDuty]}>
            <View style={s.personTop}>
              <View style={s.avatar}><Text style={s.avatarText}>{initials(row.employeeName)}</Text></View>
              <View style={s.personCopy}>
                <View style={s.nameRow}>
                  <Text style={s.personName} numberOfLines={1}>{row.employeeName}</Text>
                  {row.onDutySupervisor && (
                    <View style={s.onDutyBadge}><Text style={s.onDutyText}>ON DUTY</Text></View>
                  )}
                </View>
                <Text style={s.personMeta}>ID {row.employeeId} · {roleLabel(row.role)}</Text>
              </View>
            </View>

            <View style={s.detailRow}>
              <View style={[s.statusChip, { backgroundColor: tone.bg }]}>
                <Ionicons name={tone.icon} size={16} color={tone.fg} />
                <Text style={[s.statusText, { color: tone.fg }]}>{tone.label}</Text>
              </View>
              {!!row.platform && <Text style={s.platformText}>{row.platform.toUpperCase()}</Text>}
            </View>

            {row.assignments.length > 0 && (
              <View style={s.assignmentRow}>
                {row.assignments.map((item, index) => (
                  <View key={`${row.employeeId}-${item.group}-${item.shiftCode}-${index}`} style={s.assignmentChip}>
                    <Text style={s.assignmentText}>{item.group} · {item.shiftCode}</Text>
                  </View>
                ))}
              </View>
            )}

            <View style={s.footerRow}>
              <Text style={s.footerText}>{row.activeDeviceCount} active / {row.deviceCount} device{row.deviceCount === 1 ? '' : 's'}</Text>
              <Text style={s.footerText}>Last seen {lastSeenLabel(row.lastSeenAt)}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const baseReviewedStyles = StyleSheet.create({
  wrap: { gap: 14 },
  loadingCard: { minHeight: 170, borderRadius: 24, backgroundColor: '#FFFDFC', alignItems: 'center', justifyContent: 'center', gap: 12, ...shadow },
  loadingText: { color: colors.mutedText, fontSize: 13.5, fontWeight: '700' },
  hero: { borderRadius: 28, padding: 20, overflow: 'hidden', ...shadow },
  heroOrbA: { position: 'absolute', width: 210, height: 210, borderRadius: 105, right: -90, top: -100, backgroundColor: 'rgba(244,116,99,0.13)' },
  heroOrbB: { position: 'absolute', width: 92, height: 92, borderRadius: 46, right: 60, bottom: -48, backgroundColor: 'rgba(126,190,226,0.10)' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  liveBadge: { minHeight: 28, borderRadius: 14, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.09)' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#72D6A3' },
  liveText: { color: '#DDF7E9', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.65 },
  heroTitle: { marginTop: 16, color: '#FFFDFC', fontSize: 23, lineHeight: 28, fontWeight: '900' },
  heroSubtitle: { marginTop: 7, color: '#DCE6F2', fontSize: 13.5, lineHeight: 20, fontWeight: '600', maxWidth: 520 },
  metricRow: { flexDirection: 'row', gap: 9, marginTop: 18 },
  metricCard: { flex: 1, minHeight: 72, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 11, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  metricValue: { color: '#DDF7E9', fontSize: 23, lineHeight: 26, fontWeight: '900' },
  metricLabel: { marginTop: 3, color: '#D4DEEA', fontSize: 11.5, fontWeight: '800' },
  heroFooter: { marginTop: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heroMeta: { color: '#BAC9DA', fontSize: 11.5, fontWeight: '700' },
  refreshButton: { minHeight: 44, minWidth: 104, borderRadius: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  refreshText: { color: '#FFFDFC', fontSize: 12.5, fontWeight: '900' },
  errorCard: { borderRadius: 20, padding: 14, flexDirection: 'row', gap: 11, backgroundColor: '#FFEAE7', borderWidth: 1, borderColor: '#F5C8C3' },
  errorTitle: { color: '#8E2E29', fontSize: 13.5, fontWeight: '900' },
  errorText: { marginTop: 3, color: '#7A4B48', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  guidanceCard: { borderRadius: 22, padding: 15, flexDirection: 'row', gap: 12, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#F0D8D3', ...shadow },
  guidanceIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFEAE7' },
  guidanceTitle: { color: '#071C38', fontSize: 14, fontWeight: '900' },
  guidanceText: { marginTop: 4, color: '#5F6B7C', fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: { minHeight: 44, borderRadius: 20, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#E4E8EE' },
  filterChipActive: { backgroundColor: '#071C38', borderColor: '#071C38' },
  filterText: { color: '#5F6B7C', fontSize: 12, fontWeight: '800' },
  filterTextActive: { color: '#FFFDFC' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 },
  sectionTitle: { color: '#071C38', fontSize: 16, fontWeight: '900' },
  sectionCount: { minWidth: 28, height: 28, borderRadius: 14, textAlign: 'center', textAlignVertical: 'center', paddingTop: 5, color: '#6651C7', backgroundColor: '#EEEAFE', fontSize: 12, fontWeight: '900' },
  personCard: { borderRadius: 22, padding: 15, backgroundColor: '#FFFDFC', borderWidth: 1, borderColor: '#E7EBF0', ...shadow },
  personCardOnDuty: { borderColor: '#F4B4AA', borderWidth: 1.5 },
  personTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E7F1FB' },
  avatarText: { color: '#123C68', fontSize: 14, fontWeight: '900' },
  personCopy: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  personName: { flexShrink: 1, color: '#071C38', fontSize: 14.5, fontWeight: '900' },
  onDutyBadge: { minHeight: 22, borderRadius: 11, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: '#FFEAE7' },
  onDutyText: { color: '#B83A34', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.5 },
  personMeta: { marginTop: 3, color: '#687486', fontSize: 12, fontWeight: '700' },
  detailRow: { marginTop: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  statusChip: { minHeight: 34, borderRadius: 17, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusText: { fontSize: 11.5, fontWeight: '900' },
  platformText: { color: '#8290A2', fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  assignmentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 11 },
  assignmentChip: { minHeight: 28, borderRadius: 14, paddingHorizontal: 9, justifyContent: 'center', backgroundColor: '#EEF6FC' },
  assignmentText: { color: '#236887', fontSize: 11.5, fontWeight: '900' },
  footerRow: { marginTop: 12, paddingTop: 11, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6EAF0', flexDirection: 'row', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  footerText: { color: '#7C8796', fontSize: 11.5, fontWeight: '700' },
  emptyCard: { minHeight: 150, borderRadius: 22, backgroundColor: '#FFFDFC', alignItems: 'center', justifyContent: 'center', padding: 18, borderWidth: 1, borderColor: '#E7EBF0' },
  emptyIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#E8F6EE', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: 10, color: '#071C38', fontSize: 14.5, fontWeight: '900' },
  emptyText: { marginTop: 4, color: '#687486', fontSize: 12.5, fontWeight: '600' },
});
