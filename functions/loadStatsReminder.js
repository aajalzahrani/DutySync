"use strict";

const { canonicalEmployeeId } = require("./employeeIdentity");
const { createRosterOperationScope } = require('./rosterOperationScope.cjs');
const {
  createNotificationOnce,
  notificationEligibility,
} = require("./notificationReliability");

const TIME_ZONE = "Asia/Riyadh";
const DAY_CODES = Object.freeze(["DS", "AD", "PD", "GDS"]);
const NIGHT_CODES = Object.freeze(["NS", "AN", "PN", "GNS"]);
const GROUPS = Object.freeze(["CC", "GC"]);

const RUN_CONFIG = Object.freeze({
  "0400": Object.freeze({ targetShift: "DAY", responsibleShift: "NIGHT", reminderStage: "initial" }),
  "0645": Object.freeze({ targetShift: "DAY", responsibleShift: "NIGHT", reminderStage: "reminder" }),
  "1600": Object.freeze({ targetShift: "NIGHT", responsibleShift: "DAY", reminderStage: "initial" }),
  "1845": Object.freeze({ targetShift: "NIGHT", responsibleShift: "DAY", reminderStage: "reminder" }),
});

function text(value) {
  return String(value ?? "").trim();
}

function normalizeEmployeeId(value) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return "";
  }
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function riyadhCalendarDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function addIsoDateDays(dateKey, count) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(dateKey));
  if (!match) throw new Error(`Invalid ISO date: ${dateKey}`);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  date.setUTCDate(date.getUTCDate() + count);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function resolveReminderContext(runKey, calendarDate) {
  const config = RUN_CONFIG[runKey];
  if (!config) throw new Error(`Unsupported Load Stats reminder run: ${runKey}`);
  const targetDate = text(calendarDate);
  return Object.freeze({
    runKey,
    targetDate,
    targetShift: config.targetShift,
    responsibleShift: config.responsibleShift,
    reminderStage: config.reminderStage,
    rosterServiceDate: config.responsibleShift === "NIGHT"
      ? addIsoDateDays(targetDate, -1)
      : targetDate,
    supervisorCodes: config.responsibleShift === "NIGHT" ? NIGHT_CODES : DAY_CODES,
  });
}

function configuredAreaNames(settings, group) {
  const key = group === "CC" ? "ccAreas" : "gcAreas";
  const value = settings?.[key];
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value).map(text).filter(Boolean);
}

function loadStatsDocumentId(targetDate, targetShift, group) {
  return `${targetDate}_${targetShift}_${group}`;
}

function evaluateLoadStatsCompleteness({ settings, group, documentData, targetDate, targetShift }) {
  const configuredAreas = configuredAreaNames(settings, group);
  const documentId = loadStatsDocumentId(targetDate, targetShift, group);
  if (!configuredAreas.length) {
    return Object.freeze({
      group,
      documentId,
      complete: false,
      safeToNotify: false,
      reason: "coverage_settings_missing",
      configuredAreas,
      missingAreas: [],
    });
  }
  if (!documentData || typeof documentData !== "object") {
    return Object.freeze({
      group,
      documentId,
      complete: false,
      safeToNotify: true,
      reason: "document_missing",
      configuredAreas,
      missingAreas: configuredAreas,
    });
  }
  const exactSelection = text(documentData.date) === targetDate
    && text(documentData.shift).toUpperCase() === targetShift
    && text(documentData.group).toUpperCase() === group;
  if (!exactSelection) {
    return Object.freeze({
      group,
      documentId,
      complete: false,
      safeToNotify: true,
      reason: "selection_mismatch",
      configuredAreas,
      missingAreas: configuredAreas,
    });
  }
  const areas = documentData.areas && typeof documentData.areas === "object" ? documentData.areas : {};
  const schemaVersion = Number(documentData.schemaVersion || 0);
  const submissionStatus = text(documentData.submissionStatus).toLowerCase();
  const explicitStateRequired = Number.isFinite(schemaVersion) && schemaVersion >= 2;
  const areaReasons = {};
  const missingAreas = configuredAreas.filter((area) => {
    const row = areas?.[area];
    const raw = row?.hours ?? row?.actualHours;
    const value = Number(raw);
    const operationalStatus = text(row?.operationalStatus).toLowerCase();

    if (operationalStatus === "active") {
      if (Number.isFinite(value) && value > 0) return false;
      areaReasons[area] = "active_requires_positive_hours";
      return true;
    }
    if (operationalStatus === "no_patients" || operationalStatus === "closed") {
      if (Number.isFinite(value) && value === 0) return false;
      areaReasons[area] = "inactive_status_requires_zero_hours";
      return true;
    }
    if (!explicitStateRequired && Number.isFinite(value) && value > 0) {
      return false;
    }
    areaReasons[area] = explicitStateRequired ? "operational_status_required" : "legacy_hours_missing_or_zero";
    return true;
  });
  const submissionIncomplete = explicitStateRequired && submissionStatus !== "complete";
  const incompleteAreas = submissionIncomplete && missingAreas.length === 0 ? configuredAreas : missingAreas;
  return Object.freeze({
    group,
    documentId,
    complete: !submissionIncomplete && incompleteAreas.length === 0,
    safeToNotify: true,
    reason: submissionIncomplete ? "submission_incomplete" : incompleteAreas.length ? "areas_incomplete" : "complete",
    configuredAreas,
    missingAreas: incompleteAreas,
    areaReasons: Object.freeze(areaReasons),
  });
}

