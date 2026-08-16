import type { ExecutiveShowcaseConfig, ExecutiveShowcaseFeatureKey } from './executiveShowcaseTypes';

export type ExecutiveShowcaseRuntimeState = {
  active: boolean;
  sessionId: string;
  expiresAt: number;
  config: ExecutiveShowcaseConfig | null;
};

let runtimeState: ExecutiveShowcaseRuntimeState = {
  active: false,
  sessionId: '',
  expiresAt: 0,
  config: null,
};

export class ExecutiveShowcaseProductionBlockedError extends Error {
  code = 'executive-showcase/production-blocked';

  constructor(operation: string) {
    super(`Executive Showcase blocked production operation: ${operation}.`);
    this.name = 'ExecutiveShowcaseProductionBlockedError';
  }
}

export function setExecutiveShowcaseRuntimeState(next: ExecutiveShowcaseRuntimeState | null) {
  runtimeState = next || { active: false, sessionId: '', expiresAt: 0, config: null };
}

export function getExecutiveShowcaseRuntimeState() {
  return runtimeState;
}

export function isExecutiveShowcaseRuntimeActive() {
  return runtimeState.active;
}

export function isExecutiveShowcaseFeatureEnabled(feature: ExecutiveShowcaseFeatureKey) {
  return !isExecutiveShowcaseRuntimeActive() || runtimeState.config?.features?.[feature] === true;
}

export function assertExecutiveShowcaseProductionAllowed(operation: string) {
  if (isExecutiveShowcaseRuntimeActive()) {
    throw new ExecutiveShowcaseProductionBlockedError(operation);
  }
}
