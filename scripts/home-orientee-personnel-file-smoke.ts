import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(process.cwd(), 'app/HomeScreen.tsx'), 'utf8');
let assertions = 0;

function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

const loaderStart = source.indexOf('async function loadPersonnelFileCard()');
const loaderEnd = source.indexOf('async function loadEducationalActivitiesCount', loaderStart);
const loader = source.slice(loaderStart, loaderEnd);

check(loaderStart >= 0 && loaderEnd > loaderStart, 'Home personnel-file loader is present.');
check(
  /if\s*\(isOrientee\)\s*\{[\s\S]*?setPersonnelFileCardEnabled\(false\);[\s\S]*?setPersonnelFile\(null\);[\s\S]*?return;/.test(loader),
  'Orientee sessions stop before Personnel File settings or records are loaded.',
);
check(
  loader.indexOf('if (isOrientee)') < loader.indexOf('loadPersonnelFileForUser(user)'),
  'The Orientee guard runs before the Firestore-backed personnel-file service.',
);
check(
  source.includes('{!isOrientee && personnelFileCardEnabled && ('),
  'The Personnel File Home card is hidden for Orientee sessions.',
);
check(
  source.includes("navigation.navigate('PersonnelFile', { user })"),
  'The existing Personnel File route remains available to eligible staff.',
);
check(
  source.includes('<PersonnelFileHomeCard'),
  'The existing Personnel File card remains intact for non-Orientee staff.',
);

console.log(`Home Orientee Personnel File smoke passed: ${assertions}/${assertions}.`);
