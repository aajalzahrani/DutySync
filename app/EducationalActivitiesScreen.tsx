import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, RefreshControl, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from './DutySyncUI';
import { APP_HOME_FALLBACK } from './navigation/navigationBackPolicy';
import { useAppSession } from './session/AppSessionContext';
import {
  loadAvailableEducationalSessions,
  loadMyEducationalBookings,
  loadSpeakerEducationalActivities,
  peekEducationalActivitiesCache,
} from './educationalActivities/educationalActivityService';
import {
  groupAvailableEducationalSessions,
  isEducationalBookingActive,
  isEducationalBookingCompleted,
} from './educationalActivities/educationalActivityDomain';
import {
  EducationalActivity,
  AvailableEducationalActivity,
  EducationalBooking,
  EducationalAvailableCursor,
  EducationalSession,
} from './educationalActivities/educationalActivityTypes';
import {
  EducationalActivityCard,
  EducationalButton,
  EducationalEmpty,
  EducationalErrorState,
  EducationalHubSkeleton,
  EducationalStudioEntryCard,
  EducationalTabs,
  educationalStyles,
} from './educationalActivities/EducationalActivitiesUI';
import { canSeeEducationalManagementEntry } from './educationalActivities/educationalActivityGovernance';
import { startPerformancePhase } from './performance/performanceLogger';

type LoadState = 'idle' | 'loading' | 'refreshing' | 'success' | 'empty' | 'error';
type EducationalTab = 'available' | 'bookings' | 'speaker' | 'completed';

function educationalInitialTab(value: any): EducationalTab {
  return ['available', 'bookings', 'speaker', 'completed'].includes(String(value || ''))
    ? value as EducationalTab
    : 'available';
}

