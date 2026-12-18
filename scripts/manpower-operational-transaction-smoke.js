"use strict";
const assert = require("node:assert/strict");
// Simulation is opt-in in this test process ONLY. Production remains off by default.
process.env.DUTYSYNC_MANPOWER_RELEASE = 'enabled';
const cycle = require("../functions/shared/domain/manpowerOperationalCycle");
const safety = require("../functions/shared/domain/manpowerRoutingSnapshot");
const rosterAuthority = require("../functions/shared/domain/manpowerRosterAuthority");
const dispatch = require("../functions/manpowerOperationalDispatcher");
const response = require("../functions/manpowerOperationalResponse");
const {periodLabelForDate} = require("../functions/shiftEventMutation");
let checks = 0;
function check(label,fn) { fn(); checks++;console.log(`PASS ${label}`); }
async function asyncCheck(label,fn) { await fn(); checks++;console.log(`PASS ${label}`); }
function fakeDb(initial = {}) {
  const records = new Map(Object.entries(initial));
  const stats = {reads:0,writes:0};
  class DocRef {
    constructor(path) {this.path=path;this.id=path.split("/").at(-1);}
    async get() {return getDoc(this.path);}
  }
  class Query {
    constructor(path,conditions=[],cap=Infinity){this.path=path;this.conditions=conditions;this.cap=cap;}
    where(field,op,value){return new Query(this.path,[...this.conditions,[field,op,value]],this.cap);}
    limit(value){return new Query(this.path,this.conditions,value);}
    async get(){return getQuery(this);}
  }
  const collection = (path) => ({doc:(id)=>new DocRef(`${path}/${id}`),
    where:(k,o,v)=>new Query(path).where(k,o,v)});
  function getDoc(path){stats.reads++;const data=records.get(path);return {id:path.split("/").at(-1),path,
    exists:data!==undefined,data:()=>data===undefined?undefined:structuredClone(data)};}
  function getQuery(query){let docs=[];for (const [path,datum] of records) {
    if (!path.startsWith(query.path+"/") || path.slice(query.path.length+1).includes("/")) continue;
    const fits=query.conditions.every(([k,op,v]) => {
      const a=datum[k];
      if(op==="array-contains")return Array.isArray(a)&&a.includes(v);
      if(op==="<=")return a!==undefined&&a<=v;
      if(op===">=")return a!==undefined&&a>=v;
      if(op==="==")return a===v;
      throw Error("unsupported query");
    });
    if(fits)docs.push({id:path.split("/").at(-1),path,data:()=>structuredClone(datum)});
  }
  docs=docs.slice(0,query.cap); stats.reads+=docs.length; return {docs,size:docs.length,empty:!docs.length};}
  return {collection,records,stats,async runTransaction(callback){
    const changes=[];
    const tx={get:(refOrQuery)=>refOrQuery instanceof DocRef?Promise.resolve(getDoc(refOrQuery.path)):Promise.resolve(getQuery(refOrQuery)),
      create:(ref,val)=>changes.push(["create",ref.path,val]),
      update:(ref,val)=>changes.push(["update",ref.path,val]),
      set:(ref,val)=>changes.push(["set",ref.path,val])};
    const result=await callback(tx);
    for (const [action,path,data] of changes) {
      if(action==="create" && records.has(path))throw Error("already-exists");
      if(action==="update" && !records.has(path))throw Error("does-not-exist");
      records.set(path, action==="update"?{...records.get(path),...structuredClone(data)}:structuredClone(data));stats.writes++;
    }
    return result;
  }};
}
const DATE="2026-10-14";
const t=(hh,mm=0)=>new Date(`2026-10-14T${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}:00+03:00`);
const admin={firestore:{FieldValue:{serverTimestamp:()=>"SERVER_TIME"}}};
function employee(id){return {employeeId:id,employeeIdNormalized:id,fullName:"Employee "+id,authUid:"uid"+id,
  isActive:true,staffActive:true,accessApproved:true,manuallyDisabled:false,role:"employee"};}
