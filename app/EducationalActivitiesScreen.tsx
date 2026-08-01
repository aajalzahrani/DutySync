import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from './DutySyncUI';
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
  EducationalLoading,
  EducationalTabs,
  educationalStyles,
} from './educationalActivities/EducationalActivitiesUI';
import { startPerformancePhase } from './performance/performanceLogger';

type LoadState = 'idle' | 'loading' | 'refreshing' | 'success' | 'empty' | 'error';

export default function EducationalActivitiesScreen({ navigation, route }: any) {
  const session = useAppSession();
  const user = session.currentUser || route?.params?.user || {};
  const initialCacheRef = useRef<ReturnType<typeof peekEducationalActivitiesCache> | null>(null);
  if (!initialCacheRef.current) initialCacheRef.current = peekEducationalActivitiesCache(user);
  const initialCache = initialCacheRef.current;
  const [activeTab, setActiveTab] = useState('available');
  const [available, setAvailable] = useState<EducationalSession[]>(initialCache.available?.sessions || []);
  const availableRef = useRef<EducationalSession[]>(initialCache.available?.sessions || []);
  const [availableCursor, setAvailableCursor] = useState<EducationalAvailableCursor | null>(initialCache.available?.nextCursor || null);
  const [loadingMoreAvailable, setLoadingMoreAvailable] = useState(false);
  const [bookings, setBookings] = useState<EducationalBooking[]>(initialCache.bookings || []);
  const bookingsRef = useRef<EducationalBooking[]>(initialCache.bookings || []);
  const [bookingsLoaded, setBookingsLoaded] = useState(false);
  const [speakerActivities, setSpeakerActivities] = useState<EducationalActivity[]>(initialCache.speakerActivities || []);
  const speakerActivitiesRef = useRef<EducationalActivity[]>(initialCache.speakerActivities || []);
  const [availableState, setAvailableState] = useState<LoadState>(availableRef.current.length ? 'success' : 'loading');
  const [bookingsState, setBookingsState] = useState<LoadState>(bookingsRef.current.length ? 'success' : 'idle');
  const [speakerState, setSpeakerState] = useState<LoadState>(speakerActivitiesRef.current.length ? 'success' : 'loading');
  const [refreshing, setRefreshing] = useState(false);
  const [availableError, setAvailableError] = useState('');
  const [bookingsError, setBookingsError] = useState('');
  const [speakerError, setSpeakerError] = useState('');
  const mountedRef = useRef(true);
  const loadSequenceRef = useRef(0);
  const bookingsSequenceRef = useRef(0);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const lastLoadStartedAtRef = useRef(0);

  const load = useCallback(async (force = false) => {
    const requestSequence = ++loadSequenceRef.current;
    const isCurrent = () => mountedRef.current && requestSequence === loadSequenceRef.current;
    const performance = startPerformancePhase('educational-activities', force ? 'refresh' : 'initial-load');
    setAvailableError('');
    setSpeakerError('');
    if (!availableRef.current.length) setAvailableState('loading');
    if (!speakerActivitiesRef.current.length) setSpeakerState('loading');
    const [availableResult, speakerResult] = await Promise.allSettled([
      loadAvailableEducationalSessions(user, { force }),
      loadSpeakerEducationalActivities(user, force),
    ]);
    if (!isCurrent()) {
      performance.failure({ code: 'stale-response' });
      return;
    }
    if (availableResult.status === 'fulfilled') {
      const nextAvailablePage = availableResult.value;
      availableRef.current = nextAvailablePage.sessions;
      setAvailable(nextAvailablePage.sessions);
      setAvailableCursor(nextAvailablePage.nextCursor);
      setAvailableState(nextAvailablePage.sessions.length ? 'success' : 'empty');
    } else {
      const message = availableResult.reason?.message || 'Unable to load Educational Activities.';
      setAvailableError(message);
      setAvailableState(availableRef.current.length ? 'success' : 'error');
    }
    if (speakerResult.status === 'fulfilled') {
      speakerActivitiesRef.current = speakerResult.value;
      setSpeakerActivities(speakerResult.value);
      setSpeakerState(speakerResult.value.length ? 'success' : 'empty');
    } else {
      setSpeakerError(speakerResult.reason?.message || 'Speaker Activities are unavailable.');
      setSpeakerState(speakerActivitiesRef.current.length ? 'success' : 'error');
    }
    if (bookingsLoaded) {
      setBookingsError('');
      if (!bookingsRef.current.length) setBookingsState('loading');
      try {
        const nextBookings = await loadMyEducationalBookings(user, force);
        if (!isCurrent()) return;
        bookingsRef.current = nextBookings;
        setBookings(nextBookings);
        setBookingsState(nextBookings.length ? 'success' : 'empty');
      } catch (loadError: any) {
        if (!isCurrent()) return;
        setBookingsError(loadError?.message || 'Bookings are unavailable.');
        setBookingsState(bookingsRef.current.length ? 'success' : 'error');
      }
    }
    if (isCurrent()) {
      setRefreshing(false);
      const failedResult = availableResult.status === 'rejected'
        ? availableResult
        : speakerResult.status === 'rejected'
          ? speakerResult
          : null;
      if (failedResult) performance.failure(failedResult.reason);
      else performance.success({ available: availableRef.current.length, speaker: speakerActivitiesRef.current.length });
    }
  }, [
    bookingsLoaded,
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

  const loadMoreAvailable = useCallback(async () => {
    if (!availableCursor || loadingMoreAvailable) return;
    setLoadingMoreAvailable(true);
    try {
      const excludedActivityIds = Array.from(new Set(available.map((item) => item.activityId)));
      const page = await loadAvailableEducationalSessions(user, {
        cursor: availableCursor,
        excludedActivityIds,
      });
      setAvailable((current) => {
        const seen = new Set(current.map((item) => item.activityId));
        return [...current, ...page.sessions.filter((item) => !seen.has(item.activityId))];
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
    void requestLoad();
    const unsubscribe = navigation.addListener('focus', () => { void requestLoad(); });
    return () => {
      mountedRef.current = false;
      loadSequenceRef.current += 1;
      bookingsSequenceRef.current += 1;
      unsubscribe();
    };
  }, [navigation, requestLoad]);

  const tabs = useMemo(() => [
    { key: 'available', label: 'Available' },
    { key: 'bookings', label: 'My Bookings' },
    { key: 'speaker', label: 'Speaker Activities' },
    { key: 'completed', label: 'Completed' },
  ], []);

  useEffect(() => {
    if (!['bookings', 'completed'].includes(activeTab) || bookingsLoaded) return;
    setBookingsLoaded(true);
    setBookingsError('');
    if (!bookingsRef.current.length) setBookingsState('loading');
    const requestSequence = ++bookingsSequenceRef.current;
    const performance = startPerformancePhase('educational-activities', 'bookings-load');
    loadMyEducationalBookings(user)
      .then((items) => {
        if (!mountedRef.current || requestSequence !== bookingsSequenceRef.current) return;
        bookingsRef.current = items;
        setBookings(items);
        setBookingsState(items.length ? 'success' : 'empty');
        performance.success({ bookings: items.length });
      })
      .catch((loadError) => {
        if (!mountedRef.current || requestSequence !== bookingsSequenceRef.current) return;
        performance.failure(loadError);
        setBookingsError(loadError?.message || 'Bookings are unavailable.');
        setBookingsState(bookingsRef.current.length ? 'success' : 'error');
      });
  }, [activeTab, bookingsLoaded, user?.employeeId, user?.employeeIdNormalized]);

  const availableActivities = useMemo(() => groupAvailableEducationalSessions(available), [available]);
  const activeBookings = bookings.filter(isEducationalBookingActive);
  const completedBookings = bookings.filter(isEducationalBookingCompleted);
  const speakerUpcoming = speakerActivities.filter((activity) =>
    ['published', 'booking_closed', 'in_progress'].includes(activity.status),
  );
  const speakerCompleted = speakerActivities.filter((activity) => activity.status === 'completed');

  function openAvailableActivity(item: AvailableEducationalActivity) {
    navigation.navigate('EducationalActivityDetails', {
      user,
      activityId: item.activityId,
      sessionId: item.nextSession.id,
    });
  }

  function openBooking(item: EducationalBooking) {
    navigation.navigate('EducationalActivityDetails', { user, activityId: item.activityId, sessionId: item.sessionId, bookingId: item.id });
  }

  function openSpeaker(item: EducationalActivity) {
    navigation.navigate('EducationalActivityManagementDetails', { user, activityId: item.id, speakerMode: true });
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={educationalStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void requestLoad(true); }} />}
      >
        <AppHeader
          title="Educational Activities"
          subtitle="Sessions and attendance"
          user={user}
          navigation={navigation}
          showBack
        />
        <EducationalTabs tabs={tabs} active={activeTab} onChange={setActiveTab} />
        {activeTab === 'available' && (
          <>
            {availableState === 'loading' || availableState === 'refreshing'
              ? <EducationalLoading />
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
            ? <EducationalLoading />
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
                ? <EducationalLoading />
                : speakerState === 'error'
                  ? <EducationalErrorState message={speakerError} onRetry={() => void requestLoad(true)} />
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
                ? <EducationalLoading />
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
