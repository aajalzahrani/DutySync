import { getRoleCapabilities, normalizeRole, type CanonicalRole } from '../roles';

export type PortalCapability =
  | 'view_dashboard'
  | 'view_requests'
  | 'approve_requests'
  | 'view_bookings'
  | 'manage_bookings'
  | 'view_swaps'
  | 'approve_swaps'
  | 'view_staff'
  | 'view_personnel_files'
  | 'manage_employees'
  | 'view_schedules'
  | 'import_schedules'
  | 'manage_events'
  | 'manage_education'
  | 'view_alerts'
  | 'review_access_requests'
  | 'manage_resources'
  | 'view_reports'
  | 'manage_app_control';

export type PortalAccess = {
  role: CanonicalRole;
  canEnterPortal: boolean;
  capabilities: ReadonlySet<PortalCapability>;
};

const PORTAL_ROLES = new Set<CanonicalRole>(['owner', 'operation', 'line_manager']);

export function resolvePortalAccess(roleValue: unknown): PortalAccess {
  const role = normalizeRole(roleValue);
  const existing = getRoleCapabilities(role);
  const capabilities = new Set<PortalCapability>();

  if (!PORTAL_ROLES.has(role)) {
    return { role, canEnterPortal: false, capabilities };
  }

  if (existing.canUseDashboard) capabilities.add('view_dashboard');
  if (existing.canUseManagement) {
    capabilities.add('view_requests');
    capabilities.add('view_bookings');
    capabilities.add('view_swaps');
    capabilities.add('view_staff');
    capabilities.add('view_personnel_files');
    capabilities.add('view_schedules');
    capabilities.add('manage_events');
    capabilities.add('manage_education');
    capabilities.add('view_alerts');
    capabilities.add('manage_resources');
  }
  if (existing.canViewReports) capabilities.add('view_reports');
  if (existing.canManageEmployees) capabilities.add('manage_employees');
  if (existing.canApproveRequests) {
    capabilities.add('approve_requests');
    capabilities.add('manage_bookings');
    capabilities.add('approve_swaps');
  }
  if (existing.canUploadRosters) capabilities.add('import_schedules');
  if (role === 'owner') {
    capabilities.add('review_access_requests');
    capabilities.add('manage_app_control');
  }

  return { role, canEnterPortal: true, capabilities };
}

export function hasPortalCapability(access: PortalAccess, capability: PortalCapability) {
  return access.canEnterPortal && access.capabilities.has(capability);
}
