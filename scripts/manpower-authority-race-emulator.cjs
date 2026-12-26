'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
if(!process.env.GCLOUD_PROJECT?.startsWith('demo-')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local synthetic Emulator only');
const admin=require('../functions/node_modules/firebase-admin'),functions=require('../functions/node_modules/firebase-functions');
const {createManpowerOfficialCalendarHandler}=require('../functions/manpowerOfficialCalendar');
const {createManpowerVacationBookingMutationHandler}=require('../functions/manpowerVacationBookingMutation');
const app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'authority-race'),db=app.firestore(),results=[];
const principal={uid:'owner',employeeDocumentId:'7838',employeeId:'7838',role:'owner',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true};
async function main(){
 for(const mutation of [{manuallyDisabled:true},{role:'employee'},{employeeId:'9999'},{accessEndsAt:admin.firestore.Timestamp.fromMillis(1)}])for(const target of ['calendar-approve','calendar-delivery','booking-create','booking-amend','booking-confirm','booking-cancel']){
  const name=target+' revocation '+Object.keys(mutation)[0];
  try{
   await db.doc('employeeAccessPrincipals/owner').set(principal);
   await db.doc('bookings/synthetic').set({manpowerBookingManaged:true,manpowerDelegationRevision:1,createdByAuthUid:'owner',status:'Confirmation Sent',segments:[],employeeId:'701'});
   await db.doc('manpowerOfficialCalendar/current').set({schemaVersion:1,status:'approved',revision:1,approvedByAuthUid:'owner',days:{'2026-10-16':'workday'},manpowerDeliveryEnabled:false});
   const beforeCalendar=await db.doc('manpowerOfficialCalendar/current').get(),beforeBooking=(await db.doc('bookings/synthetic').get()).data();
   let raced=false;
   const database={collection:name=>db.collection(name),runTransaction:async fn=>{
    assert.equal(raced,false);raced=true;
    await db.doc('employeeAccessPrincipals/owner').update(mutation);
    return db.runTransaction(fn);
   }};
   const handler=target.startsWith('calendar')?createManpowerOfficialCalendarHandler({db:database,admin,functions}):createManpowerVacationBookingMutationHandler({db:database,admin,functions});
   const payload=target.startsWith('calendar')?{action:target==='calendar-approve'?'approve':'set_delivery',expectedRevision:1,days:{'2026-10-17':'workday'},enabled:true,confirmDelivery:true}
    :{action:target.slice(8),bookingId:'synthetic',expectedRevision:1,employeeDocumentId:'synthetic-chair',segments:[{from:'2026-10-16',to:'2026-10-17',vacationType:'Annual'}],actingEmployeeDocumentIds:['synthetic-acting']};
   await assert.rejects(()=>handler(payload,{auth:{uid:'owner'}}),e=>e.code==='permission-denied');
   assert.equal(raced,true);assert.deepEqual((await db.doc('bookings/synthetic').get()).data(),beforeBooking);
   assert.deepEqual((await db.doc('manpowerOfficialCalendar/current').get()).data(),beforeCalendar.data());
   assert.equal((await db.collection('manpowerOfficialCalendarAudits').get()).size,0);
   assert.equal((await db.collection('manpowerNeededAuditLogs').get()).size,0);
   results.push({name,pass:true});
  }catch(e){results.push({name,pass:false,error:e.stack});}
 }
 console.log(JSON.stringify(results,null,2));if(results.some(r=>!r.pass))process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(process.env.DUTYSYNC_AUTH_RACE_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_AUTH_RACE_EVIDENCE,JSON.stringify(results,null,2));await app.delete();});
