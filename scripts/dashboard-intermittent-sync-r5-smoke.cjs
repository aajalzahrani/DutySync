'use strict';
// Source-backed, dependency-light contract tests. Emulator and native QA are separate gates.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const screen = fs.readFileSync(path.join(root, 'app/OperationsDashboardScreen.tsx'), 'utf8');
const planPath = path.join(root, 'app/dashboard/authorizedCoverageLoadPlan.ts');
let checks = 0;
function check(condition, why) { assert(condition, why); checks++; process.stdout.write(`PASS ${why}\n`); }
function compile(src, fileName) {
  const out = ts.transpileModule(src, { fileName, reportDiagnostics: true, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  } });
  const errors = out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  return out.outputText;
}
function importedPlan() {
  const context = { exports: {}, require(name) { throw new Error(`Unexpected import: ${name}`); } };
  vm.runInNewContext(compile(fs.readFileSync(planPath, 'utf8'), planPath), context);
  return context.exports;
}
const { planAuthorizedCoverageReads, completeAuthorizedCoverageWeek, selectAuthorizedCoverageDetail } = importedPlan();
const date = n => `2026-10-${String(n).padStart(2, '0')}`;
const row = (n, shift = 'DAY', area = 'all') => ({ date: date(n), shift, area });
const inputs = [row(24, 'NIGHT'), row(25), row(24), row(26), row(27), row(28), row(29), row(30)];
const plan = planAuthorizedCoverageReads(inputs, row(24, 'NIGHT'), row(25));
check(plan.priority.length === 2 && plan.supplementary.length === 6, 'Current/next shift first; six independent week slots');
const selectedPlan = planAuthorizedCoverageReads(inputs, row(24, 'NIGHT'), row(25), row(28));
check(selectedPlan.priority.length === 3 && selectedPlan.supplementary.length === 5, 'Open weekly detail is included in prioritized authorized read');
check(plan.supplementary.every(slot => !plan.priority.some(p => p.date === slot.date && p.shift === slot.shift)), 'No duplicate privileged slot');
assert.throws(() => planAuthorizedCoverageReads([row(25)], row(24, 'NIGHT'), row(25)));
checks++; process.stdout.write('PASS Missing priority source cannot silently become zero\n');
const project = (slots, scope = 'a') => ({ scopeKey: scope, coverage: slots.map(slot => ({ slot, day: { date: slot.date, activeShift: slot.shift.toLowerCase(), projectionTotalsAuthoritative: true } })) });
const dates = Array.from({ length: 7 }, (_, i) => date(i + 24));
let week = completeAuthorizedCoverageWeek(dates, project(plan.priority), project(plan.supplementary));
check(week.length === 7 && week.every(day => day.projectionTotalsAuthoritative), 'Full seven-day source is assembled from verified per-slot results');
week = completeAuthorizedCoverageWeek(dates, project(plan.priority), project(plan.supplementary.slice(1)));
check(week.length === 0, 'Missing one week day never becomes a partial verified week');
assert.throws(() => completeAuthorizedCoverageWeek(dates, project(plan.priority), project(plan.supplementary, 'b')), error => error.code === 'dashboard/scope-changed');
checks++; process.stdout.write('PASS Scope change cannot merge unrelated viewer projections\n');
check(completeAuthorizedCoverageWeek(dates.slice(1), project(plan.priority), project(plan.supplementary)).length === 0, 'Six dates cannot be advertised as a complete week');
check(completeAuthorizedCoverageWeek(Array(7).fill(dates[0]), project(plan.priority), project(plan.supplementary)).length === 0, 'Duplicate dates cannot satisfy a complete week');
check(selectAuthorizedCoverageDetail(project(selectedPlan.priority), row(28))?.date === date(28), 'Prioritized open detail is available without a completed week');
const tree = ts.createSourceFile('screen.tsx', screen, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
check(tree.parseDiagnostics.length === 0, 'Operations Dashboard TSX parses cleanly');
const selected = ['markAuthorizedStreamChecking', 'acknowledgeAuthorizedStreamHealth', 'scheduleAuthorizedStreamRecovery'];
const fnNodes = new Map();
function walk(node) { if (ts.isFunctionDeclaration(node) && node.name && selected.includes(node.name.text)) fnNodes.set(node.name.text, node); ts.forEachChild(node, walk); }
walk(tree);
check(selected.every(n => fnNodes.has(n)), 'Real recovery controller functions exist in installed screen');
const source = [...fnNodes.values()].map(n => n.getText(tree)).join('\n') + '\nexports.main={markAuthorizedStreamChecking,acknowledgeAuthorizedStreamHealth,scheduleAuthorizedStreamRecovery};';
let identity = 'viewer-a', generation = 1, nextTimer = 1, warning = false, retryCount = 0, reloadCount = 0;
const timers = new Map();
const env = {
  exports: {}, dashboardIdentity: identity, dashboardIdentityRef: { current: identity },
  authorizedReloadGenerationRef: { current: generation },
  authorizedStreamVerifiedRef: { current: false }, authorizedSourceCurrentRef: { current: false },
  authorizedGraceTimerRef: { current: null }, authorizedReconnectTimerRef: { current: null },
  authorizedReconnectAttemptsRef: { current: 0 },
  authorizedAuthorityBlockedRef: { current: false },
  setLiveEventSyncProblem: value => { warning = value; },
  setLiveEventListenerRetry: cb => { retryCount = cb(retryCount); },
  loadDashboard: () => { reloadCount++; return Promise.resolve(); },
  setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
  clearTimeout: id => { timers.delete(id); },
};
vm.runInNewContext(compile(source, 'authorized-recovery.ts'), env);
const h = env.exports.main;
function fireNext() { const next = [...timers.entries()].sort((a,b) => a[1].ms - b[1].ms)[0]; assert(next); timers.delete(next[0]); next[1].fn(); }
h.markAuthorizedStreamChecking();
const firstGrace = env.authorizedGraceTimerRef.current;
for (let i = 0; i < 20; i++) h.markAuthorizedStreamChecking();
check(env.authorizedGraceTimerRef.current === firstGrace, 'Repeated cache metadata cannot indefinitely postpone the warning deadline');
check(!warning && retryCount === 0 && reloadCount === 0, 'Cached snapshot starts grace period, not immediate error or retry');
fireNext();
check(warning && retryCount === 0 && timers.size === 1, 'Unverified stream eventually warns and schedules recovery');
fireNext();
check(retryCount === 1 && reloadCount === 1, 'Recovery reattaches listener and revalidates core without manual tap');
env.authorizedStreamVerifiedRef.current = true; env.authorizedSourceCurrentRef.current = true;
h.acknowledgeAuthorizedStreamHealth();
check(!warning && timers.size === 0 && env.authorizedReconnectAttemptsRef.current === 1, 'Verified streams clear warning but preserve the foreground retry budget');
env.authorizedStreamVerifiedRef.current = false; env.authorizedSourceCurrentRef.current = false;
h.markAuthorizedStreamChecking();
env.dashboardIdentityRef.current = 'viewer-b';
fireNext();
check(timers.size === 0 && !warning, 'Old account timer cannot warn/retry as replacement identity');
env.dashboardIdentityRef.current = identity;
// A new explicit foreground/manual cycle resets its budget, not a brief snapshot.
env.authorizedReconnectAttemptsRef.current = 0;
for (let i = 0; i < 4; i++) { h.scheduleAuthorizedStreamRecovery(); fireNext(); }
check(retryCount === 5 && reloadCount === 5 && env.authorizedReconnectAttemptsRef.current === 4, 'Transient retry cap is enforced');
h.scheduleAuthorizedStreamRecovery();
check(timers.size === 0 && reloadCount === 5, 'Exhausted retries cannot create an infinite polling loop');
env.authorizedAuthorityBlockedRef.current = true;
h.markAuthorizedStreamChecking(); h.scheduleAuthorizedStreamRecovery();
check(timers.size === 0 && reloadCount === 5, 'Authority failure cannot be retried as a benign connection error');
const start = screen.indexOf('if (requiresAuthorizedCoverage && !demo) {\n      authorizedSourceCurrentRef.current = false;');
const end = screen.indexOf('const authoritativeLoadStatsPromise', start);
check(start >= 0 && end > start, 'Authorized coverage read path is present');
const block = screen.slice(start, end);
check(block.indexOf('await loadDashboardCoverageProjection(plan.priority') < block.indexOf('loadDashboardLoadStats([slots.current, slots.next]'), 'Current-slot projection commits before Load Stats');
check(block.includes('void Promise.allSettled([') && !block.includes('const [projection, auxiliary, stats] = await Promise.all('), 'Auxiliary failures cannot block core coverage commit');
check(block.includes('completeAuthorizedCoverageWeek') && block.includes('weeklyCoverage: []'), 'Partial week not promoted as fresh');
check(screen.includes('AppState.addEventListener(\'change\'') && screen.includes('subscription.remove()'), 'Automatic foreground listener recovery with cleanup');
check(screen.includes('setDashboardProjectionInterest(plan.priority'), 'Committed-event ACK only requests priority slots');
check(screen.includes('scheduleAuthorizedCoverageReload();\n          return;'), 'ACK asynchronously reconciles week after painting immediate counts');
check(screen.includes('nextRefreshLabel={authorizedStreamVerifiedRef.current'), 'Hero live status requires verified stream and current source');
const schedulerNode = (() => { let found; function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === 'scheduleAuthorizedCoverageReload') found = node; ts.forEachChild(node, visit); } visit(tree); return found; })();
let healthRenders = 0;
const refreshEnv = { exports: {}, invalidateDashboardProjection() {}, authorizedSourceCurrentRef: { current: true }, setAuthorizedStreamHealthRevision: () => healthRenders++, latestDashboardLoadRef: { current: { id: 0 } }, markAuthorizedStreamChecking() {}, authorizedReloadPendingRef: { current: false }, authorizedReloadScheduledRef: { current: true } };
vm.runInNewContext(compile(schedulerNode.getText(tree) + '\nexports.run=scheduleAuthorizedCoverageReload;', 'scheduler.ts'), refreshEnv);
refreshEnv.exports.run();
check(healthRenders === 1 && !refreshEnv.authorizedSourceCurrentRef.current, 'New source revision immediately rerenders stale Live status before the replacement read');
console.log(`R5 SOURCE TESTS: ${checks}/${checks} PASS; NO PRODUCTION OR EMULATOR ACCESS`);
