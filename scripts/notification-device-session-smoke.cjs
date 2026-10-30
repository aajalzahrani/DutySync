'use strict';
const assert=require('node:assert/strict');
const {productionHookCallback}=require('./helpers/production-source-harness.cjs');
const file=process.env.DUTYSYNC_NOTIFICATION_PROVIDER_SOURCE||'app/notifications/NotificationProvider.tsx';
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
async function run(){
 let passed=0;
 for(const mode of ['same','switch','logout','view-as','unmount']){
  const gate=defer(),published=[],auth={currentUser:{uid:'one'}},identityKeyRef={current:'one|production'};
  const callback=productionHookCallback(file,'useCallback','setCurrentNotificationDeviceEnabled(currentUser',{
   isViewAsActive:false,currentUser:{id:'synthetic'},isDemo:false,verificationStatus:'verified',auth,identityKeyRef,identitySourceKey:'one|production',
   setCurrentNotificationDeviceEnabled:()=>gate.promise,setCurrentDeviceState:value=>published.push(value),
  });
  const pending=callback(false);
  if(mode==='switch'){auth.currentUser={uid:'two'};identityKeyRef.current='two|production';}
  if(mode==='logout'){auth.currentUser=null;identityKeyRef.current='';}
  if(mode==='view-as')identityKeyRef.current='two|view-as';
  if(mode==='unmount')identityKeyRef.current='';
  gate.resolve({enabled:false,account:'one'});await pending;
  assert.equal(published.length,mode==='same'?1:0,mode+': retired account/device result must not publish');passed++;
 }
 console.log(`Notification device state actual callback: ${passed}/${passed} PASS`);
}
run().catch(e=>{console.error(e);process.exitCode=1;});
