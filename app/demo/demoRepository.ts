import type { RosterItem } from '../useRoster';

export type DemoPersonaKey = 'employee' | 'line_manager' | 'operation' | 'speaker' | 'owner';
export type DemoScenarioKey = 'default' | 'empty' | 'offline';

export type DemoPersona = {
  key: DemoPersonaKey;
  id: string;
  employeeId: string;
  employeeIdNormalized: string;
  fullName: string;
  employeeName: string;
  email: string;
  phone: string;
  extension: string;
  department: string;
  workingArea: string;
  role: string;
  isActive: true;
  isDemo: true;
  policyAcceptedVersion: 'demo';
};

export type DemoDirectoryRecord = {
  id: string;
  employeeId: string;
  employeeIdNormalized: string;
  fullName: string;
  email: string;
  phone: string;
  extension: string;
  department: string;
  section: string;
  position: string;
  role: string;
  workingAreas: string;
  staffActive: boolean;
};

export type DemoRequest = {
  id: string;
  requestType: string;
  employeeId: string;
  employeeName: string;
  status: 'Draft' | 'Pending' | 'Approved' | 'Rejected' | 'Cancelled' | 'Completed';
  startDate: string;
  endDate: string;
  totalDays: number;
  notes: string;
  createdAt: string;
};

export type DemoSwap = {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  yourShiftDate: string;
  yourShiftType: string;
  colleagueShiftDate: string;
  colleagueShiftType: string;
  status: 'pending_b' | 'pending_supervisor' | 'approved' | 'rejected' | 'cancelled' | 'ineligible';
  employeeBResponse: string;
  operationDecision: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  timeline: Array<{ step: string; label: string; by: string; at: string }>;
};

export type DemoEvent = {
  id: string;
  title: string;
  type: string;
  status: 'available' | 'registered' | 'full' | 'completed' | 'cancelled';
  startsAt: string;
  endsAt: string;
  deliveryMode: 'physical' | 'online';
  location: string;
  organizer: string;
  capacity: number;
  registeredCount: number;
  registeredEmployeeIds: string[];
};

export type DemoEducationalSession = {
  id: string;
  activityId: string;
  startsAt: string;
  endsAt: string;
  deliveryMode: 'physical' | 'online' | 'hybrid';
  location: string;
  capacity: number;
  bookedCount: number;
  extraAttendeeCount: number;
  attendanceCount: number;
  status: 'scheduled' | 'booking_closed' | 'attendance_open' | 'in_progress' | 'ending' | 'completed' | 'cancelled';
  attendanceOpen: boolean;
  qrVersion: number;
  actualStartedAt?: string;
  actualEndedAt?: string;
  cancellationType?: 'cancelled' | 'not_held';
};

export type DemoEducationalActivity = {
  id: string;
  title: string;
  activityType: 'mandatory' | 'optional';
  audience: 'all_staff' | 'specific_employee';
  status: 'draft' | 'published' | 'in_progress' | 'completing' | 'completed' | 'cancelled';
  deliveryMode: 'physical' | 'online' | 'hybrid';
  classification?: string;
  speakerType?: 'internal' | 'external';
  speakerIds: string[];
  externalSpeakers?: Array<{ name: string; title?: string; organization?: string }>;
  organizerId?: string;
  description: string;
  sessions: DemoEducationalSession[];
};

export type DemoEducationalBooking = {
  id: string;
  activityId: string;
  sessionId: string;
  employeeId: string;
  status: 'booked' | 'extra_approved' | 'cancelled';
  bookingType: 'regular' | 'extra';
  attendanceStatus: 'not_recorded' | 'attended' | 'attended_half' | 'no_show' | 'present' | 'absent' | 'excused_legacy';
  checkedInAt: string;
};


export type DemoVacationBooking = {
  id: string;
  employeeName: string;
  employeeId: string;
  employeeEmail?: string;
  status: string;
  segments: any[];
  totalBookingPeriod: string;
  totalDays: number;
  createdAt: string;
  confirmedAt?: string;
  cancelledAt?: string;
  officialSystemEntryDeadline?: string;
};

export type DemoNotification = {
  id: string;
  userId: string;
  employeeId: string;
  type: string;
  title: string;
  message: string;
  status: string;
  isRead: boolean;
  createdAt: string;
  targetRoute: string;
  targetId: string;
};

export type DemoEmployeeManagementRecord = DemoDirectoryRecord & {
  accountStatus: 'active' | 'inactive' | 'pending_activation';
};

export type DemoEquipmentDevice = {
  documentId: string;
  assetTag: string;
  assetTagNormalized: string;
  officialAssetTag: string;
  effectiveAssetTag: string;
  assetTagSource: 'official_asset_tag';
  propertyNumber: string;
  propertyNumberNormalized: string;
  serialNumber: string;
  serialNumberNormalized: string;
  deviceTypeId: string;
  deviceTypeName: string;
  model: string;
  manufacturer: string;
  statusId: string;
  statusName: string;
  locationId: string | null;
  locationName: string;
  soiledRoomId: string | null;
  soiledRoomName: string;
  storeId: string | null;
  storeName: string;
  locationType: 'store' | 'location' | 'soiledRoom' | 'none';
  notes: string;
  active: boolean;
  updatedAt: string;
};

export type DemoEquipmentLog = {
  id: string;
  documentId: string;
  assetTag: string;
  action: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  changedAt: string;
  changedByName: string;
  changedByEmployeeId: string;
  note: string;
};

export type DemoState = {
  schemaVersion: 1;
  anchorIso: string;
  scenario: DemoScenarioKey;
  requests: DemoRequest[];
  swaps: DemoSwap[];
  events: DemoEvent[];
  vacationBookings: DemoVacationBooking[];
  shiftEvents: Array<Record<string, any>>;
  loadStatsShifts?: Record<string, Record<string, any>>;
  educationalActivities: DemoEducationalActivity[];
  educationalBookings: DemoEducationalBooking[];
  notifications: DemoNotification[];
  employees: DemoEmployeeManagementRecord[];
  rosterItems: RosterItem[];
  equipmentDevices: DemoEquipmentDevice[];
  equipmentLogs: DemoEquipmentLog[];
  lastAction: string;
};

