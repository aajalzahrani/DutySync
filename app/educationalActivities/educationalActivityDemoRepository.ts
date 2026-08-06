import { DEMO_PERSONAS, DemoEducationalActivity, DemoEducationalSession } from '../demo/demoRepository';
import { dispatchDemoAction, getDemoState } from '../demo/demoStore';
import {
  EducationalActivity,
  EducationalActivityBundle,
  EducationalActivityDraft,
  EducationalActivityReport,
  EducationalAvailablePage,
  EducationalBooking,
  EducationalCheckInResult,
  EducationalQrBundle,
  EducationalSession,
  EducationalSessionOperationsPage,
} from './educationalActivityTypes';
import {
  educationalCompletionBlockers,
  educationalSessionCanStart,
  normalizeEducationalAttendanceStatus,
} from './educationalActivityGovernance';
import { PublishedEducationalActivityChanges } from './educationalActivityPublishedEdit';

export function isEducationalDemoUser(user: any) {
  return user?.isDemo === true;
}

export function demoEducationalExactEmployeeId(user: any): string {
  return String(
    user?.employeeIdExact
      || user?.employeeIdRaw
      || user?.employeeId
      || user?.employeeIdNormalized
      || '',
  ).trim();
}

function activityDates(activity: DemoEducationalActivity) {
  const dates = activity.sessions
    .map((session) => session.startsAt.slice(0, 10))
    .filter(Boolean)
    .sort();
  const fallback = getDemoState().anchorIso.slice(0, 10);
  return {
    startDateKey: dates[0] || fallback,
    endDateKey: dates[dates.length - 1] || fallback,
  };
}

function mapActivity(activity: DemoEducationalActivity): EducationalActivity {
  const dates = activityDates(activity);
  const speakerDirectory = getDemoState().employees;
  return {
    id: activity.id,
    title: activity.title,
    description: activity.description,
    classification: activity.classification || 'General Education',
    activityType: activity.activityType,
    deliveryMode: activity.deliveryMode === 'hybrid' ? 'blended' : activity.deliveryMode,
    speakerType: activity.speakerType || 'internal',
    speakers: (activity.speakerType === 'external' ? [] : activity.speakerIds).map((employeeId) => {
      const employee = speakerDirectory.find((item) => item.employeeId === employeeId);
      return {
        employeeDocumentId: employee?.id || employeeId,
        employeeId,
        employeeIdExact: employee?.employeeId || employeeId,
        employeeIdNormalized: employeeId,
        fullName: employee?.fullName || 'Demo Speaker',
        role: employee?.role || 'speaker',
        identitySchemaVersion: 2,
      };
    }),
    externalSpeakers: activity.externalSpeakers || [],
    organizer: (() => {
      const employeeId = activity.organizerId || DEMO_PERSONAS.line_manager.employeeId;
      const employee = speakerDirectory.find((item) => item.employeeId === employeeId);
      return {
        employeeDocumentId: employeeId,
        employeeId,
        employeeIdExact: employeeId,
        employeeIdNormalized: employeeId,
        fullName: employee?.fullName || DEMO_PERSONAS.line_manager.fullName,
        identitySchemaVersion: 2,
      };
    })(),
    ...dates,
    location: activity.sessions[0]?.location || '',
    meetingLink: activity.deliveryMode === 'online' ? 'https://example.invalid/demo-meeting' : '',
    instructionKeys: [],
    instructionNotes: '',
    bookingDeadline: activity.sessions[0]?.startsAt || '',
    status: activity.status,
    sessionCount: activity.sessions.length,
    capacity: activity.sessions[0]?.capacity || 1,
    audienceKeys: activity.audience === 'specific_employee' ? ['specific'] : ['all'],
    specificEmployees: activity.audience === 'specific_employee'
      ? [{
        employeeDocumentId: DEMO_PERSONAS.line_manager.id,
        employeeId: DEMO_PERSONAS.line_manager.employeeId,
        employeeIdExact: DEMO_PERSONAS.line_manager.employeeId,
        employeeIdNormalized: DEMO_PERSONAS.line_manager.employeeId,
        fullName: DEMO_PERSONAS.line_manager.fullName,
        identitySchemaVersion: 2,
      }]
      : [],
    speakerEmployeeIdsNormalized: [...activity.speakerIds],
    organizerEmployeeDocumentId: activity.organizerId || DEMO_PERSONAS.line_manager.employeeId,
    organizerEmployeeIdExact: activity.organizerId || DEMO_PERSONAS.line_manager.employeeId,
  };
}

