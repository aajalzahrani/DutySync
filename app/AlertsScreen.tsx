import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, PremiumCard, formatDateTime, ui, isManagementRole } from './DutySyncUI';

type AlertItem = {
  id: string;
  title: string;
  message: string;
  type: string;
  status: string;
  relatedId: string;
  requestId: string;
  bookingId: string;
  isRead: boolean;
  createdAt?: any;
};

function normalizeAlert(id: string, raw: any): AlertItem {
  const requestId = String(raw?.requestId || '');
  const bookingId = String(raw?.bookingId || '');
  const relatedId = String(raw?.relatedId || requestId || bookingId || '');
  return {
    id,
    title: String(raw?.title || 'Alert'),
    message: String(raw?.message || raw?.body || ''),
    type: String(raw?.type || '').toLowerCase(),
    status: String(raw?.status || '').toLowerCase(),
    relatedId,
    requestId,
    bookingId,
    isRead: raw?.isRead === true,
    createdAt: raw?.createdAt || null,
  };
}

function getTime(item: AlertItem) {
  const value = item.createdAt;
  if (value?.toDate) return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const date = new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function toneForAlert(item: AlertItem) {
  if (item.type === 'booking') return { bg: colors.sageSoft, fg: colors.sage, icon: 'ticket-outline' as const };
  if (item.type === 'swap') return { bg: colors.purpleSoft, fg: colors.purple, icon: 'swap-horizontal-outline' as const };
  if (item.status.includes('reject')) return { bg: colors.redSoft, fg: colors.red, icon: 'close-circle-outline' as const };
  return { bg: colors.coralSoft, fg: colors.coral, icon: 'notifications-outline' as const };
}

export default function AlertsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [tab, setTab] = useState<'unread' | 'all'>('unread');

  useEffect(() => {
    loadAlerts();
  }, [user?.employeeId]);

  async function loadAlerts(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const key = String(user?.employeeId || '').trim();
      if (!key) {
        setAlerts([]);
        return;
      }

      const snap = await getDocs(query(collection(db, 'notifications'), where('userId', '==', key), limit(15)));
      const list = snap.docs.map((d) => normalizeAlert(d.id, d.data())).sort((a, b) => {
        if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
        return getTime(b) - getTime(a);
      });
      setAlerts(list);

      const unreadCount = list.filter((item) => !item.isRead).length;
      if (unreadCount === 0) setTab('all');
    } catch (error) {
      console.log('Alerts load error:', error);
      setAlerts([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function openAlert(item: AlertItem) {
    try {
      if (!item.isRead) {
        await updateDoc(doc(db, 'notifications', item.id), { isRead: true });
        setAlerts((prev) => prev.map((x) => x.id === item.id ? { ...x, isRead: true } : x));
      }
    } catch (error) {
      console.log('Mark alert read error:', error);
    }

    if (item.type === 'swap') {
      if (item.status.includes('pending_supervisor') || item.status.includes('operation')) {
        navigation.navigate('SwapApprovals', { user, swapId: item.relatedId || item.requestId });
      } else {
        navigation.navigate('SwapInbox', { user, swapId: item.relatedId || item.requestId });
      }
      return;
    }

    if (item.type === 'booking') {
      navigation.navigate('Bookings', { user, bookingId: item.relatedId || item.bookingId });
      return;
    }

    navigation.navigate('MainTabs', { screen: 'RequestsTab', params: { user } });
  }

  const unreadCount = useMemo(() => alerts.filter((item) => !item.isRead).length, [alerts]);
  const visibleAlerts = useMemo(() => {
    const list = tab === 'unread' ? alerts.filter((item) => !item.isRead) : alerts;
    return [...list].sort((a, b) => getTime(b) - getTime(a));
  }, [alerts, tab]);

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAlerts(true)} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Alerts</Text>
          </View>
        </View>

        <View style={s.chips}>
          <TouchableOpacity style={[s.chip, tab === 'unread' && s.chipActive]} onPress={() => setTab('unread')}>
            <Text style={[s.chipText, tab === 'unread' && s.chipTextActive]}>Unread {unreadCount > 0 ? `(${unreadCount})` : ''}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.chip, tab === 'all' && s.chipActive]} onPress={() => setTab('all')}>
            <Text style={[s.chipText, tab === 'all' && s.chipTextActive]}>All</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} />
        ) : visibleAlerts.length === 0 ? (
          <EmptyBox title={tab === 'unread' ? 'No unread alerts' : 'No alerts'} subtitle={tab === 'unread' ? 'Older alerts are available under All.' : 'New alerts will appear here.'} />
        ) : (
          visibleAlerts.map((item) => {
            const tone = toneForAlert(item);
            return (
              <TouchableOpacity key={item.id} activeOpacity={0.86} onPress={() => openAlert(item)}>
                <PremiumCard style={!item.isRead ? s.unreadCard : undefined}>
                  <View style={s.alertHead}>
                    <View style={[s.icon, { backgroundColor: tone.bg }]}>
                      <Ionicons name={tone.icon} size={20} color={tone.fg} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={s.titleRow}>
                        <Text style={s.alertTitle}>{item.title}</Text>
                        {!item.isRead && <View style={s.unreadDot} />}
                      </View>
                      <Text style={s.alertMsg}>{item.message}</Text>
                      <Text style={s.alertTime}>{formatDateTime(item.createdAt)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={19} color={colors.mutedText} />
                  </View>
                </PremiumCard>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 18 },
  backBtn: { width: 44, height: 44, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow.soft },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  sub: { color: colors.mutedText, fontSize: 13, fontWeight: '800', marginTop: 2 },
  chips: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, ...shadow.soft },
  chipActive: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { color: colors.mutedText, fontSize: 13, fontWeight: '900' },
  chipTextActive: { color: '#fff' },
  unreadCard: { borderColor: colors.coral, borderWidth: 1.5 },
  alertHead: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  icon: { width: 42, height: 42, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.coral },
  alertTitle: { color: colors.text, fontSize: 16, fontWeight: '900', flex: 1 },
  alertMsg: { color: colors.mutedText, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 4 },
  alertTime: { color: colors.mutedText, fontSize: 11, fontWeight: '900', marginTop: 8 },
});
