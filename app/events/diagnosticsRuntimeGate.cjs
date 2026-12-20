// Pure gate for the Event-details Diagnostics panel runtime permission.
// No React Native, Expo, or device imports: so unit tests can feed it
// controlled inputs and the TypeScript wrapper can wire the real runtime.
//
// RULE: the panel may be activated only when the build itself is a
// development or QA/internal build. Role, user identity, long-press, or
// any other UI-side hint is NEVER enough. Owner or Operation on a
// production channel must NOT activate this panel. This file is the
// single source of truth for that rule, and `scripts/events-diagnostics-
// runtime-gate-behavior-smoke.cjs` exercises every branch.
'use strict';

const QA_CHANNEL_PREFIXES = ['qa', 'internal', 'development'];

function normalizeChannel(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

function matchesQaChannel(channel) {
  for (const prefix of QA_CHANNEL_PREFIXES) {
    if (channel === prefix) return true;
    if (channel.startsWith(prefix + '-')) return true;
    if (channel.startsWith(prefix + '_')) return true;
  }
  return false;
}

function resolveDiagnosticsRuntimeAllowed(input) {
  if (!input || typeof input !== 'object') return false;
  if (input.dev === true) return true;
  if (input.extraFlag === true) return true;
  if (input.extraFlag === 'true') return true;
  const channel = normalizeChannel(input.channel);
  if (!channel) return false;
  return matchesQaChannel(channel);
}

module.exports = {
  QA_CHANNEL_PREFIXES,
  normalizeChannel,
  matchesQaChannel,
  resolveDiagnosticsRuntimeAllowed,
};
