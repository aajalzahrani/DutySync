const assert=require('node:assert/strict');
const {productionHookCallback}=require('./helpers/production-source-harness.cjs');
function signal(swapId){return {exists:()=>true,data:()=>({swapId,updatedAtIso:'2026-12-17'})};}
let handler,stops=0,loads=0,clears=0;
const loadRequestRef={current:7};
const common={demo:false,db:{},subscribeScheduleSignals:(_db,fn)=>{handler=fn;return ()=>stops++;},scheduleChangeSignalInitializedRef:{current:false},lastScheduleChangeSignalRef:{current:''}};
const dashboard=productionHookCallback('app/OperationsDashboardScreen.tsx','useEffect','subscribeScheduleSignals',{...common,dashboardFocusActiveRef:{current:true},AppState:{currentState:'active'},loadDashboard:()=>loads++,scheduleChangePendingRef:{current:false}});
let stop=dashboard(); handler(signal('initial'));assert.equal(loads,0);handler(signal('changed'));assert.equal(loads,1);handler(signal('changed'));assert.equal(loads,1);stop();assert.equal(stops,1);
common.scheduleChangeSignalInitializedRef={current:false};common.lastScheduleChangeSignalRef={current:''};
const swap=productionHookCallback('app/useSwapSuggestions.ts','useEffect','subscribeScheduleSignals',{...common,loadRequestRef,setLoading:value=>assert.equal(value,false),setCandidates:rows=>{assert.equal(rows.length,0);clears++;},setFromCache:value=>assert.equal(value,false),setStale:value=>assert.equal(value,true)});
stop=swap();handler(signal('initial'));assert.equal(clears,0);handler(signal('changed'));assert.equal(clears,1);assert.equal(loadRequestRef.current,8);handler(signal('changed'));assert.equal(clears,1);stop();assert.equal(stops,2);
console.log('PASS production dashboard and Smart Swap callbacks: initial snapshot, mutation, deduplication, fail-closed clearing, cleanup; no Firebase calls');
