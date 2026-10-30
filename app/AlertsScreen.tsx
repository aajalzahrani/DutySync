import { useAppearanceColor } from './appearance/reviewedSurfaceAppearance';
import { useScreenAppearance } from './appearance/premiumScreenAppearance';
import { premiumScreenSlots } from './appearance/premiumScreenSlots';
import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { auth } from './firebaseConfig';
import { formatDateTime, PremiumCard, roleKey, useDutySyncUI } from './DutySyncUI';
import { useAppSession } from './session/AppSessionContext';
import { useNotificationCenter, type NotificationItem } from './notifications/NotificationProvider';
import { resolveNotificationRoute } from './notifications/notificationRouting';
import { validateNotificationTarget } from './notifications/notificationTargetValidation';
import { resolveNotificationResponseRecord } from './notifications/notificationHistoryService';
import {
  buildAlertPresentation,
  summarizeAlertCategories,
  type AlertToneKey,
} from './notifications/alertPresentation';
import { APP_HOME_FALLBACK, goBackOrFallback } from './navigation/navigationBackPolicy';
import { notificationDisplayTimestampMs, resolveNotificationDisplayDate } from './notifications/notificationDisplayTime';
import { MANPOWER_OPERATIONAL_UI_ENABLED } from './manpower/manpowerOperationalService';
import {useManpowerRuntimeRelease} from './manpower/manpowerRuntimeRelease';
import { safeManpowerRequest } from './manpower/manpowerExperienceContract';
import ManpowerReplySheet, { type ManpowerReplySelection } from './manpower/ManpowerReplySheet';

type AlertItem = NotificationItem;

type Tone = {
  bg: string;
  fg: string;
  border: string;
};

const ALERT_TONES: Record<AlertToneKey, Tone> = {
  coral: { bg: colors.coralSoft, fg: colors.coral, border: 'rgba(244,116,99,0.24)' },
  sage: { bg: colors.sageSoft, fg: colors.sage, border: 'rgba(43,118,85,0.22)' },
  purple: { bg: colors.purpleSoft, fg: colors.purple, border: 'rgba(102,81,199,0.20)' },
  blue: { bg: colors.blueSoft, fg: colors.blue, border: 'rgba(50,104,184,0.20)' },
  red: { bg: colors.redSoft, fg: colors.red, border: 'rgba(191,66,66,0.20)' },
  navy: { bg: '#EEF3F8', fg: colors.navy, border: 'rgba(7,28,56,0.15)' },
};

function getTime(item: AlertItem) {
  return notificationDisplayTimestampMs(item);
}

function formatAlertDateTime(item: AlertItem) {
  const date = resolveNotificationDisplayDate(item);
  return date ? formatDateTime(date) : 'Time unavailable';
}

function LoadingAlertCard() {
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/AlertsScreen.tsx']);
  return (
    <View style={s.skeletonCard} accessibilityLabel="Loading alert">
      <View style={s.skeletonIcon} />
      <View style={{ flex: 1 }}>
        <View style={[s.skeletonLine, { width: '34%' }]} />
        <View style={[s.skeletonLine, s.skeletonLineStrong, { width: '68%' }]} />
        <View style={[s.skeletonLine, { width: '92%' }]} />
        <View style={[s.skeletonLine, { width: '48%' }]} />
      </View>
    </View>
  );
}

