const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const root = process.cwd();
let checks = 0;

function read(rel) {
  const p = path.join(root, rel);
  assert.ok(fs.existsSync(p), `Missing required source: ${rel}`);
  return fs.readFileSync(p, 'utf8');
}

function check(condition, message) {
  assert.ok(condition, message);
  checks += 1;
  console.log(`PASS ${message}`);
}

function countCall(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (source.match(new RegExp(`\\b${escaped}\\s*\\(`, 'g')) || []).length;
}

const journeyFiles = [
  ['App.tsx', 'DUTYSYNC APP TOUR'],
  ['app/StaffDirectoryScreen.tsx', 'Staff Directory'],
  ['app/OrienteeDirectoryScreen.tsx', 'Orientee Directory'],
  ['app/ResourceTableScreen.tsx', 'ProfileJourneyHero'],
  ['app/HelpfulToolsScreen.tsx', 'Helpful Tools'],
  ['app/StaffScheduleLookupScreen.tsx', 'Staff Schedule Lookup'],
  ['app/StaffPersonnelFileLookupScreen.tsx', 'Staff Personnel Files'],
  ['app/EmployeeManagementScreen.tsx', 'Employee Management'],
  ['app/IdealSettingsScreen.tsx', 'Coverage Settings'],
  ['app/AccessRequestsScreen.tsx', 'Access Requests'],
  ['app/OwnerPasswordResetScreen.tsx', 'Reset Employee Password'],
  ['app/showcase/ExecutiveShowcaseControlScreen.tsx', 'Executive Showcase'],
  ['app/appControl/AppControlScreen.tsx', 'App Control'],
  ['app/PrivacyPolicyScreen.tsx', 'Policy'],
  ['app/OperationsPortalScreen.tsx', 'Operations'],
  ['app/RespiratoryEquipmentAdminScreen.tsx', 'Respiratory Equipment'],
  ['app/components/RosterImport.tsx', 'Schedule Uploads'],
];

for (const [rel, identity] of journeyFiles) {
  const source = read(rel);
  check(source.includes('ProfileJourneyHero'), `${rel} participates in Profile deep-experience chrome`);
  check(source.includes(identity), `${rel} preserves its functional screen identity`);
}

const chrome = read('app/profile/ProfileJourneyChrome.tsx');
check(chrome.includes('ProfileDetailHeroGraphic'), 'Profile journey chrome reuses DutySync profile graphic language');
check(chrome.includes("minHeight: 178"), 'Profile journey hero remains compact rather than becoming a giant landing hero');
check(chrome.includes("width: 46") && chrome.includes("height: 46"), 'Profile journey Back target meets the production touch-target floor');
check(chrome.includes('fontSize: 28') && chrome.includes('fontSize: 25'), 'Profile journey title typography preserves readable responsive sizing');
for (const forbidden of ['getDoc(', 'getDocs(', 'onSnapshot(', 'setDoc(', 'updateDoc(', 'addDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction(', 'httpsCallable(']) {
  check(!chrome.includes(forbidden), `Profile journey chrome adds no ${forbidden.replace('(', '')} data operation`);
}

const detail = read('app/ProfileGroupDetailScreen.tsx');
const requiredRoutes = [
  "navigation.navigate('StaffDirectory'",
  "navigation.navigate('OrienteeDirectory'",
  "navigation.navigate('ResourceTable'",
  "navigation.navigate('HelpfulTools'",
  "navigation.navigate('Onboarding'",
  "navigation.navigate('EmployeeManagement'",
  "navigation.navigate('StaffScheduleLookup'",
  "navigation.navigate('StaffPersonnelFileLookupScreen'",
  "navigation.navigate('OperationsPortal'",
  "navigation.navigate('RespiratoryEquipmentAdmin'",
  "navigation.navigate('IdealSettings'",
  "navigation.navigate('RequestSettings'",
  "navigation.navigate('ExecutiveShowcaseControl'",
  "navigation.navigate('AppControl'",
  "navigation.navigate('AccessRequests'",
  "navigation.navigate('OwnerPasswordReset'",
];
for (const route of requiredRoutes) {
  check(detail.includes(route), `Profile keeps terminal route contract: ${route.replace('navigation.navigate(', '')}`);
}
check(detail.includes("groupKey: 'notificationHealth'"), 'Profile keeps Notification Health internal branch');
check(detail.includes("groupKey: 'broadcastNotification'"), 'Profile keeps Broadcast internal branch');
check(detail.includes("groupKey: 'personnelFileControls'"), 'Profile keeps Personnel File Controls internal branch');

