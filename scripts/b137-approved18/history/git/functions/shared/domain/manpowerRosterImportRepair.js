"use strict";
/** Pure import reconciliation decision, including certified roster integrity. */
const authority = require("./manpowerRosterAuthority");
function rosterRepairRequired({oldRoster,newRoster,attestation,rosterId,certified}) {
  if (!newRoster || typeof newRoster !== "object") throw new Error("missing_imported_roster");
  if (!oldRoster || oldRoster.summaryHash !== newRoster.summaryHash) return true;
  // summaryHash is client mutable and NOT proof of identical staffing.
  const priorDigest = authority.digestRoster(oldRoster);
  const incomingDigest = authority.digestRoster(newRoster);
  if (!priorDigest || !incomingDigest || priorDigest !== incomingDigest) return true;
  return !!certified && !authority.verifiedRoster(oldRoster,attestation,rosterId);
}
module.exports = { rosterRepairRequired };