export default function EducationalActivitiesScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.viewerUser || session.currentUser || route?.params?.user || {};
  const initialCacheRef = useRef<ReturnType<typeof peekEducationalActivitiesCache> | null>(null);
  if (!initialCacheRef.current) initialCacheRef.current = peekEducationalActivitiesCache(user);
  const initialCache = initialCacheRef.current;
  const fromHome = route?.params?.fromHome === true;
  const prefetchBookings = route?.params?.prefetchBookings === true;
  const routeAvailablePreview = Array.isArray(route?.params?.availablePreview)
    ? route.params.availablePreview as EducationalSession[]
    : [];
  const routeBookingPreview = route?.params?.bookingPreview
    && typeof route.params.bookingPreview === 'object'
    ? route.params.bookingPreview as EducationalBooking
    : null;
  const initialAvailable = initialCache.available?.sessions?.length
    ? initialCache.available.sessions
    : routeAvailablePreview;
  const initialBookings = initialCache.bookings
    || (routeBookingPreview ? [routeBookingPreview] : []);
  const [activeTab, setActiveTab] = useState<EducationalTab>(() => educationalInitialTab(route?.params?.initialTab));
  const [available, setAvailable] = useState<EducationalSession[]>(initialAvailable);
  const availableRef = useRef<EducationalSession[]>(initialAvailable);
  const [availableCursor, setAvailableCursor] = useState<EducationalAvailableCursor | null>(initialCache.available?.nextCursor || null);
  const [loadingMoreAvailable, setLoadingMoreAvailable] = useState(false);
  const [bookings, setBookings] = useState<EducationalBooking[]>(initialBookings);
  const bookingsRef = useRef<EducationalBooking[]>(initialBookings);
  const [bookingsLoaded, setBookingsLoaded] = useState(!!initialCache.bookings);
  const [speakerActivities, setSpeakerActivities] = useState<EducationalActivity[]>(initialCache.speakerActivities || []);
  const speakerActivitiesRef = useRef<EducationalActivity[]>(initialCache.speakerActivities || []);
  const [speakerLoaded, setSpeakerLoaded] = useState(!!initialCache.speakerActivities);
  const [availableState, setAvailableState] = useState<LoadState>(availableRef.current.length ? 'success' : 'loading');
  const [bookingsState, setBookingsState] = useState<LoadState>(bookingsRef.current.length ? 'success' : 'idle');
  const [speakerState, setSpeakerState] = useState<LoadState>(speakerActivitiesRef.current.length ? 'success' : 'idle');
  const [refreshing, setRefreshing] = useState(false);
  const [availableError, setAvailableError] = useState('');
  const [bookingsError, setBookingsError] = useState('');
  const [speakerError, setSpeakerError] = useState('');
  const mountedRef = useRef(true);
  const loadSequenceRef = useRef(0);
  const bookingsSequenceRef = useRef(0);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const lastLoadStartedAtRef = useRef(0);
  const speakerSequenceRef = useRef(0);
  const homePreviewAttemptedRef = useRef(routeAvailablePreview.length > 0);
  const canManageEducation = canSeeEducationalManagementEntry(user?.role);

  const load = useCallback(async (force = false) => {
    const requestSequence = ++loadSequenceRef.current;
    const isCurrent = () => mountedRef.current && requestSequence === loadSequenceRef.current;
    const performance = startPerformancePhase('educational-activities', force ? 'refresh' : 'initial-load');
    setAvailableError('');
    if (!availableRef.current.length) setAvailableState(force ? 'refreshing' : 'loading');
    try {
      const nextAvailablePage = await loadAvailableEducationalSessions(user, { force });
      if (!isCurrent()) {
        performance.failure({ code: 'stale-response' });
        return;
      }
      availableRef.current = nextAvailablePage.sessions;
      setAvailable(nextAvailablePage.sessions);
      setAvailableCursor(nextAvailablePage.nextCursor);
      setAvailableState(nextAvailablePage.sessions.length ? 'success' : 'empty');
      performance.success({ available: nextAvailablePage.sessions.length });
    } catch (loadError: any) {
      if (!isCurrent()) return;
      performance.failure(loadError);
      setAvailableError(loadError?.message || 'Unable to load Educational Activities.');
      setAvailableState(availableRef.current.length ? 'success' : 'error');
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }, [
    user?.authUid,
    user?.employeeDocumentId,
    user?.employeeIdExact,
    user?.employeeId,
    user?.employeeIdNormalized,
    user?.role,
  ]);

  const requestLoad = useCallback((force = false) => {
    const now = Date.now();
    if (loadInFlightRef.current) return loadInFlightRef.current;
    if (!force && now - lastLoadStartedAtRef.current < 15 * 1000) return Promise.resolve();
    lastLoadStartedAtRef.current = now;
    const promise = load(force);
    loadInFlightRef.current = promise;
    void promise.finally(() => {
      if (loadInFlightRef.current === promise) loadInFlightRef.current = null;
    });
    return promise;
  }, [load]);

  const loadBookingsForTab = useCallback(async (force = false) => {
    setBookingsLoaded(true);
    setBookingsError('');
    if (!bookingsRef.current.length) setBookingsState(force ? 'refreshing' : 'loading');
    const requestSequence = ++bookingsSequenceRef.current;
    const performance = startPerformancePhase('educational-activities', 'bookings-load');
    try {
      const items = await loadMyEducationalBookings(user, force);
      if (!mountedRef.current || requestSequence !== bookingsSequenceRef.current) return;
      bookingsRef.current = items;
      setBookings(items);
      setBookingsState(items.length ? 'success' : 'empty');
      performance.success({ bookings: items.length });
    } catch (loadError: any) {
      if (!mountedRef.current || requestSequence !== bookingsSequenceRef.current) return;
      performance.failure(loadError);
      setBookingsError(loadError?.message || 'Bookings are unavailable.');
      setBookingsState(bookingsRef.current.length ? 'success' : 'error');
    }
  }, [
    user?.authUid,
    user?.employeeDocumentId,
    user?.employeeIdExact,
    user?.employeeId,
    user?.employeeIdNormalized,
  ]);

  const loadSpeakerForTab = useCallback(async (force = false) => {
    setSpeakerLoaded(true);
    setSpeakerError('');
    if (!speakerActivitiesRef.current.length) setSpeakerState(force ? 'refreshing' : 'loading');
    const requestSequence = ++speakerSequenceRef.current;
    const performance = startPerformancePhase('educational-activities', 'speaker-load');
    try {
      const items = await loadSpeakerEducationalActivities(user, force);
      if (!mountedRef.current || requestSequence !== speakerSequenceRef.current) return;
      speakerActivitiesRef.current = items;
      setSpeakerActivities(items);
      setSpeakerState(items.length ? 'success' : 'empty');
      performance.success({ speaker: items.length });
    } catch (loadError: any) {
      if (!mountedRef.current || requestSequence !== speakerSequenceRef.current) return;
      performance.failure(loadError);
      setSpeakerError(loadError?.message || 'Speaker Activities are unavailable.');
      setSpeakerState(speakerActivitiesRef.current.length ? 'success' : 'error');
    }
  }, [
    user?.authUid,
    user?.employeeDocumentId,
    user?.employeeIdExact,
    user?.employeeId,
    user?.employeeIdNormalized,
  ]);

  const loadMoreAvailable = useCallback(async () => {
    if (!availableCursor || loadingMoreAvailable) return;
    setLoadingMoreAvailable(true);
    try {
      const excludedActivityIds: string[] = Array.from(new Set<string>(available.map((item) => item.activityId)));
      const page = await loadAvailableEducationalSessions(user, {
        cursor: availableCursor,
        excludedActivityIds,
      });
      setAvailable((current) => {
        const seen = new Set(current.map((item) => item.activityId));
        const next = [...current, ...page.sessions.filter((item) => !seen.has(item.activityId))];
        availableRef.current = next;
        return next;
      });
      setAvailableCursor(page.nextCursor);
    } catch (loadError: any) {
      setAvailableError(loadError?.message || 'More activities are unavailable.');
    } finally {
      setLoadingMoreAvailable(false);
    }
  }, [available, availableCursor, loadingMoreAvailable, user?.employeeId, user?.employeeIdNormalized, user?.role]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      bookingsSequenceRef.current += 1;
      speakerSequenceRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const requestedTab = educationalInitialTab(route?.params?.initialTab);
    setActiveTab((current) => current === requestedTab ? current : requestedTab);
  }, [route?.params?.initialTab]);

  const loadVisibleAvailable = useCallback(async () => {
    if (activeTab !== 'available') return;
    if (fromHome && !availableRef.current.length && !homePreviewAttemptedRef.current) {
      homePreviewAttemptedRef.current = true;
      try {
        const preview = await loadAvailableEducationalSessions(user, { home: true });
        if (mountedRef.current && !availableRef.current.length) {
          availableRef.current = preview.sessions;
          setAvailable(preview.sessions);
          setAvailableCursor(preview.nextCursor);
          setAvailableState(preview.sessions.length ? 'success' : 'empty');
        }
      } catch {
        // The full hub request below remains the authoritative fallback.
      }
    }
    if (availableRef.current.length) {
      const task = InteractionManager.runAfterInteractions(() => { void requestLoad(); });
      return () => task.cancel();
    }
    void requestLoad();
    return undefined;
  }, [
    activeTab,
    fromHome,
    requestLoad,
    user?.authUid,
    user?.employeeDocumentId,
    user?.employeeIdExact,
    user?.employeeId,
    user?.employeeIdNormalized,
    user?.role,
  ]);

  useEffect(() => {
    let cancelled = false;
    let cancelScheduled: (() => void) | undefined;
    const start = async () => {
      const cleanup = await loadVisibleAvailable();
      if (cancelled) cleanup?.();
      else cancelScheduled = cleanup;
    };
    void start();
    const unsubscribe = navigation.addListener('focus', () => { void loadVisibleAvailable(); });
    return () => {
      cancelled = true;
      cancelScheduled?.();
      unsubscribe?.();
    };
  }, [loadVisibleAvailable, navigation]);

  const tabs = useMemo(() => [
    { key: 'available', label: 'Available' },
    { key: 'bookings', label: 'My Bookings' },
    { key: 'speaker', label: 'Speaker' },
    { key: 'completed', label: 'Completed' },
  ], []);

  useEffect(() => {
    if (bookingsLoaded) return;
    if (['bookings', 'completed'].includes(activeTab)) {
      void loadBookingsForTab();
      return;
    }
    if (!prefetchBookings) return;
    const task = InteractionManager.runAfterInteractions(() => {
      if (mountedRef.current && !bookingsLoaded) void loadBookingsForTab();
    });
    return () => task.cancel();
  }, [activeTab, bookingsLoaded, loadBookingsForTab, prefetchBookings]);

  useEffect(() => {
    if (activeTab !== 'speaker' || speakerLoaded) return;
    void loadSpeakerForTab();
  }, [activeTab, loadSpeakerForTab, speakerLoaded]);

  const refreshActiveTab = useCallback(async () => {
    setRefreshing(true);
    try {
      if (activeTab === 'available') await requestLoad(true);
      else if (activeTab === 'speaker') await loadSpeakerForTab(true);
      else await loadBookingsForTab(true);
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [activeTab, loadBookingsForTab, loadSpeakerForTab, requestLoad]);

  const availableActivities = useMemo(() => groupAvailableEducationalSessions(available), [available]);
  const activeBookings = groupedEducationalBookings(bookings, 'active');
  const completedBookings = groupedEducationalBookings(bookings, 'completed');
  const speakerUpcoming = speakerActivities.filter((activity) =>
    ['published', 'booking_closed', 'in_progress'].includes(activity.status),
  );
  const speakerCompleted = speakerActivities.filter((activity) => activity.status === 'completed');

  function openAvailableActivity(item: AvailableEducationalActivity) {
    navigation.navigate('EducationalActivityDetails', {
      user,
      activityId: item.activityId,
      sessionId: item.nextSession.id,
      activityPreview: {
        id: item.activityId,
        title: item.title,
        activityType: item.activityType,
        structureMode: item.structureMode,
        registrationMode: item.registrationMode,
        deliveryMode: item.deliveryMode,
        startDateKey: item.startDateKey,
        endDateKey: item.endDateKey,
        status: item.nextSession.activityStatus,
      },
      sessionPreview: item.nextSession,
    });
  }

  function openBooking(item: EducationalBooking) {
    navigation.navigate('EducationalActivityDetails', {
      user,
      activityId: item.activityId,
      sessionId: item.sessionId,
      bookingId: item.id,
      activityPreview: {
        id: item.activityId,
        title: item.activityTitle,
        activityType: item.activityType,
        structureMode: item.structureMode,
        status: item.activityStatus,
      },
      bookingPreview: item,
    });
  }

  function openSpeaker(item: EducationalActivity) {
    navigation.navigate('EducationalActivityManagementDetails', { user, activityId: item.id, speakerMode: true });
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={educationalStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refreshActiveTab()} />}
      >
        <AppHeader
          title="Educational Activities"
          subtitle="Sessions and attendance"
          user={user}
          navigation={navigation}
          showBack
          backFallback={APP_HOME_FALLBACK}
        />
        {canManageEducation && (
          <EducationalStudioEntryCard
            onPress={() => navigation.navigate('EducationalActivityManagement', { user })}
          />
        )}
        <EducationalTabs
          tabs={tabs}
          active={activeTab}
          onChange={(key) => setActiveTab(educationalInitialTab(key))}
        />
        {activeTab === 'available' && (
          <>
            {availableState === 'loading' || availableState === 'refreshing'
              ? <EducationalHubSkeleton />
              : availableState === 'error'
                ? <EducationalErrorState message={availableError} onRetry={() => void requestLoad(true)} />
                : availableState === 'empty'
                  ? <EducationalEmpty title="No available activities" />
                  : (
                    <>
                      {!!availableError && <Text style={educationalStyles.error}>{availableError}</Text>}
                      {availableActivities.map((item) => (
                        <EducationalActivityCard
                          key={item.activityId}
                          availableActivity={item}
                          onPress={() => openAvailableActivity(item)}
                        />
                      ))}
                    </>
                  )}
            {activeTab === 'available' && !!availableCursor && (
              <EducationalButton
                title={loadingMoreAvailable ? 'Loading...' : 'Load More'}
                onPress={() => void loadMoreAvailable()}
                disabled={loadingMoreAvailable}
                secondary
              />
            )}
          </>
        )}
        {activeTab === 'bookings' && (
          bookingsState === 'loading' || bookingsState === 'refreshing'
            ? <EducationalHubSkeleton />
            : bookingsState === 'error'
              ? <EducationalErrorState message={bookingsError} onRetry={() => {
                setBookingsLoaded(false);
                setBookingsState('idle');
              }} />
              : activeBookings.length
                ? activeBookings.map((item) => <EducationalActivityCard key={item.id} booking={item} onPress={() => openBooking(item)} />)
                : <EducationalEmpty title="No upcoming bookings" />
        )}
            {activeTab === 'speaker' && (
              speakerState === 'loading' || speakerState === 'refreshing'
                ? <EducationalHubSkeleton />
                : speakerState === 'error'
                  ? <EducationalErrorState message={speakerError} onRetry={() => void loadSpeakerForTab(true)} />
                  : (
                    <>
                <Text style={educationalStyles.sectionTitle}>Upcoming and Active</Text>
                {speakerUpcoming.length
                  ? speakerUpcoming.map((item) => <EducationalActivityCard
                    key={item.id}
                    activity={item}
                    onPress={() => openSpeaker(item)}
                    footer={<Text style={[educationalStyles.muted, { marginTop: 10 }]}>
                      {item.assignment === 'speaker_organizer' ? 'Speaker & Organizer' : item.assignment === 'organizer' ? 'Organizer' : 'Speaker'}
                    </Text>}
                  />)
                  : <EducationalEmpty title="No upcoming assigned activities" />}
                {!!speakerCompleted.length && (
                  <>
                    <Text style={educationalStyles.sectionTitle}>Completed</Text>
                    {speakerCompleted.map((item) => <EducationalActivityCard
                      key={item.id}
                      activity={item}
                      onPress={() => openSpeaker(item)}
                      footer={<Text style={[educationalStyles.muted, { marginTop: 10 }]}>
                        {item.assignment === 'speaker_organizer' ? 'Speaker & Organizer' : item.assignment === 'organizer' ? 'Organizer' : 'Speaker'}
                      </Text>}
                    />)}
                  </>
                )}
                    </>
                  )
            )}
            {activeTab === 'completed' && (
              bookingsState === 'loading' || bookingsState === 'refreshing'
                ? <EducationalHubSkeleton />
                : bookingsState === 'error'
                  ? <EducationalErrorState message={bookingsError} onRetry={() => {
                    setBookingsLoaded(false);
                    setBookingsState('idle');
                  }} />
                  : completedBookings.length
                ? completedBookings.map((item) => <EducationalActivityCard key={item.id} booking={item} onPress={() => openBooking(item)} />)
                : <EducationalEmpty title="No completed activities" />
            )}
      </ScrollView>
    </SafeAreaView>
  );
}


