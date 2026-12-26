"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createManpowerVacationBookingMutationHandler, normalizeSegments, safeId } = require("../functions/manpowerVacationBookingMutation");
const { validateStoredDelegation, BOOKING } = require("../functions/shared/domain/manpowerActingAuthority");
class HttpsError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
const config = { revision:1, assignments:{ critical_care:null, general_care:{employeeId:"302",employeeDocumentId:"chairGC",fullName:"Chair GC"}, ambulatory:null } };
const staff = (id, empId, name) => ({employeeId:empId, employeeIdNormalized:empId,fullName:name,authUid:`uid-${id}`,isActive:true,staffActive:true,accessApproved:true,manuallyDisabled:false,effectiveAccessActive:true,role:"employee",effectivePersonType:"staff"});
const principal = (role="owner") => ({uid:"owneruid",role,employeeId:"901",isActive:true,accessApproved:true,manuallyDisabled:false,sourceAccessRequired:false,legacyAccessAllowed:true});
const segment = {vacationType:"Annual Leave",from:"2026-10-16",to:"2026-10-18"};
const calls = [];
function harness({ actor = principal(), rows = {}, uid="owneruid" } = {}) {
  const documents = new Map([
    ["employeeAccessPrincipals/owneruid", actor],
    ["employees/chairGC", staff("chairGC","302","Chair GC")],
    ["employeeAccessPrincipals/uid-chairGC",{uid:"uid-chairGC",employeeId:"302",employeeDocumentId:"chairGC",role:"employee",isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true}],
    ["employees/actingA",staff("actingA","811","Acting A")],
    ["employees/actingB",staff("actingB","812","Acting B")],
    ["manpowerNeededChairpersons/current",config],
  ]);
  for (const [k,v] of Object.entries(rows)) { if(v===null) documents.delete(k); else documents.set(k,v); }
  let serial=0, committed=[];
  const db = { collection(name){return {doc(id){const safe=id||`generated${++serial}`;return {id:safe,path:`${name}/${safe}`,async get(){const row=documents.get(`${name}/${safe}`);calls.push(["direct-read",`${name}/${safe}`]);return {id:safe,exists:!!row,data:()=>row};}};}}},
    async runTransaction(fn){let writeStarted=false;const pending=[];
      const txn={
        async get(ref){assert.equal(writeStarted,false,"All reads before writes");calls.push(["read",ref.path]);const item=documents.get(ref.path);return {id:ref.id,exists:!!item,data:()=>item};},
        create(ref, data){writeStarted=true;pending.push({kind:"create",path:ref.path,data});},
        update(ref, data){writeStarted=true;pending.push({kind:"update",path:ref.path,data});},
      };
      const result=await fn(txn);for(const w of pending){const old=documents.get(w.path);if(w.kind==="create"){assert(!old,`duplicate ${w.path}`);documents.set(w.path,w.data);}else{assert(old,`missing ${w.path}`);documents.set(w.path,{...old,...w.data});}committed.push(w);}return result;
    }};
  const admin={firestore:{FieldValue:{serverTimestamp:()=>"SERVER_TIME"}}};
  const handler=createManpowerVacationBookingMutationHandler({functions:{https:{HttpsError}},admin,db});
  return {documents,handler,committed:()=>committed,context:{auth:{uid}}};
}
const input=(values={})=>({ action:"create",employeeDocumentId:"chairGC", segments:[segment,{vacationType:"Annual Leave",from:"2026-10-22",to:"2026-10-23"}],actingEmployeeDocumentIds:["actingA","actingB"],officialSystemEntryDeadline:"2026-10-25",...values });
const test=(name,fn)=>tests.push({name,fn});const tests=[];
const code=async(promise,c)=>assert.rejects(promise,e=>e.code===c);
test("valid signed in Owner creates protected booking + 2 grants + one notification atomically",async()=>{const h=harness();const r=await h.handler(input(),h.context);assert.equal(r.ok,true);assert.equal(r.segmentCount,2);assert.equal(h.committed().length,4);const b=h.documents.get(`bookings/${r.bookingId}`);assert.equal(b.manpowerBookingManaged,true);assert.equal(b.manpowerDelegationRevision,1);assert.equal(b.employeeName,"Chair GC");assert.equal(b.totalDays,5);assert(Array.isArray(b.periodLabels) && b.periodLabels.length>0);
  const {periodLabelForDate}=require("../functions/shiftEventMutation");
  for(const day of ["2026-10-16","2026-10-18","2026-10-22","2026-10-23"])assert(b.periodLabels.includes(periodLabelForDate(day)));
  assert(!("manpowerActing" in b));});
