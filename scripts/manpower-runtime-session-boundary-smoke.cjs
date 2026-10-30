'use strict';
const assert=require('node:assert/strict');
const {productionModule}=require('./helpers/production-source-harness.cjs');
function harness(throwFirst=false){
 let session={authUid:'A',verificationStatus:'verified',isViewAsActive:false,isShowcaseActive:false},cursor=0,state=[],effects=[],queue=[],calls=[];
 const auth={currentUser:{uid:'A'}};
 const react={useState(initial){const i=cursor++;if(!(i in state))state[i]=typeof initial==='function'?initial():initial;return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];},useEffect(fn,deps){const i=cursor++,old=effects[i];if(!old||deps.some((d,j)=>d!==old.deps[j]))queue.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 let attempts=0;
 const runtime=productionModule('app/manpower/manpowerRuntimeRelease.ts',{react,'../firebaseConfig':{cloudFunctions:{},auth},'../viewAs/guardedFunctions':{httpsCallable:()=>()=>{if(throwFirst&&attempts++===0)throw Error('Synchronous guard unavailable');return new Promise(resolve=>calls.push(resolve));}},'../session/AppSessionContext':{useAppSession:()=>session}});
 return {runtime,render(){cursor=0;return runtime.useManpowerRuntimeRelease();},flush(){const next=queue;queue=[];next.forEach(f=>f());},switch(uid){auth.currentUser=uid?{uid}:null;session={...session,authUid:uid};},reply(i,enabled=true){calls[i]({data:{ok:true,configurationAvailable:enabled,operational:enabled}});},get calls(){return calls.length;}};
}
const tick=()=>new Promise(r=>setImmediate(r));
async function main(){
 let passed=0,failed=0;
 async function scenario(name,fn){try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.message);}}
 await scenario('Account switch hides previous capability before effects',async()=>{
 const h=harness();h.render();h.flush();await tick();h.reply(0);await tick();assert.equal(h.render().operational,true);h.flush();
 h.switch('B');assert.equal(h.render().operational,false,'Account switch must hide previous session capability BEFORE effects run');h.flush();await tick();h.reply(1,false);await tick();assert.equal(h.render().operational,false);h.flush();
 });
 await scenario('Invalidation isolates older response from newer request and cache',async()=>{
 const x=harness();const old=x.runtime.fetchManpowerRelease('A');await tick();x.runtime.invalidateManpowerReleaseCache();const fresh=x.runtime.fetchManpowerRelease('A');await tick();assert.equal(x.calls,2);x.reply(0);await old;const coalesced=x.runtime.fetchManpowerRelease('A');assert.equal(x.calls,2,'Invalidated response must not repopulate cache or clear newer in-flight request');x.reply(1,false);await fresh;assert.equal((await coalesced).operational,false,'Coalesced result must come from the new request, not invalidated cache');assert.equal((await x.runtime.fetchManpowerRelease('A')).operational,false);
 });
 await scenario('Changed auth session discards in-flight capability',async()=>{
 const y=harness();const pending=y.runtime.fetchManpowerRelease('A');await tick();y.switch('B');y.reply(0);assert.equal((await pending).operational,false,'Changed auth session must not publish old response');
 });
 await scenario('Synchronous guard failure cannot pin a resolved in-flight handle',async()=>{
 const z=harness(true);assert.equal((await z.runtime.fetchManpowerRelease('A')).operational,false);const retry=z.runtime.fetchManpowerRelease('A');await tick();assert.equal(z.calls,1,'A failed synchronous call must be retried instead of reusing a completed handle');z.reply(0);assert.equal((await retry).operational,true);
 });
 console.log(`Manpower runtime session boundaries: ${passed}/4 ${failed?'FAIL':'PASS'}; no network or feature activation`);if(failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
