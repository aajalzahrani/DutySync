'use strict';
// Isolated, no Firebase access, no project data. Exercises the production pure
// acknowledgement/snapshot reconciliation modules and source integration gates.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks++; };
function loadTs(relative) {
  const file = path.join(root, relative);
  const text = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  check(!output.diagnostics?.some((entry) => entry.category === ts.DiagnosticCategory.Error), `TS transpiles: ${relative}`);
  const exports = {};
  new Function('exports', 'require', 'console', output.outputText)(exports, () => { throw Error('Unexpected runtime import'); }, console);
  return exports;
}
const signal = loadTs('app/events/committedShiftEventSignal.ts');
const logic = loadTs('app/dashboard/liveEventAckReconciliation.ts');
const { publishCommittedShiftEvent, subscribeToCommittedShiftEvents, currentShiftEventCommitSequence } = signal;
const { upsertCommittedImpact, reconcileServerEventImpacts } = logic;

const calls = [];
const stopA = subscribeToCommittedShiftEvents((item) => { calls.push(item); });
const stopBad = subscribeToCommittedShiftEvents(() => { throw Error('test exception'); });
const before = currentShiftEventCommitSequence();
publishCommittedShiftEvent({ eventId: '', revision: 1, event: { status: 'operation_closed' } });
check(currentShiftEventCommitSequence() === before, 'Invalid Event never emits');
publishCommittedShiftEvent({ eventId: 'evt-1', revision: 2, event: { status: 'operation_closed' } });
check(calls.length === 1 && calls[0].revision === 2, 'One post-ACK delivery with server revision');
check(currentShiftEventCommitSequence() === before + 1, 'Commit increments global invalidation sequence');
stopA(); stopBad();
publishCommittedShiftEvent({ eventId: 'evt-2', revision: 1, event: { status: 'cancelled' } });
check(calls.length === 1, 'Unsubscribed dashboard no longer receives events');

const date = '2026-10-23';
const applicable = (event, day) => event.status !== 'cancelled' && event.affectedDates.includes(day);
const earlier = { id:'evt-1', status:'operation_closed', affectedDates:[date], operationalRevision: 1 };
const ack = { ...earlier, operationalRevision: 2, newShiftCode: 'D12' };
const newer = { ...earlier, operationalRevision: 3, newShiftCode: 'D15' };
const pending = { 'evt-1': { impact: ack, revision:2 } };
const inputs = { date, serverEvents:[earlier], pending, applies:applicable };
let result = reconcileServerEventImpacts({ ...inputs, fromCache:true });
check(result.impacts.length === 1 && result.impacts[0].operationalRevision === 2, 'Cached snapshot cannot override acknowledged Event');
check(Boolean(result.pending['evt-1']), 'Cached snapshot retains pending acknowledgement');
result = reconcileServerEventImpacts({ ...inputs, fromCache:false });
check(result.impacts[0].operationalRevision === 2, 'Older server revision cannot roll back coverage');
result = reconcileServerEventImpacts({ ...inputs, serverEvents:[ack], fromCache:false });
check(result.impacts[0].operationalRevision === 2 && !result.pending['evt-1'], 'Matching authoritative revision settles ack');
result = reconcileServerEventImpacts({ ...inputs, serverEvents:[newer], fromCache:false });
check(result.impacts[0].operationalRevision === 3 && !result.pending['evt-1'], 'Newer remote revision wins');

const cancelled = { ...ack, status:'cancelled', operationalRevision:3 };
const cancelledState = { 'evt-1':{impact:cancelled,revision:3} };
result = reconcileServerEventImpacts({ date, serverEvents:[ack], pending:cancelledState, fromCache:true, applies:applicable });
check(result.impacts.length === 0 && Boolean(result.pending['evt-1']), 'Cancelled Event immediately removes old cached coverage impact');
result = reconcileServerEventImpacts({ date, serverEvents:[], pending:cancelledState, fromCache:false, applies:applicable });
check(result.impacts.length === 0 && Object.keys(result.pending).length === 0, 'Authoritative removal closes cancellation acknowledgement');
const moved = { ...ack, affectedDates:['2026-10-24'], operationalRevision:3 };
result = reconcileServerEventImpacts({ date, serverEvents:[ack], pending:{'evt-1':{impact:moved,revision:3}}, fromCache:true, applies:applicable });
check(result.impacts.length === 0, 'Amendment to next date removes former date without waiting');
const first = upsertCommittedImpact([earlier], ack, true);
check(first.length === 1 && first[0].operationalRevision === 2, 'Repeated ACK upserts by ID without double counting');
check(upsertCommittedImpact(first, cancelled, false).length === 0, 'Inactive Event does not remain counted');

const screen = fs.readFileSync(path.join(root,'app/OperationsDashboardScreen.tsx'),'utf8');
const mutation = fs.readFileSync(path.join(root,'app/events/shiftEventMutation.ts'),'utf8');
check(screen.includes('subscribeToCommittedShiftEvents('), 'Dashboard subscribes to server commit signal');
check(screen.includes('applyAcknowledgedEventsToSummary'), 'Dashboard has synchronous raw-roster ACK path');
check(screen.includes('liveBookingImpactsByDateRef'), 'Booking leave impacts are retained in fast path');
check(screen.includes('reconcileServerEventImpacts({'), 'Listener reconciles ACK revisions');
check(screen.includes('snapshot.size >= 120'), 'Listener fails closed at unchanged 120 limit');
check(screen.includes('setLiveEventSyncProblem(true)'), 'Listener failure cannot remain silently invisible');
check(screen.includes('needsEventRecheck'), 'Returning to Dashboard bypasses long cooldown after Event ACK');
check(!screen.includes('where(\'employeeIdNormalized\', \'>=\''), 'No widened read query or speculative scope changes');
check(mutation.indexOf('if (!data?.ok') < mutation.indexOf('publishCommittedShiftEvent('), 'Signal occurs after verified backend success');
check(mutation.includes('return result;'), 'Callable keeps authoritative response contract');
const selector = fs.readFileSync(path.join(root,'app/dashboard/coverage/coverageSelectors.ts'),'utf8');
check(selector.includes('const dutyMember = takeEventEmployee(sourceList, event);')
  && selector.includes('const categoryMember = takeEventEmployee(coverageStaff, event);'), 'Code Change removes both imported staff copies');
console.log(`PASS ${checks}/${checks} event-dashboard ACK and source contracts (isolated; not device or Production).`);
