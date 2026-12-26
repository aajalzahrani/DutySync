'use strict';
/** Isolated Firestore-transaction behavioral tests. Not a Firebase Emulator PASS. */
const assert=require('node:assert/strict');
const Module=require('module');
const path=require('path');
process.env.DUTYSYNC_MANPOWER_RELEASE='enabled';
const root=path.resolve(__dirname,'..');
const originalLoad=Module._load;
let authority;
const FieldValue={serverTimestamp:()=>({__timestamp:true}),increment:x=>({__increment:x})};
Module._load=function(request,parent,isMain){
  if (request==='firebase-admin/firestore') return {FieldValue};
  if (request==='./manpowerOperationalDispatcher' && /manpower(DirectEntry|OperationalResponse)\.js$/.test(parent?.filename||'')){
    return {loadDispatchAuthority:async()=>authority};
  }
  if (request==='./employeeDirectoryRead' && /manpower(DirectEntry|OperationalResponse)\.js$/.test(parent?.filename||'')){
    return {principalHasCurrentAccess:(doc,uid)=>doc?.isActive===true && doc?.uid===uid};
  }
  return originalLoad.apply(this,arguments);
};
let direct,cycle,policy,imported,response;
try{
  direct=require('../functions/manpowerDirectEntry');
  response=require('../functions/manpowerOperationalResponse');
  cycle=require('../functions/shared/domain/manpowerOperationalCycle');
  policy=require('../functions/shared/domain/manpowerNeededPolicy');
  imported=require('../functions/shared/domain/manpowerImportedWorkweek');
}finally{Module._load=originalLoad;}
const TODAY='2026-11-02';
const NOW=new Date('2026-11-02T10:31:00Z');
const LATE=new Date('2026-11-02T12:59:00Z');
const BEFORE=new Date('2026-11-02T09:59:59Z');
const AFTER=new Date('2026-11-02T13:00:00Z');
const rec=(kind,uid,id)=>({kind,authUid:uid,employeeId:id,employeeIdExact:id,
  employeeDocumentId:'doc-'+uid,configRevision:7});
const recipients={critical_care:rec('chairperson','cc-uid','700'),
  general_care:rec('acting','gc-uid','800'),ambulatory:rec('chairperson','er-uid','900')};
function proofWith(recipientsValue=recipients,day=TODAY){
  const calendar=imported.fromImportedRosterSchedule(day);
  const now=new Date(`${day}T13:30:00+03:00`);
  return {plan:cycle.plan1300({now,calendar}),calendar,recipients:recipientsValue};
}
authority=proofWith();
const ctx=uid=>({auth:{uid,token:{firebase:{}}}});
const target=(service,shift='NIGHT',date=TODAY)=>policy.createTarget({service,shift,dateKey:date});
class MemoryDB{
  constructor(){this.rows=new Map();this.writes=[];this.reads=[];this.transactions=0;}
  put(coll,id,data){this.rows.set(coll+'/'+id,data);}
  collection(coll){const db=this;return {doc(id){
    const key=coll+'/'+id;
    return {key,async get(){db.reads.push(key);return {exists:db.rows.has(key),data:()=>db.rows.get(key)};}};
  }};}
  async runTransaction(fn){
    this.transactions++;
    const updates=[];let startedWrite=false;
    const tx={
      async get(ref){if(startedWrite)throw Error('reads after writes');return ref.get();},
      create(ref,data){startedWrite=true; if(this.rows?.has(ref.key))throw Error('create collision');updates.push(['create',ref.key,data]);},
      update(ref,data){startedWrite=true;updates.push(['update',ref.key,data]);},
      set(ref,data,opts){startedWrite=true;updates.push(['set',ref.key,data,opts]);},
    };
    const result=await fn(tx);
    for(const [mode,key,data] of updates){
      const old=this.rows.get(key)||{};
      const next=mode==='update'||(mode==='set'&&updates.find(x=>x[1]===key)?.[3]?.merge)
        ? {...old,...data}:data;
      this.rows.set(key,next);this.writes.push([mode,key,next]);
    }
    return result;
  }
}
// Simulate firestore's tx document references without trusting client-supplied IDs.
const oldCollection=MemoryDB.prototype.collection;
MemoryDB.prototype.collection=function(name){const db=this; const collection=oldCollection.call(this,name);
  return {doc(id){const ref=collection.doc(id);return {...ref,async get(){return ref.get();}};}};};
