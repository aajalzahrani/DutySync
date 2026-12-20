#!/usr/bin/env node
/**
 * events-diagnostics-gate-smoke.cjs
 *
 * Gate: EventDetailsDiagnosticsPanel must NEVER activate from a session whose
 * role is not owner/operation and whose build is not a dev build. The only
 * entry point today is a 3-second long-press on the Event Details modal
 * header; this smoke pins that entry behind an explicit `canActivateDiagnostics`
 * prop and pins that prop's computation at the call site.
 *
 * Reasoning for the static approach: the project's other UI gates assert on
 * source shape (grep/read) rather than render trees, because the production
 * build has no RN test renderer wired in. We follow that pattern.
 *
 * Owner task reference: Event Intelligence Center 2.0 handover, rule 14
 * ("لا تعتمد على إخفاء زر أو Gesture سري باعتباره حماية أمنية كافية.").
 */
const fs = require('fs');
const path = require('path');

function read(p) {
  return fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
}
function must(condition, name) {
  if (!condition) {
    console.error('FAIL: ' + name);
    process.exit(1);
  }
  console.log('PASS: ' + name);
}

const modalSrc = read('app/events/components/EventDetailsModal.tsx');
const screenSrc = read('app/EventsScreen.tsx');

// 1 Modal declares and destructures canActivateDiagnostics.
must(
  /\bcanActivateDiagnostics\b[^;]*:\s*boolean/.test(modalSrc),
  'EventDetailsModal types canActivateDiagnostics as boolean'
);
must(
  /\{\s*[^}]*\bcanActivateDiagnostics\b/.test(modalSrc),
  'EventDetailsModal destructures canActivateDiagnostics from props'
);

// 2 The long-press handler denies activation when the prop is false.
const activationBlock = (() => {
  const m = modalSrc.match(
    /testID="event-diagnostics-activation"[\s\S]{0,40}|delayLongPress=\{3000\}[\s\S]{0,800}testID="event-diagnostics-activation"/
  );
  return m ? m[0] : '';
})();
must(
  /if\s*\(\s*!\s*canActivateDiagnostics\s*\)/.test(modalSrc),
  'EventDetailsModal.onLongPress bails out with !canActivateDiagnostics'
);
must(
  /onDiagnosticsEnabledChange\(true\)/.test(modalSrc)
    && modalSrc.indexOf('if (!canActivateDiagnostics)') <
       modalSrc.indexOf('onDiagnosticsEnabledChange(true)'),
  'canActivateDiagnostics gate precedes onDiagnosticsEnabledChange(true)'
);
void activationBlock;

// 3 EventsScreen now gates on the env-only runtime constant and no longer
//   consults role or inlines __DEV__ for the diagnostics entry.
must(
  /canActivateDiagnostics=\{\s*DIAGNOSTICS_RUNTIME_ALLOWED\s*&&\s*!session\.isViewAsActive\s*\}/.test(screenSrc),
  'EventsScreen denies diagnostics while View As is active'
);
must(
  /session\.isViewAsActive\s*\?\s*'view-as'\s*:\s*'direct'/.test(screenSrc)
    && /eventDiagnosticsEnabledRef\.current = false;\s*setEventDiagnosticsEnabled\(false\)/.test(screenSrc),
  'View As identity change clears an open diagnostic panel'
);
must(
  /diagnosticsEnabled=\{eventDiagnosticsEnabled\s*&&\s*DIAGNOSTICS_RUNTIME_ALLOWED\s*&&\s*!session\.isViewAsActive\}/.test(screenSrc),
  'View As immediately suppresses an already open diagnostic panel'
);
must(
  /import\s*\{\s*DIAGNOSTICS_RUNTIME_ALLOWED\s*\}\s*from\s*'\.\/events\/diagnosticsRuntimeGate'/
    .test(screenSrc),
  "EventsScreen imports DIAGNOSTICS_RUNTIME_ALLOWED from './events/diagnosticsRuntimeGate'"
);
must(
  !/canActivateDiagnostics=\{[\s\S]{0,400}currentRole\s*===\s*'(owner|operation)'/
    .test(screenSrc),
  'EventsScreen no longer references currentRole in canActivateDiagnostics'
);

// 3b The pure gate module exists and exports the expected API.
const pureSrc = read('app/events/diagnosticsRuntimeGate.cjs');
must(
  /module\.exports\s*=\s*\{[\s\S]{0,400}resolveDiagnosticsRuntimeAllowed[\s\S]{0,200}\}/
    .test(pureSrc),
  "diagnosticsRuntimeGate.cjs exports resolveDiagnosticsRuntimeAllowed"
);
// Strip all comments so the check only inspects executable code; the file
// is allowed to mention "role" in its rationale comment.
const pureSrcCode = pureSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');
must(
  !/\b(role|currentRole|user\?\.role|employeeId|identity)\b/i.test(pureSrcCode),
  "diagnosticsRuntimeGate.cjs executable code never reads role or identity"
);
const tsSrc = read('app/events/diagnosticsRuntimeGate.ts');
must(
  /export\s+const\s+DIAGNOSTICS_RUNTIME_ALLOWED/.test(tsSrc),
  "diagnosticsRuntimeGate.ts exports DIAGNOSTICS_RUNTIME_ALLOWED"
);
must(
  !/currentRole|user\?\.role|employeeId/.test(tsSrc),
  "diagnosticsRuntimeGate.ts never consults role, user or employee identity"
);

// 4 User-facing technical-term leaks the owner called out specifically.
const resetSrc = read('app/ResetPasswordScreen.tsx');
must(
  !/official Firebase password reset/.test(resetSrc),
  'ResetPasswordScreen user copy no longer names Firebase'
);
const schedSrc = read('app/SchedulingEmployeeProfilesReadinessScreen.tsx');
must(
  !/Check Firestore access/.test(schedSrc),
  'SchedulingEmployeeProfilesReadinessScreen error copy no longer names Firestore'
);

// 5 Diagnostic trace labels no longer leak the backend provider name even
//    when an authorized role opens the panel.
must(
  !/recordEventDiagnostic\('Firebase call /.test(screenSrc),
  'EventsScreen diagnostic trace no longer labels calls as Firebase'
);

console.log('EVENTS_DIAGNOSTICS_GATE_SMOKE=PASS');