export type DemoAction =
  | { type: 'set_scenario'; scenario: DemoScenarioKey }
  | { type: 'create_request'; requestType?: string; startDate?: string; endDate?: string; totalDays?: number; notes?: string }
  | { type: 'create_swap'; toUserId: string; toUserName: string; yourShiftDate: string; yourShiftType: string; colleagueShiftDate: string; colleagueShiftType: string; note: string }
  | { type: 'set_request_status'; requestId: string; status: DemoRequest['status'] }
  | { type: 'advance_swap'; swapId: string; decision?: 'approve' | 'reject' | 'cancel' }
  | { type: 'toggle_event_registration'; eventId: string; employeeId: string }
  | { type: 'create_vacation_booking'; booking: DemoVacationBooking }
  | { type: 'set_vacation_booking_status'; bookingId: string; status: string; changedAt?: string }
  | { type: 'replace_shift_events'; events: Array<Record<string, any>> }
  | { type: 'upsert_shift_event'; event: Record<string, any> }
  | { type: 'save_load_stats'; documentId: string; data: Record<string, any> }
  | { type: 'book_education'; activityId: string; sessionId: string; employeeId: string; extra?: boolean }
  | { type: 'upsert_education_activity'; activity: DemoEducationalActivity }
  | { type: 'set_education_activity_status'; activityId: string; status: DemoEducationalActivity['status'] }
  | { type: 'cancel_education_session'; sessionId: string; cancellationType?: 'cancelled' | 'not_held' }
  | { type: 'regenerate_education_qr'; sessionId: string }
  | { type: 'cancel_education'; bookingId: string }
  | { type: 'set_attendance_open'; sessionId: string; open: boolean }
  | { type: 'start_education_session'; sessionId: string }
  | { type: 'end_education_session'; sessionId: string; bulkStatus?: DemoEducationalBooking['attendanceStatus'] }
  | { type: 'demo_scan'; sessionId: string; employeeId: string; outcome: DemoQrOutcome }
  | { type: 'set_manual_attendance'; bookingId: string; status: DemoEducationalBooking['attendanceStatus'] }
  | { type: 'mark_notification_read'; notificationId: string }
  | { type: 'mark_all_notifications_read' }
  | { type: 'toggle_employee_active'; employeeId: string }
  | { type: 'update_equipment'; documentId: string; patch: Partial<DemoEquipmentDevice> }
  | { type: 'record_action'; message: string };

export type DemoQrOutcome =
  | 'valid'
  | 'wrong_session'
  | 'attendance_closed'
  | 'replaced'
  | 'window_closed'
  | 'already_present'
  | 'no_booking';

const RIYADH_TIME_ZONE = 'Asia/Riyadh';

export const DEMO_PERSONAS: Record<DemoPersonaKey, DemoPersona> = {
  employee: persona('employee', 'DEMO-0001', 'Demo Employee 01', 'demo.employee01@example.invalid', '0000000001', '1001', 'Respiratory Care', 'CC', 'employee'),
  line_manager: persona('line_manager', 'DEMO-LM-0001', 'Demo Line Manager', 'demo.manager@example.invalid', '0000000001', '1001', 'Demo Department', 'CC', 'line_manager'),
  operation: persona('operation', 'DEMO-0101', 'Demo Operations Contact', 'demo.operations@example.invalid', '0000000101', '1101', 'RCA Operations', 'Operations', 'operation'),
  speaker: persona('speaker', 'DEMO-0102', 'Demo Preceptor', 'demo.trainer@example.invalid', '0000000102', '1102', 'Education', 'Education', 'supervisor'),
  owner: persona('owner', 'DEMO-0201', 'Demo Owner', 'demo.owner@example.invalid', '0000000201', '1201', 'RCA Administration', 'Administration', 'owner'),
};

function persona(
  key: DemoPersonaKey,
  id: string,
  fullName: string,
  email: string,
  phone: string,
  extension: string,
  department: string,
  workingArea: string,
  role: string,
): DemoPersona {
  return {
    key,
    id,
    employeeId: id,
    employeeIdNormalized: id,
    fullName,
    employeeName: fullName,
    email,
    phone,
    extension,
    department,
    workingArea,
    role,
    isActive: true,
    isDemo: true,
    policyAcceptedVersion: 'demo',
  };
}

