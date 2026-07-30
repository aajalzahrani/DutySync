import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { buildEducationalQrMatrix } from '../app/educationalActivities/educationalQrEncoder';

const ROOT = path.resolve(__dirname, '..');
const read = (relativePath: string) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

const payload = 'DSA1.demo-session.demo-token.1';
const matrix = buildEducationalQrMatrix(payload);
const repeated = buildEducationalQrMatrix(payload);

check(matrix.length === 37, 'QR encoder returns the expected Version 5 row count.');
check(matrix.every((row) => row.length === 37), 'Every QR matrix row has the expected width.');
check(matrix.every((row) => row.every((cell) => typeof cell === 'boolean')), 'QR matrix contains only resolved boolean cells.');
check(matrix.some((row) => row.some(Boolean)), 'QR matrix contains dark modules.');
check(matrix.some((row) => row.some((cell) => !cell)), 'QR matrix contains light modules.');
check(JSON.stringify(matrix) === JSON.stringify(repeated), 'QR generation is deterministic for the same payload.');
check(
  JSON.stringify(matrix) !== JSON.stringify(buildEducationalQrMatrix('DSA1.demo-session.other-token.1')),
  'QR generation changes when the payload changes.',
);
check(matrix[0].slice(0, 7).every(Boolean), 'Top-left finder pattern outer row is present.');
check(matrix[36].slice(0, 7).every(Boolean), 'Bottom-left finder pattern outer row is present.');
check(matrix[0].slice(30, 37).every(Boolean), 'Top-right finder pattern outer row is present.');

assert.throws(
  () => buildEducationalQrMatrix('نشاط'),
  /ASCII/,
  'QR encoder rejects non-ASCII payloads.',
);
assertions += 1;

assert.throws(
  () => buildEducationalQrMatrix('A'.repeat(107)),
  /too long/,
  'QR encoder rejects payloads beyond its capacity.',
);
assertions += 1;

const qrComponentSource = read('app/educationalActivities/EducationalQrCode.tsx');
const activityServiceSource = read('app/educationalActivities/educationalActivityService.ts');
check(
  qrComponentSource.includes("import { buildEducationalQrMatrix } from './educationalQrEncoder'"),
  'Rendered QR component imports the tested production encoder.',
);
check(
  activityServiceSource.includes("import { buildEducationalQrMatrix } from './educationalQrEncoder'"),
  'Educational Activities service imports the tested production encoder.',
);

console.log(`Educational Activities QR smoke passed (${assertions} assertions).`);
