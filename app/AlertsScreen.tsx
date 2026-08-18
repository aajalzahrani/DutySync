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
import Ionicons from './icons/DutySyncIonicons';
import { colors, shadow } from './theme';
import { EmptyBox, FieldRow, PremiumCard, formatDateTime, roleKey, ui } from './DutySyncUI';
import { useAppSession } from './session/AppSessionContext';
import { useNotificationCenter, type NotificationItem } from './notifications/NotificationProvider';
import { resolveNotificationRoute } from './notifications/notificationRouting';
import { validateNotificationTarget } from './notifications/notificationTargetValidation';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { notificationDisplayTimestampMs, resolveNotificationDisplayDate } from './notifications/notificationDisplayTime';

type AlertItem = NotificationItem;

function getTime(item: AlertItem) {
  return notificationDisplayTimestampMs(item);
}

function formatAlertDateTime(item: AlertItem) {
  const date = resolveNotificationDisplayDate(item);
  return date ? formatDateTime(date) : 'Time unavailable';
}

function toneForAlert(item: AlertItem) {
  if (item.type === 'booking') return { bg: colors.sageSoft, fg: colors.sage, icon: 'ticket-outline' as const };
  if (item.type === 'swap') return { bg: colors.purpleSoft, fg: colors.purple, icon: 'swap-horizontal-outline' as const };
  if (item.type === 'event') return { bg: colors.coralSoft, fg: colors.coral, icon: 'calendar-number-outline' as const };
  if (item.type === 'load_stats_reminder') return { bg: '#E7F6FD', fg: '#236887', icon: 'stats-chart-outline' as const };
  if (item.status.includes('reject')) return { bg: colors.redSoft, fg: colors.red, icon: 'close-circle-outline' as const };
  return { bg: colors.coralSoft, fg: colors.coral, icon: 'notifications-outline' as const };
}

export default function AlertsScreen({ navigation, route }: any) {
  const isPortalPresentation = route?.params?.presentation === 'web';
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || {};
  const focusAlertId = route?.params?.alertId || route?.params?.notificationId || '';
  const safeMessage = String(route?.params?.safeMessage || '');
  const { notifications: alerts, loading, error, hasMore, markRead, loadMore, refresh } = useNotificationCenter();
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const [expandedId, setExpandedId] = useState<string>(focusAlertId);
  const [openMessage, setOpenMessage] = useState('');

  useEffect(() => {
    if (focusAlertId && alerts.some((item) => item.id === focusAlertId)) {
      setTab('all');
      setExpandedId(focusAlertId);
    }
  }, [alerts, focusAlertId]);

  async function refreshAlerts() {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  }

  async function markAlertRead(item: AlertItem) {
    if (item.isRead) return true;
    return markRead(item.id);
  }

  async function openAlert(item: AlertItem) {
    await openRelated(item);
  }

  async function openRelated(item: AlertItem) {
    const target = resolveNotificationRoute(item, roleKey(user?.role), String(user?.employeeIdNormalized || user?.employeeId || ''));
    setOpenMessage(target.safeMessage || '');
    if (target.route === 'Alerts') {
      const marked = await markAlertRead(item);
      if (!marked) return;
      setExpandedId((prev) => prev === item.id ? '' : item.id);
      return;
    }
    let targetAvailable = false;
    try {
      targetAvailable = await validateNotificationTarget(
        target,
        String(user?.employeeIdNormalized || user?.employeeId || ''),
        roleKey(user?.role),
      );
    } catch {
      setOpenMessage('Could not open this item. Please try again.');
      return;
    }
    const marked = await markAlertRead(item);
    if (!marked) return;
    if (!targetAvailable) {
      setOpenMessage('This item is no longer available.');
      setExpandedId(item.id);
      return;
    }
    const params = ['EducationalActivityDetails', 'EmployeeManagement'].includes(target.route)
      ? { ...target.params, user }
      : target.params;
    navigation.navigate(target.route, params);
  }

  const unreadCount = useMemo(() => alerts.filter((item) => !item.isRead).length, [alerts]);
  const unreadSummary = useMemo(() => {
    const unread = alerts.filter((item) => !item.isRead);
    const swaps = unread.filter((item) => item.type === 'swap').length;
    const bookings = unread.filter((item) => item.type === 'booking').length;
    const loadStats = unread.filter((item) => item.type === 'load_stats_reminder').length;
    const requests = unread.filter((item) => !['swap', 'booking', 'load_stats_reminder'].includes(item.type)).length;
    return [
      swaps ? `${swaps} swap` : '',
      requests ? `${requests} request` : '',
      bookings ? `${bookings} booking` : '',
      loadStats ? `${loadStats} Load Stats` : '',
    ].filter(Boolean).join(' - ');
  }, [alerts]);
  const visibleAlerts = useMemo(() => {
    const list = tab === 'unread' ? alerts.filter((item) => !item.isRead) : alerts;
    return [...list].sort((a, b) => getTime(b) - getTime(a));
  }, [alerts, tab]);

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAlerts} />}
        showsVerticalScrollIndicator={false}
      >
        {!isPortalPresentation && <View style={s.header}>
          <TouchableOpacity style={s.backBtn} onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Alerts</Text>
          </View>
        </View>}

        <View style={s.chips}>
          <TouchableOpacity style={[s.chip, tab === 'unread' && s.chipActive]} onPress={() => setTab('unread')}>
            <Text style={[s.chipText, tab === 'unread' && s.chipTextActive]}>Unread {unreadCount > 0 ? `(${unreadCount})` : ''}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.chip, tab === 'all' && s.chipActive]} onPress={() => setTab('all')}>
            <Text style={[s.chipText, tab === 'all' && s.chipTextActive]}>All</Text>
          </TouchableOpacity>
        </View>

        {!!(openMessage || safeMessage) && <Text style={s.recoverableMessage}>{openMessage || safeMessage}</Text>}
        {!!error && <Text style={s.recoverableMessage}>{error}</Text>}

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
                      <Text style={s.alertTime}>{formatAlertDateTime(item)}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={19} color={colors.mutedText} />
                  </View>
                  {expanded && (
                    <View style={s.detailsBox}>
                      <FieldRow label="Type" value={displayType(item.type)} />
                      <FieldRow label="Status" value={displayStatus(item.status)} />
                      <FieldRow label="Created" value={formatAlertDateTime(item)} />
                       <FieldRow label="Reference" value={item.relatedId || item.requestId || item.bookingId || item.swapId || item.eventId || item.entityId || 'Not available'} />
                      <Text style={s.detailsMessage}>{item.message || 'No message provided.'}</Text>
                       {(item.relatedId || item.requestId || item.bookingId || item.swapId || item.eventId || item.entityId) ? (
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
        {tab === 'all' && hasMore && !loading && (
          <TouchableOpacity style={s.loadMoreBtn} onPress={loadMore} activeOpacity={0.86}>
            <Text style={s.loadMoreText}>Load older alerts</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function displayType(type: string) {
  if (type === 'swap') return 'Shift Swap';
  if (type === 'booking') return 'Booking';
  if (type === 'load_stats_reminder') return 'Load Stats';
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
  recoverableMessage: { color: colors.red, fontSize: 13, fontWeight: '800', lineHeight: 18, marginBottom: 12 },
  loadMoreBtn: { minHeight: 48, borderRadius: 17, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  loadMoreText: { color: colors.navy, fontSize: 13, fontWeight: '900' },
});

