import config from '../../functions/shared/viewAsConfig.json';
import type { CanonicalRole } from '../roles';

export type ViewAsMode = 'role' | 'employee';

export type ViewAsRuntimeState = Readonly<{
  active: boolean;
  mode: ViewAsMode | null;
  role: CanonicalRole | null;
  employeeDocumentId: string;
  employeeId: string;
  label: string;
}>;

const INACTIVE_STATE: ViewAsRuntimeState = Object.freeze({
  active: false,
  mode: null,
  role: null,
  employeeDocumentId: '',
  employeeId: '',
  label: '',
});

let runtimeState: ViewAsRuntimeState = INACTIVE_STATE;

export const VIEW_AS_OWNER_EMAIL = String(config.ownerEmail || '').trim().toLowerCase();
export const VIEW_AS_READ_ONLY_MESSAGE = 'View As is read-only. Exit preview mode to perform this action.';

export class ViewAsReadOnlyError extends Error {
  code = 'view-as/read-only';

  constructor(action?: string) {
    super(action ? `${VIEW_AS_READ_ONLY_MESSAGE} (${action})` : VIEW_AS_READ_ONLY_MESSAGE);
    this.name = 'ViewAsReadOnlyError';
  }
}

export function normalizeViewAsEmail(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

export function isViewAsOwnerEmail(value: unknown) {
  return !!VIEW_AS_OWNER_EMAIL && normalizeViewAsEmail(value) === VIEW_AS_OWNER_EMAIL;
}

export function setViewAsRuntimeState(next: ViewAsRuntimeState | null) {
  runtimeState = next?.active ? Object.freeze({ ...next }) : INACTIVE_STATE;
}

export function getViewAsRuntimeState() {
  return runtimeState;
}

export function isViewAsActive() {
  return runtimeState.active;
}

export function isViewAsEmployeePreview() {
  return runtimeState.active
    && runtimeState.mode === 'employee'
    && !!String(runtimeState.employeeDocumentId || '').trim();
}

export function assertViewAsMutationAllowed(action?: string) {
  if (runtimeState.active) throw new ViewAsReadOnlyError(action);
}

export function isViewAsReadOnlyError(error: unknown) {
  return String((error as any)?.code || '') === 'view-as/read-only'
    || error instanceof ViewAsReadOnlyError;
}

export function educationalViewAsRequest() {
  if (!runtimeState.active || !runtimeState.mode) return null;
  if (runtimeState.mode === 'employee') {
    return {
      mode: 'employee' as const,
      employeeDocumentId: runtimeState.employeeDocumentId,
    };
  }
  return {
    mode: 'role' as const,
    role: runtimeState.role,
  };
}

export function viewAsCacheSuffix() {
  if (!runtimeState.active || !runtimeState.mode) return '';
  if (runtimeState.mode === 'employee') {
    return `:view-as:employee:${runtimeState.employeeDocumentId || runtimeState.employeeId}`;
  }
  return `:view-as:role:${runtimeState.role || 'employee'}`;
}
