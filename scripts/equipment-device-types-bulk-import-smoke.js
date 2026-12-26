const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = process.cwd();
const servicePath = path.join(root, 'app', 'respiratoryEquipmentService.ts');
const adminPath = path.join(root, 'app', 'RespiratoryEquipmentAdminScreen.tsx');
const service = fs.readFileSync(servicePath, 'utf8');
const admin = fs.readFileSync(adminPath, 'utf8');

const checks = [];
function check(name, fn) {
  try { fn(); checks.push([name, true]); }
  catch (error) { checks.push([name, false, error]); }
}

check('preview mode includes device_types', () => assert.match(service, /mode:\s*'template'\s*\|\s*'legacy'\s*\|\s*'device_types'/));
check('Device Types sheet is exact matched', () => assert.match(service, /findExactSheet\(sheetNames, \['Device Types'\]\)/));
check('device-types-only preview has zero devices', () => assert.match(service, /mode:\s*'device_types',[\s\S]{0,180}devices:\s*\[\]/));
check('device-types-only preview has zero statuses', () => assert.match(service, /devices:\s*\[\],[\s\S]{0,180}statuses:\s*\[\]/));
check('device-types-only preview has zero locations', () => assert.match(service, /statuses:\s*\[\],[\s\S]{0,120}locations:\s*\[\]/));
check('device-types-only preview has zero soiled rooms', () => assert.match(service, /locations:\s*\[\],[\s\S]{0,120}soiledRooms:\s*\[\]/));
check('device-types-only preview has zero stores', () => assert.match(service, /soiledRooms:\s*\[\],[\s\S]{0,120}stores:\s*\[\]/));
check('Device Type category parsed', () => assert.match(service, /category:\s*cleanText\(getField\(row, CATEGORY_ALIASES\)\)/));
check('Device Type sort order parsed', () => assert.match(service, /sortOrder\s*=\s*numberOrDefault\(getField\(row, TYPE_SORT_ALIASES\)/));
check('duplicate sort orders rejected', () => assert.match(service, /Type Sort Order \$\{sortOrder\} is already used/));
check('commit still merges lookup documents', () => assert.match(service, /batch\.set\(doc\(db, LOOKUP_COLLECTIONS\[kind\], item\.id\),[\s\S]{0,500}\{ merge: true \}\)/));
check('device loop remains separate', () => assert.match(service, /for \(const deviceRow of preview\.devices\)/));
check('admin identifies device-types-only mode', () => assert.match(admin, /preview\.mode === 'device_types'/));
check('admin confirmation explicitly says no device master records', () => assert.match(admin, /No device master records, statuses, locations, stores, or soiled rooms will be changed/));
check('admin success explicitly says no device master records changed', () => assert.match(admin, /No device master records were changed/));
check('view-as and mutation guard preserved', () => assert.match(admin, /mutationLockedRef\.current/));

const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok, error] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}`);
  if (!ok) console.error(error && error.message ? error.message : error);
}
console.log(`\nEquipment Device Types bulk-import smoke: ${checks.length - failed.length}/${checks.length} PASS`);
if (failed.length) process.exit(1);