const profile = read('app/ProfileScreen.tsx');
check(profile.includes("entrySource: 'profile'"), 'Education management still receives Profile entrySource');
const education = read('app/EducationalActivityManagementScreen.tsx');
check(education.includes("entrySource === 'profile'"), 'Education keeps its Profile-specific return contract');
const requestSettings = read('app/RequestSettingsScreen.tsx');
check(requestSettings.includes('<SettingsHero'), 'Request Settings keeps its existing Premium screen identity');
check(!requestSettings.includes('ProfileJourneyHero'), 'Request Settings is protected rather than redundantly re-skinned by Profile');

const operationsPortal = read('app/OperationsPortalScreen.tsx');
check(operationsPortal.includes('Platform.OS === \'web\'') || operationsPortal.includes('Platform.OS === "web"'), 'Operations Portal retains explicit web/native presentation split');
check(operationsPortal.includes('ProfileJourneyHero') && operationsPortal.includes("Platform.OS === 'web' ?"), 'Operations Portal keeps web chrome separate and uses Profile journey chrome in the native branch');

const roster = read('app/components/RosterImport.tsx');
check(countCall(roster, 'onSnapshot') === 2, 'Roster Import keeps exactly two realtime listeners');
check(countCall(roster, 'getDoc') === 1, 'Roster Import keeps one direct getDoc call');
check(countCall(roster, 'getDocs') === 2, 'Roster Import keeps two direct getDocs calls');
check(countCall(roster, 'setDoc') === 2, 'Roster Import keeps two direct setDoc calls');
check(countCall(roster, 'writeBatch') === 11, 'Roster Import keeps eleven writeBatch call sites');
check(countCall(roster, 'httpsCallable') === 3, 'Roster Import keeps three callable Function call sites');

const opContracts = {
  'App.tsx': { getDoc: 2, getDocs: 2, httpsCallable: 1 },
  'app/AccessRequestsScreen.tsx': { getDocs: 1, httpsCallable: 1 },
  'app/EmployeeManagementScreen.tsx': { getDoc: 2, getDocs: 6, setDoc: 1, updateDoc: 3, writeBatch: 1, httpsCallable: 1 },
  'app/HelpfulToolsScreen.tsx': {},
  'app/IdealSettingsScreen.tsx': { getDoc: 2, setDoc: 2 },
  'app/OperationsPortalScreen.tsx': { getDocs: 5, updateDoc: 2, addDoc: 2, writeBatch: 3, httpsCallable: 1 },
  'app/OrienteeDirectoryScreen.tsx': {},
  'app/OwnerPasswordResetScreen.tsx': { httpsCallable: 1 },
  'app/PrivacyPolicyScreen.tsx': { setDoc: 1 },
  'app/ResourceTableScreen.tsx': { getDoc: 2, setDoc: 1 },
  'app/RespiratoryEquipmentAdminScreen.tsx': {},
  'app/StaffDirectoryScreen.tsx': {},
  'app/StaffPersonnelFileLookupScreen.tsx': {},
  'app/StaffScheduleLookupScreen.tsx': {},
  'app/appControl/AppControlScreen.tsx': {},
  'app/showcase/ExecutiveShowcaseControlScreen.tsx': {},
};
const dataOps = ['getDoc', 'getDocs', 'onSnapshot', 'setDoc', 'updateDoc', 'addDoc', 'deleteDoc', 'writeBatch', 'runTransaction', 'httpsCallable'];
for (const [rel, expected] of Object.entries(opContracts)) {
  const source = read(rel);
  for (const op of dataOps) {
    const wanted = expected[op] || 0;
    check(countCall(source, op) === wanted, `${rel} preserves ${op} call-site count (${wanted})`);
  }
}

const appControl = read('app/appControl/AppControlScreen.tsx');
check(appControl.includes('ProfileJourneyHero'), 'App Control has Premium Owner journey chrome');
check(appControl.includes('onRefresh') || appControl.includes('refresh'), 'App Control retains refresh capability');

const policy = read('app/PrivacyPolicyScreen.tsx');
check(policy.includes('requireAccept'), 'Policy screen preserves mandatory-acceptance mode');
check(countCall(policy, 'setDoc') === 1, 'Policy acceptance write count remains unchanged');

const access = read('app/AccessRequestsScreen.tsx');
check(access.includes('httpsCallable'), 'Access Requests keeps server-enforced review action');
const ownerReset = read('app/OwnerPasswordResetScreen.tsx');
check(ownerReset.includes('httpsCallable'), 'Owner password reset keeps server-enforced reset action');

const packageJson = read('package.json');
check(packageJson.includes('expo-linear-gradient'), 'Existing Expo gradient dependency supports the journey chrome');

console.log(`\nProfile Deep Experience v1.2 smoke passed: ${checks} assertions.`);
