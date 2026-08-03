import React from 'react';

import type { PortalModuleKey } from '../portalModuleRegistry';

export const portalModuleScreens: Partial<Record<PortalModuleKey, React.LazyExoticComponent<React.ComponentType<any>>>> = {
  dashboard: React.lazy(() => import('../../OperationsDashboardScreen')),
  requests: React.lazy(() => import('../../RequestsScreen')),
  bookings: React.lazy(() => import('../../BookingsScreen')),
  swaps: React.lazy(() => import('../../SwapApprovalsScreen')),
  staff: React.lazy(() => import('../../StaffDirectoryScreen')),
  schedules: React.lazy(() => import('../../StaffScheduleLookupScreen')),
  events: React.lazy(() => import('../../EventsScreen')),
  education: React.lazy(() => import('../../EducationalActivityManagementScreen')),
  alerts: React.lazy(() => import('../../AlertsScreen')),
  access: React.lazy(() => import('../../AccessRequestsScreen')),
  reports: React.lazy(() => import('../../ReportsScreen')),
};

export type PortalAction = { title: string; route: string; icon: string; ownerOrOperation?: boolean; ownerOnly?: boolean };

export const portalModuleActions: Partial<Record<PortalModuleKey, readonly PortalAction[]>> = {
  dashboard: [
    { title: 'Load Stats', route: 'LoadStats', icon: 'stats-chart-outline' },
    { title: 'Coverage Settings', route: 'IdealSettings', icon: 'options-outline', ownerOrOperation: true },
  ],
  requests: [{ title: 'Request Settings', route: 'RequestSettings', icon: 'settings-outline', ownerOrOperation: true }],
  swaps: [{ title: 'Swap Inbox', route: 'SwapInbox', icon: 'mail-outline' }],
  staff: [
    { title: 'Employee Management', route: 'EmployeeManagement', icon: 'people-circle-outline', ownerOrOperation: true },
    { title: 'Personnel Files', route: 'StaffPersonnelFileLookupScreen', icon: 'folder-open-outline' },
    { title: 'Orientee Directory', route: 'OrienteeDirectory', icon: 'school-outline' },
  ],
  education: [
    { title: 'Activities', route: 'EducationalActivities', icon: 'calendar-outline' },
    { title: 'Create Activity', route: 'EducationalActivityEditor', icon: 'add-circle-outline', ownerOrOperation: true },
  ],
  access: [{ title: 'Password Reset', route: 'OwnerPasswordReset', icon: 'key-outline', ownerOnly: true }],
};

export function permittedPortalActions(key: PortalModuleKey, role: string) {
  return (portalModuleActions[key] || []).filter((action) => {
    if (action.ownerOnly) return role === 'owner';
    if (action.ownerOrOperation) return role === 'owner' || role === 'operation';
    return true;
  });
}
