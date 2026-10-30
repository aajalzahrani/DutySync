"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const source = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");

const personnelNotifications = require("../functions/personnelNotifications");
const backendContract = require("../functions/notificationContract");
const routingSource = source("app/notifications/notificationRouting.ts");

let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, "0")} ${label}`);
}

check("9Q prefix audience accepts 9Q family", () => {
  assert.equal(personnelNotifications.is9QCode("9Q"), true);
  assert.equal(personnelNotifications.is9QCode("9Q1"), true);
  assert.equal(personnelNotifications.is9QCode(" 9q-a "), true);
  assert.equal(personnelNotifications.is9QCode("9D"), false);
});

check("Admin Support audience is exactly 9A 9B 9C", () => {
  ["9A", "9B", "9C"].forEach((code) => assert.equal(personnelNotifications.isAdminSupportCode(code), true));
  ["9Q", "9D", "9A1", "9"].forEach((code) => assert.equal(personnelNotifications.isAdminSupportCode(code), false));
});

check("backend notification registry contains Personnel", () => {
  assert(backendContract.CANONICAL_NOTIFICATION_TYPES.includes("personnel"));
  assert.deepEqual(
    backendContract.ALLOWED_ROUTES_BY_TYPE.personnel,
    ["PersonnelFile", "StaffPersonnelFileLookupScreen", "Alerts"],
  );
});

check("client notification registry contains Personnel and both Personnel destinations", () => {
  assert(routingSource.includes("'personnel',"));
  assert(routingSource.includes("'PersonnelFile',"));
  assert(routingSource.includes("'StaffPersonnelFileLookupScreen',"));
  assert(routingSource.includes("canonicalType === 'personnel'"));
  assert(routingSource.includes("initialActionLane: lane"));
});


const indexSource = source("functions/index.js");
check("Personnel queue schedule is locked to 08:30 11:30 13:30 14:30 Asia/Riyadh", () => {
  const start = indexSource.indexOf("exports.dailyPersonnelWorkflowNotifications");
  assert(start >= 0);
  const block = indexSource.slice(start, start + 900);
  assert(block.includes('.schedule("30 7,8,11,13,14 * * *")'));
  assert(block.includes('if (riyadhHour(scheduledAt) === 7)'));
  assert(block.includes('runDailyClinicalEducatorQueueSummary(scheduledAt)'));
  assert(block.includes('.timeZone("Asia/Riyadh")'));
  assert(block.includes("context?.timestamp"));
});

const serverSource = source("functions/personnelNotifications.js");
check("employee reminders use exact date equality instead of broad Personnel scans", () => {
  assert(serverSource.includes('.where("expiryDate", "==", expiryDate)'));
  assert(serverSource.includes("MAX_EXPIRY_ROWS_PER_DATE + 1"));
  assert(!serverSource.includes('collection(PERSONNEL_FILES).limit('));
});

check("queue counts use Firestore aggregation", () => {
  assert(serverSource.includes("queryRef.count().get()"));
  assert(serverSource.includes('.where("status", "==", "needs_review")'));
  assert(serverSource.includes('.where("filingStatus", "==", "pending")'));
});

check("employee expiry alerts are In-app only with popup flag", () => {
  assert(serverSource.includes("popupOnFirstAppEntry: true"));
  assert(serverSource.includes("delivery: { inApp: true, push: false }"));
  assert(serverSource.includes("shouldPush: false"));
});

check("administrative queue alerts push only when count is positive", () => {
  assert(serverSource.includes("if (reviewCount > 0)"));
  assert(serverSource.includes("if (bookingCount > 0)"));
  assert(serverSource.includes("if (filingCount > 0)"));
  assert(serverSource.includes("delivery: { inApp: true, push: true }"));
});

check("queue dispatch is idempotent per Riyadh date slot lane and recipient", () => {
  assert(serverSource.includes("queueDispatchEventKey({ dateKey, slot, lane, recipientEmployeeId })"));
  assert(serverSource.includes("personnel_queue:${dateKey}:${slot}:${lane}:${recipientEmployeeId}"));
  assert(serverSource.includes("personnel_expiry:${kind}:${employeeId}:${expiryDate}"));
});

check("30-day and +1-day expiry windows are exact", () => {
  assert(serverSource.includes("addIsoDays(dateKey, 30)"));
  assert(serverSource.includes("addIsoDays(dateKey, -1)"));
});

const providerSource = source("app/notifications/NotificationProvider.tsx");
check("popup is one-time and does not mark the notification read", () => {
  assert(providerSource.includes("popupOnFirstAppEntry"));
  assert(providerSource.includes("dutysync:notifications:popup:v1:"));
  assert(providerSource.includes("AsyncStorage.setItem(seenKey"));
  const popupBlock = providerSource.slice(providerSource.indexOf("async function presentNextPopup"), providerSource.indexOf("const unreadCount"));
  assert(!popupBlock.includes("markNotificationReadOnce"));
});

check("popup is suppressed for View As, demo and web", () => {
  const popupBlock = providerSource.slice(providerSource.indexOf("async function presentNextPopup") - 1200, providerSource.indexOf("const unreadCount"));
  assert(popupBlock.includes("Platform.OS === 'web'"));
  assert(popupBlock.includes("isViewAsActive"));
  assert(popupBlock.includes("isDemo"));
  assert(popupBlock.includes("verificationStatus !== 'verified'"));
});

const platformSource = source("functions/personnelFilePlatform.js");
check("9A 9B 9C duty Admin Support can enter full Personnel Control Center", () => {
  assert(platformSource.includes('new Set(["9A", "9B", "9C"])'));
  assert(platformSource.includes('accessReason: dutyAccessReason'));
  assert(platformSource.includes('"duty_admin_support"'));
});

check("existing 9Q duty access remains intact", () => {
  assert(platformSource.includes('startsWith("9Q")'));
  assert(platformSource.includes('"duty_9q"'));
});

const staffSource = source("app/StaffPersonnelFileLookupScreen.tsx");
check("deep link selects a lane without reducing Control Center capabilities", () => {
  assert(staffSource.includes("initialActionLane"));
  assert(staffSource.includes("setActionLane(initialActionLane as ActionLane)"));
  assert(staffSource.includes("canManageCredentials"));
  assert(staffSource.includes("canAcknowledge"));
});

const appConfig = JSON.parse(source("app.json"));
check("Expo Notifications native plugin is already installed", () => {
  assert(appConfig.expo.plugins.some((entry) => entry === "expo-notifications"));
});

check("iOS already has remote notification background mode", () => {
  assert(appConfig.expo.ios.infoPlist.UIBackgroundModes.includes("remote-notification"));
});

const androidManifest = source("android/app/src/main/AndroidManifest.xml");
check("Android native manifest already has notification support primitives", () => {
  assert(androidManifest.includes("android.permission.RECEIVE_BOOT_COMPLETED"));
  assert(androidManifest.includes("android.permission.VIBRATE"));
});

check("notification release remains on the approved Build 137 native runtime", () => {
  const manifest = JSON.parse(source("app.json"));
  assert.equal(manifest.expo.version, "1.28.87");
  assert.equal(manifest.expo.ios.buildNumber, "137");
  assert.equal(manifest.expo.android.versionCode, 137);
  assert.deepEqual(manifest.expo.runtimeVersion, {policy: "appVersion"});
});

console.log(`Personnel Notifications v1.3.0 smoke: ${passed} PASS, 0 FAIL`);
