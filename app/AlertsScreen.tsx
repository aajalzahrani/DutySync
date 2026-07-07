import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { httpsCallable } from 'firebase/functions';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';

import { auth, cloudFunctions, db } from './firebaseConfig';
import { colors, shadow } from './theme';
import { EmptyBox, FieldRow, PremiumCard, formatDateTime, roleKey, ui } from './DutySyncUI';
import { getDemoAlerts, isDemoUser } from './demoData';
import { shouldShowUserAlert } from './notificationVisibility';

type AlertItem = {
  id: string;
  userId: string;
  employeeId: string;
  title: string;
  message: string;
  type: string;
  status: string;
  relatedId: string;
  requestId: string;
  bookingId: string;
  swapId: string;
  targetId: string;
  isRead: boolean;
  createdAt?: any;
};

const NOTIFICATIONS_CACHE_PREFIX = 'dutysync:notifications:v2';

function normalizeAlert(id: string, raw: any): AlertItem {
  const userId = String(raw?.userId || '');
  const employeeId = String(raw?.employeeId || '');
  const requestId = String(raw?.requestId || '');
  const bookingId = String(raw?.bookingId || '');
  const swapId = String(raw?.swapId || '');
  const targetId = String(raw?.targetId || '');
  const relatedId = String(raw?.relatedId || targetId || requestId || bookingId || swapId || '');
  return {
    id,
    userId,
    employeeId,
    title: String(raw?.title || 'Alert'),
    message: String(raw?.message || raw?.body || ''),
    type: String(raw?.type || '').toLowerCase(),
    status: String(raw?.status || '').toLowerCase(),
    relatedId,
    requestId,
    bookingId,
    swapId,
    targetId,
    isRead: raw?.isRead === true || raw?.read === true,
    createdAt: raw?.createdAt || null,
  };
}

function isVisibleAlert(item: AlertItem) {
  return shouldShowUserAlert(item);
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
  if (item.type === 'event') return { bg: colors.coralSoft, fg: colors.coral, icon: 'calendar-number-outline' as const };
  if (item.status.includes('reject')) return { bg: colors.redSoft, fg: colors.red, icon: 'close-circle-outline' as const };
  return { bg: colors.coralSoft, fg: colors.coral, icon: 'notifications-outline' as const };
}