let total=0;
async function check(label,fn){await fn();++total;console.log('PASS',label);}
async function rejects(label,fn,code){await check(label,async()=>await assert.rejects(fn,e=>e.code===code,label+': '+code));}
function freshDb(uid='cc-uid') {const db=new MemoryDB();db.put('employeeAccessPrincipals',uid,{uid,isActive:true});return db;}
function requestFor(targetId,recipient,requestDate=TODAY){
  const t=target('critical_care','NIGHT');
  return {schemaVersion:1,serverAuthorized:true,verifiedRecipient:true,state:'issued',
    targetId,service:t.service,dateKey:t.dateKey,shift:t.shift,requestDate,
    department:'critical_care',deliverySlot:{dateKey:requestDate,shift:'DAY'},
    recipientAuthUid:recipient.authUid,recipientKind:recipient.kind,
    recipientEmployeeId:recipient.employeeId,recipientEmployeeDocumentId:recipient.employeeDocumentId,
    configRevision:recipient.configRevision,issuedAtMillis:Date.parse(`${requestDate}T13:15:00+03:00`),
    deadlineAtMillis:Date.parse(`${requestDate}T16:00:00+03:00`),response:null};
}
(async()=>{
  await check('canonical Riyadh 13-16 window',()=>{assert.equal(policy.getRiyadhClock(NOW).hour,13);assert.equal(policy.getRiyadhClock(AFTER).hour,16);});
  await check('Confirmation Sent booking grants exactly scoped Acting Chair',()=>{
    const assignment={origin:'vacation_booking',headEmployeeId:'1001',actingEmployeeId:'2001',
      startDate:TODAY,endDate:TODAY,bookingStatus:'Confirmation Sent'};
    assert.equal(policy.selectActingForTarget({targetDate:TODAY,headEmployeeId:'1001',
      assignments:[assignment]}).employeeId,'2001');
    assert.equal(policy.selectActingForTarget({targetDate:'2026-11-03',headEmployeeId:'1001',
      assignments:[assignment]}).state,'head');
    assert.equal(policy.selectActingForTarget({targetDate:TODAY,headEmployeeId:'1001',
      assignments:[{...assignment,bookingStatus:'Cancelled'}]}).state,'head');
  });
  await check('conflicting Acting bookings fail closed, not broader authority',()=>{
    const row={origin:'vacation_booking',headEmployeeId:'1001',actingEmployeeId:'2001',
      startDate:TODAY,endDate:TODAY,bookingStatus:'Confirmed'};
    assert.equal(policy.selectActingForTarget({targetDate:TODAY,headEmployeeId:'1001',
      assignments:[row,{...row,actingEmployeeId:'3001'}]}).state,'conflict');
  });
  await check('direct status is chair-scoped without actor fields',async()=>{
    const db=freshDb();const out=await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_status'},now:NOW,enabled:true});
    assert.equal(out.eligible,true);assert.equal(out.targets.length,1);
    assert.deepEqual(out.targets.map(row=>row.shift),['NIGHT']);
    assert.equal(db.writes.length,0);
  });
  await check('GC Acting inherits only its department NIGHT',async()=>{
    const db=freshDb('gc-uid');const out=await direct.runDirect({db,context:ctx('gc-uid'),payload:{action:'direct_status'},now:NOW,enabled:true});
    assert.equal(out.targets.length,1);assert.ok(out.targets.every(x=>x.service==='general_care'&&x.shift==='NIGHT'));
  });
  await check('ER chair owns ER NIGHT and next certified clinic',async()=>{
    const db=freshDb('er-uid');const out=await direct.runDirect({db,context:ctx('er-uid'),payload:{action:'direct_status'},now:NOW,enabled:true});
    assert.equal(out.targets.length,2);assert.ok(out.targets.some(x=>x.service==='ambulatory_clinics'&&x.dateKey==='2026-11-03'));
  });
  await rejects('other signed-in user has no target',async()=>{
    const db=freshDb('other');await direct.runDirect({db,context:ctx('other'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:8},now:NOW,enabled:true});
  },'not_authorized');
  await check('new Acting can enter direct even when earlier Chair received old Push',async()=>{
    const db=freshDb('gc-uid');
    const t=target('general_care');
    const stale={...requestFor(t.id,recipients.critical_care),
      service:'general_care',department:'general_care',dateKey:TODAY,
      recipientAuthUid:'previous-chair',recipientKind:'chairperson',
      recipientEmployeeDocumentId:'doc-previous-chair',recipientEmployeeId:'888',
      configRevision:6,response:null};
    db.put(cycle.requestsCollection,t.id,stale);
    const status=await direct.runDirect({db,context:ctx('gc-uid'),payload:{action:'direct_status'},now:NOW,enabled:true});
    assert.ok(status.targets.some(item=>item.targetId===t.id&&item.state==='open'));
    const result=await direct.runDirect({db,context:ctx('gc-uid'),
      payload:{action:'direct_submit',targetId:t.id,value:5},now:NOW,enabled:true});
    assert.equal(result.changed,true);
    assert.deepEqual(db.rows.get(cycle.requestsCollection+'/'+t.id),stale);
    assert.equal(db.rows.get(direct.COLLECTION+'/'+t.id).recipientAuthUid,'gc-uid');
    assert.ok(db.writes.every(entry=>entry[1]!==cycle.requestsCollection+'/'+t.id));
  });
  await rejects('historical accepted reply cannot be overwritten by new Acting',async()=>{
    const db=freshDb('gc-uid');const t=target('general_care');
    db.put(cycle.requestsCollection,t.id,{...requestFor(t.id,recipients.critical_care),
      service:'general_care',department:'general_care',dateKey:TODAY,
      recipientAuthUid:'previous-chair',recipientKind:'chairperson',
      recipientEmployeeDocumentId:'doc-previous-chair',recipientEmployeeId:'888',
      configRevision:6,response:{state:'accepted',targetId:t.id,
        recipientAuthUid:'previous-chair',value:8,acceptedAtMillis:NOW.getTime()}});
    await direct.runDirect({db,context:ctx('gc-uid'),
      payload:{action:'direct_submit',targetId:t.id,value:8},now:NOW,enabled:true});
  },'response_already_recorded');
  await rejects('unverified stale notification cannot authorize a direct mutation',async()=>{
    const db=freshDb('gc-uid');const t=target('general_care');
    db.put(cycle.requestsCollection,t.id,{...requestFor(t.id,recipients.critical_care),
      service:'general_care',department:'general_care',dateKey:TODAY,verifiedRecipient:false});
    await direct.runDirect({db,context:ctx('gc-uid'),
      payload:{action:'direct_submit',targetId:t.id,value:6},now:NOW,enabled:true});
  },'invalid_existing_request');
  await rejects('cross-department attempt rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('general_care').id,value:8},now:NOW,enabled:true}),'not_authorized');
  await rejects('cross-date attempt rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care','NIGHT','2026-11-03').id,value:8},now:NOW,enabled:true}),'not_authorized');
  await rejects('DAY direct entry cannot be submitted even by Chair',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care','DAY').id,value:8},now:NOW,enabled:true}),'invalid_target');
  await rejects('wrong/forged actor identifier rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:8,recipientAuthUid:'cc-uid'},now:NOW,enabled:true}),'untrusted_actor_input');
  await rejects('unexpected status payload rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_status',department:'cc'},now:NOW,enabled:true}),'untrusted_actor_input');
  await rejects('fractional demand rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:4.5},now:NOW,enabled:true}),'invalid_response');
  await rejects('GC combined Adult and Peds CCRT minimum enforced',()=>direct.runDirect({db:freshDb('gc-uid'),context:ctx('gc-uid'),payload:{action:'direct_submit',targetId:target('general_care').id,value:1},now:NOW,enabled:true}),'invalid_response');
  await rejects('clinic requires all three named values',()=>direct.runDirect({db:freshDb('er-uid'),context:ctx('er-uid'),payload:{action:'direct_submit',targetId:target('ambulatory_clinics','CLINIC','2026-11-03').id,value:{PFT:1,PR:2}},now:NOW,enabled:true}),'invalid_response');
  await rejects('unauthenticated submission rejected',()=>direct.runDirect({db:freshDb(),context:{},payload:{action:'direct_submit',targetId:target('critical_care').id,value:5},now:NOW,enabled:true}),'unauthenticated');
  await rejects('foreign tenant rejected',()=>direct.runDirect({db:freshDb(),context:{auth:{uid:'cc-uid',token:{firebase:{tenant:'foreign'}}}},payload:{action:'direct_submit',targetId:target('critical_care').id,value:5},now:NOW,enabled:true}),'foreign_tenant');
  await rejects('disabled feature rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:5},now:NOW,enabled:false}),'feature_not_enabled');
  await rejects('early submission rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:5},now:BEFORE,enabled:true}),'response_window_closed');
  await rejects('after deadline rejected',()=>direct.runDirect({db:freshDb(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:5},now:AFTER,enabled:true}),'response_window_closed');
  await check('outside window status fails closed with no reads',async()=>{
    const db=freshDb();const out=await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_status'},now:AFTER,enabled:true});
    assert.equal(out.eligible,false);assert.equal(db.reads.length,0);
  });
  await rejects('inactive principal denied before roster scans',()=>direct.runDirect({db:new MemoryDB(),context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:target('critical_care').id,value:5},now:NOW,enabled:true}),'inactive_recipient');
  await check('ordinary direct entry is audited, atomic and not a notification',async()=>{
    const db=freshDb();const t=target('critical_care','NIGHT');
    const saved=await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:0},now:NOW,enabled:true});
    assert.equal(saved.state,'accepted');assert.equal(saved.changed,true);
    assert.equal(db.rows.get(direct.COLLECTION+'/'+t.id).value,0);
    assert.ok(db.rows.has('manpowerNeededAuditLogs/direct_'+t.id+'_1'));
    assert.ok(db.rows.has('dashboardCoverageRevisions/'+TODAY));
    assert.ok(db.writes.every(x=>!x[1].startsWith('notifications/')));
  });
  await check('exact submit replay idempotent with no additional audit',async()=>{
    const db=freshDb();const t=target('critical_care');
    const args={db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:9},now:NOW,enabled:true};
    assert.equal((await direct.runDirect(args)).changed,true);
    const n=db.writes.length;
    assert.equal((await direct.runDirect(args)).changed,false);
    assert.equal(db.writes.length,n);
  });
  await rejects('changing accepted direct demand is blocked',async()=>{
    const db=freshDb();const t=target('critical_care');await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:9},now:NOW,enabled:true});
    await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:10},now:NOW,enabled:true});
  },'response_already_recorded');
  await check('direct projection overrides provisional hours only as official need',async()=>{
    const db=freshDb();const t=target('critical_care');await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:6},now:NOW,enabled:true});
    assert.deepEqual(direct.directProjectedNeed({entry:db.rows.get(direct.COLLECTION+'/'+t.id),target:t,calendar:authority.calendar,now:NOW}),
      {state:'ready',source:'department_chairperson',value:6});
    assert.equal(direct.directProjectedNeed({entry:db.rows.get(direct.COLLECTION+'/'+t.id),target:target('critical_care','DAY'),calendar:authority.calendar,now:NOW}),null);
  });
  await check('an old authenticated DAY direct record cannot override attested Load Stats',()=>{
    const day=target('critical_care','DAY');
    const forged={schemaVersion:1,serverAuthorized:true,state:'accepted',targetId:day.id,
      service:day.service,dateKey:day.dateKey,shift:day.shift,department:'critical_care',
      requestDate:TODAY,revision:1,recipientAuthUid:'cc-uid',
      recipientEmployeeDocumentId:'doc-cc-uid',recipientKind:'chairperson',
      configRevision:7,acceptedAtMillis:NOW.getTime(),value:999};
    assert.equal(direct.directProjectedNeed({entry:forged,target:day,calendar:authority.calendar,now:NOW}),null);
  });
  await check('clinic certified next-day breakdown is exact',async()=>{
    const db=freshDb('er-uid');const t=target('ambulatory_clinics','CLINIC','2026-11-03');
    await direct.runDirect({db,context:ctx('er-uid'),payload:{action:'direct_submit',targetId:t.id,value:{PFT:0,PR:2,BRONCH:1}},now:NOW,enabled:true});
    const got=direct.directProjectedNeed({entry:db.rows.get(direct.COLLECTION+'/'+t.id),target:t,calendar:authority.calendar,now:NOW});
    assert.deepEqual(got,{state:'ready',source:'department_chairperson',value:3,breakdown:{PFT:0,PR:2,BRONCH:1}});
  });
  await check('existing real pending request is updated without new push',async()=>{
    const db=freshDb();const t=target('critical_care');db.put(cycle.requestsCollection,t.id,requestFor(t.id,recipients.critical_care));
    const out=await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:7},now:NOW,enabled:true});
    assert.equal(out.changed,true);
    assert.equal(db.rows.get(cycle.requestsCollection+'/'+t.id).response.value,7);
    assert.ok(db.rows.has('manpowerNeededAuditLogs/response_'+t.id));
    assert.ok(db.writes.every(x=>!x[1].startsWith('notifications/')));
  });
  await check('an already replied notification displays accepted without duplicate',async()=>{
    const db=freshDb();const t=target('critical_care');const saved=requestFor(t.id,recipients.critical_care);
    saved.response={state:'accepted',targetId:t.id,recipientAuthUid:'cc-uid',value:7,
      acceptedAtMillis:NOW.getTime()};db.put(cycle.requestsCollection,t.id,saved);
    const out=await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_status'},now:NOW,enabled:true});
    assert.ok(out.targets.some(x=>x.targetId===t.id&&x.state==='accepted'&&x.value===7));
  });
  await rejects('conflicting saved notification blocks direct overwrite',async()=>{
    const db=freshDb();const t=target('critical_care');const saved=requestFor(t.id,recipients.critical_care);
    saved.response={state:'accepted',targetId:t.id,recipientAuthUid:'cc-uid',value:7,acceptedAtMillis:NOW.getTime()};
    db.put(cycle.requestsCollection,t.id,saved);
    await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:8},now:NOW,enabled:true});
  },'response_already_recorded');
  await check('stale notification revision is not rewritten by current verified Chair',async()=>{
    const db=freshDb();const t=target('critical_care');const saved=requestFor(t.id,recipients.critical_care);
    saved.configRevision=999;db.put(cycle.requestsCollection,t.id,saved);
    const result=await direct.runDirect({db,context:ctx('cc-uid'),
      payload:{action:'direct_submit',targetId:t.id,value:5},now:NOW,enabled:true});
    assert.equal(result.changed,true);
    assert.deepEqual(db.rows.get(cycle.requestsCollection+'/'+t.id),saved);
    assert.equal(db.rows.get(direct.COLLECTION+'/'+t.id).configRevision,7);
  });
  await check('old Push replay with identical value after direct save is idempotent',async()=>{
    const db=freshDb();const t=target('critical_care');
    db.put('employeeAccessPrincipals','cc-uid',{uid:'cc-uid',employeeId:'700',isActive:true});
    db.put(cycle.requestsCollection,t.id,requestFor(t.id,recipients.critical_care));
    await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:7},now:NOW,enabled:true});
    const before=db.writes.length;
    const result=await response.submitResponse({db,context:ctx('cc-uid'),
      payload:{requestId:t.id,value:7},now:NOW,enabled:true});
    assert.equal(result.changed,false);assert.equal(db.writes.length,before);
  });
  await rejects('old Push cannot overwrite different accepted direct need',async()=>{
    const db=freshDb();const t=target('critical_care');
    db.put('employeeAccessPrincipals','cc-uid',{uid:'cc-uid',employeeId:'700',isActive:true});
    db.put(cycle.requestsCollection,t.id,requestFor(t.id,recipients.critical_care));
    await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_submit',targetId:t.id,value:7},now:NOW,enabled:true});
    await response.submitResponse({db,context:ctx('cc-uid'),
      payload:{requestId:t.id,value:8},now:NOW,enabled:true});
  },'response_already_recorded');
  await rejects('superseded Chair Push cannot override current Acting direct entry',async()=>{
    const db=freshDb('gc-uid');const t=target('general_care');
    const saved={...requestFor(t.id,recipients.critical_care),
      service:'general_care',department:'general_care',dateKey:TODAY,
      recipientAuthUid:'previous-chair',recipientKind:'chairperson',
      recipientEmployeeDocumentId:'doc-previous-chair',recipientEmployeeId:'888',configRevision:6};
    db.put(cycle.requestsCollection,t.id,saved);
    db.put('employeeAccessPrincipals','previous-chair',
      {uid:'previous-chair',employeeId:'888',isActive:true});
    await direct.runDirect({db,context:ctx('gc-uid'),
      payload:{action:'direct_submit',targetId:t.id,value:7},now:NOW,enabled:true});
    await response.submitResponse({db,context:ctx('previous-chair'),
      payload:{requestId:t.id,value:6},now:NOW,enabled:true});
  },'response_already_recorded');
  await check('not a certified workday: no Chair/Acting targets',async()=>{
    const original=authority;authority=proofWith(recipients,'2026-11-06');
    const db=freshDb();const out=await direct.runDirect({db,context:ctx('cc-uid'),payload:{action:'direct_status'},now:new Date('2026-11-06T10:30:00Z'),enabled:true});
    assert.equal(out.eligible,false);authority=original;
  });
  await check('Acting revocation cannot be bypassed by direct target',async()=>{
    const original=authority;authority=proofWith({...recipients,general_care:{kind:'inactive_recipient'}});
    const db=freshDb('gc-uid');const out=await direct.runDirect({db,context:ctx('gc-uid'),payload:{action:'direct_status'},now:NOW,enabled:true});
    assert.equal(out.eligible,false);authority=original;
  });
  await check('unverified response or invalid calendar does not project direct demand',()=>{
    const entry={schemaVersion:1,serverAuthorized:true,state:'accepted',targetId:target('critical_care').id,
      dateKey:TODAY,requestDate:TODAY,service:'critical_care',shift:'NIGHT',department:'critical_care',
      revision:1,recipientAuthUid:'cc-uid',recipientEmployeeDocumentId:'doc-cc-uid',
      recipientKind:'chairperson',configRevision:7,acceptedAtMillis:NOW.getTime(),value:5};
    assert.equal(direct.directProjectedNeed({entry:{...entry,serverAuthorized:false},target:target('critical_care'),calendar:authority.calendar,now:NOW}),null);
    assert.equal(direct.directProjectedNeed({entry,target:target('critical_care'),calendar:null,now:NOW}),null);
  });
  console.log(`PATCH02 DIRECT ENTRY ISOLATED ${total}/${total} PASS — FIREBASE EMULATOR NOT RUN`);
})().catch(e=>{console.error(e);process.exitCode=1;});
