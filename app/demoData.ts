import type { RosterItem } from './useRoster';

export const DEMO_EMPLOYEE_ID = '999001';

export const DEMO_USER = {
  id: DEMO_EMPLOYEE_ID,
  employeeId: DEMO_EMPLOYEE_ID,
  fullName: 'Demo Employee',
  employeeName: 'Demo Employee',
  email: 'demo@dutysync.local',
  role: 'employee',
  isActive: true,
  isDemo: true,
  policyAcceptedVersion: 'demo',
};

function iso(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(days: number) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return iso(date);
}

function rosterItem(
  days: number,
  code: string,
  label: string,
  shiftType: RosterItem['shiftType'],
  startTime?: string | null,
  endTime?: string | null,
  options: Partial<RosterItem> = {},
): RosterItem {
  const date = addDays(days);
  return {
    id: `demo_${date}_${code || 'OFF'}`,
    rosterType: options.rosterType || 'cc',
    rosterSource: options.rosterSource || (code.startsWith('N') || ['AN', 'PN', 'NS'].includes(code) ? 'Critical Care' : 'General Care'),
    employeeId: DEMO_EMPLOYEE_ID,
    employeeIdNormalized: DEMO_EMPLOYEE_ID,
    employeeName: DEMO_USER.fullName,
    date,
    shiftCode: code,
    shiftType,
    shiftLabel: label,
    startTime: startTime ?? null,
    endTime: endTime ?? null,
    period: 4,
    year: new Date().getFullYear(),
    sourceFile: options.sourceFile || 'Demo Schedule',
    isSwapped: options.isSwapped,
  };
}

export function isDemoUser(userOrId: any) {
  if (userOrId?.isDemo) return true;
  return String(userOrId || '').trim() === DEMO_EMPLOYEE_ID;
}

export function getDemoRosterItems(): RosterItem[] {
  return [
    rosterItem(0, 'D18', 'Code Change', 'DAY_SHIFT', '07:00', '19:00', { rosterSource: 'Event' }),
    rosterItem(1, 'SL', 'Sick Leave', 'VACATION', null, null, { rosterSource: 'Event' }),
    rosterItem(2, 'D40', 'Overtime', 'DAY_SHIFT', '07:00', '19:00', { rosterSource: 'Event' }),
    rosterItem(3, 'N14', 'Time Owing', 'NIGHT_SHIFT', '19:00', '07:00', { rosterSource: 'Event' }),
    rosterItem(4, 'N8', 'N8 Critical Care Night Shift', 'NIGHT_SHIFT', '19:00', '07:00'),
    rosterItem(5, 'V', 'Annual Leave', 'VACATION'),
    rosterItem(6, 'OFF', 'Off Duty', 'OFF'),
    rosterItem(7, 'D14', 'D14 General Care Day Shift', 'DAY_SHIFT', '07:00', '19:00'),
    rosterItem(8, 'P1', 'PFT Clinic', 'DAY_SHIFT', '07:00', '16:00', { rosterType: 'ambulatory', rosterSource: 'Ambulatory' }),
    rosterItem(9, 'OFF', 'Off Duty', 'OFF'),
  ];
}

