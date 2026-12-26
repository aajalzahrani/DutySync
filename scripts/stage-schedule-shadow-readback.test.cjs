'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { runShadow } = require('./stage-schedule-shadow-readback.cjs');

test('copies and independently verifies the shadow, and reconciles a lost commit response', async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
  assert.equal(process.env.GCLOUD_PROJECT, 'demo-dutysync-shadow');
  const root = 'projects/demo-dutysync-shadow/databases/(default)/documents';
  const url = 'http://' + process.env.FIRESTORE_EMULATOR_HOST + '/v1/' + root;
  const call = async (method, path, data, params) => {
    const res = await fetch(url + path + (params ? '?' + new URLSearchParams(params) : ''), {
      method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!res.ok) throw Object.assign(Error('EMULATOR_REQUEST_FAILED'), { response: { status: res.status } });
    return res.json();
  };
  const fixture = {
    'scheduleImportClientMode/current': { mode: { stringValue: 'legacy' } },
    'employeeRosters/synthetic': { rows: { integerValue: '42' } },
    'employees/synthetic': { state: { stringValue: 'synthetic' } },
    'settings/staffDataDirectory': { count: { integerValue: '1' } },
    'settings/personnelFile': { count: { integerValue: '1' } },
    'personnelFiles/synthetic': { note: { stringValue: 'preserved' } },
  };
  await call('POST', ':commit', { writes: Object.entries(fixture).map(([name, fields]) => ({
    update: { name: root + '/' + name, fields },
  })) });
  const [probe] = await call('POST', ':runQuery', {
    structuredQuery: { from: [{ collectionId: 'scheduleImportClientMode' }], limit: 1 },
  });
  const plan = { readTime: probe.readTime, versions: Object.fromEntries(['roster', 'staff', 'personnel']
    .map(family => [family, randomUUID()])) };
  let lost = false;
  const request = async (...args) => {
    const response = await call(...args);
    if (!lost && args[1] === ':commit' && args[2].writes[0].update.name.endsWith('/employeeRosters/synthetic')) {
      lost = true;
      throw Error('RESPONSE_LOST_AFTER_COMMIT');
    }
    return response;
  };
  const first = await runShadow({ request, root, plan });
  assert.equal(lost, true);
  assert.equal(first.collections.length, 12);
  assert.deepEqual(await runShadow({ request, root, plan }), first);
  const stage = await call('GET', '/scheduleDatasets/' + plan.versions.roster);
  assert.equal(stage.fields.status.stringValue, 'shadow_verification_only');
  await assert.rejects(call('GET', '/scheduleImportManifests/current'), { response: { status: 404 } });
});