function mapSession(activity: DemoEducationalActivity, session: DemoEducationalSession): EducationalSession {
  const mappedActivity = mapActivity(activity);
  return {
    id: session.id,
    activityId: activity.id,
    activityTitle: activity.title,
    activityType: activity.activityType,
    activityStartDateKey: mappedActivity.startDateKey,
    activityEndDateKey: mappedActivity.endDateKey,
    speakerNames: mappedActivity.speakers.map((speaker) => speaker.fullName),
    sessionDateKey: session.startsAt.slice(0, 10),
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    deliveryMode: session.deliveryMode === 'hybrid' ? 'blended' : session.deliveryMode,
    location: session.location,
    meetingLink: session.deliveryMode === 'online' ? 'https://example.invalid/demo-meeting' : '',
    capacity: session.capacity,
    bookedCount: session.bookedCount,
    hasRegularSeat: session.bookedCount < session.capacity,
    extraAttendeeCount: session.extraAttendeeCount,
    attendanceCount: session.attendanceCount,
    status: session.status,
    attendanceOpen: session.attendanceOpen,
    actualStartedAt: session.actualStartedAt || null,
    actualEndedAt: session.actualEndedAt || null,
    cancellationType: session.cancellationType || '',
    activityStatus: activity.status,
    bookingDeadlineAt: session.startsAt,
  };
}

function findActivity(activityId: string) {
  return getDemoState().educationalActivities.find((activity) => activity.id === activityId);
}

function findSession(sessionId: string) {
  for (const activity of getDemoState().educationalActivities) {
    const session = activity.sessions.find((item) => item.id === sessionId);
    if (session) return { activity, session };
  }
  return null;
}

function mapBooking(booking: ReturnType<typeof getDemoState>['educationalBookings'][number]): EducationalBooking | null {
  const result = findSession(booking.sessionId);
  if (!result) return null;
  return {
    id: booking.id,
    activityId: booking.activityId,
    sessionId: booking.sessionId,
    activityTitle: result.activity.title,
    activityType: result.activity.activityType,
    sessionDateKey: result.session.startsAt.slice(0, 10),
    startsAt: result.session.startsAt,
    endsAt: result.session.endsAt,
    employeeName: DEMO_PERSONAS.line_manager.fullName,
    employeeId: booking.employeeId,
    employeeIdExact: booking.employeeId,
    employeeIdNormalized: booking.employeeId,
    employeeDocumentId: booking.employeeId,
    identitySchemaVersion: 2,
    status: booking.status,
    activityStatus: result.activity.status,
    sessionStatus: result.session.status,
    attendanceStatus: booking.attendanceStatus,
    bookingType: booking.bookingType,
    checkedInAt: booking.checkedInAt || null,
  };
}

export async function loadDemoAvailableEducationalSessions(user?: any): Promise<EducationalAvailablePage> {
  const sessions = getDemoState().educationalActivities
    .filter((activity) => ['published', 'in_progress'].includes(activity.status))
    .flatMap((activity) => activity.sessions.map((session) => mapSession(activity, session)));
  const bookings = await loadDemoEducationalBookings(user || DEMO_PERSONAS.line_manager);
  const nextBooking = [...bookings]
    .filter((booking) => booking.status !== 'cancelled' && Date.parse(String(booking.startsAt || '')) > Date.now())
    .sort((left, right) => Date.parse(String(left.startsAt || '')) - Date.parse(String(right.startsAt || '')))[0]
    || null;
  const mandatoryActionCount = sessions.filter((session) => session.activityType === 'mandatory').length;
  return {
    sessions,
    nextCursor: null,
    summary: {
      visibleActivityCount: sessions.length,
      hasMoreAvailable: false,
      mandatoryActionCount,
      selfBookableCount: sessions.length,
      managedActivityCount: 0,
      nextBooking,
      recommendedTab: sessions.length ? 'available' : nextBooking ? 'bookings' : 'available',
    },
  };
}

