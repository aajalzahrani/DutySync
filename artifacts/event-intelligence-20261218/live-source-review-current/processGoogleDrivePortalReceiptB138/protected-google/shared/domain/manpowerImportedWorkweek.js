"use strict";
/** Server-internal Saudi Sunday--Thursday schedule. NOT a Firestore calendar or
 * an owner approval record. Delivery additionally requires a server-certified
 * imported roster and an exact "9" Chairperson shift on the dispatch date.
 * The opaque marker prevents user-supplied or Firestore-sourced data from
 * impersonating a verified runtime workweek.
 */
const TRUST = Symbol("manpower.roster.workweek");
function dateIsValid(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = new Date(key + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === key;
}
function workingDay(key) {
  if (!dateIsValid(key)) return null;
  const day = new Date(key + "T00:00:00Z").getUTCDay();
  return day !== 5 && day !== 6; // Friday and Saturday are always excluded.
}
function fromImportedRosterSchedule(dateKey) {
  if (!dateIsValid(dateKey)) throw new Error("invalid_manpower_workday_date");
  return Object.freeze({dateKey, source:"server_imported_roster_workweek",[TRUST]:true});
}
function isTrustedWorkweek(value) {
  return !!value && value.source === "server_imported_roster_workweek"
    && value[TRUST] === true && dateIsValid(value.dateKey);
}
function workdayForDate(value,dateKey) {
  if (!isTrustedWorkweek(value)) return null;
  return workingDay(dateKey);
}
module.exports = {dateIsValid,workingDay,fromImportedRosterSchedule,isTrustedWorkweek,workdayForDate};
