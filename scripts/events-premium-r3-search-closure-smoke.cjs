'use strict';
// Deterministic, no Firebase connections, no production writes or deployments.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const ROOT = path.resolve(__dirname, '..');
const prior = require.extensions['.ts'];
require.extensions['.ts'] = function(module,filename) {
  const result = ts.transpileModule(fs.readFileSync(filename,'utf8'), {
    fileName:filename, compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
    reportDiagnostics:true,
  });
  if(result.diagnostics?.length)throw Error('TypeScript source parse error '+filename);
  module._compile(result.outputText,filename);
};
let checks = 0;
function ok(value, description){assert.ok(value,description);checks++;}
function eq(actual,expected,description){assert.deepEqual(actual,expected,description);checks++;}
const events = require('../app/events/eventTypes.ts');
const query = require('../app/events/eventQueryPagination.ts');
const filters = require('../app/events/eventFilters.ts');
const cache = require('../app/events/eventSessionCache.ts');
const bulk = require('../app/events/eventBulkActions.ts');
const indexes = JSON.parse(fs.readFileSync(path.join(ROOT,'firestore.indexes.json'),'utf8'));
const range = {preset:'custom',startDate:'2025-01-01',endDate:'2026-10-28'};
const roles = ['owner','operation','line_manager','supervisor'];
const indexedPaths = indexes.indexes.filter(i=>i.collectionGroup==='shiftEvents').map(i=>i.fields.map(f=>`${f.fieldPath}:${f.order}`).join('|'));
for(const order of [
 'employeeIdNormalized:ASCENDING|startDate:DESCENDING|endDate:ASCENDING',
 'employeeIdNormalized:ASCENDING|status:ASCENDING|createdAt:ASCENDING',
 'employeeIdNormalized:ASCENDING|status:ASCENDING|eventType:ASCENDING|createdAt:ASCENDING',
])ok(indexedPaths.includes(order),`existing composite index ${order}`);
for(const role of roles){
 const global = query.createRangeQueryPlans({role,userEmployeeId:'viewer',range});
 eq(global.length,1,`global range remains one stream ${role}`);
 eq(global[0].id,'range:global',`global range ID ${role}`);
 const exact = query.createRangeQueryPlans({role,userEmployeeId:'viewer',range,exactEmployeeId:'000123'});
 eq(exact.length,1,`exact ID range uses one stream ${role}`);
 eq(exact[0].id,'range:employee:123',`normalized exact ID stream ${role}`);
 eq(exact[0].filters[0],{field:'employeeIdNormalized',operator:'==',value:'123'},`indexed equality ${role}`);
 eq(exact[0].filters.length,3,`both date bounds retained ${role}`);
}
eq(query.normalizeExactEmployeeSearch('000123'),'123','leading zeros canonicalized');
eq(query.normalizeExactEmployeeSearch('00000'),'0','zero ID canonicalized');
eq(query.normalizeExactEmployeeSearch('123a'),'','do not treat mixed text as exact ID');
eq(query.normalizeExactEmployeeSearch('test'),'','name input must never be misclassified as an exact employee ID');
eq(query.normalizeExactEmployeeSearch('1'.repeat(21)),'','overlong input refused');
const plans = query.createPendingReviewQueryPlans({role:'operation',userEmployeeId:'op',exactEmployeeId:'000123'});
eq(plans.length,3,'Operation review and two close streams retained');
for(const p of plans) eq(p.filters[0],{field:'employeeIdNormalized',operator:'==',value:'123'},'operation action plan exact ID');
const managerInside = query.createPendingReviewQueryPlans({role:'line_manager',userEmployeeId:'lm',managedEmployeeIds:['00123','456','789'],exactEmployeeId:'123'});
eq(managerInside.length,4,'manager exact ID remains four indexed workflow streams');
for(const plan of managerInside){
 eq(plan.filters[0].field,'employeeIdNormalized','manager search does not widen scope');
 eq(plan.filters[0].value,['123'],'manager search targets one managed employee');
}
eq(query.createPendingReviewQueryPlans({role:'line_manager',userEmployeeId:'lm',managedEmployeeIds:['456'],exactEmployeeId:'123'}).length,0,'outside managed scope no action queries');
eq(query.createPendingReviewQueryPlans({role:'supervisor',userEmployeeId:'sp',exactEmployeeId:'123'}).length,0,'supervisor never gets action queue');
const baseCache = {role:'operation',userEmployeeId:'77',managedEmployeeIds:[],dataset:'range',range};
ok(cache.buildEventDatasetCacheKey(baseCache) !== cache.buildEventDatasetCacheKey({...baseCache,exactEmployeeId:'123'}),'exact ID search has independent range cache');
ok(cache.buildEventDatasetCacheKey({...baseCache,dataset:'pending'}) !== cache.buildEventDatasetCacheKey({...baseCache,dataset:'pending',exactEmployeeId:'123'}),'exact ID pending has independent cache');
const row = (id,employeeId,startDate) => ({id,data:{employeeId,employeeIdNormalized:events.normalizeEmployeeId(employeeId),employeeName:'Synthetic Employee',eventType:'overtime',status:'approved_schedule_pending_update',startDate,endDate:startDate,shift:'day',area:'cc',createdAt:startDate}});
const allRows = Array.from({length:100},(_,i)=>row('noise-'+String(i).padStart(3,'0'),'999',`2026-10-${String(28-(i%27)).padStart(2,'0')}`));
allRows.push(row('old-target','000123','2025-02-10'));
let queried = 0;
const boundary = async({plan,cursor,pageSize})=>{
 queried++;
 const matches = allRows.filter(r=>plan.filters.every(f=>{
  if(f.field==='employeeIdNormalized')return r.data.employeeIdNormalized===f.value;
  if(f.field==='startDate')return r.data.startDate<=f.value;
  if(f.field==='endDate')return r.data.endDate>=f.value;
  return true;
 })).sort((a,b)=>b.data.startDate.localeCompare(a.data.startDate)||a.id.localeCompare(b.id));
 const start = cursor ? matches.findIndex(r=>r.data.startDate===cursor.values[0]&&r.data.endDate===cursor.values[1]&&r.id===cursor.values[2])+1 : 0;
 return matches.slice(start,pageSize+start).map(r=>({...r,cursorValues:[r.data.startDate,r.data.endDate,r.id]}));
};
(async()=>{
 const global=await query.loadRangeEventPage({role:'operation',userEmployeeId:'op',range,pageSize:30},boundary);
 ok(!global.events.some(e=>e.id==='old-target'),'global first 30 does not happen to include older employee ID');
 const exact=await query.loadRangeEventPage({role:'operation',userEmployeeId:'op',range,pageSize:30,exactEmployeeId:'000123'},boundary);
 eq(exact.events.map(e=>e.id),['old-target'],'server-indexed old Event found without loading 100 unrelated Events');
 eq(exact.canLoadMore,false,'target found in exhausted exact-ID page');
 ok(queried<=2,'one bounded query for each mode');
 const normalized=events.normalizeEvent('old-target',row('old-target','000123','2025-02-10').data);
 eq(filters.applyEventFilters([normalized],{...events.DEFAULT_EVENT_FILTERS,search:'123'}).length,1,'short ID finds leading zero record');
 eq(filters.applyEventFilters([normalized],{...events.DEFAULT_EVENT_FILTERS,search:'000123'}).length,1,'entered leading zero ID also matches');
 const transient=[{ok:true},{ok:false,reason:'needs_attention'}];
 const known=[{ok:true},{ok:false,reason:'stale_revision'},{ok:false,reason:'not_ready'}];
 ok(bulk.shouldOfferEventBulkRetry(transient),'transient result keeps same-batch retry');
 ok(!bulk.shouldOfferEventBulkRetry(known),'known final failures do not prompt futile retry');
 ok(!bulk.shouldOfferEventBulkRetry([{ok:true}]),'full success no retry');
 ok(bulk.shouldOfferEventBulkRetry([{ok:false,reason:'not_allowed'},{ok:false,reason:'needs_attention'}]),'mixed failure with transient still retryable');
 const screen=fs.readFileSync(path.join(ROOT,'app/EventsScreen.tsx'),'utf8');
 const hero=screen.slice(screen.indexOf('function EventWorkspaceHero('),screen.indexOf('function ShiftIdentityChip('));
 eq(crypto.createHash('sha256').update(hero).digest('hex').toUpperCase(),'C24CB3B4FF79A3931F1AA6417291A035753BA7AC78619A874D08816164387EF7','frozen Hero byte-identical to approved Current Reality');
 ok(screen.includes('onSubmitEditing={submitEventsSearch}')&&screen.includes('Find ID')&&screen.includes('Find name'),'search runs only on explicit selection, button or submit');
 ok(screen.includes('setBulkRetryRequest(shouldOfferEventBulkRetry(result.results)'),'safe retry decision tied to server per-item results');
 ok(!screen.includes('outside your permitted employee scope.'),'no backend scope message to end user');
 for(const relative of ['app/EventsScreen.tsx','app/events/eventBulkActions.ts','app/events/eventSessionCache.ts','app/events/eventQueryPagination.ts','app/events/eventFilters.ts']){
  const src=fs.readFileSync(path.join(ROOT,relative),'utf8');
  const result=ts.transpileModule(src,{fileName:relative,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  eq(result.diagnostics?.length||0,0,'TypeScript parse '+relative);
 }
 console.log(`EVENTS PREMIUM R3 SEARCH & RETRY: ${checks} synthetic assertions PASS (no emulator/device)`);
 require.extensions['.ts']=prior;
})().catch(err=>{console.error(err);process.exitCode=1;require.extensions['.ts']=prior;});