export async function loadDemoEducationalBookings(user: any): Promise<EducationalBooking[]> {
  const employeeId = demoEducationalExactEmployeeId(user);
  return getDemoState().educationalBookings
    .filter((booking) => booking.employeeId === employeeId)
    .map(mapBooking)
    .filter((booking): booking is EducationalBooking => !!booking);
}

export async function loadDemoSpeakerEducationalActivities(user: any): Promise<EducationalActivity[]> {
  const employeeId = demoEducationalExactEmployeeId(user);
  return getDemoState().educationalActivities
    .filter((activity) => activity.speakerIds.includes(employeeId) || activity.organizerId === employeeId)
    .map((activity) => ({
      ...mapActivity(activity),
      assignment: activity.speakerIds.includes(employeeId) && activity.organizerId === employeeId
        ? 'speaker_organizer' as const
        : activity.organizerId === employeeId
          ? 'organizer' as const
          : 'speaker' as const,
    }));
}

export async function loadDemoManagedEducationalActivities(user: any) {
  const role = String(user?.role || '').toLowerCase();
  const employeeId = demoEducationalExactEmployeeId(user);
  return {
    activities: getDemoState().educationalActivities
      .filter((activity) => role === 'owner'
        || (role === 'operation' && activity.status !== 'draft')
        || activity.organizerId === employeeId
        || activity.speakerIds.includes(employeeId))
      .map(mapActivity),
    nextCursor: null,
  };
}

export async function loadDemoEducationalActivityBundle(activityId: string, user: any): Promise<EducationalActivityBundle> {
  const activity = findActivity(activityId);
  if (!activity) throw new Error('Activity unavailable.');
  const employeeId = demoEducationalExactEmployeeId(user);
  const booking = getDemoState().educationalBookings
    .find((item) => item.activityId === activityId && item.employeeId === employeeId);
  return {
    activity: mapActivity(activity),
    sessions: activity.sessions.map((session) => mapSession(activity, session)),
    myBooking: booking ? mapBooking(booking) : null,
    myAttendanceRequest: null,
    permissions: {
      canManage: ['line_manager', 'operation', 'owner'].includes(String(user?.role || '').toLowerCase()),
      isSpeaker: activity.speakerType !== 'external' && activity.speakerIds.includes(employeeId),
      isOrganizer: activity.organizerId === employeeId,
      canCreateDraft: ['line_manager', 'operation', 'owner'].includes(String(user?.role || '').toLowerCase()),
      canPublish: ['line_manager', 'operation', 'owner'].includes(String(user?.role || '').toLowerCase()),
      canOperate: activity.speakerIds.includes(employeeId)
        || activity.organizerId === employeeId
        || ['line_manager', 'operation', 'owner'].includes(String(user?.role || '').toLowerCase()),
      canViewReport: ['line_manager', 'operation', 'owner'].includes(String(user?.role || '').toLowerCase()),
    },
  };
}

