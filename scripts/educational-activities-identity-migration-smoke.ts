import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(
  path.join(root, 'scripts', 'educational-activities-identity-migration-preflight.js'),
  'utf8',
);
let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(source.includes("process.argv.includes('--apply')"), 'Explicit apply attempts are refused.');
check(source.includes("mode: 'dry-run-read-only'"), 'Report identifies read-only dry-run mode.');
check(source.includes('writes: 0'), 'Report declares zero writes.');
check(source.includes('legacyCollisionGroups'), 'Leading-zero collision groups are counted.');
check(source.includes('unresolvedEmployees'), 'Unresolved employee identities are counted.');
check(source.includes('unresolvedDocuments'), 'Unresolved Educational Activity identities are counted.');
check(source.includes('migrationSafe: collisions.length === 0'), 'Migration safety is false when collisions exist.');
const sourceWithoutAdminCleanup = source.replace(/app\.delete\(\)/g, '');
check(
  !/await\s+[\s\S]{0,120}\.(?:set|update|create|add|delete|commit)\s*\(/.test(sourceWithoutAdminCleanup)
    && !sourceWithoutAdminCleanup.includes('.batch(')
    && !sourceWithoutAdminCleanup.includes('.bulkWriter(')
    && !sourceWithoutAdminCleanup.includes('.runTransaction('),
  'Preflight contains no Firestore mutation API.',
);
check(!source.includes('fullName') && !source.includes('email'), 'Preflight does not emit names or email addresses.');

console.log(`Educational Activities identity migration smoke passed: ${assertions} assertions.`);
