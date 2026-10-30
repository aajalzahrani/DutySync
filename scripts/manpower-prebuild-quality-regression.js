"use strict";
/** Regression tests built separately from the original 356 legacy assertions.
 * Deliberately fail against v0.6.0; no live Firebase/credentials are used.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {protectedBookingPeriodLabels} = require("../functions/shared/domain/manpowerBookingActingPlan");
const {periodLabelForDate} = require("../functions/shiftEventMutation");
const {absenceSources} = require("../functions/shared/domain/manpowerRoutingSnapshot");
const {rosterRepairRequired} = require("../functions/shared/domain/manpowerRosterImportRepair");
const rosterAuthority = require("../functions/shared/domain/manpowerRosterAuthority");
const {createBoundedBatchWriter} = require("../functions/rosterImportBatchWriter");
const dispatcher = require("../functions/manpowerOperationalDispatcher");
const policy = require("../functions/shared/domain/manpowerNeededPolicy");
let passed = 0;
let failed = 0;
const tests = [];
function test(label,fn){tests.push({label,fn});}
function sampleRoster() { return {date:"2026-10-14",rosterType:"cc",summaryHash:"HASH",onDutyStaffDay:[{employeeIdNormalized:"101",shift:"day",shiftCode:"D1"}],coverageStaff:[]}; }
const bookingDate = "2026-10-14";
function b(data){return {id:"booking-id",data:{employeeIdNormalized:"101",status:"Confirmation Sent",segments:[{from:bookingDate,to:bookingDate}],...data}};}
function testAbsence(booking){return absenceSources({events:[],bookings:[booking],employeeId:"101",dateKey:bookingDate});}
function mockBatchDb() {
 const commits=[];
 return {commits,db:{batch(){const rows=[];return {set:(ref,data)=>rows.push({id:ref.id,data}),delete:(ref)=>rows.push({id:ref.id,deleted:true}),async commit(){commits.push(rows.slice());}};}}};
}
function ref(id){return {id,path:`documents/${id}`};}

test("Q01 protected Booking labels derived from first-day exact server period",()=>{
 const list=protectedBookingPeriodLabels([{from:"2026-10-16",to:"2026-10-18"}]);
 assert.ok(list.includes(periodLabelForDate("2026-10-16")));
});
test("Q01 spans multiple schedule periods without missing intermediate ones",()=>{
 const first="2026-10-01",last="2026-12-07";
 const labels=protectedBookingPeriodLabels([{from:first,to:last}]);
 for(let i=0;i<68;i++)assert.ok(labels.includes(periodLabelForDate(new Date(Date.parse(first)+i*86400000).toISOString().slice(0,10))));
});
test("Q01 independent segments across year rollover",()=>{
 const labels=protectedBookingPeriodLabels([{from:"2026-12-30",to:"2027-01-06"},{from:"2027-03-30",to:"2027-04-03"}]);
 for(const d of ["2026-12-30","2027-01-01","2027-01-06","2027-03-30","2027-04-03"])assert.ok(labels.includes(periodLabelForDate(d)));
});
test("Q01 rejects impossible date and reversed interval",()=>{
 assert.throws(()=>protectedBookingPeriodLabels([{from:"2026-02-31",to:"2026-03-01"}]));
 assert.throws(()=>protectedBookingPeriodLabels([{from:"2026-10-19",to:"2026-10-18"}]));
});
test("Q01 rejects excessive segment count and long segment",()=>{
 assert.throws(()=>protectedBookingPeriodLabels(Array.from({length:17},()=>({from:"2026-10-14",to:"2026-10-14"}))));
 assert.throws(()=>protectedBookingPeriodLabels([{from:"2026-01-01",to:"2027-02-01"}]));
});
test("Q02 untrusted legacy Booking does not suppress Chairperson",()=>{
 assert.equal(testAbsence(b({})).length,0);
});
test("Q02 legacy Booking fabricated for Chairperson remains untrusted even with unrelated fields",()=>{
 assert.equal(testAbsence(b({periodLabels:[periodLabelForDate(bookingDate)],createdBy:"Owner",isConfirmed:true})).length,0);
});
test("Q02 protected flag alone with missing server actor is insufficient",()=>{
 assert.equal(testAbsence(b({manpowerBookingManaged:true,manpowerDelegationRevision:1})).length,0);
});
test("Q02 authenticated server-managed Booking is an eligible absence",()=>{
 assert.equal(testAbsence(b({manpowerBookingManaged:true,manpowerDelegationRevision:1,createdByAuthUid:"verified-owner"})).length,1);
});
test("Q02 amended server revision stays absent while stale grant is revoked separately",()=>{
 assert.equal(testAbsence(b({manpowerBookingManaged:true,manpowerDelegationRevision:2,createdByAuthUid:"verified-owner"})).length,1);
});
test("Q02 cancelled protected Booking immediately ceases to be absence",()=>{
 assert.equal(testAbsence(b({manpowerBookingManaged:true,manpowerDelegationRevision:1,createdByAuthUid:"verified-owner",status:"Cancelled"})).length,0);
});
test("Q02 dispatch query excludes untrusted Bookings before array query limit",()=>{
 const src=fs.readFileSync(path.resolve(__dirname,"../functions/manpowerOperationalDispatcher.js"),"utf8");
 assert.ok(/where\("manpowerBookingManaged","==",true\)/.test(src));
 assert.ok(/where\("periodLabels","array-contains",periodLabelForDate\(requestDate\)\)/.test(src));
});
test("Q02 index matches the exact protected Booking query",()=>{
 const indexes=require("../firestore.indexes.json").indexes;
 assert.ok(indexes.some((index)=>index.collectionGroup==="bookings"&&index.queryScope==="COLLECTION"&&index.fields.length===2&&index.fields[0].fieldPath==="manpowerBookingManaged"&&index.fields[0].order==="ASCENDING"&&index.fields[1].fieldPath==="periodLabels"&&index.fields[1].arrayConfig==="CONTAINS"));
});
test("Q02 Firestore legacy client cannot forge managed Booking flag or revision",()=>{
 const rules=fs.readFileSync(path.resolve(__dirname,"../firestore.rules"),"utf8");
 const section=rules.split("match /bookings/{bookingId}")[1].split("match /{collectionId}")[0];
 assert.ok(section.includes("!request.resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision'])"));
 assert.ok(section.includes("!resource.data.keys().hasAny(['manpowerBookingManaged', 'manpowerDelegationRevision'])"));
 assert.ok(rules.includes("collectionId != 'bookings'"));
});
test("Q03 unchanged certified roster requires no re-import write",()=>{
 const old=sampleRoster();const id="2026-10-14_cc";const att=rosterAuthority.attestationForRoster(old,id,"backend-import");
 assert.equal(rosterRepairRequired({oldRoster:old,newRoster:structuredClone(old),attestation:att,rosterId:id,certified:true}),false);
});
test("Q03 modified staffing with unchanged summary hash forces repair",()=>{
 const old=sampleRoster(),incoming=sampleRoster();old.onDutyStaffDay.push({employeeIdNormalized:"999",shift:"day"});
 assert.equal(old.summaryHash,incoming.summaryHash);
 assert.equal(rosterRepairRequired({oldRoster:old,newRoster:incoming,rosterId:"2026-10-14_cc",certified:true}),true);
});
test("Q03 missing or stale backend proof forces repair even when staffing matches",()=>{
 const old=sampleRoster(),incoming=sampleRoster(),id="2026-10-14_cc";
 assert.equal(rosterRepairRequired({oldRoster:old,newRoster:incoming,rosterId:id,certified:true}),true);
 const bad={...rosterAuthority.attestationForRoster(old,id,"import"),digest:"bad"};
 assert.equal(rosterRepairRequired({oldRoster:old,newRoster:incoming,attestation:bad,rosterId:id,certified:true}),true);
});
test("Q03 changed imported summaryHash requires repair",()=>{
 const old=sampleRoster(),incoming=sampleRoster();incoming.summaryHash="NEW";
 assert.equal(rosterRepairRequired({oldRoster:old,newRoster:incoming,certified:true}),true);
});
test("Q03 old import with no certification remains unchanged when identical",()=>{
 const old=sampleRoster();assert.equal(rosterRepairRequired({oldRoster:old,newRoster:sampleRoster(),certified:false}),false);
});
test("Q03 bounded batch writer reserves roster and digest together at batch boundary",async()=>{
 const {commits,db}=mockBatchDb();const writer=createBoundedBatchWriter({db,maxOperations:3});
 await writer.set(ref("previous"),{a:1});
 await writer.setPair(ref("roster"),{value:1},{merge:false},ref("proof"),{digest:"x"},{merge:false});
 await writer.setPair(ref("roster2"),{value:2},{merge:false},ref("proof2"),{digest:"y"},{merge:false});
 await writer.flush();assert.deepEqual(commits.map(x=>x.map(r=>r.id)),[["previous","roster","proof"],["roster2","proof2"]]);
});
test("Q03 oversized pair fails closed without partial write",async()=>{
 const {commits,db}=mockBatchDb();const writer=createBoundedBatchWriter({db,maxOperations:1});
 await assert.rejects(()=>writer.setPair(ref("roster"),{a:1},{merge:false},ref("proof"),{digest:"x"},{merge:false}));
 await writer.flush();assert.equal(commits.length,0);
});
test("Q03 importer uses central repair oracle and queues atomic pair",()=>{
 const src=fs.readFileSync(path.resolve(__dirname,"../functions/rosterSync.js"),"utf8");
 assert.ok(src.includes("rosterRepairRequired({oldRoster,newRoster:summary"));
 assert.ok(src.includes("await writer.setPair(rosterRef, record"));
});
test("Q04 Clinics notification reflects certified target date, not assumed tomorrow",()=>{
 const target=policy.createTarget({service:"ambulatory_clinics",dateKey:"2026-10-18",shift:"CLINIC"});
 const slot={requestDate:"2026-10-14",target,deliverySlot:{dateKey:"2026-10-14",shift:"DAY"}};
 const recipient={kind:"chairperson",employeeId:"101",employeeDocumentId:"doc101",authUid:"uid101",configRevision:1};
 const admin={firestore:{FieldValue:{serverTimestamp:()=>"SERVER_TIME"}}};
 const item=dispatcher.notificationForRequest({slot,recipient,admin});
 const msg=JSON.stringify(item.document);
 assert.ok(msg.includes("2026-10-18"),msg);
 assert.ok(!msg.toLowerCase().includes("tomorrow"));
});

(async()=>{
 for(const {label,fn} of tests){try{await fn();passed++;console.log("PASS",label);}catch(e){failed++;console.error("FAIL",label,e);}}
 console.log(`MANPOWER INDEPENDENT QUALITY REGRESSION: ${passed}/${tests.length} ${failed?"FAIL":"PASS"}`);
 if(failed)process.exitCode=1;
})();
