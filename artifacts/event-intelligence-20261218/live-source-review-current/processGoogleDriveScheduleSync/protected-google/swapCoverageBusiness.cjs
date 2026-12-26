"use strict";

const crypto = require("crypto");
const {
  classifyScheduleCode,
  isEducation9DCode,
  normalizeScheduleCode,
} = require("./shared/domain/scheduleCodes");

const DERIVED_SYNC_VERSION = 2;
const AVAILABILITY_SYNC_VERSION = 1;
const AVAILABILITY_RADIUS_DAYS = 6;
const COVERAGE_COUNT_FIELDS = [
  "ccDay",
  "ccNight",
  "gcDay",
  "gcNight",
  "erDay",
  "erNight",
  "activePftClinic",
  "activePrClinic",
  "activeBronchoscopyClinic",
  "activeAmbulatoryClinic",
  "racdCoordinator",
  "educator9D",
  "ccttBronchDay",
  "ccttBronchNight",
  "respiratoryAssistanceDay",
  "operationRoomRotation",
  "outOfService",
  "supervisorDay",
  "supervisorNight",
  "adminDay",
  "shortDay",
  "educationShift",
  "other",
  "vacation",
  "off",
];
const COVERAGE_ARRAY_FIELDS = ["onDutyStaffDay", "onDutyStaffNight", "coverageStaff", "orienteeStaff"];

class SwapDerivedScheduleError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "SwapDerivedScheduleError";
    this.code = code;
    this.details = details;
  }
}

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

function summaryHash(summary) {
  return stableStringify({
    date: summary.date,
    rosterType: summary.rosterType,
    ccDay: summary.ccDay,
    ccNight: summary.ccNight,
    gcDay: summary.gcDay,
    gcNight: summary.gcNight,
    erDay: summary.erDay,
    erNight: summary.erNight,
    activePftClinic: summary.activePftClinic,
    activePrClinic: summary.activePrClinic,
    activeBronchoscopyClinic: summary.activeBronchoscopyClinic,
    activeAmbulatoryClinic: summary.activeAmbulatoryClinic,
    racdCoordinator: summary.racdCoordinator,
    educator9D: summary.educator9D,
    ccttBronchDay: summary.ccttBronchDay,
    ccttBronchNight: summary.ccttBronchNight,
    respiratoryAssistanceDay: summary.respiratoryAssistanceDay,
    operationRoomRotation: summary.operationRoomRotation,
    outOfService: summary.outOfService,
    supervisorDay: summary.supervisorDay,
    supervisorNight: summary.supervisorNight,
    adminDay: summary.adminDay,
    shortDay: summary.shortDay,
    educationShift: summary.educationShift,
    other: summary.other,
    vacation: summary.vacation,
    off: summary.off,
    totalRows: summary.totalRows,
    onDutyStaffDay: (summary.onDutyStaffDay || []).map(compactOnDutyMember),
    onDutyStaffNight: (summary.onDutyStaffNight || []).map(compactOnDutyMember),
    coverageStaff: (summary.coverageStaff || []).map((member) => ({
      employeeIdNormalized: member.employeeIdNormalized,
      employeeName: member.employeeName,
      category: member.category,
      shiftCode: member.shiftCode,
    })),
    orienteeStaff: (summary.orienteeStaff || []).map((member) => ({
      employeeIdNormalized: member.employeeIdNormalized,
      employeeName: member.employeeName,
      orienteeCode: member.orienteeCode,
      trainerNumber: member.trainerNumber,
      trainerScope: member.trainerScope,
      trainerRosterType: member.trainerRosterType,
      trainerShift: member.trainerShift,
      targetArea: member.targetArea,
      targetShift: member.targetShift,
      sourceSheetName: member.sourceSheetName || "",
      sourceShift: member.sourceShift || "",
      derivedTargetTrainerCode: member.derivedTargetTrainerCode || "",
      targetResolutionType: member.targetResolutionType || "unsupported",
      specialTargetCode: member.specialTargetCode || "",
      orienteeMetadataNumber: member.orienteeMetadataNumber || "",
      targetCategory: member.targetCategory || "",
      targetDurationHours: member.targetDurationHours == null ? null : member.targetDurationHours,
      orienteeResolutionCanonical: !!member.orienteeResolutionCanonical,
      orienteeResolutionValid: !!member.orienteeResolutionValid,
      orienteeResolutionWarnings: member.orienteeResolutionWarnings || [],
      orienteeUnassigned: !!member.orienteeUnassigned,
      originalDutyCode: member.originalDutyCode || "",
    })),
  });
}

function compactOnDutyMember(member) {
  return {
    employeeIdNormalized: member.employeeIdNormalized,
    employeeName: member.employeeName,
    area: member.area,
    shiftCode: member.shiftCode,
  };
}

function canonicalLooseEmployeeId(value) {
  const text = String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!text) return "";
  if (/^\d+$/.test(text)) return text.replace(/^0+/, "") || "0";
  return text;
}

function memberEmployeeId(member) {
  return canonicalLooseEmployeeId(member?.employeeIdNormalized || member?.employeeId || member?.id || "");
}

function coverageRosterType(rosterData = {}) {
  return String(rosterData.rosterType || "").trim().toLowerCase();
}

function coverageDocumentId(date, rosterData = {}) {
  const rosterType = coverageRosterType(rosterData);
  if (!date || !rosterType) return "";
  return `${date}_${rosterType}`;
}

