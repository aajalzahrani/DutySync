import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const backend = fs.readFileSync(path.join(root, 'functions', 'educatorHub.js'), 'utf8');
let passed = 0;
function check(value: unknown, message: string) { assert.ok(value, message); passed += 1; console.log(`PASS ${message}`); }

check(rules.includes('match /educationalActivities/{activityId}'), 'educationalActivities parent namespace is explicitly governed');
check(/collectionId\s*!=\s*['"]educationalActivities['"]/.test(rules), 'generic authenticated catch-all excludes educationalActivities');
check(!rules.includes('allow read, write: if true;'), 'no unconditional Firestore allow exists');
check(/allow read, write:\s*if false;/.test(rules), 'protected callable-only Education paths remain denied to direct clients');
check(backend.includes("HUB_ROOT_DOCUMENT = '__educatorHub'"), 'Educator Hub uses the reviewed internal Education namespace root');
check(backend.includes("db.collection('educationalActivities').doc(HUB_ROOT_DOCUMENT)"), 'Educator Hub server storage remains under educationalActivities');
check(!backend.includes("db.collection('educatorSpotChecks')"), 'no unprotected top-level Spot Check collection is introduced');

console.log(`EDUCATOR HUB RULES BOUNDARY SMOKE: ${passed} checks passed`);
