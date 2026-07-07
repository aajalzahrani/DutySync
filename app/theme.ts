export const colors = {
  navy: '#061B35',
  navy2: '#0B274A',
  navy3: '#071426',
  navySoft: '#102F56',
  cream: '#FFF9F2',
  cream2: '#FFF4E8',
  text: '#10213D',
  mutedText: '#7D8798',
  lightBorder: 'rgba(16,33,61,0.08)',
  coral: '#FF6F61',
  coralSoft: '#FFE8E3',
  sage: '#3C9B73',
  sageSoft: '#E8F6EE',
  purpleSoft: '#EEEAFE',
  amberSoft: '#FFF1D9',
  blueSoft: '#E7F6FD',
  redSoft: '#FFE5E5',

  card: 'rgba(255,255,255,0.08)',
  card2: 'rgba(255,255,255,0.12)',
  border: 'rgba(255,255,255,0.12)',

  white: '#FFFFFF',
  muted: '#CBD5E1',
  subtle: '#94A3B8',

  accent: '#FF6F61',
  blue: '#1A56DB',
  blue2: '#2563EB',

  green: '#3C9B73',
  greenBg: 'rgba(16,185,129,0.15)',
  greenBorder: 'rgba(16,185,129,0.35)',

  amber: '#F5A623',
  amberBg: 'rgba(245,158,11,0.15)',
  amberBorder: 'rgba(245,158,11,0.35)',

  red: '#E4524A',
  redBg: 'rgba(239,68,68,0.15)',
  redBorder: 'rgba(239,68,68,0.35)',

  purple: '#6651C7',
  background: '#FFF9F2',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radius = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  full: 999,
};

export const typography = {
  h1: { fontSize: 30, fontWeight: '900' as const },
  h2: { fontSize: 24, fontWeight: '800' as const },
  h3: { fontSize: 18, fontWeight: '800' as const },
  h4: { fontSize: 15, fontWeight: '700' as const },
  body: { fontSize: 15, fontWeight: '500' as const },
  caption: { fontSize: 13, fontWeight: '500' as const },
  tiny: { fontSize: 11, fontWeight: '600' as const },
  label: { fontSize: 11, fontWeight: '700' as const },
};

export const shadow = {
  soft: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 5,
  },
  blue: {
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
};

export type UserRole = 'employee' | 'orientee' | 'supervisor' | 'line_manager' | 'operation' | 'owner';

export type RoleConfig = {
  label: string;
  badge: string;
  canBookVacation: boolean;
  canApproveRequests: boolean;
  canManageEmployees: boolean;
  canViewReports: boolean;
  canUploadRosters: boolean;
};

export const ROLE_CONFIG: Record<UserRole, RoleConfig> = {
  employee: {
    label: 'Employee',
    badge: 'EMP',
    canBookVacation: false,
    canApproveRequests: false,
    canManageEmployees: false,
    canViewReports: false,
    canUploadRosters: false,
  },
  orientee: {
    label: 'Orientee',
    badge: 'OR',
    canBookVacation: false,
    canApproveRequests: false,
    canManageEmployees: false,
    canViewReports: false,
    canUploadRosters: false,
  },
  supervisor: {
    label: 'Supervisor',
    badge: 'SUP',
    canBookVacation: false,
    canApproveRequests: false,
    canManageEmployees: false,
    canViewReports: true,
    canUploadRosters: false,
  },
  line_manager: {
    label: 'Line Manager',
    badge: 'LM',
    canBookVacation: true,
    canApproveRequests: false,
    canManageEmployees: false,
    canViewReports: true,
    canUploadRosters: false,
  },
  operation: {
    label: 'Operation',
    badge: 'OPS',
    canBookVacation: true,
    canApproveRequests: true,
    canManageEmployees: true,
    canViewReports: true,
    canUploadRosters: true,
  },
  owner: {
    label: 'Owner',
    badge: 'OWN',
    canBookVacation: true,
    canApproveRequests: true,
    canManageEmployees: true,
    canViewReports: true,
    canUploadRosters: true,
  },
};

export function getRoleConfig(role?: string): RoleConfig {
  const raw = String(role || 'employee').trim().toLowerCase();
  const value = raw.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

  if (['owner', 'own', 'admin'].includes(value)) return ROLE_CONFIG.owner;
  if (['operation', 'operations', 'ops', 'operator'].includes(value)) return ROLE_CONFIG.operation;
  if (['line_manager', 'linemanager', 'line_manger', 'lm', 'manager'].includes(value)) return ROLE_CONFIG.line_manager;
  if (['supervisor', 'sup', 'shift_supervisor'].includes(value)) return ROLE_CONFIG.supervisor;
  if (['orientee', 'orientees', 'trainee', 'trainees', 'student'].includes(value)) return ROLE_CONFIG.orientee;
  if (['employee', 'emp', 'staff', 'user'].includes(value)) return ROLE_CONFIG.employee;

  return ROLE_CONFIG.employee;
}

export const statusConfig = {
  Pending: {
    label: 'Pending',
    color: colors.amber,
    bg: colors.amberBg,
    border: colors.amberBorder,
  },
  Approved: {
    label: 'Approved',
    color: colors.green,
    bg: colors.greenBg,
    border: colors.greenBorder,
  },
  Rejected: {
    label: 'Rejected',
    color: colors.red,
    bg: colors.redBg,
    border: colors.redBorder,
  },
};

export const requestTypeConfig = {
  off: { label: 'Day Off', bg: colors.blue2, emoji: '' },
  swap: { label: 'Swap', bg: colors.purple, emoji: '' },
  annual: { label: 'Annual Leave', bg: colors.greenBg, emoji: '' },
};

export const common = {
  card: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800' as const,
    color: '#FFFFFF',
    marginBottom: 10,
  },
};

export type RequestStatus = 'Pending' | 'Approved' | 'Rejected';
export type RequestType = 'off' | 'swap' | 'annual';

export const VACATION_LEAVE_TYPES = ['annual', 'eid', 'unpaid'] as const;
export type VacationLeaveType = typeof VACATION_LEAVE_TYPES[number];
