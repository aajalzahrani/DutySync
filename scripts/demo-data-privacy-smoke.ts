import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createDemoState,
  DEMO_PERSONAS,
} from '../app/demo/demoRepository';
import {
  isLegacyDemoSessionCache,
  shouldClearProductionSession,
  shouldPersistProductionSession,
} from '../app/demo/demoSessionBoundary';

const root = path.resolve(process.cwd());
const fixtureFiles = [
  'app/demo/demoRepository.ts',
  'app/demoData.ts',
];
const fixtureSource = fixtureFiles.map((file) => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
const appSource = fs.readFileSync(path.join(root, 'App.tsx'), 'utf8');
const sessionSource = fs.readFileSync(path.join(root, 'app/session/AppSessionContext.tsx'), 'utf8');
const state = createDemoState('2026-07-27T09:00:00+03:00');

let assertions = 0;
function check(value: unknown, message: string) {
  assertions += 1;
  assert.ok(value, message);
}

const sourceEmails = Array.from(fixtureSource.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi), (match) => match[0].toLowerCase());
check(sourceEmails.length >= 5, 'Demo fixtures contain representative fictional emails.');
sourceEmails.forEach((email) => check(email.endsWith('@example.invalid'), `${email} uses the reserved invalid domain.`));

check(!/\b(?:\+?966|05)\d{8}\b/.test(fixtureSource), 'Demo fixtures contain no Saudi mobile-like number.');
check(!/\b999\d{3}\b/.test(fixtureSource), 'Legacy real-looking Demo Employee IDs were removed.');
check(!/@dutysync\.local\b/i.test(fixtureSource), 'Legacy non-reserved Demo email domain was removed.');
check(!/(firebaseio|firebasedatabase|googleapis|cloudfunctions|sharepoint|onedrive)\b/i.test(fixtureSource), 'Demo fixtures contain no production service URL.');
check(!/(ExponentPushToken|ExpoPushToken)\[[^\]]+\]/.test(fixtureSource), 'Demo fixtures contain no push token.');
check(!/\bDSA1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.\d+\b/.test(fixtureSource), 'Demo fixtures contain no production QR secret payload.');
check(!/https?:\/\/(?!example\.invalid\b)/i.test(fixtureSource), 'Every Demo fixture URL uses example.invalid.');
check(!/(photoURL|remoteImage|avatarUrl)\s*:/.test(fixtureSource), 'Demo fixtures contain no remote profile image.');

Object.values(DEMO_PERSONAS).forEach((persona) => {
  check(persona.isDemo === true, `${persona.key} is explicitly a Demo persona.`);
  check(persona.employeeId.startsWith('DEMO-'), `${persona.key} uses a Demo Employee ID.`);
  check(persona.fullName.startsWith('Demo '), `${persona.key} uses a fictional Demo name.`);
  check(persona.email.endsWith('@example.invalid'), `${persona.key} uses example.invalid.`);
  check(/^0{6,}\d{1,4}$/.test(persona.phone), `${persona.key} uses an unmistakably dummy phone value.`);
  check(/^\d{4}$/.test(persona.extension), `${persona.key} has a searchable Demo extension.`);
});

state.employees.forEach((employee) => {
  check(employee.fullName.startsWith('Demo '), `${employee.employeeId} has a fictional name.`);
  check(employee.email.endsWith('@example.invalid'), `${employee.employeeId} has a reserved email.`);
  check(/^0{6,}\d{1,4}$/.test(employee.phone), `${employee.employeeId} has a non-operational phone.`);
});
check(
  state.employees.some((employee) => employee.employeeId === '00123')
    && state.employees.some((employee) => employee.employeeId === '123'),
  'Demo identity collision fixtures preserve both exact string IDs.',
);

const urls = Array.from(JSON.stringify(state).matchAll(/https?:\/\/[^"\\\s]+/g), (match) => match[0]);
check(urls.length >= 2, 'Demo scenarios include safe meeting/document links.');
urls.forEach((url) => check(url.startsWith('https://example.invalid/'), `${url} is isolated to example.invalid.`));

check(state.anchorIso === '2026-07-27T09:00:00+03:00', 'Demo clock preserves one stable anchor.');
check(state.rosterItems.every((item) => item.employeeId === 'DEMO-LM-0001'), 'Demo schedule contains only the fixed Demo Line Manager.');
check(DEMO_PERSONAS.line_manager.role === 'line_manager', 'Demo base role is exactly Line Manager.');
check(!fixtureSource.includes('set_persona'), 'Demo fixtures expose no persona-switch action.');
check(state.notifications.every((item) => item.id.startsWith('DEMO-')), 'Demo notifications use Demo-only identifiers.');
check(state.educationalActivities.every((item) => item.id.startsWith('DEMO-EDU-')), 'Demo Activities use Demo-only identifiers.');
check(state.educationalBookings.every((item) => item.id.startsWith('DEMO-EDU-BOOKING-')), 'Demo bookings use Demo-only identifiers.');
check(state.equipmentDevices.every((item) => item.documentId.startsWith('DEMO-EQ-')), 'Demo equipment uses local-only identifiers.');
check(!shouldPersistProductionSession(DEMO_PERSONAS.line_manager), 'Demo identity is never written to the production session cache.');
check(shouldPersistProductionSession({ employeeId: '001306', role: 'employee' }), 'Production identity keeps the existing session cache behavior.');
check(!shouldClearProductionSession(DEMO_PERSONAS.line_manager), 'Leaving Demo does not clear a production session cache.');
check(shouldClearProductionSession({ employeeId: '001306', role: 'employee' }), 'Production sign-out still clears the production session cache.');
check(isLegacyDemoSessionCache(DEMO_PERSONAS.line_manager), 'A legacy cached Demo identity is detected for cleanup at boot.');
check(sessionSource.includes('shouldPersistProductionSession(user)'), 'The live session writer applies the Demo persistence boundary.');
check(sessionSource.includes('shouldClearProductionSession(previousUser)'), 'The live session clearer preserves production cache when leaving Demo.');
check(
  sessionSource.indexOf('if (isDemoUser(user))')
    < sessionSource.indexOf('await Notifications.setBadgeCountAsync(0)'),
  'Demo sign-out returns before production notification cleanup and Firebase sign-out.',
);
check(
  appSource.includes("if (isDemoUser(parsedUser))")
    && appSource.includes("await AsyncStorage.removeItem('currentUser').catch(() => null)"),
  'App boot removes a legacy Demo identity from the production session key.',
);

console.log(`Demo data privacy smoke passed: ${assertions} assertions.`);
