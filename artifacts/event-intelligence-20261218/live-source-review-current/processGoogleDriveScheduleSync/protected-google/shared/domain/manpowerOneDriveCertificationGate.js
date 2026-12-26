"use strict";
// Read-only skip decision. Only the existing authenticated workbook importer
// may write a roster/proof pair; this module never certifies Firestore data.
const authority = require('./manpowerRosterAuthority');
const workweek = require('./manpowerImportedWorkweek');
const {getRiyadhClock, datePlus} = require('./manpowerNeededPolicy');
const TYPES = Object.freeze(['admin', 'cc', 'gc', 'ambulatory']);
function certificationDates(now = new Date()) {
  if (!Number.isFinite(new Date(now).getTime())) throw new Error('invalid_certification_clock');
  const {dateKey, hour} = getRiyadhClock(now);
  const dates = [];
  // Keep today's reply authority available until its unchanged 16:00 cutoff.
  if (workweek.workingDay(dateKey) && hour < 16) dates.push(dateKey);
  let next = hour >= 13 ? datePlus(dateKey, 1) : dateKey;
  for (let i = 0; i < 7 && !workweek.workingDay(next); i++) next = datePlus(next, 1);
  if (!workweek.workingDay(next)) throw new Error('certification_workday_unavailable');
  if (!dates.includes(next)) dates.push(next);
  return dates;
}
async function needsOneDriveCertificationImport({db, rosterType, now = new Date()}) {
  const type = String(rosterType || '').trim().toLowerCase();
  if (!TYPES.includes(type)) return false;
  const dates = certificationDates(now);
  for (const date of dates) {
    const id = `${date}_${type}`;
    const [roster, proof] = await Promise.all([
      db.collection('rosterDailyCoverage').doc(id).get(),
      db.collection(authority.COLLECTION).doc(id).get(),
    ]);
    if (!authority.verifiedRoster(roster.exists ? roster.data() : null,
      proof.exists ? proof.data() : null, id)) return true;
  }
  return false;
}
module.exports = {TYPES, certificationDates, needsOneDriveCertificationImport};