function principal(id){return {uid:"uid"+id,employeeId:id,sourceAccessRequired:false,legacyAccessAllowed:true,isActive:true,accessApproved:true};}
function roster(group,ids){return {date:DATE,rosterType:group,onDutyStaffDay:[],coverageStaff:ids.map((id)=>({employeeIdNormalized:id,shift:"day",shiftCode:"9"}))};}
function fixture(){
  const m={
    "manpowerOfficialCalendar/current":{schemaVersion:1,status:"approved",revision:1,approvedByAuthUid:"owner_uid",manpowerDeliveryEnabled:true,days:{[DATE]:"workday","2026-10-15":"workday"}},
    "manpowerNeededChairpersons/current":{revision:1,assignments:{
      critical_care:{employeeId:"101",employeeDocumentId:"doc101",fullName:"CC Chair"},
      general_care:{employeeId:"201",employeeDocumentId:"doc201",fullName:"GC Chair"},
      ambulatory:{employeeId:"301",employeeDocumentId:"doc301",fullName:"AM Chair"},
    }},
    [`rosterDailyCoverage/${DATE}_admin`]:roster("admin",[]),
    [`rosterDailyCoverage/${DATE}_cc`]:roster("cc",["101"]),
    [`rosterDailyCoverage/${DATE}_gc`]:roster("gc",["201"]),
    [`rosterDailyCoverage/${DATE}_ambulatory`]:roster("ambulatory",["301"]),
  };
  for(const id of ["101","201","301","401","402"]){m[`employees/doc${id}`]=employee(id);m[`employeeAccessPrincipals/uid${id}`]=principal(id);}
  for(const group of ["admin","cc","gc","ambulatory"]) {
    const rosterId=`${DATE}_${group}`;
    m[`manpowerRosterAttestations/${rosterId}`]=rosterAuthority.attestationForRoster(m[`rosterDailyCoverage/${rosterId}`],rosterId,"srv-import-1");
  }
  return fakeDb(m);
}
const path=(id)=>`manpowerNeededRequests/${id}`;
const ID_CC=`${DATE}_NIGHT_critical_care`;
const ID_GC=`${DATE}_NIGHT_general_care`;
const ID_ER=`${DATE}_NIGHT_ambulatory_er`;
const ID_CL=`2026-10-15_CLINIC_ambulatory_clinics`;
function injectBooking(db,id="b1",actingId="401"){
  db.records.set(`bookings/${id}`,{status:"Confirmation Sent",employeeId:"101",employeeIdNormalized:"101",
    manpowerBookingManaged:true,manpowerDelegationRevision:1,createdByAuthUid:"owner_uid",periodLabels:[periodLabelForDate(DATE)],segments:[{from:DATE,to:DATE}]});
  db.records.set(`manpowerActingDelegations/booking_${id}_0`,{
    schemaVersion:1,serverAuthorized:true,createdByAuthUid:"owner_uid",department:"critical_care",
    chairpersonEmployeeId:"101",actingEmployeeId:actingId,actingEmployeeDocumentId:`doc${actingId}`,
    sourceType:"vacation_booking",sourceId:id,sourceRevision:1,segmentIndex:0,
    startDate:DATE,endDate:DATE,revoked:false});
  db.records.get(`rosterDailyCoverage/${DATE}_cc`).onDutyStaffDay.push({employeeIdNormalized:actingId,shift:"day",shiftCode:"DS"});
  // A real backend-imported roster amendment updates the protected proof too.
  const rosterId=`${DATE}_cc`;
  db.records.set(`manpowerRosterAttestations/${rosterId}`,rosterAuthority.attestationForRoster(db.records.get(`rosterDailyCoverage/${rosterId}`),rosterId,"srv-import-2"));
}
async function expectCode(fn,code){await assert.rejects(fn,(e)=>e?.code===code);}
async function main(){
  check("correct strict calendar date",()=>assert.equal(safety.rosterPresence([roster("cc",["101"])],"101",DATE),true));
  check("never derive presence from other date",()=>assert.equal(safety.rosterPresence([roster("cc",["101"])],"101","2026-10-15"),false));
  check("reject invalid path",()=>assert.equal(safety.safeDocId("../../a"),""));
  check("reject invalid Acting segment",()=>assert.equal(safety.grantDocumentId({id:"x",segmentIndex:99,sourceType:"event"}),""));
  const db=fixture();
  await asyncCheck("release gate returns without any read",async()=>{let r=await dispatch.issueRequests({db,admin,now:t(13),enabled:false});assert.equal(r.state,"disabled");assert.equal(db.stats.reads,0);});
  await asyncCheck("before 13 no reads or sends",async()=>{let r=await dispatch.issueRequests({db,admin,now:t(12,59),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.reads,0);});
  await asyncCheck("13:00 issues four independent slots",async()=>{let r=await dispatch.issueRequests({db,admin,now:t(13,0),enabled:true});assert.equal(r.issued,4);assert.equal(db.stats.writes,8);});
  check("four exact service identities",()=>{for(const id of [ID_CC,ID_GC,ID_ER,ID_CL])assert.ok(db.records.has(path(id)),id);});
  check("four existing push records and no second sender",()=>assert.equal([...db.records.keys()].filter(x=>x.startsWith("notifications/")).length,4));
  check("Clinics target is tomorrow and delivery today",()=>{let r=db.records.get(path(ID_CL));assert.equal(r.dateKey,"2026-10-15");assert.equal(r.deliverySlot.dateKey,DATE);});
  check("chairperson recipient is not app role",()=>assert.equal(db.records.get(path(ID_CC)).recipientKind,"chairperson"));
  check("recipient UID linked to real principal",()=>assert.equal(db.records.get(path(ID_CC)).recipientAuthUid,"uid101"));
  check("request has server-auth marker and revision",()=>{const row=db.records.get(path(ID_CC));assert.equal(row.serverAuthorized,true);assert.equal(row.configRevision,1);});
  check("notification has approved destination",()=>{const docs=[...db.records].filter(([k])=>k.startsWith("notifications/"));assert.ok(docs.every(([,v])=>v.targetRoute==="Alerts"));});
  await asyncCheck("retry is idempotent: zero new writes",async()=>{let w=db.stats.writes;let r=await dispatch.issueRequests({db,admin,now:t(13,7),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.writes,w);});
  await asyncCheck("wrong signed principal denied",()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid201"}},payload:{requestId:ID_CC,value:0},now:t(13,22),enabled:true}),"wrong_recipient"));
  await asyncCheck("disabled response endpoint reads nothing",async()=>{let r=db.stats.reads;await expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,22),enabled:false}),"feature_not_enabled");assert.equal(db.stats.reads,r);});
  await asyncCheck("explicit zero is accepted for Critical Care",async()=>{let r=await response.submitResponse({db,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,22),enabled:true});assert.equal(r.state,"accepted");assert.equal(db.records.get(path(ID_CC)).response.value,0);});
  check("response audit exists once",()=>assert.ok(db.records.has(`manpowerNeededAuditLogs/response_${ID_CC}`)));
  await asyncCheck("duplicate exact response makes no write",async()=>{let n=db.stats.writes;let r=await response.submitResponse({db,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,23),enabled:true});assert.equal(r.changed,false);assert.equal(db.stats.writes,n);});
  await asyncCheck("different second answer cannot overwrite",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:1},now:t(13,25),enabled:true}),"response_already_recorded"));
  await asyncCheck("GC one rejected, CCRT combined >= 2",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid201"}},payload:{requestId:ID_GC,value:1},now:t(13,30),enabled:true}),"invalid_response"));
  await asyncCheck("GC two combined accepted",async()=>{let r=await response.submitResponse({db,admin,context:{auth:{uid:"uid201"}},payload:{requestId:ID_GC,value:2},now:t(13,30),enabled:true});assert.equal(r.changed,true);});
  await asyncCheck("Clinic requires all PFT PR BRONCH",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:ID_CL,value:{PFT:0,PR:0}},now:t(13,33),enabled:true}),"invalid_response"));
  await asyncCheck("Clinic accepts three intentional zeroes",async()=>{let r=await response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:ID_CL,value:{PFT:0,PR:0,BRONCH:0}},now:t(13,33),enabled:true});assert.equal(r.changed,true);});
  await asyncCheck("missing value rejected",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:ID_ER},now:t(13,31),enabled:true}),"invalid_response"));
  await asyncCheck("16:00 strictly expired",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:ID_ER,value:3},now:t(16,0),enabled:true}),"response_window_closed"));
  await asyncCheck("12:59 not accepted",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:ID_ER,value:3},now:t(12,59),enabled:true}),"response_window_closed"));
  await asyncCheck("input request-id injection denied",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:"../"+ID_ER,value:3},now:t(13),enabled:true}),"invalid_request_id"));
  await asyncCheck("simulated View As response denied",async()=>expectCode(()=>response.submitResponse({db,admin,context:{auth:{uid:"uid301"}},payload:{requestId:ID_ER,value:3,viewAsPreview:true},now:t(13),enabled:true}),"forbidden_preview"));
  await asyncCheck("request proof cannot be client-created",async()=>{const x=fixture();x.records.set(path(ID_CC),{...db.records.get(path(ID_CC)),serverAuthorized:false});await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,40),enabled:true}),"unverified_request");});
  await asyncCheck("recipient disabled after delivery refused",async()=>{const x=fixture();await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});x.records.get("employeeAccessPrincipals/uid101").manuallyDisabled=true;await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,35),enabled:true}),"inactive_recipient");});
  await asyncCheck("chairperson reassignment invalidates recipient",async()=>{const x=fixture();await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});x.records.get("manpowerNeededChairpersons/current").revision=2;await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,35),enabled:true}),"recipient_authority_changed");});
  await asyncCheck("unassigned chairperson skips only that dept",async()=>{const x=fixture();x.records.get("manpowerNeededChairpersons/current").assignments.general_care=null;const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);assert.equal(x.records.has(path(ID_GC)),false);});
  await asyncCheck("missing attestation blocks only impacted service",async()=>{const x=fixture();x.records.delete(`manpowerRosterAttestations/${DATE}_cc`);const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("forged client roster list fails protected digest",async()=>{const x=fixture();x.records.get(`rosterDailyCoverage/${DATE}_cc`).onDutyStaffDay.push({employeeIdNormalized:"401",shift:"day"});const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("forged authority marker never verifies",async()=>{const x=fixture();x.records.get(`manpowerRosterAttestations/${DATE}_cc`).serverAuthorized=false;const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("certified roster without Chair code 9 skips unsafe route",async()=>{const x=fixture();const id=`${DATE}_cc`;x.records.get(`rosterDailyCoverage/${id}`).coverageStaff=[];x.records.set(`manpowerRosterAttestations/${id}`,rosterAuthority.attestationForRoster(x.records.get(`rosterDailyCoverage/${id}`),id,"srv-import-3"));const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("legacy manual calendar cannot override certified imported workweek",async()=>{const x=fixture();x.records.get("manpowerOfficialCalendar/current").days[DATE]="non_workday";const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);});
  await asyncCheck("legacy manual calendar absence cannot revoke certified imported day",async()=>{const x=fixture();delete x.records.get("manpowerOfficialCalendar/current").days[DATE];const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);});
  await asyncCheck("next certified clinic date is not inferred from legacy manual calendar",async()=>{const x=fixture();delete x.records.get("manpowerOfficialCalendar/current").days["2026-10-15"];const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(x.records.has(path(ID_CL)),true);});
  await asyncCheck("legacy forged Booking cannot shadow authoritative dispatcher",async()=>{
    const x=fixture();x.records.set("bookings/untrusted-legacy",{
      status:"Confirmation Sent",employeeIdNormalized:"101",segments:[{from:DATE,to:DATE}],
      periodLabels:[periodLabelForDate(DATE)],createdBy:"Owner"});
    const result=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});
    assert.equal(result.issued,4);assert.equal(x.records.get(path(ID_CC)).recipientKind,"chairperson");
  });
  await asyncCheck("130 untrusted legacy Bookings do not exhaust the protected query",async()=>{
    const x=fixture();for(let i=0;i<130;i++)x.records.set(`bookings/spoof_${i}`,{
      status:"Confirmation Sent",employeeIdNormalized:"101",segments:[{from:DATE,to:DATE}],
      periodLabels:[periodLabelForDate(DATE)]});
    const result=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});
    assert.equal(result.issued,4);
  });
  await asyncCheck("valid entered Booking routes to server-proven Acting",async()=>{const x=fixture();injectBooking(x);const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(x.records.get(path(ID_CC)).recipientKind,"acting");assert.equal(x.records.get(path(ID_CC)).recipientAuthUid,"uid401");});
  await asyncCheck("entered Booking with missing grant blocks CC",async()=>{const x=fixture();injectBooking(x);x.records.delete("manpowerActingDelegations/booking_b1_0");const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);assert.equal(x.records.has(path(ID_CC)),false);});
  await asyncCheck("forged grant server marker blocks Acting",async()=>{const x=fixture();injectBooking(x);x.records.get("manpowerActingDelegations/booking_b1_0").serverAuthorized=false;const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("unregistered Acting blocks notification",async()=>{const x=fixture();injectBooking(x);x.records.get("employees/doc401").authUid="";const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("Absent Acting cannot receive notification",async()=>{const x=fixture();injectBooking(x);x.records.get(`rosterDailyCoverage/${DATE}_cc`).onDutyStaffDay=x.records.get(`rosterDailyCoverage/${DATE}_cc`).onDutyStaffDay.filter(row=>row.employeeIdNormalized!=="401");const id=`${DATE}_cc`;x.records.set(`manpowerRosterAttestations/${id}`,rosterAuthority.attestationForRoster(x.records.get(`rosterDailyCoverage/${id}`),id,"srv-import-3"));const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("Booking cancellation invalidates old Acting response",async()=>{const x=fixture();injectBooking(x);await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});x.records.get("bookings/b1").status="Cancelled";await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid401"}},payload:{requestId:ID_CC,value:5},now:t(13,40),enabled:true}),"recipient_authority_changed");});
  await asyncCheck("Booking date amendment revokes old grant",async()=>{const x=fixture();injectBooking(x);await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});x.records.get("bookings/b1").segments[0].from="2026-10-15";await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid401"}},payload:{requestId:ID_CC,value:5},now:t(13,40),enabled:true}),"recipient_authority_changed");});
  await asyncCheck("Booking revision mismatch suppresses dispatch",async()=>{const x=fixture();injectBooking(x);x.records.get("bookings/b1").manpowerDelegationRevision=2;const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("Conflicting Acting candidates fail closed",async()=>{const x=fixture();injectBooking(x);injectBooking(x,"b2","402");const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);assert.equal(x.records.has(path(ID_CC)),false);});
  await asyncCheck("Non-absence Event never grants Acting",async()=>{const x=fixture();x.records.set("shiftEvents/e1",{employeeIdNormalized:"101",eventType:"code_change",status:"operation_closed",startDate:DATE,endDate:DATE,shift:"day",affectedDates:[DATE]});const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(x.records.get(path(ID_CC)).recipientKind,"chairperson");});
  await asyncCheck("Day-only absence Night event doesn't revoke DAY availability",async()=>{const x=fixture();x.records.set("shiftEvents/e1",{employeeIdNormalized:"101",eventType:"sick_leave",status:"operation_closed",startDate:DATE,endDate:DATE,shift:"night",affectedDates:[DATE]});const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);});
  await asyncCheck("Real DAY absence without Acting proof blocks CC",async()=>{const x=fixture();x.records.set("shiftEvents/e1",{employeeIdNormalized:"101",eventType:"sick_leave",status:"operation_closed",startDate:DATE,endDate:DATE,shift:"day",affectedDates:[DATE]});const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("Event authorized Acting receives instead of absent chair",async()=>{const x=fixture();x.records.set("shiftEvents/e1",{employeeIdNormalized:"101",eventType:"sick_leave",status:"operation_closed",startDate:DATE,endDate:DATE,shift:"day",affectedDates:[DATE],manpowerDelegationRevision:1});x.records.set("manpowerActingDelegations/event_e1_0",{schemaVersion:1,serverAuthorized:true,createdByAuthUid:"owner_uid",department:"critical_care",chairpersonEmployeeId:"101",actingEmployeeId:"401",actingEmployeeDocumentId:"doc401",sourceType:"event",sourceId:"e1",sourceRevision:1,segmentIndex:0,startDate:DATE,endDate:DATE,revoked:false});const id=`${DATE}_cc`;x.records.get(`rosterDailyCoverage/${id}`).onDutyStaffDay.push({employeeIdNormalized:"401",shift:"day",shiftCode:"DS"});x.records.set(`manpowerRosterAttestations/${id}`,rosterAuthority.attestationForRoster(x.records.get(`rosterDailyCoverage/${id}`),id,"srv-import-2"));const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(x.records.get(path(ID_CC)).recipientAuthUid,"uid401");});
  await asyncCheck("cancelled Booking without Event returns to verified Chair",async()=>{const x=fixture();injectBooking(x);x.records.get("bookings/b1").status="Cancelled";const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(x.records.get(path(ID_CC)).recipientKind,"chairperson");});
  await asyncCheck("client injected roster employee cannot forge signed authority",async()=>{const x=fixture();x.records.get(`rosterDailyCoverage/${DATE}_admin`).coverageStaff.push({employeeIdNormalized:"401",shift:"day"});const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(x.records.get(path(ID_CC)).recipientAuthUid,"uid101");});
  await asyncCheck("an expired employee access suppresses notification",async()=>{const x=fixture();x.records.get("employees/doc101").effectiveAccessActive=false;const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);});
  await asyncCheck("saved target mismatch cannot be accepted",async()=>{const x=fixture();await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});x.records.get(path(ID_CC)).service="general_care";await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:3},now:t(13,45),enabled:true}),"target_mismatch");});
  await asyncCheck("pre-existing immutable audit blocks a replayed mutation",async()=>{const x=fixture();await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});x.records.set(`manpowerNeededAuditLogs/response_${ID_CC}`,{actor:"tampered"});await expectCode(()=>response.submitResponse({db:x,admin,context:{auth:{uid:"uid101"}},payload:{requestId:ID_CC,value:0},now:t(13,45),enabled:true}),"audit_conflict");assert.equal(x.records.get(path(ID_CC)).response,null);});
  await asyncCheck("Invalid source query bound blocks entire transaction",async()=>{const x=fixture();for(let i=0;i<=dispatch.QUERY_LIMIT;i++) x.records.set(`shiftEvents/e${i}`,{employeeIdNormalized:"999",eventType:"code_change",status:"operation_closed",startDate:DATE,endDate:DATE,shift:"day",affectedDates:[DATE]});await expectCode(()=>dispatch.issueRequests({db:x,admin,now:t(13),enabled:true}),"scope_limit_exceeded");assert.equal(x.stats.writes,0);});
  await asyncCheck("Never creates a duplicate notification if request absent",async()=>{const x=fixture();const c=dispatch.notificationForRequest({slot:cycle.plan1300({calendar:require("../functions/shared/domain/manpowerImportedWorkweek").fromImportedRosterSchedule(DATE),now:t(13)}).slots[0],recipient:{kind:"chairperson",authUid:"uid101",employeeId:"101",employeeDocumentId:"doc101",configRevision:1},admin});x.records.set(`notifications/${c.id}`,c.document);const r=await dispatch.issueRequests({db:x,admin,now:t(13),enabled:true});assert.equal(r.issued,3);assert.equal(x.records.has(path(ID_CC)),false);});
  check("same Chairperson is 2 Ambulatory notifications",()=>{assert.notEqual(db.records.get(path(ID_ER)).targetId,db.records.get(path(ID_CL)).targetId);});
  check("no Staff Request path or role mutation written",()=>assert.ok(![...db.records.keys()].some(k=>k.includes("staffRequests/") || k.startsWith("employeeRoles/"))));
  check("Firestore denies direct roster-attestation access",()=>{
    const rules=require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../firestore.rules"),"utf8");
    assert.match(rules,/match \/manpowerRosterAttestations\/\{document=\*\*\} \{\s*allow read, write: if false;/);
    assert.match(rules,/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  });
  check("OneDrive server import signs matching roster alongside write",()=>{
    const src=require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../functions/rosterSync.js"),"utf8");
    assert.ok(src.includes("rosterAuthority.attestationForRoster(summary,id,importId)"));
    assert.ok(src.includes("const certified = rosterAuthority.KEYS.includes(rosterType) && !!importId;"));assert.ok(src.includes("writer.setPair(rosterRef, record"));
  });
  check("local candidate keeps production dispatch and reply DISABLED",()=>{
    const source=require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../functions/index.js"),"utf8");
    assert.match(source,/MANPOWER_OPERATIONAL_RELEASE_ENABLED = isReleaseEnvironmentEnabled\(\);/);
    assert.match(source,/enabled: MANPOWER_OPERATIONAL_RELEASE_ENABLED/);
  });
  check("client requires independently verified operational runtime",()=>{
    const fs=require("node:fs"),path=require("node:path");
    const source=fs.readFileSync(path.resolve(__dirname,"../app/OperationsDashboardScreen.tsx"),"utf8");
    assert.match(source,/const enableManpowerCoverage = MANPOWER_DASHBOARD_ENABLED && MANPOWER_OPERATIONAL_UI_ENABLED/);
    assert.match(source,/session.verificationStatus === 'verified' && !session.isShowcaseActive/);
  });
  console.log(`MANPOWER OPERATIONAL TRANSACTION: ${checks}/${checks} PASS`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
