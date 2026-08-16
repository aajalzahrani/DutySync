import {
  cloneDemoState,
  DEMO_PERSONAS,
} from './demo/demoRepository';
import { getDemoState } from './demo/demoStore';

export const DEMO_EMPLOYEE_ID = DEMO_PERSONAS.line_manager.employeeId;
export const DEMO_USER = DEMO_PERSONAS.line_manager;

function snapshot() {
  return cloneDemoState(getDemoState());
}

export function isDemoUser(userOrId: any) {
  if (userOrId?.isDemo === true) return true;
  const value = String(userOrId?.employeeId || userOrId?.id || userOrId || '').trim();
  return value.startsWith('DEMO-');
}

export function getDemoRosterItems() {
  return snapshot().rosterItems;
}

export function getDemoEvents(date: string) {
  const state = snapshot();
  return state.events.map((event) => ({
    id: event.id,
    employeeId: DEMO_EMPLOYEE_ID,
    employeeName: DEMO_USER.fullName,
    eventType: event.type,
    eventTypeLabel: event.title,
    status: event.status,
    startDate: date || event.startsAt.slice(0, 10),
    endDate: date || event.endsAt.slice(0, 10),
    durationDays: 1,
    shift: 'day',
    area: 'cc',
    createdAt: event.startsAt,
    createdByName: event.organizer,
  }));
}

export function getDemoAlerts() {
  return snapshot().notifications.filter((item) => item.employeeId === DEMO_EMPLOYEE_ID);
}

export function getDemoSwaps() {
  return snapshot().swaps;
}

export function getDemoRecentRequests() {
  return snapshot().requests.slice(0, 4).map((request) => ({
    id: request.id,
    type: request.requestType,
    status: request.status,
    from: request.startDate,
    to: request.endDate,
    createdAt: request.createdAt,
  }));
}

export function getDemoRequests() {
  return snapshot().requests.map((request) => ({
    ...request,
    timeline: [
      {
        step: 'submitted',
        label: 'Submitted',
        by: request.employeeName,
        at: request.createdAt,
      },
    ],
  }));
}

export function getDemoBookings() {
  return snapshot().vacationBookings.map((booking) => ({ ...booking }));
}

export function getDemoEmployees() {
  return snapshot().employees.map((employee) => ({
    id: employee.id,
    employeeId: employee.employeeId,
    fullName: employee.fullName,
    email: employee.email,
    role: employee.role,
  }));
}
