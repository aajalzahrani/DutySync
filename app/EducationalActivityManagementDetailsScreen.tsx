import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader, FieldRow } from './DutySyncUI';
import { colors } from './theme';
import { useAppSession } from './session/AppSessionContext';
import {
  EDUCATIONAL_ATTENDANCE_LABELS,
  EDUCATIONAL_REQUEST_STATUS_LABELS,
} from './educationalActivities/educationalActivityDomain';
import {
  cancelEducationalSession,
  decideEducationalAttendanceRequest,
  formatEducationalDate,
  formatEducationalDateTime,
  formatEducationalTimeRange,
  loadEducationalActivityBundle,
  loadEducationalSessionOperations,
  loadEducationalActivityReport,
  publishEducationalActivity,
  startEducationalSession,
  endEducationalSession,
  sendEducationalMandatoryAnnouncement,
  updateEducationalManualAttendance,
  updateEducationalActivityStatus,
} from './educationalActivities/educationalActivityService';
import {
  educationalSessionAwaitingClosure,
  normalizeEducationalAttendanceStatus,
} from './educationalActivities/educationalActivityGovernance';
import {
  educationalReportGeneratedLabel,
  shareEducationalActivityReport,
} from './educationalActivities/educationalActivityReport';
import {
  EducationalActivity,
  EducationalActivityReport,
  EducationalAttendanceRequest,
  EducationalBookingsCursor,
  EducationalBooking,
  EducationalRequestsCursor,
  EducationalSession,
} from './educationalActivities/educationalActivityTypes';
import {
  EducationalButton,
  EducationalAlertModal,
  EducationalEmpty,
  EducationalErrorState,
  EducationalLoading,
  EducationalTabs,
  educationalStyles,
} from './educationalActivities/EducationalActivitiesUI';

type LoadState = 'loading' | 'refreshing' | 'success' | 'error';

