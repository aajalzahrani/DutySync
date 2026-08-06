export type EducationalActivityType = 'mandatory' | 'optional';
export type EducationalDeliveryMode = 'online' | 'physical' | 'blended';
export type EducationalDateMode = 'weekdays' | 'specific_dates';
export type EducationalStructureMode = 'repeated_offering' | 'multi_session_course';
export type EducationalRegistrationMode = 'self_booking' | 'auto_enroll' | 'manager_assignment';
export type EducationalAttendancePolicy = 'manual_control' | 'fixed_time_window';
export type EducationalCapacityPolicy = 'strict_capacity' | 'waitlist' | 'approved_overbooking';
export type EducationalAudiencePolicy = 'snapshot_at_publish' | 'live_until_registration_close';
export type EducationalCompletionRule = 'attend_all_required' | 'minimum_attendance_percentage';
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
export type EducationalAttendanceRequestType = 'extra_capacity' | 'waitlist';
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

export type EducationalActivityPolicyFields = {
  schemaVersion: number;
  structureMode: EducationalStructureMode;
  registrationMode: EducationalRegistrationMode;
  attendancePolicy: EducationalAttendancePolicy;
  attendanceOpenMinutesBefore: number;
  attendanceCloseMinutesAfter: number;
  capacityPolicy: EducationalCapacityPolicy;
  maxExtraAttendees: number;
  audiencePolicy: EducationalAudiencePolicy;
  completionRule: EducationalCompletionRule;
  minimumAttendancePercentage: number;
  halfAttendanceCreditPercentage: number;
};

