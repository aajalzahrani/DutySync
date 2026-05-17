import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc } from 'firebase/firestore';

import { db } from './firebaseConfig';
import DutySyncAdBanner from './DutySyncAdBanner';
import { colors, shadow } from './theme';
import { AppHeader, FieldRow, PremiumCard, ui } from './DutySyncUI';

const TWO_HOURS = 2 * 60 * 60 * 1000;
const COVERAGE_TYPES = ['cc', 'gc', 'admin', 'ambulatory'];

export default function OperationsDashboardScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [coverage, setCoverage] = useState<any>(null);
  const [onCallWeek, setOnCallWeek] = useState<any[]>([]);

  useEffect(() => {
    loadDashboard();
    const unsubscribe = navigation?.addListener?.('focus', loadDashboard);
    return unsubscribe;
  }, [navigation]);

  async function loadDashboard() {
    try {
      setLoading(true);
      const [summarySnap, coverageSnap, todayRosterCoverage, requestsSnapshot, scheduleStatus] = await Promise.all([
        getDoc(doc(db, 'summaries', 'dashboard_current')),
        getDoc(doc(db, 'settings', 'coverage')),
        loadTodayRosterCoverage(),
        loadRequestsSnapshot(),
        loadScheduleStatus(),
      ]);

      const baseSummary = summarySnap.exists() ? summarySnap.data() : fallbackSummary();
      setSummary({
        ...baseSummary,
        todayCoverage: todayRosterCoverage,
        requestsSnapshot,
        scheduleStatus,
        coverageSource: 'rosterDailyCoverage',
      });

      setCoverage(coverageSnap.exists() ? coverageSnap.data() : { ccIdealCount: 21, gcIdealCount: 14, erIdealCount: 3 });
      setOnCallWeek(await loadOnCallThisWeek());
    } catch (error) {
      console.log('Dashboard load error:', error);
      setSummary(fallbackSummary());
      setCoverage({ ccIdealCount: 21, gcIdealCount: 14, erIdealCount: 3 });
      setOnCallWeek([]);
    } finally {
      setLoading(false);
    }
  }

  const lastRefreshDate = useMemo(() => toDate(summary?.lastRefreshAt), [summary?.lastRefreshAt]);
  const canRefresh = !lastRefreshDate || Date.now() - lastRefreshDate.getTime() >= TWO_HOURS;
  const nextRefresh = lastRefreshDate ? new Date(lastRefreshDate.getTime() + TWO_HOURS) : null;

  async function refreshData() {
    if (!canRefresh) {
      Alert.alert('Refresh limited', 'Dashboard can be refreshed once every 2 hours.');
      return;
    }
    try {
      setRefreshing(true);
      await setDoc(doc(db, 'summaries', 'dashboard_current'), { lastRefreshAt: serverTimestamp() }, { merge: true });
      await loadDashboard();
    } catch (error) {
      console.log('Dashboard refresh error:', error);
      Alert.alert('Error', 'Could not refresh dashboard.');
    } finally {
      setRefreshing(false);
    }
  }

  const data = summary || fallbackSummary();
  const c = coverage || {};
  const shiftLabel = data.todayCoverage?.activeShift === 'night' ? 'Night' : 'Day';

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>
        <AppHeader title="Dashboard" subtitle="Operations Overview" user={user} />
        {loading ? <ActivityIndicator color={colors.coral} style={{ marginTop: 60 }} /> : (
          <>
            <PremiumCard style={s.refreshCard}>
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>Refresh Data</Text>
                <Text style={s.cardSub}>Can be clicked once every 2 hours</Text>
                <Text style={s.refreshInfo}>Last refreshed: {lastRefreshDate ? formatDateTime(lastRefreshDate) : 'Not available'}</Text>
                <Text style={s.refreshInfo}>Next refresh: {nextRefresh ? formatTime(nextRefresh) : 'Available now'}</Text>
              </View>
              <TouchableOpacity style={[s.refreshBtn, !canRefresh && s.refreshBtnDisabled]} onPress={refreshData} disabled={refreshing}>
                {refreshing ? <ActivityIndicator color="#fff" /> : <Ionicons name="refresh" size={22} color="#fff" />}
              </TouchableOpacity>
            </PremiumCard>

            <View style={s.darkBox}>
              <Text style={s.darkTitle}>Today Coverage</Text>
              <Text style={s.darkSub}>Day/Night totals include CC + GC + ER only.</Text>
              <View style={s.shiftRow}>
                <CoverageMetric title="Day Shift" value={data.todayCoverage?.dayShift ?? 0} icon="sunny-outline" />
                <CoverageMetric title="Night Shift" value={data.todayCoverage?.nightShift ?? 0} icon="moon-outline" />
              </View>
            </View>

            <PremiumCard>
              <Text style={s.cardTitle}>Coverage by Area</Text>
                            <AreaBar title="CC Staff" value={data.todayCoverage?.ccStaff ?? 0} ideal={idealCount(c, 'ccIdealCount', 21)} />
              <AreaBar title="GC Staff" value={data.todayCoverage?.gcStaff ?? 0} ideal={idealCount(c, 'gcIdealCount', 14)} />
              <AreaBar title="ER Staff" value={data.todayCoverage?.erStaff ?? 0} ideal={idealCount(c, 'erIdealCount', 3)} />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>On-Call</Text>
              {onCallWeek.length ? onCallWeek.map((item) => (
                <FieldRow key={item.date} label={formatShortDate(item.date)} value={item.onCallName || 'Not assigned'} />
              )) : (
                <Text style={s.emptyText}>Upload Admin-On Call roster to show this week's on-call.</Text>
              )}
            </PremiumCard>

            

            <PremiumCard>
              <Text style={s.cardTitle}>Schedule Status</Text>
              <FieldRow label="Last Upload" value={data.scheduleStatus?.lastUpload || 'Not available'} />
              <FieldRow label="Uploaded By" value={data.scheduleStatus?.uploadedBy || 'Not available'} />
              <FieldRow label="Covered Period" value={data.scheduleStatus?.coveredPeriod || 'Not available'} />
              <FieldRow label="Total Employees" value={data.scheduleStatus?.totalEmployees || 'Not available'} />
            </PremiumCard>

            <PremiumCard>
              <Text style={s.cardTitle}>Quick Actions</Text>
              <View style={s.actionsGrid}>
                <QuickAction title="Review Requests" icon="document-text-outline" onPress={() => navigation.navigate('RequestsTab', { user })} />
                <QuickAction title="Open Bookings" icon="ticket-outline" onPress={() => navigation.navigate('BookingsTab', { user })} />
                <QuickAction title="Upload Roster" icon="cloud-upload-outline" onPress={() => navigation.navigate('Profile', { user })} />
                <QuickAction title="View Reports" icon="bar-chart-outline" onPress={() => navigation.navigate('Reports', { user })} />
              </View>
            </PremiumCard>

            <DutySyncAdBanner placement="dashboard" />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

async function loadTodayRosterCoverage() {
  const today = toIsoDate(new Date());
  const snaps = await Promise.all(
    COVERAGE_TYPES.map((type) => getDoc(doc(db, 'rosterDailyCoverage', `${today}_${type}`)))
  );

  const docs = snaps.map((snap, index) => ({
    rosterType: COVERAGE_TYPES[index],
    ...(snap.exists() ? snap.data() : {}),
  }));

  // Dashboard Day/Night totals must include CC + GC + ER only.
  const dayShift = sumDocs(docs, ['ccDay', 'gcDay', 'erDay']);
  const nightShift = sumDocs(docs, ['ccNight', 'gcNight', 'erNight']);

  // Before 3 PM show day area coverage; after 3 PM show night area coverage.
  const isNight = new Date().getHours() >= 15;
  const ccStaff = isNight ? sumDocs(docs, ['ccNight']) : sumDocs(docs, ['ccDay']);
  const gcStaff = isNight ? sumDocs(docs, ['gcNight']) : sumDocs(docs, ['gcDay']);
  const erStaff = isNight ? sumDocs(docs, ['erNight']) : sumDocs(docs, ['erDay']);

  return {
    date: today,
    activeShift: isNight ? 'night' : 'day',
    dayShift,
    nightShift,
    ccStaff,
    gcStaff,
    erStaff,
  };
}

async function loadRequestsSnapshot() {
  const [reqSnap, swapSnap] = await Promise.all([
    getDocs(query(collection(db, 'requests'), limit(500))),
    getDocs(query(collection(db, 'swaps'), limit(500))).catch(() => ({ docs: [] as any[] })),
  ]);

  let vacationRequests = 0;
  let shiftSwapRequests = 0;
  let pending = 0;
  let approved = 0;
  let rejected = 0;

  reqSnap.docs.forEach((d) => {
    const raw = d.data() || {};
    const type = String(raw.requestType || raw.type || '').toLowerCase();
    const status = String(raw.status || raw.operationDecision || '').toLowerCase();

    if (type.includes('vacation') || type.includes('annual') || type.includes('leave')) vacationRequests++;
    if (type.includes('swap')) shiftSwapRequests++;

    if (isApproved(status)) approved++;
    else if (isRejected(status)) rejected++;
    else pending++;
  });

  swapSnap.docs.forEach((d: any) => {
    const raw = d.data ? d.data() : {};
    const status = String(raw.status || raw.operationDecision || raw.employeeBResponse || '').toLowerCase();
    shiftSwapRequests++;

    if (isApproved(status) || String(raw.operationDecision || '').toLowerCase().includes('approved')) approved++;
    else if (isRejected(status) || String(raw.operationDecision || '').toLowerCase().includes('rejected')) rejected++;
    else pending++;
  });

  return { vacationRequests, shiftSwapRequests, pending, approved, rejected };
}

async function loadScheduleStatus() {
  try {
    const [uploadSnap, employeeSnap] = await Promise.all([
      getDocs(query(collection(db, 'rosterUploads'), limit(80))),
      getDocs(query(collection(db, 'employees'), limit(500))),
    ]);

    if (uploadSnap.empty) {
      return {
        lastUpload: 'Not available',
        uploadedBy: 'Not available',
        coveredPeriod: 'Not available',
        totalEmployees: employeeSnap.size || 'Not available',
      };
    }

    const uploads = uploadSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    uploads.sort((a: any, b: any) => dateMillis(b.updatedAt || b.uploadedAt || b.createdAt) - dateMillis(a.updatedAt || a.uploadedAt || a.createdAt));
    const latest: any = uploads[0] || {};
    const lastDate = toDate(latest.updatedAt || latest.uploadedAt || latest.createdAt);

    return {
      lastUpload: lastDate ? formatDateTime(lastDate) : 'Available',
      uploadedBy: latest.uploadedByName || latest.uploadedBy || latest.userName || latest.uploadedByEmployeeId || latest.sourceFile || 'Operation Team',
      coveredPeriod: latest.coveredPeriod || latest.periodLabel || formatPeriod(latest.year, latest.period),
      totalEmployees: employeeSnap.size || latest.totalEmployees || 'Not available',
    };
  } catch (error) {
    console.log('Schedule status load error:', error);
    return {
      lastUpload: 'Not available',
      uploadedBy: 'Not available',
      coveredPeriod: 'Not available',
      totalEmployees: 'Not available',
    };
  }
}

function isApproved(status: string) {
  return status.includes('approved') || status.includes('accept') || status.includes('confirmed');
}
function isRejected(status: string) {
  return status.includes('reject') || status.includes('cancel') || status.includes('decline');
}
function dateMillis(value: any) {
  const d = toDate(value);
  return d ? d.getTime() : 0;
}
function formatPeriod(year: any, period: any) {
  if (!year && !period) return 'Not available';
  if (year && period) return `${year}  Period ${period}`;
  return String(year || period || 'Not available');
}
function sumDocs(docs: any[], keys: string[]) {
  return docs.reduce((total, item) => total + keys.reduce((sum, key) => sum + safeNumber(item?.[key]), 0), 0);
}
function safeNumber(value: any) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function loadOnCallThisWeek() {
  const start = startOfWeekSunday(new Date());
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return toIsoDate(d);
  });
  const snaps = await Promise.all(dates.map((date) => getDoc(doc(db, 'onCallDaily', date))));
  return snaps.map((snap, index) => snap.exists() ? { date: dates[index], ...snap.data() } : { date: dates[index], onCallName: '' });
}