export default function EducationalActivityManagementDetailsScreen({ navigation, route }: any) {
  const appSession = useAppSession();
  const user = appSession.currentUser || route?.params?.user || {};
  const activityId = String(route?.params?.activityId || '');
  const [activity, setActivity] = useState<EducationalActivity | null>(null);
  const [sessions, setSessions] = useState<EducationalSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [bookings, setBookings] = useState<EducationalBooking[]>([]);
  const [requests, setRequests] = useState<EducationalAttendanceRequest[]>([]);
  const [bookingsNextCursor, setBookingsNextCursor] = useState<EducationalBookingsCursor | null>(null);
  const [requestsNextCursor, setRequestsNextCursor] = useState<EducationalRequestsCursor | null>(null);
  const [operationsSearch, setOperationsSearch] = useState('');
  const [activeTab, setActiveTab] = useState('sessions');
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadingOperations, setLoadingOperations] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ title: string; message?: string } | null>(null);
  const [permissions, setPermissions] = useState({
    canManage: false,
    isSpeaker: false,
    isOrganizer: false,
    canCreateDraft: false,
    canPublish: false,
    canOperate: false,
    canViewReport: false,
  });
  const [endSessionId, setEndSessionId] = useState('');
  const [report, setReport] = useState<EducationalActivityReport | null>(null);

  const manager = permissions.canManage;
  const speaker = permissions.isSpeaker;
  const organizer = permissions.isOrganizer;
  const operationalAccess = permissions.canOperate || manager || speaker || organizer;
  const readOnly = ['completing', 'completed', 'cancelled'].includes(activity?.status || '');
  const selectedSession = sessions.find((item) => item.id === selectedSessionId) || sessions[0];
  const selectedSessionReadOnly = readOnly
    || selectedSession?.status === 'ending'
    || selectedSession?.status === 'cancelled';

  const load = useCallback(async () => {
    setLoadState((current) => current === 'success' ? 'refreshing' : 'loading');
    try {
      setError('');
      const bundle = await loadEducationalActivityBundle(activityId, user);
      setActivity(bundle.activity);
      setSessions(bundle.sessions);
      setPermissions({
        canManage: bundle.permissions.canManage,
        isSpeaker: bundle.permissions.isSpeaker,
        isOrganizer: bundle.permissions.isOrganizer === true,
        canCreateDraft: bundle.permissions.canCreateDraft === true,
        canPublish: bundle.permissions.canPublish === true,
        canOperate: bundle.permissions.canOperate === true,
        canViewReport: bundle.permissions.canViewReport === true,
      });
      setSelectedSessionId((current) => current || bundle.sessions[0]?.id || '');
      setLoadState('success');
    } catch (loadError: any) {
      setError(loadError.message || 'Activity unavailable.');
      setLoadState((current) => current === 'refreshing' ? 'success' : 'error');
    } finally {
      setRefreshing(false);
    }
  }, [activityId]);

  const loadOperations = useCallback(async (
    scope: 'both' | 'bookings' | 'requests' = 'both',
    append = false,
    bookingsCursor: EducationalBookingsCursor | null = null,
    requestsCursor: EducationalRequestsCursor | null = null,
  ) => {
    if (!selectedSessionId || !operationalAccess) return;
    setLoadingOperations(true);
    try {
      const result = await loadEducationalSessionOperations(selectedSessionId, {
        scope,
        bookingsCursor,
        requestsCursor,
      }, user);
      if (scope === 'both' || scope === 'bookings') {
        setBookings((current) => append ? mergeById(current, result.bookings) : result.bookings);
        setBookingsNextCursor(result.bookingsNextCursor);
      }
      if (scope === 'both' || scope === 'requests') {
        setRequests((current) => append ? mergeById(current, result.requests) : result.requests);
        setRequestsNextCursor(result.requestsNextCursor);
      }
    } catch (operationsError: any) {
      setError(operationsError.message || 'Session details are unavailable.');
    } finally {
      setLoadingOperations(false);
    }
  }, [operationalAccess, selectedSessionId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setBookings([]);
    setRequests([]);
    setBookingsNextCursor(null);
    setRequestsNextCursor(null);
    setOperationsSearch('');
    if (activeTab === 'attendees') void loadOperations('bookings');
    if (activeTab === 'requests') void loadOperations('requests');
  }, [activeTab, loadOperations]);

  const tabs = useMemo(() => [
    { key: 'sessions', label: 'Sessions' },
    { key: 'attendees', label: 'Attendees' },
    { key: 'requests', label: `Requests${requests.length ? ` (${requests.length} loaded)` : ''}` },
    ...(permissions.canViewReport ? [{ key: 'report', label: 'Report' }] : []),
  ], [permissions.canViewReport, requests.length]);
  const attendanceSummary = useMemo(() => {
    const summary = {
      not_recorded: 0,
      attended: 0,
      attended_half: 0,
      no_show: 0,
      excused_legacy: 0,
    };
    bookings.filter((item) => item.status !== 'cancelled').forEach((booking) => {
      summary[normalizeEducationalAttendanceStatus(booking.attendanceStatus)] += 1;
    });
    return summary;
  }, [bookings]);
  const normalizedSearch = operationsSearch.trim().toLowerCase();
  const visibleBookings = useMemo(() => bookings.filter((item) => {
    if (!normalizedSearch) return true;
    return `${item.employeeName || ''} ${item.employeeId || ''}`.toLowerCase().includes(normalizedSearch);
  }), [bookings, normalizedSearch]);
  const visibleRequests = useMemo(() => requests.filter((item) => {
    if (!normalizedSearch) return true;
    return `${item.employeeName || ''} ${item.employeeId || ''} ${item.reason || ''}`.toLowerCase().includes(normalizedSearch);
  }), [normalizedSearch, requests]);

  async function run(label: string, action: () => Promise<any>, success: string) {
    setBusy(label);
    try {
      await action();
      Alert.alert(success);
      await load();
      if (activeTab === 'attendees') await loadOperations('bookings');
      if (activeTab === 'requests') await loadOperations('requests');
    } catch (actionError: any) {
      const rawMessage = actionError?.message || 'The action could not be completed.';
      const attendanceEarly = label.startsWith('attendance_')
        && /near the session time|not available yet/i.test(rawMessage);
      setNotice({
        title: attendanceEarly ? 'Attendance unavailable' : actionErrorTitle(label),
        message: attendanceEarly ? 'Attendance is not available yet.' : rawMessage,
      });
    } finally {
      setBusy('');
    }
  }

  function confirmPublish() {
    Alert.alert('Publish activity?', 'The activity will become visible to its Target Audience.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Publish', onPress: () => void run('publish', () => publishEducationalActivity(activityId, user), 'Activity published') },
    ]);
  }

  function confirmAnnouncement() {
    Alert.alert('Send mandatory notification?', 'This notification can be sent once.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send', onPress: () => void run('announce', () => sendEducationalMandatoryAnnouncement(activityId, user), 'Notification sent') },
    ]);
  }

  function confirmActivityStatus(status: 'completed' | 'cancelled') {
    const completed = status === 'completed';
    Alert.alert(completed ? 'Complete activity?' : 'Cancel activity?', completed
      ? 'Attendance will become read-only.'
      : 'Future bookings and attendance will close.', [
      { text: 'Back', style: 'cancel' },
      {
        text: completed ? 'Complete' : 'Cancel Activity',
        style: completed ? 'default' : 'destructive',
        onPress: () => void run(status, () => updateEducationalActivityStatus(activityId, status, user), completed ? 'Activity completed' : 'Activity cancelled'),
      },
    ]);
  }

  function confirmSessionCancellation(sessionId: string) {
    Alert.alert('Cancel session?', 'Bookings will no longer be available for this session.', [
      { text: 'Keep Session', style: 'cancel' },
      {
        text: 'Cancel Session',
        style: 'destructive',
        onPress: () => void run(`cancel_${sessionId}`, () => cancelEducationalSession(sessionId, user), 'Session cancelled'),
      },
    ]);
  }

  async function openEndSession(sessionId: string) {
    setSelectedSessionId(sessionId);
    await loadOperations('bookings');
    setEndSessionId(sessionId);
  }

  async function loadReport(exportFile = false) {
    setBusy(exportFile ? 'export_report' : 'load_report');
    try {
      const next = await loadEducationalActivityReport(activityId, user);
      setReport(next);
      if (exportFile) await shareEducationalActivityReport(next);
    } catch (reportError: any) {
      setNotice({ title: 'Report unavailable', message: reportError?.message });
    } finally {
      setBusy('');
    }
  }

  return (
    <SafeAreaView style={educationalStyles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={educationalStyles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
      >
        <AppHeader title={activity?.title || 'Educational Activity'} subtitle={!manager && (speaker || organizer) ? (speaker && organizer ? 'Speaker & Organizer' : speaker ? 'Speaker Activity' : 'Organizer Activity') : 'Management'} user={user} navigation={navigation} showBack />
        {loadState === 'loading' ? <EducationalLoading /> : loadState === 'error' ? (
          <EducationalErrorState message={error} onRetry={() => void load()} />
        ) : !activity ? <EducationalEmpty title="Activity unavailable" /> : !operationalAccess ? <EducationalEmpty title="Access restricted" /> : (
          <>
            {!!error && <Text style={educationalStyles.error}>{error}</Text>}
            <View style={educationalStyles.panel}>
              <FieldRow label="Status" value={activity.status.replace(/_/g, ' ')} />
              <FieldRow label="Type" value={activity.activityType === 'mandatory' ? 'Mandatory' : 'Optional'} />
              <FieldRow label="Delivery" value={activity.deliveryMode === 'blended' ? 'Blended' : activity.deliveryMode === 'online' ? 'Online' : 'Physical'} />
              <FieldRow label="Speaker Type" value={activity.speakerType === 'external' ? 'External' : 'Internal'} />
              <FieldRow label="Speakers" value={activity.speakerType === 'external'
                ? activity.externalSpeakers.map((item) => item.name).join(', ')
                : activity.speakers.map((item) => item.fullName).join(', ')} />
              <FieldRow label="Organizer" value={activity.organizer?.fullName || 'Not assigned'} />
              <FieldRow label="Sessions" value={sessions.length} />
            </View>
            {manager && !readOnly && (activity.status !== 'draft' || permissions.canCreateDraft) && (
              <View style={educationalStyles.actionRow}>
                <EducationalButton title="Edit" icon="create-outline" onPress={() => navigation.navigate('EducationalActivityEditor', { user, activityId })} secondary style={{ flex: 1 }} />
                {activity.status === 'draft' && permissions.canPublish && <EducationalButton title="Publish" onPress={confirmPublish} disabled={busy === 'publish'} style={{ flex: 1 }} />}
              </View>
            )}
            {manager
              && activity.status === 'published'
              && activity.activityType === 'mandatory'
              && !activity.mandatoryNotificationSentAt
              && <EducationalButton title="Send Mandatory Notification" icon="notifications-outline" onPress={confirmAnnouncement} disabled={busy === 'announce'} />}
            {manager && ['published', 'booking_closed', 'in_progress'].includes(activity.status) && (
              <View style={educationalStyles.actionRow}>
                <EducationalButton title="Complete Activity" onPress={() => confirmActivityStatus('completed')} secondary style={{ flex: 1 }} />
                <EducationalButton title="Cancel Activity" onPress={() => confirmActivityStatus('cancelled')} destructive style={{ flex: 1 }} />
              </View>
            )}
            {manager && activity.status === 'completing' && (
              <EducationalButton
                title="Resume Completion"
                onPress={() => confirmActivityStatus('completed')}
                disabled={busy === 'completed'}
              />
            )}

            <View style={{ height: 14 }} />
            <EducationalTabs tabs={tabs} active={activeTab} onChange={setActiveTab} />
            {activeTab === 'sessions' && sessions.map((item) => {
              const sessionReadOnly = readOnly || item.status === 'completed' || item.status === 'cancelled';
              const selected = selectedSessionId === item.id;
                const availableSeats = Math.max(item.capacity - item.bookedCount, 0);
                const awaitingClosure = educationalSessionAwaitingClosure(item);
              return (
              <TouchableOpacity
                key={item.id}
                style={[educationalStyles.panel, selected && { borderColor: colors.coral }]}
                onPress={() => setSelectedSessionId(item.id)}
                activeOpacity={0.86}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={educationalStyles.value}>{formatEducationalDate(item.startsAt)}</Text>
                    <Text style={educationalStyles.muted}>{formatEducationalTimeRange(item.startsAt, item.endsAt)}</Text>
                  </View>
                  <View style={[educationalStyles.statusBadge, item.status === 'cancelled' && educationalStyles.statusBadgeDanger]}>
                    <Text style={educationalStyles.statusBadgeText}>{awaitingClosure ? 'Awaiting Closure' : sessionStatusLabel(item.status)}</Text>
                  </View>
                </View>
                <View style={educationalStyles.sessionStats}>
                  <SessionStat label="Capacity" value={item.capacity} />
                  <SessionStat label="Booked" value={item.bookedCount} />
                  <SessionStat label="Available" value={availableSeats} />
                  <SessionStat label="Extra" value={item.extraAttendeeCount} />
                  <SessionStat label="Attendance" value={item.attendanceCount} />
                </View>
                {selected && !sessionReadOnly && (
                  <>
                    <View style={educationalStyles.actionRow}>
                      {item.status === 'ending' ? (
                        <EducationalButton
                          title="Resume End Session"
                          onPress={() => void run(
                            `end_${item.id}`,
                            () => endEducationalSession(item.id, undefined, user),
                            'Session ended',
                          )}
                          style={{ flex: 1 }}
                        />
                      ) : item.status === 'in_progress' ? (
                        <>
                          <EducationalButton
                            title="Display QR"
                            icon="qr-code-outline"
                            onPress={() => navigation.navigate('EducationalActivityQrDisplay', { user, activityId, sessionId: item.id })}
                            style={{ flex: 1 }}
                            accessibilityLabel="Display Session QR"
                          />
                          <EducationalButton title="End Session" onPress={() => void openEndSession(item.id)} secondary style={{ flex: 1 }} />
                        </>
                      ) : (
                        <>
                          <EducationalButton title="Start Session" onPress={() => void run(`start_${item.id}`, () => startEducationalSession(item.id, user), 'Session started')} style={{ flex: 1 }} />
                        </>
                      )}
                    </View>
                    {item.status !== 'ending' && (
                      <EducationalButton
                        title="Manual Attendance"
                        icon="people-outline"
                        onPress={() => { setSelectedSessionId(item.id); setActiveTab('attendees'); }}
                        secondary
                      />
                    )}
                    {manager && !['ending', 'cancelled'].includes(item.status) && (
                      <EducationalButton title="Cancel Session" onPress={() => confirmSessionCancellation(item.id)} destructive />
                    )}
                  </>
                )}
                {!selected && <Text style={[educationalStyles.muted, { marginTop: 12 }]}>Open Session</Text>}
              </TouchableOpacity>
              );
            })}
            {activeTab === 'attendees' && (
              <>
                <SessionSelector sessions={sessions} selectedId={selectedSession?.id || ''} onSelect={setSelectedSessionId} />
                <TextInput
                  style={educationalStyles.input}
                  value={operationsSearch}
                  onChangeText={setOperationsSearch}
                  placeholder="Search loaded attendees"
                />
                <Text style={educationalStyles.muted}>Loaded {bookings.length} attendee records</Text>
                {!!bookings.length && (
                  <View style={educationalStyles.panel}>
                    <Text style={educationalStyles.muted}>
                      Attended {attendanceSummary.attended} | Half Session {attendanceSummary.attended_half} | No Show {attendanceSummary.no_show} | Review {attendanceSummary.excused_legacy} | Not Recorded {attendanceSummary.not_recorded}
                    </Text>
                  </View>
                )}
                {loadingOperations && !bookings.length ? <EducationalLoading /> : visibleBookings.length ? visibleBookings.filter((item) => item.status !== 'cancelled').map((booking) => (
                  <View key={booking.id} style={educationalStyles.panel}>
                    <Text style={educationalStyles.value}>{booking.employeeName}</Text>
                    <Text style={educationalStyles.muted}>{booking.employeeId} | {booking.bookingType === 'extra' ? 'Extra attendee' : 'Regular booking'}</Text>
                    <Text style={educationalStyles.muted}>{EDUCATIONAL_ATTENDANCE_LABELS[booking.attendanceStatus]}</Text>
                    {!selectedSessionReadOnly && (
                      <View style={educationalStyles.chipRow}>
                        {(['attended', 'attended_half', 'no_show', 'not_recorded'] as const).map((status) => (
                          <TouchableOpacity
                            key={status}
                            style={[educationalStyles.chip, booking.attendanceStatus === status && educationalStyles.chipActive]}
                            onPress={() => void run(`attendance_${booking.id}_${status}`, () => updateEducationalManualAttendance(booking.id, status, user), 'Attendance updated')}
                          >
                            <Text style={[educationalStyles.chipText, booking.attendanceStatus === status && educationalStyles.chipTextActive]}>{EDUCATIONAL_ATTENDANCE_LABELS[status]}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                )) : <EducationalEmpty title={operationsSearch ? 'No matching loaded attendees' : 'No attendees'} />}
                {!!bookingsNextCursor && (
                  <EducationalButton
                    title={loadingOperations ? 'Loading...' : 'Load More Attendees'}
                    onPress={() => void loadOperations('bookings', true, bookingsNextCursor)}
                    disabled={loadingOperations}
                    secondary
                  />
                )}
              </>
            )}
            {activeTab === 'requests' && (
              <>
                <SessionSelector sessions={sessions} selectedId={selectedSession?.id || ''} onSelect={setSelectedSessionId} />
                <TextInput
                  style={educationalStyles.input}
                  value={operationsSearch}
                  onChangeText={setOperationsSearch}
                  placeholder="Search loaded requests"
                />
                <Text style={educationalStyles.muted}>Loaded {requests.length} request records</Text>
                {loadingOperations && !requests.length ? <EducationalLoading /> : visibleRequests.length ? visibleRequests.map((request) => {
                  const requestedSession = sessions.find((item) => item.id === request.requestedSessionId);
                  const approvedSession = sessions.find((item) => item.id === request.approvedSessionId);
                  const requestSessionReadOnly = !requestedSession
                    || requestedSession.status !== 'scheduled'
                    || readOnly;
                  return (
                  <View key={request.id} style={educationalStyles.panel}>
                    <Text style={educationalStyles.value}>{request.employeeName}</Text>
                    <Text style={educationalStyles.muted}>{request.employeeId}</Text>
                    <Text style={educationalStyles.muted}>
                      Status: {EDUCATIONAL_REQUEST_STATUS_LABELS[request.status]}
                    </Text>
                    <Text style={educationalStyles.muted}>
                      Requested Session: {requestedSession ? formatEducationalDateTime(requestedSession.startsAt) : 'Unavailable'}
                    </Text>
                    {!!approvedSession && (
                      <Text style={educationalStyles.muted}>
                        Approved Session: {formatEducationalDateTime(approvedSession.startsAt)}
                      </Text>
                    )}
                    {!!request.reason && <Text style={educationalStyles.muted}>Reason: {request.reason}</Text>}
                    {!!request.decisionHistory?.length && (
                      <View style={{ marginTop: 8 }}>
                        <Text style={educationalStyles.label}>History</Text>
                        {request.decisionHistory.map((history, index) => (
                          <Text key={`${request.id}_history_${index}`} style={educationalStyles.muted}>
                            {EDUCATIONAL_REQUEST_STATUS_LABELS[history.status]}
                            {history.decidedAt ? ` | ${formatEducationalDateTime(history.decidedAt)}` : ''}
                          </Text>
                        ))}
                      </View>
                    )}
                    {request.status === 'pending' && !requestSessionReadOnly && (
                      <View style={educationalStyles.actionRow}>
                        <EducationalButton title="Reject" onPress={() => void run(`reject_${request.id}`, () => decideEducationalAttendanceRequest(request.id, 'rejected', undefined, user), 'Request rejected')} destructive style={{ flex: 1 }} />
                        <EducationalButton title="Approve" onPress={() => void run(`approve_${request.id}`, () => decideEducationalAttendanceRequest(request.id, 'approved', request.requestedSessionId, user), 'Request approved')} style={{ flex: 1 }} />
                      </View>
                    )}
                  </View>
                  );
                }) : <EducationalEmpty title={operationsSearch ? 'No matching loaded requests' : 'No requests'} />}
                {!!requestsNextCursor && (
                  <EducationalButton
                    title={loadingOperations ? 'Loading...' : 'Load More Requests'}
                    onPress={() => void loadOperations('requests', true, null, requestsNextCursor)}
                    disabled={loadingOperations}
                    secondary
                  />
                )}
              </>
            )}
            {activeTab === 'report' && permissions.canViewReport && (
              <>
                <View style={educationalStyles.actionRow}>
                  <EducationalButton title="Load Report" onPress={() => void loadReport(false)} disabled={busy === 'load_report'} secondary style={{ flex: 1 }} />
                  <EducationalButton title="Export XLSX" onPress={() => void loadReport(true)} disabled={busy === 'export_report'} style={{ flex: 1 }} />
                </View>
                {report ? (
                  <View style={educationalStyles.panel}>
                    <Text style={educationalStyles.sectionTitle}>{report.final ? 'Final Report' : 'Live Report'}</Text>
                    <Text style={educationalStyles.muted}>{educationalReportGeneratedLabel(report)}</Text>
                    <FieldRow label="Employees" value={report.counts.total} />
                    <FieldRow label="Attended" value={report.counts.attended} />
                    <FieldRow label="Attended Half Session" value={report.counts.attendedHalf} />
                    <FieldRow label="No Show" value={report.counts.noShow} />
                    <FieldRow label="Not Recorded" value={report.counts.notRecorded} />
                    <FieldRow label="Not Registered" value={report.counts.notRegistered} />
                    {report.targetAudienceAttendancePercentage != null && (
                      <FieldRow
                        label="Target Audience Attendance"
                        value={`${report.targetAudienceAttendancePercentage}%`}
                      />
                    )}
                    <FieldRow
                      label="Participant Attendance"
                      value={`${report.participantAttendancePercentage}%`}
                    />
                  </View>
                ) : <EducationalEmpty title="Load the attendance report" />}
              </>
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
      <EndSessionModal
        visible={!!endSessionId}
        unresolvedCount={bookings.filter((item) =>
          item.sessionId === endSessionId
          && item.status !== 'cancelled'
          && normalizeEducationalAttendanceStatus(item.attendanceStatus) === 'not_recorded').length}
        onClose={() => setEndSessionId('')}
        onReview={() => {
          setEndSessionId('');
          setActiveTab('attendees');
        }}
        onResolve={(status) => {
          const sessionId = endSessionId;
          setEndSessionId('');
          void run(`end_${sessionId}`, () => endEducationalSession(sessionId, status, user), 'Session ended');
        }}
      />
    </SafeAreaView>
  );
}

function actionErrorTitle(label: string): string {
  if (label.startsWith('cancel_')) return 'Session cannot be cancelled';
  if (label.startsWith('attendance_')) return 'Attendance unavailable';
  if (label === 'publish') return 'Could not publish activity';
  if (label === 'announce') return 'Notification unavailable';
  return 'Request unavailable';
}

function sessionStatusLabel(status: EducationalSession['status']): string {
  if (status === 'attendance_open') return 'Attendance Open';
  if (status === 'booking_closed') return 'Booking Closed';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function SessionStat({ label, value }: { label: string; value: number }) {
  return (
    <View style={educationalStyles.sessionStat}>
      <Text style={educationalStyles.sessionStatValue}>{value}</Text>
      <Text style={educationalStyles.sessionStatLabel}>{label}</Text>
    </View>
  );
}

function mergeById<T extends { id: string }>(current: T[], next: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  next.forEach((item) => byId.set(item.id, item));
  return Array.from(byId.values());
}

function SessionSelector({ sessions, selectedId, onSelect }: { sessions: EducationalSession[]; selectedId: string; onSelect: (id: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
      <View style={educationalStyles.chipRow}>
        {sessions.map((session) => (
          <TouchableOpacity key={session.id} style={[educationalStyles.chip, selectedId === session.id && educationalStyles.chipActive]} onPress={() => onSelect(session.id)}>
            <Text style={[educationalStyles.chipText, selectedId === session.id && educationalStyles.chipTextActive]}>{formatEducationalDateTime(session.startsAt)}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

function EndSessionModal({
  visible,
  unresolvedCount,
  onClose,
  onReview,
  onResolve,
}: {
  visible: boolean;
  unresolvedCount: number;
  onClose: () => void;
  onReview: () => void;
  onResolve: (status?: 'attended' | 'attended_half' | 'no_show') => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" presentationStyle="overFullScreen" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(6,27,53,0.58)' }}>
        <View style={{ width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: colors.white, borderRadius: 8, padding: 20 }}>
          <Text style={educationalStyles.sectionTitle}>End Session</Text>
          <Text style={educationalStyles.muted}>
            {unresolvedCount
              ? `${unresolvedCount} attendance record(s) are Not Recorded.`
              : 'Attendance is complete.'}
          </Text>
          {unresolvedCount > 0 ? (
            <>
              <EducationalButton title="Mark All Attended" onPress={() => onResolve('attended')} />
              <EducationalButton title="Mark All Attended Half Session" onPress={() => onResolve('attended_half')} secondary />
              <EducationalButton title="Mark All No Show" onPress={() => onResolve('no_show')} secondary />
              <EducationalButton title="Review Individually" onPress={onReview} secondary />
            </>
          ) : (
            <EducationalButton title="End Session" onPress={() => onResolve()} />
          )}
          <EducationalButton title="Cancel" onPress={onClose} secondary />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
