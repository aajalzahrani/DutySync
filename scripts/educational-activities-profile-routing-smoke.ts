import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  educationalProfileDestination,
  scopedEducationalAssignment,
} from '../app/educationalActivities/educationalActivityGovernance';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(educationalProfileDestination('employee') === 'hidden', 'Employee Profile entry is hidden.');
check(educationalProfileDestination('orientee') === 'hidden', 'Orientee Profile entry is hidden.');
check(educationalProfileDestination('line_manager') === 'management', 'Line Manager opens management.');
check(educationalProfileDestination('operation') === 'management', 'Operation opens management.');
check(educationalProfileDestination('owner') === 'management', 'Owner opens management.');
check(educationalProfileDestination('supervisor') === 'employee_hub', 'Supervisor opens the employee-facing hub.');
check(educationalProfileDestination('speaker') === 'employee_hub', 'A non-management eligible role opens the employee-facing hub.');

const activity = {
  speakers: [{
    authUid: 'speaker-auth',
    employeeDocumentId: 'speaker-doc',
    employeeIdExact: '00123',
    identitySchemaVersion: 2,
    fullName: 'Demo Speaker',
  }],
  organizer: {
    authUid: 'organizer-auth',
    employeeDocumentId: 'organizer-doc',
    employeeIdExact: '123',
    identitySchemaVersion: 2,
    fullName: 'Demo Organizer',
  },
};
check(
  scopedEducationalAssignment(activity, {
    authUid: 'speaker-auth',
    employeeDocumentId: 'speaker-doc',
    employeeIdExact: '00123',
    identitySchemaVersion: 2,
  }) === 'speaker',
  'Speaker assignment is scoped and does not grant management.',
);
check(
  scopedEducationalAssignment(activity, {
    authUid: 'organizer-auth',
    employeeDocumentId: 'organizer-doc',
    employeeIdExact: '123',
    identitySchemaVersion: 2,
  }) === 'organizer',
  'Organizer assignment is scoped and does not grant management.',
);
check(
  scopedEducationalAssignment(activity, {
    authUid: '',
    employeeDocumentId: '',
    employeeIdExact: '123',
    identitySchemaVersion: 2,
  }) === '',
  'Matching a weaker exact ID cannot override stored stable organizer identity.',
);

const profileGroup = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'ProfileGroupDetailScreen.tsx'),
  'utf8',
);
check(profileGroup.includes('educationalProfileDestination'), 'Profile navigation uses the production destination helper.');
check(profileGroup.includes("'EducationalActivityManagement'"), 'Management destination remains wired.');
check(profileGroup.includes("'EducationalActivities'"), 'Employee-facing destination remains wired.');

console.log(`Educational Activities Profile routing smoke passed: ${assertions} assertions.`);