export type EducationalActivityDraft = EducationalActivityPolicyFields & {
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

export type EducationalActivity = Partial<EducationalActivityPolicyFields> & {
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
  requiredSessionCount?: number;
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
  audienceSnapshotRevision?: number;
  audienceSnapshotCount?: number;
  audienceSnapshotCreatedAt?: EducationalDateValue;
  audienceRevisionState?: 'refreshing_snapshot' | 'complete' | 'failed_rolled_back' | string;
  assignment?: 'speaker' | 'organizer' | 'speaker_organizer' | '';
  mandatoryNotificationSentAt?: EducationalDateValue;
  mandatoryNotificationAudienceRevision?: number;
  mandatoryNotificationRecipientCount?: number;
  mandatoryNotificationRecipientCountLatest?: number;
  mandatoryNotificationCampaignStatus?: 'pending' | 'processing' | 'completed' | 'interrupted' | string;
  mandatoryNotificationCampaignAudienceRevision?: number;
  mandatoryNotificationStartedAt?: EducationalDateValue;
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
  registeredEmployeeCount?: number;
  registrationBookingCount?: number;
  autoEnrollmentState?: 'pending' | 'processing' | 'completed' | 'failed';
  autoEnrollmentOperationVersion?: number;
  autoEnrollmentProcessedEmployeeCount?: number;
  autoEnrollmentFailedEmployeeCount?: number;
  autoEnrollmentStartedAt?: EducationalDateValue;
  autoEnrollmentCompletedAt?: EducationalDateValue;
  autoEnrollmentUpdatedAt?: EducationalDateValue;
};

export type EducationalSession = {
  id: string;
  activityId: string;
  activityTitle: string;
  activityType: EducationalActivityType;
  activityStartDateKey: string;
  activityEndDateKey: string;
  speakerNames: string[];
  required?: boolean;
  requiredSessionCount?: number;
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
  cancellationType?: 'cancelled' | 'not_held' | '';
  cancellationReason?: string;
  cancelledAt?: EducationalDateValue;
  cancelledBy?: string;
  availabilityState?: 'available' | 'all_full' | 'registration_closed' | 'no_future_sessions' | '';
  bookableSessionCount?: number;
  futureSessionCount?: number;
  totalAvailableSeats?: number;
  bookingDeadlineAt?: EducationalDateValue;
  structureMode?: EducationalStructureMode;
  registrationMode?: EducationalRegistrationMode;
  attendancePolicy?: EducationalAttendancePolicy;
  attendanceOpenMinutesBefore?: number;
  attendanceCloseMinutesAfter?: number;
  capacityPolicy?: EducationalCapacityPolicy;
  maxExtraAttendees?: number;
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
  enrollmentGroupId?: string;
  enrollmentMode?: EducationalRegistrationMode;
  structureMode?: EducationalStructureMode;
  requiredSession?: boolean;
  courseSessionCount?: number;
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
  requestType?: EducationalAttendanceRequestType;
  queuePosition?: number;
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

export type EducationalHomeSummary = {
  visibleActivityCount: number;
  hasMoreAvailable: boolean;
  mandatoryActionCount: number;
  selfBookableCount: number;
  managedActivityCount: number;
  nextBooking: EducationalBooking | null;
  recommendedTab: 'available' | 'bookings';
};

export type EducationalAvailablePage = {
  sessions: EducationalSession[];
  nextCursor: EducationalAvailableCursor | null;
  summary?: EducationalHomeSummary | null;
};

export type EducationalOperationalReminderCounts = {
  total: number;
  pending: number;
  enqueued: number;
  staged: number;
  completed: number;
  cancelled: number;
  expired: number;
};

export type EducationalOperationalOverview = {
  activityId: string;
  audienceRevision: number;
  audienceCount: number;
  waitlistedCount: number;
  mandatoryCampaign: {
    applicable: boolean;
    status: string;
    completedRevision: number;
    currentRevision: number;
    latestRecipientCount: number;
    totalRecipientCount: number;
    startedAt?: EducationalDateValue;
    sentAt?: EducationalDateValue;
  };
  autoEnrollment: {
    applicable: boolean;
    status: string;
    processed: number;
    failed: number;
    target: number;
  };
  reminders: EducationalOperationalReminderCounts;
  generatedAt: string;
};

export type EducationalCoverageEmployee = {
  employeeDocumentId?: string;
  employeeAuthUid?: string;
  employeeId: string;
  employeeIdExact?: string;
  fullName: string;
  targetReason: string;
  waitlisted: boolean;
};

export type EducationalNotRegisteredPage = {
  activityId: string;
  audienceRevision: number;
  targetAudienceCount: number;
  registeredCount: number;
  notRegisteredCount: number;
  waitlistedCount: number;
  employees: EducationalCoverageEmployee[];
  nextOffset: number | null;
};

export type EducationalBookingsCursor = {
  bookingsBookedAtMillis: number;
  bookingsCursorId: string;
};

export type EducationalRequestsCursor = {
  requestsRequestedAtMillis: number;
  requestsCursorId: string;
};

export type EducationalSessionBookingTotals = {
  total: number;
  active: number;
  cancelled: number;
  unresolved: number;
  attended: number;
  attendedHalf: number;
  noShow: number;
};

export type EducationalSessionRequestTotals = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
};

export type EducationalSessionOperationsPage = {
  bookings: EducationalBooking[];
  bookingTotals: EducationalSessionBookingTotals | null;
  bookingsNextCursor: EducationalBookingsCursor | null;
  requests: EducationalAttendanceRequest[];
  requestTotals: EducationalSessionRequestTotals | null;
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
    structureMode?: EducationalStructureMode;
    registrationMode?: EducationalRegistrationMode;
    completionRule?: EducationalCompletionRule;
    minimumAttendancePercentage?: number;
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
    courseCompleted?: number;
    courseIncomplete?: number;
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
    structureMode?: EducationalStructureMode;
    courseCompleted?: boolean | null;
    courseAttendancePercentage?: number | null;
    requiredSessionCount?: number;
    attendedSessionCredits?: number;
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
  myBookings?: EducationalBooking[];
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
  availabilityState: 'available' | 'all_full';
  structureMode?: EducationalStructureMode;
  registrationMode?: EducationalRegistrationMode;
  availableSessionCount: number;
  availableSeatCount: number;
};

export const EMPTY_EDUCATIONAL_ACTIVITY_DRAFT: EducationalActivityDraft = {
  schemaVersion: 2,
  structureMode: 'repeated_offering',
  registrationMode: 'self_booking',
  attendancePolicy: 'manual_control',
  attendanceOpenMinutesBefore: 15,
  attendanceCloseMinutesAfter: 30,
  capacityPolicy: 'approved_overbooking',
  maxExtraAttendees: 5,
  audiencePolicy: 'snapshot_at_publish',
  completionRule: 'attend_all_required',
  minimumAttendancePercentage: 100,
  halfAttendanceCreditPercentage: 50,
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