export async function loadDemoEducationalSessionOperations(sessionId: string): Promise<EducationalSessionOperationsPage> {
  const bookings = getDemoState().educationalBookings
    .filter((booking) => booking.sessionId === sessionId)
    .map(mapBooking)
    .filter((booking): booking is EducationalBooking => !!booking);
  const active = bookings.filter((booking) => booking.status !== 'cancelled');
  return {
    bookings,
    bookingTotals: {
      total: bookings.length,
      active: active.length,
      cancelled: bookings.length - active.length,
      unresolved: active.filter((booking) => normalizeEducationalAttendanceStatus(
        booking.attendanceStatus,
      ) === 'not_recorded').length,
      attended: active.filter((booking) => normalizeEducationalAttendanceStatus(
        booking.attendanceStatus,
      ) === 'attended').length,
      attendedHalf: active.filter((booking) => normalizeEducationalAttendanceStatus(
        booking.attendanceStatus,
      ) === 'attended_half').length,
      noShow: active.filter((booking) => normalizeEducationalAttendanceStatus(
        booking.attendanceStatus,
      ) === 'no_show').length,
    },
    bookingsNextCursor: null,
    requests: [],
    requestTotals: {
      total: 0,
      pending: 0,
      approved: 0,
      rejected: 0,
      cancelled: 0,
    },
    requestsNextCursor: null,
  };
}

export async function saveDemoEducationalActivityDraft(draft: EducationalActivityDraft, activityId?: string) {
  const id = activityId || `DEMO-EDU-LOCAL-${Date.now()}`;
  const existing = findActivity(id);
  const startDate = draft.specificDateKeys[0] || draft.startDateKey || getDemoState().anchorIso.slice(0, 10);
  const slot = draft.timeSlots[0] || { startTime: '09:00', endTime: '10:00' };
  const startsAt = `${startDate}T${slot.startTime}:00+03:00`;
  const endsAt = `${startDate}T${slot.endTime}:00+03:00`;
  dispatchDemoAction({
    type: 'upsert_education_activity',
    activity: {
      id,
      title: draft.title,
      description: draft.description,
      classification: draft.classification,
      activityType: draft.activityType,
      audience: draft.audienceKeys.includes('specific') ? 'specific_employee' : 'all_staff',
      status: existing?.status || 'draft',
      deliveryMode: draft.deliveryMode === 'blended' ? 'hybrid' : draft.deliveryMode,
      speakerType: draft.speakerType,
      speakerIds: draft.speakers.map((speaker) => String(speaker.employeeIdNormalized || speaker.employeeId || '')).filter(Boolean),
      externalSpeakers: draft.externalSpeakers,
      organizerId: String(
        draft.organizer?.employeeIdExact
        || draft.organizer?.employeeIdNormalized
        || draft.organizer?.employeeId
        || DEMO_PERSONAS.line_manager.employeeId,
      ),
      sessions: existing?.sessions.length ? existing.sessions : [{
        id: `DEMO-SESSION-LOCAL-${Date.now()}`,
        activityId: id,
        startsAt,
        endsAt,
        deliveryMode: draft.deliveryMode === 'blended' ? 'hybrid' : draft.deliveryMode,
        location: draft.location || 'Demo Training Room',
        capacity: draft.capacity,
        bookedCount: 0,
        extraAttendeeCount: 0,
        attendanceCount: 0,
        status: 'scheduled',
        attendanceOpen: false,
        qrVersion: 1,
      }],
    },
  });
  return { activityId: id };
}

export async function updateDemoPublishedEducationalActivity(
  activityId: string,
  changes: PublishedEducationalActivityChanges,
) {
  const existing = findActivity(activityId);
  if (existing) {
    dispatchDemoAction({
      type: 'upsert_education_activity',
      activity: {
        ...existing,
        title: changes.title,
        description: changes.description,
        classification: changes.classification,
        activityType: changes.activityType,
        deliveryMode: changes.deliveryMode === 'blended' ? 'hybrid' : changes.deliveryMode,
        speakerIds: changes.speakers.map((speaker) => String(speaker.employeeIdNormalized || speaker.employeeId || '')).filter(Boolean),
        externalSpeakers: changes.externalSpeakers,
        organizerId: String(
          changes.organizer?.employeeIdExact
          || changes.organizer?.employeeIdNormalized
          || changes.organizer?.employeeId
          || existing.organizerId
          || '',
        ),
      },
    });
  }
  return { activityId, updated: true };
}

