import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEMO_PERSONAS,
  createDemoState,
} from '../app/demo/demoRepository';
import {
  dispatchDemoAction,
  getDemoState,
  setDemoState,
} from '../app/demo/demoStore';
import {
  bookDemoEducationalSession,
  cancelDemoEducationalBooking,
  demoEducationalExactEmployeeId,
  endDemoEducationalSession,
  loadDemoEducationalActivityReport,
  loadDemoManagedEducationalActivities,
  loadDemoSpeakerEducationalActivities,
  saveDemoEducationalActivityDraft,
  startDemoEducationalSession,
  updateDemoEducationalActivityStatus,
} from '../app/educationalActivities/educationalActivityDemoRepository';
import { EducationalActivityDraft } from '../app/educationalActivities/educationalActivityTypes';

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

async function main() {
const anchor = '2026-07-27T09:00:00+03:00';
const manager = { ...DEMO_PERSONAS.line_manager, role: 'line_manager', isDemo: true };
setDemoState(createDemoState(anchor));

const initialState = JSON.stringify(getDemoState());
check(
  demoEducationalExactEmployeeId({ employeeId: '00123', employeeIdNormalized: '123' }) === '00123',
  'Demo educational identity preserves leading zeros.',
);
check(
  demoEducationalExactEmployeeId({ employeeId: '123', employeeIdNormalized: '123' }) === '123',
  'Demo educational identity keeps the distinct plain ID.',
);
const managed = await loadDemoManagedEducationalActivities(manager);
check(managed.activities.some((activity) => activity.status === 'draft'), 'Demo Line Manager sees their Draft.');
check(managed.activities.some((activity) => activity.status === 'published'), 'Demo management list is populated.');
const assigned = await loadDemoSpeakerEducationalActivities(manager);
check(assigned.some((activity) => activity.assignment === 'speaker_organizer'), 'Internal assignment includes Speaker & Organizer.');
check(
  assigned.some((activity) => activity.speakerType === 'external' && activity.assignment === 'organizer'),
  'External Speaker Activity is assigned to its internal Organizer only.',
);

const draft: EducationalActivityDraft = {
  title: 'Demo Governance Review',
  description: 'Local review activity',
  classification: 'Clinical Education',
  activityType: 'optional',
  deliveryMode: 'physical',
  speakerType: 'internal',
  speakers: [{
    employeeDocumentId: DEMO_PERSONAS.speaker.id,
    employeeId: DEMO_PERSONAS.speaker.employeeId,
    employeeIdExact: DEMO_PERSONAS.speaker.employeeId,
    fullName: DEMO_PERSONAS.speaker.fullName,
  }],
  externalSpeakers: [],
  organizer: {
    employeeDocumentId: DEMO_PERSONAS.line_manager.id,
    employeeId: DEMO_PERSONAS.line_manager.employeeId,
    employeeIdExact: DEMO_PERSONAS.line_manager.employeeId,
    fullName: DEMO_PERSONAS.line_manager.fullName,
  },
  startDateKey: '2026-07-27',
  endDateKey: '2026-07-27',
  dateMode: 'specific_dates',
  weekdays: [],
  specificDateKeys: ['2026-07-27'],
  timeSlots: [{ key: '0905_1005', startTime: '09:05', endTime: '10:05' }],
  excludedSessionKeys: [],
  capacity: 10,
  audienceKeys: ['all'],
  specificEmployees: [],
  location: 'Demo Training Room',
  meetingLink: '',
  instructionKeys: [],
  instructionNotes: '',
  bookingDeadline: '',
};
const saved = await saveDemoEducationalActivityDraft(draft);
const savedActivity = getDemoState().educationalActivities.find((activity) => activity.id === saved.activityId);
check(savedActivity?.status === 'draft', 'Demo Draft saves locally.');
check(savedActivity?.speakerType === 'internal', 'Demo Internal Speaker mode is preserved.');
check(savedActivity?.organizerId === DEMO_PERSONAS.line_manager.employeeId, 'Demo Organizer is preserved.');

await updateDemoEducationalActivityStatus(saved.activityId, 'published');
check(
  getDemoState().educationalActivities.find((activity) => activity.id === saved.activityId)?.status === 'published',
  'Demo Draft publishes locally.',
);
const sessionId = getDemoState().educationalActivities
  .find((activity) => activity.id === saved.activityId)?.sessions[0]?.id || '';
await bookDemoEducationalSession(saved.activityId, sessionId, manager);
await startDemoEducationalSession(sessionId);
check(
  getDemoState().educationalActivities.find((activity) => activity.id === saved.activityId)?.sessions[0]?.status === 'in_progress',
  'Demo Start Session uses the active lifecycle.',
);

await assert.rejects(
  () => endDemoEducationalSession(sessionId),
  /attendance record\(s\) still need review/,
);
assertions += 1;
await endDemoEducationalSession(sessionId, 'attended_half');
const endedSession = getDemoState().educationalActivities
  .find((activity) => activity.id === saved.activityId)?.sessions[0];
check(endedSession?.status === 'completed' && !!endedSession.actualEndedAt, 'Demo End Session records manual closure.');
check(
  getDemoState().educationalBookings.find((booking) => booking.activityId === saved.activityId)?.attendanceStatus === 'attended_half',
  'Demo bulk Half Session resolves attendance.',
);

const liveReport = await loadDemoEducationalActivityReport(saved.activityId);
check(liveReport.counts.attendedHalf === 1, 'Demo live report includes Half Session attendance.');
check(liveReport.sessionRows.length === 1, 'Demo report includes Session details.');
await updateDemoEducationalActivityStatus(saved.activityId, 'completed');
const finalReport = await loadDemoEducationalActivityReport(saved.activityId);
check(finalReport.final, 'Demo completion produces a final report view.');

setDemoState(createDemoState(anchor));
const extraSession = getDemoState().educationalActivities
  .find((activity) => activity.id === 'DEMO-EDU-002')?.sessions[0];
dispatchDemoAction({
  type: 'book_education',
  activityId: 'DEMO-EDU-002',
  sessionId: extraSession?.id || '',
  employeeId: manager.employeeId,
  extra: true,
});
const extraBooking = getDemoState().educationalBookings.find((booking) =>
  booking.activityId === 'DEMO-EDU-002' && booking.employeeId === manager.employeeId);
check(extraSession != null && getDemoState().educationalActivities
  .find((activity) => activity.id === 'DEMO-EDU-002')?.sessions[0].extraAttendeeCount === extraSession.extraAttendeeCount + 1,
'Demo Extra approval increments only the Extra count.');
await cancelDemoEducationalBooking(extraBooking?.id || '');
const afterExtraCancel = getDemoState().educationalActivities
  .find((activity) => activity.id === 'DEMO-EDU-002')?.sessions[0];
check(afterExtraCancel?.extraAttendeeCount === extraSession?.extraAttendeeCount, 'Demo Extra cancellation decrements Extra once.');
check(afterExtraCancel?.bookedCount === extraSession?.bookedCount, 'Demo Extra cancellation does not change regular seats.');

const mandatoryReport = await loadDemoEducationalActivityReport('DEMO-EDU-001');
check(mandatoryReport.counts.notRegistered > 0, 'Demo Mandatory report includes unregistered Publish-audience members.');
check(
  mandatoryReport.attendanceRows.every((row) => row.employeeName.startsWith('Demo ')),
  'Demo report contains synthetic people only.',
);
check(
  getDemoState().employees.some((employee) => employee.employeeId === '00123')
    && getDemoState().employees.some((employee) => employee.employeeId === '123'),
  'Demo Directory contains distinct leading-zero identity fixtures.',
);

setDemoState(createDemoState(anchor));
check(JSON.stringify(getDemoState()) === initialState, 'Demo reset restores deterministic data.');

const root = path.resolve(__dirname, '..');
const serviceSource = fs.readFileSync(
  path.join(root, 'app', 'educationalActivities', 'educationalActivityService.ts'),
  'utf8',
);
[
  'loadAvailableEducationalSessions',
  'loadManagedEducationalActivities',
  'saveEducationalActivityDraft',
  'startEducationalSession',
  'endEducationalSession',
  'loadEducationalActivityReport',
].forEach((functionName) => {
  const start = serviceSource.indexOf(`export async function ${functionName}`);
  const next = serviceSource.indexOf('\nexport async function ', start + 1);
  const body = serviceSource.slice(start, next < 0 ? serviceSource.length : next);
  check(
    body.indexOf('isEducationalDemoUser') >= 0
      && body.indexOf('isEducationalDemoUser') < body.indexOf('callEducational'),
    `${functionName} routes Demo before production callable access.`,
  );
});

console.log(`Educational Activities Demo management smoke passed: ${assertions} assertions.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
