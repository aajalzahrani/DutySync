'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
if (!/^demo-/.test(process.env.GCLOUD_PROJECT || '') || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '')) throw Error('Synthetic local Emulator required');
const admin = require('../functions/node_modules/firebase-admin');
const {readHistory} = require('../functions/notificationHistory');
const {productionTrigger} = require('./helpers/production-source-harness.cjs');
const {normalizeCallableInvocation} = require('../functions/callableInvocation');
const {clockAfterCommittedFixture} = require('./helpers/emulator-fixture-clock.cjs');
const app = admin.initializeApp({projectId: process.env.GCLOUD_PROJECT}, 'ack-parity');
const db = app.firestore(), results = [];
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const plain = x => Array.isArray(x) ? Array.from(x, plain) : x && x.constructor?.name === 'Object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x;
let reads = 0, returned = 0, writes = 0;
const transactionDb = {collection: n => db.collection(n), runTransaction: callback => db.runTransaction(async tx => callback({get: async r => { const s = await tx.get(r); reads++; returned += s.docs ? s.size : Number(s.exists); return s; }, update: (ref, data) => { writes++; return tx.update(ref, plain(data)); }}))};
let positiveFixtureClock = null;
class FixtureDate extends Date { static now() { return positiveFixtureClock ?? Date.now(); } }
const mark = productionTrigger('functions/index.js', 'markNotificationRead', {db: transactionDb, admin, Date: FixtureDate, functions: {https: {HttpsError}}, normalizeCallableInvocation, normalizeEmail: v => String(v || '').toLowerCase(), require: createRequire(path.resolve(__dirname, '../functions/index.js'))});
async function test(name, fn) { reads = returned = writes = 0; try { await fn(); results.push({name, pass: true, sdkReadOperations: reads, returnedDocuments: returned, scheduledWrites: writes}); } catch (e) { results.push({name, pass: false, code: e.code || 'ASSERTION', message: e.message, sdkReadOperations: reads, returnedDocuments: returned, scheduledWrites: writes}); } console.log(JSON.stringify(results.at(-1))); }
async function main() {
 const uid = 'ack-parity-owner', context = {auth: {uid}}, prefix = 'ack-parity-';
 await db.doc('employeeAccessPrincipals/' + uid).set({uid, employeeId: '771', employeeIdExact: '000771', employeeDocumentId: prefix + 'person', isActive: true, accessApproved: true, sourceAccessRequired: false, legacyAccessAllowed: true});
 await db.doc('employeeNotificationIdentities/' + prefix + 'person').set({employeeIdNormalized: '771', employeeIdExact: '000771', isActive: true, accessApproved: true, staffActive: true});
 await db.doc('employeeNotificationIdentities/' + prefix + 'duplicate').delete();
 const cases = [
  ['document-with-foreign-alias', {recipientEmployeeDocumentId: prefix + 'person', userId: '999'}, false],
  ['exact-with-foreign-alias', {recipientEmployeeIdExact: '000771', employeeId: '999'}, false],
  ['exact-with-foreign-document', {recipientEmployeeIdExact: '000771', recipientEmployeeDocumentId: 'foreign'}, false],
  ['old-document', {recipientEmployeeDocumentId: prefix + 'person', createdAt: admin.firestore.Timestamp.fromMillis(Date.now() - 8 * 86400000)}, false],
  ['malformed-uid', {recipientAuthUid: 123, recipientEmployeeDocumentId: prefix + 'person'}, false],
  ['valid-document', {recipientEmployeeDocumentId: prefix + 'person', userId: '771'}, false],
  ['valid-exact', {recipientEmployeeIdExact: '000771', employeeId: '771'}, false],
  ['uid-current', {recipientAuthUid: uid, userId: '771'}, true],
  ['uid-old-alias-conflict', {recipientAuthUid: uid, userId: '999', createdAt: admin.firestore.Timestamp.fromMillis(1000)}, false],
  ['foreign-uid-own-alias', {recipientAuthUid: 'foreign', userId: '771'}, false],
 ];
 for (const [name, row, allowed] of cases) {
  const id = prefix + name, ref = db.doc('notifications/' + id);
  await ref.set({createdAt: admin.firestore.FieldValue.serverTimestamp(), isRead: false, ...row});
  // Align only these two allowed legacy fixtures to their immutable commit.
  // Every denied/expired/foreign fixture retains the actual wall clock.
  positiveFixtureClock = null;
  await test(name + ': history and acknowledgment agree without partial writes', async () => {
   const history = await readHistory({db, context, payload: {version: 2, notificationId: id}, cursorKey: Buffer.alloc(32, 9), now: positiveFixtureClock ?? Date.now()});
   assert.equal(Boolean(history.item), allowed);
   const before = (await ref.get()).data();
   if (!allowed) { await assert.rejects(() => mark({alertId: id}, context), e => e.code === 'permission-denied'); assert.deepEqual((await ref.get()).data(), before); }
   else { assert.equal((await mark({alertId: id}, context)).ok, true); assert.equal((await mark({notificationId: id}, context)).skipped, true); assert.equal((await ref.get()).data().isRead, true); }
  });
 }
 await db.doc('employeeNotificationIdentities/' + prefix + 'duplicate').set({employeeIdNormalized: '771', employeeIdExact: '000771', isActive: true, accessApproved: true, staffActive: true});
 await test('Ambiguous protected identity rejects strong-document UID-less acknowledgment', async () => {
  const id = prefix + 'ambiguous', ref = db.doc('notifications/' + id);
  await ref.set({recipientEmployeeDocumentId: prefix + 'person', createdAt: admin.firestore.FieldValue.serverTimestamp(), isRead: false});
  await assert.rejects(() => mark({notificationId: id}, context), e => e.code === 'permission-denied');
  assert.equal((await ref.get()).data().isRead, false);
 });
 const receipt = {syntheticOnly: true, productionReads: 0, productionWrites: 0, passed: results.filter(x => x.pass).length, failed: results.filter(x => !x.pass).length, results, measurement: 'Callable transaction SDK operations, not billable reads; seed/history/control reads excluded; scheduled writes counted per attempt'};
 if (process.env.DUTYSYNC_ACK_PARITY_EVIDENCE) fs.writeFileSync(process.env.DUTYSYNC_ACK_PARITY_EVIDENCE, JSON.stringify(receipt, null, 2));
 if (receipt.failed) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => app.delete());
