"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const policy = require("../functions/shared/domain/manpowerNeededPolicy");
const cycle = require("../functions/shared/domain/manpowerOperationalCycle");
const calendarService = require("../functions/manpowerOfficialCalendar");
const readModel = require("../functions/manpowerOperationalReadModel");
let cases=0;
function test(name,fn) {fn();cases++;console.log('PASS',name);}
async function testAsync(name,fn) {await fn();cases++;console.log('PASS',name);}
const when=(iso)=>new Date(iso);
const date="2026-10-14";
const calendar={schemaVersion:1,status:"approved",revision:7,approvedByAuthUid:"owner1",days:{
  "2026-10-14":"workday","2026-10-15":"non_workday",
  "2026-10-16":"non_workday","2026-10-17":"non_workday","2026-10-18":"workday",
  "2026-10-19":"workday","2026-10-20":"workday",
}};
const clock13=when("2026-10-14T10:00:00Z");
const clock14=when("2026-10-14T11:00:00Z");
const clock16=when("2026-10-14T13:00:00Z");
const cc=policy.createTarget({service:"critical_care",dateKey:date,shift:"NIGHT"});
const gc=policy.createTarget({service:"general_care",dateKey:date,shift:"NIGHT"});
function rawStats(target) {
  const areas={};
  for(const area of policy.AREA_ORDER[target.group]) {
    areas[area]=target.group==='clinics'?{patientCount:0}:{hours:0,requiredStaff:0,operationalStatus:'closed'};
  }
  return {date:target.dateKey,group:target.group,shift:target.shift,submissionStatus:'complete',areas,
    ...(target.group==='clinics'?{explicitInputSchemaVersion:1,explicitAreas:["PFT","PR","BRONCH"]}:{})};
}
function issued(target,value,extra={}) {
 return {schemaVersion:1,serverAuthorized:true,verifiedRecipient:true,requestDate:date,
   state:'issued',targetId:target.id,recipientAuthUid:'authorized-actor',
   response:{state:'accepted',targetId:target.id,recipientAuthUid:'authorized-actor',
     acceptedAtMillis:clock14.getTime(),value},...extra};
}

// Clock / approved organizational working days, including an unusual Thu holiday.
test('collection identities separate from Staff Request',()=>{
  assert.equal(cycle.calendarCollection,'manpowerOfficialCalendar');
  assert.equal(cycle.requestsCollection,'manpowerNeededRequests');
});
test('reject missing calendar',()=>assert.equal(cycle.workdayForDate(null,date),null));
test('reject unsigned calendar',()=>assert.equal(cycle.workdayForDate({...calendar,approvedByAuthUid:''},date),null));
test('reject pending calendar',()=>assert.equal(cycle.workdayForDate({...calendar,status:'draft'},date),null));
test('reject unsupported schema',()=>assert.equal(cycle.workdayForDate({...calendar,schemaVersion:2},date),null));
test('reject invalid calendar revision',()=>assert.equal(cycle.workdayForDate({...calendar,revision:0},date),null));
test('reject arbitrary date',()=>assert.equal(cycle.workdayForDate(calendar,'2026-02-30'),null));
test('reject unknown future date without weekday guess',()=>assert.equal(cycle.workdayForDate(calendar,'2026-10-21'),null));
test('explicit workday is true',()=>assert.equal(cycle.workdayForDate(calendar,date),true));
test('explicit official holiday on Thursday is non-workday',()=>assert.equal(cycle.workdayForDate(calendar,'2026-10-15'),false));
test('next Clinics date respects all certified non-working dates',()=>assert.equal(cycle.nextCertifiedClinicDate(calendar,date),'2026-10-18'));
test('unknown day prevents guessing later Clinics date',()=>{
 const c={...calendar,days:{...calendar.days}};delete c.days['2026-10-16'];
 assert.equal(cycle.nextCertifiedClinicDate(c,date),null);
});
test('clinic horizon bounded to official records',()=>assert.equal(cycle.nextCertifiedClinicDate(calendar,date,1),null));
test('invalid clinic horizon denied',()=>assert.equal(cycle.nextCertifiedClinicDate(calendar,date,45),null));
test('before 13 no notifications',()=>assert.equal(cycle.plan1300({now:when('2026-10-14T09:59:00Z'),calendar}).state,'outside_window'));
test('after 13 no duplicate schedule window',()=>assert.equal(cycle.plan1300({now:clock16,calendar}).state,'outside_window'));
test('13:00 Riyadh generates four independent Manpower slots',()=>assert.equal(cycle.plan1300({now:clock13,calendar}).slots.length,4));
test('Critical and GC NIGHT target exact today',()=>{
 const slots=cycle.plan1300({now:clock13,calendar}).slots;
 assert.equal(slots[0].target.id,cc.id);assert.equal(slots[1].target.id,gc.id);
});
test('Ambulatory has distinct Clinics and ER targets',()=>{
 const slots=cycle.plan1300({now:clock13,calendar}).slots;
 assert.deepEqual(slots.slice(2).map(x=>x.target.service),['ambulatory_er','ambulatory_clinics']);
 assert.equal(slots[3].target.dateKey,'2026-10-18');
});
test('Acting delivery slot is DAY, staffing slot NIGHT',()=>{
 const slot=cycle.plan1300({now:clock13,calendar}).slots[0];
 assert.deepEqual(slot.deliverySlot,{dateKey:date,shift:'DAY'});
 assert.equal(slot.target.shift,'NIGHT');
});
test('Ambulatory Clinics own CLINIC shift',()=>assert.equal(cycle.plan1300({now:clock13,calendar}).slots[3].target.shift,'CLINIC'));
test('workday unknown blocks all dispatches',()=>assert.equal(cycle.plan1300({now:clock13,calendar:{...calendar,days:{}}}).slots.length,0));
test('non-working day never emits Manpower alerts',()=>assert.equal(cycle.plan1300({now:when('2026-10-15T10:00:00Z'),calendar}).state,'non_workday'));
test('missing forward Clinics date preserves other three routes',()=>{
 const c={...calendar,days:{[date]:'workday'}};
 const plan=cycle.plan1300({now:clock13,calendar:c});
 assert.equal(plan.state,'partial_clinics_calendar_unknown');assert.equal(plan.slots.length,3);
});
test('year-end target rollover',()=>{
 const c={...calendar,days:{'2026-12-31':'workday','2027-01-01':'workday'}};
 const p=cycle.plan1300({now:when('2026-12-31T10:00:00Z'),calendar:c});
 assert.equal(p.slots[3].target.dateKey,'2027-01-01');
});