export async function bookDemoEducationalSession(activityId: string, sessionId: string, user: any) {
  const result = findSession(sessionId);
  if (!result
    || result.activity.id !== activityId
    || result.activity.status !== 'published'
    || result.session.status !== 'scheduled'
    || Date.parse(getDemoState().anchorIso) >= Date.parse(result.session.startsAt)
    || result.session.bookedCount >= result.session.capacity) {
    throw new Error('This session is unavailable.');
  }
  dispatchDemoAction({
    type: 'book_education',
    activityId,
    sessionId,
    employeeId: demoEducationalExactEmployeeId(user),
  });
  return { booked: true };
}

export async function cancelDemoEducationalBooking(bookingId: string) {
  const booking = getDemoState().educationalBookings.find((item) => item.id === bookingId);
  const result = booking ? findSession(booking.sessionId) : null;
  if (!booking
    || booking.status === 'cancelled'
    || !result
    || normalizeEducationalAttendanceStatus(booking.attendanceStatus) !== 'not_recorded'
    || result.session.status !== 'scheduled'
    || Date.parse(getDemoState().anchorIso) >= Date.parse(result.session.startsAt)) {
    throw new Error('This booking cannot be cancelled.');
  }
  dispatchDemoAction({ type: 'cancel_education', bookingId });
  return { cancelled: true };
}

export async function setDemoEducationalAttendanceOpen(sessionId: string, open: boolean) {
  dispatchDemoAction({ type: 'set_attendance_open', sessionId, open });
  return { open };
}

export async function startDemoEducationalSession(sessionId: string) {
  const result = findSession(sessionId);
  if (!result || !educationalSessionCanStart(mapSession(result.activity, result.session), Date.parse(getDemoState().anchorIso))) {
    throw new Error('This session cannot be started yet.');
  }
  dispatchDemoAction({ type: 'start_education_session', sessionId });
  return { sessionId, status: 'in_progress', attendanceOpen: true };
}

export async function endDemoEducationalSession(
  sessionId: string,
  bulkAttendanceStatus?: EducationalBooking['attendanceStatus'],
) {
  const normalized = bulkAttendanceStatus === 'present'
    ? 'attended'
    : bulkAttendanceStatus === 'absent'
      ? 'no_show'
      : bulkAttendanceStatus;
  if (normalized === 'excused' || normalized === 'excused_legacy') {
    throw new Error('Legacy Excused attendance requires review.');
  }
  const result = findSession(sessionId);
  if (!result || result.session.status !== 'in_progress') throw new Error('Start the session before ending it.');
  const unresolved = getDemoState().educationalBookings.filter((booking) =>
    booking.sessionId === sessionId
    && booking.status !== 'cancelled'
    && normalizeEducationalAttendanceStatus(booking.attendanceStatus) === 'not_recorded');
  if (unresolved.length && (!normalized || normalized === 'not_recorded')) {
    throw new Error(`${unresolved.length} attendance record(s) still need review.`);
  }
  dispatchDemoAction({
    type: 'end_education_session',
    sessionId,
    bulkStatus: normalized as 'attended' | 'attended_half' | 'no_show' | 'not_recorded' | undefined,
  });
  return { sessionId, status: 'completed' };
}

export async function getDemoEducationalSessionQr(sessionId: string): Promise<EducationalQrBundle> {
  const result = findSession(sessionId);
  if (!result) throw new Error('Session unavailable.');
  return {
    qrPayload: `DSA1.${sessionId}.DEMO_LOCAL_TOKEN_${String(result.session.qrVersion).padStart(4, '0')}.${result.session.qrVersion}`,
    qrTokenVersion: result.session.qrVersion,
    activity: mapActivity(result.activity),
    session: mapSession(result.activity, result.session),
  };
}