function coverageDocumentIdsForValidation(validation) {
  const explicit = Array.isArray(validation?.coverageDocumentIds)
    ? validation.coverageDocumentIds.map((value) => String(value || "").trim()).filter(Boolean)
    : [];
  if (explicit.length) return Array.from(new Set(explicit)).sort();
  const rows = [
    [validation?.fromDate, validation?.fromRosterDoc],
    [validation?.toDate, validation?.fromRosterDocOnOtherDate],
    [validation?.fromDate, validation?.toRosterDocOnOtherDate],
    [validation?.toDate, validation?.toRosterDoc],
  ];
  return Array.from(new Set(rows.map(([date, rosterDoc]) => coverageDocumentId(date, rosterDoc?.data || {})).filter(Boolean)));
}

function cloneCoverageDocument(data = {}, id = "") {
  const [dateFromId = "", rosterTypeFromId = ""] = String(id || "").split("_");
  const clone = {
    ...data,
    date: String(data.date || dateFromId || ""),
    rosterType: String(data.rosterType || rosterTypeFromId || "").toLowerCase(),
  };
  COVERAGE_COUNT_FIELDS.forEach((field) => {
    clone[field] = Math.max(0, Number(clone[field] || 0));
  });
  clone.totalRows = Math.max(0, Number(clone.totalRows || 0));
  COVERAGE_ARRAY_FIELDS.forEach((field) => {
    clone[field] = Array.isArray(clone[field]) ? clone[field].map((item) => ({ ...(item || {}) })) : [];
  });
  return clone;
}

function shiftCode(shift) {
  return normalizeScheduleCode(shift?.codeKey || shift?.code || "");
}

function sourceContextForShift(shift, rosterData = {}) {
  return {
    rosterType: shift?.sourceRosterType || rosterData.rosterType || shift?.rosterType || "",
    sourceRosterType: shift?.sourceRosterType || rosterData.rosterType || "",
    sourceArea: shift?.sourceRosterType || rosterData.rosterType || "",
    sourceSheetName: shift?.sourceSheetName || "",
    sourceShift: shift?.sourceShift || shift?.targetShift || shift?.trainerShift || "",
  };
}

function classifyShift(shift, rosterData = {}) {
  return classifyScheduleCode(shiftCode(shift), sourceContextForShift(shift, rosterData));
}

function rowFromChange(change, shift) {
  const rosterData = change.rosterData || {};
  const analysis = classifyShift(shift, rosterData);
  return {
    employeeId: String(rosterData.employeeId || change.employeeId || ""),
    employeeIdNormalized: canonicalLooseEmployeeId(rosterData.employeeIdNormalized || change.employeeId || ""),
    employeeName: String(rosterData.employeeName || change.employeeName || ""),
    rosterType: String(shift?.rosterType || analysis.area || rosterData.rosterType || ""),
    sourceRosterType: String(shift?.sourceRosterType || rosterData.rosterType || ""),
    sourceSheetName: String(shift?.sourceSheetName || ""),
    sourceShift: String(shift?.sourceShift || ""),
    date: change.date,
    shiftCode: shiftCode(shift),
    shiftLabel: String(shift?.label || analysis.displayLabel || shiftCode(shift) || ""),
    originalDutyCode: String(shift?.originalDutyCode || ""),
    analysis,
    shift,
  };
}

function makeOnDutyMember(row) {
  const { analysis } = row;
  return {
    employeeId: row.employeeId,
    employeeIdNormalized: row.employeeIdNormalized,
    employeeName: row.employeeName,
    rosterType: row.rosterType,
    sourceRosterType: row.sourceRosterType,
    area: analysis.area || "",
    areaLabel: String(analysis.area || "").toUpperCase(),
    category: analysis.area || "",
    categoryLabel: String(analysis.area || "").toUpperCase(),
    shift: analysis.shift || "",
    shiftCode: row.shiftCode,
    shiftLabel: row.shiftLabel,
    date: row.date,
  };
}

function makeCoverageMember(row, category, categoryLabel, shift) {
  const { analysis } = row;
  return {
    employeeId: row.employeeId,
    employeeIdNormalized: row.employeeIdNormalized,
    employeeName: row.employeeName,
    rosterType: row.rosterType,
    sourceRosterType: row.sourceRosterType,
    area: analysis.area || category || "",
    areaLabel: String(analysis.area || category || "").toUpperCase(),
    category: category || analysis.area || "",
    categoryLabel: categoryLabel || String(category || analysis.area || "").toUpperCase(),
    shift: shift || analysis.shift || "",
    shiftCode: row.shiftCode,
    shiftLabel: row.shiftLabel,
    date: row.date,
  };
}

