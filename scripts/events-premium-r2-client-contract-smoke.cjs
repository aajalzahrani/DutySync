'use strict';
// Pure synthetic test; no cloud connection, deployment or production mutation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const ROOT=path.resolve(__dirname,'..');
let checks=0;
function ok(v,caption){assert.ok(v,caption);checks++;}
function eq(actual,expected,caption){assert.deepEqual(actual,expected,caption);checks++;}
const previous=require.extensions['.ts'];
require.extensions['.ts']=function(module,filename){
 const input=fs.readFileSync(filename,'utf8');
 const transpiled=ts.transpileModule(input,{fileName:filename,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
 if(transpiled.diagnostics?.length)throw Error('TS parse failed '+filename);
 module._compile(transpiled.outputText,filename);
};
const {normalizeEvent}=require('../app/events/eventTypes.ts');
const {EVENT_BULK_LIMIT,eventBulkActionsForItem,eventBulkActionIntersection,eventBulkRequestItems}=require('../app/events/eventBulkActions.ts');
function event(id,type,status,extra={}){
 return normalizeEvent(id,{
  employeeId:'201',employeeIdNormalized:'201',employeeName:'Synthetic Employee',eventType:type,
  eventTypeLabel:type,status,operationalRevision:4,
  startDate:'2026-10-20',endDate:'2026-10-20',durationDays:1,shift:'day',area:'cc',...extra,
 });
}
const review=event('pending-1','overtime','pending_operation_review');
const close=event('close-1','overtime','approved_schedule_pending_update');
const tb=event('close-2','time_owing','schedule_updated_pending_operation_closure',{source:'time_balance_coverage',coverageLinkMode:'atomic_event',coverageEndAt:'2026-10-20T16:00:00Z'});
const followup=event('follow-1','annual_leave','schedule_updated_pending_line_manager_followup');
const early=event('early-1','early_leave','schedule_updated_pending_line_manager_closure');
eq(EVENT_BULK_LIMIT,25,'one batch max 25');
eq(eventBulkActionsForItem(review,'operation','101',[]),['approve','reject'],'operation review options');
eq(eventBulkActionsForItem(review,'owner','101',[]),['approve','reject'],'owner retains current review rights');
eq(eventBulkActionsForItem(review,'supervisor','101',[]),[],'supervisor can view/select without decisions');
eq(eventBulkActionsForItem(close,'operation','101',[]),['operation_close'],'overtime close only when due');
eq(eventBulkActionsForItem(tb,'operation','101',[]),['operation_close'],'timebalance close time honored');
eq(eventBulkActionsForItem(close,'owner','101',[]),[],'owner cannot perform operation close');
eq(eventBulkActionsForItem(followup,'line_manager','101',['201']),['complete_follow_up'],'managed HR follow-up');
eq(eventBulkActionsForItem(early,'line_manager','101',['201']),['close_early_late'],'early/late separate bulk action');
eq(eventBulkActionsForItem(early,'line_manager','101',['999']),[],'global view does not elevate manager mutation');
eq(eventBulkActionIntersection([review,close],'operation','101',[]),[],'heterogeneous action intersection empty');
eq(eventBulkActionIntersection([close,tb],'operation','101',[]),['operation_close'],'compatible closure set');
eq(eventBulkActionIntersection([followup,early],'line_manager','101',['201']),[],'follow-up cannot mix with Early/Late close');
eq(eventBulkActionIntersection([followup],'supervisor','101',[]),[],'supervisor selection carries no mutation');
eq(eventBulkActionIntersection(Array.from({length:26},(_,i)=>({...review,id:'item-'+i})),'operation','101',[]),[],'over 25 never actionable');
eq(eventBulkActionIntersection([],'operation','101',[]),[],'empty selection un-actionable');
eq(eventBulkRequestItems([review]),[{eventId:'pending-1',expectedStatus:review.status,expectedRevision:4}],'request revision and status bound');
const raw=fs.readFileSync(path.join(ROOT,'app/EventsScreen.tsx'),'utf8');
const hero=raw.slice(raw.indexOf('function EventWorkspaceHero('),raw.indexOf('function ShiftIdentityChip('));
eq(crypto.createHash('sha256').update(hero).digest('hex').toUpperCase(),'C24CB3B4FF79A3931F1AA6417291A035753BA7AC78619A874D08816164387EF7','Hero remains byte-for-byte unchanged');
ok(raw.includes('onLongPress={canBulkSelect') && raw.includes('setBulkConfirmAction') && raw.includes('Retry same selection'),'selection, confirmation and stable retry present');
ok(raw.includes('sessionCacheRef.current.invalidateInFlight()') && raw.includes('bulkMutateOperationalShiftEvents(request)'),'bulk result cache reconciliation');
const backend=fs.readFileSync(path.join(ROOT,'functions/shiftEventMutation.js'),'utf8');
ok(backend.includes('bulkRequestId') && backend.includes('bulkActorKey') && backend.includes('revisionDocId(expectedRevision + 1)'),'revision receipt replay mechanism');
ok(backend.includes('BULK_MAX_EVENTS = 25') && backend.includes('BULK_CONCURRENCY = 2'),'server batch bounded');
for(const relative of ['app/EventsScreen.tsx','app/events/shiftEventMutation.ts','app/events/components/EventCard.tsx','app/events/eventBulkActions.ts']){
 const filename=path.join(ROOT,relative),source=fs.readFileSync(filename,'utf8');
 const out=ts.transpileModule(source,{fileName:filename,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
 eq(out.diagnostics?.length || 0,0,relative+' TypeScript parse');
}
require.extensions['.ts']=previous;
console.log(`EVENTS PREMIUM R2 CLIENT CONTRACT: ${checks} synthetic assertions PASS (not typecheck/emulator/device)`);
