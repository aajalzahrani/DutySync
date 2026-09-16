"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
require("tsx/cjs");

const { deleteApp, initializeApp } = require("firebase/app");
const { collection, getFirestore, limit, orderBy, query, queryEqual, where } = require("firebase/firestore");

const notification = require("../functions/notificationReliability");
const serverRoles = require("../functions/roles");
const notificationQuery = require("../app/notifications/notificationQuery.ts");

const ROOT = path.resolve(__dirname, "..");

function source(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

function fakeDevicesDb(rows) {
  return {
    collection(name) {
      assert.equal(name, "notificationDevices");
      return {
        where(field, operator, value) {
          assert.equal(field, "employeeId");
          assert.equal(operator, "==");
          return {
            limit() {
              return {
                async get() {
                  return {
                    docs: rows.filter((row) => row.employeeId === value).map((row, index) => ({ id: row.deviceId || `device-${index}`, data: () => row })),
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

const fakeAdmin = {
  firestore: {
    FieldValue: {
      serverTimestamp: () => ({ serverTimestamp: true }),
    },
  },
};

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test("server role aliases normalize to canonical values", () => {
  assert.equal(serverRoles.normalizeRole("Admin"), "owner");
  assert.equal(serverRoles.normalizeRole("Operations"), "operation");
  assert.equal(serverRoles.normalizeRole("Line Manager"), "line_manager");
  assert.equal(serverRoles.normalizeRole("Trainee"), "orientee");
});

test("dynamic expiration blocks notification delivery", () => {
  const employee = {
    identitySyncVersion: 1,
    staffProfile: { status: "Active", lastWorkingDate: "2026-07-31" },
  };
  assert.equal(notification.notificationEligibility(employee, new Date("2026-07-31T12:00:00Z")).eligible, true);
  assert.equal(notification.notificationEligibility(employee, new Date("2026-08-01T12:00:00Z")).eligible, false);
});

test("manual account blocks override active source access", () => {
  const result = notification.notificationEligibility({ staffActive: true, manuallyDisabled: true }, new Date());
  assert.equal(result.eligible, false);
  assert.equal(result.reason, "manual_disabled");
});

test("legacy account preference does not override an enabled device", async () => {
  const db = fakeDevicesDb([{ deviceId: "d1", employeeId: "1306", expoPushToken: "ExpoPushToken[active_token]", enabled: true, registrationStatus: "active", permissionStatus: "granted" }]);
  const targets = await notification.collectDeliveryTargets({ db, employee: { employeeId: "1306", notificationsEnabled: false }, employeeDocId: "001306" });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].legacy, false);
});

test("legacy fallback remains available when permitted", async () => {
  const db = fakeDevicesDb([]);
  const targets = await notification.collectDeliveryTargets({ db, employee: { employeeId: "1306", pushToken: "ExpoPushToken[legacy_token]" }, employeeDocId: "001306" });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].legacy, true);
});

test("legacy disabled preference suppresses only legacy fallback", async () => {
  const db = fakeDevicesDb([]);
  const targets = await notification.collectDeliveryTargets({ db, employee: { employeeId: "1306", pushToken: "ExpoPushToken[legacy_token]", notificationsEnabled: false }, employeeDocId: "001306" });
  assert.equal(targets.length, 0);
});

test("notification document IDs are deterministic", () => {
  const first = notification.notificationDocumentId("event:stable:1306");
  const second = notification.notificationDocumentId("event:stable:1306");
  assert.equal(first, second);
  assert.notEqual(first, notification.notificationDocumentId("event:stable:2407"));
});

test("canonical notification documents preserve string employee IDs", () => {
  const document = notification.buildNotificationDocument({
    admin: fakeAdmin,
    eventKey: "event:stable:001306",
    recipientEmployeeId: "001306",
    type: "swap",
    title: "Title",
    body: "Body",
    entityType: "swap",
    entityId: "swap-1",
  });
  assert.equal(document.recipientEmployeeId, "1306");
  assert.equal(typeof document.recipientEmployeeId, "string");
  assert.equal(document.read, false);
  assert.equal(document.isRead, false);
  assert.deepEqual(document.createdAt, { serverTimestamp: true });
});

test("production canonical query filters the recipient, orders newest first, and preserves page size", async () => {
  const firebaseApp = initializeApp({ projectId: "notification-query-smoke" }, `notification-query-smoke-${Date.now()}`);
  try {
    const firestore = getFirestore(firebaseApp);
    const actual = notificationQuery.buildCanonicalNotificationQuery(firestore, "1306", 50);
    const expected = query(
      collection(firestore, "notifications"),
      where("recipientEmployeeId", "==", "1306"),
      orderBy("createdAt", "desc"),
      limit(50),
    );
    assert(queryEqual(actual, expected));
    assert(!queryEqual(actual, notificationQuery.buildCanonicalNotificationQuery(firestore, "2407", 50)));
    assert(!queryEqual(actual, notificationQuery.buildCanonicalNotificationQuery(firestore, "1306", 51)));
    assert.equal(notificationQuery.CANONICAL_NOTIFICATION_PAGE_SIZE, 50);
  } finally {
    await deleteApp(firebaseApp);
  }
});

test("local post-query ordering is newest-first with deterministic equal-time ID ties", () => {
  const rows = [
    { id: "older", createdAt: "2026-07-20T08:00:00.000Z" },
    { id: "same-b", createdAt: { seconds: Date.parse("2026-07-21T08:00:00.000Z") / 1000 } },
    { id: "legacy-missing-timestamp" },
    { id: "same-a", createdAt: { seconds: Date.parse("2026-07-21T08:00:00.000Z") / 1000 } },
  ];
  assert.deepEqual(
    [...rows].sort(notificationQuery.compareNotificationsNewestFirst).map((row) => row.id),
    ["same-a", "same-b", "older", "legacy-missing-timestamp"],
  );
});

test("app-created canonical notifications provide createdAt before canonicalization", () => {
  const directWriterFiles = [
    "app/BookingsScreen.tsx",
    "app/OperationsPortalScreen.tsx",
    "app/RequestsScreen.tsx",
  ];
  const writeMarkers = [
    "addDoc(collection(db, 'notifications')",
    "batch.set(doc(collection(db, 'notifications'))",
    "writeBatch(db).set(doc(collection(db, 'notifications'))",
    "doc(collection(db, 'notifications'))",
  ];
  let writesChecked = 0;
  directWriterFiles.forEach((relativePath) => {
    const fileSource = source(relativePath);
    writeMarkers.forEach((marker) => {
      let offset = 0;
      while ((offset = fileSource.indexOf(marker, offset)) >= 0) {
        const writeBlock = fileSource.slice(offset, offset + 1800);
        assert(writeBlock.includes("createdAt:"), `${relativePath} notification write is missing createdAt`);
        writesChecked += 1;
        offset += marker.length;
      }
    });
  });
  assert(writesChecked >= 11);

  const functionsSource = source("functions/index.js");
  [
    ["async function createNotificationForUser", "async function createNotificationForUserIfNotRecentDuplicate"],
    ["async function createEventNotification", "async function getEmployeeByEmployeeIdLoose"],
    ["async function createOrienteeEducationNotification", "exports.dailyOrienteeEducationMatchingReminder"],
  ].forEach(([startMarker, endMarker]) => {
    const block = functionsSource.slice(functionsSource.indexOf(startMarker), functionsSource.indexOf(endMarker));
    assert(block.includes("createdAt: admin.firestore.FieldValue.serverTimestamp()"), `${startMarker} is missing a server timestamp`);
  });
  assert(functionsSource.includes("recipientEmployeeId: String(row.recipientEmployeeId || notification.recipientEmployeeId || cleanUserId)"));
});

test("access requests notify only the primary owner employee", () => {
  const functionsSource = source("functions/index.js");
  assert(functionsSource.includes("const PRIMARY_OWNER_EMPLOYEE_ID = '7838'"));
  assert(functionsSource.includes("notifyPrimaryOwnerAboutAccessRequest"));
  assert(!/collection\(['\"]employees['\"]\)\.where\(['\"]role['\"]/.test(functionsSource.slice(functionsSource.indexOf("notifyPrimaryOwnerAboutAccessRequest"), functionsSource.indexOf("async function assertOwner"))));
});

test("Trainer Updated uses the approved exact title and body template", () => {
  const functionsSource = source("functions/index.js");
  const start = functionsSource.indexOf("exports.notifyOrienteeTrainerAssignmentChanged");
  const end = functionsSource.indexOf("async function getOperationRecipients", start);
  const block = functionsSource.slice(start, end);
  assert(block.includes("title: 'Trainer Updated'"));
  assert(block.includes("Your assigned trainer has been changed to ${newTrainerDisplayName}."));
});

test("Trainer Updated in-app creation does not require a push token", () => {
  const functionsSource = source("functions/index.js");
  const start = functionsSource.indexOf("exports.notifyOrienteeTrainerAssignmentChanged");
  const end = functionsSource.indexOf("async function getOperationRecipients", start);
  const block = functionsSource.slice(start, end);
  assert(!block.includes("collectDeliveryTargets"));
  assert(block.includes("createNotificationOnce"));
});

test("notification provider owns one canonical live listener", () => {
  const provider = source("app/notifications/NotificationProvider.tsx");
  assert.equal((provider.match(/onSnapshot\(/g) || []).length, 1);
  assert.equal((provider.match(/buildCanonicalNotificationQuery\(db, notificationIdentity, pageLimit\)/g) || []).length, 2);

  const identityStart = provider.indexOf("const notificationEmployeeId = viewerEmployeeId || employeeId");
  const identityEnd = provider.indexOf("const publish = useCallback", identityStart);
  assert(identityStart >= 0 && identityEnd > identityStart, "notification identity-safety block must remain present");
  const identityBlock = provider.slice(identityStart, identityEnd);
  assert(identityBlock.includes("where('employeeIdNormalized', '==', notificationEmployeeId)"));
  assert(identityBlock.includes("limit(3)"));
  assert.equal((identityBlock.match(/collection\(db,\s*['"]employeeNotificationIdentities['"]\)/g) || []).length, 1);
  assert.equal((identityBlock.match(/collection\(db,\s*['"]employees['"]\)/g) || []).length, 0);

  assert(provider.includes("const unsubscribe = onSnapshot(liveQuery"));
  assert(provider.includes("return unsubscribe"));
  assert(provider.includes("refresh({ includeCanonical: false })"));
});

test("notification device metadata persists exact OTA identity and marks legacy clients unknown", () => {
  const backend = source("functions/notificationReliability.js");
  assert(backend.includes('"appVersion", "buildNumber", "runtimeVersion", "updateId"'));
  assert(backend.includes('runtimeVersion: String(payload?.runtimeVersion || "").trim()'));
  assert(backend.includes('updateId: String(payload?.updateId || "").trim().toLowerCase()'));
});

test("legacy notification queries and final merge behavior remain unchanged", () => {
  const provider = source("app/notifications/NotificationProvider.tsx");
  assert(provider.includes("where('userId', '==', notificationIdentity.employeeIdLegacyNormalized)"));
  assert(provider.includes("where('employeeId', '==', notificationIdentity.employeeIdLegacyNormalized)"));
  assert(provider.includes("if (notificationIdentity.legacyUnique)"));
  assert(!/readLegacy(?:User|Employee):[^\n]*orderBy/.test(provider));
  assert(provider.includes("const byId = new Map<string, NotificationItem>()"));
  assert(provider.includes("byId.set(item.id, item)"));
  assert(provider.includes("notifications.filter((item) => !item.isRead).length"));
});

test("notification tap and response navigation use one allowlisted production resolver", () => {
  const routing = source("app/notifications/notificationRouting.ts");
  const alerts = source("app/AlertsScreen.tsx");
  const coordinator = source("app/notifications/NotificationResponseCoordinator.tsx");
  assert(routing.includes("route: 'Bookings'"));
  assert(routing.includes("operationReview ? 'SwapApprovals' : 'SwapInbox'"));
  assert(routing.includes("route: 'Events'"));
  assert(routing.includes("route: 'MainTabs'"));
  assert(/resolveNotificationRoute\s*\(\s*item\b/.test(alerts));
  assert(coordinator.includes("resolveNotificationRoute(pending"));
  assert(!alerts.includes("navigation.navigate('AccessRequests'"));
  assert(!alerts.includes("navigation.navigate('Bookings'"));
  assert(!alerts.includes("navigation.navigate('Events'"));
});

test("canonical newest-first composite index is declared", () => {
  const indexes = JSON.parse(source("firestore.indexes.json").replace(/^\uFEFF/, ""));
  const matching = indexes.indexes.filter((index) => index.collectionGroup === "notifications");
  assert(matching.some((index) => JSON.stringify(index.fields) === JSON.stringify([
    { fieldPath: "recipientEmployeeId", order: "ASCENDING" },
    { fieldPath: "createdAt", order: "DESCENDING" },
  ])));
});

test("production notification query and registration helpers are wired", () => {
  const helperPath = path.join(ROOT, "app/notifications/notificationQuery.ts");
  const registrationCoordinatorPath = path.join(ROOT, "app/notifications/notificationRegistrationCoordinator.ts");
  assert(fs.existsSync(helperPath), "The production notification query helper is missing");
  assert(fs.existsSync(registrationCoordinatorPath), "The production registration coordinator is missing");

  const provider = source("app/notifications/NotificationProvider.tsx");
  const helper = source("app/notifications/notificationQuery.ts");
  assert(/import\s*\{[\s\S]*?buildCanonicalNotificationQuery[\s\S]*?\}\s*from '\.\/notificationQuery';/.test(provider));
  assert(provider.includes("const liveQuery = buildCanonicalNotificationQuery(db, notificationIdentity, pageLimit)"));
  assert(provider.includes("buildCanonicalNotificationQuery(db, notificationIdentity, pageLimit)"));
  assert(helper.includes("export function buildCanonicalNotificationQuery"));
  assert(helper.includes("export function compareNotificationsNewestFirst"));

  const registration = source("app/notifications/deviceRegistration.ts");
  const registrationCoordinator = source("app/notifications/notificationRegistrationCoordinator.ts");
  assert(registration.includes("createNotificationRegistrationCoordinator"));
  assert(registration.includes("registrationCoordinator.request"));
  assert(registrationCoordinator.includes("const inFlight = new Map<string, InFlightEntry>()"));
  assert(registrationCoordinator.includes(".finally(() =>"));
});

test("Expo token changes are coalesced through the shared registration coordinator", () => {
  const provider = source("app/notifications/NotificationProvider.tsx");
  assert(provider.includes("Notifications.addPushTokenListener"));
  assert(provider.includes("notificationTokenChangeKey(token?.data)"));
  assert(provider.includes("refreshCurrentDevice(false, notificationTokenChangeKey(token?.data))"));
});

test("logout detaches the current device and persists offline retry", () => {
  const registration = source("app/notifications/deviceRegistration.ts");
  const session = source("app/session/AppSessionContext.tsx");
  assert(registration.includes("PENDING_DETACH_KEY"));
  assert(registration.includes("disableCurrentNotificationDeviceForLogout"));
  assert(session.includes("disableCurrentNotificationDeviceForLogout(user)"));
});

test("cold-start and foreground notification responses share one coordinator", () => {
  const coordinator = source("app/notifications/NotificationResponseCoordinator.tsx");
  assert(coordinator.includes("addNotificationResponseReceivedListener"));
  assert(coordinator.includes("getLastNotificationResponseAsync"));
  assert(coordinator.includes("PENDING_KEY"));
});

test("notification response dedupe and recipient validation are persisted", () => {
  const coordinator = source("app/notifications/NotificationResponseCoordinator.tsx");
  assert(coordinator.includes("HANDLED_KEY"));
  assert(coordinator.includes("notificationMatchesIdentity(pending"));
  assert(coordinator.includes("activeResponseIdRef.current !== pending.responseId"));
  assert(coordinator.includes("markResponseHandled"));
});

test("orientee users can open personal Alerts", () => {
  const home = source("app/HomeScreen.tsx");
  const cardStart = home.indexOf("<TodayShiftCard");
  const cardEnd = cardStart >= 0 ? home.indexOf("/>", cardStart) : -1;
  assert(cardStart >= 0 && cardEnd > cardStart, "TodayShiftCard invocation is missing");
  const cardInvocation = home.slice(cardStart, cardEnd + 2);
  assert(cardInvocation.includes("onAlerts={() => navigation.navigate('Alerts', { user })}"));
  assert(!cardInvocation.includes("isOrientee"));
  assert(home.includes("onPress={onAlerts}"));
});

test("badge lifecycle follows the shared unread count", () => {
  const provider = source("app/notifications/NotificationProvider.tsx");
  const session = source("app/session/AppSessionContext.tsx");
  assert(provider.includes("Notifications.setBadgeCountAsync(unreadCount)"));
  assert(session.includes("Notifications.setBadgeCountAsync(0)"));
});

test("denied notification permission exposes Open Settings", () => {
  const settings = source("app/ProfileGroupDetailScreen.tsx");
  assert(settings.includes("Linking.openSettings()"));
  assert(settings.includes("Open Settings"));
});

test("stale offline management actions are hidden or rejected", () => {
  const requests = source("app/RequestsScreen.tsx");
  const profile = source("app/ProfileScreen.tsx");
  const swapService = source("app/swapDecisionService.ts");
  assert(requests.includes("verificationStatus === 'verified'"));
  assert(profile.includes("verificationStatus === 'verified'"));
  assert(swapService.includes("verificationStatus !== 'verified'"));
});

test("invalid Expo tokens are disabled from tickets and receipts", () => {
  const functionsSource = source("functions/index.js");
  assert(functionsSource.includes("errorCode === 'DeviceNotRegistered'"));
  assert(functionsSource.includes("disableReceiptDeliveryTarget"));
  assert(functionsSource.includes("disabledReason: reason"));
});

test("receipt retry is bounded", () => {
  const functionsSource = source("functions/index.js");
  assert(functionsSource.includes("const exhausted = attempts >= 5"));
  assert(functionsSource.includes("Math.pow(2, attempts - 1)"));
});

test("required notification Functions are exported", () => {
  const functionsSource = source("functions/index.js");
  [
    "registerNotificationDevice",
    "setNotificationDeviceEnabled",
    "disableCurrentNotificationDevice",
    "syncNotificationDevicesOnEmployeeAccessChange",
    "markNotificationRead",
    "previewBroadcastRecipients",
    "sendBroadcastNotification",
    "notifyOrienteeTrainerAssignmentChanged",
    "sendPushOnNotificationCreated",
    "processPushDeliveryReceipts",
  ].forEach((name) => assert(functionsSource.includes(`exports.${name}`), `${name} export is missing`));
});

test("deleted legacy notification modules have no runtime references", () => {
  const runtimeFiles = ["App.tsx"];
  function collect(directory) {
    fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "archivev1") collect(full);
      } else if (/\.(ts|tsx|js)$/.test(entry.name)) runtimeFiles.push(path.relative(ROOT, full));
    });
  }
  collect(path.join(ROOT, "app"));
  const combined = runtimeFiles.map(source).join("\n");
  ["shiftReminder", "sendPush", "useNotifications", "usePushNotifications"].forEach((name) => {
    assert(!new RegExp(`(?:from|require\\s*\\()\\s*['\"][^'\"]*${name}`).test(combined), `${name} remains imported`);
  });
});

test("OTA runtime values follow app.json release metadata", () => {
  const appConfig = JSON.parse(source("app.json"));
  const currentVersion = String(appConfig.expo.version || "");
  const androidVersionCode = Number(appConfig.expo.android.versionCode);
  const iosBuildNumber = String(appConfig.expo.ios.buildNumber || "");
  assert.match(currentVersion, /^\d+\.\d+\.\d+$/);
  assert(Number.isInteger(androidVersionCode) && androidVersionCode > 0);
  assert.equal(iosBuildNumber, String(androidVersionCode));
  assert.equal(appConfig.expo.runtimeVersion.policy, "appVersion");
});

(async () => {
  for (const row of tests) {
    await row.fn();
    console.log(`PASS: ${row.name}`);
  }
  console.log(`Notification reliability smoke passed: ${tests.length}/${tests.length}`);
})().catch((error) => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
