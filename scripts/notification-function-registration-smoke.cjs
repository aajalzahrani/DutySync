'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

assert.equal(process.versions.node.split('.')[0], '22', 'Run the installed Node 22');
const env = {
  ...process.env,
  GCLOUD_PROJECT: 'demo-dutysync-registration',
  FIREBASE_CONFIG: JSON.stringify({ projectId: 'demo-dutysync-registration' }),
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8087',
  DUTYSYNC_NOTIFICATION_HISTORY_CURSOR_KEY: '01'.repeat(32),
};
delete env.GOOGLE_APPLICATION_CREDENTIALS;
const child = spawnSync(process.execPath, ['-e', `
  const assert=require('node:assert/strict');
  const exports=require('./functions/index.js');
  const history=exports.getMyNotificationHistory;
  assert.equal(history.__endpoint.platform,'gcfv2');
  assert.deepEqual(history.__endpoint.secretEnvironmentVariables,[{key:'DUTYSYNC_NOTIFICATION_HISTORY_CURSOR_KEY'}]);
  assert.ok(history.__endpoint.callableTrigger);
  // M13 promoted the previously deferred, bounded Booking handoff trigger.
  // Only its exact reviewed v1 Firestore write contract is allowed here.
  const approved=require('./scripts/firebase-production-release-gate.contract.json').expectedFunctions
    .find(row=>row.name==='reconcileManpowerBookingOnWrite');
  assert.deepEqual(approved,{
    name:'reconcileManpowerBookingOnWrite',version:'v1',
    trigger:'providers/cloud.firestore/eventTypes/document.write',
    location:'us-central1',memory:'256',runtime:'nodejs22'
  });
  const booking=exports.reconcileManpowerBookingOnWrite;
  assert.equal(typeof booking,'function');
  assert.equal(typeof booking.run,'function');
  assert.ok(booking.__trigger && JSON.stringify(booking.__trigger).includes('bookings/{bookingId}'),
    'Booking handoff trigger must remain limited to the certified bookings collection');
  history.run({data:{version:1}}).then(()=>{throw Error('Missing authentication accepted');},error=>{
    assert.equal(error.code,'permission-denied');
    console.log('PASS actual index.js load, secret binding, callable invocation and exact promoted Booking handoff trigger');
  }).catch(error=>{console.error(error);process.exitCode=1;});
`], { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', windowsHide: true });
assert.equal(child.status, 0, `${child.stdout || ''}\n${child.stderr || ''}`);
process.stdout.write(child.stdout);
