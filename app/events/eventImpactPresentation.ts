import { LEAVE_EVENT_TYPES, SUPPORT_EVENT_TYPES } from './eventTypes';

export type EventImpactPreview = Readonly<{
  homeCalendar: string;
  coverageDashboard: string;
  officialExport: string;
}>;

export function eventImpactPreviewForType(eventType: unknown): EventImpactPreview {
  const type = String(eventType || '').trim().toLowerCase();

  if (LEAVE_EVENT_TYPES.has(type) || type === 'absence') {
    return {
      homeCalendar: 'Affected duty is shown as leave / unavailable.',
      coverageDashboard: 'Employee is removed from active coverage for the affected duty.',
      officialExport: 'Leave / absence impact replaces the scheduled duty in the official export.',
    };
  }

  if (type === 'code_change') {
    return {
      homeCalendar: 'New code replaces the scheduled code in Home and Calendar.',
      coverageDashboard: 'Coverage recalculates the employee under the selected code and area.',
      officialExport: 'New code is used in the Official Schedule Export.',
    };
  }

  if (SUPPORT_EVENT_TYPES.has(type)) {
    return {
      homeCalendar: 'Support duty is added to the employee schedule view.',
      coverageDashboard: 'Support staffing is added to the selected shift and area.',
      officialExport: 'Support duty is included in the Official Schedule Export.',
    };
  }

  if (type === 'early_leave' || type === 'late_coming') {
    return {
      homeCalendar: 'Base Home and Calendar roster stays unchanged.',
      coverageDashboard: 'Coverage counts stay unchanged; the Event remains tracked.',
      officialExport: type === 'early_leave'
        ? 'Official Schedule Export annotates the shift as Early Leave.'
        : 'Official Schedule Export annotates the shift as Late Coming.',
    };
  }

  return {
    homeCalendar: 'Event remains visible through the existing schedule workflow.',
    coverageDashboard: 'Dashboard tracking follows the existing Event status.',
    officialExport: 'Official export behavior follows the existing Event rules.',
  };
}
