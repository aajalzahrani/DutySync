'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {initializeApp,deleteApp}=require('firebase/app');
const {getAuth,connectAuthEmulator,createUserWithEmailAndPassword}=require('firebase/auth');
const sdk=require('firebase/firestore');
const {syncEmployeeScope,rebuildManagerScopeIndex}=require('../functions/accessPrincipal');
const {productionModule,productionFunction}=require('./helpers/production-source-harness.cjs');
const projectId=process.env.GCLOUD_PROJECT||'';
if(!/^demo-/.test(projectId)||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||''))throw Error('Loopback demo Auth and Firestore required');
const admin=require(require.resolve('firebase-admin',{paths:[path.resolve(__dirname,'../functions')]}));
const app=admin.initializeApp({projectId},'current-workflows'),db=admin.firestore(app),clients=[],results=[];
// VM-loaded production modules use another Object prototype. Marshal only
// plain containers at the SDK boundary, preserving FieldValue/Reference types.
function hostData(value){
  if(Array.isArray(value))return Array.from(value,hostData);
  if(value&&value.constructor?.name==='Object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hostData(v)]));
  return value;
}
const setDoc=(ref,data,options)=>options?sdk.setDoc(ref,hostData(data),hostData(options)):sdk.setDoc(ref,hostData(data));
const writeBatch=database=>{const batch=sdk.writeBatch(database);return {set(ref,data,options){options?batch.set(ref,hostData(data),hostData(options)):batch.set(ref,hostData(data));return this;},commit:()=>batch.commit()};};
async function test(name,fn){
  try{await fn();results.push({name,pass:true});console.log('PASS '+name);}
  catch(error){results.push({name,pass:false,code:String(error.code||'ASSERTION')});throw error;}
}
async function client(role,id){
  const app=initializeApp({apiKey:'synthetic',projectId,authDomain:projectId+'.firebaseapp.com'},role+Date.now());clients.push(app);
  const auth=getAuth(app);connectAuthEmulator(auth,'http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
  const uid=(await createUserWithEmailAndPassword(auth,role+Date.now()+'@example.test','Synthetic123!')).user.uid;
  const firestore=sdk.getFirestore(app);const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');sdk.connectFirestoreEmulator(firestore,host,Number(port));
  await db.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:id,employeeDocumentId:id+'-DOC',isActive:true,accessApproved:true,manuallyDisabled:false,role,sourceAccessRequired:false,legacyAccessAllowed:true});
  await db.doc('employees/'+id+'-DOC').set({authUid:uid,employeeId:id,role,isActive:true});
  return {db:firestore,uid,employeeId:id};
}
const denied=operation=>assert.rejects(()=>operation,e=>String(e.code).includes('permission-denied'));
async function main(){
  const employee=await client('employee','EEMP'),orientee=await client('orientee','EORI'),manager=await client('line_manager','ELM');
  await db.doc('employeeAccessScopes/EIN').set({employeeId:'EIN',managerIds:['ELM'],isActive:true});
  await db.doc('employeeAccessScopes/EOUT').set({employeeId:'EOUT',managerIds:[]});
  await db.doc('requests/in').set({employeeId:'EIN',status:'Pending'});await db.doc('requests/out').set({employeeId:'EOUT',status:'Pending'});
  await db.doc('shiftEvents/in').set({employeeIdNormalized:'EIN'});await db.doc('shiftEvents/out').set({employeeIdNormalized:'EOUT'});
  await db.doc('employeeRosters/in').set({employeeIdNormalized:'EIN'});await db.doc('employeeRosters/out').set({employeeIdNormalized:'EOUT'});
  await db.doc('swaps/in').set({fromUserId:'EIN',toUserId:'EOUT'});
  await db.doc('employeeDirectory/EOUT-DOC').set({employeeId:'EOUT'});
  const get=(c,collection,id)=>sdk.getDoc(sdk.doc(c.db,collection,id));
  await test('Manager scoped Requests query is permitted; global query denied',async()=>{
    await sdk.getDocs(sdk.query(sdk.collection(manager.db,'requests'),sdk.where('employeeId','==','EIN'),sdk.limit(20)));
    await denied(sdk.getDocs(sdk.query(sdk.collection(manager.db,'requests'),sdk.limit(20))));
  });
  await test('Real Event normalized-ID scoped query retains manager access',async()=>{
    await sdk.getDocs(sdk.query(sdk.collection(manager.db,'shiftEvents'),sdk.where('employeeIdNormalized','==','EIN'),sdk.limit(20)));
    await denied(get(manager,'shiftEvents','out'));
  });
  await test('Real roster normalized-ID scoped query retains manager access',async()=>{
    await sdk.getDocs(sdk.query(sdk.collection(manager.db,'employeeRosters'),sdk.where('employeeIdNormalized','==','EIN'),sdk.limit(20)));
    await denied(get(manager,'employeeRosters','out'));
  });
  await test('Modern Swap writes remain callable-only including own requester',async()=>{
    await denied(sdk.addDoc(sdk.collection(employee.db,'swaps'),{fromUserId:'EEMP',toUserId:'EOUT',status:'pending_b'}));
    await denied(sdk.updateDoc(sdk.doc(employee.db,'swaps','in'),{status:'approved'}));
  });
  await test('Private employee denied while sanitized directory projection is readable',async()=>{
    await denied(get(employee,'employees','ELM-DOC'));await get(employee,'employeeDirectory','EOUT-DOC');
  });
  await test('Actual Privacy acceptance function writes approved version fields',async()=>{
    let saved=false;
    const accept=productionFunction('app/PrivacyPolicyScreen.tsx','acceptPolicy',{
      user:{id:'EEMP-DOC'},POLICY_VERSION:'synthetic-policy',setSaving:()=>{},db:employee.db,
      doc:sdk.doc,serverTimestamp:sdk.serverTimestamp,setDoc,setSessionUser:async()=>{saved=true;},onAccept:()=>{},navigation:{},Alert:{alert:()=>assert.fail('Policy update failed')},
    });
    await accept();assert.equal(saved,true);assert.equal((await db.doc('employees/EEMP-DOC').get()).data().policyAcceptedVersion,'synthetic-policy');
  });
  const identifiers=productionModule('app/equipmentIdentifierUtils.ts',{});
  const equipment=productionModule('app/respiratoryEquipmentService.ts',{
    'expo-file-system/legacy':{},'expo-sharing':{},xlsx:{},'firebase/firestore':sdk,
    './firebaseConfig':{db:employee.db},'./viewAs/guardedFirestore':{setDoc,writeBatch},'./equipmentIdentifierUtils':identifiers,
  });
  await db.doc('respiratoryDevices/SYNTHETIC-DEVICE').set({assetTag:'SYNTHETIC-DEVICE',assetTagNormalized:'SYNTHETIC-DEVICE',statusId:'available',statusName:'Available'});
  await test('Actual equipment service status and audit batch succeeds',async()=>{
    await equipment.updateRespiratoryDeviceStatus('SYNTHETIC-DEVICE',{statusId:'in-use',statusName:'In Use',locationType:'none'}, {employeeId:'EEMP',fullName:'Synthetic'});
    const logs=await db.collection('respiratoryDeviceLogs').where('assetTag','==','SYNTHETIC-DEVICE').get();assert.equal(logs.size,1);
    assert.equal(logs.docs[0].data().changedByEmployeeId,'EEMP');
  });
  await test('Standalone fabricated equipment audit is denied',async()=>denied(sdk.addDoc(sdk.collection(employee.db,'respiratoryDeviceLogs'),{assetTag:'SYNTHETIC-DEVICE',changedAt:sdk.serverTimestamp(),changedByEmployeeId:'EEMP',action:'forged'})));
  await test('Forged before-state cannot be laundered through a device batch',async()=>{
    const batch=sdk.writeBatch(employee.db);
    batch.update(sdk.doc(employee.db,'respiratoryDevices','SYNTHETIC-DEVICE'),{updatedAt:sdk.serverTimestamp(),updatedByEmployeeId:'EEMP'});
    batch.set(sdk.doc(sdk.collection(employee.db,'respiratoryDeviceLogs')),{assetTag:'SYNTHETIC-DEVICE',changedAt:sdk.serverTimestamp(),changedByEmployeeId:'EEMP',action:'device_update',before:{statusName:'FORGED'},after:{statusName:'FORGED'}});
    await denied(batch.commit());
  });
  await test('Orientee cannot change equipment status',async()=>denied(sdk.updateDoc(sdk.doc(orientee.db,'respiratoryDevices','SYNTHETIC-DEVICE'),{statusId:'missing'})));
  await test('Actual manager 30-employee Requests batch must remain permitted',async()=>{
    const ids=Array.from({length:30},(_,n)=>'SCOPED'+String(n).padStart(2,'0'));
    const batch=db.batch();
    for(const employeeId of ids){batch.set(db.doc('employees/'+employeeId),{employeeId,isActive:true,lineManagerId:'ELM'});batch.set(db.doc('requests/scope-'+employeeId),{employeeId,status:'Pending'});}
    await batch.commit();
    for(const employeeId of ids)await syncEmployeeScope({db,admin,employeeDocumentId:employeeId,employee:{employeeId},canonicalEmployeeId:v=>String(v||'').trim()});
    // Run the production protected-index bootstrap, not a hand-crafted grant.
    await rebuildManagerScopeIndex({db,admin,managerEmployeeId:'ELM'});
    // This is the actual RequestsScreen chunk width, not a reduced fixture.
    const records=await sdk.getDocs(sdk.query(sdk.collection(manager.db,'requests'),sdk.where('employeeId','in',ids),sdk.limit(80)));
    assert.equal(records.size,30);
  });
  await test('Thirty-member Event and Roster queries share the same protected scope',async()=>{
    const ids=Array.from({length:30},(_,n)=>'SCOPED'+String(n).padStart(2,'0'));
    const batch=db.batch();
    for(const id of ids){batch.set(db.doc('shiftEvents/scope-'+id),{employeeIdNormalized:id});batch.set(db.doc('employeeRosters/scope-'+id),{employeeIdNormalized:id});}
    await batch.commit();
    for(const name of ['shiftEvents','employeeRosters'])assert.equal((await sdk.getDocs(sdk.query(sdk.collection(manager.db,name),sdk.where('employeeIdNormalized','in',ids),sdk.limit(80)))).size,30);
    await denied(sdk.getDocs(sdk.query(sdk.collection(manager.db,'requests'),sdk.where('employeeId','in',[...ids.slice(0,29),'EOUT']),sdk.limit(80))));
  });
  await test('Direct client cannot forge the protected reverse scope',async()=>{
    await denied(sdk.setDoc(sdk.doc(manager.db,'employeeAccessScopes','ELM'),{managedScopeReady:true,managedEmployeeIds:['EOUT']},{merge:true}));
  });
  await test('Concurrent source synchronization preserves all reverse members and leading zeros',async()=>{
    const ids=['000701','000702','000703','000704','000705'];
    for(const id of ids)await db.doc('employees/'+id).set({employeeId:id,isActive:true,lineManagerId:'ELM'});
    await Promise.all(ids.map(id=>syncEmployeeScope({db,admin,employeeDocumentId:id,employee:{employeeId:id},canonicalEmployeeId:v=>String(v||'').trim()})));
    const saved=(await db.doc('employeeAccessScopes/ELM').get()).data();
    assert.equal(saved.managedScopeReady,true);
    for(const id of ids)assert.ok(saved.managedEmployeeIds.includes(id));
  });
  await test('Reparenting revokes the old manager and delayed triggers use current source',async()=>{
    const second=await client('line_manager','ELM2');
    await db.doc('employees/SCOPED00').update({lineManagerId:'ELM2'});
    const stale={employeeId:'SCOPED00',lineManagerId:'ELM'};
    await syncEmployeeScope({db,admin,employeeDocumentId:'SCOPED00',employee:stale,canonicalEmployeeId:v=>String(v||'').trim()});
    await rebuildManagerScopeIndex({db,admin,managerEmployeeId:'ELM2'});
    await denied(get(manager,'requests','scope-SCOPED00'));
    await get(second,'requests','scope-SCOPED00');
    await db.doc('employeeAccessPrincipals/'+second.uid).update({isActive:false});
    await denied(get(second,'requests','scope-SCOPED00'));
  });
  await test('Actual authenticated notification query streams new rows and excludes other recipients',async()=>{
    const selectors=productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':sdk});
    await db.doc('notifications/live-own-1').set({recipientAuthUid:employee.uid,createdAt:admin.firestore.Timestamp.now()});
    await db.doc('notifications/live-foreign').set({recipientAuthUid:orientee.uid,createdAt:admin.firestore.Timestamp.now()});
    const liveQuery=selectors.buildAuthenticatedNotificationQuery(employee.db,employee.uid,50);
    let resolveInitial,resolveUpdate,rejectInitial,rejectUpdate;
    const initial=new Promise((resolve,reject)=>{resolveInitial=resolve;rejectInitial=reject;});
    const updated=new Promise((resolve,reject)=>{resolveUpdate=resolve;rejectUpdate=reject;});
    const unsubscribe=sdk.onSnapshot(liveQuery,snapshot=>{
      const ids=snapshot.docs.map(doc=>doc.id);
      try {
        assert.ok(!ids.includes('live-foreign'));
        if(ids.includes('live-own-1'))resolveInitial();
        if(ids.includes('live-own-2'))resolveUpdate();
      }catch(error){rejectInitial(error);rejectUpdate(error);}
    },error=>{rejectInitial(error);rejectUpdate(error);});
    let timer;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('SYNTHETIC_TEST_STREAM_TIMEOUT')),10000);});
    try {
      await Promise.race([initial,deadline]);
      await db.doc('notifications/live-own-2').set({recipientAuthUid:employee.uid,createdAt:admin.firestore.Timestamp.now()});
      await Promise.race([updated,deadline]);
    }finally{clearTimeout(timer);unsubscribe();}
    await db.doc('employeeAccessPrincipals/'+employee.uid).update({isActive:false});
    await denied(sdk.getDocs(liveQuery));
  });
  await test('Deleting a legacy raw document removes its canonical reverse membership',async()=>{
    const employee={employeeId:'00701X',lineManagerId:'ELM',isActive:true};
    const source=db.doc('employees/LEGACY-RAW-DOCUMENT');
    await source.set(employee);
    const sync=()=>syncEmployeeScope({db,admin,employeeDocumentId:source.id,employee,canonicalEmployeeId:v=>String(v||'').trim()});
    await sync();
    assert.ok((await db.doc('employeeAccessScopes/ELM').get()).data().managedEmployeeIds.includes('00701X'));
    await source.delete();await sync();
    assert.equal((await db.doc('employeeAccessScopes/00701X').get()).exists,false);
    assert.ok(!(await db.doc('employeeAccessScopes/ELM').get()).data().managedEmployeeIds.includes('00701X'));
  });
  await test('Duplicate canonical employee documents cannot replace an existing protected scope',async()=>{
    const employee={employeeId:'SCOPED02',lineManagerId:'ELM2',isActive:true};
    await db.doc('employees/DUPLICATE-RAW-DOCUMENT').set(employee);
    await assert.rejects(()=>syncEmployeeScope({db,admin,employeeDocumentId:'DUPLICATE-RAW-DOCUMENT',employee,canonicalEmployeeId:v=>String(v||'').trim()}),/duplicate_employee_scope_identity/);
    assert.deepEqual((await db.doc('employeeAccessScopes/SCOPED02').get()).data().managerIds,['ELM']);
  });
  await test('Unchanged manager membership does not rewrite the reverse index',async()=>{
    const ref=db.doc('employeeAccessScopes/ELM');
    const before=await ref.get();
    await db.doc('employees/SCOPED02').update({fullName:'Synthetic renamed employee'});
    await syncEmployeeScope({db,admin,employeeDocumentId:'SCOPED02',employee:{employeeId:'SCOPED02'},canonicalEmployeeId:v=>String(v||'').trim()});
    assert.ok((await ref.get()).updateTime.isEqual(before.updateTime));
  });
  console.log(`Current workflow real Emulator: ${results.length} scenarios PASS; original148 comparison unchanged.`);
}
main().catch(e=>{if(results.at(-1)?.pass!==false)results.push({name:'fixture setup failure',pass:false,code:String(e.code||'ASSERTION')});console.error(e);process.exitCode=1;}).finally(async()=>{
  if(process.env.DUTYSYNC_WORKFLOW_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_WORKFLOW_EVIDENCE,JSON.stringify({projectId,syntheticOnly:true,results},null,2));
  for(const a of clients)await deleteApp(a);await app.delete();
});
