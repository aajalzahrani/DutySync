export type EducationalActivityType = 'mandatory' | 'optional';
export type EducationalDeliveryMode = 'online' | 'physical' | 'blended';
export type EducationalDateMode = 'weekdays' | 'specific_dates';
export type EducationalActivityStatus =
  | 'draft'
  | 'published'
  | 'booking_closed'
  | 'in_progress'
  | 'completing'
  | 'completed'
  | 'cancelled';
export type EducationalSessionStatus =
  | 'scheduled'
  | 'booking_closed'
  | 'attendance_open'
  | 'in_progress'
  | 'ending'
  | 'completed'
  | 'cancelled';
export type EducationalBookingStatus = 'booked' | 'extra_approved' | 'cancelled';
export type EducationalAttendanceStatus =
  | 'not_recorded'
  | 'attended'
  | 'attended_half'
  | 'no_show'
  | 'present'
  | 'absent'
  | 'excused'
  | 'excused_legacy';
export type EducationalAttendanceRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type EducationalDateValue = string | number | null;

export type EducationalPerson = {
  employeeDocumentId?: string;
  authUid?: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeIdExact?: string;
  employeeIdLegacyNormalized?: string;
  fullName: string;
  role?: string;
  identitySchemaVersion?: number;
};

export type EducationalExternalSpeaker = {
  name: string;
  title?: string;
  organization?: string;
};

export type EducationalTimeSlot = {
  key: string;
  startTime: string;
  endTime: string;
};

export type EducationalActivityDraft = {
  title: string;
  description: string;
  classification: string;
  activityType: EducationalActivityType;
  deliveryMode: EducationalDeliveryMode;
  speakerType: 'internal' | 'external';
  speakers: EducationalPerson[];
  externalSpeakers: EducationalExternalSpeaker[];
  organizer: EducationalPerson | null;
  startDateKey: string;
  endDateKey: string;
  dateMode: EducationalDateMode;
  weekdays: number[];
  specificDateKeys: string[];
  timeSlots: EducationalTimeSlot[];
  excludedSessionKeys: string[];
  capacity: number;
  audienceKeys: string[];
  specificEmployees: EducationalPerson[];
  location: string;
  meetingLink: string;
  instructionKeys: string[];
  instructionNotes: string;
  bookingDeadline: string;
};

export type EducationalActivity = {
  id: string;
  title: string;
  description: string;
  classification: string;
  activityType: EducationalActivityType;
  deliveryMode: EducationalDeliveryMode;
  speakerType: 'internal' | 'external';
  speakers: EducationalPerson[];
  externalSpeakers: EducationalExternalSpeaker[];
  organizer: EducationalPerson | null;
  startDateKey: string;
  endDateKey: string;
  location: string;
  meetingLink: string;
  instructionKeys: string[];
  instructionNotes: string;
  bookingDeadline: string;
  status: EducationalActivityStatus;
  sessionCount: number;
  dateMode?: EducationalDateMode;
  weekdays?: number[];
  specificDateKeys?: string[];
  timeSlots?: EducationalTimeSlot[];
  excludedSessionKeys?: string[];
  capacity?: number;
  audienceKeys?: string[];
  specificEmployees?: EducationalPerson[];
  speakerEmployeeIdsNormalized?: string[];
  speakerEmployeeDocumentIds?: string[];
  organizerEmployeeDocumentId?: string;
  organizerEmployeeIdExact?: string;
  readyToComplete?: boolean;
  reportStatus?: 'none' | 'in_progress' | 'generating' | 'ready' | 'final' | 'frozen';
  finalReportId?: string;
  audienceSnapshotVersion?: number;
  audienceSnapshotCreatedAt?: EducationalDateValue;
  assignment?: 'speaker' | 'organizer' | 'speaker_organizer' | '';
  mandatoryNotificationSentAt?: EducationalDateValue;
  createdAt?: EducationalDateValue;
  updatedAt?: EducationalDateValue;
  publishedAt?: EducationalDateValue;
  completedAt?: EducationalDateValue;
  completionOperationId?: string;
  completionStartedAt?: EducationalDateValue;
  completionStartedBy?: string;
  completionFinishedAt?: EducationalDateValue;
  completionErrorCode?: string;
  completionStatus?: 'generating_report' | 'updating_bookings' | 'failed' | 'completed';
  completionProcessedBookingCount?: number;
  completionLastBookingId?: string;
};

