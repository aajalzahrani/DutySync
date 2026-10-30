'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function verifyProviderListenerLifecycle(source) {
  const file='app/notifications/NotificationProvider.tsx';
  source ||= fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
  const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),matches=[];
  function visit(node){
    if(ts.isCallExpression(node)&&node.expression.getText(tree)==='useEffect'
      &&node.arguments[0]?.getText(tree).includes("'canonical-listener-initial'"))matches.push(node.arguments[0]);
    ts.forEachChild(node,visit);
  }
  visit(tree);assert.equal(matches.length,1,'One actual production listener effect');
  const code=ts.transpileModule('export const run = '+matches[0].getText(tree),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  let next,failure,unsubscribed=0,published=0,refreshed=0;
  const subscriptions=[];
  const globals={exports:{},notificationEmployeeId:'SYNTHETIC',notificationIdentity:{},isDemo:false,Platform:{OS:'android'},
    historyModeRef:{current:''},identitySourceKey:'SYNTHETIC-KEY',identityKeyRef:{current:'SYNTHETIC-KEY'},
    startPerformancePhase:()=>({success:()=>{},failure:()=>{}}),buildCanonicalNotificationQuery:()=>({kind:'canonical'}),
    buildAuthenticatedNotificationQuery:(_db,uid)=>({kind:'authenticated',uid}),notificationAuthUid:'SYNTHETIC-UID',
    auth:{currentUser:{uid:'SYNTHETIC-UID'}},verificationStatus:'verified',
    canReadNotificationSession:require('./helpers/production-source-harness.cjs').productionModule('app/notifications/notificationCachePolicy.ts',{'./notificationQuery':require('./helpers/production-source-harness.cjs').productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':{}})}).canReadNotificationSession,
    isViewAsActive:false,db:{},pageLimit:50,
    onSnapshot:(query,onNext,onError)=>{next=onNext;failure=onError;subscriptions.push({query,next,failure});return()=>{unsubscribed++;};},
    canonicalRowsRef:{current:[]},canonicalReadyRef:{current:false},
    notificationMatchesIdentity:()=>true,normalizeNotification:(id,raw)=>({id,...raw}),publish:()=>{published++;},
    setError:()=>{},setLoading:()=>{},dataLoadErrorMessage:()=>'',console:{log:()=>{}},refresh:()=>{refreshed++;return Promise.resolve();},
  };
  vm.runInNewContext(code,globals,{filename:file});
  const cleanup=globals.exports.run();assert.equal(typeof cleanup,'function');
  assert.equal(subscriptions[0].query.kind,'authenticated','UID-only live query is used immediately, not after a denied OR query');
  next({docs:[{id:'one',data:()=>({})}],size:1});assert.equal(published,1);
  globals.identityKeyRef.current='OTHER';next({docs:[],size:0});assert.equal(published,1,'Prior identity ignored');
  globals.identityKeyRef.current='SYNTHETIC-KEY';cleanup();assert.equal(unsubscribed,1);
  next({docs:[],size:0});failure({code:'permission-denied'});
  assert.equal(published,1,'Late snapshot ignored after cleanup');assert.equal(refreshed,1,'No late refresh after cleanup');
  const recoveredCleanup=globals.exports.run();
  const rejected=subscriptions.at(-1);
  rejected.failure({code:'permission-denied'});
  assert.equal(unsubscribed,2,'Failed UID stream is released');
  assert.equal(rejected.query.uid,'SYNTHETIC-UID');
  assert.equal(subscriptions.length,2,'Permission failure cannot create parallel or retry-loop listeners');
  const recoveredPublishes=published;
  rejected.next({docs:[{id:'retired-stream',data:()=>({})}],size:1});
  rejected.failure({code:'permission-denied'});
  assert.equal(published,recoveredPublishes,'Retired stream cannot overwrite recovered stream');
  assert.equal(subscriptions.length,2,'Retired errors cannot create another stream');
  recoveredCleanup();assert.equal(unsubscribed,3);
  rejected.next({docs:[],size:0});assert.equal(published,recoveredPublishes);
  globals.historyModeRef.current='SYNTHETIC-KEY';
  const historyCleanup=globals.exports.run();
  assert.equal(subscriptions.at(-1).query.kind,'authenticated','Historical mode retains a live authenticated stream');
  historyCleanup();
  return {unsubscribed,published};
}
module.exports={verifyProviderListenerLifecycle};
if(require.main===module){verifyProviderListenerLifecycle();console.log('Actual NotificationProvider effect lifecycle PASS: subscribe, identity change, cleanup and late callbacks.');}