export default function AlertsScreen({ navigation, route }: any) {
  const user = route?.params?.user || {};
  const focusAlertId = route?.params?.alertId || route?.params?.notificationId || '';
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const [expandedId, setExpandedId] = useState<string>(focusAlertId);
  const readInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    loadAlerts();
  }, [user?.employeeId, user?.id]);

  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => loadAlerts(true));
    return unsubscribe;
  }, [navigation, user?.employeeId, user?.id]);

  async function loadAlerts(isRefresh = false) {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const keys = Array.from(
        new Set(
          [user?.employeeId, user?.id]
            .map((x) => String(x || '').trim())
            .filter(Boolean)
        )
      );

      if (keys.length === 0) {
        setAlerts([]);
        return;
      }

      if (isDemoUser(user)) {
        setAlerts(getDemoAlerts().map((item: any) => normalizeAlert(item.id, item)).filter(isVisibleAlert).sort((a, b) => getTime(b) - getTime(a)));
        return;
      }

      const snaps = await Promise.all(keys.flatMap((key) => [
        getDocs(query(collection(db, 'notifications'), where('userId', '==', key), limit(40))),
        getDocs(query(collection(db, 'notifications'), where('employeeId', '==', key), limit(40))),
      ]));
      const byId = new Map<string, AlertItem>();
      snaps.forEach((snapshot) => {
        snapshot.docs.forEach((d) => byId.set(d.id, normalizeAlert(d.id, d.data())));
      });

      const list = Array.from(byId.values()).filter(isVisibleAlert).sort((a, b) => {
        if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
        return getTime(b) - getTime(a);
      }).slice(0, 60);
      setAlerts(list);

      if (focusAlertId && list.some((item) => item.id === focusAlertId)) setTab('all');
      else setTab('unread');
    } catch (error) {
      console.log('Alerts load error:', error);
      setAlerts([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function markAlertRead(item: AlertItem) {
    if (item.isRead) return;
    if (!item.id || readInFlightRef.current.has(item.id)) return;
    readInFlightRef.current.add(item.id);

    const summaryKeys = getNotificationKeys(user, item);
    const nextUnreadCount = Math.max(0, alerts.filter((x) => x.id !== item.id && !x.isRead).length);

    setAlerts((prev) => prev.map((x) => x.id === item.id ? { ...x, isRead: true } : x));
    DeviceEventEmitter.emit('dutysync:notifications:read', {
      keys: summaryKeys,
      notificationId: item.id,
      unreadCount: nextUnreadCount,
    });
    await clearNotificationCaches(summaryKeys);

    try {
      if (!isDemoUser(user)) {
        const token = await auth.currentUser?.getIdToken?.().catch(() => '');
        const callable = httpsCallable(cloudFunctions, 'markNotificationRead');
        await callable({ notificationId: item.id, idToken: token || '' });
      }
    } catch (error) {
      console.log('Mark alert read error:', error);
      await markAlertReadDirectly(item, summaryKeys, nextUnreadCount);
    } finally {
      readInFlightRef.current.delete(item.id);
    }
  }

  async function openAlert(item: AlertItem) {
    await markAlertRead(item);
    const hasTarget = Boolean(item.type === 'swap' || item.type === 'booking' || item.type === 'event' || item.requestId || item.bookingId || item.swapId || item.targetId || item.relatedId);
    if (hasTarget) {
      await openRelated(item, true);
      return;
    }
    setExpandedId((prev) => prev === item.id ? '' : item.id);
  }

  async function openRelated(item: AlertItem, skipMarkRead = false) {
    if (!skipMarkRead) await markAlertRead(item);
    const related = item.relatedId || item.requestId || item.bookingId || item.swapId || item.targetId;
    if (item.type === 'swap') {
      const reviewer = ['owner', 'operation'].includes(roleKey(user?.role));
      if ((reviewer || item.status.includes('pending_supervisor')) && (item.status.includes('pending_supervisor') || item.status.includes('operation'))) {
        navigation.navigate('SwapApprovals', { user, swapId: related });
      } else {
        navigation.navigate('SwapInbox', { user, swapId: related });
      }
      return;
    }

    if (item.type === 'booking') {
      navigation.navigate('Bookings', { user, bookingId: related });
      return;
    }

    if (item.type === 'event') {
      navigation.navigate('Events', { user, eventId: related });
      return;
    }

    if (item.requestId || related) {
      navigation.navigate('MainTabs', { screen: 'RequestsTab', params: { user, requestId: related } });
    }
  }

  const unreadCount = useMemo(() => alerts.filter((item) => !item.isRead).length, [alerts]);
  const unreadSummary = useMemo(() => {
    const unread = alerts.filter((item) => !item.isRead);
    const swaps = unread.filter((item) => item.type === 'swap').length;
    const requests = unread.filter((item) => item.type !== 'swap' && item.type !== 'booking').length;
    const bookings = unread.filter((item) => item.type === 'booking').length;
    return [
      swaps ? `${swaps} swap` : '',
      requests ? `${requests} request` : '',
      bookings ? `${bookings} booking` : '',
    ].filter(Boolean).join(' - ');
  }, [alerts]);
  const visibleAlerts = useMemo(() => {
    const list = tab === 'unread' ? alerts.filter((item) => !item.isRead) : alerts;
    return [...list].sort((a, b) => getTime(b) - getTime(a));
  }, [alerts, tab]);

  return (
    <SafeAreaView style={ui.screen} edges={['top', 'bottom']}>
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

        {tab === 'unread' && unreadCount > 1 && (
          <View style={s.digestCard}>
            <View style={s.digestIcon}><Ionicons name="sparkles-outline" size={18} color={colors.coral} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.digestTitle}>Unread digest</Text>
              <Text style={s.digestText}>
                {unreadSummary || `${unreadCount} unread updates`}
              </Text>
            </View>
          </View>
        )}

        {loading ? (
          <ActivityIndicator color={colors.coral} style={{ marginTop: 50 }} />
        ) : visibleAlerts.length === 0 ? (
          <EmptyBox title={tab === 'unread' ? 'No unread alerts' : 'No alerts'} subtitle={tab === 'unread' ? 'Older alerts are available under All.' : 'New alerts will appear here.'} />
        ) : (
          visibleAlerts.map((item) => {
            const tone = toneForAlert(item);
            const expanded = expandedId === item.id;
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
                  {expanded && (
                    <View style={s.detailsBox}>
                      <FieldRow label="Type" value={displayType(item.type)} />
                      <FieldRow label="Status" value={displayStatus(item.status)} />
                      <FieldRow label="Created" value={formatDateTime(item.createdAt)} />
                      <FieldRow label="Reference" value={item.relatedId || item.requestId || item.bookingId || item.swapId || item.targetId || 'Not available'} />
                      <Text style={s.detailsMessage}>{item.message || 'No message provided.'}</Text>
                      {(item.relatedId || item.requestId || item.bookingId || item.swapId || item.targetId) ? (
                        <TouchableOpacity style={s.actionBtn} onPress={() => openRelated(item)} activeOpacity={0.86}>
                          <Ionicons name={item.type === 'swap' ? 'swap-horizontal-outline' : item.type === 'booking' ? 'ticket-outline' : 'open-outline'} size={18} color="#fff" />
                          <Text style={s.actionText}>{actionLabel(item, user)}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  )}
                </PremiumCard>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function getNotificationKeys(user: any, item?: AlertItem) {
  return Array.from(new Set([
    user?.employeeId,
    user?.id,
    user?.email,
    item?.userId,
    item?.employeeId,
  ].map((value) => String(value || '').trim()).filter(Boolean)));
}

async function clearNotificationCaches(keys: string[]) {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (!uniqueKeys.length) return;
  const cacheKeys = uniqueKeys.flatMap((key) => [
    `${NOTIFICATIONS_CACHE_PREFIX}:${key}`,
    ...uniqueKeys.map((other) => `${NOTIFICATIONS_CACHE_PREFIX}:${key}_${other}`),
  ]);
  await Promise.all(Array.from(new Set(cacheKeys)).map((key) => AsyncStorage.removeItem(key).catch(() => {})));
}

async function markAlertReadDirectly(item: AlertItem, keys: string[], unreadCount: number) {
  if (!item?.id || !keys.length) return;
  const batch = writeBatch(db);
  batch.set(doc(db, 'notifications', item.id), {
    isRead: true,
    read: true,
    readAt: serverTimestamp(),
  }, { merge: true });
  keys.forEach((key) => {
    batch.set(doc(db, 'notificationSummaries', key), {
      unreadCount,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  });
  await batch.commit();
}

function displayType(type: string) {
  if (type === 'swap') return 'Shift Swap';
  if (type === 'booking') return 'Booking';
  if (type.includes('request')) return 'Request';
  return type || 'Alert';
}

function displayStatus(status: string) {
  const value = String(status || '').toLowerCase();
  if (value === 'pending_b') return 'Pending employee response';
  if (value === 'pending_supervisor') return 'Pending Operation approval';
  if (value === 'rejected_by_b') return 'Rejected by employee';
  if (value === 'rejected_by_supervisor') return 'Rejected by Operation';
  if (value === 'approved') return 'Approved';
  return status || 'Not available';
}

function actionLabel(item: AlertItem, user: any) {
  if (item.type === 'swap') {
    const reviewer = ['owner', 'operation'].includes(roleKey(user?.role));
    if ((reviewer || item.status.includes('pending_supervisor')) && (item.status.includes('pending_supervisor') || item.status.includes('operation'))) return 'Review Swap';
    return 'Open Swap';
  }
  if (item.type === 'booking') return 'Open Booking';
  return 'Open Request';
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
  detailsBox: { marginTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(16,33,61,0.08)', paddingTop: 12 },
  detailsMessage: { color: colors.text, fontSize: 13, fontWeight: '800', lineHeight: 19, marginTop: 12 },
  actionBtn: { minHeight: 48, borderRadius: 17, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 13 },
  actionText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  digestCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 20, backgroundColor: colors.coralSoft, borderWidth: 1, borderColor: colors.lightBorder, marginBottom: 14 },
  digestIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  digestTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  digestText: { color: colors.mutedText, fontSize: 12, fontWeight: '800', marginTop: 2 },
});

