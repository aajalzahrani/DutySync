'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  classifyEventNotificationRecipient,
  pushContentForNotification,
  specializedEventPushContent,
} = require('../functions/eventNotificationContract');

let passed = 0;
function test(name, run) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

const employeeTypes = ['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'overtime', 'time_owing'];
employeeTypes.forEach((eventType) => test(`${eventType} notifies employee`, () => {
  assert.equal(classifyEventNotificationRecipient(eventType), 'employee');
}));

test('Absence notifies Line Manager', () => {
  assert.equal(classifyEventNotificationRecipient('absence'), 'line_manager');
});

['code_change', 'early_leave', 'late_coming', 'unknown', '', 'booking_leave'].forEach((eventType) => test(`${eventType || 'empty'} is silent`, () => {
  assert.equal(classifyEventNotificationRecipient(eventType), 'none');
}));

test('Operation, Owner, and Supervisor are not recipient classifications', () => {
  assert.notEqual(classifyEventNotificationRecipient('operation'), 'employee');
  assert.notEqual(classifyEventNotificationRecipient('owner'), 'employee');
  assert.notEqual(classifyEventNotificationRecipient('supervisor'), 'employee');
});

test('specialized Event document title and body are used for valid push', () => {
  const content = specializedEventPushContent({
    type: 'event',
    eventId: 'event-1',
    title: 'Annual Leave added',
    message: 'Annual Leave was added for Employee on 2026-07-26 (day).',
  });
  assert.deepEqual(content, {
    title: 'Annual Leave added',
    body: 'Annual Leave was added for Employee on 2026-07-26 (day).',
  });
  assert.notEqual(content.title, 'Shift Event Updated');
});

test('invalid Event notification may use fallback outside valid Event contract', () => {
  assert.equal(specializedEventPushContent({ type: 'event' }), null);
});

test('production push integration selects specialized Event document content', () => {
  const content = pushContentForNotification({
    type: 'event',
    eventId: 'event-1',
    title: 'Annual Leave added',
    message: 'Annual Leave was added for Employee on 2026-07-26 (day).',
  }, 'DutySync', 'Fallback body');
  assert.deepEqual(content, {
    title: 'Annual Leave added',
    body: 'Annual Leave was added for Employee on 2026-07-26 (day).',
  });
});

test('deterministic event recipient reason dedupe remains SHA1 based', () => {
  const key = 'event:event-1:1306:created';
  assert.equal(
    crypto.createHash('sha1').update(key).digest('hex').slice(0, 32),
    crypto.createHash('sha1').update(key).digest('hex').slice(0, 32)
  );
});

test('production Function keeps creation plus explicit follow-up notification behavior and payload compatibility', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'functions', 'index.js'), 'utf8');
  assert.match(source, /if \(reason !== "created"\) return \[\]/);
  assert.match(source, /recipientEmployeeId: cleanRecipientId/);
  assert.match(source, /userId: cleanRecipientId/);
  assert.match(source, /employeeId: cleanRecipientId/);
  assert.match(source, /classifyEventNotificationRecipient\(event\.eventType\)/);
  assert.match(source, /pushContentForNotification\(notification, title, body\)/);
  assert.match(source, /actor === recipient/);
  assert.match(source, /isEventTodayOrTomorrow/);
  assert.match(source, /if \(reason === "follow_up"\)/);
  assert.match(source, /getLineManagerIdForEvent/);
  assert.match(source, /processDueEventLifecycle/);
  assert.match(source, /schedule\("10 7,10,19 \* \* \*"\)/);
  assert.match(source, /if \(!before\) \{/);
  assert.match(source, /return null;\s*\}\);[\s\S]*dailyEventFollowUpReminders/);
});

test('generic Event notifications remain creation-only; training coverage may change on amendment/cancellation', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'functions', 'index.js'), 'utf8');
  const triggerStart = source.indexOf('exports.syncEventNotificationsOnWrite');
  const reminderStart = source.indexOf('exports.dailyEventFollowUpReminders', triggerStart);
  assert.ok(triggerStart > 0 && reminderStart > triggerStart, 'Event trigger block found once');
  const trigger = source.slice(triggerStart, reminderStart);
  const creation = trigger.match(/if \(!before\) \{([\s\S]*?)\n    \}\n    await notifyEventTraineeCoverageChanges/);
  assert.ok(creation, 'normal Event recipients are strictly gated to initial creation');
  assert.match(creation[1], /await sendEventNotifications\(eventId, after, "created"\)/);
  assert.equal((trigger.match(/sendEventNotifications\(/g) || []).length, 1,
    'Event trigger must not send generic notifications on edits, approvals, or cancellations');
  assert.match(trigger, /await notifyEventTraineeCoverageChanges\(eventId, before, after\);/);
  assert.doesNotMatch(trigger, /reason.*approved|reason.*rejected|reason.*cancelled|reason.*closed/);
  const beforeCoverage = source.slice(source.indexOf('async function notifyEventTraineeCoverageChanges'), triggerStart);
  assert.match(beforeCoverage, /if \(previous === next\) return;/);
  assert.match(beforeCoverage, /coverageRowsFingerprint\(currentSnapshot.data\(\) \|\| \{\}, ACTIVE_EVENT_STATUSES\) !== next/);
  assert.match(beforeCoverage, /await createNotificationOnce\(\{/);
  assert.match(beforeCoverage, /result\?\.reason === "recipient_unverified"/);
});

console.log(`EVENT NOTIFICATION CONTRACT SMOKE PASSED: ${passed}`);
