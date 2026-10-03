import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { scopedEducationalAssignment } from '../app/educationalActivities/educationalActivityGovernance';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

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
  'Speaker assignment remains scoped and does not grant management.',
);
check(
  scopedEducationalAssignment(activity, {
    authUid: 'organizer-auth',
    employeeDocumentId: 'organizer-doc',
    employeeIdExact: '123',
    identitySchemaVersion: 2,
  }) === 'organizer',
  'Organizer assignment remains scoped and does not grant management.',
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

const profile = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'ProfileScreen.tsx'),
  'utf8',
);
const educatorHub = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'EducatorHubScreen.tsx'),
  'utf8',
);
const management = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'EducationalActivityManagementScreen.tsx'),
  'utf8',
);

check(!profile.includes("key: 'education'"), 'Educational Activities is removed from Profile.');
check(!profile.includes("navigation.navigate('EducationalActivityManagement'"), 'Profile no longer exposes management navigation.');
check(profile.includes("session.viewerUser || session.currentUser"), 'Profile continues to respect View As identity.');
check(educatorHub.includes("['owner', 'education_9d', 'employee_8994'].includes(accessReason)"), 'Educator Hub applies the non-weekend Education management gate.');
check(educatorHub.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'educator_hub' })"), 'Educator Hub opens management with Hub source context.');
check(management.includes("entrySource === 'educator_hub'"), 'Management back fallback recognizes Educator Hub entry.');
check(management.includes("name: 'EducatorHub'"), 'Educator Hub entry returns to the Hub.');
check(management.includes("entrySource === 'profile'"), 'Legacy Profile source remains recognized for route compatibility.');

console.log(`Educational Activities Educator Hub routing smoke passed: ${assertions} assertions.`);
