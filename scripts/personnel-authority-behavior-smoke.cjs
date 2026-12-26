'use strict';
const assert=require('node:assert/strict');
const {createPersonnelFilePlatform}=require('../functions/personnelFilePlatform');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
async function main(){
  let role='employee',code='9Q',active=true;
  const db={collection(name){return{doc(id){return{get:async()=>({exists:name==='rosterDailyCoverage'&&id.endsWith('_admin'),data:()=>({rosterType:'admin',onDutyStaffDay:[{employeeId:'9001',shiftCode:code}]})})};},where(){return{limit(){return{get:async()=>({docs:[],size:0})};}};}};}};
  const api=createPersonnelFilePlatform({db,admin:{firestore:{FieldValue:{serverTimestamp:()=>0}}},
    functionsV1:{firestore:{document:()=>({onUpdate:()=>null})}},HttpsError,
    resolveAuthenticatedEmployee:async()=>({id:'9001',data:{employeeId:'9001',role}}),normalizeRole:v=>v,
    canonicalEmployeeId:v=>String(v),evaluateEmployeeAccess:()=>({allowed:active}),todayIsoRiyadh:()=> '2026-10-16'});
  const resolve=payload=>api.helpers.resolveControlActor(payload,{auth:{uid:'synthetic'}});
  assert.equal((await resolve({})).accessReason,'duty_9q');
  code='D1';await assert.rejects(()=>resolve({role:'owner',shiftCode:'9Q'}),e=>e.code==='permission-denied');
  for(role of ['owner','operation','line_manager'])assert.equal((await resolve({})).accessReason,role);
  role='employee';code='9Q';active=false;await assert.rejects(()=>resolve({}),e=>e.code==='permission-denied');
  active=true;code='9Q';assert.equal((await resolve({})).employeeId,'9001');
  console.log('PASS Personnel actual resolver: server 9Q, off-duty spoof denial, three management roles, inactive denial, restored duty');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
