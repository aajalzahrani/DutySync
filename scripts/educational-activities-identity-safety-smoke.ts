import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import {
  educationalAudienceKeysForPerson,
  educationalPersonMatches,
  educationalPersonStableKey,
  exactEducationalEmployeeId,
  legacyEducationalEmployeeId,
} from '../app/educationalActivities/educationalActivityGovernance';

const require = createRequire(import.meta.url);
const governance = require('../functions/educationalActivitiesGovernance.js');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(exactEducationalEmployeeId(' 00123 ') === '00123', 'Exact app identity preserves leading zeros.');
check(exactEducationalEmployeeId(123) === '123', 'Numeric input is converted to a string without inventing zeros.');
check(legacyEducationalEmployeeId('00123') === '123', 'Legacy identity remains a separate compatibility value.');
check(exactEducationalEmployeeId('00123') !== exactEducationalEmployeeId('123'), 'Exact IDs remain distinct.');

const leadingZero = {
  authUid: 'auth-zero',
  employeeDocumentId: 'doc-zero',
  employeeIdExact: '00123',
  employeeId: '00123',
  identitySchemaVersion: 2,
};
const plain = {
  authUid: 'auth-plain',
  employeeDocumentId: 'doc-plain',
  employeeIdExact: '123',
  employeeId: '123',
  identitySchemaVersion: 2,
};
check(educationalPersonStableKey(leadingZero) === 'employeeAuth:auth-zero', 'Auth UID has stable-key priority.');
check(
  educationalPersonStableKey({ ...leadingZero, authUid: '' }) === 'employeeDoc:doc-zero',
  'Employee document ID is the second stable-key choice.',
);
check(
  educationalPersonStableKey({ ...leadingZero, authUid: '', employeeDocumentId: '' })
    === 'employeeExact:00123',
  'Exact Employee ID is the final stable-key choice.',
);
check(!educationalPersonMatches(leadingZero, plain), 'Different stable auth identities do not match.');
check(
  !educationalPersonMatches(
    { ...leadingZero, authUid: '', employeeDocumentId: '' },
    { ...plain, authUid: '', employeeDocumentId: '' },
  ),
  'Exact IDs that differ only by leading zeros do not match.',
);

const keys = educationalAudienceKeysForPerson(leadingZero);
check(keys.includes('employeeAuth:auth-zero'), 'Audience includes stable auth identity.');
check(keys.includes('employeeDoc:doc-zero'), 'Audience includes stable document identity.');
check(keys.includes('employeeExact:00123'), 'Audience includes exact Employee ID.');
check(!keys.includes('employee:123'), 'Schema 2 audience excludes stripped legacy keys.');

const backendZero = governance.personIdentity({
  authUid: 'auth-zero',
  employeeDocumentId: 'doc-zero',
  employeeIdExact: '00123',
  employeeIdLegacyNormalized: '123',
  identitySchemaVersion: 2,
}, { forWrite: false });
const backendPlain = governance.personIdentity({
  authUid: 'auth-plain',
  employeeDocumentId: 'doc-plain',
  employeeIdExact: '123',
  employeeIdLegacyNormalized: '123',
  identitySchemaVersion: 2,
}, { forWrite: false });
check(backendZero.employeeIdExact === '00123', 'Backend exact identity preserves leading zeros.');
check(backendZero.employeeIdLegacyNormalized === '123', 'Backend keeps the legacy adapter separately.');
check(governance.personStableKey(backendZero) === 'employeeAuth:auth-zero', 'Backend stable key prioritizes auth UID.');
check(governance.personDedupeKey(backendZero) !== governance.personDedupeKey(backendPlain), 'Stable dedupe keeps colliding legacy IDs separate.');
check(!governance.personMatches(backendZero, backendPlain), 'Backend schema 2 matching fails closed on exact collision.');
check(
  !governance.personMatches(
    { employeeIdNormalized: '123', identitySchemaVersion: 1 },
    backendZero,
    { allowLegacy: true, legacyUnique: false },
  ),
  'Legacy fallback is denied when uniqueness is not proven.',
);
check(
  governance.personMatches(
    { employeeIdNormalized: '123', identitySchemaVersion: 1 },
    backendZero,
    { allowLegacy: true, legacyUnique: true },
  ),
  'A unique legacy record remains compatible.',
);
check(
  governance.personMatches(
    { authUid: 'auth-zero', employeeIdNormalized: '123', identitySchemaVersion: 1 },
    backendZero,
    { allowLegacy: false, legacyUnique: false },
  ),
  'Stable auth identity resolves without legacy authorization.',
);
check(
  governance.personMatches(
    { employeeDocumentId: 'doc-zero', employeeIdNormalized: '123', identitySchemaVersion: 1 },
    { ...backendZero, authUid: '' },
    { allowLegacy: false, legacyUnique: false },
  ),
  'Stable employee document identity resolves without legacy authorization.',
);
check(!governance.personAudienceKeys(backendZero).includes('employee:123'), 'Backend schema 2 audience excludes legacy key.');
check(governance.IDENTITY_SCHEMA_VERSION === 2, 'Backend identity schema version is 2.');

console.log(`Educational Activities identity safety smoke passed: ${assertions} assertions.`);