function makeOrienteeMember(row) {
  const parsed = row.analysis.orientee || {};
  const shift = row.shift || {};
  const targetArea = shift.targetArea || parsed.targetArea || row.analysis.area || row.sourceRosterType || "";
  const targetShift = shift.targetShift || parsed.targetShift || row.analysis.shift || "";
  const trainerNumber = shift.trainerNumber || parsed.trainerNumber || "";
  const derivedTargetTrainerCode = shift.derivedTargetTrainerCode || parsed.derivedTargetTrainerCode || "";
  const valid = shift.orienteeResolutionValid !== undefined ? !!shift.orienteeResolutionValid : !!parsed.valid;
  const canonical = shift.orienteeResolutionCanonical !== undefined ? !!shift.orienteeResolutionCanonical : !!parsed.canonical;
  return {
    employeeId: row.employeeId,
    employeeIdNormalized: row.employeeIdNormalized,
    employeeName: row.employeeName,
    rosterType: row.rosterType,
    sourceRosterType: row.sourceRosterType,
    orienteeCode: row.shiftCode,
    trainerNumber,
    trainerScope: shift.trainerScope || (targetArea && targetArea !== row.sourceRosterType ? targetArea : "same"),
    trainerRosterType: shift.trainerRosterType || targetArea || row.sourceRosterType,
    trainerShift: shift.trainerShift || targetShift,
    targetArea,
    targetShift,
    sourceSheetName: row.sourceSheetName,
    sourceShift: shift.sourceShift || parsed.sourceShift || row.sourceShift,
    derivedTargetTrainerCode,
    targetResolutionType: shift.targetResolutionType || parsed.targetResolutionType || "unsupported",
    specialTargetCode: shift.specialTargetCode || parsed.specialTargetCode || "",
    orienteeMetadataNumber: shift.orienteeMetadataNumber || parsed.orienteeMetadataNumber || "",
    targetCategory: shift.targetCategory || parsed.targetCategory || "",
    targetDurationHours: shift.targetDurationHours == null ? (parsed.targetDurationHours == null ? null : parsed.targetDurationHours) : shift.targetDurationHours,
    orienteeResolutionCanonical: canonical,
    orienteeResolutionValid: valid,
    orienteeResolutionWarnings: shift.orienteeResolutionWarnings || parsed.warnings || [],
    orienteeUnassigned: shift.orienteeUnassigned !== undefined ? !!shift.orienteeUnassigned : (!valid || !derivedTargetTrainerCode),
    originalDutyCode: row.originalDutyCode,
    shiftCode: row.shiftCode,
    shiftLabel: row.shiftLabel,
    date: row.date,
  };
}

function emptyContribution() {
  return {
    counts: {},
    onDutyStaffDay: [],
    onDutyStaffNight: [],
    coverageStaff: [],
    orienteeStaff: [],
  };
}

function incrementContribution(contribution, field, amount = 1) {
  contribution.counts[field] = Number(contribution.counts[field] || 0) + amount;
}

function contributionForShift(change, shift) {
  const row = rowFromChange(change, shift);
  const contribution = emptyContribution();
  const { analysis } = row;
  const code = row.shiftCode;

  if (!code || analysis.classification === "off") {
    incrementContribution(contribution, "off");
    return contribution;
  }
  if (analysis.isLeave || analysis.classification === "overtime") {
    incrementContribution(contribution, "vacation");
    return contribution;
  }
  if (analysis.isOutOfService) {
    incrementContribution(contribution, "outOfService");
    return contribution;
  }
  if (analysis.isOrientee) {
    contribution.orienteeStaff.push(makeOrienteeMember(row));
    return contribution;
  }
  if (["DS", "AD", "PD", "GDS"].includes(code)) {
    incrementContribution(contribution, "supervisorDay");
    contribution.coverageStaff.push(makeCoverageMember(row, "supervisorDay", "Supervisor Day", "supervisor"));
    return contribution;
  }
  if (["NS", "AN", "PN", "GNS"].includes(code)) {
    incrementContribution(contribution, "supervisorNight");
    contribution.coverageStaff.push(makeCoverageMember(row, "supervisorNight", "Supervisor Night", "supervisor"));
    return contribution;
  }
  if (isEducation9DCode(code)) {
    incrementContribution(contribution, "educator9D");
    contribution.coverageStaff.push(makeCoverageMember(row, "educator9d", "Educator 9D", "education"));
    return contribution;
  }
  if (code.startsWith("9")) {
    incrementContribution(contribution, "adminDay");
    contribution.coverageStaff.push(makeCoverageMember(row, "adminDay", "Admin Day", "admin"));
    return contribution;
  }
  if (code.startsWith("6")) {
    incrementContribution(contribution, "shortDay");
    contribution.coverageStaff.push(makeCoverageMember(row, "shortDay", "Short Day", "short"));
    return contribution;
  }
  if (code === "ED") {
    incrementContribution(contribution, "educationShift");
    contribution.coverageStaff.push(makeCoverageMember(row, "educationShift", "Education", "education"));
    return contribution;
  }
  if (analysis.category === "operation_room_rotation") {
    incrementContribution(contribution, "operationRoomRotation");
    contribution.coverageStaff.push(makeCoverageMember(row, "operation_room_rotation", "Operation Room Rotation", "day"));
    return contribution;
  }
  if (analysis.category === "cctt_bronch") {
    incrementContribution(contribution, analysis.shift === "night" ? "ccttBronchNight" : "ccttBronchDay");
    contribution.coverageStaff.push(makeCoverageMember(row, "cctt_bronch", "CCTT + Bronch", analysis.shift));
    return contribution;
  }
  if (analysis.category === "respiratory_assistance") {
    incrementContribution(contribution, "respiratoryAssistanceDay");
    contribution.coverageStaff.push(makeCoverageMember(row, "respiratory_assistance", "Respiratory Assistance", "day"));
    return contribution;
  }

  const clinicField = {
    pft: "activePftClinic",
    pr: "activePrClinic",
    bronchoscopy: "activeBronchoscopyClinic",
    ambulatory: "activeAmbulatoryClinic",
    racd: "racdCoordinator",
  }[analysis.category];
  if (clinicField) {
    incrementContribution(contribution, clinicField);
    const clinicLabel = analysis.category === "bronchoscopy" ? "Bronch" : String(analysis.category || "").toUpperCase();
    contribution.coverageStaff.push(makeCoverageMember(row, analysis.category, clinicLabel, "clinic"));
  }

  if (analysis.area === "er" && analysis.shift === "day") incrementContribution(contribution, "erDay");
  if (analysis.area === "er" && analysis.shift === "night") incrementContribution(contribution, "erNight");
  if (analysis.area === "cc" && analysis.shift === "day") incrementContribution(contribution, "ccDay");
  if (analysis.area === "cc" && analysis.shift === "night") incrementContribution(contribution, "ccNight");
  if (analysis.area === "gc" && analysis.shift === "day") incrementContribution(contribution, "gcDay");
  if (analysis.area === "gc" && analysis.shift === "night") incrementContribution(contribution, "gcNight");

  if (["cc", "gc", "er"].includes(String(analysis.area || "")) && ["day", "night"].includes(String(analysis.shift || ""))) {
    const member = makeOnDutyMember(row);
    contribution[analysis.shift === "night" ? "onDutyStaffNight" : "onDutyStaffDay"].push(member);
    contribution.coverageStaff.push(makeCoverageMember(row, analysis.area, String(analysis.area || "").toUpperCase(), analysis.shift));
  }

  if (!analysis.shift && !analysis.area && !analysis.category) incrementContribution(contribution, "other");
  return contribution;
}

