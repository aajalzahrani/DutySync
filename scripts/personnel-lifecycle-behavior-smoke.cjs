'use strict';
const assert=require('node:assert/strict');
const {productionHookCallback}=require('./helpers/production-source-harness.cjs');
const file=process.env.DUTYSYNC_PERSONNEL_LIFECYCLE_SOURCE||'app/PersonnelFileScreen.tsx';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
function harness(shared={current:false},id='A',request=deferred()){
  const state={enabled:null,record:null,loading:false,failed:false},writes=[],listeners={};let calls=0;
  const setter=key=>value=>{state[key]=value;writes.push([key,value]);};
  const run=productionHookCallback(file,'useEffect','async function load()',{user:{employeeId:id},fileLoadInFlightRef:shared,
    navigation:{addListener:(event,fn)=>{listeners[event]=fn;return()=>{delete listeners[event];};}},
    loadPersonnelFileForUser:async()=>{calls++;return request.promise;},
    setLoading:setter('loading'),setRecord:setter('record'),setEnabled:setter('enabled'),setFileLoadFailed:setter('failed'),
  });
  return{run,request,state,writes,listeners,calls:()=>calls};
}
let n=0;async function test(name,body){if(process.env.DUTYSYNC_PERSONNEL_LIFECYCLE_CASE&&!name.includes(process.env.DUTYSYNC_PERSONNEL_LIFECYCLE_CASE))return;await body();console.log('PASS '+name);n++;}
async function main(){
 await test('Actual Personnel lifecycle coalesces initial/focus reads while in flight',async()=>{const h=harness();const stop=h.run();await h.listeners.focus();assert.equal(h.calls(),1);h.request.resolve({settings:{enabled:true},file:{synthetic:'A'}});await tick();assert.equal(h.state.record.synthetic,'A');assert.equal(h.state.enabled,true);assert.equal(h.state.loading,false);stop();});
 await test('Unmounted completion cannot publish data or loading state',async()=>{const h=harness();const stop=h.run();stop();const before=h.writes.length;h.request.resolve({settings:{enabled:true},file:{synthetic:'A'}});await tick();assert.equal(h.writes.length,before);});
 await test('New identity is not blocked by the old identity in-flight lock',async()=>{const shared={current:false},a=harness(shared,'A'),b=harness(shared,'B');const stopA=a.run();stopA();const stopB=b.run();assert.equal(b.calls(),1);b.request.resolve({settings:{enabled:true},file:{synthetic:'B'}});a.request.resolve({settings:{enabled:true},file:{synthetic:'A'}});await tick();assert.equal(b.state.record.synthetic,'B');assert.equal(a.state.record,null);stopB();});
 await test('Read rejection is handled, neutral and retryable rather than unhandled or falsely healthy',async()=>{const errors=[],listener=e=>errors.push(e);process.on('unhandledRejection',listener);const h=harness();const stop=h.run();try{h.request.reject(Error('SYNTHETIC private backend failure'));await tick();await tick();assert.equal(errors.length,0);assert.equal(h.state.failed,true);assert.equal(h.state.record,null);assert.equal(h.state.loading,false);}finally{stop();process.removeListener('unhandledRejection',listener);}});
 await test('Focus after a failed read retries and clears the unavailable state',async()=>{let call=0,focus;const state={};const run=productionHookCallback(file,'useEffect','async function load()',{user:{employeeId:'A'},fileLoadInFlightRef:{current:false},navigation:{addListener:(_,fn)=>{focus=fn;return()=>{};}},loadPersonnelFileForUser:async()=>{if(++call===1)throw Error('synthetic');return{settings:{enabled:true},file:{synthetic:'recovered'}};},setLoading:v=>state.loading=v,setRecord:v=>state.record=v,setEnabled:v=>state.enabled=v,setFileLoadFailed:v=>state.failed=v});const stop=run();await tick();await focus();assert.equal(call,2);assert.equal(state.failed,false);assert.equal(state.record.synthetic,'recovered');stop();});
 await test('View As cannot start a Personnel control access read',async()=>{let calls=0,value='old';const run=productionHookCallback(file,'useEffect','async function loadControlAccess()',{session:{isViewAsActive:true},navigation:{addListener:()=>()=>{}},loadPersonnelControlAccess:async()=>{calls++;return{allowed:true};},setControlAccess:v=>value=v,controlAccessLoadInFlightRef:{current:false}});const stop=run();await tick();assert.equal(calls,0);assert.equal(value,null);stop();});
 await test('Control role read follows the new identity without accepting old pending authorization',async()=>{const a=deferred(),b=deferred(),shared={current:false};let callsA=0,callsB=0,resultA=null,resultB=null;function run(request,which){return productionHookCallback(file,'useEffect','async function loadControlAccess()',{session:{isViewAsActive:false},navigation:{addListener:()=>()=>{}},loadPersonnelControlAccess:async()=>{which==='A'?callsA++:callsB++;return request.promise;},setControlAccess:v=>{if(which==='A')resultA=v;else resultB=v;},controlAccessLoadInFlightRef:shared})();}const stopA=run(a,'A');stopA();const stopB=run(b,'B');assert.equal(callsA,1);assert.equal(callsB,1);a.resolve({allowed:true,synthetic:'A'});b.resolve({allowed:true,synthetic:'B'});await tick();assert.equal(resultA,null);assert.equal(resultB.synthetic,'B');stopB();});
 await test('Denied control access never grants a Control Center entry',async()=>{let value='old';const run=productionHookCallback(file,'useEffect','async function loadControlAccess()',{session:{isViewAsActive:false},navigation:{addListener:()=>()=>{}},loadPersonnelControlAccess:async()=>{const error=Error('synthetic');error.code='permission-denied';throw error;},setControlAccess:v=>value=v,controlAccessLoadInFlightRef:{current:false}});const stop=run();await tick();assert.equal(value,null);stop();});
 console.log(`Actual Personnel lifecycle: ${n}/${n} PASS`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
