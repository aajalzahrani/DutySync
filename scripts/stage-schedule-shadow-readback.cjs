'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const { orderedJson } = require('./compare-schedule-cutover-source.cjs');
const load = createRequire(require.resolve('../functions/package.json'));
const { GoogleAuth } = load('google-auth-library');

// The production seeder only activates generations in its separate "seeded"
// state, with workbook proofs and a fenced operational edit watermark.
const families = {
  roster: ['employeeRosters', 'rosterDailyCoverage', 'rosterUploads', 'swapAvailabilityIndex',
    'onCallDaily', 'manpowerRosterAttestations', 'systemSignals'],
  staff: ['employees', 'settings'],
  personnel: ['personnelFiles', 'personnelFileSyncRuns', 'settings'],
};
const settingsId = { staff: 'staffDataDirectory', personnel: 'personnelFile' };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pageSize = 120;
const writeBudget = 1_800_000;
const text = stringValue => ({ stringValue });

async function runShadow({ request, root, plan, onCollection = () => {} }) {
  assert.ok(plan.readTime && Number.isFinite(Date.parse(plan.readTime)), 'PINNED_SOURCE_TIME_REQUIRED');
  assert.ok(Object.keys(plan.versions).length === 3 && new Set(Object.values(plan.versions)).size === 3 &&
    Object.keys(families).every(key => uuid.test(plan.versions[key] || '')), 'INVALID_SHADOW_IDS');
  const requestGet = async (path, readTime) => {
    try {
      return await request('GET', '/' + path, undefined, readTime ? { readTime } : undefined);
    } catch (error) {
      if (error.response?.status === 404) return null;
      throw error;
    }
  };
  const commit = writes => request('POST', ':commit', { writes });
  function create(name, fields) {
    return { update: { name: root + '/' + name, fields }, currentDocument: { exists: false } };
  }
  async function* list(parent, collection, readTime, exactId) {
    let cursor;
    let count = 0;
    do {
      const rows = await request('POST', (parent ? '/' + parent : '') + ':runQuery', {
        structuredQuery: {
          from: [{ collectionId: collection }],
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          ...(exactId ? { where: { fieldFilter: {
            field: { fieldPath: '__name__' }, op: 'EQUAL',
            value: { referenceValue: root + '/' + collection + '/' + exactId },
          } } } : {}),
          ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: false } } : {}),
          limit: pageSize,
        },
        ...(readTime ? { readTime } : {}),
      });
      const docs = rows.flatMap(row => row.document ? [row.document] : []);
      for (const doc of docs) {
        assert.ok(!cursor || doc.name > cursor, 'SHADOW_PAGINATION_UNSTABLE');
        assert.ok(++count <= 20000, 'SHADOW_COLLECTION_LIMIT');
        cursor = doc.name;
        yield doc;
      }
      if (docs.length < pageSize) break;
    } while (cursor);
  }
  async function* source(family, collection) {
    if (collection !== 'settings') {
      yield* list('', collection, plan.readTime);
    } else {
      let found = false;
      for await (const doc of list('', collection, plan.readTime, settingsId[family])) {
        found = true;
        yield doc;
      }
      assert.ok(found, 'SHADOW_SETTINGS_NOT_FOUND');
    }
  }
  const liveMode = await requestGet('scheduleImportClientMode/current');
  assert.equal(liveMode?.fields?.mode?.stringValue, 'legacy', 'SOURCE_MODE_CHANGED');
  assert.equal(await requestGet('scheduleImportManifests/current'), null, 'ACTIVE_GENERATION_ALREADY_PRESENT');

  const results = [];
  for (const [family, collections] of Object.entries(families)) {
    const destination = 'scheduleDatasets/' + plan.versions[family];
    const owner = { family: text(family), status: text('shadow_verification_only'),
      shadowSourceReadTime: { timestampValue: plan.readTime } };
    const existing = await requestGet(destination);
    if (existing) assert.deepEqual(existing.fields, owner, 'SHADOW_DESTINATION_ALREADY_OWNED');
    else await commit([create(destination, owner)]);

    for (const collection of collections) {
      const prefix = destination + '/' + collection;
      const expected = createHash('sha256');
      const observed = createHash('sha256');
      let pending = [];
      let bytes = 0;
      let count = 0;
      let readCount = 0;
      async function flush() {
        if (pending.length === 0) return;
        try {
          await commit(pending);
        } catch (error) {
          // On resume or a lost response, read the exact batch back first.
          // A mismatch is fatal and no existing document is overwritten.
          for (const item of pending) {
            const actual = await requestGet(item.update.name.slice(root.length + 1));
            if (!actual || orderedJson(actual.fields || {}) !== orderedJson(item.update.fields)) throw error;
          }
        }
        pending = [];
        bytes = 0;
      }
      for await (const row of source(family, collection)) {
        const id = row.name.split('/').at(-1);
        const fields = row.fields || {};
        const payload = create(prefix + '/' + id, fields);
        const size = Buffer.byteLength(JSON.stringify(payload));
        if (pending.length >= 80 || bytes + size > writeBudget) await flush();
        expected.update(orderedJson([id, fields]) + '\n');
        pending.push(payload);
        bytes += size;
        count++;
      }
      await flush();
      for await (const row of list(destination, collection)) {
        observed.update(orderedJson([row.name.split('/').at(-1), row.fields || {}]) + '\n');
        readCount++;
      }
      const sha256 = expected.digest('hex');
      assert.ok(readCount === count && observed.digest('hex') === sha256, 'SHADOW_DESTINATION_DIFFERS');
      const baseline = collection === 'settings' ? undefined : plan.baseline?.find(item => item.collection === collection);
      const summary = { family, collection, sourceCount: count, targetCount: readCount, sha256,
        baselineMatches: baseline ? baseline.count === count && baseline.sha256 === sha256 : null };
      onCollection(summary);
      results.push(summary);
    }
  }
  assert.equal(await requestGet('scheduleImportManifests/current'), null, 'ACTIVE_GENERATION_CHANGED');
  const finalMode = await requestGet('scheduleImportClientMode/current');
  assert.equal(finalMode?.updateTime, liveMode.updateTime, 'CLIENT_MODE_CHANGED_DURING_SHADOW');
  return { status: 'ISOLATED_DESTINATION_READBACK_VERIFIED', readTime: plan.readTime, versions: plan.versions,
    destinationCompared: true, activatesProduction: false, collections: results };
}

async function main() {
  const [, , file, confirmation] = process.argv;
  assert.equal(confirmation, '--stage-isolated-shadow', 'EXPLICIT_SHADOW_OPERATION_REQUIRED');
  const plan = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const project = 'staff-request-app';
  assert.ok(!process.env.FIRESTORE_EMULATOR_HOST && plan.project === project, 'WRONG_PRODUCTION_TARGET');
  const root = 'projects/' + project + '/databases/(default)/documents';
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const client = await auth.getClient();
  const request = async (method, path, data, params) => (await client.request({
    url: 'https://firestore.googleapis.com/v1/' + root + path,
    method, data, params, retry: false, timeout: 60000,
  })).data;
  const result = await runShadow({ request, root, plan,
    onCollection: row => process.stderr.write(JSON.stringify(row) + '\n') });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

module.exports = { runShadow };
if (require.main === module) main().catch(error => {
  console.error(error.response?.status ? 'FIRESTORE_HTTP_' + error.response.status : error.message);
  process.exitCode = 1;
});