export async function checkInDemoEducationalSession(input: {
  qrPayload: string;
  activityId: string;
  sessionId: string;
  bookingId?: string;
  user: any;
}): Promise<EducationalCheckInResult> {
  const result = findSession(input.sessionId);
  if (!result || result.activity.id !== input.activityId) throw new Error('This QR belongs to another session.');
  const currentQr = await getDemoEducationalSessionQr(input.sessionId);
  if (input.qrPayload !== currentQr.qrPayload) throw new Error('This QR code has expired.');
  if (!result.session.attendanceOpen) throw new Error('Attendance is not open yet.');
  const employeeId = demoEducationalExactEmployeeId(input.user);
  const booking = getDemoState().educationalBookings.find((item) =>
    item.sessionId === input.sessionId
    && item.employeeId === employeeId
    && item.status !== 'cancelled',
  );
  if (!booking) throw new Error('You are not registered for this session.');
  const alreadyPresent = ['present', 'attended'].includes(booking.attendanceStatus);
  dispatchDemoAction({ type: 'demo_scan', sessionId: input.sessionId, employeeId, outcome: 'valid' });
  const updated = getDemoState().educationalBookings.find((item) => item.id === booking.id);
  return {
    activityId: input.activityId,
    sessionId: input.sessionId,
    bookingId: booking.id,
    attendanceStatus: 'attended',
    alreadyPresent,
    checkedInAt: updated?.checkedInAt || getDemoState().anchorIso,
  };
}

export async function setDemoEducationalManualAttendance(bookingId: string, status: string) {
  const current = getDemoState().educationalBookings.find((item) => item.id === bookingId);
  const activity = current ? findActivity(current.activityId) : null;
  if (!current || ['completing', 'completed'].includes(activity?.status || '')) {
    throw new Error('Attendance is locked.');
  }
  const normalized = status === 'present'
    ? 'attended'
    : status === 'absent'
      ? 'no_show'
      : status as EducationalBooking['attendanceStatus'];
  if (normalized === 'excused' || normalized === 'excused_legacy') {
    throw new Error('Legacy Excused attendance requires review.');
  }
  dispatchDemoAction({ type: 'set_manual_attendance', bookingId, status: normalized });
  return { updated: true };
}