// Strict numeric response contract.
test('CC explicit zero valid',()=>assert.equal(cycle.strictResponse(cc,0).total,0));
test('GC minimum is two combined',()=>assert.equal(cycle.strictResponse(gc,1),null));
test('GC exactly two allowed',()=>assert.equal(cycle.strictResponse(gc,'2').total,2));
test('unparseable count denied',()=>assert.equal(cycle.strictResponse(cc,'1,2'),null));
test('fraction denied',()=>assert.equal(cycle.strictResponse(cc,1.5),null));
test('negative denied',()=>assert.equal(cycle.strictResponse(cc,-1),null));
test('missing value denied',()=>assert.equal(cycle.strictResponse(cc,null),null));
test('Clinics requires all three exact areas',()=>assert.equal(cycle.strictClinicResponse({PFT:1,PR:2}),null));
test('Clinics extra field denied',()=>assert.equal(cycle.strictClinicResponse({PFT:1,PR:2,BRONCH:3,OTHER:1}),null));
test('Clinics malformed field denied',()=>assert.equal(cycle.strictClinicResponse({PFT:1,PR:'',BRONCH:0}),null));
test('Clinics zero is not missing',()=>assert.equal(cycle.strictClinicResponse({PFT:0,PR:0,BRONCH:0}).total,0));
test('Clinics sums exactly once',()=>assert.equal(cycle.strictClinicResponse({PFT:2,PR:3,BRONCH:1}).total,6));
test('Clinics overflow rejected',()=>assert.equal(cycle.strictClinicResponse({PFT:Number.MAX_SAFE_INTEGER,PR:1,BRONCH:0}),null));

