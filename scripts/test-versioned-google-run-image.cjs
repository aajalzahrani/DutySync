'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const [payload, manifestFile] = process.argv.slice(2);
assert.match(process.version, /^v24\./);
const { manifest } = JSON.parse(fs.readFileSync(manifestFile));
for (const [file, sha] of manifest) {
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(payload, file))).digest('hex'), sha, file);
}

const load = file => require(path.join(payload, file));
for (const [file, key] of [['scheduleCutoverRuntimeBindings.cjs', 'createRuntimeLoader'],
  ['scheduleSeedStager.cjs', 'createSeedStager'], ['scheduleCutoverControl.cjs', 'createCutoverControl']]) {
  assert.equal(typeof load(file)[key], 'function');
}
const { bindVersionedGoogleRoute } = load('scheduleVersionedGoogleRoute.cjs');

async function run() {
  let mode;
  let legacyWrites = 0;
  let newWrites = 0;
  const db = { doc(name) {
    assert.equal(name, 'scheduleImportCutover/current');
    return { get: async () => ({ exists: Boolean(mode), data: () => ({ mode, releaseId: 'fixture', providerPolicy: 'google_only_v1' }) }) };
  } };
  const legacy = { status: async () => 'legacy', sync: async () => ++legacyWrites,
    scheduled: async () => ++legacyWrites };
  const route = bindVersionedGoogleRoute({ db, legacy, httpsError: (code, message) => Object.assign(new Error(message), { code }),
    loadRuntime: async (state) => {
      assert.equal(state.releaseId, 'fixture');
      return { googleStatus: async () => state.mode,
        googleScheduled: async () => ++newWrites,
        googleSync: async () => { newWrites++; return { status: 'unchanged' }; },
        getOfficialScope: async () => ({ type: 'cc', year: 2026, period: 9 }) };
    } });
  assert.equal(await route.status(), 'legacy');
  assert.equal(await route.scheduled(), 1);
  mode = 'draining';
  assert.equal(await route.status(), 'draining');
  assert.deepEqual(await route.scheduled(), { status: 'draining' });
  await assert.rejects(route.sync({ type: 'cc', force: false }), { code: 'failed-precondition' });
  mode = 'versioned';
  assert.equal(await route.status(), 'versioned');
  await assert.rejects(route.sync({ type: 'cc', force: true }), { code: 'invalid-argument' });
  assert.equal((await route.sync({ type: 'cc', force: false })).status, 'complete');
  assert.equal(await route.scheduled(), 2);
  mode = 'invalid';
  await assert.rejects(route.scheduled(), { code: 'failed-precondition' });
  assert.equal(legacyWrites, 1);
  assert.equal(newWrites, 2);
  console.log('Verified image file hashes, package exports, legacy routing, drain, versioned routing and rejection of invalid state.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