function removeEmployeeFromCoverageArrays(summary, employeeId) {
  COVERAGE_ARRAY_FIELDS.forEach((field) => {
    summary[field] = (summary[field] || []).filter((member) => memberEmployeeId(member) !== employeeId);
  });
}

function appendUniqueMember(summary, field, member) {
  if (!member) return;
  const key = `${memberEmployeeId(member)}|${String(member.category || member.area || member.orienteeCode || "").toLowerCase()}|${String(member.shift || member.targetShift || "").toLowerCase()}`;
  const exists = (summary[field] || []).some((candidate) => {
    const candidateKey = `${memberEmployeeId(candidate)}|${String(candidate.category || candidate.area || candidate.orienteeCode || "").toLowerCase()}|${String(candidate.shift || candidate.targetShift || "").toLowerCase()}`;
    return candidateKey === key;
  });
  if (!exists) summary[field].push(member);
}

function applyCoverageChange(summary, change) {
  const employeeId = canonicalLooseEmployeeId(change.employeeId || change.rosterData?.employeeIdNormalized || change.rosterData?.employeeId);
  if (!employeeId) throw new SwapDerivedScheduleError("failed-precondition", "Could not resolve an employee ID for dashboard synchronization.");
  const before = contributionForShift(change, change.oldShift);
  const after = contributionForShift(change, change.newShift);

  COVERAGE_COUNT_FIELDS.forEach((field) => {
    const delta = Number(after.counts[field] || 0) - Number(before.counts[field] || 0);
    summary[field] = Math.max(0, Number(summary[field] || 0) + delta);
  });
  removeEmployeeFromCoverageArrays(summary, employeeId);
  ["onDutyStaffDay", "onDutyStaffNight", "coverageStaff", "orienteeStaff"].forEach((field) => {
    (after[field] || []).forEach((member) => appendUniqueMember(summary, field, member));
  });
}