function effectiveSupervisorGroup(row, sourceGroup) {
  const shiftCode = text(row?.shiftCode).toUpperCase();
  if (shiftCode === "GDS" || shiftCode === "GNS") return "GC";
  const explicitArea = text(row?.area || row?.effectiveArea).toUpperCase();
  if (explicitArea === "CC" || explicitArea === "GC") return explicitArea;
  const rosterType = text(row?.rosterType || row?.sourceRosterType).toUpperCase();
  if (rosterType === "CC" || rosterType === "GC") return rosterType;
  return text(sourceGroup).toUpperCase();
}

function collectResponsibleSupervisorsFromDocuments(documents, allowedCodes, targetGroup) {
  const allowed = new Set((allowedCodes || []).map((code) => text(code).toUpperCase()));
  const normalizedTargetGroup = text(targetGroup).toUpperCase();
  const recipients = new Map();
  (Array.isArray(documents) ? documents : []).forEach((entry) => {
    const rows = Array.isArray(entry?.data?.coverageStaff) ? entry.data.coverageStaff : [];
    rows.forEach((row) => {
      const shiftCode = text(row?.shiftCode).toUpperCase();
      const employeeId = normalizeEmployeeId(row?.employeeIdNormalized || row?.employeeId);
      const effectiveGroup = effectiveSupervisorGroup(row, entry?.sourceGroup);
      if (!allowed.has(shiftCode) || !employeeId || effectiveGroup !== normalizedTargetGroup) return;
      const current = recipients.get(employeeId) || { employeeId, shiftCodes: [] };
      if (!current.shiftCodes.includes(shiftCode)) current.shiftCodes.push(shiftCode);
      recipients.set(employeeId, current);
    });
  });
  return Array.from(recipients.values()).map((recipient) => Object.freeze({
    employeeId: recipient.employeeId,
    shiftCodes: Object.freeze([...recipient.shiftCodes]),
  }));
}

function collectResponsibleSupervisors(rosterData, allowedCodes, targetGroup = "") {
  const sourceGroup = text(targetGroup).toUpperCase();
  return collectResponsibleSupervisorsFromDocuments(
    [{ sourceGroup, data: rosterData }],
    allowedCodes,
    sourceGroup,
  );
}

function reminderEventKey({ runKey, targetDate, targetShift, group, employeeId }) {
  return `load_stats_reminder:${targetDate}:${targetShift}:${group}:${runKey}:${normalizeEmployeeId(employeeId)}`;
}