export function getDemoEvents(date: string) {
  return [
    {
      id: 'demo-event-sick-leave',
      employeeId: DEMO_EMPLOYEE_ID,
      employeeName: DEMO_USER.fullName,
      eventType: 'sick_leave',
      eventTypeLabel: 'Sick Leave',
      status: 'pending_operation_review',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'cc',
      originalShiftCode: 'D12',
      createdAt: new Date().toISOString(),
      createdByName: 'Demo Supervisor',
    },
    {
      id: 'demo-event-absence',
      employeeId: '999002',
      employeeName: 'Sarah Demo',
      eventType: 'absence',
      eventTypeLabel: 'Absence',
      status: 'approved_schedule_pending_update',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'night',
      area: 'gc',
      originalShiftCode: 'N7',
      createdAt: new Date(Date.now() - 1800000).toISOString(),
      createdByName: 'Line Manager Demo',
    },
    {
      id: 'demo-event-code-change',
      employeeId: '999003',
      employeeName: 'Fahad Demo',
      eventType: 'code_change',
      eventTypeLabel: 'Code Change',
      status: 'operation_closed',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'cc',
      originalShiftCode: 'D12',
      newShiftCode: 'D18',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      createdByName: 'Operation Demo',
    },
    {
      id: 'demo-event-overtime',
      employeeId: '999004',
      employeeName: 'Mona Demo',
      eventType: 'overtime',
      eventTypeLabel: 'Overtime',
      status: 'operation_closed',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'er',
      code: 'D40',
      hours: 12,
      createdAt: new Date(Date.now() - 5400000).toISOString(),
      createdByName: 'Operation Demo',
    },
    {
      id: 'demo-event-time-owing',
      employeeId: '999005',
      employeeName: 'Noura Demo',
      eventType: 'time_owing',
      eventTypeLabel: 'Time Owing',
      status: 'operation_closed',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'night',
      area: 'cc',
      code: 'N14',
      hours: 12,
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      createdByName: 'Operation Demo',
    },
    {
      id: 'demo-event-cancelled',
      employeeId: '999006',
      employeeName: 'Hala Demo',
      eventType: 'annual_leave',
      eventTypeLabel: 'Annual Leave',
      status: 'cancelled',
      startDate: date,
      endDate: date,
      durationDays: 1,
      shift: 'day',
      area: 'ambulatory',
      originalShiftCode: 'P1',
      createdAt: new Date(Date.now() - 9000000).toISOString(),
      createdByName: 'Supervisor Demo',
    },
  ];
}

