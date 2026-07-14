import aliases from '../functions/shared/roleAliases.json';

export type CanonicalRole = 'employee' | 'orientee' | 'supervisor' | 'line_manager' | 'operation' | 'owner';

export type RoleCapabilities = {
  canUseDashboard: boolean;
  canUseManagement: boolean;
  canManageEmployees: boolean;
  canApproveRequests: boolean;
  canViewReports: boolean;
  canUploadRosters: boolean;
  canViewPersonalAlerts: boolean;
};

const canonicalRoles: CanonicalRole[] = ['employee', 'orientee', 'supervisor', 'line_manager', 'operation', 'owner'];
const aliasMap = new Map<string, CanonicalRole>();

canonicalRoles.forEach((role) => {
  (aliases[role] || []).forEach((alias) => aliasMap.set(normalizeRoleToken(alias), role));
});

function normalizeRoleToken(role: unknown) {
  return String(role || 'employee').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function normalizeRole(role?: unknown): CanonicalRole {
  return aliasMap.get(normalizeRoleToken(role)) || 'employee';
}

export const roleKey = normalizeRole;

export function getRoleCapabilities(role?: unknown): RoleCapabilities {
  const value = normalizeRole(role);
  return {
    canUseDashboard: ['owner', 'operation', 'line_manager', 'supervisor'].includes(value),
    canUseManagement: ['owner', 'operation', 'line_manager'].includes(value),
    canManageEmployees: ['owner', 'operation'].includes(value),
    canApproveRequests: ['owner', 'operation'].includes(value),
    canViewReports: ['owner', 'operation', 'line_manager', 'supervisor'].includes(value),
    canUploadRosters: ['owner', 'operation'].includes(value),
    canViewPersonalAlerts: true,
  };
}

export function isManagementRole(role?: unknown) {
  return getRoleCapabilities(role).canUseManagement;
}

export function canUseDashboard(role?: unknown) {
  return getRoleCapabilities(role).canUseDashboard;
}
