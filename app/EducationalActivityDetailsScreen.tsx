import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TextInput } from './components/AppearanceTextInput';
import { ActivityIndicator, Alert, Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from './icons/DutySyncIonicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader, FieldRow } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import {
  bookEducationalSession,
  cancelEducationalBooking,
  cancelEducationalEnrollment,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTimeRange,
  loadEducationalActivityBundle,
  registerEducationalCourse,
  submitEducationalAttendanceRequest,
  withdrawEducationalAttendanceRequest,
  toMillis,
} from './educationalActivities/educationalActivityService';
import { educationalCheckInState } from './educationalActivities/educationalAttendanceQr';
import {
  EDUCATIONAL_ATTENDANCE_LABELS,
  EDUCATIONAL_INSTRUCTION_OPTIONS,
  EDUCATIONAL_REQUEST_STATUS_LABELS,
} from './educationalActivities/educationalActivityDomain';
import { educationalPolicyDefaults } from './educationalActivities/educationalActivityPolicies';
import {
  EducationalActivity,
  EducationalAttendanceRequest,
  EducationalBooking,
  EducationalSession,
} from './educationalActivities/educationalActivityTypes';
import {
  EducationalButton,
  EducationalAlertModal,
  EducationalErrorState,
  EducationalLoading,
  useEducationalStyles,
} from './educationalActivities/EducationalActivitiesUI';

