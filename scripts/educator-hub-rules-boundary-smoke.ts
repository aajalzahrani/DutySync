import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const backend = fs.readFileSync(path.join(root, 'functions', 'educatorHub.js'), 'utf8');
let passed = 0;
function check(value: unknown, message: string) { assert.ok(value, message); passed += 1; console.log(`PASS ${message}`); }

check(rules.includes('match /educationalActivities/{activityId}'), 'Educational Activities remains independently governed');
check(rules.includes('match /educatorHub/{document=**}'), 'Educator Hub has an explicit independent namespace boundary');
check(/collectionId\s*!=\s*['"]educatorHub['"]/.test(rules), 'generic authenticated catch-all excludes Educator Hub');
check(!rules.includes('allow read, write: if true;'), 'no unconditional Firestore allow exists');
check(/allow read, write:\s*if false;/.test(rules), 'protected callable-only Education paths remain denied to direct clients');
check(backend.includes("HUB_ROOT_COLLECTION = 'educatorHub'"), 'Educator Hub owns an independent server namespace');
check(backend.includes("HUB_ROOT_DOCUMENT = 'spotChecks'"), 'Spot Check ownership is explicit inside Educator Hub');
check(backend.includes('db.collection(HUB_ROOT_COLLECTION).doc(HUB_ROOT_DOCUMENT)'), 'Educator Hub server storage uses its independent root');
check(!backend.includes("db.collection('educationalActivities')"), 'Educator Hub server storage is decoupled from Educational Activities');
check(!backend.includes("db.collection('educatorSpotChecks')"), 'no unprotected top-level Spot Check collection is introduced');

console.log(`EDUCATOR HUB RULES BOUNDARY SMOKE: ${passed} checks passed`);
