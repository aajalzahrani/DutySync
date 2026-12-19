#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {
  TECHNICAL_SUPPORT_MAX_IMAGE_BYTES,
  TECHNICAL_SUPPORT_STATUSES,
  validateBase64Image,
} = require('../functions/technicalSupport');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const json = (relative) => JSON.parse(read(relative));
let passed = 0;
function check(label, callback) {
  callback();
  passed += 1;
  console.log(`PASS ${label}`);
}

check('support image limit is exactly 2 MiB on client and server', () => {
  assert.equal(TECHNICAL_SUPPORT_MAX_IMAGE_BYTES, 2 * 1024 * 1024);
  assert.match(read('app/technicalSupport/technicalSupportService.ts'), /2 \* 1024 \* 1024/);
});

check('support statuses are exactly In Process and Solved', () => {
  assert.deepEqual([...TECHNICAL_SUPPORT_STATUSES].sort(), ['in_process', 'solved']);
  assert.match(read('app/technicalSupport/TechnicalSupportPanel.tsx'), /In Process/);
  assert.match(read('app/technicalSupport/TechnicalSupportPanel.tsx'), /Solved/);
});

check('server validates real PNG/JPEG bytes rather than trusting extension', () => {
  const png = Buffer.from('89504E470D0A1A0A0000000D49484452', 'hex');
  const parsed = validateBase64Image({ contentType: 'image/png', byteSize: png.length, fileContentBase64: png.toString('base64'), fileName: 'proof.png' });
  assert.equal(parsed.byteSize, png.length);
  assert.equal(parsed.contentType, 'image/png');
  assert.throws(() => validateBase64Image({ contentType: 'image/jpeg', byteSize: png.length, fileContentBase64: png.toString('base64'), fileName: 'fake.jpg' }), /image_type_mismatch/);
});

check('client uses existing OTA-compatible document picker with one image only', () => {
  const source = read('app/technicalSupport/technicalSupportService.ts');
  assert.match(source, /expo-document-picker/);
  assert.match(source, /multiple:\s*false/);
  assert.doesNotMatch(source, /expo-image-picker/);
  const pkg = json('package.json');
  assert.equal(pkg.dependencies?.['expo-image-picker'], undefined);
});

check('Contact us is available from Profile but hidden during demo View As and showcase', () => {
  const source = read('app/ProfileScreen.tsx');
  assert.match(source, /key:\s*'contactUs'/);
  assert.match(source, /For technical issues related to DutySync only\./);
  assert.match(source, /!demo\s*&&\s*!session\.isViewAsActive\s*&&\s*!showcase/);
});

check('Technical Support admin is exact-primary-owner gated in UI and backend', () => {
  const detail = read('app/ProfileGroupDetailScreen.tsx');
  const backend = read('functions/technicalSupport.js');
  assert.match(detail, /primaryOwner/);
  assert.match(detail, /7838/);
  assert.match(detail, /groupKey:\s*'technicalSupportAdmin'/);
  assert.match(backend, /assertPrimaryOwnerActor/);
  assert.match(backend, /primaryOwnerEmployeeId/);
});

check('Contact us remains keyboard and font-scale responsive on iOS and Android', () => {
  const detail = read('app/ProfileGroupDetailScreen.tsx');
  const panel = read('app/technicalSupport/TechnicalSupportPanel.tsx');
  assert.match(detail, /KeyboardAvoidingView/);
  assert.match(detail, /keyboardShouldPersistTaps/);
  assert.match(detail, /useSafeAreaInsets/);
  assert.match(panel, /useWindowDimensions/);
  assert.match(panel, /fontScale/);
  assert.match(panel, /flexWrap:\s*'wrap'/);
});

check('primary Owner ribbon shows current In Process support count only for 7838', () => {
  const detail = read('app/ProfileGroupDetailScreen.tsx');
  assert.match(detail, /listOwnerTechnicalSupportRequests/);
  assert.match(detail, /technicalSupportInProcessCount/);
  assert.match(detail, /item\.status === 'in_process'/);
  assert.match(detail, /canonicalEmployeeId[\s\S]*=== '7838'/);
  assert.match(detail, /badge:\s*technicalSupportInProcessCount/);
});

check('support requests are callable-only in Firestore Rules', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /match \/technicalSupportRequests\/\{document=\*\*\} \{\s*allow read, write: if false;/s);
  assert.doesNotMatch(rules, /match \/\{collectionId\}\//);
  assert.match(rules, /match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/);
  assert.equal(rules.replace(/\r\n/g, '\n'), execFileSync('git', ['show',
    '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:firestore.rules']).toString('utf8'));
});

check('support attachments remain server-only in existing Storage Rules', () => {
  const rules = read('storage.rules');
  assert.match(rules, /allow read, write: if false/);
});

check('new request and solved transitions create push-enabled notifications', () => {
  const source = read('functions/technicalSupport.js');
  assert.match(source, /technical_support:new:/);
  assert.match(source, /technical_support:solved:/);
  assert.match(source, /shouldPush:\s*true/);
  assert.match(source, /recipientEmployeeId:\s*primaryOwnerEmployeeId/);
  assert.match(source, /recipientEmployeeId:\s*before\.requesterEmployeeId/);
});

check('technical support notification type is canonical on client and backend', () => {
  const client = read('app/notifications/notificationRouting.ts');
  const backend = read('functions/notificationContract.js');
  assert.match(client, /'technical_support'/);
  assert.match(client, /'ProfileGroupDetail'/);
  assert.match(backend, /"technical_support"/);
  assert.match(backend, /"ProfileGroupDetail"/);
});

check('support UI keeps backend terminology out of user-facing copy', () => {
  const panel = read('app/technicalSupport/TechnicalSupportPanel.tsx');
  const userFacingLines = panel.split(/\r?\n/).filter((line) => /Text>|Alert\.alert|placeholder=/.test(line)).join('\n');
  assert.doesNotMatch(userFacingLines, /Firestore|Cloud Function|Storage|UID|token|callable|backend/i);
});

check('Technical Support callable is wired through normalized callable invocation', () => {
  const index = read('functions/index.js');
  assert.match(index, /exports\.technicalSupportApi\s*=\s*functions\.https\.onCall/);
  assert.match(index, /createTechnicalSupportHandler/);
  assert.match(index, /normalizeCallableInvocation/);
});

console.log(`TECHNICAL SUPPORT CONTACT US SMOKE: ${passed} checks passed`);