export default function AlertsScreen({ navigation, route }: any) {
  const appearanceColor = useAppearanceColor();
  const s = useScreenAppearance(baseScreenStyles,premiumScreenSlots['app/AlertsScreen.tsx']);
  const ui = useDutySyncUI();
  const isPortalPresentation = route?.params?.presentation === 'web';
  const session = useAppSession();
  const manpowerRuntime = useManpowerRuntimeRelease();
  const user = session.viewerUser || session.currentUser || {};
  const focusAlertId = route?.params?.alertId || route?.params?.notificationId || '';
  const pushManpowerRequestId = typeof route?.params?.manpowerRequestId === 'string'
    ? route.params.manpowerRequestId : '';
  const openedPushReplyRef = useRef('');
  const safeMessage = String(route?.params?.safeMessage || '');
  const { notifications: alerts, loading, error, hasMore, markRead, loadMore, refresh } = useNotificationCenter();
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const [openMessage, setOpenMessage] = useState('');
  const [manpowerReply, setManpowerReply] = useState<ManpowerReplySelection | null>(null);
  const alertSessionKey = [session.authUid,session.employeeId,session.verificationStatus,
    session.isViewAsActive,session.isDemo,session.isShowcaseActive,user?.id,user?.role].join('|');
  const alertSessionRef = useRef(alertSessionKey);
  alertSessionRef.current = alertSessionKey;
  useEffect(() => () => {alertSessionRef.current='';}, []);
  useEffect(() => {setManpowerReply(null);}, [alertSessionKey]);
  function isAlertSessionCurrent(key:string) {
    return alertSessionRef.current === key && (session.isDemo || session.isViewAsActive
      || session.isShowcaseActive || (auth.currentUser?.uid === session.authUid
        && ['verified','stale_offline'].includes(session.verificationStatus)));
  }

  useEffect(() => {
    if (focusAlertId && alerts.some((item) => item.id === focusAlertId)) {
      setTab('all');
    }
  }, [alerts, focusAlertId]);

  // Standard notification tap: the router already provides both IDs.
  // Resolve the original alert through the authorized server lookup, then
  // open the existing in-app staffing form. Push payloads are NEVER authority
  // to submit a reply or access a different account's staffing request.
  useEffect(() => {
    if (!pushManpowerRequestId || typeof focusAlertId !== 'string' || !focusAlertId
      || !MANPOWER_OPERATIONAL_UI_ENABLED || !manpowerRuntime.operational
      || !session.authUid || session.verificationStatus !== 'verified'
      || session.isViewAsActive || session.isDemo || session.isShowcaseActive) return;
    const intentKey = [alertSessionKey,focusAlertId,pushManpowerRequestId].join('|');
    if (openedPushReplyRef.current === intentKey) return;
    let active = true;
    void (async () => {
      try {
        const notification = await resolveNotificationResponseRecord(focusAlertId);
        if (!active || !isAlertSessionCurrent(alertSessionKey)) return;
        const request = safeManpowerRequest(notification);
        if (!notification || notification.recipientAuthUid !== session.authUid
          || !request || request.requestId !== pushManpowerRequestId) {
          setOpenMessage('This staffing request is no longer available.');
          return;
        }
        // A verified request opens the SAME existing sheet used when tapping
        // a Manpower item in Alerts (numeric or Clinics three-field form).
        openedPushReplyRef.current = intentKey;
        setOpenMessage('');
        setTab('all');
        setManpowerReply({ ...request, notificationId:focusAlertId });
      } catch {
        if (active && isAlertSessionCurrent(alertSessionKey)) {
          setOpenMessage('Could not open this staffing request. Please try again.');
        }
      }
    })();
    return () => { active = false; };
  }, [alertSessionKey,focusAlertId,pushManpowerRequestId,
    manpowerRuntime.operational,session.authUid,session.verificationStatus,
    session.isViewAsActive,session.isDemo,session.isShowcaseActive]);

  async function refreshAlerts() {
    setRefreshing(true);
    try {
      setOpenMessage('');
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function markAlertRead(item: AlertItem) {
    if (item.isRead) return true;
    return markRead(item.id);
  }

  async function openAlert(item: AlertItem) {
    if (!isAlertSessionCurrent(alertSessionKey)) return;
    const request = manpowerRuntime.operational && MANPOWER_OPERATIONAL_UI_ENABLED && !session.isViewAsActive
      ? safeManpowerRequest(item) : null;
    if (request) {
      setManpowerReply({ ...request, notificationId:item.id });
      return;
    }
    const target = resolveNotificationRoute(
      item,
      roleKey(user?.role),
      String(user?.employeeIdNormalized || user?.employeeId || ''),
    );

    // Informational alerts (for example Broadcast) intentionally stay in Alerts.
    // Mark them read without inventing a technical or unrelated destination.
    if (target.route === 'Alerts') {
      await markAlertRead(item);
      return;
    }

    await openRelated(item, target);
  }

  async function openRelated(item: AlertItem, resolvedTarget?: ReturnType<typeof resolveNotificationRoute>) {
    const requestedSession = alertSessionKey;
    if (!isAlertSessionCurrent(requestedSession)) return;
    // Cached legacy history can outlive the recovery window. Recheck on the
    // server before opening a related entity; a cached alias is not authority.
    if (!item.recipientAuthUid && !session.isDemo && !session.isViewAsActive && !session.isShowcaseActive) {
      try {
        const record = await resolveNotificationResponseRecord(item.id);
        if (!isAlertSessionCurrent(requestedSession)) return;
        if (!record) {setOpenMessage('This item is no longer available.');return;}
        item = record;
        resolvedTarget = undefined;
      } catch {
        if (isAlertSessionCurrent(requestedSession)) setOpenMessage('Could not open this item. Please try again.');
        return;
      }
    }
    const target = resolvedTarget || resolveNotificationRoute(
      item,
      roleKey(user?.role),
      String(user?.employeeIdNormalized || user?.employeeId || ''),
    );
    setOpenMessage(target.safeMessage || '');

    if (target.route === 'Alerts') {
      await markAlertRead(item);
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
      if (!isAlertSessionCurrent(requestedSession)) return;
      setOpenMessage('Could not open this item. Please try again.');
      return;
    }

    if (!isAlertSessionCurrent(requestedSession)) return;

    // Read acknowledgement is best-effort; it must not block a validated tap.
    void markAlertRead(item).catch(() => false);
    if (!isAlertSessionCurrent(requestedSession)) return;

    if (!targetAvailable) {
      setOpenMessage('This item is no longer available.');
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
    return summarizeAlertCategories(unread.map((item) => ({
      type: item.type,
      canonicalType: resolveNotificationRoute(
        item,
        roleKey(user?.role),
        String(user?.employeeIdNormalized || user?.employeeId || ''),
      ).canonicalType,
      status: item.status,
    })));
  }, [alerts, user]);
  const visibleAlerts = useMemo(() => {
    const list = tab === 'unread' ? alerts.filter((item) => !item.isRead) : alerts;
    return [...list].sort((a, b) => getTime(b) - getTime(a));
  }, [alerts, tab]);

  const heroSummary = unreadCount > 0
    ? (unreadSummary || `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`)
    : 'You are all caught up';

  return (
    <SafeAreaView style={ui.screen} edges={isPortalPresentation ? [] : ['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={ui.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAlerts} tintColor={appearanceColor(colors.coral, 'accent')} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {!isPortalPresentation && (
          <View style={s.hero}>
            <View pointerEvents="none" style={s.heroOrbTop} />
            <View pointerEvents="none" style={s.heroOrbBottom} />
            <View pointerEvents="none" style={s.heroRing} />

            <View style={s.heroTopRow}>
              <TouchableOpacity
                style={s.heroBackBtn}
                onPress={() => goBackOrFallback(navigation, APP_HOME_FALLBACK)}
                accessibilityRole="button"
                accessibilityLabel="Go back"
              >
                <Ionicons name="arrow-back" size={22} color="#fff" />
              </TouchableOpacity>

              <View style={s.unreadCounter}>
                <Ionicons name="notifications-outline" size={17} color="#DDE8F7" />
                <Text style={s.unreadCounterText}>{unreadCount} unread</Text>
                {unreadCount > 0 && <View style={s.unreadCounterDot} />}
              </View>
            </View>

            <View style={s.heroBody}>
              <View style={s.heroCopy}>
                <Text style={s.heroEyebrow}>NOTIFICATION CENTER</Text>
                <Text style={s.heroTitle}>Alerts</Text>
                <Text style={s.heroSubtitle}>Updates that matter, with clear next steps and no system noise.</Text>
              </View>

              <View style={s.heroVisual} accessibilityElementsHidden>
                <View style={s.heroBellTile}>
                  <Ionicons name="notifications-outline" size={30} color={colors.coral} />
                </View>
                <View style={s.heroMiniTileA}><Ionicons name="checkmark" size={16} color={colors.sage} /></View>
                <View style={s.heroMiniTileB}><Ionicons name="sparkles-outline" size={15} color={colors.purple} /></View>
              </View>
            </View>

            <View style={s.heroDigest}>
              <View style={s.heroDigestIcon}>
                <Ionicons name={unreadCount > 0 ? 'sparkles-outline' : 'checkmark-circle-outline'} size={17} color="#AEE8CE" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.heroDigestLabel}>{unreadCount > 0 ? 'YOUR INBOX' : 'ALL CLEAR'}</Text>
                <Text style={s.heroDigestText}>{heroSummary}</Text>
              </View>
            </View>
          </View>
        )}

        <View style={s.segmentedControl}>
          <TouchableOpacity
            style={[s.segmentButton, tab === 'unread' && s.segmentButtonActive]}
            onPress={() => setTab('unread')}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === 'unread' }}
            accessibilityLabel={`Unread alerts${unreadCount ? `, ${unreadCount}` : ''}`}
          >
            <Text style={[s.segmentText, tab === 'unread' && s.segmentTextActive]}>Unread</Text>
            {unreadCount > 0 && (
              <View style={[s.segmentCount, tab === 'unread' && s.segmentCountActive]}>
                <Text style={[s.segmentCountText, tab === 'unread' && s.segmentCountTextActive]}>{unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.segmentButton, tab === 'all' && s.segmentButtonActive]}
            onPress={() => setTab('all')}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === 'all' }}
            accessibilityLabel="All alerts"
          >
            <Text style={[s.segmentText, tab === 'all' && s.segmentTextActive]}>All</Text>
          </TouchableOpacity>
        </View>

        {!!(openMessage || safeMessage) && (
          <View style={s.infoBanner}>
            <View style={s.infoIcon}><Ionicons name="information-circle-outline" size={18} color={appearanceColor(colors.blue, 'info')} /></View>
            <Text style={s.infoText}>{openMessage || safeMessage}</Text>
          </View>
        )}

        {!!error && (
          <View style={s.errorCard}>
            <View style={s.errorIcon}><Ionicons name="cloud-offline-outline" size={20} color={appearanceColor(colors.red, 'danger')} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.errorTitle}>Alerts could not refresh</Text>
              <Text style={s.errorText}>{error}</Text>
            </View>
            <TouchableOpacity style={s.retryButton} onPress={refreshAlerts} accessibilityRole="button" accessibilityLabel="Retry alerts">
              <Text style={s.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={s.sectionHead}>
          <View>
            <Text style={s.sectionEyebrow}>{tab === 'unread' ? 'NEEDS ATTENTION' : 'NOTIFICATION HISTORY'}</Text>
            <Text style={s.sectionTitle}>{tab === 'unread' ? 'Unread updates' : 'Recent alerts'}</Text>
          </View>
          <Text style={s.sectionMeta}>Newest first</Text>
        </View>

        {loading ? (
          <View style={s.loadingStack}>
            <LoadingAlertCard />
            <LoadingAlertCard />
            <LoadingAlertCard />
          </View>
        ) : visibleAlerts.length === 0 ? (
          <View style={s.emptyCard}>
            <View style={s.emptyVisual}>
              <Ionicons name={tab === 'unread' ? 'checkmark-circle-outline' : 'notifications-off-outline'} size={30} color={tab === 'unread' ? appearanceColor(colors.sage, 'success') : appearanceColor(colors.blue, 'info')} />
            </View>
            <Text style={s.emptyTitle}>{tab === 'unread' ? 'You are all caught up' : 'No alerts yet'}</Text>
            <Text style={s.emptyText}>
              {tab === 'unread'
                ? 'There is nothing waiting for your attention. Older updates are available under All.'
                : 'Important DutySync updates will appear here when they are available.'}
            </Text>
          </View>
        ) : (
          <View style={s.alertStack}>
            {visibleAlerts.map((item) => {
              const target = resolveNotificationRoute(
                item,
                roleKey(user?.role),
                String(user?.employeeIdNormalized || user?.employeeId || ''),
              );
              const presentation = buildAlertPresentation(
                { ...item, canonicalType: target.canonicalType },
                target.route,
              );
              const tone = ALERT_TONES[presentation.tone];
              const focused = Boolean(focusAlertId && focusAlertId === item.id);
              const manpowerAction = manpowerRuntime.operational && MANPOWER_OPERATIONAL_UI_ENABLED && !session.isViewAsActive
                && !!safeManpowerRequest(item);
              const isPressable = manpowerAction || presentation.actionable || !item.isRead;

              return (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={isPressable ? 0.86 : 1}
                  disabled={!isPressable}
                  onPress={() => openAlert(item)}
                  accessibilityRole={isPressable ? 'button' : undefined}
                  accessibilityState={{ disabled: !isPressable }}
                  accessibilityLabel={`${presentation.category}. ${presentation.title}. ${presentation.message}`}
                  accessibilityHint={presentation.actionable ? presentation.actionLabel : (!item.isRead ? 'Marks this alert as read.' : undefined)}
                >
                  <PremiumCard style={{
                    ...s.alertCard,
                    ...(!item.isRead ? s.unreadCard : {}),
                    ...(focused ? s.focusedCard : {}),
                  }}>
                    <View style={s.alertRow}>
                      <View style={[s.alertIcon, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                        <Ionicons name={presentation.icon as keyof typeof Ionicons.glyphMap} size={22} color={tone.fg} />
                      </View>

                      <View style={s.alertContent}>
                        <View style={s.metaRow}>
                          <View style={[s.categoryPill, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                            <Text style={[s.categoryText, { color: tone.fg }]}>{presentation.category}</Text>
                          </View>
                          {!item.isRead && (
                            <View style={s.newPill}>
                              <View style={s.newDot} />
                              <Text style={s.newText}>New</Text>
                            </View>
                          )}
                        </View>

                        <Text style={s.alertTitle}>{presentation.title}</Text>
                        <Text style={s.alertMessage}>{presentation.message}</Text>

                        <View style={s.alertFooter}>
                          <View style={s.timeRow}>
                            <Ionicons name="time-outline" size={14} color={appearanceColor(colors.mutedText, 'secondary')} />
                            <Text style={s.alertTime}>{formatAlertDateTime(item)}</Text>
                          </View>

                          {isPressable && (manpowerAction || presentation.actionable) ? (
                            <View style={s.actionCue}>
                              <Ionicons name={(manpowerAction ? 'create-outline' : presentation.actionIcon) as keyof typeof Ionicons.glyphMap} size={15} color={appearanceColor(colors.navy, 'text')} />
                              <Text style={s.actionCueText}>{manpowerAction ? 'Reply now' : presentation.actionLabel}</Text>
                              <Ionicons name="arrow-forward" size={15} color={appearanceColor(colors.navy, 'text')} />
                            </View>
                          ) : (
                            <Text style={s.awarenessText}>For your awareness</Text>
                          )}
                        </View>
                      </View>
                    </View>
                  </PremiumCard>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {tab === 'all' && hasMore && !loading && (
          <TouchableOpacity
            style={s.loadMoreButton}
            onPress={loadMore}
            activeOpacity={0.86}
            accessibilityRole="button"
            accessibilityLabel="Load older alerts"
          >
            <Text style={s.loadMoreText}>Load older alerts</Text>
            <Ionicons name="chevron-down" size={18} color={appearanceColor(colors.navy, 'text')} />
          </TouchableOpacity>
        )}
      </ScrollView>
      {manpowerRuntime.operational && MANPOWER_OPERATIONAL_UI_ENABLED && !session.isViewAsActive ? (
        <ManpowerReplySheet selection={manpowerReply} onClose={() => setManpowerReply(null)}
          onSaved={async (id) => { await markRead(id); await refresh(); }} />
      ) : null}
    </SafeAreaView>
  );
}

const baseScreenStyles = StyleSheet.create({
  hero: {
    minHeight: 282,
    borderRadius: 30,
    backgroundColor: colors.navy,
    overflow: 'hidden',
    padding: 20,
    marginBottom: 18,
    ...shadow.soft,
  },
  heroOrbTop: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: 'rgba(137,113,203,0.20)',
    right: -78,
    top: -96,
  },
  heroOrbBottom: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(59,83,165,0.24)',
    left: -82,
    bottom: -112,
  },
  heroRing: {
    position: 'absolute',
    width: 126,
    height: 126,
    borderRadius: 63,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.10)',
    right: 22,
    top: 86,
  },
  heroTopRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  heroBackBtn: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadCounter: {
    minHeight: 42,
    borderRadius: 18,
    paddingHorizontal: 13,
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  unreadCounterText: { color: '#E9F0F9', fontSize: 12, fontWeight: '900' },
  unreadCounterDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.coral },
  heroBody: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 20 },
  heroCopy: { flex: 1, minWidth: 0 },
  heroEyebrow: { color: '#FFB4A9', fontSize: 11.5, letterSpacing: 1.05, fontWeight: '900' },
  heroTitle: { color: '#fff', fontSize: 34, lineHeight: 38, fontWeight: '900', marginTop: 6 },
  heroSubtitle: { color: 'rgba(235,241,249,0.82)', fontSize: 13.5, lineHeight: 19.5, fontWeight: '700', marginTop: 8, maxWidth: 310 },
  heroVisual: { width: 94, height: 94, alignItems: 'center', justifyContent: 'center' },
  heroBellTile: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: '#FFF6F0',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.38)',
  },
  heroMiniTileA: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 11,
    backgroundColor: '#EAF7EF',
    alignItems: 'center',
    justifyContent: 'center',
    left: 0,
    bottom: 3,
  },
  heroMiniTileB: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 11,
    backgroundColor: '#F1EDFF',
    alignItems: 'center',
    justifyContent: 'center',
    right: 0,
    top: 2,
  },
  heroDigest: {
    minHeight: 58,
    marginTop: 18,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.11)',
  },
  heroDigestIcon: { width: 34, height: 34, borderRadius: 13, backgroundColor: 'rgba(74,177,124,0.13)', alignItems: 'center', justifyContent: 'center' },
  heroDigestLabel: { color: '#AEE8CE', fontSize: 9.5, letterSpacing: 0.8, fontWeight: '900' },
  heroDigestText: { color: '#fff', fontSize: 12.5, lineHeight: 17, fontWeight: '800', marginTop: 2 },

  segmentedControl: {
    flexDirection: 'row',
    padding: 5,
    borderRadius: 24,
    backgroundColor: '#FFF8EF',
    borderWidth: 1,
    borderColor: colors.lightBorder,
    marginBottom: 18,
    ...shadow.soft,
  },
  segmentButton: { flex: 1, minHeight: 52, borderRadius: 19, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  segmentButtonActive: { backgroundColor: colors.navy, ...shadow.soft },
  segmentText: { color: colors.mutedText, fontSize: 14, fontWeight: '900' },
  segmentTextActive: { color: '#fff' },
  segmentCount: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.coralSoft },
  segmentCountActive: { backgroundColor: colors.coral },
  segmentCountText: { color: colors.coral, fontSize: 11, fontWeight: '900' },
  segmentCountTextActive: { color: colors.navy },

  infoBanner: { minHeight: 54, borderRadius: 18, backgroundColor: colors.blueSoft, borderWidth: 1, borderColor: 'rgba(50,104,184,0.18)', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 14 },
  infoIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  infoText: { flex: 1, color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '700' },
  errorCard: { minHeight: 72, borderRadius: 20, backgroundColor: colors.redSoft, borderWidth: 1, borderColor: 'rgba(191,66,66,0.18)', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 14 },
  errorIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  errorTitle: { color: colors.text, fontSize: 13, fontWeight: '900' },
  errorText: { color: colors.mutedText, fontSize: 11.5, lineHeight: 16, fontWeight: '700', marginTop: 2 },
  retryButton: { minHeight: 44, paddingHorizontal: 14, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  retryText: { color: colors.red, fontSize: 12, fontWeight: '900' },

  sectionHead: { minHeight: 54, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 10, paddingHorizontal: 2 },
  sectionEyebrow: { color: colors.coral, fontSize: 10.5, letterSpacing: 0.85, fontWeight: '900' },
  sectionTitle: { color: colors.text, fontSize: 22, lineHeight: 27, fontWeight: '900', marginTop: 3 },
  sectionMeta: { color: colors.mutedText, fontSize: 11.5, fontWeight: '800', paddingBottom: 3 },

  alertStack: { gap: 12 },
  alertCard: { borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', padding: 16 },
  unreadCard: { borderColor: 'rgba(244,116,99,0.42)', backgroundColor: '#FFFCFA' },
  focusedCard: { borderColor: colors.blue, borderWidth: 1.5 },
  alertRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  alertIcon: { width: 50, height: 50, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  alertContent: { flex: 1, minWidth: 0 },
  metaRow: { minHeight: 26, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  categoryPill: { minHeight: 25, paddingHorizontal: 9, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  categoryText: { fontSize: 9.8, letterSpacing: 0.45, fontWeight: '900', textTransform: 'uppercase' },
  newPill: { minHeight: 25, paddingHorizontal: 9, borderRadius: 999, backgroundColor: '#FFF0EB', flexDirection: 'row', alignItems: 'center', gap: 5 },
  newDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.coral },
  newText: { color: colors.coral, fontSize: 10, fontWeight: '900' },
  alertTitle: { color: colors.text, fontSize: 16.5, lineHeight: 21, fontWeight: '900', marginTop: 9 },
  alertMessage: { color: colors.mutedText, fontSize: 13.2, lineHeight: 19.5, fontWeight: '700', marginTop: 5 },
  alertFooter: { minHeight: 34, marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  alertTime: { color: colors.mutedText, fontSize: 11.3, fontWeight: '800' },
  actionCue: { minHeight: 34, paddingHorizontal: 10, borderRadius: 13, backgroundColor: '#F5F7FA', flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionCueText: { color: colors.navy, fontSize: 11.3, fontWeight: '900' },
  awarenessText: { color: colors.mutedText, fontSize: 10.8, fontWeight: '800' },

  emptyCard: { minHeight: 220, borderRadius: 28, borderWidth: 1, borderColor: colors.lightBorder, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 28, ...shadow.soft },
  emptyVisual: { width: 66, height: 66, borderRadius: 24, backgroundColor: '#F5F8FB', alignItems: 'center', justifyContent: 'center', marginBottom: 15 },
  emptyTitle: { color: colors.text, fontSize: 19, fontWeight: '900', textAlign: 'center' },
  emptyText: { color: colors.mutedText, fontSize: 12.5, lineHeight: 18.5, fontWeight: '700', textAlign: 'center', marginTop: 7, maxWidth: 310 },

  loadingStack: { gap: 12 },
  skeletonCard: { minHeight: 144, borderRadius: 24, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, padding: 16, flexDirection: 'row', gap: 12, ...shadow.soft },
  skeletonIcon: { width: 50, height: 50, borderRadius: 18, backgroundColor: '#F0F2F5' },
  skeletonLine: { height: 10, borderRadius: 6, backgroundColor: '#EEF1F4', marginTop: 8 },
  skeletonLineStrong: { height: 13, marginTop: 12, backgroundColor: '#E6EAF0' },

  loadMoreButton: { minHeight: 50, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.lightBorder, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 14, ...shadow.soft },
  loadMoreText: { color: colors.navy, fontSize: 12.5, fontWeight: '900' },
});
const s = baseScreenStyles;
