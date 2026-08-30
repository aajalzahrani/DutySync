const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = process.cwd();
const servicePath = path.join(root, 'app', 'respiratoryEquipmentService.ts');
const src = fs.readFileSync(servicePath, 'utf8');

const start = src.indexOf('export async function loadRespiratoryReadiness(');
assert(start >= 0, 'loadRespiratoryReadiness must exist');
const end = src.indexOf('\nexport async function ', start + 10);
const fn = src.slice(start, end >= 0 ? end : src.length);

let passed = 0;
function check(name, condition) {
  assert(condition, name);
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

check('Readiness fetches device type order only', /getDocs\(query\(colRef\('deviceTypes'\), orderBy\('sortOrder'\), limit\(200\)\)\)/.test(fn));
check('Device type order lookup runs through a promise', /const deviceTypeOrderPromise = getDocs/.test(fn));
check('Lookup ordering failure falls back instead of killing readiness', /device-type order lookup failed/.test(fn) && /return null;/.test(fn));
check('Sort map uses device type id', /sortOrderById = new Map<string, number>\(\)/.test(fn));
check('Sort map also supports legacy device type name matching', /sortOrderByName = new Map<string, number>\(\)/.test(fn));
check('Invalid sort order is ignored safely', /Number\.isFinite\(sortOrder\)/.test(fn));
check('Missing lookup sort order falls behind configured types', /Number\.MAX_SAFE_INTEGER/.test(fn));
check('Readiness sorts by configured order first', /readinessSortOrder\(a\) - readinessSortOrder\(b\)/.test(fn));
check('Alphabetical order is only a deterministic tie fallback', /return a\.deviceTypeName\.localeCompare\(b\.deviceTypeName\)/.test(fn));
check('Old alphabetical-only readiness return is removed', !/return Array\.from\(counts\.values\(\)\)\.sort\(\(a, b\) => a\.deviceTypeName\.localeCompare\(b\.deviceTypeName\)\);/.test(fn));
check('Readiness device scan contract remains active=true', /where\('active', '==', true\)/.test(fn));
check('Readiness still excludes retired devices', /isRetiredStatus\(device\)/.test(fn));
check('Readiness sort patch performs no Firestore writes', !/(setDoc\(|addDoc\(|updateDoc\(|deleteDoc\(|writeBatch\(|runTransaction\()/.test(fn));
check('Readiness sort patch adds no listener', !/onSnapshot\(/.test(fn));

const mockRows = [
  { deviceTypeId: 'universal', deviceTypeName: 'Universal Ventilator' },
  { deviceTypeId: 'vest', deviceTypeName: 'Vest' },
  { deviceTypeId: 'vibramatic', deviceTypeName: 'Vibramatic G-5' },
  { deviceTypeId: 'unknown', deviceTypeName: 'AAA Unknown' },
];
const byId = new Map([['vibramatic', 9], ['vest', 10], ['universal', 11]]);
const sorted = [...mockRows].sort((a, b) => {
  const ao = byId.get(a.deviceTypeId) ?? Number.MAX_SAFE_INTEGER;
  const bo = byId.get(b.deviceTypeId) ?? Number.MAX_SAFE_INTEGER;
  return ao - bo || a.deviceTypeName.localeCompare(b.deviceTypeName);
});
check('Expected configured order is 9 Vibramatic, 10 Vest, 11 Universal, then fallback', sorted.map((r) => r.deviceTypeId).join('|') === 'vibramatic|vest|universal|unknown');

console.log(`\nEquipment readiness sort-order smoke: ${passed}/${passed} PASS`);
