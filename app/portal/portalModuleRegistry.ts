import type { ComponentType } from 'react';
import type { PortalCapability } from './portalCapabilities';

export type PortalModuleKey =
  | 'dashboard'
  | 'requests'
  | 'bookings'
  | 'swaps'
  | 'staff'
  | 'schedules'
  | 'events'
  | 'education'
  | 'alerts'
  | 'access'
  | 'resources'
  | 'reports'
  | 'app-control';

export type PortalModuleDefinition = {
  key: PortalModuleKey;
  title: string;
  description: string;
  route: string;
  icon: string;
  section: 'Operations' | 'People' | 'Services' | 'Owner';
  capability: PortalCapability;
  permittedActions: readonly string[];
  scopeType: 'global' | 'managed_employees' | 'personal' | 'owner';
  mobileRoute?: string;
  ownerOnly?: boolean;
  searchKeywords: readonly string[];
  lazyLoader: () => Promise<{ default: ComponentType<any> }>;
};

const loadOperationalModule = () => import('./modules/PortalOperationalModule');

export const PORTAL_MODULES: readonly PortalModuleDefinition[] = [
  { key: 'dashboard', title: 'Operations Dashboard', description: 'Coverage, staffing, on-call, and service context.', route: '/portal/dashboard', icon: 'grid-outline', section: 'Operations', capability: 'view_dashboard', permittedActions: ['view', 'refresh'], scopeType: 'global', mobileRoute: 'Dashboard', searchKeywords: ['coverage', 'staffing', 'on-call'], lazyLoader: loadOperationalModule },
  { key: 'requests', title: 'Requests', description: 'Review leave and day-off requests within your authorized scope.', route: '/portal/requests', icon: 'document-text-outline', section: 'Operations', capability: 'view_requests', permittedActions: ['view', 'filter', 'approve_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'MainTabs', searchKeywords: ['leave', 'days off', 'approval'], lazyLoader: loadOperationalModule },
  { key: 'bookings', title: 'Bookings', description: 'Manage vacation bookings and confirmations.', route: '/portal/bookings', icon: 'ticket-outline', section: 'Operations', capability: 'view_bookings', permittedActions: ['view', 'filter', 'manage_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'Bookings', searchKeywords: ['vacation', 'confirmation'], lazyLoader: loadOperationalModule },
  { key: 'swaps', title: 'Swaps', description: 'View swap activity and complete authorized approvals.', route: '/portal/swaps', icon: 'swap-horizontal-outline', section: 'Operations', capability: 'view_swaps', permittedActions: ['view', 'approve_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'SwapApprovals', searchKeywords: ['swap', 'approval', 'inbox'], lazyLoader: loadOperationalModule },
  { key: 'staff', title: 'Staff', description: 'Directory, employee administration, and personnel access.', route: '/portal/staff', icon: 'people-outline', section: 'People', capability: 'view_staff', permittedActions: ['search', 'view', 'manage_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'StaffDirectory', searchKeywords: ['employee', 'directory', 'personnel'], lazyLoader: loadOperationalModule },
  { key: 'schedules', title: 'Schedules', description: 'Schedule lookup, roster operations, and approved imports.', route: '/portal/schedules', icon: 'calendar-outline', section: 'Operations', capability: 'view_schedules', permittedActions: ['lookup', 'import_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'StaffScheduleLookup', searchKeywords: ['roster', 'upload', 'calendar'], lazyLoader: loadOperationalModule },
  { key: 'events', title: 'Events', description: 'Operational events and managed employee impact.', route: '/portal/events', icon: 'calendar-number-outline', section: 'Services', capability: 'manage_events', permittedActions: ['view', 'create_when_authorized', 'manage_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'Events', searchKeywords: ['event', 'absence', 'impact'], lazyLoader: loadOperationalModule },
  { key: 'education', title: 'Educational Activities', description: 'Activities, sessions, attendance, and management.', route: '/portal/education', icon: 'school-outline', section: 'Services', capability: 'manage_education', permittedActions: ['view', 'manage_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'EducationalActivities', searchKeywords: ['education', 'attendance', 'session'], lazyLoader: loadOperationalModule },
  { key: 'alerts', title: 'Alerts', description: 'Personal alerts and authorized broadcast tools.', route: '/portal/alerts', icon: 'notifications-outline', section: 'Services', capability: 'view_alerts', permittedActions: ['view', 'mark_read', 'broadcast_when_authorized'], scopeType: 'personal', mobileRoute: 'Alerts', searchKeywords: ['notification', 'broadcast'], lazyLoader: loadOperationalModule },
  { key: 'access', title: 'Access Requests', description: 'Review account access requests.', route: '/portal/access', icon: 'shield-checkmark-outline', section: 'Owner', capability: 'review_access_requests', permittedActions: ['view', 'approve', 'reject'], scopeType: 'owner', mobileRoute: 'AccessRequests', ownerOnly: true, searchKeywords: ['account', 'activation'], lazyLoader: loadOperationalModule },
  { key: 'resources', title: 'Resources', description: 'Operational resource tables, equipment, and helpful tools.', route: '/portal/resources', icon: 'library-outline', section: 'Services', capability: 'manage_resources', permittedActions: ['view', 'manage_when_authorized'], scopeType: 'global', mobileRoute: 'ResourceTable', searchKeywords: ['resource', 'equipment', 'tools'], lazyLoader: () => import('./modules/PortalResourcesLanding') },
  { key: 'reports', title: 'Reports', description: 'Bounded operational summaries and exports.', route: '/portal/reports', icon: 'bar-chart-outline', section: 'Operations', capability: 'view_reports', permittedActions: ['view', 'export_when_authorized'], scopeType: 'managed_employees', mobileRoute: 'Reports', searchKeywords: ['summary', 'export'], lazyLoader: loadOperationalModule },
  { key: 'app-control', title: 'App Control', description: 'Release policy, maintenance, mobile ads, announcements, and history.', route: '/portal/app-control', icon: 'options-outline', section: 'Owner', capability: 'manage_app_control', permittedActions: ['draft', 'validate', 'publish', 'rollback'], scopeType: 'owner', mobileRoute: 'AppControl', ownerOnly: true, searchKeywords: ['release', 'update', 'maintenance', 'ads', 'announcement'], lazyLoader: () => import('../appControl/AppControlScreen') },
] as const;

export function portalModuleByKey(value: unknown) {
  const key = String(value || 'dashboard').trim().toLowerCase();
  return PORTAL_MODULES.find((module) => module.key === key) || null;
}
