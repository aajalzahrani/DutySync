import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { notificationDisplayTimestampMs, resolveNotificationDisplayDate } from '../app/notifications/notificationDisplayTime';
import { buildDemoLoadStatsSaveRecord, readDemoLoadStats } from '../app/loadStats/loadStatsDemoService';
import { applyDemoAction, createDemoState } from '../app/demo/demoRepository';
import { createLoadStatsSelection } from '../app/loadStats/loadStatsIdentity';
import type { LoadStatsPersistedData } from '../app/loadStats/loadStatsTypes';

const require = createRequire(import.meta.url);
const { buildNotificationDocument } = require('../functions/notificationReliability.js');

let assertions = 0;
function check(value: unknown, message: string) {
  assert.ok(value, message);
  assertions += 1;
}

const malformedLoadStats = {
  type: 'load_stats_reminder',
  createdAt: {},
  loadStatsDate: '2026-08-18',
  loadStatsReminderRun: '0645',
};
const fallbackDate = resolveNotificationDisplayDate(malformedLoadStats);
check(fallbackDate instanceof Date, 'Malformed Load Stats reminder gets a deterministic metadata fallback date.');
assert.equal(fallbackDate?.toISOString(), '2026-08-18T03:45:00.000Z'); assertions += 1;
assert.equal(notificationDisplayTimestampMs(malformedLoadStats), fallbackDate?.getTime()); assertions += 1;
assert.equal(resolveNotificationDisplayDate({ type: 'request', createdAt: {} }), null); assertions += 1;

const serializedTimestamp = resolveNotificationDisplayDate({ createdAt: { _seconds: 1_777_000_000, _nanoseconds: 500_000_000 } });
check(serializedTimestamp instanceof Date, 'Serialized Admin/Firestore timestamp fallback is accepted.');
assert.equal(serializedTimestamp?.getTime(), 1_777_000_000_500); assertions += 1;

const selection = createLoadStatsSelection({ dateKey: '2026-08-18', shift: 'DAY', group: 'cc' });
const initialState = createDemoState('2026-08-18T04:00:00.000Z');
const initialRead = readDemoLoadStats(initialState.loadStatsShifts, selection);
assert.equal(initialRead.status, 'not_submitted'); assertions += 1;

const saved = buildDemoLoadStatsSaveRecord({
  selection,
  areas: ['GICU', 'NCCU'],
  values: { GICU: '34', NCCU: '0' },
  operationalStates: { GICU: 'active', NCCU: 'no_patients' },
  ideals: { GICU: 17, NCCU: 17 },
  actor: { employeeId: 'DEMO-0002', fullName: 'Demo Manager' },
}, '2026-08-18T04:10:00.000Z');
const typedSavedData: LoadStatsPersistedData = saved.data;
const savedState = applyDemoAction(initialState, { type: 'save_load_stats', documentId: saved.documentId, data: typedSavedData });
const savedRead = readDemoLoadStats(savedState.loadStatsShifts, selection);
assert.equal(savedRead.status, 'submitted'); assertions += 1;
if (savedRead.status === 'submitted') {
  assert.equal(savedRead.documentData.areas?.GICU?.hours, 34); assertions += 1;
  assert.equal(savedRead.documentData.areas?.NCCU?.operationalStatus, 'no_patients'); assertions += 1;
  assert.equal(savedRead.documentData.updatedByName, 'Demo Manager'); assertions += 1;
}

const clinicSelection = createLoadStatsSelection({ dateKey: '2026-08-18', shift: 'CLINIC', group: 'clinics' });
const clinicSaved = buildDemoLoadStatsSaveRecord({
  selection: clinicSelection,
  areas: ['PFT'],
  values: { PFT: '3' },
  ideals: { PFT: 0 },
  actor: { employeeId: 'DEMO-0002', fullName: 'Demo Manager' },
}, '2026-08-18T04:11:00.000Z');
assert.equal(clinicSaved.data.areas?.PFT?.patientCount, 3); assertions += 1;
assert.equal(clinicSaved.data.areas?.PFT?.operationalStatus, undefined); assertions += 1;

const legacyState: any = { ...initialState };
delete legacyState.loadStatsShifts;
const legacySavedState = applyDemoAction(legacyState, { type: 'save_load_stats', documentId: saved.documentId, data: saved.data });
assert.equal(legacySavedState.loadStatsShifts?.[saved.documentId]?.date, '2026-08-18'); assertions += 1;

class ServerTimestampSentinel {
  readonly marker = 'server-timestamp-sentinel';
  _toFieldTransform() { return this.marker; }
}
const sentinel = new ServerTimestampSentinel();
const notificationDocument = buildNotificationDocument({
  admin: { firestore: { FieldValue: { serverTimestamp: () => sentinel } } },
  notificationId: 'notification_demo',
  eventKey: 'load_stats_reminder:2026-08-18:DAY:GC:0645:1306',
  recipientEmployeeId: '1306',
  type: 'load_stats_reminder',
  title: 'Reminder · GC Load Stats',
  body: 'GC Load Stats are incomplete.',
  entityType: 'load_stats',
  entityId: '2026-08-18_DAY_GC',
  targetRoute: 'LoadStats',
  data: { loadStatsDate: '2026-08-18', loadStatsReminderRun: '0645' },
});
assert.strictEqual(notificationDocument.createdAt, sentinel); assertions += 1;

const root = process.cwd();
const alertsSource = fs.readFileSync(path.join(root, 'app', 'AlertsScreen.tsx'), 'utf8');
const loadStatsSource = fs.readFileSync(path.join(root, 'app', 'LoadStatsScreen.tsx'), 'utf8');
const notificationReliabilitySource = fs.readFileSync(path.join(root, 'functions', 'notificationReliability.js'), 'utf8');
check(alertsSource.includes('formatAlertDateTime(item)'), 'Alerts renders the normalized notification display time.');
check(!alertsSource.includes('formatDateTime(item.createdAt)'), 'Alerts no longer stringifies malformed createdAt objects.');
check(loadStatsSource.includes('demoMode.isDemoMode') && loadStatsSource.includes('readDemoLoadStats'), 'Load Stats reads local Demo state in Demo/Showcase mode.');
const demoDispatchIndex = loadStatsSource.indexOf("demoMode.dispatch({ type: 'save_load_stats'");
const demoSaveStart = demoDispatchIndex >= 0
  ? loadStatsSource.lastIndexOf('if (demoMode.isDemoMode) {', demoDispatchIndex)
  : -1;
const productionSaveStart = loadStatsSource.indexOf('await saveLoadStats(saveInput);', Math.max(0, demoDispatchIndex));
const demoReturnIndex = loadStatsSource.indexOf('return;', Math.max(0, demoDispatchIndex));
check(
  demoDispatchIndex >= 0
    && demoSaveStart >= 0
    && demoSaveStart < demoDispatchIndex
    && demoReturnIndex > demoDispatchIndex
    && productionSaveStart > demoReturnIndex,
  'Load Stats writes remain local in Demo mode.',
);
check(notificationReliabilitySource.indexOf('const document = sanitizeFirestoreValue({') < notificationReliabilitySource.indexOf('createdAt: admin.firestore.FieldValue.serverTimestamp()'), 'Notification server timestamp is attached after payload sanitization.');

console.log(`Alerts + Demo Load Stats regression smoke passed: ${assertions} assertions.`);
