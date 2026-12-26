"use strict";

const {
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
} = require("./employeeIdentity");
const { normalizeRole } = require("./roles");
const { createNotificationOnce } = require("./notificationReliability");

const CREDENTIAL_SUBMISSIONS = "personnelCredentialSubmissions";
const BOOKING_SUBMISSIONS = "personnelBookingSubmissions";
const PERSONNEL_FILES = "personnelFiles";
const ROSTER_DAILY_COVERAGE = "rosterDailyCoverage";
const EMPLOYEES = "employees";

const ADMIN_SUPPORT_CODES = new Set(["9A", "9B", "9C"]);
const REVIEW_BOOKING_REMINDER_SLOTS = new Set(["08:30", "11:30", "13:30", "14:30"]);
const FILING_REMINDER_SLOTS = new Set(["08:30", "13:30"]);
const EXPIRY_PROCESSING_SLOT = "08:30";
const MAX_EXPIRY_ROWS_PER_DATE = 200;
const MAX_OPERATION_RECIPIENTS = 50;

function cleanText(value, maxLength = 300) {
  return String(value == null ? "" : value).normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isoDateKey(value) {
  const text = cleanText(value, 30).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function addIsoDays(dateKey, days) {
  const key = isoDateKey(dateKey);
  if (!key) return "";
  const [year, month, day] = key.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + Number(days || 0)));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

function resolveRiyadhReminderSlot(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Riyadh",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = parts.find((part) => part.type === "hour")?.value || "";
  const minute = parts.find((part) => part.type === "minute")?.value || "";
  const slot = `${hour}:${minute}`;
  if (!REVIEW_BOOKING_REMINDER_SLOTS.has(slot)) {
    throw new Error(`personnel_reminder_slot_not_configured:${slot}`);
  }
  return slot;
}

function reminderPolicyForSlot(slot) {
  const key = cleanText(slot, 5);
  return {
    slot: key,
    review: REVIEW_BOOKING_REMINDER_SLOTS.has(key),
    booking: REVIEW_BOOKING_REMINDER_SLOTS.has(key),
    filing: FILING_REMINDER_SLOTS.has(key),
    expiry: key === EXPIRY_PROCESSING_SLOT,
  };
}

function queueDispatchEventKey({ dateKey, slot, lane, recipientEmployeeId }) {
  if (slot === "08:30") {
    return `personnel_queue:${dateKey}:${lane}:${recipientEmployeeId}`;
  }
  return `personnel_queue:${dateKey}:${slot}:${lane}:${recipientEmployeeId}`;
}

function normalizeScheduleCode(value) {
  return cleanText(value, 80).toUpperCase().replace(/\s+/g, "");
}

function is9QCode(value) {
  return normalizeScheduleCode(value).startsWith("9Q");
}

function isAdminSupportCode(value) {
  return ADMIN_SUPPORT_CODES.has(normalizeScheduleCode(value));
}

function coverageArray(data, keys) {
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return [];
}

function coverageMembers(coverage) {
  return [
    ...coverageArray(coverage, ["onDutyStaffDay", "dayStaff", "staffDay", "staff"]),
    ...coverageArray(coverage, ["onDutyStaffNight", "nightStaff", "staffNight"]),
    ...coverageArray(coverage, ["coverageStaff", "educationStaff"]),
  ];
}

function memberEmployeeId(member) {
  try {
    return canonicalEmployeeId(member?.employeeIdNormalized || member?.employeeId || member?.id || "");
  } catch {
    return "";
  }
}

function memberCode(member) {
  return normalizeScheduleCode(member?.shiftCode || member?.code || member?.scheduleAssignment || member?.assignment || "");
}

async function loadTodayCoverageDocs(db, dateKey) {
  const ids = ["cc", "gc", "ambulatory", "admin"].map((type) => `${dateKey}_${type}`);
  const docs = await Promise.all(ids.map((id) => db.collection(ROSTER_DAILY_COVERAGE).doc(id).get()));
  return docs.filter((docSnap) => docSnap.exists).map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }));
}

