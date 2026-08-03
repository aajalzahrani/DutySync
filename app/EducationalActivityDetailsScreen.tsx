import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader, FieldRow } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import {
  bookEducationalSession,
  cancelEducationalBooking,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTimeRange,
  loadEducationalActivityBundle,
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
  educationalStyles,
} from './educationalActivities/EducationalActivitiesUI';

export default function EducationalActivityDetailsScreen({ navigation, route }: any) {
  const appSession = useAppSession();
  const user = appSession.currentUser || route?.params?.user || {};
  const activityId = String(route?.params?.activityId || '');
  const targetSessionId = String(route?.params?.sessionId || '');
  const [activity, setActivity] = useState<EducationalActivity | null>(null);
  const [sessions, setSessions] = useState<EducationalSession[]>([]);
  const [bookings, setBookings] = useState<EducationalBooking[]>([]);
  const [attendanceRequest, setAttendanceRequest] = useState<EducationalAttendanceRequest | null>(null);
  const [requestedSessionId, setRequestedSessionId] = useState('');
  const [requestReason, setRequestReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ title: string; message?: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setError('');
      const bundle = await loadEducationalActivityBundle(activityId, user);
      setActivity(bundle.activity);
      setSessions(bundle.sessions);
      setBookings(bundle.myBooking ? [bundle.myBooking] : []);
      setAttendanceRequest(bundle.myAttendanceRequest);
    } catch (loadError: any) {
      setError(loadError?.message || 'Activity unavailable.');
    } finally {
      setLoading(false);
    }
  }, [activityId, user?.employeeId, user?.employeeIdNormalized]);

  useFocusEffect(useCallback(() => {
    void load();
    return undefined;
  }, [load]));

  const myBooking = bookings[0];
  const activeBooking = bookings.find((item) => item.status !== 'cancelled');
  const futureSessions = sessions.filter((item) =>
    item.status === 'scheduled' && toMillis(item.startsAt) > Date.now(),
  );
  const fullFutureSessions = futureSessions.filter((item) => item.bookedCount >= item.capacity);
  const allFutureSessionsFull = futureSessions.length > 0
    && futureSessions.every((item) => item.bookedCount >= item.capacity);
  const selectedRequestSession = fullFutureSessions.find((item) => item.id === requestedSessionId);
  const requestBlocked = attendanceRequest?.status === 'pending' || attendanceRequest?.status === 'approved';
  const canRequestAttendance = !activeBooking && allFutureSessionsFull && !requestBlocked;
  const previouslyRequestedSession = sessions.find((item) => item.id === attendanceRequest?.requestedSessionId);
  const approvedSession = sessions.find((item) => item.id === attendanceRequest?.approvedSessionId);
  const bookedSessionIds = useMemo(() => new Set(bookings.filter((item) => item.status !== 'cancelled').map((item) => item.sessionId)), [bookings]);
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
      await bookEducationalSession(activityId, session.id, user);
      setNotice({ title: 'Booking confirmed', message: 'Your seat is reserved.' });
      await load();
    } catch (bookingError: any) {
      setNotice({ title: 'Booking failed', message: bookingError.message });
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
            await cancelEducationalBooking(booking.id, user);
            setNotice({ title: 'Booking cancelled' });
            await load();
          } catch (cancelError: any) {
            setNotice({ title: 'Could not cancel booking', message: cancelError.message });
          } finally {
            setBusy('');
          }
        },
      },
    ]);
  }

  async function requestAttendance() {
    if (!selectedRequestSession) {
      Alert.alert('Select a session');
      return;
    }
    setBusy('request');
    try {
      await submitEducationalAttendanceRequest(activityId, selectedRequestSession.id, requestReason, user);
      setNotice({ title: 'Request sent' });
      setRequestReason('');
      await load();
    } catch (requestError: any) {
      setNotice({ title: 'Request unavailable', message: requestError.message });
    } finally {
      setBusy('');
    }
  }

  async function withdrawRequest() {
    if (!attendanceRequest) return;
    setBusy('withdraw_request');
    try {
      await withdrawEducationalAttendanceRequest(attendanceRequest.id, user);
      setNotice({ title: 'Request withdrawn' });
      await load();
    } catch (requestError: any) {
      setNotice({ title: 'Could not withdraw request', message: requestError.message });
    } finally {
      setBusy('');
    }
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={educationalStyles.scroll}>
        <AppHeader title={activity?.title || 'Educational Activity'} subtitle={activity?.activityType === 'mandatory' ? 'Mandatory' : 'Optional'} user={user} navigation={navigation} showBack />
        {loading ? <EducationalLoading /> : !activity && error ? (
          <EducationalErrorState message={error} onRetry={() => void load()} />
        ) : !!activity && (
          <>
            {!!error && <Text style={educationalStyles.error}>{error}</Text>}
            <View style={educationalStyles.panel}>
              {!!activity.description && <Text style={educationalStyles.value}>{activity.description}</Text>}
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
              {!!myBooking && (
                <FieldRow
                  label="Booking"
                  value={myBooking.status === 'cancelled'
                    ? 'Cancelled'
                    : myBooking.bookingType === 'extra' ? 'Extra attendee' : 'Booked'}
                />
              )}
              {!!myBooking && <FieldRow label="Attendance" value={EDUCATIONAL_ATTENDANCE_LABELS[myBooking.attendanceStatus]} />}
              {!!attendanceRequest && <FieldRow label="Attendance Request" value={EDUCATIONAL_REQUEST_STATUS_LABELS[attendanceRequest.status]} />}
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
            <Text style={educationalStyles.sectionTitle}>Sessions</Text>
            {displayedSessions.map((item) => {
              const booking = bookings.find((candidate) => candidate.sessionId === item.id && candidate.status !== 'cancelled');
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
                && ['not_recorded'].includes(booking.attendanceStatus);
              return (
                <View
                  key={item.id}
                  style={[
                    educationalStyles.panel,
                    item.id === targetSessionId && { borderColor: '#EF7B6C' },
                  ]}
                >
                  {item.id === targetSessionId && <Text style={educationalStyles.label}>Reminder Session</Text>}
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
                        {booking.bookingType === 'extra' ? 'Approved Extra' : 'Booked'}
                      </Text>
                      <Text style={educationalStyles.muted}>
                        Attendance: {EDUCATIONAL_ATTENDANCE_LABELS[booking.attendanceStatus]}
                      </Text>
                    </>
                  )}
                  <View style={educationalStyles.actionRow}>
                    {booking ? (
                      <EducationalButton
                        title="Cancel Booking"
                        onPress={() => confirmCancel(booking)}
                        disabled={!canCancelBooking || busy === booking.id}
                        destructive
                        style={{ flex: 1 }}
                      />
                    ) : (
                      <EducationalButton
                        title={bookingButtonTitle}
                        onPress={() => void book(item)}
                        disabled={!available || !!activeBooking || busy === item.id || bookedSessionIds.has(item.id)}
                        style={{ flex: 1 }}
                      />
                    )}
                  </View>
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
                      Check-in opens at {formatEducationalDateTime(toMillis(item.startsAt) - 15 * 60 * 1000)}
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
                <Text style={educationalStyles.label}>Full Session</Text>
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
                  title="Request Attendance"
                  icon="person-add-outline"
                  onPress={() => void requestAttendance()}
                  disabled={busy === 'request' || !selectedRequestSession}
                />
              </View>
            )}
            {!activeBooking && attendanceRequest?.status === 'pending' && (
              <EducationalButton title="Withdraw Request" icon="close-circle-outline" onPress={() => void withdrawRequest()} disabled={busy === 'withdraw_request'} secondary />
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
