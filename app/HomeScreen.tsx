import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { RosterItem, useRoster } from './useRoster';
import { useNotifications } from './useNotifications';
import { colors, shadow } from './theme';
import {
  ActionTile,
  AppHeader,
  EmptyBox,
  SectionTitle,
  StatusBadge,
  formatHumanDate,
  ui,
} from './DutySyncUI';

type RecentRequest = {
  id: string;
  type: string;
  status: string;
  from?: string;
  to?: string;
  createdAt?: any;
};

export default function HomeScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const employeeId = user?.employeeId || user?.id || '';
  const { loading, todayShift, nextShift, nextOff, nextVacation } = useRoster(employeeId);
  const { unreadCount } = useNotifications(employeeId || '');

  const [recentRequests, setRecentRequests] = useState<RecentRequest[]>([]);
  const [requestStats, setRequestStats] = useState({ total: 0, approved: 0, pending: 0, rejected: 0 });
  const [loadingRequests, setLoadingRequests] = useState(false);

  useEffect(() => {
    loadRecentRequests();
  }, [employeeId]);

  async function loadRecentRequests() {
    if (!employeeId) return;
    try {
      setLoadingRequests(true);
      // Intentionally limited to avoid unnecessary Firebase reads.
      const q = query(collection(db, 'requests'), where('employeeId', '==', employeeId), orderBy('createdAt', 'desc'), limit(12));
      const snap = await getDocs(q);
      const rows = snap.docs.map((docSnap) => {
        const raw = docSnap.data() as any;
        return {
          id: docSnap.id,
          type: String(raw.requestType || raw.type || 'Request'),
          status: String(raw.status || 'Pending'),
          from: String(raw.from || raw.startDate || ''),
          to: String(raw.to || raw.endDate || ''),
          createdAt: raw.createdAt || raw.submittedOn || null,
        };
      });

      const approved = rows.filter((r) => r.status.toLowerCase().includes('approved')).length;
      const pending = rows.filter((r) => r.status.toLowerCase().includes('pending')).length;
      const rejected = rows.filter((r) => r.status.toLowerCase().includes('rejected')).length;
      setRecentRequests(rows.slice(0, 3));
      setRequestStats({ total: rows.length, approved, pending, rejected });
    } catch (error) {
      console.log('Home recent requests error:', error);
      setRecentRequests([]);
      setRequestStats({ total: 0, approved: 0, pending: 0, rejected: 0 });
    } finally {
      setLoadingRequests(false);
    }
  }

  const nearestOffLeave = useMemo(() => nextVacation || nextOff, [nextVacation, nextOff]);

  return (
    <SafeAreaView style={ui.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>
        <AppHeader
          title={greeting()}
          subtitle={`${user?.fullName || 'Employee'}  ${formatRole(user?.role)}`}
          user={user}
          unreadCount={unreadCount}
          onBell={() => navigation.navigate('Alerts', { user })}
        />

        {loading ? (
          <View style={s.loader}><ActivityIndicator color={colors.coral} /></View>
        ) : (
          <>
            <TodayShiftCard item={todayShift} />

            <View style={s.grid2}>
              <MiniShiftCard title="Next Duty" item={nextShift} empty="No upcoming shift" tone="purple" />
              <MiniShiftCard title="Nearest Off/Leave" item={nearestOffLeave} empty="No upcoming off or leave" tone="sage" />
            </View>      

            {unreadCount > 0 && (
              <>
                <SectionTitle title="Important Alerts" action="View All" onPress={() => navigation.navigate('Alerts', { user })} />
                <TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate('Alerts', { user })}>
                  <View style={s.alertCard}>
                    <View style={s.alertIcon}><Ionicons name="notifications-outline" size={22} color={colors.purple} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.alertTitle}>You have important updates</Text>
                      <Text style={s.alertSub}>{unreadCount} unread alert{unreadCount > 1 ? 's' : ''}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={colors.mutedText} />
                  </View>
                </TouchableOpacity>
              </>
            )}

            <SectionTitle title="Recent Requests" action="View All" onPress={() => navigation.navigate('RequestsTab', { user })} />
            {loadingRequests ? (
              <View style={s.loaderSmall}><ActivityIndicator color={colors.coral} /></View>
            ) : recentRequests.length ? (
              <View style={s.listCard}>
                {recentRequests.map((item) => (
                  <RequestRow key={item.id} item={item} />
                ))}
              </View>
            ) : (
              <EmptyBox title="No recent requests" subtitle="Your latest requests will appear here." />
            )}

            
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TodayShiftCard({ item }: { item: RosterItem | null }) {
  const code = item?.shiftCode?.trim() || 'OFF';
  const label = item?.shiftLabel || 'Off Duty';
  const time = item?.startTime && item?.endTime ? `${item.startTime} - ${item.endTime}` : item?.shiftType === 'VACATION' ? 'Approved leave' : 'No shift today';
  const source = item?.rosterSource || (item?.sourceFile ? item.sourceFile.replace(/\.xlsx?$/i, '') : 'Roster');
  const status = item?.shiftType === 'OFF' || !item ? 'Rest day' : item?.shiftType === 'VACATION' ? 'Leave day' : 'Working day';
  const icon = item?.shiftType === 'NIGHT_SHIFT' ? 'moon' : item?.shiftType === 'VACATION' ? 'leaf' : item?.shiftType === 'OFF' || !item ? 'home' : 'sunny';

  return (
    <LinearGradient colors={[colors.navy, colors.navy2, '#06172D']} style={s.heroCard}>
      <View style={s.heroPattern} />
      <View style={s.heroRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.heroKicker}>Today's Shift</Text>
          <Text numberOfLines={1} style={s.heroTitle}>{label}</Text>
          <View style={s.codePill}><Text style={s.codeText}>Code: {code}</Text></View>
          <Text style={s.sourceText}>Source: {source}</Text>
        </View>
        <View style={s.shiftIcon}><Ionicons name={icon as any} size={34} color="#FFD577" /></View>
      </View>
      <View style={s.heroBottom}>
        <View>
          <Text style={s.heroTime}>{time}</Text>
          <Text style={s.heroDate}>{item?.date ? formatHumanDate(item.date, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }) : formatHumanDate(new Date(), { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</Text>
        </View>
        <View style={s.heroStatus}><Text style={s.heroStatusText}>{status}</Text></View>
      </View>
    </LinearGradient>
  );
}

function MiniShiftCard({ title, item, empty, tone }: { title: string; item: RosterItem | null; empty: string; tone: 'purple' | 'sage' }) {
  const isSage = tone === 'sage';
  return (
    <View style={s.miniCard}>
      <View style={s.miniHead}>
        <Text style={[s.miniTitle, { color: isSage ? colors.sage : colors.purple }]}>{title}</Text>
        <View style={[s.miniIcon, { backgroundColor: isSage ? colors.sageSoft : colors.purpleSoft }]}>
          <Ionicons name={isSage ? 'leaf-outline' : 'calendar-outline'} size={20} color={isSage ? colors.sage : colors.purple} />
        </View>
      </View>
      {item ? (
        <>
          <Text style={s.miniCode}>{item.shiftCode || 'OFF'}</Text>
          <Text numberOfLines={2} style={s.miniLabel}>{item.shiftLabel}</Text>
          <Text style={s.miniSub}>{formatHumanDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
          {!!item.startTime && !!item.endTime && <Text style={s.miniSub}>{item.startTime} - {item.endTime}</Text>}
        </>
      ) : (
        <Text style={s.miniEmpty}>{empty}</Text>
      )}
    </View>
  );
}

function RequestRow({ item }: { item: RecentRequest }) {
  const type = normalizeRequestType(item.type);
  const period = [item.from, item.to].filter(Boolean).join('  ');
  const icon = type.includes('Swap') ? 'swap-horizontal-outline' : type.includes('OFF') ? 'leaf-outline' : 'airplane-outline';
  const tone = type.includes('Swap') ? colors.purpleSoft : type.includes('OFF') ? colors.blueSoft : colors.sageSoft;
  const fg = type.includes('Swap') ? colors.purple : type.includes('OFF') ? colors.blue : colors.sage;
  return (
    <View style={s.requestRow}>
      <View style={[s.requestIcon, { backgroundColor: tone }]}><Ionicons name={icon as any} size={20} color={fg} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.requestTitle}>{type}</Text>
        <Text style={s.requestSub}>{period || formatHumanDate(item.createdAt)}</Text>
      </View>
      <StatusBadge status={item.status} />
    </View>
  );
}

function SummaryItem({ value, label }: { value: number; label: string }) {
  return (
    <View style={s.summaryItem}>
      <Text style={s.summaryValue}>{value}</Text>
      <Text style={s.summaryLabel}>{label}</Text>
    </View>
  );
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatRole(role?: string) {
  const value = String(role || 'employee').replace(/[_-]+/g, ' ');
  return value.replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizeRequestType(type: string) {
  const value = String(type || '').toLowerCase();
  if (value.includes('swap')) return 'Shift Swap Request';
  if (value.includes('off')) return 'Days OFF Request';
  if (value.includes('vacation') || value.includes('annual') || value.includes('eid')) return 'Vacation Request';
  return 'Request';
}

const s = StyleSheet.create({
  loader: { paddingVertical: 80 },
  loaderSmall: { paddingVertical: 22 },
  grid2: { flexDirection: 'row', gap: 14 },
  actionsRow: { flexDirection: 'row', gap: 14, marginBottom: 10 },
  heroCard: { borderRadius: 28, padding: 22, marginBottom: 15, overflow: 'hidden', ...shadow.soft },
  heroPattern: { ...StyleSheet.absoluteFillObject, opacity: 0.12, backgroundColor: 'transparent' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroKicker: { color: 'rgba(255,255,255,0.66)', fontWeight: '900', fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8 },
  heroTitle: { color: '#fff', fontSize: 31, fontWeight: '900', letterSpacing: -1, marginTop: 5 },
  shiftIcon: { width: 72, height: 72, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  codePill: { alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,111,97,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  codeText: { color: '#FFD2C9', fontWeight: '900', fontSize: 12 },
  sourceText: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '800', marginTop: 7 },
  heroBottom: { marginTop: 18, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  heroTime: { color: '#fff', fontSize: 24, fontWeight: '900' },
  heroDate: { color: 'rgba(255,255,255,0.68)', fontSize: 13, fontWeight: '700', marginTop: 5 },
  heroStatus: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(60,155,115,0.20)', borderWidth: 1, borderColor: 'rgba(191,242,215,0.18)' },
  heroStatusText: { color: '#BFF2D7', fontSize: 12, fontWeight: '900' },
  miniCard: { flex: 1, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 24, padding: 17, marginBottom: 12, ...shadow.soft },
  miniHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  miniTitle: { fontSize: 15, fontWeight: '900', flex: 1 },
  miniIcon: { width: 40, height: 40, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  miniCode: { color: colors.text, fontSize: 27, fontWeight: '900', marginTop: 16 },
  miniLabel: { color: colors.text, fontSize: 13, fontWeight: '900', marginTop: 2 },
  miniSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  miniEmpty: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 18, lineHeight: 18 },
  alertCard: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#fff', borderRadius: 24, borderWidth: 1, borderColor: colors.lightBorder, padding: 16, marginBottom: 10, ...shadow.soft },
  alertIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.purpleSoft },
  alertTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  alertSub: { color: colors.mutedText, fontSize: 13, fontWeight: '700', marginTop: 3 },
  listCard: { backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.lightBorder, borderRadius: 26, paddingHorizontal: 16, marginBottom: 16, ...shadow.soft },
  requestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(16,33,61,0.07)' },
  requestIcon: { width: 44, height: 44, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  requestTitle: { color: colors.text, fontSize: 15, fontWeight: '900' },
  requestSub: { color: colors.mutedText, fontSize: 12, fontWeight: '700', marginTop: 4 },
  summaryCard: { borderRadius: 24, backgroundColor: colors.navy, paddingVertical: 18, paddingHorizontal: 10, flexDirection: 'row', marginBottom: 10, ...shadow.soft },
  summaryItem: { flex: 1, alignItems: 'center', borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.10)' },
  summaryValue: { color: '#fff', fontSize: 24, fontWeight: '900' },
  summaryLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: '800', marginTop: 4 },
});