function collectRosterRecipients(coverageDocs, predicate) {
  const recipients = new Map();
  for (const coverage of coverageDocs) {
    for (const member of coverageMembers(coverage)) {
      const employeeId = memberEmployeeId(member);
      const code = memberCode(member);
      if (employeeId && predicate(code, coverage)) recipients.set(employeeId, { employeeId, code });
    }
  }
  return Array.from(recipients.values());
}

async function loadOperationRecipients(db, now) {
  const snapshot = await db.collection(EMPLOYEES)
    .where("role", "==", "operation")
    .where("isActive", "==", true)
    .limit(MAX_OPERATION_RECIPIENTS + 1)
    .get();
  if (snapshot.size > MAX_OPERATION_RECIPIENTS) throw new Error("personnel_operation_recipient_limit_exceeded");
  return snapshot.docs
    .map((docSnap) => {
      const data = docSnap.data() || {};
      let employeeId = "";
      try {
        employeeId = canonicalEmployeeId(data.employeeIdNormalized || data.employeeId || docSnap.id);
      } catch {
        employeeId = "";
      }
      return { employeeId, data };
    })
    .filter((item) => item.employeeId && normalizeRole(item.data.role) === "operation" && evaluateEmployeeAccess(item.data, todayIsoRiyadh(now)).allowed);
}

async function exactQueueCount(queryRef) {
  const aggregate = await queryRef.count().get();
  return Number(aggregate.data().count || 0);
}

function plural(count, singular, pluralText = `${singular}s`) {
  return Number(count) === 1 ? singular : pluralText;
}

async function createAdminQueueNotification({
  db,
  admin,
  dateKey,
  slot,
  recipientEmployeeId,
  lane,
  count,
}) {
  const configs = {
    review: {
      title: "Personnel review required",
      body: `${count} ${plural(count, "certificate")} ${count === 1 ? "requires" : "require"} review and approval.`,
    },
    booking: {
      title: "Booking approval required",
      body: `${count} ${plural(count, "booking")} ${count === 1 ? "is" : "are"} awaiting approval.`,
    },
    filing: {
      title: "Personnel filing required",
      body: `${count} ${plural(count, "certificate")} ${count === 1 ? "requires" : "require"} filing.`,
    },
  };
  const config = configs[lane];
  if (!config || !count) return { created: false, reason: "empty_queue" };

  return createNotificationOnce({
    db,
    admin,
    eventKey: queueDispatchEventKey({ dateKey, slot, lane, recipientEmployeeId }),
    recipientEmployeeId,
    type: "personnel",
    title: config.title,
    body: config.body,
    pushTitle: config.title,
    pushBody: config.body,
    entityType: "personnel_queue",
    entityId: `${dateKey}:${slot}:${lane}`,
    targetRoute: "StaffPersonnelFileLookupScreen",
    data: {
      personnelNotificationKind: "queue",
      personnelLane: lane,
      queueCount: count,
      reminderSlot: slot,
      eventDate: dateKey,
      delivery: { inApp: true, push: true },
      shouldPush: true,
      priority: "normal",
    },
  });
}

function currentCredentialItem(fileData, requirementKey) {
  const key = cleanText(requirementKey, 90);
  return (Array.isArray(fileData?.items) ? fileData.items : [])
    .find((item) => cleanText(item?.certificateKey || item?.requirementKey, 90) === key) || null;
}