export function getDemoAlerts() {
  return [
    {
      id: 'demo_alert_swap',
      userId: DEMO_EMPLOYEE_ID,
      employeeId: DEMO_EMPLOYEE_ID,
      type: 'swap',
      relatedId: 'demo_swap_1',
      requestId: 'demo_swap_1',
      bookingId: '',
      swapId: 'demo_swap_1',
      targetId: 'demo_swap_1',
      title: 'Swap Accepted by Employee',
      message: 'Sarah accepted your swap. It is now waiting for Operation approval.',
      status: 'pending_supervisor',
      isRead: false,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'demo_alert_request',
      userId: DEMO_EMPLOYEE_ID,
      employeeId: DEMO_EMPLOYEE_ID,
      type: 'request',
      relatedId: 'demo_request_1',
      requestId: 'demo_request_1',
      bookingId: '',
      swapId: '',
      targetId: 'demo_request_1',
      title: 'Vacation Request Approved',
      message: 'Your vacation request was approved by Operation.',
      status: 'approved',
      isRead: true,
      createdAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ];
}

export function getDemoSwaps() {
  return [
    {
      id: 'demo_swap_1',
      fromUserId: DEMO_EMPLOYEE_ID,
      fromUserName: DEMO_USER.fullName,
      toUserId: '999002',
      toUserName: 'Sarah Demo',
      yourShiftDate: addDays(3),
      yourShiftType: 'Night',
      colleagueShiftDate: addDays(7),
      colleagueShiftType: 'Day',
      note: 'Demo request only. Actions are disabled in Explore mode.',
      status: 'pending_supervisor',
      employeeBResponse: 'Accepted',
      operationDecision: '',
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      updatedAt: new Date(Date.now() - 1800000).toISOString(),
      timeline: [
        { step: 'submitted', label: 'Submitted', by: DEMO_USER.fullName, at: new Date(Date.now() - 7200000).toISOString() },
        { step: 'employee_accepted', label: 'Employee Accepted', by: 'Sarah Demo', at: new Date(Date.now() - 1800000).toISOString() },
      ],
    },
    {
      id: 'demo_swap_2',
      fromUserId: '999003',
      fromUserName: 'Fahad Demo',
      toUserId: DEMO_EMPLOYEE_ID,
      toUserName: DEMO_USER.fullName,
      yourShiftDate: addDays(4),
      yourShiftType: 'Day',
      colleagueShiftDate: addDays(8),
      colleagueShiftType: 'Night',
      note: '',
      status: 'pending_b',
      employeeBResponse: '',
      operationDecision: '',
      createdAt: new Date(Date.now() - 5400000).toISOString(),
      updatedAt: new Date(Date.now() - 5400000).toISOString(),
      timeline: [
        { step: 'submitted', label: 'Submitted', by: 'Fahad Demo', at: new Date(Date.now() - 5400000).toISOString() },
      ],
    },
  ];
}

export function getDemoRecentRequests() {
  return [
    { id: 'demo_request_1', type: 'Vacation', status: 'Approved', from: addDays(5), to: addDays(7), createdAt: new Date().toISOString() },
    { id: 'demo_request_2', type: 'Days OFF', status: 'Pending', from: addDays(10), to: addDays(10), createdAt: new Date(Date.now() - 86400000).toISOString() },
  ];
}

export function getDemoRequests() {
  return [
    {
      id: 'demo_request_1',
      requestType: 'Vacation Request',
      employeeId: DEMO_EMPLOYEE_ID,
      employeeName: DEMO_USER.fullName,
      status: 'Approved',
      startDate: addDays(5),
      endDate: addDays(7),
      totalDays: 3,
      notes: 'Demo approved vacation.',
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      timeline: [
        { step: 'submitted', label: 'Submitted', by: DEMO_USER.fullName, at: new Date(Date.now() - 172800000).toISOString() },
        { step: 'approved', label: 'Approved', by: 'Operation Demo', at: new Date(Date.now() - 86400000).toISOString() },
      ],
    },
    {
      id: 'demo_request_2',
      requestType: 'Days OFF Request',
      employeeId: '999002',
      employeeName: 'Sarah Demo',
      status: 'Pending',
      startDate: addDays(10),
      endDate: addDays(10),
      totalDays: 1,
      notes: 'Demo pending request.',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      timeline: [
        { step: 'submitted', label: 'Submitted', by: 'Sarah Demo', at: new Date(Date.now() - 3600000).toISOString() },
      ],
    },
  ];
}

export function getDemoBookings() {
  return [
    {
      id: 'demo_booking_1',
      employeeName: DEMO_USER.fullName,
      employeeId: DEMO_EMPLOYEE_ID,
      employeeEmail: DEMO_USER.email,
      status: 'Confirmation Sent',
      segments: [{ vacationType: 'Annual Leave', from: addDays(12), to: addDays(16) }],
      totalBookingPeriod: `${addDays(12)} to ${addDays(16)}`,
      totalDays: 5,
      periodLabels: ['Period 4 2026'],
      createdAt: new Date().toISOString(),
      officialSystemEntryDeadline: addDays(2),
    },
    {
      id: 'demo_booking_2',
      employeeName: 'Fahad Demo',
      employeeId: '999003',
      employeeEmail: 'fahad.demo@dutysync.local',
      status: 'Confirmed',
      segments: [{ vacationType: 'Educational Day', from: addDays(20), to: addDays(20) }],
      totalBookingPeriod: addDays(20),
      totalDays: 1,
      periodLabels: ['Period 4 2026'],
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      confirmedAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ];
}

export function getDemoEmployees() {
  return [
    { id: DEMO_EMPLOYEE_ID, employeeId: DEMO_EMPLOYEE_ID, fullName: DEMO_USER.fullName, email: DEMO_USER.email, role: 'employee' },
    { id: '999000', employeeId: '999000', fullName: 'Owner Demo', email: 'owner.demo@dutysync.local', role: 'owner' },
    { id: '999010', employeeId: '999010', fullName: 'Operation Demo', email: 'operation.demo@dutysync.local', role: 'operation' },
    { id: '999002', employeeId: '999002', fullName: 'Sarah Demo', email: 'sarah.demo@dutysync.local', role: 'employee' },
    { id: '999003', employeeId: '999003', fullName: 'Fahad Demo', email: 'fahad.demo@dutysync.local', role: 'line_manager' },
    { id: '999011', employeeId: '999011', fullName: 'Orientee Demo', email: 'orientee.demo@dutysync.local', role: 'orientee' },
  ];
}
