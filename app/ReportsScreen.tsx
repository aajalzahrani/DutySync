import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import Ionicons from '@expo/vector-icons/Ionicons';
import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { AppHeader, EmptyBox, PremiumCard, StatusBadge, formatHumanDate, ui } from './DutySyncUI';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';

export default function ReportsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const isPortalPresentation = route?.params?.presentation === 'web';
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [filter, setFilter] = useState('All');
  useEffect(() => { load(); }, []);
  async function load() { try { setLoading(true); const snap = await getDocs(query(collection(db, 'requests'), limit(120))); setRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); } catch (e) { console.log('Reports load error:', e); setRequests([]); } finally { setLoading(false); } }
  const stats = useMemo(() => {
    const vacation = requests.filter((r) => displayType(r.requestType || r.type) === 'Vacation Request').length;
    const daysOff = requests.filter((r) => displayType(r.requestType || r.type) === 'Days OFF Request').length;
    const swaps = requests.filter((r) => displayType(r.requestType || r.type) === 'Shift Swap Request').length;
    const pending = requests.filter((r) => String(r.status || '').toLowerCase().includes('pending')).length;
    const approved = requests.filter((r) => String(r.status || '').toLowerCase().includes('approved')).length;
    const rejected = requests.filter((r) => String(r.status || '').toLowerCase().includes('rejected')).length;
    return { vacation, daysOff, swaps, pending, approved, rejected };
  }, [requests]);
  const rows = requests.filter((r) => filter === 'All' || displayType(r.requestType || r.type) === filter).slice(0, 50);
return <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ["top", "bottom"]}><ScrollView contentContainerStyle={ui.scroll} showsVerticalScrollIndicator={false}>{!isPortalPresentation && <AppHeader title="Reports" subtitle="Request and operational summaries" user={user} navigation={navigation} backFallback={APP_HOME_FALLBACK} showBack />}{loading ? <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} /> : <><PremiumCard><Text style={s.cardTitle}>Summary</Text><View style={s.grid}><Stat label="Vacation" value={stats.vacation} /><Stat label="Days OFF" value={stats.daysOff} /><Stat label="Swaps" value={stats.swaps} /><Stat label="Pending" value={stats.pending} /><Stat label="Approved" value={stats.approved} /><Stat label="Rejected" value={stats.rejected} /></View></PremiumCard><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{['All','Vacation Request','Days OFF Request','Shift Swap Request'].map((c) => <TouchableOpacity key={c} style={[s.chip, filter===c && s.chipOn]} onPress={() => setFilter(c)}><Text style={[s.chipText, filter===c && s.chipTextOn]}>{c}</Text></TouchableOpacity>)}</ScrollView><FlatList scrollEnabled={false} data={rows} keyExtractor={(item) => item.id} ListEmptyComponent={<EmptyBox title="No report data" />} renderItem={({ item }) => <PremiumCard><View style={s.rowHead}><View style={{flex:1}}><Text style={s.rowTitle}>{displayType(item.requestType || item.type)}</Text><Text style={s.rowSub}>{item.employeeName || 'Employee'}  {item.employeeId || 'No ID'}</Text></View><StatusBadge status={item.status || 'Pending'} /></View><Text style={s.dateLine}>Submitted: {formatHumanDate(item.createdAt || item.submittedOn)}</Text><Text style={s.dateLine}>Period: {formatHumanDate(item.from || item.startDate)}  {formatHumanDate(item.to || item.endDate)}</Text></PremiumCard>} /></>}</ScrollView></SafeAreaView>;
}
function Stat({ label, value }: any) { return <View style={s.stat}><Text style={s.statValue}>{value}</Text><Text style={s.statLabel}>{label}</Text></View>; }
function displayType(type: any) { const value = String(type || '').toLowerCase(); if (value.includes('swap')) return 'Shift Swap Request'; if (value.includes('off')) return 'Days OFF Request'; return 'Vacation Request'; }
const s = StyleSheet.create({ cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900', marginBottom: 12 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, stat: { width: '47.5%', backgroundColor: colors.cream2, borderRadius: 18, padding: 14 }, statValue: { color: colors.text, fontSize: 24, fontWeight: '900' }, statLabel: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 }, chips: { gap: 9, paddingBottom: 14 }, chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder }, chipOn: { backgroundColor: colors.navy }, chipText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' }, chipTextOn: { color: '#fff' }, rowHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 }, rowTitle: { color: colors.text, fontSize: 16, fontWeight: '900' }, rowSub: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 3 }, dateLine: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 8 } });
