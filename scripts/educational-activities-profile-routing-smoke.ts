import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  canSeeEducationalManagementEntry,
  scopedEducationalAssignment,
} from '../app/educationalActivities/educationalActivityGovernance';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

check(!canSeeEducationalManagementEntry('employee'), 'Employee Profile entry is hidden.');
check(!canSeeEducationalManagementEntry('orientee'), 'Orientee Profile entry is hidden.');
check(!canSeeEducationalManagementEntry('supervisor'), 'Supervisor Profile entry is hidden.');
check(canSeeEducationalManagementEntry('line_manager'), 'Line Manager sees the Profile management entry.');
check(canSeeEducationalManagementEntry('operation'), 'Operation sees the Profile management entry.');
check(canSeeEducationalManagementEntry('owner'), 'Owner sees the Profile management entry.');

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
const profileGroup = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'ProfileGroupDetailScreen.tsx'),
  'utf8',
);
const management = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'EducationalActivityManagementScreen.tsx'),
  'utf8',
);

check(profile.includes("key: 'education'"), 'Educational Activities is a direct Profile row.');
check(
  /const canViewEducationManagement = verifiedForManagement\s*&& \(!showcase \|\| showcaseFeatures\?\.education === true\)\s*&& canSeeEducationalManagementEntry\(user\?\.role\)/.test(profile),
  'Direct Profile row requires both the Showcase feature gate and canonical role gate.',
);
check(profile.includes("visible: canViewEducationManagement"), 'Direct Profile row uses the verified management gate.');
check(profile.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'profile' })"), 'Direct Profile row opens management with Profile source context.');
check(profile.includes("session.viewerUser || session.currentUser"), 'Profile visibility continues to respect View As identity.');
check(!profileGroup.includes("key: 'educational-activities'"), 'Educational Activities is removed from Management Tools.');
check(management.includes("entrySource === 'profile'"), 'Management back fallback recognizes direct Profile entry.');
check(management.includes("name: 'MainTabs', params: { screen: 'Profile' }"), 'Profile entry fallback returns to the Profile tab.');

console.log(`Educational Activities Profile routing smoke passed: ${assertions} assertions.`);