async function loadCurrentExpiryRows(db, expiryDate) {
  const snapshot = await db.collection(CREDENTIAL_SUBMISSIONS)
    .where("expiryDate", "==", expiryDate)
    .limit(MAX_EXPIRY_ROWS_PER_DATE + 1)
    .get();
  if (snapshot.size > MAX_EXPIRY_ROWS_PER_DATE) throw new Error(`personnel_expiry_row_limit_exceeded:${expiryDate}`);

  const candidates = snapshot.docs
    .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
    .filter((row) => cleanText(row.status, 40) === "approved")
    .filter((row) => cleanText(row.employeeId, 100) && cleanText(row.requirementKey, 90));

  const employeeIds = Array.from(new Set(candidates.map((row) => {
    try {
      return canonicalEmployeeId(row.employeeId);
    } catch {
      return "";
    }
  }).filter(Boolean)));

  const refs = employeeIds.map((employeeId) => db.collection(PERSONNEL_FILES).doc(employeeId));
  const fileSnaps = refs.length ? await db.getAll(...refs) : [];
  const filesByEmployeeId = new Map();
  fileSnaps.forEach((snap, index) => {
    if (snap?.exists) filesByEmployeeId.set(employeeIds[index], snap.data() || {});
  });

  return candidates.filter((row) => {
    let employeeId = "";
    try {
      employeeId = canonicalEmployeeId(row.employeeId);
    } catch {
      return false;
    }
    const file = filesByEmployeeId.get(employeeId);
    const item = currentCredentialItem(file, row.requirementKey);
    return !!item
      && cleanText(item.evidenceSubmissionId, 160) === row.id
      && isoDateKey(item.expiryDate) === expiryDate;
  });
}

function certificateNames(rows) {
  return Array.from(new Set(rows
    .map((row) => cleanText(row.requirementName || row.certificateName || row.requirementKey, 140))
    .filter(Boolean)));
}

function employeeExpiryMessage(kind, names, expiryDate) {
  const joined = names.length <= 2
    ? names.join(" and ")
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  if (kind === "expiry_30d") {
    return names.length === 1
      ? `Your ${joined} will expire in 30 days on ${expiryDate}.`
      : `${names.length} certificates will expire in 30 days on ${expiryDate}: ${joined}.`;
  }
  return names.length === 1
    ? `Your ${joined} expired on ${expiryDate}. Please upload an updated certificate.`
    : `${names.length} certificates expired on ${expiryDate}: ${joined}. Please upload updated certificates.`;
}

async function createEmployeeExpiryNotifications({ db, admin, dateKey, kind, expiryDate }) {
  const rows = await loadCurrentExpiryRows(db, expiryDate);
  const byEmployee = new Map();
  for (const row of rows) {
    let employeeId = "";
    try {
      employeeId = canonicalEmployeeId(row.employeeId);
    } catch {
      employeeId = "";
    }
    if (!employeeId) continue;
    if (!byEmployee.has(employeeId)) byEmployee.set(employeeId, []);
    byEmployee.get(employeeId).push(row);
  }

  let created = 0;
  for (const [employeeId, employeeRows] of byEmployee.entries()) {
    const names = certificateNames(employeeRows);
    if (!names.length) continue;
    const title = kind === "expiry_30d" ? "Certificate expiry reminder" : "Certificate expired";
    const body = employeeExpiryMessage(kind, names, expiryDate);
    const result = await createNotificationOnce({
      db,
      admin,
      eventKey: `personnel_expiry:${kind}:${employeeId}:${expiryDate}`,
      recipientEmployeeId: employeeId,
      type: "personnel",
      title,
      body,
      entityType: "personnel_expiry",
      entityId: `${employeeId}:${expiryDate}:${kind}`,
      targetRoute: "PersonnelFile",
      data: {
        personnelNotificationKind: kind,
        personnelFilter: kind === "expiry_30d" ? "expiring" : "expired",
        personnelRequirementKey: employeeRows.length === 1 ? cleanText(employeeRows[0].requirementKey, 90) : "",
        expiryDate,
        requirementKeys: employeeRows.map((row) => cleanText(row.requirementKey, 90)).filter(Boolean),
        popupOnFirstAppEntry: true,
        delivery: { inApp: true, push: false },
        shouldPush: false,
        priority: "normal",
        eventDate: dateKey,
      },
    });
    if (result.created) created += 1;
  }
  return { candidates: rows.length, recipients: byEmployee.size, created };
}

