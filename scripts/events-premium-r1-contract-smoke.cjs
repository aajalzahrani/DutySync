'use strict';
// Local synthetic regression. No Firebase credentials, reads or writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const ts = require('typescript');
const ROOT = path.resolve(__dirname, '..');
const previousExtension = require.extensions['.ts'];
require.extensions['.ts'] = function transpileTypeScript(module, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  if ((result.diagnostics || []).length) {
    throw new Error(`TypeScript parse failed: ${filename}`);
  }
  module._compile(result.outputText, filename);
};
let checks = 0;
function ok(value, message) { assert.ok(value, message); checks += 1; }
function eq(actual, expected, message) { assert.deepEqual(actual, expected, message); checks += 1; }
const model = require('../app/events/eventTypes.ts');
const status = require('../app/events/eventStatus.ts');
const workflow = require('../app/events/eventWorkflow.ts');
const query = require('../app/events/eventQueryPagination.ts');
const filters = require('../app/events/eventFilters.ts');
const range = { startDate: '2026-10-28', endDate: '2026-10-28', preset: 'today' };
const managerIds = ['2001'];
function event(id, eventType, st, overrides = {}) {
  return model.normalizeEvent(id, {
    employeeId: '2001', employeeIdNormalized: '2001', employeeName: 'Synthetic Employee',
    eventType, eventTypeLabel: eventType, status: st, startDate: '2026-10-27',
    endDate: '2026-10-27', durationDays: 1, shift: 'day', area: 'cc',
    operationalRevision: 3, createdAt: '2026-10-23T08:00:00Z', ...overrides,
  });
}
const overtime = event('ot-old', 'overtime', 'approved_schedule_pending_update');
const tb = event('tb-old', 'time_owing', 'schedule_updated_pending_operation_closure', {
  source: 'time_balance_coverage', coverageLinkMode: 'atomic_event',
  coverageEndAt: '2026-10-28T14:02:00.000Z',
});
const followup = event('fu-old', 'annual_leave', 'schedule_updated_pending_line_manager_followup', { followUpDueDate: '2026-10-20' });
const complete = event('fu-closed', 'sick_leave', 'line_manager_followup_completed');
for (const role of ['owner','operation','line_manager','supervisor']) {
  ok(workflow.canReadEvent(followup,role), `${role} global read`);
  eq(query.createRangeQueryPlans({role,userEmployeeId:'9',range})[0]?.id, 'range:global', `${role} bounded range`);
}
ok(!workflow.canReadEvent(followup,'employee'), 'unrelated employee no global read');
ok(workflow.canTakeEventAction(followup,'line_manager','3001',managerIds), 'manager actionable scope');
ok(!workflow.canTakeEventAction(followup,'line_manager','3001',['9999']), 'read-all does not grant manager follow-up');
ok(!workflow.canTakeEventAction(followup,'supervisor','3001',managerIds), 'supervisor has no approvals');
ok(!workflow.canTakeEventAction(followup,'owner','3001',managerIds), 'owner does not inherit Operation Close');
ok(workflow.canOperationCloseEvent(overtime,'operation',Date.parse('2026-10-27T16:00:00Z')), 'day shift closes after 19h Riyadh');
ok(!workflow.canOperationCloseEvent(overtime,'owner',Date.parse('2026-10-28T00:00:00Z')), 'owner cannot close operation event');
ok(!workflow.canOperationCloseEvent(overtime,'operation',Date.parse('2026-10-27T15:59:59Z')), 'not before shift end');
eq(status.operationCloseDueAt(tb), Date.parse(tb.coverageEndAt), 'linked TB uses exact coverage end');
ok(!status.isOperationCloseReady(tb,Date.parse('2026-10-28T14:01:59Z')), 'linked TB not ready one second before coverage end');
ok(status.isOperationCloseReady(tb,Date.parse('2026-10-28T14:02:00Z')), 'linked TB ready exactly at coverage end');
eq(status.presentationStatusFor(complete.status),'closed','historic completed followup shows closed');
ok(status.belongsInHistory(complete),'historic completed followup in History');
ok(!status.belongsInHistory(followup),'unresolved old followup not moved to History');
ok(!status.belongsInHistory(overtime),'past approved overtime not incorrectly moved to History');
const oldRange = {startDate:'2026-10-25',endDate:'2026-10-28',preset:'custom'};
eq(filters.selectEventsForSection([followup,complete],'history',oldRange,{serviceDate:'2026-10-28',shift:'day'}).map(x=>x.id), ['fu-closed'], 'history terminal-only');
ok(filters.selectEventsForSection([followup,complete],'events',oldRange,{serviceDate:'2026-10-28',shift:'day'}).some(x=>x.id==='fu-old'),'old followup stays visible in nonterminal timeline');
const future=event('future','overtime','pending_operation_review',{startDate:'2026-10-30',endDate:'2026-10-30'});
eq(filters.selectEventsForSection([future],'upcoming',{startDate:'2026-10-28',endDate:'2026-11-02',preset:'custom'},{serviceDate:'2026-10-28',shift:'day'}).map(x=>x.id),['future'],'upcoming separate from live');
const lmPlans=query.createPendingReviewQueryPlans({role:'line_manager',userEmployeeId:'3001',managedEmployeeIds:managerIds});
ok(lmPlans.some(x=>x.purpose==='pending_followup'&&x.filters.some(f=>f.field==='status'&&f.value==='schedule_updated_pending_line_manager_followup')),'LM has bounded indexed followup queue');
const opPlans=query.createPendingReviewQueryPlans({role:'operation',userEmployeeId:'3001'});
eq(opPlans.filter(x=>x.purpose==='pending_operation_close').length,2,'Operation two status streams');
eq(query.createPendingReviewQueryPlans({role:'supervisor',userEmployeeId:'3001'}).length,0,'supervisor no pending decision stream');
const initial=filters.sortPendingEvents([event('new','annual_leave','pending_line_manager_approval',{createdAt:'2026-10-25T12:00:00Z',startDate:'2026-10-29',endDate:'2026-10-29'}),followup],{serviceDate:'2026-10-28',shift:'day'});
eq(initial[0].id,'fu-old','overdue work precedes future tasks');
// Compare the exact top-of-screen Hero component and graphics with the pinned
// current-source digest. This checks substantive design immutability, not only labels.
const screen=fs.readFileSync(path.join(ROOT,'app/EventsScreen.tsx'),'utf8');
const heroBlock=screen.slice(screen.indexOf('function EventWorkspaceHero('),screen.indexOf('function ShiftIdentityChip('));
ok(heroBlock.startsWith('function EventWorkspaceHero(')&&heroBlock.includes('EventWorkspaceHeroGraphic'),'Hero component found');
// Asha supplied independently from the October 28 Current Reality; do not edit
// this expected value when changing unrelated Events UI.
const expectedHeroSha='C24CB3B4FF79A3931F1AA6417291A035753BA7AC78619A874D08816164387EF7';
eq(crypto.createHash('sha256').update(heroBlock).digest('hex').toUpperCase(),expectedHeroSha,'original Event Workspace Hero frozen');
console.log(`EVENTS PREMIUM R1 LOCAL CONTRACT: ${checks} checks PASS (synthetic, not emulator/device)`);
require.extensions['.ts']=previousExtension;