export type EducationalSession = {
  id: string;
  activityId: string;
  activityTitle: string;
  activityType: EducationalActivityType;
  activityStartDateKey: string;
  activityEndDateKey: string;
  speakerNames: string[];
  sessionDateKey: string;
  startsAt: EducationalDateValue;
  endsAt: EducationalDateValue;
  deliveryMode: EducationalDeliveryMode;
  location: string;
  meetingLink: string;
  capacity: number;
  bookedCount: number;
  hasRegularSeat?: boolean;
  extraAttendeeCount: number;
  attendanceCount: number;
  status: EducationalSessionStatus;
  attendanceOpen: boolean;
  actualStartedAt?: EducationalDateValue;
  actualStartedBy?: string;
  actualEndedAt?: EducationalDateValue;
  actualEndedBy?: string;
  attendedCount?: number;
  attendedHalfCount?: number;
  noShowCount?: number;
  endingStartedAt?: EducationalDateValue;
  endingStartedBy?: string;
  endingCompletedAt?: EducationalDateValue;
  endOperationId?: string;
  endingTargetStatus?: 'attended' | 'attended_half' | 'no_show';
  endingProcessedCount?: number;
  endingLastBookingId?: string;
  endingStatus?: 'processing' | 'failed' | 'completed';
  endingErrorCode?: string;
  attendanceOpenedAt?: EducationalDateValue;
  attendanceOpenedBy?: string;
  attendanceClosedAt?: EducationalDateValue;
  activityStatus?: EducationalActivityStatus;
  bookingDeadlineAt?: EducationalDateValue;
  createdAt?: EducationalDateValue;
  updatedAt?: EducationalDateValue;
};

export type EducationalBooking = {
  id: string;
  activityId: string;
  sessionId: string;
  activityTitle: string;
  activityType?: EducationalActivityType;
  sessionDateKey: string;
  startsAt: EducationalDateValue;
  endsAt: EducationalDateValue;
  employeeName?: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeIdExact?: string;
  employeeIdLegacyNormalized?: string;
  employeeDocumentId?: string;
  employeeAuthUid?: string;
  identitySchemaVersion?: number;
  status: EducationalBookingStatus;
  activityStatus?: EducationalActivityStatus;
  sessionStatus?: EducationalSessionStatus;
  attendanceStatus: EducationalAttendanceStatus;
  bookingType: 'regular' | 'extra';
  bookedAt?: EducationalDateValue;
  cancelledAt?: EducationalDateValue;
  cancellationReason?: string;
  checkedInAt?: EducationalDateValue;
  attendanceRecordedAt?: EducationalDateValue;
  attendanceMethod?: string;
  attendanceRecordedBy?: string;
  attendanceReason?: string;
  attendanceRequestId?: string;
};

export type EducationalAttendanceRequest = {
  id: string;
  activityId: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  employeeIdExact?: string;
  employeeIdLegacyNormalized?: string;
  employeeDocumentId?: string;
  employeeAuthUid?: string;
  identitySchemaVersion?: number;
  status: EducationalAttendanceRequestStatus;
  requestedSessionId?: string;
  preferredSessionIds?: string[];
  reason?: string;
  decisionHistory?: Array<{
    status: EducationalAttendanceRequestStatus;
    requestedSessionId?: string;
    reason?: string;
    requestedAt?: EducationalDateValue;
    decidedAt?: EducationalDateValue;
    approvedSessionId?: string;
  }>;
  requestedAt?: EducationalDateValue;
  decidedAt?: EducationalDateValue;
  decidedBy?: string;
  approvedSessionId?: string;
};

export type EducationalAvailableCursor = {
  cursorStartsAtMillis: number;
  cursorId: string;
};

export type EducationalAvailablePage = {
  sessions: EducationalSession[];
  nextCursor: EducationalAvailableCursor | null;
};

export type EducationalBookingsCursor = {
  bookingsBookedAtMillis: number;
  bookingsCursorId: string;
};

export type EducationalRequestsCursor = {
  requestsRequestedAtMillis: number;
  requestsCursorId: string;
};

export type EducationalSessionOperationsPage = {
  bookings: EducationalBooking[];
  bookingsNextCursor: EducationalBookingsCursor | null;
  requests: EducationalAttendanceRequest[];
  requestsNextCursor: EducationalRequestsCursor | null;
};

export type EducationalQrBundle = {
  qrPayload: string;
  qrTokenVersion: number;
  activity: EducationalActivity;
  session: EducationalSession;
};

export type EducationalCheckInResult = {
  activityId: string;
  sessionId: string;
  bookingId: string;
  attendanceStatus: 'attended';
  alreadyPresent: boolean;
  checkedInAt: EducationalDateValue;
};