test("separate Acting per booking segment is server-proven",async()=>{const h=harness();const r=await h.handler(input(),h.context);const b=h.documents.get(`bookings/${r.bookingId}`);const grants=[h.documents.get(`manpowerActingDelegations/booking_${r.bookingId}_0`),h.documents.get(`manpowerActingDelegations/booking_${r.bookingId}_1`)];assert.deepEqual(grants.map(g=>g.actingEmployeeId),["811","812"]);assert(validateStoredDelegation({config,delegation:grants[0],source:b,sourceType:BOOKING,sourceId:r.bookingId,targetDate:"2026-10-17",targetShift:"day"}));assert.equal(validateStoredDelegation({config,delegation:grants[0],source:b,sourceType:BOOKING,sourceId:r.bookingId,targetDate:"2026-10-22",targetShift:"day"}),null);});
test("one department config read and two distinct acting reads",async()=>{calls.length=0;const h=harness();await h.handler(input(),h.context);assert.equal(calls.filter(x=>x[1]==="manpowerNeededChairpersons/current").length,1);assert.equal(calls.filter(x=>x[1]==="employees/actingA").length,1);assert.equal(calls.filter(x=>x[1]==="employees/actingB").length,1);});
test("reused Acting for segments avoids repeated employee reads",async()=>{calls.length=0;const h=harness();await h.handler(input({actingEmployeeDocumentIds:["actingA","actingA"]}),h.context);assert.equal(calls.filter(x=>x[1]==="employees/actingA").length,1);});
test("confirmation keeps effective acting source revision",async()=>{const h=harness();const r=await h.handler(input(),h.context);await h.handler({action:"confirm",bookingId:r.bookingId},h.context);const b=h.documents.get(`bookings/${r.bookingId}`);assert.equal(b.status,"Confirmed");assert.equal(b.manpowerDelegationRevision,1);assert.equal(h.committed().length,6);});
test("repeat confirmation is no-op write",async()=>{const h=harness();const r=await h.handler(input(),h.context);await h.handler({action:"confirm",bookingId:r.bookingId},h.context);const n=h.committed().length;const retry=await h.handler({action:"confirm",bookingId:r.bookingId},h.context);assert.equal(retry.changed,false);assert.equal(h.committed().length,n);});
test("cancellation invalidates grant without duplicate grant writes",async()=>{const h=harness();const r=await h.handler(input(),h.context);const b=h.documents.get(`bookings/${r.bookingId}`),grant=h.documents.get(`manpowerActingDelegations/booking_${r.bookingId}_0`);assert(validateStoredDelegation({config,delegation:grant,source:b,sourceType:BOOKING,sourceId:r.bookingId,targetDate:"2026-10-17",targetShift:"day"}));await h.handler({action:"cancel",bookingId:r.bookingId},h.context);const updated=h.documents.get(`bookings/${r.bookingId}`);assert.equal(updated.status,"Cancelled");assert.equal(validateStoredDelegation({config,delegation:grant,source:updated,sourceType:BOOKING,sourceId:r.bookingId,targetDate:"2026-10-17",targetShift:"day"}),null);assert.equal(h.committed().filter(w=>w.path.startsWith("manpowerActingDelegations/")).length,2);});
test("cancelled booking cannot revive or confirm",async()=>{const h=harness();const r=await h.handler(input(),h.context);await h.handler({action:"cancel",bookingId:r.bookingId},h.context);await code(()=>h.handler({action:"confirm",bookingId:r.bookingId},h.context),"failed-precondition");});
test("anonymous denied before any read",async()=>{calls.length=0;const h=harness({uid:""});await code(()=>h.handler(input(),h.context),"unauthenticated");assert.equal(calls.length,0);});
test("Operation permitted",async()=>{const h=harness({actor:principal("operation")});assert.equal((await h.handler(input(),h.context)).ok,true);});
test("Line Manager cannot appoint Acting",async()=>{const h=harness({actor:principal("line_manager")});await code(()=>h.handler(input(),h.context),"permission-denied");});
test("revoked access cannot appoint",async()=>{const h=harness({actor:{...principal(),accessApproved:false}});await code(()=>h.handler(input(),h.context),"permission-denied");});
test("missing primary employee denied",async()=>{const h=harness({rows:{"employees/chairGC":null}});await code(()=>h.handler(input(),h.context),"failed-precondition");});
test("another employee cannot be treated as chairperson",async()=>{const h=harness();await code(()=>h.handler(input({employeeDocumentId:"actingA"}),h.context),"failed-precondition");});
test("inactive Acting cannot be appointed",async()=>{const h=harness({rows:{"employees/actingA":{...staff("actingA","811","Acting A"),isActive:false}}});await code(()=>h.handler(input(),h.context),"invalid-argument");});
test("self Acting selection denied",async()=>{const h=harness();await code(()=>h.handler(input({actingEmployeeDocumentIds:["chairGC","chairGC"]}),h.context),"invalid-argument");});
test("no missing segment Acting",async()=>{const h=harness();await code(()=>h.handler(input({actingEmployeeDocumentIds:["actingA"]}),h.context),"invalid-argument");});
test("no booking with invalid date",async()=>{const h=harness();await code(()=>h.handler(input({segments:[{...segment,from:"2026-02-31"}],actingEmployeeDocumentIds:["actingA"]}),h.context),"invalid-argument");});
test("no booking with reversed date",async()=>{const h=harness();await code(()=>h.handler(input({segments:[{...segment,from:"2026-10-20",to:"2026-10-19"}],actingEmployeeDocumentIds:["actingA"]}),h.context),"invalid-argument");});
test("no arbitrary forged fields from client",async()=>{const h=harness();const r=await h.handler(input({employeeName:"Forged",manpowerDelegationRevision:9876,role:"owner"}),h.context);const b=h.documents.get(`bookings/${r.bookingId}`);assert.equal(b.employeeName,"Chair GC");assert.equal(b.manpowerDelegationRevision,1);assert(!("role" in b));});
test("malformed booking id refused",async()=>{const h=harness();await code(()=>h.handler({action:"cancel",bookingId:"../../x"},h.context),"invalid-argument");});
test("non-protected old booking cannot use privileged endpoint",async()=>{const h=harness({rows:{"bookings/legacy":{status:"Confirmation Sent",employeeId:"302"}}});await code(()=>h.handler({action:"cancel",bookingId:"legacy"},h.context),"permission-denied");});
test("other Booking paths retain R3 scoped compatibility without wildcard grants",()=>{const s=fs.readFileSync(path.join(__dirname,"../firestore.rules"),"utf8");assert(/match \/bookings\/\{bookingId\}/.test(s));assert.equal(require('./helpers/r3-rules-consistency-review.cjs').excludesCollection(s,'bookings'),true);assert(s.includes("!resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision'])"));});
test("no direct-write path can set protected flag",()=>{const s=fs.readFileSync(path.join(__dirname,"../firestore.rules"),"utf8");const block=s.slice(s.indexOf('match /bookings/{bookingId}'),s.indexOf('match /bookings/{bookingId}')+2400);assert(block.includes('allow create: if rehearsalScope(request.resource.data.employeeId)'));assert(block.includes("!request.resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision'])"));});
test("date normalization roundtrip",()=>{assert.equal(normalizeSegments([segment]).totalDays,3);assert.throws(()=>normalizeSegments([{...segment,from:"2026-02-29"}]));});
test("unsafe IDs denied without truncation",()=>{assert.equal(safeId("../foo"),"");assert.equal(safeId("x".repeat(181)),"");});
(async()=>{let pass=0;for(const t of tests){try{await t.fn();pass++;console.log("PASS "+t.name)}catch(e){console.error("FAIL "+t.name,e);process.exitCode=1;}}console.log(`MANPOWER PROTECTED BOOKING: ${pass}/${tests.length} ${pass===tests.length?"PASS":"FAIL"}`);if(pass!==tests.length)process.exitCode=1;})();