export async function loadDemoEducationalActivityReport(activityId: string): Promise<EducationalActivityReport> {
  const activity = findActivity(activityId);
  if (!activity) throw new Error('Activity unavailable.');
  const bookings = getDemoState().educationalBookings.filter((item) => item.activityId === activityId);
  const rowsByEmployee = new Map<string, EducationalActivityReport['attendanceRows'][number]>();
  const precedence: Record<string, number> = {
    excused_legacy: 6,
    attended: 5,
    attended_half: 4,
    no_show: 3,
    not_recorded: 2,
    cancelled_booking: 1,
    not_registered: 0,
  };
  bookings.forEach((booking) => {
    const employee = getDemoState().employees.find((item) => item.employeeId === booking.employeeId);
    const result = findSession(booking.sessionId);
    const attendanceStatus = booking.status === 'cancelled'
      ? 'cancelled_booking' as const
      : normalizeEducationalAttendanceStatus(booking.attendanceStatus);
    const current = rowsByEmployee.get(booking.employeeId);
    const nextStatus = !current || precedence[attendanceStatus] > precedence[current.attendanceStatus]
      ? attendanceStatus
      : current.attendanceStatus;
    rowsByEmployee.set(booking.employeeId, {
      employeeId: booking.employeeId,
      employeeName: employee?.fullName || 'Demo Employee',
      attendanceStatus: nextStatus,
      targeted: activity.activityType === 'mandatory',
      targetReason: activity.activityType === 'mandatory' ? 'Mandatory audience' : '',
      bookingType: current?.bookingType === 'extra' || booking.bookingType === 'extra' ? 'extra' : 'regular',
      bookingStatus: booking.status,
      sessionDateKey: result?.session.startsAt.slice(0, 10) || '',
      scheduledStart: result?.session.startsAt || null,
      scheduledEnd: result?.session.endsAt || null,
      actualStart: result?.session.actualStartedAt || null,
      actualEnd: result?.session.actualEndedAt || null,
      attendanceMethod: booking.checkedInAt ? 'qr' : 'manual',
      checkedInAt: booking.checkedInAt || null,
      attendanceRecordedAt: booking.checkedInAt || null,
      attendanceRecordedBy: '',
      cancellationState: booking.status === 'cancelled' ? 'cancelled' : '',
      extraApprovalState: booking.status === 'extra_approved' ? 'approved' : '',
      organizerContext: mapActivity(activity).organizer?.fullName || '',
      rowSchemaVersion: 2,
      sessionIds: Array.from(new Set([...(current?.sessionIds || []), booking.sessionId])),
      sessionLabels: Array.from(new Set([...(current?.sessionLabels || []), booking.sessionId])),
    });
  });
  if (activity.activityType === 'mandatory') {
    getDemoState().employees.filter((employee) => employee.staffActive).forEach((employee) => {
      if (rowsByEmployee.has(employee.employeeId)) return;
      rowsByEmployee.set(employee.employeeId, {
        employeeId: employee.employeeId,
        employeeName: employee.fullName,
        attendanceStatus: 'not_registered',
        targeted: true,
        targetReason: 'Mandatory audience',
        bookingType: '',
        bookingStatus: 'not_registered',
        sessionDateKey: '',
        scheduledStart: null,
        scheduledEnd: null,
        actualStart: null,
        actualEnd: null,
        attendanceMethod: '',
        checkedInAt: null,
        attendanceRecordedAt: null,
        attendanceRecordedBy: '',
        cancellationState: '',
        extraApprovalState: '',
        organizerContext: mapActivity(activity).organizer?.fullName || '',
        rowSchemaVersion: 2,
        sessionIds: [],
        sessionLabels: [],
      });
    });
  }
  const attendanceRows = Array.from(rowsByEmployee.values());
  const count = (status: string) => attendanceRows.filter((row) => row.attendanceStatus === status).length;
  const participantDenominator = count('attended') + count('attended_half') + count('no_show');
  const participantAttendancePercentage = participantDenominator
    ? Math.round((((count('attended') + count('attended_half') * 0.5)
      / participantDenominator) * 10000)) / 100
    : 0;
  const targetedRows = attendanceRows.filter((row) => row.targeted);
  const targetedAttended = targetedRows.filter((row) => row.attendanceStatus === 'attended').length;
  const targetedAttendedHalf = targetedRows
    .filter((row) => row.attendanceStatus === 'attended_half').length;
  const targetAudienceAttendancePercentage = activity.activityType === 'mandatory'
    ? (targetedRows.length
      ? Math.round((((targetedAttended + targetedAttendedHalf * 0.5)
        / targetedRows.length) * 10000)) / 100
      : 0)
    : null;
  return {
    schemaVersion: 3,
    activity: {
      id: activity.id,
      title: activity.title,
      activityType: activity.activityType,
      classification: activity.classification || 'General Education',
      status: activity.status,
      deliveryMode: activity.deliveryMode === 'hybrid' ? 'blended' : activity.deliveryMode,
      speakerType: activity.speakerType || 'internal',
      internalSpeakerNames: activity.speakerType === 'external'
        ? []
        : activity.speakerIds.map((employeeId) => (
          getDemoState().employees.find((item) => item.employeeId === employeeId)?.fullName
            || 'Demo Speaker'
        )),
      externalSpeakers: activity.externalSpeakers || [],
      organizerName: mapActivity(activity).organizer?.fullName || '',
      location: activity.sessions[0]?.location || '',
      meetingLinkPresent: activity.deliveryMode === 'online',
      startDateKey: activityDates(activity).startDateKey,
      endDateKey: activityDates(activity).endDateKey,
      sessionCount: activity.sessions.length,
      audienceSnapshotCount: activity.activityType === 'mandatory'
        ? getDemoState().employees.filter((employee) => employee.staffActive).length
        : 0,
    },
    final: activity.status === 'completed',
    reportStatus: activity.status === 'completed' ? 'final' : 'in_progress',
    completionOperationId: activity.status === 'completed'
      ? `DEMO-COMPLETION-${activity.id}`
      : '',
    generatedAt: getDemoState().anchorIso,
    completedAt: activity.status === 'completed' ? getDemoState().anchorIso : null,
    attendancePercentage: activity.activityType === 'mandatory'
      ? targetAudienceAttendancePercentage
      : participantAttendancePercentage,
    targetAudienceAttendancePercentage,
    participantAttendancePercentage,
    counts: {
      total: attendanceRows.length,
      attended: count('attended'),
      attendedHalf: count('attended_half'),
      noShow: count('no_show'),
      notRecorded: count('not_recorded'),
      notRegistered: count('not_registered'),
      cancelledBooking: count('cancelled_booking'),
      regularBookings: attendanceRows.filter((row) => row.bookingType === 'regular').length,
      extraBookings: attendanceRows.filter((row) => row.bookingType === 'extra').length,
      legacyReview: count('excused_legacy'),
    },
    attendanceRows,
    sessionRows: activity.sessions.map((session) => ({
      sessionId: session.id,
      sessionDateKey: session.startsAt.slice(0, 10),
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      actualStartedAt: session.actualStartedAt || null,
      actualEndedAt: session.actualEndedAt || null,
      status: session.status,
      deliveryMode: session.deliveryMode === 'hybrid' ? 'blended' : session.deliveryMode,
      location: session.location,
      organizerName: mapActivity(activity).organizer?.fullName || '',
      speakerNames: mapActivity(activity).speakers.map((speaker) => speaker.fullName),
      capacity: session.capacity,
      bookedCount: bookings.filter((item) => item.sessionId === session.id && item.bookingType === 'regular' && item.status !== 'cancelled').length,
      extraCount: bookings.filter((item) => item.sessionId === session.id && item.bookingType === 'extra' && item.status !== 'cancelled').length,
      attendedCount: bookings.filter((item) => item.sessionId === session.id && ['present', 'attended'].includes(item.attendanceStatus)).length,
      attendedHalfCount: bookings.filter((item) => item.sessionId === session.id && item.attendanceStatus === 'attended_half').length,
      noShowCount: bookings.filter((item) => item.sessionId === session.id && ['absent', 'no_show'].includes(item.attendanceStatus)).length,
      notRecordedCount: bookings.filter((item) => item.sessionId === session.id && item.attendanceStatus === 'not_recorded').length,
      cancelledBookingCount: bookings.filter((item) => item.sessionId === session.id && item.status === 'cancelled').length,
    })),
    audienceRows: attendanceRows.map((row) => ({
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      targetReason: row.targetReason,
      registrationOutcome: row.bookingStatus,
      attendanceOutcome: row.attendanceStatus,
      sessionLabel: row.sessionLabels[0] || '',
      bookingType: row.bookingType,
    })),
  };
}

