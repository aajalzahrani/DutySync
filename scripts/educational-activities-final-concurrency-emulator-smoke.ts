import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const requireFromScript = createRequire(__filename);
const admin = requireFromScript(path.resolve(__dirname, '..', 'functions', 'node_modules', 'firebase-admin'));
const {
  createEducationalActivitiesFunctions,
} = requireFromScript(path.resolve(__dirname, '..', 'functions', 'educationalActivities.js'));

const projectId = process.env.GCLOUD_PROJECT
  || process.env.GOOGLE_CLOUD_PROJECT
  || 'demo-dutysync-educational';
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Run this test with the Firestore emulator.');
}

class TestHttpsError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const functions = {
  https: {
    HttpsError: TestHttpsError,
    onCall: (handler: (request: unknown) => unknown) => handler,
  },
};
const functionsV1 = {
  tasks: {
    taskQueue: () => ({ onDispatch: (handler: unknown) => handler }),
  },
  pubsub: {
    schedule: () => ({
      timeZone: () => ({ onRun: (handler: unknown) => handler }),
    }),
  },
};

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

async function seedEmployee(db: any, id: string, uid: string, employeeId: string, role: string) {
  await db.collection('employees').doc(id).set({
    authUid: uid,
    employeeId,
    employeeIdExact: employeeId,
    employeeIdNormalized: employeeId.replace(/^0+/, '') || '0',
    fullName: `Demo ${employeeId}`,
    role,
    staffActive: true,
  });
}