// Projection never fabricates zero; remote request must be server-trusted.
test('pre-13 is upcoming',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,now:when('2026-10-14T09:59:00Z')}).state,'upcoming'));
test('13:59 missing reply awaits',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,now:clock14}).state,'awaiting_reply'));
test('16:00 without Load Stats is incomplete, not zero',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,now:clock16}).state,'incomplete'));
test('16:00 complete Load Stats is ready',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,loadStats:rawStats(cc),now:clock16}).value,0));
test('GC fallback floors CCRT at two combined',()=>assert.equal(cycle.projectNeed({target:gc,requestDate:date,calendar,loadStats:rawStats(gc),now:clock16}).value,2));
test('in_progress Load Stats never becomes zero',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,loadStats:{...rawStats(cc),submissionStatus:'in_progress'},now:clock16}).state,'incomplete'));
test('unknown calendar is unresolved even with complete data',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar:null,loadStats:rawStats(cc),now:clock16}).state,'unresolved'));
test('nonwork day falls back independent of response',()=>{
 const c={...calendar,days:{...calendar.days,[date]:'non_workday'}};
 assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar:c,request:issued(cc,9),loadStats:rawStats(cc),now:clock14}).source,'load_stats');
});
test('unsigned request never accepted',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:{...issued(cc,4),serverAuthorized:false},now:clock16}).state,'incomplete'));
test('unverified recipient never accepted',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:{...issued(cc,4),verifiedRecipient:false},now:clock14}).state,'awaiting_reply'));
test('mismatched request Date never accepted',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:{...issued(cc,4),requestDate:'2026-10-13'},now:clock14}).state,'awaiting_reply'));
test('wrong request target never accepted',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:{...issued(cc,4),targetId:'wrong'},now:clock14}).state,'awaiting_reply'));
test('wrong response recipient never accepted',()=>{
 const r=issued(cc,4);r.response.recipientAuthUid='someone_else';
 assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:r,now:clock14}).state,'awaiting_reply');
});
test('time before 13 never accepted',()=>{
 const r=issued(cc,4);r.response.acceptedAtMillis=when('2026-10-14T09:59:59Z').getTime();
 assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:r,now:clock14}).state,'awaiting_reply');
});
test('response after 16 never accepted',()=>{
 const r=issued(cc,4);r.response.acceptedAtMillis=when('2026-10-14T13:00:01Z').getTime();
 assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:r,now:when('2026-10-14T14:00:00Z')}).state,'incomplete');
});
test('response from future never accepted',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:issued(cc,9),now:clock13}).state,'awaiting_reply'));
test('valid CC response zero is distinguishable from missing',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:issued(cc,0),now:clock14}).value,0));
test('invalid GC one not accepted',()=>assert.equal(cycle.projectNeed({target:gc,requestDate:date,calendar,request:issued(gc,1),now:clock14}).state,'awaiting_reply'));
test('valid GC two accepted',()=>assert.equal(cycle.projectNeed({target:gc,requestDate:date,calendar,request:issued(gc,2),now:clock14}).value,2));
test('valid reply retained after 16',()=>assert.equal(cycle.projectNeed({target:cc,requestDate:date,calendar,request:issued(cc,4),now:clock16}).value,4));
test('Clinics three-area reply accepted',()=>{
 const target=policy.createTarget({service:'ambulatory_clinics',dateKey:'2026-10-18',shift:'CLINIC'});
 const p=cycle.projectNeed({target,requestDate:date,calendar,request:issued(target,{PFT:2,PR:0,BRONCH:3}),now:clock14});
 assert.equal(p.value,5);assert.equal(p.breakdown.PR,0);
});
test('Clinics missing area awaits, cannot infer zero',()=>{
 const target=policy.createTarget({service:'ambulatory_clinics',dateKey:'2026-10-18',shift:'CLINIC'});
 assert.equal(cycle.projectNeed({target,requestDate:date,calendar,request:issued(target,{PFT:2,PR:0}),now:clock14}).state,'awaiting_reply');
});
test('Clinics complete fallback uses three areas, not totalRequiredStaff',()=>{
 const target=policy.createTarget({service:'ambulatory_clinics',dateKey:'2026-10-18',shift:'CLINIC'});
 const stats=rawStats(target);stats.areas.PFT.patientCount=3;stats.areas.PR.patientCount=1;
 assert.equal(cycle.projectNeed({target,requestDate:date,calendar,loadStats:stats,now:clock16}).value,4);
});
test('coverage projection never uses Ideal',()=>{
 const p=cycle.projectCoverageNeed({area:'cc',dateKey:date,shift:'NIGHT',requestDate:date,calendar,now:clock16,loadStats:rawStats(cc),ideal:99});
 assert.equal(p.value,0);
});
test('invalid coverage area fails closed',()=>assert.equal(cycle.projectCoverageNeed({area:'staff_request',dateKey:date,shift:'NIGHT',requestDate:date,calendar,now:clock16}).state,'unresolved'));

test('read plan needs exact three groups, no extra listener',()=>{
 const p=readModel.readPlan({dateKey:date,shift:'NIGHT',calendar});
 assert.equal(p.loadStatsIds.length,3);assert.equal(p.requestIds.length,3);
});
test('DAY has no invented previous-day 13:00 request',()=>{
 const p=readModel.readPlan({dateKey:date,shift:'DAY',calendar});
 assert.equal(p.needsRequests,false);assert.equal(p.requestIds.length,0);
});
test('workday unknown avoids request read',()=>assert.equal(readModel.readPlan({dateKey:'2026-10-22',shift:'NIGHT',calendar}).requestIds.length,0));
test('read slot invalid is rejected',()=>assert.equal(readModel.cleanDateShift({dateKey:'2026-02-30',shift:'DAY'}),null));
test('read shift invalid is rejected',()=>assert.equal(readModel.cleanDateShift({dateKey:date,shift:'CLINIC'}),null));
test('eleven-read bound includes three independent protected Load Stats proofs',()=>assert.equal(readModel.MAX_READ_DOCUMENTS,11));

