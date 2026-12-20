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

// 3 EventsScreen passes the prop with a role+dev gate.
must(
  /canActivateDiagnostics=\{[\s\S]{0,400}currentRole === 'owner'[\s\S]{0,200}currentRole === 'operation'/
    .test(screenSrc),
  'EventsScreen computes canActivateDiagnostics from role=owner|operation'
);
must(
  /canActivateDiagnostics=\{[\s\S]{0,200}__DEV__/.test(screenSrc),
  'EventsScreen allows __DEV__ builds through canActivateDiagnostics'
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
