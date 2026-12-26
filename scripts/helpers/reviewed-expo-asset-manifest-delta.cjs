'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const reviewed = {
  'package.json': '80C9EFEA82BBD23514F9C2E7D1E72638AFFD39C6B1CC91754915D78D2E4581A5',
  'package-lock.json': '16C3461DCD4977CAE8AEBA399B3FC3302D84395F58010970FA0600FDCC0E889D',
};
// Retain the original immutable internal-candidate digests. The ONLY reviewed
// dependency delta is expo-asset12.0.13->12.0.14: JS, iOS source and Android AAR
// are byte-identical, and expo-constants18.0.14 was already installed.
module.exports = function originalClientManifest(file, bytes) {
  assert.equal(hash(bytes), reviewed[file], 'Unreviewed client dependency manifest');
  let source = bytes.toString('utf8');
  const once = (from, to) => { assert.equal(source.split(from).length - 1, 1, 'Exact package boundary'); source = source.replace(from, to); };
  once('"expo-asset": "~12.0.14"', '"expo-asset": "~12.0.13"');
  if (file === 'package-lock.json') {
    const pattern = /^    "node_modules\/expo-asset": \{[\s\S]*?^    \},/m;
    const block = source.match(pattern); assert(block);
    let original = block[0];
    for (const [from, to] of [
      ['"version": "12.0.14"', '"version": "12.0.13"'],
      ['expo-asset-12.0.14.tgz', 'expo-asset-12.0.13.tgz'],
      ['sha512-SLfvcicbvNN7GP9qS8Y8mqB7+vrebCCIlCaC+UUvBCdmvyx2UdZ1esuOIScEZ3BMax8Uq4Z2MmQK0J8WjWwEdw==', 'sha512-x/p7WvQUnkn6K43b9eL6SPeq5Vnf1E8BDe9bDrWrvMqzyUvJnUFvl+ctg3034s/+UHe7Ne2pAmc0+yzbl8CrDQ=='],
      ['"expo-constants": "~18.0.14"', '"expo-constants": "~18.0.13"'],
    ]) { assert.equal(original.split(from).length - 1, 1, 'Exact expo-asset lock boundary'); original = original.replace(from, to); }
    source = source.replace(block[0], original);
  }
  return Buffer.from(source, 'utf8');
};
