'use strict';
const assert=require('node:assert/strict');
const {productionHookCallback}=require('./helpers/production-source-harness.cjs');
async function run(invalidate){
 let calls=0,reads=0,visible=[];const loadRequestRef={current:0};
 const g={loadRequestRef,date:'2026-12-18',requesterDate:'2026-12-17',demo:false,employeeId:'A',currentEmployeeId:'A',db:{},shiftKey:'day',shiftOptions:['day'],linkedPrimaryLeg:null,
 setLoadError:value=>assert.equal(value,false),setFromCache:()=>{},setCandidates:rows=>{visible=rows;},setLoading:()=>{},setStale:()=>{},cacheKey:()=>'',ROSTER_TYPES:['cc','gc','ambulatory','admin'],
 openScheduleReadForCurrentMode:async()=>{if(invalidate==='pin')loadRequestRef.current++;return {pin:{},readDocument:async()=>{reads++;if(invalidate===true)loadRequestRef.current++;return {exists:()=>false};}};},
 locallyRelevantCandidates:rows=>rows,validateAuthoritatively:async rows=>{calls++;return rows;},AsyncStorage:{setItem:async()=>{}},normalizeCandidate:x=>x,setEmployeeContext:()=>{}};
 const load=productionHookCallback('app/useSwapSuggestions.ts','useCallback','const requestId = ++loadRequestRef.current',g);await load();return {calls,reads,visible};
}
(async()=>{const normal=await run(false),cancelled=await run(true),earlyCancelled=await run('pin');assert.equal(earlyCancelled.reads,0);assert.equal(earlyCancelled.calls,0);assert.equal(normal.calls,1);assert.equal(cancelled.calls,0);assert.equal(normal.reads,12);assert.equal(cancelled.reads,12);assert.equal(cancelled.visible.length,0);console.log(JSON.stringify({status:'PASS',syntheticOnly:true,normal,cancelled,earlyCancelled,productionSavingsMeasured:false}));})().catch(e=>{console.error(e);process.exitCode=1;});