function sortCoverageArrays(summary) {
  summary.onDutyStaffDay.sort((a, b) => String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en"));
  summary.onDutyStaffNight.sort((a, b) => String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en"));
  summary.coverageStaff.sort((a, b) => String(a.category || "").localeCompare(String(b.category || ""), "en") || String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en"));
  summary.orienteeStaff.sort((a, b) => String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en"));
}

function normalizeArea(value) {
  const raw = String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  if (["critical_care", "criticalcare", "er", "emergency", "emergency_room"].includes(raw)) return "cc";
  if (["general_care", "generalcare"].includes(raw)) return "gc";
  if (["education", "educator9d", "educator_9d"].includes(raw)) return "education";
  if (["amb", "ambulatory_care"].includes(raw)) return "ambulatory";
  return raw;
}

function normalizeShift(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw.includes("night") || raw === "n") return "night";
  if (raw.includes("day") || raw === "d") return "day";
  return raw;
}

function assignmentEmployeeId(assignment, prefix) {
  return canonicalLooseEmployeeId(
    assignment?.[`${prefix}EmployeeIdNormalized`]
    || assignment?.[`${prefix}EmployeeId`]
    || (prefix === "orientee" ? assignment?.employeeIdNormalized || assignment?.employeeId : "")
  );
}

function newShiftByEmployeeAndDate(changes) {
  const map = new Map();
  changes.forEach((change) => {
    const id = canonicalLooseEmployeeId(change.employeeId || change.rosterData?.employeeIdNormalized || change.rosterData?.employeeId);
    if (id && change.date) map.set(`${id}|${change.date}`, { shift: change.newShift, rosterData: change.rosterData || {} });
  });
  return map;
}

function orienteeAssignmentCompatible(assignment, next) {
  if (!next) return false;
  const analysis = classifyShift(next.shift, next.rosterData);
  if (!analysis.isOrientee) return false;
  const parsed = analysis.orientee || {};
  const nextCode = shiftCode(next.shift);
  const expectedCode = normalizeScheduleCode(assignment.orienteeCode || assignment.shiftCode || "");
  const nextArea = normalizeArea(next.shift?.targetArea || parsed.targetArea || analysis.area);
  const nextShift = normalizeShift(next.shift?.targetShift || parsed.targetShift || analysis.shift);
  const expectedArea = normalizeArea(assignment.targetArea || assignment.sourceArea || "");
  const expectedShift = normalizeShift(assignment.targetShift || "");
  return (!expectedCode || expectedCode === nextCode)
    && (!expectedArea || expectedArea === nextArea)
    && (!expectedShift || expectedShift === nextShift);
}

function trainerAssignmentCompatible(assignment, next) {
  if (!next) return false;
  const analysis = classifyShift(next.shift, next.rosterData);
  if (!analysis.isWorking || analysis.isOrientee || analysis.isLeave || analysis.isOutOfService) return false;
  const expectedArea = normalizeArea(assignment.targetArea || assignment.sourceArea || "");
  const expectedShift = normalizeShift(assignment.targetShift || "");
  const actualArea = normalizeArea(analysis.area || next.shift?.rosterType || next.rosterData?.rosterType || "");
  const actualShift = normalizeShift(analysis.shift || next.shift?.type || "");
  return (!expectedArea || expectedArea === actualArea) && (!expectedShift || expectedShift === actualShift);
}

function orienteeReviewReason(assignment, nextByEmployeeDate) {
  const date = String(assignment.date || "").trim();
  const orienteeId = assignmentEmployeeId(assignment, "orientee");
  const trainerId = assignmentEmployeeId(assignment, "trainer");
  if (orienteeId) {
    const next = nextByEmployeeDate.get(`${orienteeId}|${date}`);
    if (next && !orienteeAssignmentCompatible(assignment, next)) return "orientee_schedule_changed";
  }
  if (trainerId) {
    const next = nextByEmployeeDate.get(`${trainerId}|${date}`);
    if (next && !trainerAssignmentCompatible(assignment, next)) return "trainer_schedule_changed";
  }
  return "";
}

function reviewDocumentId(swapId, assignmentId) {
  const hash = crypto.createHash("sha1").update(`${swapId}:${assignmentId}`).digest("hex").slice(0, 32);
  return `swap_${hash}`;
}

async function prepareOrienteeReviewPlan({ tx, db, admin, swapId, changes, nowIso }) {
  const dates = Array.from(new Set(changes.map((change) => String(change.date || "").trim()).filter(Boolean)));
  const snapshots = await Promise.all(dates.map((date) => tx.get(
    db.collection("orienteeManualAssignments").where("date", "==", date).limit(200)
  )));
  const nextByEmployeeDate = newShiftByEmployeeAndDate(changes);
  const affectedEmployees = new Set(changes.map((change) => canonicalLooseEmployeeId(change.employeeId || change.rosterData?.employeeIdNormalized || change.rosterData?.employeeId)).filter(Boolean));
  const impacted = [];

  snapshots.forEach((snapshot) => {
    snapshot.docs.forEach((docSnap) => {
      const assignment = docSnap.data() || {};
      if (String(assignment.status || "active").trim().toLowerCase() === "inactive") return;
      const orienteeId = assignmentEmployeeId(assignment, "orientee");
      const trainerId = assignmentEmployeeId(assignment, "trainer");
      if (!affectedEmployees.has(orienteeId) && !affectedEmployees.has(trainerId)) return;
      const reason = orienteeReviewReason(assignment, nextByEmployeeDate);
      if (!reason) return;
      impacted.push({ docSnap, assignment, reason, orienteeId, trainerId });
    });
  });

  const reviewRefs = impacted.map((item) => db.collection("orienteeAssignmentReviewQueue").doc(reviewDocumentId(swapId, item.docSnap.id)));
  const reviewSnaps = reviewRefs.length ? await tx.getAll(...reviewRefs) : [];
  const timestamp = admin.firestore.FieldValue.serverTimestamp();

  return {
    count: impacted.length,
    summaries: impacted.map((item) => ({
      assignmentId: item.docSnap.id,
      reason: item.reason,
      orienteeEmployeeId: item.orienteeId,
      trainerEmployeeId: item.trainerId,
      date: String(item.assignment.date || ""),
    })),
    apply() {
      impacted.forEach((item, index) => {
        const assignmentRef = item.docSnap.ref;
        const previousTrainer = {
          employeeId: String(item.assignment.trainerEmployeeId || ""),
          employeeIdNormalized: String(item.assignment.trainerEmployeeIdNormalized || ""),
          name: String(item.assignment.trainerName || ""),
          shiftCode: String(item.assignment.trainerShiftCode || ""),
          area: String(item.assignment.trainerArea || ""),
        };
        tx.update(assignmentRef, {
          status: "inactive",
          reviewStatus: "needs_review",
          inactiveReason: "swap_schedule_changed",
          reviewReason: item.reason,
          previousTrainer,
          trainerEmployeeId: "",
          trainerEmployeeIdNormalized: "",
          trainerName: "",
          trainerShiftCode: "",
          trainerArea: "",
          lastScheduleChangeId: swapId,
          lastScheduleChangeType: "swap",
          lastScheduleChangeAt: timestamp,
          updatedAt: timestamp,
        });
        if (!reviewSnaps[index]?.exists) {
          tx.create(reviewRefs[index], {
            status: "open",
            source: "swap",
            swapId,
            assignmentId: item.docSnap.id,
            date: String(item.assignment.date || ""),
            reason: item.reason,
            orienteeEmployeeId: item.orienteeId,
            orienteeName: String(item.assignment.orienteeName || ""),
            orienteeCode: String(item.assignment.orienteeCode || ""),
            trainerEmployeeId: item.trainerId,
            trainerName: String(item.assignment.trainerName || ""),
            targetArea: String(item.assignment.targetArea || item.assignment.sourceArea || ""),
            targetShift: String(item.assignment.targetShift || ""),
            createdAt: timestamp,
            updatedAt: timestamp,
            createdAtIso: nowIso,
          });
        }
      });
    },
  };
}


function addDaysIso(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function availabilityValidationDates(validation) {
  const result = new Set();
  const seedDates = Array.isArray(validation?.affectedDates) && validation.affectedDates.length
    ? validation.affectedDates
    : [validation?.fromDate, validation?.toDate];
  seedDates.filter(Boolean).forEach((date) => {
    for (let offset = -AVAILABILITY_RADIUS_DAYS; offset <= AVAILABILITY_RADIUS_DAYS; offset += 1) {
      result.add(addDaysIso(date, offset));
    }
  });
  return Array.from(result).sort();
}

function makeSwapAvailabilityHash(summary) {
  return stableStringify({
    id: summary.id,
    date: summary.date,
    rosterType: summary.rosterType,
    shift: summary.shift,
    candidates: (summary.candidates || []).map((candidate) => ({
      employeeIdNormalized: candidate.employeeIdNormalized,
      shiftCode: candidate.shiftCode,
      area: candidate.area,
      workRunLength: candidate.workRunLength,
      workRunPosition: candidate.workRunPosition,
      isMiddleOfWorkRun: candidate.isMiddleOfWorkRun,
      hasSupervisorShift: candidate.hasSupervisorShift,
    })),
  });
}

function makeSwapDailyContextHash(summary) {
  return stableStringify({
    id: summary.id,
    date: summary.date,
    rosterType: summary.rosterType,
    employees: (summary.employees || []).map((employee) => ({
      employeeIdNormalized: employee.employeeIdNormalized,
      shiftCode: employee.shiftCode,
      isWorking: employee.isWorking,
      prevWork: employee.prevWork,
      nextWork: employee.nextWork,
      workRunLength: employee.workRunLength,
      workRunPosition: employee.workRunPosition,
      hasSupervisorShift: employee.hasSupervisorShift,
    })),
  });
}

function findRosterDocumentForDate(documents, date) {
  return (documents || []).find((item) => Boolean(item?.data?.shifts?.[date])) || null;
}

function availabilityContextIdsForValidation(validation) {
  const dates = availabilityValidationDates(validation);
  const ids = new Set();
  const participantDocuments = Array.isArray(validation?.availabilityParticipants) && validation.availabilityParticipants.length
    ? validation.availabilityParticipants.map((participant) => participant?.rosterDocuments || [])
    : [validation?.fromRosterDocs || [], validation?.toRosterDocs || []];
  participantDocuments.forEach((documents) => {
    dates.forEach((date) => {
      const rosterDoc = findRosterDocumentForDate(documents, date);
      const rosterType = String(rosterDoc?.data?.rosterType || "").trim().toLowerCase();
      if (rosterType) ids.add(`${date}_${rosterType}_context`);
    });
  });
  return Array.from(ids).sort();
}

function employeeChangeMap(changes, employeeId) {
  const canonicalId = canonicalLooseEmployeeId(employeeId);
  const result = new Map();
  (changes || []).forEach((change) => {
    const changeId = canonicalLooseEmployeeId(change.employeeId || change.rosterData?.employeeIdNormalized || change.rosterData?.employeeId);
    if (changeId === canonicalId && change.date && change.newShift) result.set(change.date, change.newShift);
  });
  return result;
}

function employeeHasSupervisorShiftAfterChanges(rosterDocuments, changesByDate) {
  return (rosterDocuments || []).some((item) => Object.entries(item?.data?.shifts || {}).some(([date, storedShift]) => {
    const shift = changesByDate.get(date) || storedShift;
    const code = shiftCode(shift);
    return ["NS", "PN", "AN", "GNS", "DS", "AD", "PD", "GDS"].includes(code);
  }));
}

function buildEmployeeAvailabilityRows({ employeeId, employeeName, rosterDocuments, changes, dates }) {
  const canonicalId = canonicalLooseEmployeeId(employeeId);
  const changesByDate = employeeChangeMap(changes, canonicalId);
  const hasSupervisorShift = employeeHasSupervisorShiftAfterChanges(rosterDocuments, changesByDate);
  const rows = dates.map((date) => {
    const rosterDoc = findRosterDocumentForDate(rosterDocuments, date);
    if (!rosterDoc) return null;
    const rosterData = rosterDoc.data || {};
    const shift = changesByDate.get(date) || rosterData.shifts?.[date] || null;
    if (!shift) return null;
    const analysis = classifyShift(shift, rosterData);
    const isWorking = Boolean(analysis.shift && !analysis.isOff && !analysis.isLeave);
    return {
      date,
      employeeId: String(rosterData.employeeId || employeeId || ""),
      employeeIdNormalized: canonicalId,
      employeeName: String(rosterData.employeeName || employeeName || canonicalId),
      rosterType: String(shift?.rosterType || analysis.area || rosterData.rosterType || ""),
      sourceRosterType: String(rosterData.rosterType || shift?.sourceRosterType || "").trim().toLowerCase(),
      sourceFile: String(rosterData.sourceFile || ""),
      shift,
      analysis,
      shiftCode: shiftCode(shift),
      shiftLabel: String(shift?.label || analysis.displayLabel || shiftCode(shift) || ""),
      shiftKey: analysis.shift === "night" ? "night" : analysis.shift === "day" ? "day" : null,
      isWorking,
      hasSupervisorShift,
      prevWork: false,
      nextWork: false,
      workRunLength: 0,
      workRunPosition: 0,
      isMiddleOfWorkRun: false,
    };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));

  rows.forEach((row, index) => {
    row.prevWork = Boolean(rows[index - 1]?.isWorking);
    row.nextWork = Boolean(rows[index + 1]?.isWorking);
    if (!row.isWorking) return;
    let start = index;
    let end = index;
    while (start > 0 && rows[start - 1].isWorking && addDaysIso(rows[start - 1].date, 1) === rows[start].date) start -= 1;
    while (end < rows.length - 1 && rows[end + 1].isWorking && addDaysIso(rows[end].date, 1) === rows[end + 1].date) end += 1;
    row.workRunLength = end - start + 1;
    row.workRunPosition = index - start + 1;
    row.isMiddleOfWorkRun = row.workRunLength >= 3 && row.workRunPosition > 1 && row.workRunPosition < row.workRunLength;
  });
  return rows;
}

function availabilityContextEntry(row) {
  return {
    employeeId: row.employeeId,
    employeeIdNormalized: row.employeeIdNormalized,
    employeeName: row.employeeName,
    rosterType: row.rosterType,
    shiftCode: row.shiftCode,
    shiftLabel: row.shiftLabel,
    shift: row.shiftKey,
    isWorking: row.isWorking,
    prevWork: row.prevWork,
    nextWork: row.nextWork,
    workRunLength: row.workRunLength,
    workRunPosition: row.workRunPosition,
    hasSupervisorShift: row.hasSupervisorShift,
  };
}

function availabilityCandidateEntry(row) {
  return {
    employeeId: row.employeeId,
    employeeIdNormalized: row.employeeIdNormalized,
    employeeName: row.employeeName,
    rosterType: row.rosterType,
    sourceRosterType: row.sourceRosterType,
    area: row.analysis.area || row.analysis.clinic || row.rosterType || row.sourceRosterType,
    shiftCode: row.shiftCode,
    shiftLabel: row.shiftLabel,
    date: row.date,
    shift: row.shiftKey,
    prevWork: row.prevWork,
    nextWork: row.nextWork,
    workRunLength: row.workRunLength,
    workRunPosition: row.workRunPosition,
    isMiddleOfWorkRun: row.isMiddleOfWorkRun,
    hasSupervisorShift: row.hasSupervisorShift,
  };
}

function cloneAvailabilityDocument(data, id, kind) {
  const parts = String(id || "").split("_");
  const date = String(data?.date || parts[0] || "");
  const rosterType = String(data?.rosterType || parts[1] || "").trim().toLowerCase();
  if (kind === "context") {
    return { ...(data || {}), id, date, rosterType, employees: Array.isArray(data?.employees) ? data.employees.map((item) => ({ ...(item || {}) })) : [] };
  }
  const shift = String(data?.shift || parts[2] || "").trim().toLowerCase();
  return { ...(data || {}), id, date, rosterType, shift, candidates: Array.isArray(data?.candidates) ? data.candidates.map((item) => ({ ...(item || {}) })) : [] };
}

async function prepareSwapAvailabilityPlan({ tx, db, admin, swapId, changes, validation, nowIso }) {
  const dates = availabilityValidationDates(validation);
  const participants = Array.isArray(validation?.availabilityParticipants) && validation.availabilityParticipants.length
    ? validation.availabilityParticipants
    : [
      {
        employeeId: validation.fromUserId,
        employeeName: validation.fromEmployee?.data?.fullName || validation.fromEmployee?.data?.employeeName || "",
        rosterDocuments: validation.fromRosterDocs,
      },
      {
        employeeId: validation.toUserId,
        employeeName: validation.toEmployee?.data?.fullName || validation.toEmployee?.data?.employeeName || "",
        rosterDocuments: validation.toRosterDocs,
      },
    ];
  const rows = participants.flatMap((participant) => buildEmployeeAvailabilityRows({
    employeeId: participant.employeeId,
    employeeName: participant.employeeName || "",
    rosterDocuments: participant.rosterDocuments || [],
    changes,
    dates,
  })).filter((row) => row.sourceRosterType);
  const affectedIds = new Set(rows.map((row) => row.employeeIdNormalized));
  const docDescriptors = new Map();
  rows.forEach((row) => {
    const contextId = `${row.date}_${row.sourceRosterType}_context`;
    docDescriptors.set(contextId, { id: contextId, kind: "context" });
    ["day", "night"].forEach((shift) => {
      const id = `${row.date}_${row.sourceRosterType}_${shift}`;
      docDescriptors.set(id, { id, kind: "candidate" });
    });
  });
  const descriptors = Array.from(docDescriptors.values());
  const refs = descriptors.map((item) => db.collection("swapAvailabilityIndex").doc(item.id));
  const snaps = refs.length ? await tx.getAll(...refs) : [];
  const mutable = new Map();
  const missingContextIds = [];
  descriptors.forEach((descriptor, index) => {
    const snap = snaps[index];
    if (descriptor.kind === "context" && !snap?.exists) missingContextIds.push(descriptor.id);
    mutable.set(descriptor.id, {
      ...descriptor,
      ref: refs[index],
      exists: Boolean(snap?.exists),
      originalHash: String(snap?.exists ? snap.data()?.hash || "" : ""),
      data: cloneAvailabilityDocument(snap?.exists ? snap.data() || {} : {}, descriptor.id, descriptor.kind),
    });
  });
  if (missingContextIds.length) {
    throw new SwapDerivedScheduleError(
      "failed-precondition",
      `Smart Swap index is missing for ${missingContextIds.slice(0, 6).join(", ")}${missingContextIds.length > 6 ? "..." : ""}. Sync the roster before approving this swap.`,
      { missingAvailabilityContextIds: missingContextIds }
    );
  }

  mutable.forEach((item) => {
    if (item.kind === "context") {
      item.data.employees = item.data.employees.filter((entry) => !affectedIds.has(memberEmployeeId(entry)));
    } else {
      item.data.candidates = item.data.candidates.filter((entry) => !affectedIds.has(memberEmployeeId(entry)));
    }
  });
  rows.forEach((row) => {
    const context = mutable.get(`${row.date}_${row.sourceRosterType}_context`);
    context.data.employees.push(availabilityContextEntry(row));
    if (row.isWorking && row.shiftKey) {
      const candidate = mutable.get(`${row.date}_${row.sourceRosterType}_${row.shiftKey}`);
      candidate.data.candidates.push(availabilityCandidateEntry(row));
    }
  });

  const changed = [];
  mutable.forEach((item) => {
    if (item.kind === "context") {
      item.data.employees.sort((a, b) => String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en"));
      item.data.hash = makeSwapDailyContextHash(item.data);
    } else {
      item.data.candidates.sort((a, b) => String(a.employeeName || "").localeCompare(String(b.employeeName || ""), "en"));
      item.data.hash = makeSwapAvailabilityHash(item.data);
    }
    if (!item.exists || item.originalHash !== item.data.hash) changed.push(item);
  });
  const timestamp = admin.firestore.FieldValue.serverTimestamp();
  return {
    documentIds: changed.map((item) => item.id).sort(),
    apply() {
      changed.forEach((item) => {
        if (item.kind === "candidate" && item.data.candidates.length === 0) {
          if (item.exists) tx.delete(item.ref);
          return;
        }
        tx.set(item.ref, {
          ...item.data,
          availabilitySyncVersion: AVAILABILITY_SYNC_VERSION,
          lastScheduleChangeId: swapId,
          lastScheduleChangeType: "swap",
          lastScheduleChangeAt: timestamp,
          updatedAt: timestamp,
          updatedAtIso: nowIso,
        }, { merge: false });
      });
    },
  };
}

async function prepareDerivedScheduleSyncPlan({ tx, db, admin, swapId, changes, validation, nowIso }) {
  const coverageIds = coverageDocumentIdsForValidation(validation);
  const coverageSnapshotById = new Map((validation.coverageDocuments || []).map((item) => [item.id, item]));
  const missingCoverageIds = coverageIds.filter((id) => !coverageSnapshotById.get(id)?.exists);
  if (missingCoverageIds.length) {
    throw new SwapDerivedScheduleError(
      "failed-precondition",
      `Dashboard coverage is missing for ${missingCoverageIds.join(", ")}. Sync the roster before approving this swap.`,
      { missingCoverageIds }
    );
  }

  const mutableById = new Map();
  coverageIds.forEach((id) => {
    const item = coverageSnapshotById.get(id);
    mutableById.set(id, {
      id,
      ref: item.ref,
      data: cloneCoverageDocument(item.data || {}, id),
    });
  });

  changes.forEach((change) => {
    const id = coverageDocumentId(change.date, change.rosterData || {});
    const target = mutableById.get(id);
    if (!target) {
      throw new SwapDerivedScheduleError("failed-precondition", `Dashboard coverage document ${id || "unknown"} was not loaded.`);
    }
    applyCoverageChange(target.data, change);
  });

  mutableById.forEach((item) => {
    sortCoverageArrays(item.data);
    item.data.summaryHash = summaryHash(item.data);
  });

  const orienteePlan = await prepareOrienteeReviewPlan({ tx, db, admin, swapId, changes, nowIso });
  const availabilityPlan = await prepareSwapAvailabilityPlan({ tx, db, admin, swapId, changes, validation, nowIso });
  const signalRef = db.collection("systemSignals").doc("scheduleChanges");
  const timestamp = admin.firestore.FieldValue.serverTimestamp();

  return {
    coverageDocumentIds: coverageIds,
    orienteeReviewCount: orienteePlan.count,
    orienteeReviewSummaries: orienteePlan.summaries,
    availabilityDocumentIds: availabilityPlan.documentIds,
    apply() {
      mutableById.forEach((item) => {
        tx.set(item.ref, {
          ...item.data,
          derivedSyncVersion: DERIVED_SYNC_VERSION,
          lastScheduleChangeId: swapId,
          lastScheduleChangeType: "swap",
          lastScheduleChangeAt: timestamp,
          updatedAt: timestamp,
        }, { merge: true });
      });
      orienteePlan.apply();
      availabilityPlan.apply();
      tx.set(signalRef, {
        type: "swap",
        swapId,
        affectedDates: Array.from(new Set(changes.map((change) => change.date))).sort(),
        affectedEmployeeIds: Array.from(new Set(changes.map((change) => canonicalLooseEmployeeId(change.employeeId)))).filter(Boolean),
        coverageDocumentIds: coverageIds,
        orienteeReviewCount: orienteePlan.count,
        availabilityDocumentIds: availabilityPlan.documentIds,
        availabilitySyncVersion: AVAILABILITY_SYNC_VERSION,
        updatedAt: timestamp,
        updatedAtIso: nowIso,
      }, { merge: true });
    },
  };
}

module.exports = {
  AVAILABILITY_SYNC_VERSION,
  COVERAGE_ARRAY_FIELDS,
  COVERAGE_COUNT_FIELDS,
  DERIVED_SYNC_VERSION,
  SwapDerivedScheduleError,
  applyCoverageChange,
  sortCoverageArrays,
  availabilityContextIdsForValidation,
  canonicalLooseEmployeeId,
  classifyShift,
  cloneCoverageDocument,
  contributionForShift,
  coverageDocumentId,
  coverageDocumentIdsForValidation,
  makeSwapAvailabilityHash,
  makeSwapDailyContextHash,
  orienteeAssignmentCompatible,
  prepareSwapAvailabilityPlan,
  prepareDerivedScheduleSyncPlan,
  summaryHash,
  trainerAssignmentCompatible,
};
