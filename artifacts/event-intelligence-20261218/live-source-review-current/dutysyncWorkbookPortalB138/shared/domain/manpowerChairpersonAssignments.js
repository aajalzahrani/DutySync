"use strict";
/**
 * Manpower Needed / Department Chairperson configuration.
 * A chairperson appointment is NOT a DutySync application role and grants no
 * generic approval authority. The eventual Manpower notification resolver must
 * revalidate the current active employee and its recorded Acting source.
 */
const COLLECTION = "manpowerNeededChairpersons";
const DOCUMENT = "current";
const DEPARTMENTS = Object.freeze(["critical_care", "general_care", "ambulatory"]);
const EMPTY = () => ({critical_care: null, general_care: null, ambulatory: null});
function normalized(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const employeeId = String(row.employeeId || "").trim();
  const employeeDocumentId = String(row.employeeDocumentId || "").trim();
  const fullName = String(row.fullName || "").trim();
  if (!employeeId || !employeeDocumentId || !fullName) return null;
  return {employeeId, employeeDocumentId, fullName};
}
function normalizeConfiguration(data) {
  const raw = data && typeof data === "object" ? data : {};
  const source = raw.assignments && typeof raw.assignments === "object" && !Array.isArray(raw.assignments) ? raw.assignments : {};
  const assignments = EMPTY();
  for (const department of DEPARTMENTS) assignments[department] = normalized(source[department]);
  const revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  return {revision, assignments};
}
function nextConfiguration(current, {department, expectedRevision, nextChairperson}) {
  if (!DEPARTMENTS.includes(department)) throw new Error("invalid_department");
  const previous = normalizeConfiguration(current);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision !== previous.revision) {
    throw new Error("stale_revision");
  }
  const next = nextChairperson === null ? null : normalized(nextChairperson);
  if (nextChairperson !== null && !next) throw new Error("invalid_chairperson");
  const existing = previous.assignments[department];
  const unchanged = JSON.stringify(existing) === JSON.stringify(next);
  if (unchanged) return {changed:false, ...previous};
  return {changed:true, revision:previous.revision + 1, assignments:{...previous.assignments,[department]:next}};
}
module.exports = {COLLECTION, DOCUMENT, DEPARTMENTS, normalizeConfiguration, nextConfiguration};
