'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const load = createRequire(require.resolve('../functions/package.json'));
const { GoogleAuth } = load('google-auth-library');
const base = 'https://firestore.googleapis.com/v1/projects/staff-request-app/databases/(default)/documents';

function orderedJson(value) {
  if (Array.isArray(value)) return '[' + value.map(orderedJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + orderedJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

async function run(reference) {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const client = await auth.getClient();
  async function query(collection, readTime, after, limit = 200) {
    const { data } = await client.request({
      url: base + ':runQuery', method: 'POST',
      data: {
        structuredQuery: {
          from: [{ collectionId: collection }],
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          ...(after ? { startAt: { values: [{ referenceValue: after }], before: false } } : {}),
          limit,
        },
        ...(readTime ? { readTime } : {}),
      },
    });
    return data;
  }
  const [probe] = await query('scheduleImportClientMode', null, null, 1);
  const currentReadTime = probe?.readTime;
  assert.ok(Number.isFinite(Date.parse(currentReadTime)), 'CURRENT_SNAPSHOT_TIME_REQUIRED');
  assert.ok(Number.isFinite(Date.parse(reference.readTime)), 'BASELINE_SNAPSHOT_TIME_REQUIRED');

  async function read(collection, readTime) {
    const digest = createHash('sha256');
    const records = new Map();
    let cursor;
    for (;;) {
      const docs = (await query(collection, readTime, cursor)).flatMap(row => row.document ? [row.document] : []);
      for (const row of docs) {
        assert.ok(!cursor || row.name > cursor, 'UNSTABLE_PAGINATION');
        cursor = row.name;
        const key = row.name.split('/').at(-1);
        const serialized = orderedJson([key, row.fields || {}]);
        digest.update(serialized + '\n');
        records.set(key, createHash('sha256').update(serialized).digest('hex'));
      }
      assert.ok(records.size <= 10000, 'SNAPSHOT_READ_LIMIT_EXCEEDED');
      if (docs.length < 200) break;
    }
    return { records, digest: digest.digest('hex') };
  }

  const collections = ['rosterUploads', 'employeeRosters', 'rosterDailyCoverage', 'onCallDaily',
    'swapAvailabilityIndex', 'employees', 'personnelFiles'];
  const details = [];
  for (const collection of collections) {
    const expected = reference.records.find(row => row.collection === collection);
    assert.ok(expected, 'BASELINE_COLLECTION_REQUIRED');
    const [prior, current] = await Promise.all([
      read(collection, reference.readTime),
      read(collection, currentReadTime),
    ]);
    assert.ok(prior.digest === expected.sha256 && prior.records.size === expected.count, 'BASELINE_DIGEST_MISMATCH');
    let added = 0, changed = 0, removed = 0;
    for (const [key, digest] of current.records) {
      if (!prior.records.has(key)) added++;
      else if (prior.records.get(key) !== digest) changed++;
    }
    for (const key of prior.records.keys()) {
      if (!current.records.has(key)) removed++;
    }
    details.push({ collection, baselineCount: prior.records.size, currentCount: current.records.size,
      baselineSha256: prior.digest, currentSha256: current.digest, added, changed, removed });
  }
  return { status: 'SOURCE_BASELINE_REVERIFIED', baselineReadTime: reference.readTime, currentReadTime,
    destinationCompared: false, collections: details };
}

module.exports = { orderedJson };

if (require.main === module) {
  const input = process.argv[2];
  assert.ok(input, 'BASELINE_FILE_REQUIRED');
  run(JSON.parse(fs.readFileSync(input, 'utf8').replace(/^\uFEFF/, '')))
    .then(result => process.stdout.write(JSON.stringify(result, null, 2) + '\n'))
    .catch(error => {
      console.error(error.response?.status ? 'FIRESTORE_HTTP_' + error.response.status : error.message);
      process.exitCode = 1;
    });
}