// Keep explicit deny rules AND exclude all four collections from wildcard.
test('rules exclude every new sensitive Manpower collection',()=>{
 const rules=fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8');
 for(const name of ['manpowerOfficialCalendar','manpowerOfficialCalendarAudits','manpowerNeededRequests','manpowerNeededAuditLogs']) {
  assert.match(rules,new RegExp('match /'+name+'/\\{document=\\*\\*\\}'));
  assert.ok(rules.includes("collectionId != '"+name+"'"));
 }
});

const manager=(role='owner',employeeId='7838')=>({uid:'owner1',role,employeeId,isActive:true,accessApproved:true,manuallyDisabled:false,sourceAccessRequired:false,legacyAccessAllowed:true});
function fakeDb(principal,original=null) {
 const data=new Map();
 if(principal) data.set('employeeAccessPrincipals/owner1',principal);
 if(original) data.set('manpowerOfficialCalendar/current',original);
 const metrics={reads:[],writes:[],audits:0};let seq=0;
 const makeRef=(collection,id)=>({path:collection+'/'+id,id,async get(){metrics.reads.push(this.path);return {exists:data.has(this.path),data:()=>data.get(this.path)};}});
 const db={collection(name){return {doc(id){return makeRef(name,id || 'auto-'+(++seq));}};},
  async runTransaction(callback){
   const pending=[];
   const tx={async get(ref){return ref.get();},set(ref,row){pending.push(['set',ref.path,row]);},create(ref,row){pending.push(['create',ref.path,row]);}};
   const result=await callback(tx);
   pending.forEach(([op,key,row])=>{if(op==='create' && data.has(key))throw Error('already exists');data.set(key,row);metrics.writes.push(key);});
   return result;
  }};
 return {db,metrics,data};
}
const admin={firestore:{FieldValue:{serverTimestamp:()=>({__serverTimestamp:true})}}};
class HttpsError extends Error {constructor(code,message,detail){super(message);this.code=code;this.details=detail;}}
const functions={https:{HttpsError}};
async function expectDenied(handler,payload,context,code) {
 await assert.rejects(handler(payload,context),error=>error.code===code);
}
async function main(){
 await testAsync('anonymous cannot approve without even reading principal',async()=>{
  const fake=fakeDb(manager());const handler=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  await expectDenied(handler,{action:'approve',expectedRevision:0,days:{[date]:'workday'}},{},'permission-denied');
  assert.equal(fake.metrics.reads.length,0);
 });
 await testAsync('Employee cannot approve',async()=>{
  const fake=fakeDb(manager('employee'));
  await expectDenied(calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin}),{action:'approve',expectedRevision:0,days:{[date]:'workday'}},{auth:{uid:'owner1'}},'permission-denied');
  assert.equal(fake.metrics.writes.length,0);
 });
 await testAsync('Operation cannot approve official holidays',async()=>{
  const fake=fakeDb(manager('operation'));
  await expectDenied(calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin}),{action:'approve',expectedRevision:0,days:{[date]:'workday'}},{auth:{uid:'owner1'}},'permission-denied');
 });
 await testAsync('Non-primary owner denied',async()=>{
  const fake=fakeDb(manager('owner','3434'));
  await expectDenied(calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin}),{action:'approve',expectedRevision:0,days:{[date]:'workday'}},{auth:{uid:'owner1'}},'permission-denied');
 });
 await testAsync('View As and showcase denied',async()=>{
  const fake=fakeDb(manager());const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  for(const bad of [{viewAsPreview:{mode:'owner'}},{showcase:true},{simulated:true},{actorEmployeeId:'7838'}])
   await expectDenied(h,{action:'read',...bad},{auth:{uid:'owner1'}},'permission-denied');
 });
 await testAsync('Invalid calendar dates denied',async()=>{
  const fake=fakeDb(manager());const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  await expectDenied(h,{action:'approve',expectedRevision:0,days:{'2026-02-30':'workday'}},{auth:{uid:'owner1'}},'invalid-argument');
  assert.equal(fake.metrics.writes.length,0);
 });
 await testAsync('Missing dates do not auto-default to weekend',async()=>{
  const fake=fakeDb(manager());const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  await expectDenied(h,{action:'approve',expectedRevision:0,days:{}},{auth:{uid:'owner1'}},'invalid-argument');
 });
 await testAsync('Invalid workday value rejected',async()=>{
  const fake=fakeDb(manager());const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  await expectDenied(h,{action:'approve',expectedRevision:0,days:{[date]:'weekend'}},{auth:{uid:'owner1'}},'invalid-argument');
 });
 await testAsync('Stale revision cannot overwrite existing calendar',async()=>{
  const fake=fakeDb(manager(),calendar);const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  await expectDenied(h,{action:'approve',expectedRevision:6,days:{[date]:'workday'}},{auth:{uid:'owner1'}},'failed-precondition');
 });
 await testAsync('Owner approval writes exactly calendar and audit atomically',async()=>{
  const fake=fakeDb(manager());const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  const result=await h({action:'approve',expectedRevision:0,days:calendar.days},{auth:{uid:'owner1'}});
  assert.deepEqual(result,{ok:true,changed:true,revision:1,manpowerDeliveryEnabled:false});
  assert.equal(fake.metrics.writes.length,2);assert.equal(fake.data.get('manpowerOfficialCalendar/current').approvedByAuthUid,'owner1');
  assert.ok(fake.metrics.writes.some(path=>path.startsWith('manpowerOfficialCalendarAudits/')));
 });
 await testAsync('Idempotent repeat calendar approval makes no writes',async()=>{
  const fake=fakeDb(manager(),calendar);const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  const result=await h({action:'approve',expectedRevision:7,days:calendar.days},{auth:{uid:'owner1'}});
  assert.equal(result.changed,false);assert.equal(fake.metrics.writes.length,0);
 });
 await testAsync('Corrupt existing calendar cannot silently be overwritten',async()=>{
  const fake=fakeDb(manager(),{schemaVersion:0,days:{}});const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  await expectDenied(h,{action:'approve',expectedRevision:0,days:calendar.days},{auth:{uid:'owner1'}},'invalid-argument');
 });
 await testAsync('Owner calendar read omits private actor uid',async()=>{
  const fake=fakeDb(manager(),calendar);const h=calendarService.createManpowerOfficialCalendarHandler({...fake,functions,admin});
  const result=await h({action:'read'},{auth:{uid:'owner1'}});
  assert.equal(result.calendar.revision,7);assert.equal(result.calendar.approvedByAuthUid,undefined);
 });
 await testAsync('Read model unauthenticated denied before data read',async()=>{
  const fake=fakeDb(manager(),calendar);
  await assert.rejects(readModel.runRead({db:fake.db,payload:{dateKey:date,shift:'NIGHT'},context:{}}),error=>error.code==='unauthenticated');
  assert.equal(fake.metrics.reads.length,0);
 });
 await testAsync('Read model Employee cannot access',async()=>{
  const fake=fakeDb(manager('employee'),calendar);
  await assert.rejects(readModel.runRead({db:fake.db,payload:{dateKey:date,shift:'NIGHT'},context:{auth:{uid:'owner1'}}}),error=>error.code==='permission_denied');
 });
 await testAsync('Read model ignores client requested IDEAL or arbitrary response',async()=>{
  const fake=fakeDb(manager(),calendar);
  const out=await readModel.runRead({db:fake.db,payload:{dateKey:date,shift:'NIGHT',ideal:500,response:{value:999}},context:{auth:{uid:'owner1'}},now:clock14});
  assert.equal(out.areas.cc.state,'awaiting_reply');
  assert.equal(out.areas.gc.state,'awaiting_reply');
  assert.equal(out.areas.er.state,'awaiting_reply');
  assert.equal(fake.metrics.reads.length,11);
 });
 await testAsync('Read model unknown calendar never fabricates need',async()=>{
  const fake=fakeDb(manager());
  const out=await readModel.runRead({db:fake.db,payload:{dateKey:date,shift:'NIGHT'},context:{auth:{uid:'owner1'}}});
  assert.equal(out.areas.cc.state,'unresolved');assert.equal(fake.metrics.reads.length,5);
 });
 await testAsync('Read model DAY uses validated Load Stats, not previous night response',async()=>{
  const fake=fakeDb(manager(),calendar);
  const out=await readModel.runRead({db:fake.db,payload:{dateKey:date,shift:'DAY'},context:{auth:{uid:'owner1'}}});
  assert.equal(out.areas.cc.state,'incomplete');assert.equal(fake.metrics.reads.length,8);
 });
 console.log(`MANPOWER OPERATIONAL BRIDGE: ${cases}/${cases} PASS`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
