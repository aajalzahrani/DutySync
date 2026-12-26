'use strict';
const assert = require('node:assert/strict');
const baseline = require('../fixtures/pre-premium-indexes.json');
const { indexKey } = require('../firebase-production-release-gate');
const fs = require('node:fs');
const path = require('node:path');
const { historicalIndexes, REVIEWED_V5_INDEX_SHA } = require('./v7-release-compat.cjs');
const { createHash } = require('node:crypto');
module.exports = function verifyIndexEvolution(actual) {
  const pending = { collectionGroup: 'bookings', queryScope: 'COLLECTION', fields: [
    { fieldPath: 'manpowerBookingManaged', order: 'ASCENDING' },
    { fieldPath: 'periodLabels', arrayConfig: 'CONTAINS' },
  ] };
  // notificationHistory builds userId equality branches without a type filter,
  // ordered by createdAt DESC and documentId DESC. The type/userId index cannot
  // cover that query; __name__ DESC is implicit after createdAt DESC.
  const history = { collectionGroup: 'notifications', queryScope: 'COLLECTION', fields: [
    { fieldPath: 'userId', order: 'ASCENDING' },
    { fieldPath: 'createdAt', order: 'DESCENDING' },
  ] };
  const expectedKeys = [...baseline.indexes, pending, history].map(indexKey).sort();
  const actualKeys = actual.indexes.map(indexKey).sort();
  assert.equal(new Set(actualKeys).size, actualKeys.length, 'No duplicate index');
  if (actual.indexes.length === 52) {
    const originalBytes = fs.readFileSync(path.resolve(__dirname, '../../firestore.indexes.json'));
    assert.deepEqual(actual,JSON.parse(originalBytes),'Current index argument differs from approved source');
    const historic50=historicalIndexes(originalBytes);
    assert.deepEqual(JSON.parse(historic50).indexes,actual.indexes.slice(0,50),'Indexes 1-50 must remain identical');
    actual=JSON.parse(historicalIndexes(historic50));
  }
  if (actual.indexes.length === 50) {
    // The original Education/Booking receipt covers 47 indexes. The v5 Events
    // stage appended three reviewed indexes. Prove the complete exact source
    // and restore the original 47-byte preimage before applying that receipt.
    // No broader index addition or mutation is accepted.
    const currentBytes = fs.readFileSync(path.resolve(__dirname, '../../firestore.indexes.json'));
    const digest = createHash('sha256').update(currentBytes).digest('hex').toUpperCase();
    const reviewed50 = digest === REVIEWED_V5_INDEX_SHA ? currentBytes
      : historicalIndexes(currentBytes); // full 52-index proof is SHA pinned in the historical bridge
    assert.equal(createHash('sha256').update(reviewed50).digest('hex').toUpperCase(), REVIEWED_V5_INDEX_SHA,
      'Only the exact reviewed 50-index v5 preimage is allowed');
    assert.deepEqual(actual, JSON.parse(reviewed50.toString('utf8')), 'The reviewed index argument must match source');
    actual = JSON.parse(historicalIndexes(reviewed50).toString('utf8'));
    assert.equal(actual.indexes.length, 47, 'The original 47-index receipt must remain complete');
  }
  const reviewedKeys = actual.indexes.map(indexKey).sort();
  assert.deepEqual(reviewedKeys, expectedKeys, 'All original index definitions survive; only the exact managed Booking and notification history indexes are added');
  assert.deepEqual(actual.fieldOverrides, baseline.fieldOverrides, 'Field override policy is unchanged');
};