function reminderCopy({ group, targetShift, reminderStage }) {
  const shiftLabel = targetShift === "DAY" ? "Day Shift" : "Night Shift";
  if (reminderStage === "reminder") {
    return Object.freeze({
      title: `Reminder · ${group} Load Stats`,
      body: `${group} Load Stats for the upcoming ${shiftLabel} are still incomplete. Please complete them before handover.`,
    });
  }
  return Object.freeze({
    title: `Next Shift Load Stats · ${group}`,
    body: `${group} Load Stats for the upcoming ${shiftLabel} are incomplete. Please complete them before handover.`,
  });
}

async function loadEmployeeForReminder(db, employeeId) {
  const direct = await db.collection("employees").doc(employeeId).get();
  if (direct.exists) return { id: direct.id, data: direct.data() || {} };
  const snapshot = await db.collection("employees")
    .where("employeeIdNormalized", "==", employeeId)
    .limit(2)
    .get();
  if (snapshot.size !== 1) return null;
  const docSnap = snapshot.docs[0];
  return { id: docSnap.id, data: docSnap.data() || {} };
}

function exactEmployeeId(employee, fallback) {
  return text(
    employee?.employeeIdExact
      || employee?.employeeIdRaw
      || employee?.staffProfile?.employeeId
      || employee?.employeeId
      || fallback,
  ).normalize("NFKC").replace(/\s+/g, "").toUpperCase();
}

function buildRunSummary(context) {
  return {
    runKey: context.runKey,
    targetDate: context.targetDate,
    targetShift: context.targetShift,
    rosterServiceDate: context.rosterServiceDate,
    reminderStage: context.reminderStage,
    groups: {},
    notificationsCreated: 0,
    duplicateNotifications: 0,
    skippedRecipients: 0,
  };
}

function runLoadStatsReminder(options) {
  const scope = createRosterOperationScope({ db: options.db });
  return scope.run(() => runLoadStatsReminderForRoster(options, scope));
}