export async function updateDemoEducationalActivityStatus(
  activityId: string,
  status: DemoEducationalActivity['status'],
) {
  if (status === 'completed') {
    const activity = findActivity(activityId);
    if (!activity) throw new Error('Activity unavailable.');
    const blockers = educationalCompletionBlockers({
      activity: mapActivity(activity),
      sessions: activity.sessions.map((session) => mapSession(activity, session)),
      bookings: getDemoState().educationalBookings
        .filter((booking) => booking.activityId === activityId)
        .map(mapBooking)
        .filter((booking): booking is EducationalBooking => !!booking),
      pendingRequestCount: 0,
    });
    if (blockers.length) throw new Error(blockers[0]);
  }
  dispatchDemoAction({
    type: 'set_education_activity_status',
    activityId,
    status,
  });
  return { updated: true };
}

export async function cancelDemoEducationalSession(
  sessionId: string,
  cancellationType: 'cancelled' | 'not_held' = 'cancelled',
) {
  dispatchDemoAction({ type: 'cancel_education_session', sessionId, cancellationType });
  return { cancelled: true, cancellationType };
}

export async function regenerateDemoEducationalSessionQr(sessionId: string) {
  dispatchDemoAction({ type: 'regenerate_education_qr', sessionId });
  return getDemoEducationalSessionQr(sessionId);
}

export async function recordDemoEducationalAction(message: string) {
  dispatchDemoAction({ type: 'record_action', message });
  return { completed: true };
}
