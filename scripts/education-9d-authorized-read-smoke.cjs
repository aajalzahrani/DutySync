'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const ts=require(path.join(root,'node_modules/typescript'));
const helper=require(path.join(root,'functions/educationCoverageRead'));
let passed=0;async function check(name,run){await run();console.log(`PASS ${++passed} ${name}`);}
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const date='2026-10-22';
function evaluate(relative,mocks,extra=''){
 const file=path.join(root,relative),source=fs.readFileSync(file,'utf8')+'\n'+extra;
 const result=ts.transpileModule(source,{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,esModuleInterop:true}});
 assert.equal(result.diagnostics.length,0);
 const module={exports:{}};vm.runInNewContext(result.outputText,{module,exports:module.exports,require(id){if(Object.hasOwn(mocks,id))return mocks[id];throw Error('Unreviewed import: '+id);},console,Date,Map,Set,Promise,Object,Number,String,Math},{filename:relative});return module.exports;
}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
function workspace(){
 const calls=[];const mocks={
  'react':{},'react/jsx-runtime':{},'react-native':{StyleSheet:{create:x=>x}},
  '../appearance/reviewedSurfaceAppearance':{},'../appearance/reviewedSurfaceSpecs':{},
  '../icons/DutySyncIonicons':{},'../components/AdaptiveGrid':{},'../DutySyncUI':{},'../theme':{colors:{}},
  '../session/AppSessionContext':{},'./EducationTrainerWorkspace':{},'../scheduleChangeSignal':{},
  '../shiftTiming':{addIsoDateDays:(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)},
  '../coverageSettings':{normalizeCoverageSettings:x=>x,getEducationIdealCount:()=>2},
  '../dashboard/dashboardContext':{buildDashboardContext:()=>({educationCalendarDateKey:date})},
  '../dashboard/educationCalendarContext':{buildEducationCalendarContext:()=>({todayDateKey:date,tomorrowDateKey:'2026-10-23'}),selectEducationCoverageForDate:(days,d)=>({dateKey:d,coverageDay:days.find(x=>x.date===d),educationStaff:[],orientees:[]})},
  '../dashboard/coverage/coverageSelectors':{selectCoverageDayWithEventImpacts:x=>x},
  '../educationOperations/operationalCoverageData':{selectOperationalRosterCoverage:(_c,_docs,dates)=>({weeklyCoverage:dates.map(date=>({date}))})},
  './educatorHubService':{educatorCoverageScope:()=>'',loadEducatorHubEducationCoverageSnapshot:()=>{const d=deferred();calls.push(d);return d.promise;}},
 };
 const api=evaluate('app/educatorHub/EducatorHubEducationWorkspace.tsx',mocks,'exports.testApi={loadEducatorHubEducationWorkspaceData,loadEducatorHubEducationTileData,educationCacheKey,peek:()=>educatorHubEducationCache};').testApi;
 const snapshot=(marker='ok')=>({contextDateKey:date,docsByDate:{},impactMap:{},availabilityByDate:{[date]:true},settings:{marker}});
 return{api,calls,snapshot};
}
async function main(){
 await check('UID cache key preserves case and rejects empty identity',()=>{const {api}=workspace();assert.notEqual(api.educationCacheKey('AuthUID',date),api.educationCacheKey('authuid',date));assert.equal(api.educationCacheKey('',date),'');});
 await check('Concurrent identical scoped reads coalesce',async()=>{const {api,calls,snapshot}=workspace();const a=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'}),b=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'});assert.equal(calls.length,1);calls[0].resolve(snapshot());assert.equal(await a,await b);});
 await check('Forced mutation refresh never reuses older in-flight request or lets it overwrite cache',async()=>{const {api,calls,snapshot}=workspace();const a=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'}),b=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee',force:true});assert.equal(calls.length,2);calls[1].resolve(snapshot('new'));await b;calls[0].resolve(snapshot('old'));await a;assert.equal(api.peek().value.settings.marker,'new');});
 await check('Different accounts do not coalesce; late prior-account result cannot replace cache',async()=>{const {api,calls,snapshot}=workspace();const a=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'}),b=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidB',userRole:'employee'});calls[1].resolve(snapshot('B'));await b;calls[0].resolve(snapshot('A'));await a;assert.equal(api.peek().key,'uidB:'+date);});
 await check('Unavailable tomorrow/upcoming remain distinct from real today zero',async()=>{const {api,calls,snapshot}=workspace();const p=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'});calls[0].resolve(snapshot());const r=await p;assert.equal(r.tiles[0].dataUnavailable,false);assert.equal(r.tiles[0].value,0);assert.equal(r.tiles[1].dataUnavailable,true);assert.equal(r.tiles[2].dataUnavailable,true);});
 await check('Server/local day mismatch fails closed without caching',async()=>{const {api,calls,snapshot}=workspace();const p=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'});calls[0].resolve({...snapshot(),contextDateKey:'2026-10-23'});await assert.rejects(p);assert.equal(api.peek(),null);});
 await check('Failed query stays failed and allows fresh retry',async()=>{const {api,calls,snapshot}=workspace();const p=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'});calls[0].reject(Error('offline'));await assert.rejects(p);assert.equal(api.peek(),null);const retry=api.loadEducatorHubEducationWorkspaceData({cacheIdentity:'uidA',userRole:'employee'});calls[1].resolve(snapshot());await retry;assert.equal(calls.length,2);});
 await check('Service discards an authenticated result after account switch',async()=>{const d=deferred(),auth={currentUser:{uid:'AuthA'}};const service=evaluate('app/educatorHub/educatorHubService.ts',{'@react-native-async-storage/async-storage':{},'../viewAs/guardedFunctions':{httpsCallable:()=>()=>d.promise},'../viewAs/viewAsRuntime':{viewAsCacheSuffix:()=>''},'../firebaseConfig':{auth,cloudFunctions:{}}});const p=service.loadEducatorHubEducationCoverageSnapshot();auth.currentUser={uid:'AuthB'};d.resolve({data:{}});await assert.rejects(p);});
 await check('Service refuses signed-out reads without calling transport',async()=>{let calls=0;const service=evaluate('app/educatorHub/educatorHubService.ts',{'@react-native-async-storage/async-storage':{},'../viewAs/guardedFunctions':{httpsCallable:()=>{calls++;return()=>Promise.resolve({data:{}});}},'../viewAs/viewAsRuntime':{viewAsCacheSuffix:()=>''},'../firebaseConfig':{auth:{currentUser:null},cloudFunctions:{}}});await assert.rejects(service.loadEducatorHubEducationCoverageSnapshot());assert.equal(calls,0);});
 await check('Confirmation Sent and forged approved-like states are never confirmed leave',()=>{for(const status of ['Confirmation Sent','not approved','unconfirmed','pending','rejected','awaiting HR'])assert.equal(helper._tested.approvedStatus(status),false);for(const status of ['Approved','Confirmed','Accepted','Completed'])assert.equal(helper._tested.approvedStatus(status),true);});
 await check('Overlong booking segments fail closed rather than return partial/empty evidence',()=>assert.throws(()=>helper._tested.bookingProjection('b',{status:'Confirmed',employeeId:'1',segments:Array(49).fill({})},date,new Set(['1']),HttpsError),e=>e.code==='resource-exhausted'));
 await check('Medical event labels, notes and codes are redacted',()=>{const e=helper._tested.eventProjection('e',{eventType:'sick_leave',eventTypeLabel:'MEDICAL-SECRET',notes:'MEDICAL-SECRET',originalShiftCode:'SL',newShiftCode:'SL',code:'SL'});assert.equal(e.eventType,'absence');assert.equal(e.originalShiftCode,'');assert(!JSON.stringify(e).includes('MEDICAL-SECRET'));});
 await check('Explicit field projection preserves matching metadata but omits contacts/private notes',()=>{const d=helper._tested.projectDocument('cc',date,{exists:true,data:()=>({coverageStaff:[{employeeId:'1',shiftCode:'9D',email:'SECRET'}],orienteeStaff:[{employeeId:'2',orienteeCode:'Aa1',trainerNumber:1,notes:'SECRET'}],educator9D:null})},HttpsError);assert.equal(d.orienteeStaff[0].trainerNumber,1);assert(!JSON.stringify(d).includes('SECRET'));assert.equal(d.educator9D,undefined);});
 await check('Roster member bound prevents unbounded responses',()=>assert.throws(()=>helper._tested.projectDocument('cc',date,{exists:true,data:()=>({coverageStaff:Array(701).fill({})})},HttpsError),e=>e.code==='resource-exhausted'));
 console.log(JSON.stringify({passed,failed:0,productionAccess:false}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