function startOfWeekSunday(date: Date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - d.getDay());
  return d;
}
function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function formatShortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
function idealCount(settings: any, key: string, fallback: number) {
  const value = Number(settings?.[key]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
function CoverageMetric({ title, value, icon }: any) {
  return <View style={s.coverageMetric}><Ionicons name={icon} size={23} color="#FFD577" /><Text style={s.coverageValue}>{value}</Text><Text style={s.coverageLabel}>{title}</Text></View>;
}
function AreaBar({ title, value, ideal }: any) {
  const pct = ideal > 0 ? Math.min(100, Math.round((Number(value) / ideal) * 100)) : 0;
  const diff = Number(value) - ideal;
  return <View style={s.areaBlock}><View style={s.areaTop}><Text style={s.areaTitle}>{title}</Text><Text style={s.areaValue}>{value} of {ideal} ideal</Text></View><View style={s.barBg}><View style={[s.barFill, { width: `${pct}%`, backgroundColor: diff < 0 ? colors.coral : colors.sage }]} /></View><Text style={s.areaNote}>{diff < 0 ? `Short by ${Math.abs(diff)}` : diff > 0 ? `Above ideal by ${diff}` : 'On target'}</Text></View>;
}
function MiniStat({ label, value }: any) { return <View style={s.miniStat}><Text style={s.miniValue}>{value}</Text><Text style={s.miniLabel}>{label}</Text></View>; }
function QuickAction({ title, icon, onPress }: any) { return <TouchableOpacity style={s.quickAction} onPress={onPress}><Ionicons name={icon} size={20} color={colors.coral} /><Text style={s.quickActionText}>{title}</Text></TouchableOpacity>; }
function toDate(value: any) { if (!value) return null; if (value?.toDate) return value.toDate(); if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000); const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d; }
function formatDateTime(date: Date) { return date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
function formatTime(date: Date) { return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
function fallbackSummary() { return { todayCoverage: { dayShift: 0, nightShift: 0, ccStaff: 0, gcStaff: 0, erStaff: 0, activeShift: new Date().getHours() >= 15 ? 'night' : 'day' }, requestsSnapshot: { vacationRequests: 0, shiftSwapRequests: 0, pending: 0, approved: 0, rejected: 0 }, scheduleStatus: { lastUpload: 'Not available', uploadedBy: 'Not available', coveredPeriod: 'Not available', totalEmployees: 'Not available' } }; }

const s = StyleSheet.create({
  refreshCard: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cardSub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 3 },
  refreshInfo: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 6 },
  refreshBtn: { width: 54, height: 54, borderRadius: 20, backgroundColor: colors.coral, alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  refreshBtnDisabled: { backgroundColor: colors.mutedText },
  darkBox: { backgroundColor: colors.navy, borderRadius: 28, padding: 20, marginBottom: 14, ...shadow.soft },
  darkKicker: { color: colors.coral, fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  darkTitle: { color: '#fff', fontSize: 24, fontWeight: '900', marginTop: 3 },
  darkSub: { color: 'rgba(255,255,255,0.70)', fontSize: 12, fontWeight: '800', marginTop: 6 },
  shiftRow: { flexDirection: 'row', gap: 12, marginTop: 16 },
  coverageMetric: { flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 22, padding: 16, alignItems: 'center' },
  coverageValue: { color: '#fff', fontSize: 30, fontWeight: '900', marginTop: 8 },
  coverageLabel: { color: 'rgba(255,255,255,0.68)', fontSize: 12, fontWeight: '800', marginTop: 3 },
  areaBlock: { marginTop: 16 },
  areaTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  areaTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  areaValue: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  barBg: { height: 10, borderRadius: 999, backgroundColor: colors.cream2, overflow: 'hidden', marginTop: 8 },
  barFill: { height: '100%', borderRadius: 999 },
  areaNote: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  miniStat: { width: '47.5%', backgroundColor: colors.cream2, borderRadius: 18, padding: 14 },
  miniValue: { color: colors.text, fontSize: 24, fontWeight: '900' },
  miniLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 },
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  quickAction: { width: '47.5%', minHeight: 86, borderRadius: 18, backgroundColor: colors.cream2, alignItems: 'center', justifyContent: 'center', padding: 12 },
  quickActionText: { color: colors.text, fontSize: 12, fontWeight: '900', textAlign: 'center', marginTop: 7 },
  emptyText: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 10, lineHeight: 19 },
});
