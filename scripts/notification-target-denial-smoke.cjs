'use strict';
const assert = require('node:assert/strict');
const {productionModule} = require('./helpers/production-source-harness.cjs');
const lifecycle = productionModule('app/notifications/notificationLifecycle.ts', {});
let reads = 0, answer;
const {validateNotificationTarget} = productionModule('app/notifications/notificationTargetValidation.ts', {
  'firebase/firestore': {doc: (_db, collection, id) => ({collection, id}), getDoc: async () => {
    reads++;
    if (answer instanceof Error) throw answer;
    return answer;
  }},
  '../firebaseConfig': {db: {}},
  './notificationLifecycle': lifecycle,
});
const target = {authorized:true,entityCollection:'bookings',entityId:'synthetic-booking'};
let passed = 0;
async function test(name, fn) {await fn();passed++;console.log('PASS '+name);}
async function main() {
  await test('Unauthorized routes cannot perform a record read', async () => {
    reads=0;assert.equal(await validateNotificationTarget({...target,authorized:false},'S1','employee'),false);assert.equal(reads,0);
  });
  for (const code of ['permission-denied','firestore/permission-denied']) await test('Denied target produces safe unavailable fallback: '+code, async () => {
    reads=0;answer=Object.assign(new Error('synthetic denial'),{code});assert.equal(await validateNotificationTarget(target,'S1','employee'),false);assert.equal(reads,1);
  });
  await test('Missing target produces unavailable fallback', async () => {
    answer={exists:()=>false};assert.equal(await validateNotificationTarget(target,'S1','employee'),false);
  });
  await test('Foreign record cannot be opened', async () => {
    answer={exists:()=>true,data:()=>({employeeId:'FOREIGN'})};assert.equal(await validateNotificationTarget(target,'S1','employee'),false);
  });
  await test('Authorized own record remains reachable', async () => {
    answer={exists:()=>true,data:()=>({employeeId:'S1'})};assert.equal(await validateNotificationTarget(target,'S1','employee'),true);
  });
  for (const code of ['unavailable','unauthenticated','unknown']) await test('Transient or session failures remain retryable: '+code, async () => {
    answer=Object.assign(new Error('synthetic failure'),{code});await assert.rejects(()=>validateNotificationTarget(target,'S1','employee'),e=>e.code===code);
  });
  for(const role of ['operation','line_manager','supervisor','employee','educator','preceptor','orientee']) await test('Access Request remains Owner-only: '+role,async()=>{
    assert.equal(lifecycle.notificationEntityBelongsToUser({},'S1',role,'accessRequests'),false);
  });
  await test('Owner Access Request path remains permitted by local precheck',async()=>assert.equal(lifecycle.notificationEntityBelongsToUser({},'S1','owner','accessRequests'),true));
  console.log(`Notification target denial smoke: ${passed}/${passed} PASS; synthetic only; no network.`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
