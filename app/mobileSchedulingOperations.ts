export const MOBILE_SCHEDULING_OPERATIONS_ENABLED = false as const;

export const MOBILE_SCHEDULING_DISABLED_TITLE = 'Schedule management moved';
export const MOBILE_SCHEDULING_DISABLED_MESSAGE =
  'Schedule management is moving to the DutySync Scheduler web workspace. Employee schedules remain available in DutySync.';

export const MOBILE_SCHEDULING_ROUTE_NAMES = [
  'ScheduleBuilder',
  'SchedulingMasterData',
  'SchedulingEmployeeProfilesReadiness',
  'SchedulingEmployeeProfileEditor',
  'SchedulingOwnerWorkflow',
] as const;

export type MobileSchedulingRouteName = (typeof MOBILE_SCHEDULING_ROUTE_NAMES)[number];

export type MobileSchedulingDisabledNotice = {
  id: string;
  title: string;
  message: string;
  requestedRoute: string | null;
};

export function canUseMobileSchedulingOperations(ownerOrOperation: boolean): boolean {
  return Boolean(MOBILE_SCHEDULING_OPERATIONS_ENABLED && ownerOrOperation);
}

export function buildMobileSchedulingDisabledNotice(
  requestedRoute?: string | null,
): MobileSchedulingDisabledNotice {
  return {
    id: `mobile-scheduling-disabled:${String(requestedRoute || 'unknown')}`,
    title: MOBILE_SCHEDULING_DISABLED_TITLE,
    message: MOBILE_SCHEDULING_DISABLED_MESSAGE,
    requestedRoute: requestedRoute ? String(requestedRoute) : null,
  };
}
