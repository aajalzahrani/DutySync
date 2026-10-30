'use strict';
const assert=require('node:assert/strict');
const {productionModule}=require('./helpers/production-source-harness.cjs');
const policy=productionModule('app/appearance/premiumAppearancePolicy.ts',{});
const {createAppearancePreferenceCoordinator}=productionModule('app/appearance/appearancePreferenceCoordinator.ts',{'./premiumAppearancePolicy':policy});
const {createManpowerAsyncGuard}=productionModule('app/manpower/manpowerAsyncGuard.ts',{});
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
let count=0;
async function test(name,body){await body();count++;console.log('PASS '+name);}
async function main(){
  await test('Late appearance hydration cannot overwrite a newer choice',async()=>{
    const read=deferred(),seen=[];const c=createAppearancePreferenceCoordinator({read:()=>read.promise,write:async()=>{},publish:x=>seen.push(x)});
    const hydration=c.activate();await Promise.resolve();await c.setMode('dark');read.resolve('light');await hydration;
    assert.deepEqual(seen,['dark']);
  });
  await test('Preference writes serialize and only newest intent publishes',async()=>{
    const first=deferred(),writes=[],seen=[];
    const c=createAppearancePreferenceCoordinator({read:async()=>null,write:async m=>{writes.push(m);if(m==='dark')await first.promise;},publish:m=>seen.push(m)});
    await c.activate();seen.length=0;
    const a=c.setMode('dark'),b=c.setMode('system');await Promise.resolve();await Promise.resolve();
    assert.deepEqual(writes,['dark']);first.resolve();await Promise.all([a,b]);assert.deepEqual(writes,['dark','system']);assert.deepEqual(seen,['system']);
  });
  await test('A failed preference write is recoverable without false publication',async()=>{
    const seen=[];let fail=true;
    const c=createAppearancePreferenceCoordinator({read:async()=>null,write:async()=>{if(fail)throw Error('offline');},publish:m=>seen.push(m)});
    await c.activate();seen.length=0;await assert.rejects(c.setMode('dark'));assert.deepEqual(seen,[]);fail=false;await c.setMode('system');assert.deepEqual(seen,['system']);
  });
  await test('Unmounted preference completion cannot publish',async()=>{
    const write=deferred(),seen=[];const c=createAppearancePreferenceCoordinator({read:async()=>null,write:()=>write.promise,publish:m=>seen.push(m)});
    await c.activate();seen.length=0;const request=c.setMode('dark');c.deactivate();write.resolve();await request;assert.deepEqual(seen,[]);
  });
  await test('One hundred rapid UI submits acquire one operation only',()=>{
    const guard=createManpowerAsyncGuard();const tokens=Array.from({length:100},()=>guard.begin()).filter(Boolean);assert.equal(tokens.length,1);assert.equal(guard.finish(tokens[0]),true);assert.ok(guard.begin());
  });
  await test('Old response cannot close or release a newer selection',()=>{
    const guard=createManpowerAsyncGuard(),old=guard.begin();guard.invalidate();const next=guard.begin();assert.equal(guard.isCurrent(old),false);assert.equal(guard.finish(old),false);assert.equal(guard.isCurrent(next),true);
  });
  await test('Unmount invalidates response and failed operations can retry',()=>{
    const guard=createManpowerAsyncGuard(),token=guard.begin();guard.invalidate();assert.equal(guard.finish(token),false);const retry=guard.begin();assert.ok(retry);assert.equal(guard.finish(retry),true);
  });
  await test('Manual appearance choice is opt-in and Light default',()=>{
    assert.equal(policy.PREMIUM_APPEARANCE_ENABLED,true);assert.equal(policy.normalizePremiumAppearance(null),'light');assert.equal(policy.resolvePremiumAppearance('system','dark'),'dark');
  });
  console.log(`Premium async production behavior: ${count}/${count} PASS`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