async function runLoadStatsReminderForRoster({ db, admin, runKey, now = new Date(), logger = console, createNotification = createNotificationOnce, eligibilityForEmployee = notificationEligibility }, scope) {
  const calendarDate = riyadhCalendarDate(now);
  const context = resolveReminderContext(runKey, calendarDate);
  const summary = buildRunSummary(context);
  const settingsSnap = await db.doc("settings/coverage").get();
  const settings = settingsSnap.exists ? settingsSnap.data() || {} : null;
  const notificationDb = new Proxy(db, { get(target, key) {
    if (key === 'runTransaction') return scope.runTransaction;
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  } });

  for (const group of GROUPS) {
    const documentId = loadStatsDocumentId(context.targetDate, context.targetShift, group);
    const loadStatsSnap = await db.collection("loadStatsShifts").doc(documentId).get();
    const completeness = evaluateLoadStatsCompleteness({
      settings,
      group,
      documentData: loadStatsSnap.exists ? loadStatsSnap.data() || {} : null,
      targetDate: context.targetDate,
      targetShift: context.targetShift,
    });
    summary.groups[group] = {
      complete: completeness.complete,
      reason: completeness.reason,
      missingAreas: completeness.missingAreas,
      responsibleRecipients: [],
    };

    if (!completeness.safeToNotify) {
      logger.error("Load Stats reminder skipped: coverage settings unavailable", { group, ...context });
      continue;
    }
    if (completeness.complete) continue;

    const rosterIds = GROUPS.map((sourceGroup) => ({
      sourceGroup,
      rosterId: `${context.rosterServiceDate}_${sourceGroup.toLowerCase()}`,
    }));
    const coverage = await scope.read('rosterDailyCoverage');
    const rosterSnapshots = await Promise.all(
      rosterIds.map(({ rosterId }) => coverage.doc(rosterId).get()),
    );
    const rosterDocuments = rosterSnapshots
      .map((snapshot, index) => ({
        sourceGroup: rosterIds[index].sourceGroup,
        rosterId: rosterIds[index].rosterId,
        exists: snapshot.exists,
        data: snapshot.exists ? snapshot.data() || {} : null,
      }))
      .filter((entry) => entry.exists);
    if (!rosterDocuments.length) {
      logger.error("Load Stats reminder skipped: roster documents missing", { rosterIds: rosterIds.map((item) => item.rosterId), group, ...context });
      continue;
    }
    const recipients = collectResponsibleSupervisorsFromDocuments(
      rosterDocuments,
      context.supervisorCodes,
      group,
    );
    summary.groups[group].responsibleRecipients = recipients;
    if (!recipients.length) {
      logger.error("Load Stats reminder skipped: no responsible supervisors", { rosterIds: rosterDocuments.map((item) => item.rosterId), group, ...context });
      continue;
    }

    const copy = reminderCopy({ group, targetShift: context.targetShift, reminderStage: context.reminderStage });
    for (const recipient of recipients) {
      const employee = await loadEmployeeForReminder(db, recipient.employeeId);
      if (!employee) {
        summary.skippedRecipients += 1;
        logger.error("Load Stats reminder skipped: employee identity unavailable", recipient);
        continue;
      }
      const eligibility = eligibilityForEmployee(employee.data, now);
      if (!eligibility.eligible) {
        summary.skippedRecipients += 1;
        logger.log("Load Stats reminder skipped: recipient not eligible", {
          employeeId: recipient.employeeId,
          reason: eligibility.reason,
        });
        continue;
      }
      const eventKey = reminderEventKey({
        runKey: context.runKey,
        targetDate: context.targetDate,
        targetShift: context.targetShift,
        group,
        employeeId: recipient.employeeId,
      });
      const result = await createNotification({
        db: notificationDb,
        admin,
        eventKey,
        recipientEmployeeId: recipient.employeeId,
        type: "load_stats_reminder",
        title: copy.title,
        body: copy.body,
        pushTitle: copy.title,
        pushBody: copy.body,
        entityType: "load_stats",
        entityId: documentId,
        targetRoute: "LoadStats",
        data: {
          recipientAuthUid: text(employee.data.authUid),
          recipientEmployeeDocumentId: employee.id,
          recipientEmployeeIdExact: exactEmployeeId(employee.data, recipient.employeeId),
          relatedId: documentId,
          status: "incomplete",
          category: "load_stats",
          shouldPush: true,
          delivery: { inApp: true, push: true },
          priority: context.reminderStage === "reminder" ? "high" : "normal",
          loadStatsDate: context.targetDate,
          loadStatsShift: context.targetShift,
          loadStatsGroup: group.toLowerCase(),
          loadStatsReminderStage: context.reminderStage,
          loadStatsReminderRun: context.runKey,
          loadStatsRosterServiceDate: context.rosterServiceDate,
          loadStatsSupervisorCodes: recipient.shiftCodes,
          loadStatsMissingAreas: completeness.missingAreas,
        },
      });
      if (result.created) summary.notificationsCreated += 1;
      else if (result.reason === "duplicate") summary.duplicateNotifications += 1;
    }
  }

  logger.log("Load Stats reminder run complete", summary);
  return summary;
}

function createLoadStatsReminderFunctions({ functionsV1, db, admin }) {
  const make = (runKey, cron) => functionsV1.pubsub
    .schedule(cron)
    .timeZone(TIME_ZONE)
    .onRun(() => runLoadStatsReminder({ db, admin, runKey }));
  return Object.freeze({
    loadStatsReminder0400: make("0400", "0 4 * * *"),
    loadStatsReminder0645: make("0645", "45 6 * * *"),
    loadStatsReminder1600: make("1600", "0 16 * * *"),
    loadStatsReminder1845: make("1845", "45 18 * * *"),
  });
}

module.exports = {
  DAY_CODES,
  GROUPS,
  NIGHT_CODES,
  RUN_CONFIG,
  TIME_ZONE,
  addIsoDateDays,
  collectResponsibleSupervisors,
  collectResponsibleSupervisorsFromDocuments,
  effectiveSupervisorGroup,
  configuredAreaNames,
  createLoadStatsReminderFunctions,
  evaluateLoadStatsCompleteness,
  loadStatsDocumentId,
  reminderCopy,
  reminderEventKey,
  resolveReminderContext,
  riyadhCalendarDate,
  runLoadStatsReminder,
};
