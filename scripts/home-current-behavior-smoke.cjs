'use strict';
const assert=require('node:assert/strict');
const {productionModule,productionFunction,productionHookCallback}=require('./helpers/production-source-harness.cjs');
const source='app/HomeScreen.tsx',tick=()=>new Promise(r=>setImmediate(r));
let passed=0;async function test(name,run){await run();console.log('PASS '+name);passed++;}
function requestHarness({cache=null,orientee=false,id='E1',demo=false}={}){
 const queries=[],state={},cacheWrites=[];
 const globals={employeeId:id,isOrientee:orientee,user:{employeeId:id},isDemoUser:()=>demo,
  getDemoRecentRequests:()=>[{id:'demo'}],getDemoRequests:()=>[{status:'Approved'}],
  AsyncStorage:{getItem:async key=>{queries.push(['cache',key]);return cache;},setItem:async(...args)=>cacheWrites.push(args)},
  db:{},collection:(_,name)=>({collection:name}),where:(...a)=>({where:a}),orderBy:(...a)=>({orderBy:a}),limit:n=>({limit:n}),query:(...a)=>a,
  getDocs:async q=>{queries.push(['firestore',q]);return{docs:Array.from({length:12},(_,i)=>({id:'R'+i,data:()=>({requestType:'Annual',status:i%3===0?'Approved':i%3===1?'Pending':'Rejected',from:'2026-10-16',to:'2026-10-17'})}))};},
  setRecentRequests:v=>state.recent=v,setRequestStats:v=>state.stats=v,setLoadingRequests:v=>state.loading=v,
 };
 return{run:productionFunction(source,'loadRecentRequests',globals),queries,state,cacheWrites};
}

function coverageHarness({orientee=false,viewAs=false,previewMode='employee',response=null}={}){
  const calls=[],state={};let reads=0;
  const employeeId=orientee?'T1':'F1';
  const expected=response ?? {
    contractVersion:1,dateKey:'2026-11-03',
    trainee:orientee?{traineeEmployeeId:'T1',shift:'day',eventCoverageApplied:true,
      trainer:{employeeId:'F1',name:'Replacement Trainer',code:'D1'}}:null,
    trainees:orientee?[]:[
      {employeeId:'T1',name:'Covered Trainee',code:'O',shift:'day'},
      {employeeId:'T2',name:'Other Shift Trainee',code:'O',shift:'night'},
    ],
  };
  // Exercise Home through the real invocation-time guard and real preview runtime.
  const runtime=productionModule('app/viewAs/viewAsRuntime.ts',{'../../functions/shared/viewAsConfig.json':{default:{ownerEmail:'owner@example.invalid'}}});
  runtime.setViewAsRuntimeState(viewAs?{active:true,mode:previewMode==='employee'?'employee':'role',role:'employee',employeeDocumentId:'doc-T1',employeeId:'T1',label:'Synthetic'}:null);
  const guarded=productionModule('app/viewAs/guardedFunctions.ts',{
    'firebase/functions':{httpsCallable:(_,name)=>{assert.equal(name,'traineeAttendanceApi');return async payload=>{calls.push(payload);return {data:expected};};}},
    './viewAsRuntime':runtime,
    '../showcase/executiveShowcaseRuntime':{isExecutiveShowcaseRuntimeActive:()=>false,assertExecutiveShowcaseProductionAllowed:()=>{}},
  });
  const globals={
    employeeId,homeRosterOrienteeMode:orientee,homeTodayShift:{shiftCode:'D1',rosterType:'cc'},
    homeTodaySnapshot:{rosterSlot:{date:'2026-11-03',shift:'DAY'}},isOrientee:orientee,
    user:{fullName:'Synthetic'},isDemoUser:()=>false,
    session:{viewAsKey:viewAs?'employee-preview-T1':'',isViewAsActive:viewAs},
    isViewAsEmployeePreview:runtime.isViewAsEmployeePreview,
    getViewAsRuntimeState:runtime.getViewAsRuntimeState,
    cloudFunctions:{},httpsCallable:guarded.httpsCallable,
    normalizeHomeRosterEmployeeId:value=>String(value||'').trim().toUpperCase(),
    homeRosterLinkRequestRef:{current:0},homeRosterLinkLoadRef:{current:null},
    HOME_LIFECYCLE_REFRESH_COOLDOWN_MS:15000,
    db:{},doc:(_,collection,id)=>({collection,id}),
    getDoc:async()=>{reads++;return{exists:()=>false,data:()=>({})};},
    resolveHomeRosterLink:()=>({displayShift:{isOrientee:orientee,date:'2026-11-03',shift:'DAY'},
      trainer:orientee?{status:'matched',name:'Old Trainer',code:'D1'}:null,
      orienteeEntry:null,trainees:[{employeeId:'OLD',name:'Original Trainee'}]}),
    setHomeRosterLink:value=>state.link=value,
    setHeroTrainees:value=>state.trainees=value,
    setLoadingHomeRosterLink:value=>state.loading=value,
    primeOrienteeScheduleTrainer:(_query,trainer)=>state.primed=trainer,
  };
  return {run:productionFunction(source,'loadHomeRosterLink',globals),calls,state,get reads(){return reads;}};
}

