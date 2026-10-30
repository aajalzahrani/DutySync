'use strict';
const assert=require('node:assert/strict');
const {rebuildManagerScopeIndex}=require('../functions/accessPrincipal');
const native=require('../app/notifications/manpowerNativeActionPolicy');
async function main(){
  const input={actionIdentifier:native.NUMERIC_ACTION,userText:'0',requestId:'2026-10-16_NIGHT_critical_care',manpowerService:'critical_care',notificationId:'synthetic'};
  const now=Date.parse('2026-10-16T13:30:00+03:00');
  assert.equal(native.parseNativeReply(input,now).value,0);
  for(const date of ['2026-99-99','2026-02-31','2026-00-00'])assert.equal(native.parseNativeReply({...input,requestId:date+'_NIGHT_critical_care'},now),null);
  assert.equal(native.parseNativeReply(input,Date.parse('2026-10-16T16:00:00+03:00')),null);
  assert.equal(native.parseNativeReply({...input,manpowerService:'general_care',requestId:'2026-10-16_NIGHT_general_care',userText:'1'},now),null);
  assert.equal(native.parseNativeReply({...input,manpowerService:'general_care',requestId:'2026-10-16_NIGHT_general_care',userText:'2'},now).value,2);
  let size=2,writes=0,limit=0;let docs=[{id:'one'},{id:'two'}];
  const query={where(){return this;},limit(value){limit=value;return this;},doc(){return{};}};
  const db={collection:()=>query,runTransaction:fn=>fn({get:async ref=>ref===query?{size,docs}:{exists:false},set:()=>{writes++;}})};
  const admin={firestore:{FieldValue:{serverTimestamp:()=>0}}};
  assert.equal((await rebuildManagerScopeIndex({db,admin,managerEmployeeId:'manager'})).members,2);assert.equal(limit,2001);assert.equal(writes,1);
  size=2001;await assert.rejects(()=>rebuildManagerScopeIndex({db,admin,managerEmployeeId:'manager'}),e=>e.code==='resource-exhausted');assert.equal(writes,1);
  size=1000;docs=Array.from({length:size},(_,i)=>({id:'x'.repeat(900)+i}));
  await assert.rejects(()=>rebuildManagerScopeIndex({db,admin,managerEmployeeId:'manager'}),e=>e.code==='resource-exhausted');assert.equal(writes,1);
  console.log('PASS Native zero/GC floor/deadline/impossible-date boundaries and bounded complete-only manager scope rebuild');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
