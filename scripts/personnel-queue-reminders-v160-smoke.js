"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const source = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");
const notifications = require("../functions/personnelNotifications");

let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, "0")} ${label}`);
}

function atRiyadh(hour, minute) {
  return new Date(Date.UTC(2026, 8, 28, hour - 3, minute, 0));
}

check("Review and Booking reminder slots are exact", () => {
  assert.deepEqual([...notifications.REVIEW_BOOKING_REMINDER_SLOTS], ["08:30", "11:30", "13:30", "14:30"]);
});

check("Filing reminder slots are exactly 08:30 and 13:30", () => {
  assert.deepEqual([...notifications.FILING_REMINDER_SLOTS], ["08:30", "13:30"]);
});

check("Expiry processing remains 08:30 only", () => {
  assert.equal(notifications.EXPIRY_PROCESSING_SLOT, "08:30");
});

check("Riyadh slot resolver is timezone-explicit", () => {
  assert.equal(notifications.resolveRiyadhReminderSlot(atRiyadh(8, 30)), "08:30");
  assert.equal(notifications.resolveRiyadhReminderSlot(atRiyadh(11, 30)), "11:30");
  assert.equal(notifications.resolveRiyadhReminderSlot(atRiyadh(13, 30)), "13:30");
  assert.equal(notifications.resolveRiyadhReminderSlot(atRiyadh(14, 30)), "14:30");
});

check("Unexpected invocation time fails closed", () => {
  assert.throws(() => notifications.resolveRiyadhReminderSlot(atRiyadh(12, 30)), /personnel_reminder_slot_not_configured/);
});

check("08:30 runs Review Booking Filing and Expiry", () => {
  assert.deepEqual(notifications.reminderPolicyForSlot("08:30"), {
    slot: "08:30", review: true, booking: true, filing: true, expiry: true,
  });
});

check("11:30 runs Review and Booking only", () => {
  assert.deepEqual(notifications.reminderPolicyForSlot("11:30"), {
    slot: "11:30", review: true, booking: true, filing: false, expiry: false,
  });
});

check("13:30 runs Review Booking and Filing without Expiry", () => {
  assert.deepEqual(notifications.reminderPolicyForSlot("13:30"), {
    slot: "13:30", review: true, booking: true, filing: true, expiry: false,
  });
});

check("14:30 runs Review and Booking only", () => {
  assert.deepEqual(notifications.reminderPolicyForSlot("14:30"), {
    slot: "14:30", review: true, booking: true, filing: false, expiry: false,
  });
});

check("08:30 preserves the legacy daily dispatch identity", () => {
  assert.equal(
    notifications.queueDispatchEventKey({ dateKey: "2026-09-28", slot: "08:30", lane: "review", recipientEmployeeId: "8994" }),
    "personnel_queue:2026-09-28:review:8994",
  );
});

check("later slots have independent deterministic dispatch identities", () => {
  const keys = ["11:30", "13:30", "14:30"].map((slot) => notifications.queueDispatchEventKey({
    dateKey: "2026-09-28", slot, lane: "review", recipientEmployeeId: "8994",
  }));
  assert.equal(new Set(keys).size, 3);
  assert(keys.every((key) => key.includes("2026-09-28") && key.endsWith(":review:8994")));
});

const indexSource = source("functions/index.js");
check("Cloud Scheduler cron is exact and uses Asia/Riyadh", () => {
  const start = indexSource.indexOf("exports.dailyPersonnelWorkflowNotifications");
  assert(start >= 0);
  const block = indexSource.slice(start, start + 1000);
  assert(block.includes('.schedule("30 7,8,11,13,14 * * *")'));
  assert(block.includes('if (riyadhHour(scheduledAt) === 7)'));
  assert(block.includes('runDailyClinicalEducatorQueueSummary(scheduledAt)'));
  assert(block.includes('.timeZone("Asia/Riyadh")'));
});

check("scheduled event timestamp drives slot identity", () => {
  assert(indexSource.includes("context?.timestamp ? new Date(context.timestamp) : new Date()"));
});

const serverSource = source("functions/personnelNotifications.js");
check("queue counts remain server-authoritative Firestore aggregations", () => {
  assert(serverSource.includes("queryRef.count().get()"));
  assert(serverSource.includes('.where("status", "==", "needs_review")'));
  assert(serverSource.includes('.where("filingStatus", "==", "pending")'));
});

check("non-Filing slots skip the Filing aggregation", () => {
  assert(serverSource.includes("policy.filing"));
  assert(serverSource.includes(": Promise.resolve(0)"));
});

check("non-08:30 slots skip employee expiry processing", () => {
  assert(serverSource.includes("const [expiry30, expired1] = policy.expiry"));
});

check("zero queues avoid recipient-resolution reads", () => {
  assert(serverSource.includes("(reviewCount > 0 || filingCount > 0) ? loadTodayCoverageDocs"));
  assert(serverSource.includes("bookingCount > 0 ? loadOperationRecipients"));
});

console.log(`PERSONNEL QUEUE REMINDERS v1.6.0 SMOKE: ${passed} PASS, 0 FAIL`);