async function runDailyPersonnelNotifications({ db, admin, now = new Date() }) {
  const dateKey = todayIsoRiyadh(now);
  const slot = resolveRiyadhReminderSlot(now);
  const policy = reminderPolicyForSlot(slot);
  const thirtyDayExpiry = addIsoDays(dateKey, 30);
  const yesterday = addIsoDays(dateKey, -1);

  const [reviewCount, bookingCount, filingCount] = await Promise.all([
    policy.review
      ? exactQueueCount(db.collection(CREDENTIAL_SUBMISSIONS).where("status", "==", "needs_review"))
      : Promise.resolve(0),
    policy.booking
      ? exactQueueCount(db.collection(BOOKING_SUBMISSIONS).where("status", "==", "needs_review"))
      : Promise.resolve(0),
    policy.filing
      ? exactQueueCount(db.collection(CREDENTIAL_SUBMISSIONS).where("filingStatus", "==", "pending"))
      : Promise.resolve(0),
  ]);

  const [coverageDocs, operationRecipients] = await Promise.all([
    (reviewCount > 0 || filingCount > 0) ? loadTodayCoverageDocs(db, dateKey) : Promise.resolve([]),
    bookingCount > 0 ? loadOperationRecipients(db, now) : Promise.resolve([]),
  ]);

  const reviewRecipients = reviewCount > 0
    ? collectRosterRecipients(coverageDocs, (code) => is9QCode(code))
    : [];
  const adminSupportRecipients = filingCount > 0
    ? collectRosterRecipients(
      coverageDocs.filter((coverage) => String(coverage.id || "").endsWith("_admin")),
      (code) => isAdminSupportCode(code),
    )
    : [];

  const [expiry30, expired1] = policy.expiry
    ? await Promise.all([
      createEmployeeExpiryNotifications({ db, admin, dateKey, kind: "expiry_30d", expiryDate: thirtyDayExpiry }),
      createEmployeeExpiryNotifications({ db, admin, dateKey, kind: "expired_1d", expiryDate: yesterday }),
    ])
    : [
      { skipped: true, slot, candidates: 0, recipients: 0, created: 0 },
      { skipped: true, slot, candidates: 0, recipients: 0, created: 0 },
    ];

  let reviewCreated = 0;
  if (reviewCount > 0) {
    for (const recipient of reviewRecipients) {
      const result = await createAdminQueueNotification({
        db, admin, dateKey, slot, recipientEmployeeId: recipient.employeeId, lane: "review", count: reviewCount,
      });
      if (result.created) reviewCreated += 1;
    }
  }

  let bookingCreated = 0;
  if (bookingCount > 0) {
    for (const recipient of operationRecipients) {
      const result = await createAdminQueueNotification({
        db, admin, dateKey, slot, recipientEmployeeId: recipient.employeeId, lane: "booking", count: bookingCount,
      });
      if (result.created) bookingCreated += 1;
    }
  }

  let filingCreated = 0;
  if (filingCount > 0) {
    for (const recipient of adminSupportRecipients) {
      const result = await createAdminQueueNotification({
        db, admin, dateKey, slot, recipientEmployeeId: recipient.employeeId, lane: "filing", count: filingCount,
      });
      if (result.created) filingCreated += 1;
    }
  }

  return {
    dateKey,
    slot,
    policy,
    counts: { reviewCount, bookingCount, filingCount },
    recipients: {
      review9Q: reviewRecipients.length,
      operation: operationRecipients.length,
      filingAdminSupport: adminSupportRecipients.length,
    },
    created: {
      employeeExpiry30: expiry30.created,
      employeeExpired1: expired1.created,
      reviewPush: reviewCreated,
      bookingPush: bookingCreated,
      filingPush: filingCreated,
    },
    expiry: { expiry30, expired1 },
  };
}

module.exports = {
  ADMIN_SUPPORT_CODES,
  REVIEW_BOOKING_REMINDER_SLOTS,
  FILING_REMINDER_SLOTS,
  EXPIRY_PROCESSING_SLOT,
  is9QCode,
  isAdminSupportCode,
  resolveRiyadhReminderSlot,
  reminderPolicyForSlot,
  queueDispatchEventKey,
  runDailyPersonnelNotifications,
};
