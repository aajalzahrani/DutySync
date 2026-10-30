'use strict';
const assert = require('node:assert/strict');
const { productionFunction, productionTrigger } = require('./helpers/production-source-harness.cjs');
async function main() {
  const notifications = [];
  const normalize = productionFunction('functions/index.js', 'normalizeTrainerAssignmentText', {});
  const handler = productionTrigger('functions/index.js', 'notifyOrienteeTrainerAssignmentChanged', {
    db: {}, admin: {}, normalizeTrainerAssignmentText: normalize,
    findOrienteeNotificationRecipient: async () => 'fixture-orientee',
    getEmployeeForPush: async () => ({ data: {} }),
    isEligibleNotificationRecipient: () => true,
    normalizeDateString: value => String(value || ''),
    createNotificationOnce: async value => { notifications.push(value); return { created: true }; },
  });
  const after = { orienteeCode: 'O1', trainerEmployeeId: 'fixture-preceptor', trainerName: 'Fixture Preceptor' };
  const snap = row => ({ exists: !!row, data: () => row });
  const context = { params: { assignmentId: 'fixture-assignment' } };
  await handler({ before: snap(null), after: snap(after) }, context);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].type, 'trainer_updated');
  assert.equal(notifications[0].title, 'Preceptor Updated');
  assert.equal(notifications[0].body, 'Your assigned preceptor has been changed to Fixture Preceptor.');
  assert.equal(notifications[0].recipientEmployeeId, 'fixture-orientee');
  assert.match(notifications[0].eventKey, /^trainer_updated:fixture-orientee:fixture-assignment:/);
  assert.equal(Object.hasOwn(notifications[0], 'token'), false);
  for (const row of [after, { ...after, status: 'inactive' }, { ...after, orienteeCode: 'D1' }]) {
    await handler({ before: snap(after), after: snap(row) }, context);
  }
  assert.equal(notifications.length, 1, 'Unchanged, inactive and non-orientee assignments do not notify');
  console.log('Preceptor notification: actual production trigger content, recipient, idempotency key and no-token creation PASS');
}
if(require.main === module) main().catch(error => { console.error(error); process.exitCode=1; });
module.exports = {main};