async function main(){
 await test('Actual requests use one employee-scoped newest-first limit12 query, display3 and count loaded12',async()=>{const h=requestHarness();await h.run();const q=h.queries.find(r=>r[0]==='firestore')[1];assert.equal(q[0].collection,'requests');assert.deepEqual(q[1].where,['employeeId','==','E1']);assert.deepEqual(q[2].orderBy,['createdAt','desc']);assert.equal(q[3].limit,12);assert.equal(h.state.recent.length,3);assert.deepEqual(JSON.parse(JSON.stringify(h.state.stats)),{total:12,approved:4,pending:4,rejected:4});assert.equal(h.cacheWrites.length,1);assert.equal(h.state.loading,false);});
 await test('Fresh employee-keyed cache performs zero Firestore queries; force refresh bypasses it',async()=>{const h=requestHarness({cache:JSON.stringify({cachedAt:Date.now(),recentRequests:[{id:'cached'}],requestStats:{total:1}})});await h.run();assert.equal(h.queries.filter(r=>r[0]==='firestore').length,0);assert.equal(h.state.recent[0].id,'cached');await h.run(true);assert.equal(h.queries.filter(r=>r[0]==='firestore').length,1);});
 await test('Orientee and missing employee cannot trigger private request reads; Demo remains isolated',async()=>{for(const options of [{orientee:true},{id:''}]){const h=requestHarness(options);await h.run();assert.equal(h.queries.length,0);}const h=requestHarness({demo:true});await h.run();assert.equal(h.queries.length,0);assert.equal(h.state.recent[0].id,'demo');});
 await test('Only verified Owner loads the actual auto-approval setting',async()=>{for(const [owner,status,allowed]of [[true,'verified',true],[false,'verified',false],[true,'stale_offline',false],[true,'blocked',false]]){let calls=0,value;const run=productionFunction(source,'loadOwnerAutoApprovalStatus',{isOwner:owner,session:{verificationStatus:status},getSwapAutoApprovalSettings:async()=>{calls++;return{enabled:false};},setOwnerAutoApproval:v=>value=v,setLoadingOwnerAutoApproval:()=>{},setOwnerAutoApprovalError:()=>{}});await run();assert.equal(calls,allowed?1:0);if(allowed)assert.equal(value.enabled,false);}});
 await test('Load Stats preserves trusted upload, exact slot and transfer context; Demo reads no Firestore',async()=>{for(const demo of [false,true]){let reads=0,result;const run=productionFunction(source,'loadLoadStatsContext',{user:{employeeId:'E1'},todayShift:{},nextShift:{},inferHomeLoadGroup:()=> 'cc',getHomeShiftInfo:()=>({date:'2026-10-16',shift:'NIGHT'}),isDemoUser:()=>demo,selectTrustedHomeRosterUploadId:()=> 'trusted-upload',loadBoundedHomeRosterUploadId:()=>assert.fail('Trusted upload must avoid another lookup'),getDoc:async ref=>{reads++;assert.equal(ref[1],'shiftStaffAdjustments');assert.equal(ref[2],'2026-10-16_NIGHT');return{exists:()=>true,data:()=>({synthetic:true})};},doc:(...args)=>args,db:{},resolveTransferredLoadGroupForUser:(_,data,upload)=>{assert.equal(upload,'trusted-upload');return'gc';},setLoadStatsContext:v=>result=v});await run();assert.equal(reads,demo?0:1);assert.equal(result.date,'2026-10-16');assert.equal(result.shift,'NIGHT');assert.equal(result.group,demo?'cc':'gc');assert.equal(result.isTransferred,!demo);}});
 await test('Orientee cannot load a Personnel Home file; authorized file comes through existing service',async()=>{for(const orientee of [true,false]){let calls=0,value,enabled;const run=productionFunction(source,'loadPersonnelFileCard',{isOrientee:orientee,employeeId:'E1',user:{employeeId:'E1'},loadPersonnelFileForUser:async()=>{calls++;return{settings:{enabled:false,employeeHomeCardEnabled:true},file:{synthetic:'personal'}};},setPersonnelFile:v=>value=v,setPersonnelFileCardEnabled:v=>enabled=v,setLoadingPersonnelFile:()=>{}});await run();assert.equal(calls,orientee?0:1);assert.equal(enabled,!orientee);assert.equal(value?.synthetic,orientee?undefined:'personal');}});
 await test('Education fallback summary is computed from actual returned sessions and preserves cursor availability',async()=>{let result,preview,options;const sessions=[{activityType:'mandatory',registrationMode:'self_booking'},{activityType:'optional',registrationMode:'manager_assign'}];const run=productionFunction(source,'loadEducationalActivitiesCount',{employeeId:'E1',user:{},loadAvailableEducationalSessions:async(_,o)=>{options=o;return{sessions,nextCursor:'next-page'};},setEducationalHomePreview:v=>preview=v,setEducationalSummary:v=>result=v,setLoadingEducationalActivities:()=>{}});await run(true);assert.equal(options.home,true);assert.equal(options.force,true);assert.equal(preview.length,2);assert.equal(result.visibleActivityCount,2);assert.equal(result.hasMoreAvailable,true);assert.equal(result.mandatoryActionCount,1);assert.equal(result.selfBookableCount,1);assert.equal(result.managedActivityCount,1);});
 await test('Actual focus/AppState refresh coalesces concurrent calls, respects15s cache and removes subscriptions',async()=>{let now=1000,focus,active,resolve,removed=0;const waiting=new Promise(r=>resolve=r),calls={requests:0,load:0,personnel:0,education:0,owner:0};const run=productionHookCallback(source,'useEffect','const refreshKey =',{employeeId:'E1',homeRosterOrienteeMode:false,showLoadStatsCard:true,loading:false,todayShift:{},nextShift:{},homeRefreshRef:{current:null},HOME_LIFECYCLE_REFRESH_COOLDOWN_MS:15000,isOrientee:false,isOwner:true,session:{verificationStatus:'verified'},showcase:false,showcaseFeatures:{},Date:{now:()=>now},navigation:{addListener:(_,fn)=>{focus=fn;return()=>removed++;}},AppState:{addEventListener:(_,fn)=>{active=fn;return{remove:()=>removed++};}},loadRecentRequests:async()=>{calls.requests++;await waiting;},loadLoadStatsContext:async()=>{calls.load++;},loadPersonnelFileCard:async()=>{calls.personnel++;},loadEducationalActivitiesCount:async()=>{calls.education++;},loadOwnerAutoApprovalStatus:async()=>{calls.owner++;}});const stop=run();focus();active('active');assert.equal(calls.requests,1);resolve();await tick();focus();assert.equal(calls.requests,1);now+=15001;focus();await tick();assert.equal(calls.requests,2);assert.equal(calls.owner,2);stop();assert.equal(removed,2);});
 await test('Actual roster-link loader reads exactly four coverage docs, single-flights and rejects stale completion',async()=>{let resolve,reads=0,published=0;const wait=new Promise(r=>resolve=r),generation={current:0},loadRef={current:null};const run=productionFunction(source,'loadHomeRosterLink',{employeeId:'E1',homeRosterOrienteeMode:false,homeTodayShift:{shiftCode:'D1',rosterType:'cc'},homeTodaySnapshot:{rosterSlot:{date:'2026-10-16',shift:'DAY'}},isOrientee:false,user:{fullName:'Synthetic'},isDemoUser:()=>false,session:{viewAsKey:'',isViewAsActive:false},homeRosterLinkRequestRef:generation,homeRosterLinkLoadRef:loadRef,HOME_LIFECYCLE_REFRESH_COOLDOWN_MS:15000,db:{},doc:(_,collection,id)=>({collection,id}),getDoc:async ref=>{reads++;await wait;return{id:ref.id,exists:()=>false,data:()=>({})};},resolveHomeRosterLink:()=>({displayShift:null,trainees:[]}),setHeroTrainees:()=>published++,setHomeRosterLink:()=>published++,setLoadingHomeRosterLink:()=>{}});const first=run(),second=run();assert.equal(first,second);assert.equal(reads,4);generation.current++;resolve();await first;assert.equal(published,0);});

  await test('Event-covered orientee uses verified attendance authority instead of obsolete roster preceptor',async()=>{
    const h=coverageHarness({orientee:true});await h.run();
    assert.equal(h.reads,4);assert.equal(h.calls.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])),{action:'home_coverage',dateKey:'2026-11-03'});
    assert.equal(h.state.link.trainer.name,'Replacement Trainer');
    assert.equal(h.state.link.trainer.status,'manual');
    assert.equal(h.state.primed.name,'Replacement Trainer');
    assert.equal(h.state.loading,false);
  });
  await test('Replacement trainer Home lists only own covered orientees in matching shift',async()=>{
    const h=coverageHarness();await h.run();
    assert.equal(h.calls.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.state.trainees)),[
      {employeeId:'T1',name:'Covered Trainee',code:'O'}]);
    assert.equal(h.state.link.trainees.length,1);
    assert.ok(!h.state.trainees.some(row=>row.employeeId==='OLD'||row.employeeId==='T2'));
  });
  await test('Employee View As sends scoped preview identity; unrelated View As cannot call attendance authority',async()=>{
    const h=coverageHarness({orientee:true,viewAs:true});await h.run();
    assert.equal(h.calls.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])),{
      action:'home_coverage',dateKey:'2026-11-03',
      viewAsPreview:{mode:'employee',employeeDocumentId:'doc-T1'},
    });
    const other=coverageHarness({viewAs:true,previewMode:'supervisor'});await other.run();
    assert.equal(other.calls.length,0);
  });
  await test('Invalid or cross-employee coverage cannot publish stale preceptor identities',async()=>{
    const cases=[
      {contractVersion:2,dateKey:'2026-11-03',trainee:null,trainees:[]},
      {contractVersion:1,dateKey:'2026-11-03',trainee:{traineeEmployeeId:'OTHER',shift:'DAY',trainer:{employeeId:'F1',name:'Wrong Trainer'}},trainees:[]},
    ];
    for(const response of cases){
      const h=coverageHarness({orientee:true,response});await h.run();
      assert.equal(h.calls.length,1);
      assert.equal(h.state.link.trainer.name,'');
      assert.equal(h.state.link.trainer.status,'not_found');
      assert.equal(h.state.loading,false);
    }
  });
  await test('Different canonical server shift cannot replace active trainer despite matching employee',async()=>{
    const h=coverageHarness({orientee:true,response:{
      contractVersion:1,dateKey:'2026-11-03',
      trainee:{traineeEmployeeId:'T1',shift:'night',eventCoverageApplied:true,
        trainer:{employeeId:'F1',name:'Wrong Shift Trainer',code:'N2'}},trainees:[],
    }});
    await h.run();
    assert.equal(h.calls.length,1);
    assert.equal(h.state.link.trainer.status,'not_found');
    assert.equal(h.state.link.trainer.name,'');
  });
 console.log(`Actual current Home contracts: ${passed}/${passed} PASS; IO boundaries stubbed, no device or Production certification`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