export type EducationalActivityReport = {
  schemaVersion: number;
  activity: {
    id: string;
    title: string;
    activityType: EducationalActivityType;
    classification: string;
    status: EducationalActivityStatus;
    deliveryMode: EducationalDeliveryMode;
    speakerType: 'internal' | 'external';
    internalSpeakerNames: string[];
    externalSpeakers: EducationalExternalSpeaker[];
    organizerName: string;
    location: string;
    meetingLinkPresent: boolean;
    startDateKey: string;
    endDateKey: string;
    sessionCount: number;
    audienceSnapshotCount: number;
  };
  final: boolean;
  reportStatus: 'in_progress' | 'final';
  completionOperationId?: string;
  generatedAt: string;
  completedAt?: string | null;
  attendancePercentage: number;
  targetAudienceAttendancePercentage: number | null;
  participantAttendancePercentage: number;
  counts: {
    total: number;
    attended: number;
    attendedHalf: number;
    noShow: number;
    notRecorded: number;
    notRegistered: number;
    cancelledBooking: number;
    regularBookings: number;
    extraBookings: number;
    legacyReview: number;
  };
  attendanceRows: Array<{
    employeeId: string;
    employeeName: string;
    attendanceStatus: 'attended' | 'attended_half' | 'no_show' | 'not_recorded' | 'not_registered' | 'cancelled_booking' | 'excused_legacy';
    targeted: boolean;
    targetReason: string;
    bookingType: string;
    bookingStatus: string;
    sessionDateKey: string;
    scheduledStart: EducationalDateValue;
    scheduledEnd: EducationalDateValue;
    actualStart: EducationalDateValue;
    actualEnd: EducationalDateValue;
    attendanceMethod: string;
    checkedInAt: EducationalDateValue;
    attendanceRecordedAt: EducationalDateValue;
    attendanceRecordedBy: string;
    cancellationState: string;
    extraApprovalState: string;
    organizerContext: string;
    rowSchemaVersion: number;
    sessionIds: string[];
    sessionLabels: string[];
  }>;
  sessionRows: Array<{
    sessionId: string;
    sessionDateKey: string;
    startsAt: EducationalDateValue;
    endsAt: EducationalDateValue;
    actualStartedAt: EducationalDateValue;
    actualEndedAt: EducationalDateValue;
    status: EducationalSessionStatus;
    deliveryMode: EducationalDeliveryMode;
    location: string;
    organizerName: string;
    speakerNames: string[];
    capacity: number;
    bookedCount: number;
    extraCount: number;
    attendedCount: number;
    attendedHalfCount: number;
    noShowCount: number;
    notRecordedCount: number;
    cancelledBookingCount: number;
  }>;
  audienceRows: Array<{
    employeeId: string;
    employeeName: string;
    targetReason: string;
    registrationOutcome: string;
    attendanceOutcome: string;
    sessionLabel: string;
    bookingType: string;
  }>;
};

export type EducationalActivityBundle = {
  activity: EducationalActivity;
  sessions: EducationalSession[];
  myBooking: EducationalBooking | null;
  myAttendanceRequest: EducationalAttendanceRequest | null;
  permissions: {
    canManage: boolean;
    isSpeaker: boolean;
    isOrganizer?: boolean;
    canCreateDraft?: boolean;
    canPublish?: boolean;
    canOperate?: boolean;
    canViewReport?: boolean;
  };
};

export type AvailableEducationalActivity = {
  activityId: string;
  title: string;
  activityType: EducationalActivityType;
  deliveryMode: EducationalDeliveryMode;
  speakers: string[];
  startDateKey: string;
  endDateKey: string;
  nextSession: EducationalSession;
  sessions: EducationalSession[];
  availableSessionCount: number;
  availableSeatCount: number;
};

export const EMPTY_EDUCATIONAL_ACTIVITY_DRAFT: EducationalActivityDraft = {
  title: '',
  description: '',
  classification: 'General Education',
  activityType: 'optional',
  deliveryMode: 'physical',
  speakerType: 'internal',
  speakers: [],
  externalSpeakers: [],
  organizer: null,
  startDateKey: '',
  endDateKey: '',
  dateMode: 'weekdays',
  weekdays: [],
  specificDateKeys: [],
  timeSlots: [],
  excludedSessionKeys: [],
  capacity: 1,
  audienceKeys: ['all'],
  specificEmployees: [],
  location: '',
  meetingLink: '',
  instructionKeys: [],
  instructionNotes: '',
  bookingDeadline: '',
};