function riyadhDateKey(value: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: RIYADH_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function atAnchorDay(anchorMs: number, dayOffset: number, hour = 9, minute = 0) {
  const dateKey = riyadhDateKey(new Date(anchorMs + dayOffset * 86400000));
  return `${dateKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+03:00`;
}

function dateAt(anchorMs: number, dayOffset: number) {
  return atAnchorDay(anchorMs, dayOffset).slice(0, 10);
}

function directoryRecord(person: DemoPersona, position: string, section: string, accountStatus: DemoEmployeeManagementRecord['accountStatus'] = 'active'): DemoEmployeeManagementRecord {
  return {
    id: person.id,
    employeeId: person.employeeId,
    employeeIdNormalized: person.employeeIdNormalized,
    fullName: person.fullName,
    email: person.email,
    phone: person.phone,
    extension: person.extension,
    department: person.department,
    section,
    position,
    role: person.role,
    workingAreas: person.workingArea,
    staffActive: accountStatus === 'active',
    accountStatus,
  };
}

function rosterItem(
  anchorMs: number,
  dayOffset: number,
  code: string,
  label: string,
  shiftType: RosterItem['shiftType'],
  startTime?: string | null,
  endTime?: string | null,
  rosterType: RosterItem['rosterType'] = 'cc',
): RosterItem {
  const date = dateAt(anchorMs, dayOffset);
  return {
    id: `DEMO-ROSTER-${date}-${code || 'OFF'}`,
    rosterType,
    rosterSource: 'Demo Schedule',
    employeeId: DEMO_PERSONAS.line_manager.employeeId,
    employeeIdNormalized: DEMO_PERSONAS.line_manager.employeeId,
    employeeName: DEMO_PERSONAS.line_manager.fullName,
    date,
    shiftCode: code,
    shiftType,
    shiftLabel: label,
    startTime: startTime ?? null,
    endTime: endTime ?? null,
    period: 1,
    year: Number(date.slice(0, 4)),
    sourceFile: 'Demo Schedule',
  };
}

export function captureDemoAnchor(now = new Date()) {
  const key = riyadhDateKey(now);
  return `${key}T09:00:00+03:00`;
}

export function createDemoState(anchorIso = captureDemoAnchor()): DemoState {
  const anchorMs = Date.parse(anchorIso);
  const employee = DEMO_PERSONAS.employee;
  const supervisor = DEMO_PERSONAS.line_manager;
  const operation = DEMO_PERSONAS.operation;
  const speaker = DEMO_PERSONAS.speaker;
  const owner = DEMO_PERSONAS.owner;
  const sessionOneStart = atAnchorDay(anchorMs, 1, 10);
  const sessionTwoStart = atAnchorDay(anchorMs, 1, 14);
  const sessionFullStart = atAnchorDay(anchorMs, 2, 9);
  const sessionCompletedStart = atAnchorDay(anchorMs, -4, 11);
  const activities: DemoEducationalActivity[] = [
    {
      id: 'DEMO-EDU-001',
      title: 'Demo Airway Safety',
      activityType: 'mandatory',
      audience: 'all_staff',
      status: 'in_progress',
      deliveryMode: 'physical',
      classification: 'Clinical Education',
      speakerType: 'internal',
      speakerIds: [supervisor.employeeId],
      organizerId: supervisor.employeeId,
      description: 'A practical airway safety session.',
      sessions: [
        educationSession('DEMO-SESSION-001', 'DEMO-EDU-001', sessionOneStart, 'physical', 'Demo Training Room', 8, 2, 1, 0),
        educationSession('DEMO-SESSION-002', 'DEMO-EDU-001', sessionTwoStart, 'physical', 'Demo Training Room', 8, 8, 0, 0),
      ],
    },
    {
      id: 'DEMO-EDU-002',
      title: 'Demo Ventilation Update',
      activityType: 'optional',
      audience: 'specific_employee',
      status: 'published',
      deliveryMode: 'online',
      classification: 'Clinical Education',
      speakerType: 'external',
      speakerIds: [],
      externalSpeakers: [{ name: 'Demo External Speaker', organization: 'Demo Institute' }],
      organizerId: supervisor.employeeId,
      description: 'An online ventilation update.',
      sessions: [
        educationSession('DEMO-SESSION-003', 'DEMO-EDU-002', sessionFullStart, 'online', 'https://example.invalid/demo-meeting', 4, 4, 1, 0),
      ],
    },
    {
      id: 'DEMO-EDU-003',
      title: 'Demo Completed Workshop',
      activityType: 'optional',
      audience: 'all_staff',
      status: 'completed',
      deliveryMode: 'hybrid',
      classification: 'Workshop',
      speakerType: 'internal',
      speakerIds: [speaker.employeeId],
      organizerId: supervisor.employeeId,
      description: 'A completed workshop for attendance review.',
      sessions: [
        {
          ...educationSession('DEMO-SESSION-004', 'DEMO-EDU-003', sessionCompletedStart, 'hybrid', 'Demo Hall', 10, 3, 0, 2),
          status: 'completed',
        },
      ],
    },
    {
      id: 'DEMO-EDU-004',
      title: 'Demo Draft Activity',
      activityType: 'optional',
      audience: 'all_staff',
      status: 'draft',
      deliveryMode: 'physical',
      classification: 'General Education',
      speakerType: 'internal',
      speakerIds: [speaker.employeeId],
      organizerId: supervisor.employeeId,
      description: 'A local draft available to Demo management roles.',
      sessions: [],
    },
  ];

  return {
    schemaVersion: 1,
    anchorIso,
    scenario: 'default',
    requests: [
      demoRequest('DEMO-REQUEST-001', employee, 'Annual Leave', 'Approved', dateAt(anchorMs, 5), dateAt(anchorMs, 7), 3, 'Approved Demo request.', atAnchorDay(anchorMs, -2)),
      demoRequest('DEMO-REQUEST-002', employee, 'Days OFF', 'Pending', dateAt(anchorMs, 10), dateAt(anchorMs, 10), 1, 'Pending manager review.', atAnchorDay(anchorMs, -1)),
      demoRequest('DEMO-REQUEST-003', employee, 'Educational Day', 'Rejected', dateAt(anchorMs, -7), dateAt(anchorMs, -7), 1, 'Rejected Demo request.', atAnchorDay(anchorMs, -9)),
      demoRequest('DEMO-REQUEST-004', employee, 'Annual Leave', 'Cancelled', dateAt(anchorMs, 15), dateAt(anchorMs, 16), 2, 'Cancelled by Demo employee.', atAnchorDay(anchorMs, -3)),
      demoRequest('DEMO-REQUEST-005', employee, 'Time Owing', 'Completed', dateAt(anchorMs, -14), dateAt(anchorMs, -14), 1, 'Completed Demo request.', atAnchorDay(anchorMs, -18)),
      demoRequest('DEMO-REQUEST-006', supervisor, 'Days OFF', 'Pending', dateAt(anchorMs, 18), dateAt(anchorMs, 18), 1, 'Demo manager request.', atAnchorDay(anchorMs, -1, 12)),
    ],
    swaps: [
      demoSwap('DEMO-SWAP-001', employee, supervisor, dateAt(anchorMs, 3), 'Night', dateAt(anchorMs, 7), 'Day', 'pending_supervisor', atAnchorDay(anchorMs, -1)),
      demoSwap('DEMO-SWAP-002', supervisor, employee, dateAt(anchorMs, 4), 'Day', dateAt(anchorMs, 8), 'Night', 'pending_b', atAnchorDay(anchorMs, -2)),
      demoSwap('DEMO-SWAP-003', employee, supervisor, dateAt(anchorMs, -8), 'Day', dateAt(anchorMs, -5), 'Night', 'approved', atAnchorDay(anchorMs, -10)),
      demoSwap('DEMO-SWAP-004', employee, supervisor, dateAt(anchorMs, 12), 'Night', dateAt(anchorMs, 13), 'Day', 'ineligible', atAnchorDay(anchorMs, -1)),
    ],
    events: [
      demoEvent('DEMO-EVENT-001', 'Demo Clinical Skills Day', 'education', 'available', atAnchorDay(anchorMs, 2, 8), atAnchorDay(anchorMs, 2, 14), 'physical', 'Demo Auditorium', owner.fullName, 20, 8),
      demoEvent('DEMO-EVENT-002', 'Demo Online Briefing', 'meeting', 'registered', atAnchorDay(anchorMs, 3, 13), atAnchorDay(anchorMs, 3, 14), 'online', 'https://example.invalid/demo-meeting', operation.fullName, 30, 12, [supervisor.employeeId]),
      demoEvent('DEMO-EVENT-003', 'Demo Full Workshop', 'workshop', 'full', atAnchorDay(anchorMs, 4, 9), atAnchorDay(anchorMs, 4, 11), 'physical', 'Demo Lab', speaker.fullName, 5, 5),
      demoEvent('DEMO-EVENT-004', 'Demo Completed Forum', 'forum', 'completed', atAnchorDay(anchorMs, -5, 9), atAnchorDay(anchorMs, -5, 12), 'physical', 'Demo Hall', owner.fullName, 40, 32, [supervisor.employeeId]),
    ],
    vacationBookings: [
      {
        id: 'DEMO-LEAVE-BOOKING-001',
        employeeName: supervisor.fullName,
        employeeId: supervisor.employeeId,
        employeeEmail: supervisor.email,
        status: 'Confirmation Sent',
        segments: [{ id: 'DEMO-SEGMENT-001', vacationType: 'Annual Leave', from: dateAt(anchorMs, 20), to: dateAt(anchorMs, 22) }],
        totalBookingPeriod: `${dateAt(anchorMs, 20)} - ${dateAt(anchorMs, 22)}`,
        totalDays: 3,
        createdAt: atAnchorDay(anchorMs, -1, 10),
        officialSystemEntryDeadline: dateAt(anchorMs, 12),
      },
      {
        id: 'DEMO-LEAVE-BOOKING-002',
        employeeName: employee.fullName,
        employeeId: employee.employeeId,
        employeeEmail: employee.email,
        status: 'Confirmed',
        segments: [{ id: 'DEMO-SEGMENT-002', vacationType: 'Annual Leave', from: dateAt(anchorMs, 28), to: dateAt(anchorMs, 30) }],
        totalBookingPeriod: `${dateAt(anchorMs, 28)} - ${dateAt(anchorMs, 30)}`,
        totalDays: 3,
        createdAt: atAnchorDay(anchorMs, -3, 11),
        confirmedAt: atAnchorDay(anchorMs, -2, 8),
        officialSystemEntryDeadline: dateAt(anchorMs, 14),
      },
    ],
    shiftEvents: [],
    loadStatsShifts: {},
    educationalActivities: activities,
    educationalBookings: [
      {
        id: 'DEMO-EDU-BOOKING-001',
        activityId: 'DEMO-EDU-001',
        sessionId: 'DEMO-SESSION-001',
        employeeId: supervisor.employeeId,
        status: 'booked',
        bookingType: 'regular',
        attendanceStatus: 'not_recorded',
        checkedInAt: '',
      },
      {
        id: 'DEMO-EDU-BOOKING-002',
        activityId: 'DEMO-EDU-003',
        sessionId: 'DEMO-SESSION-004',
        employeeId: supervisor.employeeId,
        status: 'extra_approved',
        bookingType: 'extra',
        attendanceStatus: 'present',
        checkedInAt: atAnchorDay(anchorMs, -4, 11, 5),
      },
    ],
    notifications: [
      notification('DEMO-NOTIFICATION-001', supervisor, 'request', 'Request Approval', 'A Demo employee request is waiting for review.', false, atAnchorDay(anchorMs, 0, 8), 'RequestDetails', 'DEMO-REQUEST-002'),
      notification('DEMO-NOTIFICATION-002', supervisor, 'request', 'Request Rejected', 'Your Demo request was rejected.', true, atAnchorDay(anchorMs, -2, 15), 'RequestDetails', 'DEMO-REQUEST-003'),
      notification('DEMO-NOTIFICATION-003', supervisor, 'swap', 'Shift Swap Update', 'A Demo swap is waiting for manager review.', false, atAnchorDay(anchorMs, -1, 14), 'SwapApprovals', 'DEMO-SWAP-001'),
      notification('DEMO-NOTIFICATION-004', supervisor, 'event', 'Event Registration', 'Your Demo event registration is confirmed.', true, atAnchorDay(anchorMs, -2, 10), 'Events', 'DEMO-EVENT-002'),
      notification('DEMO-NOTIFICATION-005', supervisor, 'educational_activity', 'Educational Activity', 'A mandatory Demo activity is available.', false, atAnchorDay(anchorMs, -1, 9), 'EducationalActivityDetails', 'DEMO-EDU-001'),
      notification('DEMO-NOTIFICATION-006', supervisor, 'educational_session_reminder', 'Booking Reminder', 'Your Demo session starts soon.', true, atAnchorDay(anchorMs, 0, 7), 'EducationalActivityDetails', 'DEMO-EDU-001'),
      notification('DEMO-NOTIFICATION-007', supervisor, 'attendance', 'Attendance Confirmed', 'Your Demo attendance is confirmed.', true, atAnchorDay(anchorMs, -4, 11, 6), 'EducationalActivityDetails', 'DEMO-EDU-003'),
      notification('DEMO-NOTIFICATION-008', supervisor, 'management', 'Management Action', 'A Demo item is ready for review.', false, atAnchorDay(anchorMs, 0, 8, 30), 'EmployeeManagement', 'DEMO-0001'),
    ],
    employees: [
      directoryRecord(employee, 'Respiratory Therapist', 'Critical Care'),
      directoryRecord(supervisor, 'RCA Supervisor', 'Critical Care'),
      directoryRecord(operation, 'Operations Coordinator', 'Operations'),
      directoryRecord(speaker, 'Clinical Educator', 'Education'),
      directoryRecord(owner, 'RCA Owner', 'Administration'),
      {
        ...directoryRecord(
          persona('employee', 'DEMO-0301', 'Demo Employee 02', 'demo.employee02@example.invalid', '0000000301', '1301', 'Ambulatory Care', 'Ambulatory', 'employee'),
          'Respiratory Therapist',
          'Ambulatory',
          'pending_activation',
        ),
      },
      {
        ...directoryRecord(
          persona('employee', '00123', 'Demo Identity 00123', 'demo.identity00123@example.invalid', '0000000123', '1123', 'Demo Department', 'CC', 'employee'),
          'Respiratory Therapist',
          'Critical Care',
        ),
        employeeIdNormalized: '123',
      },
      directoryRecord(
        persona('employee', '123', 'Demo Identity 123', 'demo.identity123@example.invalid', '0000000124', '1124', 'Demo Department', 'CC', 'employee'),
        'Respiratory Therapist',
        'Critical Care',
      ),
    ],
    rosterItems: [
      rosterItem(anchorMs, -2, 'D14', 'Previous Day Duty', 'DAY_SHIFT', '07:00', '19:00'),
      rosterItem(anchorMs, 0, 'D18', 'Current Day Duty', 'DAY_SHIFT', '07:00', '19:00'),
      rosterItem(anchorMs, 1, 'N14', 'Night Duty', 'NIGHT_SHIFT', '19:00', '07:00'),
      rosterItem(anchorMs, 2, 'OFF', 'Off Duty', 'OFF'),
      rosterItem(anchorMs, 3, 'D40', 'Emergency Unit Day', 'DAY_SHIFT', '07:00', '19:00', 'gc'),
      rosterItem(anchorMs, 4, 'V', 'Annual Leave', 'VACATION'),
      rosterItem(anchorMs, 5, 'P1', 'PFT Clinic', 'DAY_SHIFT', '07:00', '16:00', 'ambulatory'),
    ],
    equipmentDevices: [
      demoEquipment('DEMO-EQ-001', 'DEMO-VENT-001', 'DEMO-PROP-001', 'DEMO-SERIAL-001', 'ventilator', 'Ventilator', 'Available', 'available', 'store', 'Demo Equipment Store'),
      demoEquipment('DEMO-EQ-002', 'DEMO-BIPAP-002', 'DEMO-PROP-002', 'DEMO-SERIAL-002', 'bipap', 'BiPAP', 'In Use', 'in-use', 'location', 'Demo ICU Bed 01'),
      demoEquipment('DEMO-EQ-003', 'DEMO-HFNC-003', 'DEMO-PROP-003', 'DEMO-SERIAL-003', 'hfnc', 'High Flow Device', 'In Cleaning', 'in-cleaning', 'soiledRoom', 'Demo Soiled Room'),
      demoEquipment('DEMO-EQ-004', 'DEMO-VENT-004', 'DEMO-PROP-004', 'DEMO-SERIAL-004', 'ventilator', 'Ventilator', 'Maintenance', 'maintenance', 'store', 'Demo Maintenance Store'),
      demoEquipment('DEMO-EQ-005', 'DEMO-BIPAP-005', 'DEMO-PROP-005', 'DEMO-SERIAL-005', 'bipap', 'BiPAP', 'Missing', 'missing', 'none', ''),
    ],
    equipmentLogs: [
      {
        id: 'DEMO-EQ-LOG-001',
        documentId: 'DEMO-EQ-002',
        assetTag: 'DEMO-BIPAP-002',
        action: 'status_update',
        before: { statusName: 'Available', storeName: 'Demo Equipment Store' },
        after: { statusName: 'In Use', locationName: 'Demo ICU Bed 01' },
        changedAt: atAnchorDay(anchorMs, -1, 8),
        changedByName: supervisor.fullName,
        changedByEmployeeId: supervisor.employeeId,
        note: 'Local Demo update',
      },
    ],
    lastAction: '',
  };
}

function demoEquipment(
  documentId: string,
  assetTag: string,
  propertyNumber: string,
  serialNumber: string,
  deviceTypeId: string,
  deviceTypeName: string,
  statusName: string,
  statusId: string,
  locationType: DemoEquipmentDevice['locationType'],
  locationLabel: string,
): DemoEquipmentDevice {
  return {
    documentId,
    assetTag,
    assetTagNormalized: assetTag,
    officialAssetTag: assetTag,
    effectiveAssetTag: assetTag,
    assetTagSource: 'official_asset_tag',
    propertyNumber,
    propertyNumberNormalized: propertyNumber,
    serialNumber,
    serialNumberNormalized: serialNumber,
    deviceTypeId,
    deviceTypeName,
    model: `Demo ${deviceTypeName}`,
    manufacturer: 'Demo Medical',
    statusId,
    statusName,
    locationId: locationType === 'location' ? 'demo-location-01' : null,
    locationName: locationType === 'location' ? locationLabel : '',
    soiledRoomId: locationType === 'soiledRoom' ? 'demo-soiled-01' : null,
    soiledRoomName: locationType === 'soiledRoom' ? locationLabel : '',
    storeId: locationType === 'store' ? 'demo-store-01' : null,
    storeName: locationType === 'store' ? locationLabel : '',
    locationType,
    notes: statusId === 'missing' ? 'Demo missing-device scenario' : '',
    active: true,
    updatedAt: '',
  };
}

function educationSession(
  id: string,
  activityId: string,
  startsAt: string,
  deliveryMode: DemoEducationalSession['deliveryMode'],
  location: string,
  capacity: number,
  bookedCount: number,
  extraAttendeeCount: number,
  attendanceCount: number,
): DemoEducationalSession {
  return {
    id,
    activityId,
    startsAt,
    endsAt: new Date(Date.parse(startsAt) + 90 * 60000).toISOString(),
    deliveryMode,
    location,
    capacity,
    bookedCount,
    extraAttendeeCount,
    attendanceCount,
    status: 'scheduled',
    attendanceOpen: false,
    qrVersion: 1,
  };
}

function demoRequest(
  id: string,
  employee: DemoPersona,
  requestType: string,
  status: DemoRequest['status'],
  startDate: string,
  endDate: string,
  totalDays: number,
  notes: string,
  createdAt: string,
): DemoRequest {
  return { id, requestType, employeeId: employee.employeeId, employeeName: employee.fullName, status, startDate, endDate, totalDays, notes, createdAt };
}

function demoSwap(
  id: string,
  from: DemoPersona,
  to: DemoPersona,
  yourShiftDate: string,
  yourShiftType: string,
  colleagueShiftDate: string,
  colleagueShiftType: string,
  status: DemoSwap['status'],
  createdAt: string,
): DemoSwap {
  return {
    id,
    fromUserId: from.employeeId,
    fromUserName: from.fullName,
    toUserId: to.employeeId,
    toUserName: to.fullName,
    yourShiftDate,
    yourShiftType,
    colleagueShiftDate,
    colleagueShiftType,
    status,
    employeeBResponse: status === 'pending_supervisor' || status === 'approved' ? 'Accepted' : '',
    operationDecision: status === 'approved' ? 'Approved' : '',
    note: 'Demo shift swap',
    createdAt,
    updatedAt: createdAt,
    timeline: [{ step: 'submitted', label: 'Submitted', by: from.fullName, at: createdAt }],
  };
}

function demoEvent(
  id: string,
  title: string,
  type: string,
  status: DemoEvent['status'],
  startsAt: string,
  endsAt: string,
  deliveryMode: DemoEvent['deliveryMode'],
  location: string,
  organizer: string,
  capacity: number,
  registeredCount: number,
  registeredEmployeeIds: string[] = [],
): DemoEvent {
  return { id, title, type, status, startsAt, endsAt, deliveryMode, location, organizer, capacity, registeredCount, registeredEmployeeIds };
}

function notification(
  id: string,
  recipient: DemoPersona,
  type: string,
  title: string,
  message: string,
  isRead: boolean,
  createdAt: string,
  targetRoute: string,
  targetId: string,
): DemoNotification {
  return {
    id,
    userId: recipient.employeeId,
    employeeId: recipient.employeeId,
    type,
    title,
    message,
    status: 'demo',
    isRead,
    createdAt,
    targetRoute,
    targetId,
  };
}

export function cloneDemoState(state: DemoState): DemoState {
  return JSON.parse(JSON.stringify(state)) as DemoState;
}

export function isValidDemoState(value: any): value is DemoState {
  return value?.schemaVersion === 1
    && typeof value?.anchorIso === 'string'
    && Array.isArray(value?.employees)
    && Array.isArray(value?.vacationBookings)
    && Array.isArray(value?.shiftEvents)
    && (value?.loadStatsShifts === undefined || (!!value?.loadStatsShifts && typeof value.loadStatsShifts === 'object' && !Array.isArray(value.loadStatsShifts)))
    && Array.isArray(value?.educationalActivities)
    && Array.isArray(value?.equipmentDevices)
    && Array.isArray(value?.equipmentLogs);
}

export function searchDemoDirectory(state: DemoState, input: string, maxResults = 25) {
  const terms = String(input || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return state.employees.slice(0, maxResults);
  return state.employees.filter((employee) => {
    const haystack = [
      employee.fullName,
      employee.employeeId,
      employee.department,
      employee.section,
      employee.extension,
      employee.position,
      employee.role,
    ].join(' ').toLowerCase();
    return terms.every((term) => haystack.includes(term));
  }).slice(0, maxResults);
}

export function selectDemoCounts(state: DemoState, employeeId = DEMO_PERSONAS.line_manager.employeeId) {
  const pendingRequests = state.requests.filter((item) => item.status === 'Pending').length;
  const unreadNotifications = state.notifications.filter((item) => item.employeeId === employeeId && !item.isRead).length;
  const registeredEvents = state.events.filter((item) => item.registeredEmployeeIds.includes(employeeId)).length;
  const educationalBookings = state.educationalBookings.filter((item) => item.employeeId === employeeId && item.status !== 'cancelled').length;
  const presentCount = state.educationalBookings.filter((item) =>
    ['present', 'attended'].includes(item.attendanceStatus)).length;
  const eligibleActivities = state.educationalActivities.filter((item) => ['published', 'in_progress'].includes(item.status)).length;
  const activeEmployees = state.employees.filter((item) => item.accountStatus === 'active').length;
  return {
    pendingRequests,
    unreadNotifications,
    registeredEvents,
    educationalBookings,
    presentCount,
    eligibleActivities,
    activeEmployees,
    totalEmployees: state.employees.length,
  };
}

export function applyDemoAction(state: DemoState, action: DemoAction): DemoState {
  const next = cloneDemoState(state);
  if (action.type === 'set_scenario') {
    next.scenario = action.scenario;
    next.lastAction = action.scenario === 'default' ? 'Default scenario restored' : `Demo scenario: ${action.scenario}`;
    return next;
  }
  if (action.type === 'create_request') {
    const actor = DEMO_PERSONAS.line_manager;
    next.requests.unshift({
      id: `DEMO-REQUEST-LOCAL-${next.requests.length + 1}`,
      requestType: action.requestType || 'Days OFF',
      employeeId: actor.employeeId,
      employeeName: actor.fullName,
      status: 'Draft',
      startDate: action.startDate || next.anchorIso.slice(0, 10),
      endDate: action.endDate || next.anchorIso.slice(0, 10),
      totalDays: action.totalDays || 1,
      notes: action.notes || 'Local Demo request',
      createdAt: next.anchorIso,
    });
    next.lastAction = 'Demo request created';
    return next;
  }
  if (action.type === 'create_swap') {
    const actor = DEMO_PERSONAS.line_manager;
    next.swaps.unshift({
      id: `DEMO-SWAP-LOCAL-${next.swaps.length + 1}`,
      fromUserId: actor.employeeId,
      fromUserName: actor.fullName,
      toUserId: action.toUserId,
      toUserName: action.toUserName,
      yourShiftDate: action.yourShiftDate,
      yourShiftType: action.yourShiftType,
      colleagueShiftDate: action.colleagueShiftDate,
      colleagueShiftType: action.colleagueShiftType,
      status: 'pending_b',
      employeeBResponse: '',
      operationDecision: '',
      note: action.note,
      createdAt: next.anchorIso,
      updatedAt: next.anchorIso,
      timeline: [{ step: 'submitted', label: 'Submitted', by: actor.fullName, at: next.anchorIso }],
    });
    next.lastAction = 'Demo swap request created';
    return next;
  }
  if (action.type === 'set_request_status') {
    next.requests = next.requests.map((item) => item.id === action.requestId ? { ...item, status: action.status } : item);
    next.lastAction = `Demo request ${action.status.toLowerCase()}`;
    return next;
  }
  if (action.type === 'advance_swap') {
    next.swaps = next.swaps.map((item) => {
      if (item.id !== action.swapId) return item;
      if (action.decision === 'reject') return { ...item, status: 'rejected', operationDecision: 'Rejected' };
      if (action.decision === 'cancel') return { ...item, status: 'cancelled' };
      if (item.status === 'pending_b') return { ...item, status: 'pending_supervisor', employeeBResponse: 'Accepted' };
      return { ...item, status: 'approved', operationDecision: 'Approved' };
    });
    next.lastAction = 'Demo swap updated';
    return next;
  }
  if (action.type === 'toggle_event_registration') {
    next.events = next.events.map((item) => {
      if (item.id !== action.eventId || ['full', 'completed', 'cancelled'].includes(item.status)) return item;
      const registered = item.registeredEmployeeIds.includes(action.employeeId);
      return {
        ...item,
        status: registered ? 'available' : 'registered',
        registeredCount: Math.max(0, item.registeredCount + (registered ? -1 : 1)),
        registeredEmployeeIds: registered
          ? item.registeredEmployeeIds.filter((id) => id !== action.employeeId)
          : [...item.registeredEmployeeIds, action.employeeId],
      };
    });
    next.lastAction = 'Demo event registration updated';
    return next;
  }
  if (action.type === 'create_vacation_booking') {
    next.vacationBookings.unshift(action.booking);
    next.lastAction = 'Demo vacation confirmation created';
    return next;
  }
  if (action.type === 'set_vacation_booking_status') {
    next.vacationBookings = next.vacationBookings.map((booking) => {
      if (booking.id !== action.bookingId) return booking;
      if (String(action.status).toLowerCase() === 'confirmed') {
        return { ...booking, status: action.status, confirmedAt: action.changedAt || next.anchorIso };
      }
      if (String(action.status).toLowerCase() === 'cancelled') {
        return { ...booking, status: action.status, cancelledAt: action.changedAt || next.anchorIso };
      }
      return { ...booking, status: action.status };
    });
    next.lastAction = `Demo vacation confirmation ${String(action.status).toLowerCase()}`;
    return next;
  }
  if (action.type === 'replace_shift_events') {
    next.shiftEvents = action.events.map((event) => ({ ...event }));
    next.lastAction = 'Demo shift events loaded';
    return next;
  }
  if (action.type === 'upsert_shift_event') {
    const id = String(action.event?.id || '').trim();
    if (!id) return next;
    const index = next.shiftEvents.findIndex((event) => String(event?.id || '').trim() === id);
    if (index >= 0) next.shiftEvents[index] = { ...next.shiftEvents[index], ...action.event };
    else next.shiftEvents.unshift({ ...action.event });
    next.lastAction = 'Demo shift event updated';
    return next;
  }
  if (action.type === 'save_load_stats') {
    const documentId = String(action.documentId || '').trim();
    if (!documentId) return next;
    next.loadStatsShifts = {
      ...(next.loadStatsShifts || {}),
      [documentId]: JSON.parse(JSON.stringify(action.data || {})),
    };
    next.lastAction = `Demo Load Stats saved: ${documentId}`;
    return next;
  }
  if (action.type === 'book_education') {
    const existing = next.educationalBookings.find((item) => item.employeeId === action.employeeId && item.activityId === action.activityId);
    if (existing) {
      existing.sessionId = action.sessionId;
      existing.status = action.extra ? 'extra_approved' : 'booked';
      existing.bookingType = action.extra ? 'extra' : 'regular';
      existing.attendanceStatus = 'not_recorded';
      existing.checkedInAt = '';
    } else {
      next.educationalBookings.push({
        id: `DEMO-EDU-BOOKING-${String(next.educationalBookings.length + 1).padStart(3, '0')}`,
        activityId: action.activityId,
        sessionId: action.sessionId,
        employeeId: action.employeeId,
        status: action.extra ? 'extra_approved' : 'booked',
        bookingType: action.extra ? 'extra' : 'regular',
        attendanceStatus: 'not_recorded',
        checkedInAt: '',
      });
    }
    next.educationalActivities = adjustSessionCount(
      next.educationalActivities,
      action.sessionId,
      action.extra ? 'extraAttendeeCount' : 'bookedCount',
      1,
    );
    next.lastAction = action.extra ? 'Demo Extra attendance approved' : 'Demo session booked';
    return next;
  }
  if (action.type === 'upsert_education_activity') {
    const index = next.educationalActivities.findIndex((item) => item.id === action.activity.id);
    if (index >= 0) next.educationalActivities[index] = action.activity;
    else next.educationalActivities.unshift(action.activity);
    next.lastAction = 'Demo activity saved';
    return next;
  }
  if (action.type === 'set_education_activity_status') {
    next.educationalActivities = next.educationalActivities.map((activity) =>
      activity.id === action.activityId ? { ...activity, status: action.status } : activity);
    next.lastAction = `Demo activity ${action.status}`;
    return next;
  }
  if (action.type === 'cancel_education_session') {
    const cancellationType = action.cancellationType === 'not_held' ? 'not_held' : 'cancelled';
    next.educationalActivities = next.educationalActivities.map((activity) => ({
      ...activity,
      sessions: activity.sessions.map((session) => session.id === action.sessionId
        ? {
          ...session,
          status: 'cancelled',
          attendanceOpen: false,
          bookedCount: 0,
          extraAttendeeCount: 0,
          cancellationType,
        }
        : session),
    }));
    next.educationalBookings = next.educationalBookings.map((booking) => (
      booking.sessionId === action.sessionId && booking.status !== 'cancelled'
        ? { ...booking, status: 'cancelled' }
        : booking
    ));
    next.lastAction = cancellationType === 'not_held'
      ? 'Demo session marked Not Held'
      : 'Demo session cancelled';
    return next;
  }
  if (action.type === 'regenerate_education_qr') {
    next.educationalActivities = next.educationalActivities.map((activity) => ({
      ...activity,
      sessions: activity.sessions.map((session) =>
        session.id === action.sessionId ? { ...session, qrVersion: session.qrVersion + 1 } : session),
    }));
    next.lastAction = 'Demo QR replaced';
    return next;
  }
  if (action.type === 'cancel_education') {
    const booking = next.educationalBookings.find((item) => item.id === action.bookingId);
    if (booking && booking.status !== 'cancelled') {
      booking.status = 'cancelled';
      next.educationalActivities = adjustSessionCount(
        next.educationalActivities,
        booking.sessionId,
        booking.bookingType === 'extra' ? 'extraAttendeeCount' : 'bookedCount',
        -1,
      );
    }
    next.lastAction = 'Demo booking cancelled';
    return next;
  }
  if (action.type === 'set_attendance_open') {
    next.educationalActivities = next.educationalActivities.map((activity) => ({
      ...activity,
      sessions: activity.sessions.map((session) => session.id === action.sessionId ? {
        ...session,
        attendanceOpen: action.open,
        status: session.status === 'in_progress' ? 'in_progress' : session.status,
      } : session),
    }));
    next.lastAction = action.open ? 'Demo attendance opened' : 'Demo attendance closed';
    return next;
  }
  if (action.type === 'start_education_session') {
    next.educationalActivities = next.educationalActivities.map((activity) => ({
      ...activity,
      status: activity.sessions.some((session) => session.id === action.sessionId)
        ? 'in_progress'
        : activity.status,
      sessions: activity.sessions.map((session) => session.id === action.sessionId ? {
        ...session,
        status: 'in_progress',
        attendanceOpen: true,
        actualStartedAt: session.actualStartedAt || next.anchorIso,
        actualEndedAt: undefined,
      } : session),
    }));
    next.lastAction = 'Demo session started';
    return next;
  }
  if (action.type === 'end_education_session') {
    const targetBookings = next.educationalBookings.filter((booking) =>
      booking.sessionId === action.sessionId
      && booking.status !== 'cancelled'
      && booking.attendanceStatus === 'not_recorded');
    if (action.bulkStatus && action.bulkStatus !== 'not_recorded') {
      targetBookings.forEach((booking) => {
        booking.attendanceStatus = action.bulkStatus!;
        booking.checkedInAt = action.bulkStatus === 'attended' ? next.anchorIso : '';
      });
    }
    next.educationalActivities = next.educationalActivities.map((activity) => ({
      ...activity,
      sessions: activity.sessions.map((session) => session.id === action.sessionId ? {
        ...session,
        status: 'completed',
        attendanceOpen: false,
        actualEndedAt: session.actualEndedAt || next.anchorIso,
        attendanceCount: next.educationalBookings.filter((booking) =>
          booking.sessionId === action.sessionId
          && ['present', 'attended'].includes(booking.attendanceStatus)).length,
      } : session),
    }));
    next.lastAction = 'Demo session ended';
    return next;
  }
  if (action.type === 'demo_scan') {
    const booking = next.educationalBookings.find((item) => item.employeeId === action.employeeId && item.sessionId === action.sessionId && item.status !== 'cancelled');
    if (action.outcome !== 'valid' || !booking) {
      next.lastAction = demoQrOutcomeMessage(action.outcome === 'valid' ? 'no_booking' : action.outcome);
      return next;
    }
    if (['present', 'attended'].includes(booking.attendanceStatus)) {
      next.lastAction = demoQrOutcomeMessage('already_present');
      return next;
    }
    booking.attendanceStatus = 'attended';
    booking.checkedInAt = next.anchorIso;
    next.educationalActivities = adjustSessionCount(next.educationalActivities, action.sessionId, 'attendanceCount', 1);
    next.lastAction = 'Attendance Confirmed';
    return next;
  }
  if (action.type === 'set_manual_attendance') {
    const booking = next.educationalBookings.find((item) => item.id === action.bookingId);
    if (booking) {
      const wasPresent = ['present', 'attended'].includes(booking.attendanceStatus);
      const nextPresent = action.status === 'attended';
      booking.attendanceStatus = action.status;
      booking.checkedInAt = nextPresent ? next.anchorIso : '';
      if (wasPresent !== nextPresent) {
        next.educationalActivities = adjustSessionCount(next.educationalActivities, booking.sessionId, 'attendanceCount', nextPresent ? 1 : -1);
      }
    }
    next.lastAction = 'Demo attendance updated';
    return next;
  }
  if (action.type === 'mark_notification_read') {
    next.notifications = next.notifications.map((item) => item.id === action.notificationId ? { ...item, isRead: true } : item);
    next.lastAction = 'Demo notification marked as read';
    return next;
  }
  if (action.type === 'mark_all_notifications_read') {
    next.notifications = next.notifications.map((item) => ({ ...item, isRead: true }));
    next.lastAction = 'Demo notifications marked as read';
    return next;
  }
  if (action.type === 'toggle_employee_active') {
    next.employees = next.employees.map((item) => item.employeeId === action.employeeId ? {
      ...item,
      staffActive: !item.staffActive,
      accountStatus: item.staffActive ? 'inactive' : 'active',
    } : item);
    next.lastAction = 'Demo employee access updated';
    return next;
  }
  if (action.type === 'update_equipment') {
    const actor = DEMO_PERSONAS.line_manager;
    const previous = next.equipmentDevices.find((item) => item.documentId === action.documentId);
    if (previous) {
      const updated = { ...previous, ...action.patch, updatedAt: next.anchorIso };
      next.equipmentDevices = next.equipmentDevices.map((item) => item.documentId === action.documentId ? updated : item);
      next.equipmentLogs.unshift({
        id: `DEMO-EQ-LOG-${String(next.equipmentLogs.length + 1).padStart(3, '0')}`,
        documentId: action.documentId,
        assetTag: updated.assetTag,
        action: 'status_update',
        before: previous,
        after: updated,
        changedAt: next.anchorIso,
        changedByName: actor.fullName,
        changedByEmployeeId: actor.employeeId,
        note: String(action.patch.notes || 'Local Demo update'),
      });
    }
    next.lastAction = 'Demo equipment updated';
    return next;
  }
  next.lastAction = action.message;
  return next;
}

function adjustSessionCount(
  activities: DemoEducationalActivity[],
  sessionId: string,
  field: 'bookedCount' | 'extraAttendeeCount' | 'attendanceCount',
  delta: number,
) {
  return activities.map((activity) => ({
    ...activity,
    sessions: activity.sessions.map((session) => session.id === sessionId ? {
      ...session,
      [field]: Math.max(0, Number(session[field] || 0) + delta),
    } : session),
  }));
}

export function demoQrOutcomeMessage(outcome: DemoQrOutcome) {
  const messages: Record<DemoQrOutcome, string> = {
    valid: 'Attendance Confirmed',
    wrong_session: 'This QR belongs to another session.',
    attendance_closed: 'Attendance is not open yet.',
    replaced: 'This QR code has expired.',
    window_closed: 'The attendance window has closed.',
    already_present: 'Attendance already confirmed.',
    no_booking: 'You are not registered for this session.',
  };
  return messages[outcome];
}

export const DEFAULT_DEMO_STATE = createDemoState();
