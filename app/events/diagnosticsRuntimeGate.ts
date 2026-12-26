// Runtime wrapper for the Diagnostics-panel activation gate.
//
// The gate's logic lives in `./diagnosticsRuntimeGate.cjs` so it can be
// exercised by Node smoke tests without pulling in React Native or Expo.
// This file reads the dev build flag and Expo Updates channel. An Expo config
// value cannot override the channel boundary. The resolver returns the
// Events screen consumes.
//
// Role is intentionally NOT an input. Owner or Operation on a production
// channel must NOT activate this panel.

import * as Updates from 'expo-updates';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pureGate = require('./diagnosticsRuntimeGate.cjs') as {
  resolveDiagnosticsRuntimeAllowed: (input: {
    dev: boolean;
    channel: string | null | undefined;
  }) => boolean;
};

function readChannel(): string | null {
  try {
    const channel = (Updates as any)?.channel;
    return typeof channel === 'string' && channel ? channel : null;
  } catch {
    return null;
  }
}

export const DIAGNOSTICS_RUNTIME_ALLOWED: boolean = pureGate.resolveDiagnosticsRuntimeAllowed({
  dev: typeof __DEV__ !== 'undefined' && __DEV__,
  channel: readChannel(),
});

export function isDiagnosticsRuntimeAllowed(): boolean {
  return DIAGNOSTICS_RUNTIME_ALLOWED;
}