async function main() {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const app = admin.initializeApp({ projectId }, `educational-final-concurrency-${suffix}`);
  const db = admin.firestore(app);
  const ownerUid = `owner-${suffix}`;
  const ownerDocId = `owner-doc-${suffix}`;
  await seedEmployee(db, ownerDocId, ownerUid, '00001', 'owner');

  const api = createEducationalActivitiesFunctions({
    functions,
    functionsV1,
    admin,
    db,
    evaluateEmployeeAccess: () => ({ allowed: true }),
    todayIsoRiyadh: () => '2026-07-27',
  });
  const request = (data: Record<string, unknown>) => ({
    data,
    auth: { uid: ownerUid, token: { email: 'owner@example.invalid' } },
  });

  try {
    const sessionActivityId = `session-activity-${suffix}`;
    const sessionId = `session-${suffix}`;
    const startedAt = admin.firestore.Timestamp.fromMillis(Date.now() - 30_000);
    await db.collection('educationalActivities').doc(sessionActivityId).set({
      title: 'Concurrent Session End',
      activityType: 'optional',
      status: 'in_progress',
      createdByAuthUid: ownerUid,
      updatedAt: admin.firestore.Timestamp.now(),
    });
    await db.collection('educationalActivitySessions').doc(sessionId).set({
      activityId: sessionActivityId,
      status: 'in_progress',
      attendanceOpen: true,
      actualStartedAt: startedAt,
      startsAt: startedAt,
      endsAt: admin.firestore.Timestamp.fromMillis(Date.now() + 60_000),
      attendedCount: 0,
      attendedHalfCount: 0,
      noShowCount: 0,
      attendanceCount: 0,
    });
    const sessionBookings = Array.from({ length: 7 }, (_, index) => ({
      id: `session-booking-${suffix}-${String(index).padStart(2, '0')}`,
      employeeId: `00${index + 10}`,
    }));
    await Promise.all(sessionBookings.map(({ id, employeeId }, index) => (
      db.collection('educationalActivityBookings').doc(id).set({
        activityId: sessionActivityId,
        sessionId,
        status: index % 2 ? 'booked' : 'extra_approved',
        bookingType: index % 2 ? 'regular' : 'extra',
        employeeIdExact: employeeId,
        employeeIdNormalized: employeeId,
        identitySchemaVersion: 2,
        attendanceStatus: 'not_recorded',
      })
    )));

    const endResults = await Promise.all([
      api.endEducationalSession(request({ sessionId, bulkAttendanceStatus: 'no_show' })),
      api.endEducationalSession(request({ sessionId, bulkAttendanceStatus: 'no_show' })),
    ]);
    check(endResults.every((result: any) => result.status === 'completed'), 'Concurrent End Session calls complete safely.');
    const endedSession = await db.collection('educationalActivitySessions').doc(sessionId).get();
    check(endedSession.data()?.status === 'completed', 'Session has one completed terminal state.');
    check(endedSession.data()?.endingStatus === 'completed', 'A stale failure did not overwrite successful Session closure.');
    check(endedSession.data()?.noShowCount === sessionBookings.length, 'Bulk attendance count is exact.');
    const endedBookings = await db.collection('educationalActivityBookings')
      .where('sessionId', '==', sessionId)
      .get();
    check(
      endedBookings.docs.every((item: any) => item.data()?.attendanceStatus === 'no_show'),
      'Every unresolved booking was resolved exactly once.',
    );
    const history = await db.collection('educationalActivities')
      .doc(sessionActivityId)
      .collection('attendanceHistory')
      .get();
    check(history.size === sessionBookings.length, 'Concurrent retry does not duplicate attendance history.');

    const completionActivityId = `completion-activity-${suffix}`;
    const completionSessionId = `completion-session-${suffix}`;
    const activityRef = db.collection('educationalActivities').doc(completionActivityId);
    await activityRef.set({
      title: 'Concurrent Completion',
      classification: 'Clinical Education',
      activityType: 'optional',
      deliveryMode: 'physical',
      speakerType: 'internal',
      speakers: [],
      externalSpeakers: [],
      organizer: {
        employeeAuthUid: ownerUid,
        employeeDocumentId: ownerDocId,
        employeeIdExact: '00001',
        fullName: 'Demo Owner',
        identitySchemaVersion: 2,
      },
      location: 'Training Room',
      status: 'in_progress',
      createdByAuthUid: ownerUid,
      publishedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 120_000),
      updatedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 60_000),
      reportStatus: 'none',
    });
    await db.collection('educationalActivitySessions').doc(completionSessionId).set({
      activityId: completionActivityId,
      sessionDateKey: '2026-07-27',
      status: 'completed',
      attendanceOpen: false,
      startsAt: admin.firestore.Timestamp.fromMillis(Date.now() - 120_000),
      endsAt: admin.firestore.Timestamp.fromMillis(Date.now() - 90_000),
      actualStartedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 120_000),
      actualEndedAt: admin.firestore.Timestamp.fromMillis(Date.now() - 90_000),
      capacity: 500,
      deliveryMode: 'physical',
      location: 'Training Room',
      speakerNames: [],
      reminderVersion: 1,
    });
    const completionBookings = Array.from({ length: 240 }, (_, index) => ({
      id: `completion-booking-${suffix}-${String(index).padStart(4, '0')}`,
      employeeId: `0${10000 + index}`,
    }));
    const writer = db.bulkWriter();
    completionBookings.forEach(({ id, employeeId }, index) => {
      writer.set(db.collection('educationalActivityBookings').doc(id), {
        activityId: completionActivityId,
        sessionId: completionSessionId,
        status: 'booked',
        bookingType: 'regular',
        employeeIdExact: employeeId,
        employeeIdNormalized: employeeId,
        employeeName: `Demo Participant ${index}`,
        identitySchemaVersion: 2,
        attendanceStatus: index % 3 === 0 ? 'attended_half' : 'attended',
        attendanceMethod: 'manual',
        attendanceRecordedAt: admin.firestore.Timestamp.now(),
        attendanceRecordedBy: `employeeAuth:${ownerUid}`,
        reminderVersion: 1,
      });
    });
    await writer.close();

    const completionResults = await Promise.all([
      api.updateEducationalActivityStatus(request({ activityId: completionActivityId, status: 'completed' })),
      api.updateEducationalActivityStatus(request({ activityId: completionActivityId, status: 'completed' })),
    ]);
    check(completionResults.every((result: any) => result.status === 'completed'), 'Concurrent Complete Activity calls converge safely.');
    const completedActivity = await activityRef.get();
    check(completedActivity.data()?.status === 'completed', 'Activity reaches one completed terminal state.');
    check(completedActivity.data()?.completionStatus === 'completed', 'A stale failure did not overwrite successful completion.');
    const operationId = completedActivity.data()?.completionOperationId;
    const operation = await activityRef.collection('completionOperations').doc(operationId).get();
    check(operation.data()?.verificationComplete === true, 'Completion verification manifest is complete.');
    check(operation.data()?.bookingPropagationComplete === true, 'Booking propagation manifest is complete.');
    check(operation.data()?.sessionPropagationComplete === true, 'Session propagation manifest is complete.');
    check(operation.data()?.reportVerified === true, 'Report chunks were verified before finalization.');
    check(operation.data()?.status === 'completed', 'Completion operation has one terminal state.');
    const reports = await activityRef.collection('reports').get();
    check(reports.size === 1, 'Concurrent completion creates one deterministic final report.');
    const reportData = reports.docs[0].data();
    check(reportData.status === 'complete', 'Final report manifest is complete.');
    check(
      typeof reportData.chunkManifestHash === 'string' && reportData.chunkManifestHash.length === 64,
      'Final report stores a verified chunk-manifest hash.',
    );

    await activityRef.set({ status: 'completing' }, { merge: true });
    await assert.rejects(
      () => api.updatePublishedEducationalActivity(request({
        activityId: completionActivityId,
        changes: { title: 'Must Not Write During Completion' },
      })),
      /completion|published activity/i,
    );
    assertions += 1;
    await assert.rejects(
      () => api.sendEducationalMandatoryAnnouncement(request({ activityId: completionActivityId })),
      /completion|Mandatory activity/i,
    );
    assertions += 1;
    await assert.rejects(
      () => api.updateEducationalActivityStatus(request({ activityId: completionActivityId, status: 'cancelled' })),
      /completion/i,
    );
    assertions += 1;

    console.log(`Educational Activities final concurrency emulator smoke passed: ${assertions} assertions.`);
  } finally {
    await app.delete();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
