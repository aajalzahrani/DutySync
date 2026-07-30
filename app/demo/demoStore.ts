import {
  applyDemoAction,
  captureDemoAnchor,
  cloneDemoState,
  createDemoState,
  type DemoAction,
  type DemoState,
} from './demoRepository';

type DemoStateListener = (state: DemoState) => void;

let currentState = createDemoState(captureDemoAnchor());
const listeners = new Set<DemoStateListener>();

export function getDemoState() {
  return currentState;
}

export function setDemoState(state: DemoState) {
  currentState = cloneDemoState(state);
  listeners.forEach((listener) => listener(currentState));
  return currentState;
}

export function dispatchDemoAction(action: DemoAction) {
  return setDemoState(applyDemoAction(currentState, action));
}

export function resetDemoState() {
  return setDemoState(createDemoState(captureDemoAnchor()));
}

export function subscribeDemoState(listener: DemoStateListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
