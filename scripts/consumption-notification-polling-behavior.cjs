'use strict';
const a=require('node:assert/strict');const {productionHookCallback}=require('./helpers/production-source-harness.cjs');
let timer,clears=0,calls=0,interval;
const AppState={currentState:'active'};
const globals={notificationEmployeeId:'synthetic',notificationIdentity:{},isDemo:false,isViewAsActive:false,Platform:{OS:'android'},notificationAuthUid:'A',auth:{currentUser:{uid:'A'}},verificationStatus:'verified',canReadNotificationSession:()=>true,AppState,refresh:()=>{calls++;},setInterval:(fn,ms)=>{timer=fn;interval=ms;return 1;},clearInterval:id=>{a.equal(id,1);clears++;}};
const effect=()=>productionHookCallback('app/notifications/NotificationProvider.tsx','useEffect','const refreshActive',globals)();
let stop=effect();a.equal(calls,1);a.equal(interval,30000);timer();a.equal(calls,2);AppState.currentState='background';timer();a.equal(calls,2);AppState.currentState='active';stop();timer();a.equal(calls,2);a.equal(clears,1);
globals.isViewAsActive=true;a.equal(effect(),undefined);a.equal(calls,2);globals.isViewAsActive=false;globals.canReadNotificationSession=()=>false;a.equal(effect(),undefined);a.equal(calls,2);
console.log('PASS actual polling effect: initial refresh, 30s active-only polling, cleanup blocks late timers, View As and unauthorized session create no timer');
