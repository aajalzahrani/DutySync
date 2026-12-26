'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gate = require('./firebase-production-release-gate');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dutysync-query-scanner-'));
const file = path.join(directory, 'fixture.js');
try {
  fs.writeFileSync(file, `Promise.all([
    tx.get(db.collection('fixtureEvents').where('dates','array-contains',day)),
    tx.get(db.collection('fixtureEvents').where('start','<=',day).where('end','>=',day)),
    tx.get(db.collection('fixtureEvents').where('start','>=',day).where('start','<=',day)),
  ]);`);
  const sites = gate.scanMultiRangeQueries([file]);
  assert.equal(sites.length, 1, 'Independent bounded queries must not be merged');
  assert.deepEqual(sites[0].filters, [{ field: 'start', operator: '<=' }, { field: 'end', operator: '>=' }]);
  assert.equal(sites[0].collectionGroup, 'fixtureEvents');
  console.log('Firestore query scanner: independent chained query boundaries PASS');
} finally {
  fs.unlinkSync(file);
  fs.rmdirSync(directory);
}