export default function EducationalActivityDetailsScreen({ navigation, route }: any) {
  const educationalStyles = useEducationalStyles();
  const appSession = useAppSession();
  const user = appSession.viewerUser || appSession.currentUser || route?.params?.user || {};
  const activityId = String(route?.params?.activityId || '');
  const targetSessionId = String(route?.params?.sessionId || '');
  const targetBookingId = String(route?.params?.bookingId || '');
  const activityPreview = route?.params?.activityPreview && typeof route.params.activityPreview === 'object'
    ? {
      speakers: [],
      externalSpeakers: [],
      instructionKeys: [],
      specificEmployees: [],
      audienceKeys: [],
      weekdays: [],
      specificDateKeys: [],
      timeSlots: [],
      excludedSessionKeys: [],
      ...route.params.activityPreview,
    } as EducationalActivity
    : null;
  const sessionPreview = route?.params?.sessionPreview && typeof route.params.sessionPreview === 'object'
    ? route.params.sessionPreview as EducationalSession
    : null;
  const bookingPreview = route?.params?.bookingPreview && typeof route.params.bookingPreview === 'object'
    ? route.params.bookingPreview as EducationalBooking
    : null;
  const [activity, setActivity] = useState<EducationalActivity | null>(activityPreview);
  const [sessions, setSessions] = useState<EducationalSession[]>(sessionPreview ? [sessionPreview] : []);
  const [bookings, setBookings] = useState<EducationalBooking[]>(bookingPreview ? [bookingPreview] : []);
  const [attendanceRequest, setAttendanceRequest] = useState<EducationalAttendanceRequest | null>(null);
  const [requestedSessionId, setRequestedSessionId] = useState('');
  const [requestReason, setRequestReason] = useState('');
  const [loading, setLoading] = useState(!activityPreview);
  const [refreshingDetails, setRefreshingDetails] = useState(!!activityPreview);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ title: string; message?: string } | null>(null);
  const activityLoadedRef = useRef(!!activityPreview);

  const load = useCallback(async (force = false) => {
    if (activityLoadedRef.current) setRefreshingDetails(true);
    else setLoading(true);
    try {
      setError('');
      const bundle = await loadEducationalActivityBundle(activityId, user, { force });
      activityLoadedRef.current = true;
      setActivity(bundle.activity);
      setSessions(bundle.sessions);
      setBookings(bundle.myBookings || (bundle.myBooking ? [bundle.myBooking] : []));
      setAttendanceRequest(bundle.myAttendanceRequest);
    } catch (loadError: any) {
      setError('This activity is unavailable right now. Please try again.');
    } finally {
      setLoading(false);
      setRefreshingDetails(false);
    }
  }, [activityId, user?.authUid, user?.employeeDocumentId, user?.employeeId, user?.employeeIdNormalized]);

  useFocusEffect(useCallback(() => {
    void load();
    return undefined;
  }, [load]));

  const policy = educationalPolicyDefaults(activity || {});
  const isCourse = policy.structureMode === 'multi_session_course';
  const activeBookings = useMemo(
    () => bookings.filter((item) => item.status !== 'cancelled'),
    [bookings],
  );
  const myBooking = activeBookings[0] || bookings[0];
  const activeBooking = activeBookings[0];
  const enrollmentGroupId = activeBookings.find((item) => item.enrollmentGroupId)?.enrollmentGroupId || '';
  const nowMs = Date.now();
  const futureSessions = sessions.filter((item) =>
    item.status === 'scheduled' && toMillis(item.startsAt) > nowMs,
  );
  const registrationOpenSessions = futureSessions.filter((item) => {
    const deadlineMs = toMillis(item.bookingDeadlineAt || activity?.bookingDeadline);
    return !deadlineMs || deadlineMs > nowMs;
  });
  const requiredRegistrationSessions = registrationOpenSessions.filter((item) => item.required !== false);
  const expectedRequiredSessionCount = isCourse
    ? Math.max(
      Number(activity?.requiredSessionCount || 0),
      sessions.filter((item) => item.required !== false && item.status !== 'cancelled').length,
    )
    : 0;
  const courseRegistrationWindowOpen = !isCourse
    || (requiredRegistrationSessions.length > 0
      && requiredRegistrationSessions.length === expectedRequiredSessionCount);
  const fullFutureSessions = registrationOpenSessions.filter(
    (item) => item.bookedCount >= item.capacity && (!isCourse || item.required !== false),
  );
  const regularSessionAvailable = registrationOpenSessions.some(
    (item) => item.bookedCount < item.capacity,
  );
  const courseHasFullRequiredSession = requiredRegistrationSessions.some(
    (item) => item.bookedCount >= item.capacity,
  );
  const courseCanRegister = isCourse
    && policy.registrationMode === 'self_booking'
    && courseRegistrationWindowOpen
    && !courseHasFullRequiredSession;
  const selectedRequestSession = fullFutureSessions.find((item) => item.id === requestedSessionId);
  const requestBlocked = attendanceRequest?.status === 'pending' || attendanceRequest?.status === 'approved';
  const requestEnabledByPolicy = policy.capacityPolicy === 'waitlist'
    || policy.capacityPolicy === 'approved_overbooking';
  const canRequestAttendance = !activeBooking
    && requestEnabledByPolicy
    && fullFutureSessions.length > 0
    && courseRegistrationWindowOpen
    && (isCourse || !regularSessionAvailable)
    && !requestBlocked
    && policy.registrationMode === 'self_booking';
  const previouslyRequestedSession = sessions.find((item) => item.id === attendanceRequest?.requestedSessionId);
  const approvedSession = sessions.find((item) => item.id === attendanceRequest?.approvedSessionId);
  const bookedSessionIds = useMemo(
    () => new Set(activeBookings.map((item) => item.sessionId)),
    [activeBookings],
  );
  const displayedSessions = useMemo(() => {
    if (!targetSessionId) return sessions;
    const target = sessions.find((item) => item.id === targetSessionId);
    return target ? [target, ...sessions.filter((item) => item.id !== targetSessionId)] : sessions;
  }, [sessions, targetSessionId]);

  useEffect(() => {
    if (selectedRequestSession || !fullFutureSessions.length) return;
    const routeSessionId = String(route?.params?.sessionId || '');
    setRequestedSessionId(
      fullFutureSessions.find((item) => item.id === routeSessionId)?.id || fullFutureSessions[0].id,
    );
  }, [fullFutureSessions, selectedRequestSession, route?.params?.sessionId]);

  async function book(session: EducationalSession) {
    setBusy(session.id);
    try {
      const result = await bookEducationalSession(activityId, session.id, user);
      const optimisticBooking: EducationalBooking = {
        id: String(result?.bookingId || `${activityId}_${session.id}`),
        activityId,
        sessionId: session.id,
        activityTitle: activity?.title || '',
        activityType: activity?.activityType || 'optional',
        sessionDateKey: session.sessionDateKey,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: 'booked',
        activityStatus: activity?.status || 'published',
        sessionStatus: session.status,
        attendanceStatus: 'not_recorded',
        bookingType: 'regular',
        structureMode: activity?.structureMode || 'repeated_offering',
      } as EducationalBooking;
      setBookings((current) => [optimisticBooking, ...current.filter((item) => item.id !== optimisticBooking.id)]);
      setSessions((current) => current.map((item) => item.id === session.id
        ? { ...item, bookedCount: Math.min(item.bookedCount + 1, item.capacity), hasRegularSeat: item.bookedCount + 1 < item.capacity }
        : item));
      setNotice({ title: 'Booking confirmed', message: 'Your seat is reserved.' });
      void load(true);
    } catch (bookingError: any) {
      setNotice({ title: 'Booking failed', message: 'This session could not be booked. Please try again.' });
    } finally {
      setBusy('');
    }
  }

  async function registerCourse() {
    setBusy('register_course');
    try {
      const result = await registerEducationalCourse(activityId, user);
      setNotice({
        title: result.createdBookingCount > 0 ? 'Course registration confirmed' : 'Already registered',
        message: `${Math.max(result.createdBookingCount || activeBookings.length, 0)} required session bookings are linked to this course.`,
      });
      void load(true);
    } catch (registrationError: any) {
      setNotice({ title: 'Course registration unavailable', message: 'Registration could not be completed. Please try again.' });
    } finally {
      setBusy('');
    }
  }

  function confirmCancel(booking: EducationalBooking) {
    Alert.alert('Cancel booking?', 'Your seat will become available to another employee.', [
      { text: 'Keep Booking', style: 'cancel' },
      {
        text: 'Cancel Booking',
        style: 'destructive',
        onPress: async () => {
          setBusy(booking.id);
          try {
            await cancelEducationalBooking(booking.id, user, activityId);
            setBookings((current) => current.map((item) => item.id === booking.id
              ? { ...item, status: 'cancelled', cancelledAt: new Date().toISOString() }
              : item));
            setSessions((current) => current.map((item) => item.id === booking.sessionId
              ? { ...item, bookedCount: Math.max(item.bookedCount - 1, 0), hasRegularSeat: true }
              : item));
            setNotice({ title: 'Booking cancelled' });
            void load(true);
          } catch (cancelError: any) {
            setNotice({ title: 'Could not cancel booking', message: 'Please try again.' });
          } finally {
            setBusy('');
          }
        },
      },
    ]);
  }

  function confirmCancelCourse() {
    if (!enrollmentGroupId) return;
    Alert.alert(
      'Cancel course registration?',
      'All future required session bookings in this course will be cancelled together.',
      [
        { text: 'Keep Registration', style: 'cancel' },
        {
          text: 'Cancel Registration',
          style: 'destructive',
          onPress: async () => {
            setBusy('cancel_course');
            try {
              await cancelEducationalEnrollment(enrollmentGroupId, user, activityId);
              const cancelledSessionIds = new Set(activeBookings
                .filter((item) => item.enrollmentGroupId === enrollmentGroupId)
                .map((item) => item.sessionId));
              setBookings((current) => current.map((item) => item.enrollmentGroupId === enrollmentGroupId
                ? { ...item, status: 'cancelled', cancelledAt: new Date().toISOString() }
                : item));
              setSessions((current) => current.map((item) => cancelledSessionIds.has(item.id)
                ? { ...item, bookedCount: Math.max(item.bookedCount - 1, 0), hasRegularSeat: true }
                : item));
              setNotice({ title: 'Course registration cancelled' });
              void load(true);
            } catch (cancelError: any) {
              setNotice({ title: 'Could not cancel course registration', message: 'Please try again.' });
            } finally {
              setBusy('');
            }
          },
        },
      ],
    );
  }

  async function requestAttendance() {
    if (!selectedRequestSession) {
      Alert.alert('Select a session');
      return;
    }
    setBusy('request');
    try {
      const result = await submitEducationalAttendanceRequest(activityId, selectedRequestSession.id, requestReason, user);
      setAttendanceRequest({
        id: String(result?.requestId || ''),
        activityId,
        status: 'pending',
        requestType: policy.capacityPolicy === 'waitlist' ? 'waitlist' : 'extra_capacity',
        requestedSessionId: selectedRequestSession.id,
        preferredSessionIds: [selectedRequestSession.id],
        reason: requestReason,
      } as EducationalAttendanceRequest);
      setNotice({
        title: policy.capacityPolicy === 'waitlist' ? 'Added to waitlist' : 'Request sent',
        message: isCourse
          ? 'Approval confirms registration for every required course session.'
          : undefined,
      });
      setRequestReason('');
      void load(true);
    } catch (requestError: any) {
      setNotice({ title: 'Request unavailable', message: 'Please try again.' });
    } finally {
      setBusy('');
    }
  }

  async function withdrawRequest() {
    if (!attendanceRequest) return;
    setBusy('withdraw_request');
    try {
      await withdrawEducationalAttendanceRequest(attendanceRequest.id, user, activityId);
      setAttendanceRequest(null);
      setNotice({ title: 'Request withdrawn' });
      void load(true);
    } catch (requestError: any) {
      setNotice({ title: 'Could not withdraw request', message: 'Please try again.' });
    } finally {
      setBusy('');
    }
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={educationalStyles.scroll}>
        <AppHeader
          title={activity?.title || 'Educational Activity'}
          subtitle={activity?.activityType === 'mandatory' ? 'Mandatory' : 'Optional'}
          user={user}
          navigation={navigation}
          backFallback={{
            name: 'EducationalActivities',
            params: { user, initialTab: targetBookingId ? 'bookings' : 'available' },
          }}
          showBack
        />
        {loading && !activity ? <EducationalLoading /> : !activity && error ? (
          <EducationalErrorState message={error} onRetry={() => void load()} />
        ) : !!activity && (
          <>
            {refreshingDetails && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={colors.purple} />
                <Text style={educationalStyles.muted}>Refreshing activity details...</Text>
              </View>
            )}
            {!!error && <Text style={educationalStyles.error}>{error}</Text>}
            <View style={educationalStyles.panel}>
              {!!activity.description && <Text style={educationalStyles.value}>{activity.description}</Text>}
              <FieldRow label="Structure" value={isCourse ? 'Multi-session Course' : 'Repeated Offering'} />
              <FieldRow
                label="Registration"
                value={policy.registrationMode === 'auto_enroll'
                  ? 'Auto Enroll'
                  : policy.registrationMode === 'manager_assignment' ? 'Manager Assignment' : 'Self Booking'}
              />
              <FieldRow
                label="Capacity"
                value={policy.capacityPolicy === 'waitlist'
                  ? 'Waitlist'
                  : policy.capacityPolicy === 'strict_capacity' ? 'Strict Capacity' : `Approved Extra · Max ${policy.maxExtraAttendees}`}
              />
              <FieldRow
                label="Attendance"
                value={policy.attendancePolicy === 'fixed_time_window'
                  ? `Fixed QR · ${policy.attendanceOpenMinutesBefore} min before to ${policy.attendanceCloseMinutesAfter} min after start`
                  : 'Manual Open / Close'}
              />
              <FieldRow label="Delivery" value={activity.deliveryMode === 'blended' ? 'Blended' : activity.deliveryMode === 'online' ? 'Online' : 'Physical'} />
              <FieldRow label="Date Range" value={`${activity.startDateKey} to ${activity.endDateKey}`} />
              {!!activity.bookingDeadline && <FieldRow label="Booking Deadline" value={formatEducationalDateTime(activity.bookingDeadline)} />}
              {!!activity.location && <FieldRow label="Location" value={activity.location} />}
              <FieldRow label="Speaker Type" value={activity.speakerType === 'external' ? 'External' : 'Internal'} />
              {activity.speakerType === 'external'
                ? !!activity.externalSpeakers.length && <FieldRow label="Speakers" value={activity.externalSpeakers.map((item) => item.name).join(', ')} />
                : !!activity.speakers?.length && <FieldRow label="Speakers" value={activity.speakers.map((item) => item.fullName).join(', ')} />}
              {!!activity.organizer?.fullName && <FieldRow label="Organizer" value={activity.organizer.fullName} />}
              {!!activity.instructionKeys?.length && (
                <FieldRow
                  label="Specific Instructions"
                  value={activity.instructionKeys.map((key) =>
                    EDUCATIONAL_INSTRUCTION_OPTIONS.find((option) => option.key === key)?.label || key,
                  ).join(', ')}
                />
              )}
              {!!activity.instructionNotes && <FieldRow label="Additional Instructions" value={activity.instructionNotes} />}
              {isCourse && (
                <FieldRow
                  label="Course Registration"
                  value={activeBookings.length
                    ? `${activeBookings.length} of ${sessions.filter((item) => item.required !== false).length} required sessions registered`
                    : policy.registrationMode === 'auto_enroll'
                      ? 'Enrollment is managed automatically'
                      : policy.registrationMode === 'manager_assignment'
                        ? 'Enrollment is assigned by a manager'
                        : 'Not registered'}
                />
              )}
              {!isCourse && !!myBooking && (
                <FieldRow
                  label="Booking"
                  value={myBooking.status === 'cancelled'
                    ? 'Cancelled'
                    : myBooking.bookingType === 'extra' ? 'Extra attendee' : 'Booked'}
                />
              )}
              {!isCourse && !!myBooking && <FieldRow label="Attendance" value={EDUCATIONAL_ATTENDANCE_LABELS[myBooking.attendanceStatus]} />}
              {!!attendanceRequest && (
                <FieldRow
                  label={attendanceRequest.requestType === 'waitlist' ? 'Waitlist' : 'Attendance Request'}
                  value={`${EDUCATIONAL_REQUEST_STATUS_LABELS[attendanceRequest.status]}${attendanceRequest.queuePosition ? ` · #${attendanceRequest.queuePosition}` : ''}`}
                />
              )}
              {!!previouslyRequestedSession && (
                <FieldRow label="Requested Session" value={formatEducationalDateTime(previouslyRequestedSession.startsAt)} />
              )}
              {!!approvedSession && (
                <FieldRow label="Approved Session" value={formatEducationalDateTime(approvedSession.startsAt)} />
              )}
              {!!attendanceRequest?.reason && <FieldRow label="Request Reason" value={attendanceRequest.reason} />}
              {!!activity.meetingLink && (
                <EducationalButton
                  title="Open Meeting Link"
                  icon="open-outline"
                  onPress={() => user?.isDemo
                    ? Alert.alert('Demo meeting', 'Opening external links is disabled in Demo Mode.')
                    : void Linking.openURL(activity.meetingLink)}
                  secondary
                />
              )}
            </View>

            {isCourse && policy.registrationMode === 'self_booking' && !activeBooking && (
              <View style={educationalStyles.panel}>
                <Text style={educationalStyles.sectionTitle}>Full Course Registration</Text>
                <Text style={educationalStyles.muted}>
                  One action registers you for every required session. Registration succeeds only when the full course can be reserved safely.
                </Text>
                <EducationalButton
                  title={!courseRegistrationWindowOpen
                    ? 'Course Registration Closed'
                    : courseHasFullRequiredSession ? 'Required Session Full' : 'Register for Full Course'}
                  icon="school-outline"
                  onPress={() => void registerCourse()}
                  disabled={!courseCanRegister || !!busy}
                  loading={busy === 'register_course'}
                />
              </View>
            )}
            {isCourse
              && policy.registrationMode === 'self_booking'
              && !!activeBooking
              && !!enrollmentGroupId
              && (
              <EducationalButton
                title="Cancel Full Course Registration"
                onPress={confirmCancelCourse}
                disabled={!!busy}
                loading={busy === 'cancel_course'}
                destructive
              />
            )}

            <Text style={educationalStyles.sectionTitle}>{isCourse ? 'Required Sessions' : 'Sessions'}</Text>
            {displayedSessions.map((item) => {
              const booking = activeBookings.find((candidate) => candidate.sessionId === item.id);
              const checkInState = activity
                ? educationalCheckInState({ activity, session: item, booking })
                : 'inactive';
              const bookingDeadlineMs = toMillis(item.bookingDeadlineAt || activity.bookingDeadline);
              const bookingClosed = bookingDeadlineMs > 0 && bookingDeadlineMs <= Date.now();
              const sessionFull = item.bookedCount >= item.capacity;
              const available = item.status === 'scheduled'
                && !sessionFull
                && !bookingClosed
                && toMillis(item.startsAt) > Date.now();
              const bookingButtonTitle = bookingClosed
                ? 'Booking Closed'
                : sessionFull ? 'Session Full' : 'Book Session';
              const canCancelBooking = !!booking
                && item.status === 'scheduled'
                && toMillis(item.startsAt) > Date.now()
                && (!bookingDeadlineMs || bookingDeadlineMs > Date.now())
                && booking.attendanceStatus === 'not_recorded';
              return (
                <View
                  key={item.id}
                  style={[
                    educationalStyles.panel,
                    item.id === targetSessionId && { borderColor: '#EF7B6C' },
                  ]}
                >
                  {item.id === targetSessionId && <Text style={educationalStyles.label}>Reminder Session</Text>}
                  {isCourse && <Text style={educationalStyles.label}>{item.required === false ? 'Optional Session' : 'Required Session'}</Text>}
                  <Text style={educationalStyles.value}>{formatEducationalDate(item.startsAt)}</Text>
                  <Text style={educationalStyles.muted}>{formatEducationalTimeRange(item.startsAt, item.endsAt)}</Text>
                  <Text style={educationalStyles.muted}>
                    {item.deliveryMode === 'blended' ? 'Blended' : item.deliveryMode === 'online' ? 'Online' : 'Physical'}
                    {item.deliveryMode !== 'online' && item.location ? ` · ${item.location}` : ''}
                  </Text>
                  <Text style={educationalStyles.muted}>{Math.max(item.capacity - item.bookedCount, 0)} seats available</Text>
                  {!!booking && (
                    <>
                      <Text style={[educationalStyles.value, { marginTop: 10 }]}>
                        {booking.bookingType === 'extra' ? 'Approved Extra' : 'Registered'}
                      </Text>
                      <Text style={educationalStyles.muted}>
                        Attendance: {EDUCATIONAL_ATTENDANCE_LABELS[booking.attendanceStatus]}
                      </Text>
                    </>
                  )}
                  {!isCourse && (
                    <View style={educationalStyles.actionRow}>
                      {booking ? (
                        <EducationalButton
                          title="Cancel Booking"
                          onPress={() => confirmCancel(booking)}
                          disabled={!canCancelBooking || !!busy}
                          loading={busy === booking.id}
                          destructive
                          style={{ flex: 1 }}
                        />
                      ) : (
                        <EducationalButton
                          title={bookingButtonTitle}
                          onPress={() => void book(item)}
                          disabled={!available || !!activeBooking || !!busy || bookedSessionIds.has(item.id)}
                          loading={busy === item.id}
                          style={{ flex: 1 }}
                        />
                      )}
                    </View>
                  )}
                  {!!booking && checkInState === 'ready' && (
                    <EducationalButton
                      title="Scan Attendance QR"
                      icon="qr-code-outline"
                      onPress={() => navigation.navigate('EducationalActivityQrScanner', {
                        user,
                        activityId,
                        sessionId: item.id,
                        bookingId: booking.id,
                        activityTitle: activity.title,
                        startsAt: item.startsAt,
                        endsAt: item.endsAt,
                      })}
                      accessibilityLabel="Scan Attendance QR"
                    />
                  )}
                  {!!booking && checkInState === 'present' && (
                    <View style={educationalStyles.attendanceConfirmed}>
                      <Ionicons name="checkmark-circle" size={20} color={colors.sage} />
                      <View style={{ flex: 1 }}>
                        <Text style={educationalStyles.attendanceConfirmedTitle}>Attendance Confirmed</Text>
                        <Text style={educationalStyles.muted}>
                          Attended{booking.checkedInAt || booking.attendanceRecordedAt
                            ? ` · ${formatEducationalDateTime(booking.checkedInAt || booking.attendanceRecordedAt)}`
                            : ''}
                        </Text>
                      </View>
                    </View>
                  )}
                  {!!booking && checkInState === 'not_open' && (
                    <Text style={[educationalStyles.muted, { marginTop: 10 }]}>Check-in is not open yet</Text>
                  )}
                  {!!booking && checkInState === 'too_early' && (
                    <Text style={[educationalStyles.muted, { marginTop: 10 }]}>
                      Check-in opens at {formatEducationalDateTime(toMillis(item.startsAt) - policy.attendanceOpenMinutesBefore * 60 * 1000)}
                    </Text>
                  )}
                  {!!booking && checkInState === 'closed' && (
                    <Text style={[educationalStyles.muted, { marginTop: 10 }]}>The attendance window has closed</Text>
                  )}
                </View>
              );
            })}

            {canRequestAttendance && (
              <View style={educationalStyles.panel}>
                <Text style={educationalStyles.sectionTitle}>
                  {policy.capacityPolicy === 'waitlist' ? 'Join Waitlist' : 'Request Extra Attendance'}
                </Text>
                {isCourse && (
                  <Text style={educationalStyles.muted}>
                    Select a full required session. Approval reserves the complete course, not only the selected session.
                  </Text>
                )}
                <View style={educationalStyles.chipRow}>
                  {fullFutureSessions.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        educationalStyles.chip,
                        requestedSessionId === item.id && educationalStyles.chipActive,
                      ]}
                      onPress={() => setRequestedSessionId(item.id)}
                    >
                      <Text style={[
                        educationalStyles.chipText,
                        requestedSessionId === item.id && educationalStyles.chipTextActive,
                      ]}>
                        {formatEducationalDateTime(item.startsAt)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={educationalStyles.label}>Reason (Optional)</Text>
                <TextInput
                  style={[educationalStyles.input, educationalStyles.multiline]}
                  value={requestReason}
                  onChangeText={setRequestReason}
                  placeholder="Add a reason"
                  multiline
                  maxLength={500}
                />
                {!!selectedRequestSession && (
                  <FieldRow label="Selected Session" value={formatEducationalDateTime(selectedRequestSession.startsAt)} />
                )}
                <EducationalButton
                  title={policy.capacityPolicy === 'waitlist' ? 'Join Waitlist' : 'Request Attendance'}
                  icon="person-add-outline"
                  onPress={() => void requestAttendance()}
                  disabled={!!busy || !selectedRequestSession}
                  loading={busy === 'request'}
                />
              </View>
            )}
            {!activeBooking && attendanceRequest?.status === 'pending' && (
              <EducationalButton
                title={attendanceRequest.requestType === 'waitlist' ? 'Leave Waitlist' : 'Withdraw Request'}
                icon="close-circle-outline"
                onPress={() => void withdrawRequest()}
                disabled={!!busy}
                loading={busy === 'withdraw_request'}
                secondary
              />
            )}
            {!activeBooking && attendanceRequest?.status === 'approved' && (
              <EducationalButton title="Request Approved" icon="checkmark-circle-outline" onPress={() => {}} disabled />
            )}
          </>
        )}
      </ScrollView>
      <EducationalAlertModal
        visible={!!notice}
        title={notice?.title || ''}
        message={notice?.message}
        onPrimary={() => setNotice(null)}
      />
    </SafeAreaView>
  );
}