function groupedEducationalBookings(
  bookings: EducationalBooking[],
  mode: 'active' | 'completed',
): EducationalBooking[] {
  const groups = new Map<string, EducationalBooking[]>();
  bookings.forEach((booking) => {
    const key = booking.enrollmentGroupId || `booking:${booking.id}`;
    const current = groups.get(key) || [];
    current.push(booking);
    groups.set(key, current);
  });
  return Array.from(groups.values()).flatMap((group) => {
    const course = group.some((item) => item.structureMode === 'multi_session_course');
    if (!course) {
      const item = group[0];
      const visible = mode === 'active'
        ? isEducationalBookingActive(item)
        : isEducationalBookingCompleted(item);
      return visible ? [item] : [];
    }
    const activityFinished = group.some((item) => ['completed', 'cancelled'].includes(item.activityStatus || ''));
    const hasActive = group.some((item) => isEducationalBookingActive(item));
    if (mode === 'active' && !activityFinished && hasActive) {
      const representative = [...group].sort((left, right) => {
        const leftTime = Date.parse(String(left.startsAt || '')) || 0;
        const rightTime = Date.parse(String(right.startsAt || '')) || 0;
        return leftTime - rightTime;
      }).find((item) => isEducationalBookingActive(item)) || group[0];
      return [representative];
    }
    if (mode === 'completed' && (activityFinished || !hasActive)) {
      const representative = [...group].sort((left, right) => {
        const leftTime = Date.parse(String(left.startsAt || '')) || 0;
        const rightTime = Date.parse(String(right.startsAt || '')) || 0;
        return rightTime - leftTime;
      })[0] || group[0];
      return [representative];
    }
    return [];
  });
}
